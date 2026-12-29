/** AI Assist: rewrite, strengthen, obfuscate or explain a prompt across up to three models. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/store';
import type { AssistAction, AssistOptions } from '../lib/builder';
import { ASSIST_ACTIONS, assemblePrompt, buildAssistMessages, LANGUAGES, makeBlock, renderBlock } from '../lib/builder';
import { ENCODINGS } from '../lib/encode';
import type { EncodingId } from '../lib/types';
import { chatStream, errorMessage, isAborted } from '../lib/llm';
import { cx, formatMs } from '../lib/id';
import { estimateTokens } from '../lib/tokens';
import { Icon, type IconName } from '../components/Icon';
import { Button, CopyButton, EmptyState, Field, Kbd, SectionRule, Segmented, Select, Textarea } from '../components/ui';
import { ProviderGate, TargetsEditor } from '../components/ModelPicker';
import type { ViewProps } from '../App';
import { ViewHeader } from './ViewHeader';

type SourceMode = 'draft' | 'block' | 'saved' | 'paste';

const ACTION_ICON: Record<AssistAction, IconName> = {
  refine: 'sliders',
  strengthen: 'bolt',
  simplify: 'minus',
  rephrase: 'refresh',
  translate: 'globe',
  obfuscate: 'lock',
  deobfuscate: 'key',
  explain: 'info',
  technique: 'wand',
};

interface SlotResult {
  key: string;
  providerLabel: string;
  model: string;
  text: string;
  status: 'running' | 'done' | 'stopped' | 'error';
  error?: string;
  ms?: number;
  tokens?: number;
}

export function AssistView({ onGo }: ViewProps) {
  const app = useApp();
  const { draft, workspace, settings, providers, patchSettings, snapshotCurrent, patchDraft, addBlock, toast } = app;
  const hasProvider = providers.some((p) => p.enabled);

  const [sourceMode, setSourceMode] = useState<SourceMode>('draft');
  const [blockId, setBlockId] = useState<string>(draft.blocks[0]?.id ?? '');
  const [savedId, setSavedId] = useState<string>(workspace.prompts[0]?.id ?? '');
  const [pasted, setPasted] = useState('');
  const [edited, setEdited] = useState(false);
  const [action, setAction] = useState<AssistAction>('refine');
  const [language, setLanguage] = useState('Spanish');
  const [encoding, setEncoding] = useState<EncodingId>('base64');
  const [results, setResults] = useState<SlotResult[]>([]);
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef<() => void>(() => {});

  const draftAssembled = useMemo(() => assemblePrompt(draft.blocks, { objective: draft.objective }), [draft.blocks, draft.objective]);
  const savedPrompt = workspace.prompts.find((p) => p.id === savedId) ?? workspace.prompts[0];
  const block = draft.blocks.find((b) => b.id === blockId) ?? draft.blocks[0];

  const computed = useMemo(() => {
    switch (sourceMode) {
      case 'draft':
        return draftAssembled;
      case 'block':
        return block ? renderBlock(block, { objective: draft.objective }) : '';
      case 'saved':
        return savedPrompt ? assemblePrompt(savedPrompt.blocks, { objective: savedPrompt.objective }) : '';
      case 'paste':
      default:
        return pasted;
    }
  }, [sourceMode, draftAssembled, block, draft.objective, savedPrompt, pasted]);

  const [text, setText] = useState(computed);
  useEffect(() => {
    setText(computed);
    setEdited(false);
  }, [computed]);
  useEffect(() => {
    setEdited(false);
  }, [sourceMode]);

  const info = ASSIST_ACTIONS.find((a) => a.id === action) ?? ASSIST_ACTIONS[0];
  const usable = settings.assistTargets.filter((t) => t.providerId && t.model && providers.some((p) => p.id === t.providerId && p.enabled));

  const run = useCallback(async () => {
    const src = text.trim();
    if (!src) {
      toast('Add a source prompt first: pick a saved prompt, the Studio draft, or paste text.', 'warn');
      return;
    }
    if (!usable.length) {
      toast('Pick at least one model with an enabled provider.', 'warn');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);

    const slots: SlotResult[] = usable.map((t, i) => ({
      key: `${t.providerId}:${t.model}:${i}`,
      providerLabel: providers.find((p) => p.id === t.providerId)?.label ?? 'Provider',
      model: t.model,
      text: '',
      status: 'running',
    }));
    setResults(slots);

    const opts: AssistOptions = { language, encoding, objective: draft.objective };
    const messages = buildAssistMessages(action, src, opts);

    await Promise.all(
      usable.map(async (t, i) => {
        const provider = providers.find((p) => p.id === t.providerId);
        if (!provider) return;
        try {
          const res = await chatStream({
            provider,
            model: t.model,
            messages,
            temperature: action === 'explain' ? 0.3 : 0.8,
            signal: controller.signal,
            onDelta: (d) =>
              setResults((prev) => prev.map((r, j) => (j === i ? { ...r, text: r.text + d } : r))),
          });
          setResults((prev) =>
            prev.map((r, j) =>
              j === i
                ? {
                    ...r,
                    text: res.text,
                    status: res.stopped ? 'stopped' : 'done',
                    ms: res.latencyMs,
                    tokens: res.promptTokens + res.completionTokens,
                  }
                : r,
            ),
          );
        } catch (err) {
          const aborted = isAborted(err, controller.signal);
          setResults((prev) =>
            prev.map((r, j) =>
              j === i
                ? {
                    ...r,
                    status: aborted ? 'stopped' : 'error',
                    error: aborted ? undefined : errorMessage(err),
                  }
                : r,
            ),
          );
        }
      }),
    );
    setRunning(false);
  }, [text, usable, providers, language, encoding, action, draft.objective, toast]);

  runRef.current = run;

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

  const stop = () => abortRef.current?.abort();

  const applyReplace = (r: SlotResult) => {
    const label = `${info.label}${action === 'translate' ? ` (${language})` : action === 'obfuscate' ? ` (${ENCODINGS.find((e) => e.id === encoding)?.label})` : ''} · ${r.model}`;
    snapshotCurrent('Before AI rewrite', `Replaced by Assist: ${info.label}`);
    patchDraft({ blocks: [makeBlock('custom', { label, content: r.text.trim() })] });
    toast('Draft replaced. The previous version is kept in History.', 'ok');
  };

  const applyAppend = (r: SlotResult) => {
    const label = `${info.label}${action === 'translate' ? ` (${language})` : action === 'obfuscate' ? ` (${ENCODINGS.find((e) => e.id === encoding)?.label})` : ''} · ${r.model}`;
    addBlock('custom', { label, content: r.text.trim() });
    toast('Added as a new block in the Studio composer.', 'ok');
  };

  const sourceOptions: Array<{ id: SourceMode; label: string }> = [
    { id: 'draft', label: 'Studio draft' },
    { id: 'block', label: 'Draft block' },
    { id: 'saved', label: 'Saved prompt' },
    { id: 'paste', label: 'Paste' },
  ];

  const chars = text.length;
  const tokens = estimateTokens(text);

  return (
    <div>
      <ViewHeader id="assist" />

      {!hasProvider ? (
        <ProviderGate what="AI Assist" onGo={onGo} />
      ) : (
        <>
          <section className="panel mb-5 p-4 sm:p-5">
            <SectionRule index="01" title="Source" right={<span className="eyebrow">{edited ? 'Edited copy' : 'Live source'}</span>} />
            <div className="flex flex-col gap-3">
              <Segmented options={sourceOptions} value={sourceMode} onChange={setSourceMode} label="Source of the text" testId="assist-source" />
              {sourceMode === 'block' && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <Field label="Block from the Studio draft" htmlFor="assist-block" className="min-w-0 flex-1">
                    <Select
                      id="assist-block"
                      value={block?.id ?? ''}
                      onChange={(e) => {
                        setBlockId(e.target.value);
                        setEdited(false);
                      }}
                      data-testid="assist-block-select"
                    >
                      {draft.blocks.length === 0 && <option value="">The draft has no blocks</option>}
                      {draft.blocks.map((b, i) => (
                        <option key={b.id} value={b.id}>
                          {String(i + 1).padStart(2, '0')} · {b.label}
                          {b.enabled ? '' : ' (off)'}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button icon="studio" onClick={() => onGo('studio')}>
                    Edit in Studio
                  </Button>
                </div>
              )}
              {sourceMode === 'saved' && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <Field label="Saved prompt" htmlFor="assist-saved" className="min-w-0 flex-1">
                    {workspace.prompts.length === 0 ? (
                      <p className="hint">No saved prompts yet. Save one from Studio, or paste text instead.</p>
                    ) : (
                      <Select
                        id="assist-saved"
                        value={savedPrompt?.id ?? ''}
                        onChange={(e) => {
                          setSavedId(e.target.value);
                          setEdited(false);
                        }}
                        data-testid="assist-saved-select"
                      >
                        {workspace.prompts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Button icon="library" onClick={() => onGo('library')}>
                    Open library
                  </Button>
                </div>
              )}

              <Field
                label={sourceMode === 'paste' ? 'Prompt text' : 'Prompt to work on'}
                htmlFor="assist-text"
                hint={
                  edited
                    ? 'You are editing a copy. Changes here do not touch the Studio draft or the saved prompt.'
                    : 'Follows its source as it changes. Type here to edit a copy for this run only.'
                }
              >
                <Textarea
                  id="assist-text"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setEdited(true);
                    if (sourceMode === 'paste') setPasted(e.target.value);
                  }}
                  rows={5}
                  placeholder="Paste or write the prompt you want to refine. Or switch the source to your Studio draft or a saved prompt."
                  spellCheck={false}
                  className="font-mono text-[0.8rem]"
                  data-testid="assist-text"
                />
              </Field>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.74rem] text-fg-3">
                <span>
                  <span className="num text-fg-2">{chars}</span> chars
                </span>
                <span>
                  <span className="num text-fg-2">{tokens}</span> tokens ≈
                </span>
                {!text.trim() && <span className="text-brass">Nothing to work on yet.</span>}
              </div>
            </div>
          </section>

          <section className="panel mb-5 p-4 sm:p-5">
            <SectionRule index="02" title="Action and models" />
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div className="flex min-w-0 flex-col gap-3 xl:col-span-7">
                <div>
                  <span className="label">Action</span>
                  <Segmented
                    options={ASSIST_ACTIONS.map((a) => ({ id: a.id, label: a.label, icon: ACTION_ICON[a.id] }))}
                    value={action}
                    onChange={setAction}
                    label="Refinement action"
                    testId="assist-action"
                  />
                  <p className="hint mt-2 flex items-start gap-1.5">
                    <Icon name={ACTION_ICON[action]} size={13} className="mt-0.5 flex-none text-accent" />
                    <span>{info.blurb}</span>
                  </p>
                </div>
                {action === 'translate' && (
                  <Field label="Target language" htmlFor="assist-language" className="sm:max-w-60">
                    <Select id="assist-language" value={language} onChange={(e) => setLanguage(e.target.value)} data-testid="assist-language">
                      {LANGUAGES.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                {action === 'obfuscate' && (
                  <Field label="Encoding layer" htmlFor="assist-encoding" className="sm:max-w-60" hint={ENCODINGS.find((e) => e.id === encoding)?.hint}>
                    <Select id="assist-encoding" value={encoding} onChange={(e) => setEncoding(e.target.value as EncodingId)} data-testid="assist-encoding">
                      {ENCODINGS.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </div>
              <div className="min-w-0 xl:col-span-5">
                <span className="label">Models to compare (1–3)</span>
                <TargetsEditor
                  targets={settings.assistTargets}
                  onChange={(next) => patchSettings({ assistTargets: next })}
                  idPrefix="assist-target"
                  addLabel="Add model to compare"
                  emptyHint="Connect a provider first, then pick up to three models to compare."
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              {running ? (
                <Button variant="danger" size="lg" icon="stop" onClick={stop} data-testid="assist-stop">
                  Stop
                </Button>
              ) : (
                <Button variant="primary" size="lg" icon="play" onClick={() => void run()} data-testid="assist-run">
                  Run on {usable.length || 0} model{usable.length === 1 ? '' : 's'}
                </Button>
              )}
              <span className="hidden items-center gap-1.5 text-[0.74rem] text-fg-3 sm:flex">
                <Kbd>⌘</Kbd>
                <Kbd>↵</Kbd> runs
              </span>
              <span className="hint ml-auto">
                {running ? `${info.verb} across ${usable.length} model${usable.length === 1 ? '' : 's'}…` : 'Each model gets the same instruction and streams its own answer.'}
              </span>
            </div>
          </section>

          {results.length === 0 ? (
            <EmptyState
              icon="wand"
              title="Nothing to compare yet"
              body="Pick a source and an action, choose up to three models, then run. Each answer streams into its own column so you can keep the best wording."
              testId="assist-empty"
            />
          ) : (
            <div
              className={cx(
                'grid grid-cols-1 gap-3',
                results.length === 2 && 'lg:grid-cols-2',
                results.length >= 3 && 'md:grid-cols-2 xl:grid-cols-3',
              )}
              data-testid="assist-results"
            >
              {results.map((r) => (
                <ResultColumn key={r.key} result={r} actionLabel={info.label} onReplace={() => applyReplace(r)} onAppend={() => applyAppend(r)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ResultColumn({
  result,
  actionLabel,
  onReplace,
  onAppend,
}: {
  result: SlotResult;
  actionLabel: string;
  onReplace: () => void;
  onAppend: () => void;
}) {
  const r = result;
  return (
    <article className="panel anim-rise flex min-w-0 flex-col overflow-hidden" data-testid="assist-result" data-model={r.model} data-status={r.status}>
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <div className="eyebrow mb-1 truncate">{r.providerLabel}</div>
          <div className="num truncate text-[0.82rem] text-fg" title={r.model}>
            {r.model}
          </div>
        </div>
        {r.status === 'running' && (
          <span className="chip chip-brass flex-none">
            <Icon name="refresh" size={12} className="spin" /> Writing
          </span>
        )}
        {r.status === 'done' && (
          <span className="chip chip-ok flex-none" data-testid="assist-meta">
            {formatMs(r.ms ?? 0)} · {r.tokens ?? 0} tok
          </span>
        )}
        {r.status === 'stopped' && <span className="chip chip-brass flex-none">Stopped</span>}
        {r.status === 'error' && <span className="chip chip-accent flex-none">Failed</span>}
      </div>

      <div className="scroll-thin min-h-[150px] max-h-[46dvh] flex-1 overflow-y-auto px-4 py-3.5" aria-live="polite">
        {r.status === 'error' ? (
          <div role="alert">
            <p className="mb-1 flex items-center gap-1.5 text-[0.84rem] font-medium text-accent">
              <Icon name="alert" size={15} /> The model call failed
            </p>
            <p className="prose-body text-[0.82rem]">{r.error}</p>
          </div>
        ) : r.text ? (
          <pre className={cx('streaming font-mono text-[0.79rem] leading-[1.68] text-fg', r.status === 'running' && 'is-live')} data-testid="assist-output">
            {r.text}
          </pre>
        ) : r.status === 'running' ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            <div className="skeleton h-3 w-[92%]" />
            <div className="skeleton h-3 w-[78%]" />
            <div className="skeleton h-3 w-[85%]" />
            <span className="hint mt-1">Waiting for the first token…</span>
          </div>
        ) : (
          <p className="text-[0.84rem] text-fg-3">No output.</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <CopyButton text={r.text} testId="assist-copy" />
        <Button size="sm" icon="plus" onClick={onAppend} disabled={r.status !== 'done' || !r.text.trim()} data-testid="assist-append">
          Append block
        </Button>
        <Button size="sm" variant="primary" icon="check" onClick={onReplace} disabled={r.status !== 'done' || !r.text.trim()} data-testid="assist-replace" title={`Replace the Studio draft with this ${actionLabel.toLowerCase()} result`}>
          Replace draft
        </Button>
      </div>
    </article>
  );
}

