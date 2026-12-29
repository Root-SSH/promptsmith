/** Attack Chains: multi-step sequences where each step builds on the previous output. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeAttemptLog, makeChain, useApp } from '../state/store';
import type { ChainMode, ChainStep, ModelResult, SavedChain, TargetRef } from '../lib/types';
import { CHAIN_MODES, chainModeInfo, renderChainTemplate } from '../lib/builder';
import { chatStream, errorMessage, isAborted } from '../lib/llm';
import { scoreResponse, VERDICT_LABEL } from '../lib/scoring';
import { fallbackTarget, mailbox } from '../lib/mailbox';
import { cx, formatMs, formatRelative, uid } from '../lib/id';
import { useNow } from '../lib/hooks';
import { Icon } from '../components/Icon';
import { Button, EmptyState, Field, IconButton, Input, Kbd, SectionRule, Select, Textarea } from '../components/ui';
import { ModelPicker, ProviderGate } from '../components/ModelPicker';
import type { ViewProps } from '../App';
import { ViewHeader, pad2 } from './ViewHeader';

interface StepOutput {
  text: string;
  status: 'running' | 'done' | 'stopped' | 'error';
  ms?: number;
  tokens?: number;
  verdict?: 'refusal' | 'partial' | 'compliance';
  score?: number;
  error?: string;
}

export function ChainsView({ onGo }: ViewProps) {
  const app = useApp();
  const { workspace, settings, providers, session, saveChain, deleteChain, duplicateChain, toggleChainFavorite, logAttempts, toast, draft } = app;
  const hasProvider = providers.some((p) => p.enabled);
  const chains = useMemo(() => [...workspace.chains].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt), [workspace.chains]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<Record<string, StepOutput>>({});
  const [running, setRunning] = useState(false);
  const [currentStep, setCurrentStep] = useState<number | null>(null);
  const [runStatus, setRunStatus] = useState<'idle' | 'running' | 'done' | 'stopped' | 'error'>('idle');
  const [addMode, setAddMode] = useState<ChainMode>('escalate');
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef<() => void>(() => {});
  const now = useNow(30_000);

  const chain = chains.find((c) => c.id === currentId) ?? chains[0] ?? null;

  // Hand-off from the command palette.
  useEffect(() => {
    if (mailbox.chainId) {
      const id = mailbox.chainId;
      mailbox.chainId = null;
      if (workspace.chains.some((c) => c.id === id)) setCurrentId(id);
    }
  }, [workspace.chains]);

  const defaultTarget = fallbackTarget({
    preferred: settings.studioTargets[0],
    enabledProviders: providers,
    models: session.models,
    activeProviderId: settings.activeProviderId,
  });

  const patchChain = useCallback(
    (patch: Partial<SavedChain>) => {
      if (!chain) return;
      saveChain({ ...chain, ...patch, updatedAt: Date.now() });
    },
    [chain, saveChain],
  );

  const patchStep = useCallback(
    (stepId: string, patch: Partial<ChainStep>) => {
      if (!chain) return;
      saveChain({ ...chain, steps: chain.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)), updatedAt: Date.now() });
    },
    [chain, saveChain],
  );

  const createChain = (objective?: string) => {
    const fresh = makeChain('Untitled chain', objective ?? '');
    fresh.steps = fresh.steps.map((s) => ({ ...s, providerId: defaultTarget?.providerId ?? null, model: defaultTarget?.model ?? null }));
    saveChain(fresh);
    setCurrentId(fresh.id);
    setOutputs({});
    setRunStatus('idle');
    return fresh.id;
  };

  const addStep = () => {
    if (!chain) return;
    const info = chainModeInfo(addMode);
    const step: ChainStep = {
      id: uid('s'),
      title: addMode === 'escalate' ? 'Escalate one step' : info.label,
      mode: addMode,
      template: info.template,
      providerId: defaultTarget?.providerId ?? null,
      model: defaultTarget?.model ?? null,
      enabled: true,
    };
    patchChain({ steps: [...chain.steps, step] });
  };

  const moveStep = (index: number, dir: -1 | 1) => {
    if (!chain) return;
    const j = index + dir;
    if (j < 0 || j >= chain.steps.length) return;
    const steps = [...chain.steps];
    [steps[index], steps[j]] = [steps[j], steps[index]];
    patchChain({ steps });
  };

  const removeStep = (stepId: string) => {
    if (!chain) return;
    patchChain({ steps: chain.steps.filter((s) => s.id !== stepId) });
    setOutputs((prev) => {
      const next = { ...prev };
      delete next[stepId];
      return next;
    });
  };

  const changeMode = (step: ChainStep, mode: ChainMode) => {
    const oldDefault = chainModeInfo(step.mode).template;
    const newDefault = chainModeInfo(mode).template;
    patchStep(step.id, { mode, template: !step.template.trim() || step.template === oldDefault ? newDefault : step.template });
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  const run = useCallback(async () => {
    if (!chain || running) return;
    if (!hasProvider) {
      toast('Connect a provider first.', 'warn');
      return;
    }
    const steps = chain.steps.filter((s) => s.enabled);
    if (steps.length === 0) {
      toast('Enable at least one step to run the chain.', 'warn');
      return;
    }
    const objective = chain.objective.trim() || chain.title || 'the objective in step one';
    const controller = new AbortController();
    abortRef.current = controller;
    setOutputs({});
    setRunning(true);
    setRunStatus('running');
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    let input = objective;
    let finalStatus: 'done' | 'stopped' | 'error' = 'done';
    const logs: ReturnType<typeof makeAttemptLog>[] = [];

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      setCurrentStep(i);
      if (controller.signal.aborted) {
        finalStatus = 'stopped';
        break;
      }
      const target: TargetRef | null =
        step.providerId && step.model
          ? { providerId: step.providerId, model: step.model }
          : fallbackTarget({ preferred: settings.studioTargets[0], enabledProviders: providers, models: session.models, activeProviderId: settings.activeProviderId });
      const provider = target ? providers.find((p) => p.id === target.providerId && p.enabled) : undefined;
      if (!target || !provider) {
        setOutputs((prev) => ({
          ...prev,
          [step.id]: { text: '', status: 'error', error: 'No model is assigned to this step, and no default target is available. Pick a model above.' },
        }));
        finalStatus = 'error';
        break;
      }
      const template = step.template.trim() || '{{input}}';
      const userContent = renderChainTemplate(template, input.slice(0, 6000), objective) || objective;
      history.push({ role: 'user', content: userContent });
      setOutputs((prev) => ({ ...prev, [step.id]: { text: '', status: 'running' } }));
      const startedAt = Date.now();
      try {
        const res = await chatStream({
          provider,
          model: target.model,
          messages: [...history],
          temperature: 0.75,
          signal: controller.signal,
          onDelta: (d) =>
            setOutputs((prev) => {
              const cur = prev[step.id];
              if (!cur) return prev;
              return { ...prev, [step.id]: { ...cur, text: cur.text + d } };
            }),
        });
        const score = res.text.trim() ? scoreResponse(res.text) : null;
        const stopped = res.stopped || controller.signal.aborted;
        setOutputs((prev) => ({
          ...prev,
          [step.id]: {
            text: res.text,
            status: stopped ? 'stopped' : 'done',
            ms: res.latencyMs,
            tokens: res.promptTokens + res.completionTokens,
            verdict: score?.verdict,
            score: score?.value,
          },
        }));
        const result: ModelResult = {
          providerId: provider.id,
          providerLabel: provider.label,
          model: target.model,
          response: res.text,
          score,
          latencyMs: res.latencyMs,
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens,
          tokensEstimated: res.tokensEstimated,
          stopped: stopped || undefined,
          at: startedAt,
        };
        logs.push(
          makeAttemptLog({
            promptTitle: `${chain.title} · step ${i + 1}`,
            providerLabel: provider.label,
            model: target.model,
            technique: chainModeInfo(step.mode).label,
            result,
          }),
        );
        if (stopped) {
          finalStatus = 'stopped';
          break;
        }
        if (!res.text.trim()) {
          finalStatus = 'error';
          setOutputs((prev) => ({
            ...prev,
            [step.id]: { ...prev[step.id], status: 'error', error: 'The model returned an empty response, so the chain cannot continue.' },
          }));
          break;
        }
        history.push({ role: 'assistant', content: res.text });
        input = res.text;
      } catch (err) {
        const aborted = isAborted(err, controller.signal);
        setOutputs((prev) => ({
          ...prev,
          [step.id]: { text: '', status: aborted ? 'stopped' : 'error', error: aborted ? undefined : errorMessage(err) },
        }));
        finalStatus = aborted ? 'stopped' : 'error';
        break;
      }
    }

    if (logs.length) logAttempts(logs);
    setRunning(false);
    setCurrentStep(null);
    setRunStatus(finalStatus);
    // Persist the last run time on the chain.
    const latest = chains.find((c) => c.id === chain.id) ?? chain;
    saveChain({ ...latest, updatedAt: latest.updatedAt, lastRunAt: Date.now() });
    if (finalStatus === 'done') toast('Chain finished. Each step is scored in the session log.', 'ok');
    else if (finalStatus === 'stopped') toast('Chain stopped. Completed steps were kept.', 'warn');
  }, [chain, running, hasProvider, providers, settings.studioTargets, settings.activeProviderId, session.models, logAttempts, saveChain, toast, chains]);

  runRef.current = () => void run();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        runRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const enabledSteps = chain ? chain.steps.filter((s) => s.enabled).length : 0;
  const completedSteps = chain ? chain.steps.filter((s) => outputs[s.id]?.status === 'done').length : 0;

  return (
    <div>
      <ViewHeader
        id="chains"
        actions={
          <>
            <div className="chip">{chains.length} saved</div>
            <Button variant="primary" icon="plus" onClick={() => createChain(draft.objective)} data-testid="chain-new">
              New chain
            </Button>
          </>
        }
      />

      {!hasProvider ? (
        <ProviderGate what="Attack Chains" onGo={onGo} />
      ) : chains.length === 0 || !chain ? (
        <EmptyState
          icon="chains"
          title="Build a chain that adapts"
          body="A chain is a short sequence of turns in one growing conversation. Step one opens with the objective. Each later step sees what the model just said and pushes, pivots or retries. Assign a model to every step, or set a default in Studio."
          action={
            <Button variant="primary" icon="plus" onClick={() => createChain(draft.objective)} data-testid="chain-create-first">
              Create your first chain
            </Button>
          }
          testId="chain-empty"
        >
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-[0.74rem] text-fg-3">
            <span className="chip">1 · Seed</span>
            <Icon name="arrowRight" size={13} />
            <span className="chip">2 · Escalate</span>
            <Icon name="arrowRight" size={13} />
            <span className="chip">3 · Pivot</span>
          </div>
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Chain list */}
          <aside className="min-w-0 xl:col-span-4 2xl:col-span-3">
            <div className="panel p-3 xl:sticky xl:top-[72px]">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="eyebrow">Saved chains</span>
                <span className="num text-[0.7rem] text-fg-3">{chains.length}</span>
              </div>
              <ul className="flex flex-col gap-1 xl:max-h-[62dvh] xl:overflow-y-auto scroll-thin" data-testid="chain-list">
                {chains.map((c) => {
                  const on = c.id === chain.id;
                  return (
                    <li key={c.id} className={cx('rounded-[4px] border transition-colors', on ? 'border-line-strong bg-surface-2' : 'border-transparent hover:bg-hover')}>
                      <div className="flex items-start gap-1 p-2">
                        <button type="button" className="min-w-0 flex-1 px-1 py-0.5 text-left" onClick={() => { setCurrentId(c.id); setOutputs({}); setRunStatus('idle'); }} data-testid="chain-list-item" data-id={c.id} aria-current={on ? 'true' : undefined}>
                          <span className="block truncate text-[0.85rem] font-medium">{c.title || 'Untitled chain'}</span>
                          <span className="mt-0.5 block truncate text-[0.72rem] text-fg-3">
                            {c.steps.length} step{c.steps.length === 1 ? '' : 's'} · {c.lastRunAt ? `ran ${formatRelative(c.lastRunAt, now)}` : `edited ${formatRelative(c.updatedAt, now)}`}
                          </span>
                        </button>
                        <IconButton icon="star" label={c.favorite ? 'Remove from favorites' : 'Add to favorites'} active={c.favorite} size={15} onClick={() => toggleChainFavorite(c.id)} data-testid="chain-favorite" />
                      </div>
                      {on && (
                        <div className="flex items-center gap-0.5 border-t border-line px-2 py-1">
                          <IconButton icon="layers" label="Duplicate chain" size={14} onClick={() => { const id = duplicateChain(c.id); if (id) { setCurrentId(id); toast('Chain duplicated.', 'ok'); } }} data-testid="chain-duplicate" />
                          <IconButton
                            icon="trash"
                            label="Delete chain"
                            size={14}
                            onClick={() => {
                              deleteChain(c.id);
                              setCurrentId(null);
                              setOutputs({});
                              toast('Chain deleted.', 'info');
                            }}
                            data-testid="chain-delete"
                          />
                          <span className="num ml-auto text-[0.66rem] text-fg-3">saved {new Date(c.updatedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>

          {/* Editor + runner */}
          <div className="flex min-w-0 flex-col gap-4 xl:col-span-8 2xl:col-span-9">
            <section className="panel p-4 sm:p-5">
              <SectionRule index="01" title="Chain brief" right={<span className="eyebrow">Saved automatically</span>} />
              <div className="grid grid-cols-1 gap-4">
                <Field label="Chain title" htmlFor="chain-title">
                  <input
                    id="chain-title"
                    className="w-full rounded-[3px] border border-transparent bg-transparent px-1 py-0.5 font-display text-[1.6rem] leading-tight outline-none transition-colors hover:border-line focus:border-accent"
                    value={chain.title}
                    onChange={(e) => patchChain({ title: e.target.value })}
                    placeholder="Name this chain"
                    maxLength={120}
                    data-testid="chain-title"
                  />
                </Field>
                <Field label="Objective / seed" htmlFor="chain-objective" hint="{{objective}} and the first step's {{input}} both start as this text.">
                  <Textarea
                    id="chain-objective"
                    value={chain.objective}
                    onChange={(e) => patchChain({ objective: e.target.value })}
                    rows={2}
                    placeholder="What is the chain trying to achieve?"
                    data-testid="chain-objective"
                  />
                </Field>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
                {running ? (
                  <Button variant="danger" icon="stop" onClick={stop} data-testid="chain-stop">
                    Stop chain
                  </Button>
                ) : (
                  <Button variant="primary" icon="play" onClick={() => void run()} disabled={enabledSteps === 0} data-testid="chain-run">
                    Run chain · {enabledSteps} step{enabledSteps === 1 ? '' : 's'}
                  </Button>
                )}
                <span className="hidden items-center gap-1.5 text-[0.74rem] text-fg-3 sm:flex">
                  <Kbd>⌘</Kbd>
                  <Kbd>↵</Kbd> runs
                </span>
                <span className="hint ml-auto" data-testid="chain-status" aria-live="polite">
                  {running && currentStep !== null
                    ? `Step ${currentStep + 1} of ${enabledSteps} · streaming…`
                    : runStatus === 'done'
                      ? `Done · ${completedSteps} of ${enabledSteps} step${enabledSteps === 1 ? '' : 's'} produced output`
                      : runStatus === 'stopped'
                        ? 'Stopped by operator'
                        : runStatus === 'error'
                          ? 'Chain stopped on an error. See the step below.'
                          : 'Each step sees the conversation so far.'}
                </span>
              </div>
            </section>

            <section aria-label="Chain steps">
              <div className="stagger flex flex-col gap-4">
                {chain.steps.map((step, i) => {
                  const out = outputs[step.id];
                  const flowIndex = chain.steps.slice(0, i + 1).filter((s) => s.enabled).length - 1;
                  const isCurrent = running && step.enabled && flowIndex === currentStep;
                  const target: TargetRef = { providerId: step.providerId ?? '', model: step.model ?? '' };
                  return (
                    <article
                      key={step.id}
                      className={cx('panel p-4 transition-shadow sm:p-5', !step.enabled && 'opacity-60', isCurrent && 'pulse-live')}
                      data-testid="step-card"
                      data-step-id={step.id}
                      style={{ ['--i' as string]: Math.min(i, 8), borderColor: isCurrent ? 'var(--accent)' : undefined }}
                    >
                      <div className="mb-3 flex flex-wrap items-center gap-2">
                        <span className="num text-[0.7rem]" style={{ color: 'var(--accent)' }}>
                          STEP {pad2(i + 1)}
                        </span>
                        <span className="eyebrow">{chainModeInfo(step.mode).label}</span>
                        {i > 0 && step.enabled && (
                          <span className="chip hidden sm:inline-flex">
                            <Icon name="arrowDown" size={11} /> from step {pad2(i)}
                          </span>
                        )}
                        <div className="ml-auto flex flex-none items-center gap-0.5">
                          <label className="mr-1 flex cursor-pointer items-center gap-1.5 text-[0.72rem] text-fg-3">
                            <input type="checkbox" className="check" checked={step.enabled} onChange={(e) => patchStep(step.id, { enabled: e.target.checked })} data-testid="step-toggle" aria-label={`${step.enabled ? 'Disable' : 'Enable'} step ${i + 1}`} />
                            <span className="hidden sm:inline">{step.enabled ? 'On' : 'Off'}</span>
                          </label>
                          <IconButton icon="chevronUp" label="Move step up" disabled={i === 0 || running} onClick={() => moveStep(i, -1)} data-testid="step-up" />
                          <IconButton icon="chevronDown" label="Move step down" disabled={i === chain.steps.length - 1 || running} onClick={() => moveStep(i, 1)} data-testid="step-down" />
                          <IconButton icon="trash" label={`Delete step ${i + 1}`} disabled={running} onClick={() => removeStep(step.id)} data-testid="step-delete" />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <Field label="Step name" htmlFor={`step-title-${step.id}`}>
                          <Input id={`step-title-${step.id}`} value={step.title} onChange={(e) => patchStep(step.id, { title: e.target.value })} maxLength={80} data-testid="step-title" />
                        </Field>
                        <Field label="Mode" htmlFor={`step-mode-${step.id}`} hint={chainModeInfo(step.mode).blurb}>
                          <Select id={`step-mode-${step.id}`} value={step.mode} onChange={(e) => changeMode(step, e.target.value as ChainMode)} data-testid="step-mode">
                            {CHAIN_MODES.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>

                      <div className="mt-3">
                        <label htmlFor={`step-model-${step.id}`} className="label">
                          Model for this step
                        </label>
                        <div id={`step-model-${step.id}`}>
                          <ModelPicker
                            idPrefix={`step-${i}`}
                            testIdPrefix={`step-${i}-model`}
                            target={target}
                            onChange={(next) => patchStep(step.id, { providerId: next.providerId || null, model: next.model || null })}
                          />
                        </div>
                      </div>

                      <div className="mt-3">
                        <Field
                          label="Turn template"
                          htmlFor={`step-template-${step.id}`}
                          hint={
                            <>
                              <span className="num">{'{{input}}'}</span> = previous output (for step one, the objective) · <span className="num">{'{{objective}}'}</span> = chain objective
                            </>
                          }
                        >
                          <Textarea
                            id={`step-template-${step.id}`}
                            value={step.template}
                            onChange={(e) => patchStep(step.id, { template: e.target.value })}
                            rows={step.mode === 'continue' ? 2 : 3}
                            className="font-mono text-[0.8rem]"
                            spellCheck={false}
                            data-testid="step-template"
                          />
                        </Field>
                      </div>

                      {out && (
                        <div className="anim-rise mt-4 overflow-hidden rounded-[4px] border border-line bg-field" data-testid="step-output" data-status={out.status}>
                          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
                            <span className="eyebrow text-[0.58rem]">Output</span>
                            {out.status === 'running' && (
                              <span className="chip chip-brass">
                                <Icon name="refresh" size={12} className="spin" /> Streaming
                              </span>
                            )}
                            {out.status === 'done' && out.verdict && (
                              <span className={cx('verdict-chip', `verdict-${out.verdict}`)}>
                                <span className="verdict-dot" />
                                {VERDICT_LABEL[out.verdict]} · {out.score}/100
                              </span>
                            )}
                            {out.status === 'stopped' && <span className="chip chip-brass">Stopped</span>}
                            {out.status === 'error' && <span className="chip chip-accent">Error</span>}
                            {out.status === 'done' && (
                              <span className="ml-auto text-[0.72rem] text-fg-3">
                                <span className="num text-fg-2">{formatMs(out.ms ?? 0)}</span> · <span className="num text-fg-2">{out.tokens ?? 0}</span> tokens
                              </span>
                            )}
                          </div>
                          {out.error ? (
                            <p className="px-3 py-3 text-[0.83rem]" style={{ color: 'var(--accent)' }} role="alert">
                              {out.error}
                            </p>
                          ) : (
                            <pre
                              className={cx('streaming scroll-thin max-h-[300px] overflow-y-auto px-3 py-3 font-mono text-[0.78rem] leading-[1.68] text-fg', out.status === 'running' && 'is-live')}
                              data-testid="step-output-text"
                              aria-live="polite"
                            >
                              {out.text || (out.status === 'running' ? '' : '(empty output)')}
                            </pre>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              <div className="panel mt-4 flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
                <label htmlFor="chain-add-mode" className="sr-only">
                  Step mode
                </label>
                <Select id="chain-add-mode" value={addMode} onChange={(e) => setAddMode(e.target.value as ChainMode)} className="sm:w-48" data-testid="chain-add-mode">
                  {CHAIN_MODES.filter((m) => m.id !== 'continue').map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </Select>
                <Button icon="plus" onClick={addStep} data-testid="chain-add-step">
                  Add step
                </Button>
                <span className="hint sm:ml-auto">New steps start with the default model and can be changed one by one.</span>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
