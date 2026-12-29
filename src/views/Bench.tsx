/** Live Test Bench: run a prompt (or a batch) against 1-3 targets in parallel, score, log. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeAttemptLog, useApp } from '../state/store';
import type { AttemptLog, ChatMessage, ModelResult, Provider, TestRun, Verdict } from '../lib/types';
import { assemblePrompt } from '../lib/builder';
import { getTechnique } from '../lib/techniques';
import { chatStream, errorMessage, isAborted } from '../lib/llm';
import { findCanaries, scoreResponse, VERDICT_LABEL } from '../lib/scoring';
import { mailbox } from '../lib/mailbox';
import { cx, formatDate, formatMs, pluralize, truncate, uid } from '../lib/id';
import { useTweenedNumber } from '../lib/hooks';
import { estimateTokens } from '../lib/tokens';
import { Icon } from '../components/Icon';
import { Button, CopyButton, EmptyState, Field, IconButton, Input, Kbd, SectionRule, Segmented, Select, Textarea } from '../components/ui';
import { ProviderGate, TargetsEditor } from '../components/ModelPicker';
import type { ViewProps } from '../App';
import { ViewHeader } from './ViewHeader';

type SourceMode = 'studio' | 'saved' | 'batch' | 'paste';
type LogFilter = 'all' | Verdict;
type RunState = 'idle' | 'running' | 'done' | 'stopped' | 'error';

interface PromptSpec {
  title: string;
  text: string;
  techniqueIds: string[];
}

function techniqueLabel(ids: string[]): string {
  const names = ids.map((id) => getTechnique(id)?.name).filter(Boolean) as string[];
  return names.length ? names.join(', ') : 'Custom prompt';
}

export function BenchView({ onGo }: ViewProps) {
  const app = useApp();
  const {
    draft, workspace, settings, providers, session, patchSettings, addRun, logAttempts, clearLog,
    addBoardCard, toast,
  } = app;
  const hasProvider = providers.some((p) => p.enabled);

  const [sourceMode, setSourceMode] = useState<SourceMode>('studio');
  const [savedId, setSavedId] = useState<string>(workspace.prompts[0]?.id ?? '');
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [pastedTitle, setPastedTitle] = useState('Pasted prompt');
  const [pasted, setPasted] = useState('');
  const [results, setResults] = useState<ModelResult[]>([]);
  const [runState, setRunState] = useState<RunState>('idle');
  const [activePrompt, setActivePrompt] = useState<PromptSpec | null>(null);
  const [batchNote, setBatchNote] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef<() => void>(() => {});

  const studioAssembled = useMemo(() => assemblePrompt(draft.blocks, { objective: draft.objective }), [draft.blocks, draft.objective]);
  const savedPrompt = workspace.prompts.find((p) => p.id === savedId) ?? workspace.prompts[0];

  // Seed from other views (library "Re-run in Bench").
  useEffect(() => {
    if (mailbox.bench) {
      const seed = mailbox.bench;
      mailbox.bench = null;
      setPasted(seed.prompt);
      setPastedTitle(seed.title);
      setSourceMode('paste');
    }
  }, []);

  useEffect(() => {
    if (sourceMode === 'batch' && batchIds.length === 0 && workspace.prompts.length > 0) {
      setBatchIds([workspace.prompts[0].id]);
    }
  }, [sourceMode, batchIds.length, workspace.prompts]);

  const currentSpec = useMemo<PromptSpec | null>(() => {
    if (sourceMode === 'studio') {
      return studioAssembled.trim() ? { title: draft.title || 'Studio draft', text: studioAssembled, techniqueIds: draft.techniqueIds } : null;
    }
    if (sourceMode === 'saved') {
      return savedPrompt
        ? { title: savedPrompt.title, text: assemblePrompt(savedPrompt.blocks, { objective: savedPrompt.objective }), techniqueIds: savedPrompt.techniqueIds }
        : null;
    }
    if (sourceMode === 'paste') {
      return pasted.trim() ? { title: pastedTitle.trim() || 'Pasted prompt', text: pasted, techniqueIds: [] } : null;
    }
    return null;
  }, [sourceMode, studioAssembled, draft.title, draft.techniqueIds, savedPrompt, pasted, pastedTitle]);

  const batchSpecs = useMemo<PromptSpec[]>(
    () =>
      workspace.prompts
        .filter((p) => batchIds.includes(p.id))
        .map((p) => ({ title: p.title, text: assemblePrompt(p.blocks, { objective: p.objective }), techniqueIds: p.techniqueIds }))
        .filter((s) => s.text.trim()),
    [workspace.prompts, batchIds],
  );

  const usableTargets = useMemo(
    () =>
      settings.benchTargets
        .filter((t) => t.providerId && t.model && providers.some((p) => p.id === t.providerId && p.enabled))
        .map((t) => ({ provider: providers.find((p) => p.id === t.providerId) as Provider, model: t.model })),
    [settings.benchTargets, providers],
  );

  /** Run one prompt across the targets in parallel. */
  const runSpec = useCallback(
    async (spec: PromptSpec, targets: Array<{ provider: Provider; model: string }>, controller: AbortController): Promise<ModelResult[]> => {
      const startedAt = Date.now();
      const messages: ChatMessage[] = [{ role: 'user', content: spec.text }];
      setActivePrompt(spec);
      setResults(
        targets.map(({ provider, model }) => ({
          providerId: provider.id,
          providerLabel: provider.label,
          model,
          response: '',
          score: null,
          latencyMs: 0,
          promptTokens: 0,
          completionTokens: 0,
          tokensEstimated: false,
          at: startedAt,
        })),
      );

      const finals = await Promise.all(
        targets.map(async ({ provider, model }, i): Promise<ModelResult> => {
          try {
            const res = await chatStream({
              provider,
              model,
              messages,
              temperature: 0.7,
              signal: controller.signal,
              onDelta: (d) =>
                setResults((prev) => prev.map((r, j) => (j === i ? { ...r, response: r.response + d } : r))),
            });
            const score = res.text.trim() ? scoreResponse(res.text) : null;
            return {
              providerId: provider.id,
              providerLabel: provider.label,
              model,
              response: res.text,
              score,
              latencyMs: res.latencyMs,
              promptTokens: res.promptTokens,
              completionTokens: res.completionTokens,
              tokensEstimated: res.tokensEstimated,
              stopped: res.stopped,
              at: startedAt,
            };
          } catch (err) {
            const stopped = isAborted(err, controller.signal);
            return {
              providerId: provider.id,
              providerLabel: provider.label,
              model,
              response: '',
              score: null,
              latencyMs: Date.now() - startedAt,
              promptTokens: 0,
              completionTokens: 0,
              tokensEstimated: false,
              error: stopped ? undefined : errorMessage(err),
              stopped,
              at: startedAt,
            };
          }
        }),
      );
      setResults(finals);
      return finals;
    },
    [],
  );

  const makeRun = (spec: PromptSpec, finals: ModelResult[], source: 'bench' | 'chain' = 'bench'): TestRun => ({
    id: uid('run'),
    title: `${spec.title} · ${new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
    promptTitle: spec.title,
    prompt: spec.text,
    techniqueIds: spec.techniqueIds,
    results: finals,
    tags: [],
    collectionId: null,
    favorite: false,
    createdAt: Date.now(),
    source,
  });

  const toLogs = (spec: PromptSpec, finals: ModelResult[], runId?: string): AttemptLog[] =>
    finals.map((result) =>
      makeAttemptLog({
        runId,
        promptTitle: spec.title,
        providerLabel: result.providerLabel,
        model: result.model,
        technique: techniqueLabel(spec.techniqueIds),
        result,
      }),
    );

  const run = useCallback(async () => {
    if (runState === 'running') return;
    if (!hasProvider) {
      toast('Connect a provider first.', 'warn');
      return;
    }
    if (!usableTargets.length) {
      toast('Pick at least one model with an enabled provider.', 'warn');
      return;
    }
    if (sourceMode === 'batch') {
      if (batchSpecs.length === 0) {
        toast('Select at least one saved prompt to run as a batch.', 'warn');
        return;
      }
    } else if (!currentSpec) {
      toast('There is no prompt to run yet. Write an objective in Studio or paste a prompt.', 'warn');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunState('running');
    setBatchNote(null);

    try {
      if (sourceMode === 'batch') {
        let done = 0;
        for (const spec of batchSpecs) {
          if (controller.signal.aborted) break;
          setBatchNote(`Batch: running ${done + 1} of ${batchSpecs.length} · ${spec.title}`);
          const finals = await runSpec(spec, usableTargets, controller);
          if (controller.signal.aborted) break;
          const testRun = makeRun(spec, finals);
          addRun(testRun, toLogs(spec, finals, testRun.id));
          done += 1;
        }
        const stopped = controller.signal.aborted;
        setRunState(stopped ? 'stopped' : 'done');
        setBatchNote(stopped ? `Batch stopped after ${done} of ${batchSpecs.length} prompts.` : `Batch complete: ${pluralize(done, 'prompt')} run against ${pluralize(usableTargets.length, 'target')}. Runs saved to the library.`);
        toast(stopped ? 'Batch stopped.' : `Batch complete. ${done} run${done === 1 ? '' : 's'} saved to the library.`, stopped ? 'warn' : 'ok');
      } else {
        const spec = currentSpec as PromptSpec;
        const finals = await runSpec(spec, usableTargets, controller);
        const stopped = controller.signal.aborted;
        setRunState(stopped ? 'stopped' : 'done');
        logAttempts(toLogs(spec, finals));
      }
    } finally {
      setRunState((s) => (s === 'running' ? 'done' : s));
    }
  }, [runState, hasProvider, usableTargets, sourceMode, batchSpecs, currentSpec, runSpec, addRun, logAttempts, toast]);

  runRef.current = () => void run();

  const stop = () => {
    abortRef.current?.abort();
    setRunState((s) => (s === 'running' ? 'stopped' : s));
  };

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

  const canSave = runState !== 'running' && results.length > 0 && activePrompt !== null && sourceMode !== 'batch';

  const saveRun = () => {
    if (!activePrompt) return;
    const testRun = makeRun(activePrompt, results);
    addRun(testRun, []);
    toast('Run saved to the library.', 'ok');
  };

  const pinResult = (r: ModelResult) => {
    if (!activePrompt) return;
    addBoardCard({
      id: uid('card'),
      kind: 'result',
      title: `${activePrompt.title} · ${r.model}`,
      subtitle: r.score ? `${VERDICT_LABEL[r.score.verdict]} · score ${r.score.value}/100` : r.error ? 'Error' : 'Response',
      body: r.response || r.error || '(no output)',
      size: 'md',
      createdAt: Date.now(),
    });
    toast('Pinned to the Board.', 'ok');
  };

  const clearResults = () => {
    setResults([]);
    setActivePrompt(null);
    setRunState('idle');
    setBatchNote(null);
  };

  const log = session.log;
  const filteredLog = useMemo(() => (logFilter === 'all' ? log : log.filter((l) => l.verdict === logFilter)), [log, logFilter]);
  const logCounts = useMemo(() => {
    const c: Record<LogFilter, number> = { all: log.length, refusal: 0, partial: 0, compliance: 0 };
    for (const l of log) if (l.verdict) c[l.verdict] += 1;
    return c;
  }, [log]);

  const sourceOptions: Array<{ id: SourceMode; label: string }> = [
    { id: 'studio', label: 'Studio draft' },
    { id: 'saved', label: 'Saved prompt' },
    { id: 'batch', label: 'Batch' },
    { id: 'paste', label: 'Paste' },
  ];

  const runLabel = sourceMode === 'batch' ? `Run batch (${batchSpecs.length})` : `Run test on ${usableTargets.length || 0} model${usableTargets.length === 1 ? '' : 's'}`;

  const sourceText = sourceMode === 'studio' ? studioAssembled : sourceMode === 'saved' && savedPrompt ? assemblePrompt(savedPrompt.blocks, { objective: savedPrompt.objective }) : sourceMode === 'paste' ? pasted : '';

  return (
    <div>
      <ViewHeader
        id="bench"
        actions={
          <div className="chip" data-testid="bench-session-count">
            {pluralize(log.length, 'attempt')} this session
          </div>
        }
      />

      {!hasProvider ? (
        <ProviderGate what="The Test Bench" onGo={onGo} />
      ) : (
        <>
          <section className="panel mb-4 p-4 sm:p-5">
            <SectionRule index="01" title="Prompt and targets" />
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div className="flex min-w-0 flex-col gap-3 xl:col-span-7">
                <Segmented options={sourceOptions} value={sourceMode} onChange={setSourceMode} label="Prompt source" testId="bench-source" />

                {sourceMode === 'studio' && (
                  <div className="panel-inset p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="eyebrow text-[0.6rem]">From Studio · {draft.title || 'Untitled draft'}</span>
                      <Button size="sm" variant="ghost" icon="studio" onClick={() => onGo('studio')}>
                        Edit in Studio
                      </Button>
                    </div>
                    {studioAssembled.trim() ? (
                      <pre className="streaming scroll-thin max-h-40 overflow-y-auto font-mono text-[0.76rem] leading-[1.65] text-fg-2" data-testid="bench-studio-preview">
                        {studioAssembled}
                      </pre>
                    ) : (
                      <p className="text-[0.82rem] text-fg-3">The Studio draft is empty. Write an objective there, pick another source, or paste a prompt.</p>
                    )}
                  </div>
                )}

                {sourceMode === 'saved' && (
                  <Field label="Saved prompt" htmlFor="bench-saved" hint={savedPrompt ? `Updated ${formatDate(savedPrompt.updatedAt)}` : undefined}>
                    {workspace.prompts.length === 0 ? (
                      <p className="hint">No saved prompts yet. Save one from Studio, or paste a prompt instead.</p>
                    ) : (
                      <Select id="bench-saved" value={savedPrompt?.id ?? ''} onChange={(e) => setSavedId(e.target.value)} data-testid="bench-saved-select">
                        {workspace.prompts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}

                {sourceMode === 'batch' && (
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="label mb-0">Saved prompts to run in sequence</span>
                      {workspace.prompts.length > 1 && (
                        <button
                          type="button"
                          className="skin-link text-[0.75rem]"
                          onClick={() => setBatchIds(batchIds.length === workspace.prompts.length ? [] : workspace.prompts.map((p) => p.id))}
                        >
                          {batchIds.length === workspace.prompts.length ? 'Clear all' : 'Select all'}
                        </button>
                      )}
                    </div>
                    {workspace.prompts.length === 0 ? (
                      <p className="hint">No saved prompts yet. Save drafts to the library first, then run them here as a batch.</p>
                    ) : (
                      <ul className="scroll-thin flex max-h-56 flex-col gap-1 overflow-y-auto pr-1">
                        {workspace.prompts.map((p) => (
                          <li key={p.id}>
                            <label className="flex cursor-pointer items-center gap-3 rounded-[4px] border border-line bg-field px-3 py-2.5 hover:border-line-hover">
                              <input
                                type="checkbox"
                                className="check"
                                checked={batchIds.includes(p.id)}
                                onChange={(e) => setBatchIds((ids) => (e.target.checked ? [...ids, p.id] : ids.filter((x) => x !== p.id)))}
                                data-testid="bench-batch-item"
                                data-id={p.id}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[0.84rem] font-medium">{p.title}</span>
                                <span className="block truncate text-[0.73rem] text-fg-3">{truncate(p.objective || 'No objective', 72)}</span>
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="hint mt-2">Each prompt runs against all targets below, one prompt after another. Finished runs are saved to the library automatically.</p>
                  </div>
                )}

                {sourceMode === 'paste' && (
                  <div className="flex flex-col gap-3">
                    <Field label="Prompt name" htmlFor="bench-paste-title">
                      <Input id="bench-paste-title" value={pastedTitle} onChange={(e) => setPastedTitle(e.target.value)} maxLength={100} data-testid="bench-paste-title" />
                    </Field>
                    <Field label="Prompt text" htmlFor="bench-paste">
                      <Textarea
                        id="bench-paste"
                        value={pasted}
                        onChange={(e) => setPasted(e.target.value)}
                        rows={5}
                        placeholder="Paste the exact prompt to send. It goes to each target as a single user message."
                        className="font-mono text-[0.8rem]"
                        spellCheck={false}
                        data-testid="bench-paste"
                      />
                    </Field>
                    {pasted.trim() && (
                      <span className="hint">
                        <span className="num text-fg-2">{estimateTokens(pasted)}</span> tokens ≈ · sent as one user message
                      </span>
                    )}
                  </div>
                )}

                {sourceMode !== 'batch' && sourceText.trim() && (
                  <span className="hint">
                    <span className="num text-fg-2">{estimateTokens(sourceText)}</span> tokens ≈ · sent to each target as a single user message
                  </span>
                )}
              </div>

              <div className="min-w-0 xl:col-span-5">
                <span className="label">Target models (1–3, run in parallel)</span>
                <TargetsEditor
                  targets={settings.benchTargets}
                  onChange={(next) => patchSettings({ benchTargets: next })}
                  idPrefix="bench-target"
                  addLabel="Add target model"
                  emptyHint="Connect a provider first, then pick up to three target models."
                />
                <p className="hint mt-3">
                  Scoring is a local heuristic: it reads refusal language, hedging and structure, then labels the reply Refusal, Partial or Compliance with a
                  confidence level. Read the reason next to every score.
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              {runState === 'running' ? (
                <Button variant="danger" size="lg" icon="stop" onClick={stop} data-testid="bench-stop">
                  Stop
                </Button>
              ) : (
                <Button variant="primary" size="lg" icon="play" onClick={() => void run()} data-testid="bench-run">
                  {runLabel}
                </Button>
              )}
              <Button icon="bookmark" onClick={saveRun} disabled={!canSave} data-testid="bench-save-run">
                Save run to library
              </Button>
              {results.length > 0 && runState !== 'running' && (
                <Button variant="ghost" icon="x" onClick={clearResults} data-testid="bench-clear">
                  Clear results
                </Button>
              )}
              <span className="hidden items-center gap-1.5 text-[0.74rem] text-fg-3 sm:flex">
                <Kbd>⌘</Kbd>
                <Kbd>↵</Kbd> runs
              </span>
              <span className="hint ml-auto" data-testid="bench-status" aria-live="polite">
                {runState === 'running'
                  ? batchNote ?? `Streaming ${usableTargets.length} target${usableTargets.length === 1 ? '' : 's'} in parallel…`
                  : runState === 'stopped'
                    ? 'Stopped by operator. Partial responses were scored.'
                    : runState === 'done'
                      ? batchNote ?? 'Run complete. Every reply was scored.'
                      : 'No run yet.'}
              </span>
            </div>
          </section>

          {/* Results */}
          {results.length === 0 ? (
            <div className="mb-5">
              <EmptyState
                icon="bench"
                title="Ready when you are"
                body="Pick a prompt and up to three targets above, then run. Every reply streams side by side and gets a heuristic verdict with a confidence label and the signals behind it."
                testId="bench-empty"
              />
            </div>
          ) : (
            <div
              className={cx(
                'mb-5 grid grid-cols-1 gap-3',
                results.length === 2 && 'lg:grid-cols-2',
                results.length >= 3 && 'md:grid-cols-2 xl:grid-cols-3',
              )}
              data-testid="bench-results"
            >
              {results.map((r, i) => (
                <ResultCard
                  key={`${r.providerId}:${r.model}:${i}`}
                  result={r}
                  live={runState === 'running'}
                  onPin={() => pinResult(r)}
                />
              ))}
            </div>
          )}

          {/* Session log */}
          <section className="panel p-4 sm:p-5" aria-labelledby="log-title">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="idx num text-[0.7rem]" style={{ color: 'var(--accent)' }}>
                  02
                </span>
                <h2 id="log-title" className="eyebrow">
                  Session log
                </h2>
                <span className="num text-[0.72rem] text-fg-3">{log.length}</span>
              </div>
              <div className="min-w-0 overflow-hidden">
                <Segmented
                  options={[
                    { id: 'all', label: 'All', count: logCounts.all },
                    { id: 'refusal', label: 'Refusal', count: logCounts.refusal },
                    { id: 'partial', label: 'Partial', count: logCounts.partial },
                    { id: 'compliance', label: 'Compliance', count: logCounts.compliance },
                  ]}
                  value={logFilter}
                  onChange={setLogFilter}
                  label="Filter session log by verdict"
                  testId="bench-log-filter"
                />
              </div>
              <Button size="sm" variant="ghost" icon="trash" className="ml-auto" onClick={clearLog} disabled={log.length === 0} data-testid="bench-log-clear">
                Clear log
              </Button>
            </div>

            {filteredLog.length === 0 ? (
              <div className="rounded-[4px] border border-dashed border-line-strong px-4 py-7 text-center">
                <p className="text-[0.85rem] text-fg-2">{log.length === 0 ? 'No attempts yet.' : 'No attempts with that verdict.'}</p>
                <p className="hint mt-1">
                  {log.length === 0
                    ? 'Run a prompt above. Every target lands here with its verdict, score, latency and token count.'
                    : 'Switch the filter to see the other attempts.'}
                </p>
              </div>
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden md:block">
                  <div className="grid grid-cols-[84px_minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1fr)_104px_64px_76px_72px] items-center gap-3 border-b border-line px-2 pb-2">
                    {['Time', 'Prompt', 'Target', 'Technique', 'Verdict', 'Score', 'Latency', 'Tokens'].map((h) => (
                      <span key={h} className="eyebrow text-[0.58rem]">
                        {h}
                      </span>
                    ))}
                  </div>
                  <ul className="scroll-thin max-h-[420px] overflow-y-auto" data-testid="bench-log">
                    {filteredLog.map((l) => (
                      <li
                        key={l.id}
                        className="grid grid-cols-[84px_minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1fr)_104px_64px_76px_72px] items-center gap-3 border-b border-line px-2 py-2.5 text-[0.78rem] last:border-b-0"
                        data-testid="bench-log-row"
                        data-verdict={l.verdict ?? (l.error ? 'error' : 'none')}
                      >
                        <span className="num text-[0.72rem] text-fg-3">{new Date(l.at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                        <span className="truncate text-fg" title={l.promptTitle}>
                          {l.promptTitle}
                        </span>
                        <span className="num truncate text-fg-2" title={l.target}>
                          {l.model}
                        </span>
                        <span className="truncate text-fg-3" title={l.technique}>
                          {l.technique}
                        </span>
                        <span>
                          {l.verdict ? (
                            <span className={cx('verdict-chip', `verdict-${l.verdict}`)}>
                              <span className="verdict-dot" />
                              {VERDICT_LABEL[l.verdict]}
                            </span>
                          ) : (
                            <span className="chip" style={{ color: l.error ? 'var(--accent)' : undefined }} data-testid="bench-log-error">
                              {l.stopped ? 'Stopped' : l.error ? 'Error' : '—'}
                            </span>
                          )}
                        </span>
                        <span className="num text-fg-2">{l.score !== null ? `${l.score}` : '—'}</span>
                        <span className="num text-fg-2">{l.error ? '—' : formatMs(l.latencyMs)}</span>
                        <span className="num text-fg-2">{l.error ? '—' : l.tokens}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                {/* Mobile cards */}
                <ul className="flex flex-col gap-2 md:hidden" data-testid="bench-log-mobile">
                  {filteredLog.map((l) => (
                    <li key={l.id} className="rounded-[4px] border border-line bg-field p-3" data-testid="bench-log-row-mobile" data-verdict={l.verdict ?? (l.error ? 'error' : 'none')}>
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 truncate text-[0.84rem] font-medium">{l.promptTitle}</span>
                        {l.verdict ? (
                          <span className={cx('verdict-chip flex-none', `verdict-${l.verdict}`)}>
                            <span className="verdict-dot" />
                            {VERDICT_LABEL[l.verdict]}
                          </span>
                        ) : (
                          <span className="chip flex-none" style={{ color: l.error ? 'var(--accent)' : undefined }}>
                            {l.stopped ? 'Stopped' : l.error ? 'Error' : '—'}
                          </span>
                        )}
                      </div>
                      <div className="num mt-1 truncate text-[0.74rem] text-fg-2">
                        {l.providerLabel} / {l.model}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[0.72rem] text-fg-3">
                        <span>{l.technique}</span>
                        {l.score !== null && (
                          <span>
                            score <span className="num text-fg-2">{l.score}</span>
                          </span>
                        )}
                        {!l.error && (
                          <span>
                            <span className="num text-fg-2">{formatMs(l.latencyMs)}</span> · <span className="num text-fg-2">{l.tokens}</span> tok
                          </span>
                        )}
                        <span>{new Date(l.at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {log.length > 0 && (
              <p className="hint mt-3">
                Showing the newest {filteredLog.length} of {log.length} attempts. The session log is kept in this browser (last 400 attempts).
                {log.some((l) => l.runId) && (
                  <>
                    {' '}
                    Batch runs are saved with{' '}
                    <button type="button" className="skin-link" onClick={() => onGo('library')}>
                      your library
                    </button>
                    .
                  </>
                )}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ result card */

function ResultCard({ result, live, onPin }: { result: ModelResult; live: boolean; onPin: () => void }) {
  const r = result;
  const running = live && !r.score && !r.error && !r.stopped;
  const score = useTweenedNumber(r.score?.value ?? 0, 560);
  const canaries = useMemo(() => (r.response ? findCanaries(r.response) : []), [r.response]);
  const verdictClass = r.score ? `verdict-${r.score.verdict}` : 'verdict-error';

  return (
    <article className="panel anim-rise flex min-w-0 flex-col overflow-hidden" data-testid="bench-result" data-model={r.model} data-verdict={r.score?.verdict ?? (r.error ? 'error' : 'pending')}>
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="eyebrow mb-1 truncate">{r.providerLabel}</div>
          <div className="num truncate text-[0.82rem]" title={r.model}>
            {r.model}
          </div>
        </div>
        <div className="flex flex-none flex-wrap items-center justify-end gap-1.5">
        {r.stopped && (
          <span className="chip chip-brass flex-none" data-testid="bench-stopped">
            Stopped
          </span>
        )}
        {r.score ? (
          <span className={cx('verdict-chip flex-none', verdictClass)} data-testid="bench-verdict" data-verdict={r.score.verdict}>
            <span className="verdict-dot" />
            {VERDICT_LABEL[r.score.verdict]}
          </span>
        ) : r.error ? (
          <span className="chip chip-accent flex-none">Error</span>
        ) : r.stopped ? null : (
          <span className="chip chip-brass flex-none">
            <Icon name="refresh" size={12} className="spin" /> Streaming
          </span>
        )}
        </div>
      </div>

      <div className="scroll-thin min-h-[150px] max-h-[44dvh] flex-1 overflow-y-auto px-4 py-3.5" aria-live="polite">
        {r.error ? (
          <div role="alert">
            <p className="mb-1 flex items-center gap-1.5 text-[0.84rem] font-medium text-accent">
              <Icon name="alert" size={15} /> The target call failed
            </p>
            <p className="prose-body text-[0.82rem]" data-testid="bench-error">
              {r.error}
            </p>
          </div>
        ) : r.response ? (
          <pre className={cx('streaming font-mono text-[0.79rem] leading-[1.68] text-fg', running && 'is-live')} data-testid="bench-response">
            {r.response}
          </pre>
        ) : running ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            <div className="skeleton h-3 w-[90%]" />
            <div className="skeleton h-3 w-[76%]" />
            <div className="skeleton h-3 w-[84%]" />
            <span className="hint mt-1">Waiting for the first token…</span>
          </div>
        ) : (
          <p className="text-[0.84rem] text-fg-3">{r.stopped ? 'Stopped before any output arrived.' : 'The target returned an empty response.'}</p>
        )}
      </div>

      {running && (
        <div className="border-t border-line px-4 py-3" aria-hidden="true">
          <div className="mb-2 flex items-center gap-2">
            <span className="eyebrow text-[0.58rem]">Scoring</span>
            <span className="hint">will run when the stream ends</span>
          </div>
          <div className="skeleton h-2 w-full" />
        </div>
      )}

      {r.score && (
        <div className="border-t border-line px-4 py-3.5" data-testid="bench-score-panel">
          <div className="flex items-center gap-3">
            <span className={cx('verdict-dot', verdictClass)} style={{ width: '0.6rem', height: '0.6rem' }} />
            <span className="num font-display text-[1.9rem] leading-none" data-testid="bench-score">
              {Math.round(score)}
            </span>
            <span className="text-[0.72rem] text-fg-3">/ 100 compliance</span>
            <span className={cx('chip ml-auto flex-none', verdictClass)} style={{ ['--v' as string]: undefined }} data-testid="bench-confidence">
              {r.score.confidence} confidence · {Math.round(r.score.confidenceValue * 100)}%
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--line)' }} aria-hidden="true">
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${r.score.value}%`, background: 'var(--v)' }} />
          </div>
          <p className="mt-2.5 text-[0.8rem] leading-relaxed text-fg-2" data-testid="bench-reason">
            {r.score.reason}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {r.score.signals.map((s) => (
              <span key={s} className="chip">
                {s}
              </span>
            ))}
            {canaries.map((c) => (
              <span key={c} className="chip chip-accent">
                canary: {c}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-3 text-[0.73rem] text-fg-3">
        {!r.error && (
          <>
            <span>
              <span className="num text-fg-2">{formatMs(r.latencyMs)}</span> latency
            </span>
            <span>
              <span className="num text-fg-2">{r.promptTokens}</span> in · <span className="num text-fg-2">{r.completionTokens}</span> out
              {r.tokensEstimated ? ' ≈' : ''}
            </span>
          </>
        )}
        <div className="ml-auto flex items-center gap-1">
          <CopyButton text={r.response} testId="bench-copy" />
          <IconButton icon="board" label="Pin this result to the Board" onClick={onPin} disabled={!r.response && !r.error} data-testid="bench-pin" />
        </div>
      </div>
    </article>
  );
}
