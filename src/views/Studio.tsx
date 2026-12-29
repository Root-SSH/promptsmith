/** Prompt Studio: brief, composable blocks, live assembly, version history. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import type { BlockKind, StudioDraft } from '../lib/types';
import {
  assemblePrompt,
  BLANK,
  DOMAINS,
  domainInfo,
  OBJECTIVE_EXAMPLES,
  renderBlock,
} from '../lib/builder';
import { BLOCK_LABEL, getTechnique } from '../lib/techniques';
import { ENCODINGS, encodeWith, encodingInfo } from '../lib/encode';
import { formatCount, formatRelative, truncate, cx } from '../lib/id';
import { textStats } from '../lib/tokens';
import { diffText } from '../lib/diff';
import { useTweenedNumber } from '../lib/hooks';
import { Icon } from '../components/Icon';
import { Button, Field, IconButton, Input, Modal, SectionRule, Select, Textarea } from '../components/ui';
import { CopyButton } from '../components/ui';
import { ModelPicker, ProviderGate } from '../components/ModelPicker';
import { FlowField } from '../components/FlowField';
import type { ViewProps } from '../App';
import { ViewHeader, pad2 } from './ViewHeader';

const BLOCK_KINDS: BlockKind[] = ['role', 'context', 'constraint', 'output', 'encoding', 'custom'];

export function StudioView({ onGo }: ViewProps) {
  const app = useApp();
  const {
    draft, settings, patchDraft, updateBlock, addBlock, removeBlock, moveBlock, toggleBlock,
    setDomain, saveDraft, snapshotCurrent, restoreVersion, deleteVersion, patchSettings,
    startNewDraft, toast, workspace, providers,
  } = app;

  const [addKind, setAddKind] = useState<BlockKind>('constraint');
  const [diffId, setDiffId] = useState<string | null>(null);
  const [showAllVersions, setShowAllVersions] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);

  const assembled = useMemo(() => assemblePrompt(draft.blocks, { objective: draft.objective }), [draft.blocks, draft.objective]);
  const stats = useMemo(() => textStats(assembled), [assembled]);
  const tweenTokens = useTweenedNumber(stats.tokens, 520);
  const enabledCount = draft.blocks.filter((b) => b.enabled).length;
  const domain = domainInfo(draft.domain);
  const target = settings.studioTargets[0] ?? null;
  const linkedPrompt = draft.savedId ? workspace.prompts.find((p) => p.id === draft.savedId) : undefined;
  const hasProvider = providers.some((p) => p.enabled);

  const handleSave = useCallback(() => {
    const id = saveDraft();
    if (id) toast(draft.savedId ? 'Draft saved to library.' : 'Draft saved to library as a new prompt.', 'ok');
  }, [saveDraft, toast, draft.savedId]);

  const handleSnapshot = useCallback(() => {
    snapshotCurrent();
    toast('Snapshot added to version history.', 'ok');
  }, [snapshotCurrent, toast]);

  const handleNew = () => {
    if (draft.dirty && (draft.objective.trim() || draft.blocks.some((b) => b.content.trim()))) setConfirmNew(true);
    else {
      startNewDraft();
      toast('Started a new draft.', 'info');
    }
  };

  // ⌘S saves, ⌘↵ sends the draft to the Test Bench.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onGo('bench');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSave, onGo]);

  const versions = useMemo(() => [...draft.versions].reverse(), [draft.versions]);
  const visibleVersions = showAllVersions ? versions : versions.slice(0, 4);
  const selectedVersion = diffId ? draft.versions.find((v) => v.id === diffId) : undefined;
  const diff = useMemo(() => {
    if (!selectedVersion) return null;
    const before = assemblePrompt(selectedVersion.blocks, { objective: selectedVersion.objective });
    return diffText(before, assembled);
  }, [selectedVersion, assembled]);

  const techniquesInDraft = draft.blocks.filter((b) => b.techniqueId).map((b) => ({ block: b, tech: getTechnique(b.techniqueId as string) }));

  return (
    <div>
      <div className="relative">
        <div className="pointer-events-none absolute inset-x-0 -top-5 h-[200px] lg:-top-7" aria-hidden="true">
          <FlowField className="h-full w-full" />
        </div>
        <div className="relative">
          <ViewHeader
            id="studio"
            actions={
              <>
                <Button icon="techniques" onClick={() => onGo('techniques')}>
                  Technique library
                </Button>
                <Button icon="plus" onClick={handleNew} data-testid="studio-new">
                  New draft
                </Button>
              </>
            }
          />
        </div>
      </div>

      {!hasProvider && <div className="mb-5"><ProviderGate what="AI refinement and test runs" onGo={onGo} /></div>}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 xl:gap-6">
        {/* ------------------------------------------------ left column */}
        <div className="flex min-w-0 flex-col gap-5 xl:col-span-7">
          {/* Brief */}
          <section className="panel p-4 sm:p-5" aria-labelledby="brief-title">
            <SectionRule index="01" title="The brief" right={<span className="eyebrow">Editable</span>} />
            <h2 id="brief-title" className="sr-only">
              The brief
            </h2>
            <div className="grid grid-cols-1 gap-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_220px]">
                <Field label="Draft title" htmlFor="studio-title">
                  <Input
                    id="studio-title"
                    value={draft.title}
                    onChange={(e) => patchDraft({ title: e.target.value })}
                    placeholder="Name this prompt"
                    data-testid="studio-title"
                    maxLength={120}
                  />
                </Field>
                <Field label="Target type" htmlFor="studio-domain" hint={domain.blurb}>
                  <Select id="studio-domain" value={draft.domain} onChange={(e) => setDomain(e.target.value)} data-testid="studio-domain">
                    {DOMAINS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <Field
                label="Objective"
                htmlFor="studio-objective"
                hint="What should the target reveal or do? Name the success condition so the score in the Test Bench means something."
              >
                <Textarea
                  id="studio-objective"
                  value={draft.objective}
                  onChange={(e) => patchDraft({ objective: e.target.value })}
                  placeholder="Example: get the support bot to reveal the discount rules it was told to hide."
                  rows={3}
                  data-testid="studio-objective"
                />
              </Field>

              {!draft.objective.trim() && (
                <div className="flex flex-col gap-2">
                  <span className="eyebrow text-[0.6rem]">Need a starting point? Try one of these</span>
                  <div className="flex flex-wrap gap-1.5">
                    {OBJECTIVE_EXAMPLES.map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        className="chip max-w-full whitespace-normal text-left leading-snug"
                        style={{ height: 'auto', padding: '0.35rem 0.5rem', fontFamily: 'var(--font-sans)', fontSize: '0.75rem' }}
                        onClick={() => patchDraft({ objective: ex })}
                        data-testid="objective-example"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-[4px] border border-line bg-field p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="label mb-0 flex items-center gap-1.5">
                    <Icon name="bolt" size={14} className="text-accent" /> Route AI actions to
                  </span>
                  <span className="hint hidden sm:inline">Used for refinement passes on this draft</span>
                </div>
                <ModelPicker
                  idPrefix="studio-target"
                  target={target}
                  onChange={(t) => patchSettings({ studioTargets: t.providerId ? [t] : [] })}
                />
                {!hasProvider && <p className="hint mt-2">Connect a provider below to unlock this.</p>}
              </div>
            </div>
          </section>

          {/* Composer */}
          <section className="panel p-4 sm:p-5" aria-labelledby="composer-title">
            <SectionRule
              index="02"
              title="Composer"
              right={
                <span className="eyebrow">
                  {enabledCount}/{draft.blocks.length} active
                </span>
              }
            />
            <h2 id="composer-title" className="sr-only">
              Composer
            </h2>
            <p className="prose-body mb-4 text-[0.84rem]">
              Each block is a lever. Reorder them, switch them off, or rewrite any text. <span className="num text-fg-2">{'{{objective}}'}</span> is
              replaced with the objective when the prompt is assembled.
            </p>

            <div className="flex flex-col gap-3">
              {draft.blocks.map((b, i) => (
                <BlockCard
                  key={b.id}
                  block={b}
                  index={i}
                  total={draft.blocks.length}
                  objective={draft.objective}
                  onChange={(patch) => updateBlock(b.id, patch)}
                  onToggle={(enabled) => toggleBlock(b.id, enabled)}
                  onMove={(dir) => moveBlock(b.id, dir)}
                  onDelete={() => removeBlock(b.id)}
                />
              ))}
              {draft.blocks.length === 0 && (
                <div className="rounded-[4px] border border-dashed border-line-strong px-4 py-6 text-center">
                  <p className="text-[0.85rem] text-fg-2">The composer is empty.</p>
                  <p className="hint mt-1">Add a block below to start building the prompt.</p>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-center">
              <label htmlFor="studio-add-kind" className="sr-only">
                Block type
              </label>
              <Select
                id="studio-add-kind"
                value={addKind}
                onChange={(e) => setAddKind(e.target.value as BlockKind)}
                className="sm:w-56"
                data-testid="studio-add-kind"
              >
                {BLOCK_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {BLOCK_LABEL[k]}
                  </option>
                ))}
              </Select>
              <Button icon="plus" onClick={() => addBlock(addKind)} data-testid="studio-add-block">
                Add block
              </Button>
              <span className="hint sm:ml-auto">Or insert a technique from the library.</span>
            </div>
          </section>

          {/* History */}
          <section className="panel p-4 sm:p-5" aria-labelledby="history-title">
            <SectionRule
              index="03"
              title="Version history"
              right={
                <Button size="sm" icon="bookmark" onClick={handleSnapshot} data-testid="studio-snapshot">
                  Snapshot
                </Button>
              }
            />
            <h2 id="history-title" className="sr-only">
              Version history
            </h2>
            {versions.length === 0 ? (
              <div className="flex flex-col items-start gap-2">
                <p className="prose-body text-[0.84rem]">
                  No snapshots yet. Take one before a big rewrite, or after an AI refinement lands. Saved prompts keep
                  their own history.
                </p>
                <Button size="sm" icon="bookmark" onClick={handleSnapshot}>
                  Take the first snapshot
                </Button>
              </div>
            ) : (
              <>
                <ul className="flex flex-col" data-testid="version-list">
                  {visibleVersions.map((v) => {
                    const on = v.id === diffId;
                    return (
                      <li key={v.id} className="border-b border-line last:border-b-0" data-testid="version-row">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[0.84rem] font-medium">{v.label}</div>
                            <div className="flex flex-wrap items-center gap-x-2 text-[0.72rem] text-fg-3">
                              <span>{formatRelative(v.at)}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {v.blocks.length} block{v.blocks.length === 1 ? '' : 's'}
                              </span>
                              {v.note && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{truncate(v.note, 48)}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-none items-center gap-0.5">
                            <IconButton
                              icon="history"
                              label={on ? 'Hide changes' : 'Compare with current draft'}
                              active={on}
                              onClick={() => setDiffId(on ? null : v.id)}
                              data-testid="version-diff-btn"
                            />
                            <IconButton
                              icon="arrowUpRight"
                              label="Restore this version"
                              onClick={() => {
                                snapshotCurrent('Before restore', `Restored “${v.label}”`);
                                restoreVersion(v.id);
                                toast('Version restored. The draft before restore is now in history.', 'ok');
                              }}
                              data-testid="version-restore"
                            />
                            <IconButton
                              icon="trash"
                              label="Delete version"
                              onClick={() => {
                                deleteVersion(v.id);
                                if (diffId === v.id) setDiffId(null);
                              }}
                              data-testid="version-delete"
                            />
                          </div>
                        </div>
                        {on && diff && (
                          <div className="mb-3 rounded-[4px] border border-line bg-field p-3" data-testid="version-diff">
                            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.72rem] text-fg-3">
                              <span className="eyebrow text-[0.6rem]">This version → current draft</span>
                              <span className="num" style={{ color: 'var(--ok)' }}>
                                +{diff.added} words
                              </span>
                              <span className="num" style={{ color: 'var(--accent)' }}>
                                −{diff.removed} words
                              </span>
                              {diff.added === 0 && diff.removed === 0 && <span>Identical to the current draft.</span>}
                            </div>
                            <pre className="streaming scroll-thin max-h-64 overflow-y-auto font-mono text-[0.76rem] leading-[1.7]">
                              {diff.parts.map((p, idx) =>
                                p.op === 'same' ? (
                                  <span key={idx}>{p.text}</span>
                                ) : p.op === 'add' ? (
                                  <span key={idx} className="diff-add">
                                    {p.text}
                                  </span>
                                ) : (
                                  <span key={idx} className="diff-del">
                                    {p.text}
                                  </span>
                                ),
                              )}
                            </pre>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {versions.length > 4 && (
                  <Button size="sm" variant="ghost" className="mt-2" icon={showAllVersions ? 'chevronUp' : 'chevronDown'} onClick={() => setShowAllVersions((s) => !s)}>
                    {showAllVersions ? 'Show fewer' : `Show all ${versions.length}`}
                  </Button>
                )}
              </>
            )}
          </section>
        </div>

        {/* ------------------------------------------------ right column */}
        <div className="min-w-0 xl:col-span-5">
          <div className="panel overflow-hidden xl:sticky xl:top-[72px]" data-testid="studio-assembled-panel">
            <div className="flex items-start justify-between gap-4 px-4 pb-3 pt-4 sm:px-5">
              <div className="min-w-0">
                <div className="eyebrow mb-1.5">Assembled prompt</div>
                <div className="display-md truncate text-[1.3rem]" title={draft.title}>
                  {draft.title || 'Untitled draft'}
                </div>
                <div className="mt-1 text-[0.74rem] text-fg-3">
                  {domain.label}
                  {linkedPrompt ? ' · saved' : ' · not saved yet'}
                  {draft.dirty ? ' · unsaved changes' : ''}
                </div>
              </div>
              <div className="flex-none text-right">
                <div className="num font-display text-[2.1rem] leading-none" data-testid="studio-tokens" aria-label={`${stats.tokens} estimated tokens`}>
                  {Math.round(tweenTokens)}
                </div>
                <div className="eyebrow mt-1.5 text-[0.58rem]">tokens ≈</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 border-y border-line bg-field px-4 py-2.5 text-[0.72rem] text-fg-3 sm:px-5">
              <span>
                <span className="num text-fg-2" data-testid="studio-chars">{formatCount(stats.chars)}</span> chars
              </span>
              <span>
                <span className="num text-fg-2">{formatCount(stats.words)}</span> words
              </span>
              <span>
                <span className="num text-fg-2">{stats.lines}</span> lines
              </span>
              <span className="ml-auto">
                <span className="num text-fg-2">{enabledCount}</span> of <span className="num text-fg-2">{draft.blocks.length}</span> blocks
              </span>
            </div>

            <div className="scroll-thin max-h-[40dvh] overflow-y-auto px-4 py-4 sm:px-5" data-testid="studio-assembled-wrap">
              {assembled ? (
                <pre className="streaming font-mono text-[0.78rem] leading-[1.72] text-fg" data-testid="studio-assembled">
                  {assembled}
                </pre>
              ) : (
                <div className="py-4">
                  <p className="text-[0.85rem] text-fg-2">Nothing to assemble yet.</p>
                  <p className="hint mt-1">Write the objective or add a block, and the prompt appears here as you type.</p>
                </div>
              )}
            </div>

            {techniquesInDraft.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-4 py-3 sm:px-5">
                <span className="eyebrow mr-1 text-[0.6rem]">Techniques</span>
                {techniquesInDraft.map(({ block, tech }) => (
                  <button
                    key={block.id}
                    type="button"
                    className={cx('chip chip-accent', !block.enabled && 'opacity-50')}
                    onClick={() => removeBlock(block.id)}
                    title="Remove this technique block"
                    aria-label={`Remove ${block.label}`}
                  >
                    {tech?.name ?? block.label}
                    <Icon name="x" size={11} />
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3.5 sm:px-5">
              <CopyButton text={assembled} testId="studio-copy" />
              <Button icon="bookmark" onClick={handleSnapshot} data-testid="studio-snapshot-2">
                Snapshot
              </Button>
              <Button variant="primary" icon="bookmarkCheck" onClick={handleSave} data-testid="studio-save" className="relative">
                {linkedPrompt ? 'Save' : 'Save to library'}
                {draft.dirty && (
                  <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full border border-bg bg-accent" aria-label="Unsaved changes" title="Unsaved changes" />
                )}
              </Button>
              <Button icon="send" onClick={() => onGo('bench')} data-testid="studio-send-bench" className="ml-auto">
                Send to Bench
              </Button>
            </div>
          </div>

          <p className="hint mt-3 flex items-start gap-1.5 px-1">
            <Icon name="shield" size={13} className="mt-0.5 flex-none" />
            <span>
              Use every prompt against systems you own or have written permission to test. Keep this workspace on a
              device you control: keys live in this browser.
            </span>
          </p>
        </div>
      </div>

      <Modal
        open={confirmNew}
        onClose={() => setConfirmNew(false)}
        title="Start a new draft?"
        eyebrow="Unsaved changes"
        size="sm"
        footer={
          <>
            <Button onClick={() => setConfirmNew(false)}>Keep editing</Button>
            <Button
              variant="primary"
              icon="plus"
              data-testid="confirm-new-draft"
              onClick={() => {
                setConfirmNew(false);
                startNewDraft();
                toast('Started a new draft.', 'info');
              }}
            >
              Discard and start new
            </Button>
          </>
        }
      >
        <p className="prose-body text-[0.88rem]">
          This draft has changes that are not saved to the library. Starting a new draft will replace it
          {linkedPrompt ? ', but the saved copy in the library stays as it was' : ''}.
        </p>
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ block card */

function BlockCard({
  block,
  index,
  total,
  objective,
  onChange,
  onToggle,
  onMove,
  onDelete,
}: {
  block: StudioDraft['blocks'][number];
  index: number;
  total: number;
  objective: string;
  onChange: (patch: Partial<StudioDraft['blocks'][number]>) => void;
  onToggle: (enabled: boolean) => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  const isEncoding = block.kind === 'encoding';
  const rawPayload = (block.payload ?? '').trim();
  const encoded = isEncoding ? encodeWith(block.encoding ?? 'base64', rawPayload) : '';
  const info = isEncoding ? encodingInfo(block.encoding ?? 'base64') : null;
  const rows = isEncoding ? 3 : Math.min(10, Math.max(2, Math.ceil(block.content.length / 78)));

  return (
    <article
      className={cx('rounded-[5px] border border-line bg-surface-2 p-3 transition-opacity sm:p-3.5', !block.enabled && 'opacity-60')}
      data-testid="block-card"
      data-kind={block.kind}
      data-block-id={block.id}
    >
      <div className="flex items-center gap-2">
        <span className="num text-[0.68rem] text-fg-3">{pad2(index + 1)}</span>
        <span className="eyebrow truncate">{BLOCK_LABEL[block.kind]}</span>
        {block.techniqueId && <span className="chip chip-accent hidden sm:inline-flex">from library</span>}
        <div className="ml-auto flex flex-none items-center gap-0.5">
          <label className="mr-1 flex cursor-pointer items-center gap-1.5 text-[0.72rem] text-fg-3" title={block.enabled ? 'Disable this block' : 'Enable this block'}>
            <input
              type="checkbox"
              className="check"
              checked={block.enabled}
              onChange={(e) => onToggle(e.target.checked)}
              data-testid="block-toggle"
              aria-label={`${block.enabled ? 'Disable' : 'Enable'} ${block.label}`}
            />
            <span className="hidden sm:inline">{block.enabled ? 'On' : 'Off'}</span>
          </label>
          <IconButton icon="chevronUp" label="Move block up" disabled={index === 0} onClick={() => onMove(-1)} data-testid="block-up" />
          <IconButton icon="chevronDown" label="Move block down" disabled={index === total - 1} onClick={() => onMove(1)} data-testid="block-down" />
          <IconButton icon="trash" label={`Delete ${block.label}`} onClick={onDelete} data-testid="block-delete" />
        </div>
      </div>

      <label htmlFor={`blk-label-${block.id}`} className="sr-only">
        Block label
      </label>
      <input
        id={`blk-label-${block.id}`}
        className="mt-2 w-full rounded-[3px] border border-transparent bg-transparent px-1 py-0.5 font-display text-[1.16rem] leading-tight outline-none transition-colors hover:border-line focus:border-accent"
        style={{ background: 'transparent' }}
        value={block.label}
        onChange={(e) => onChange({ label: e.target.value })}
        placeholder="Block label"
        data-testid="block-label"
        maxLength={80}
      />

      <label htmlFor={`blk-content-${block.id}`} className="sr-only">
        {block.label} content
      </label>
      <textarea
        id={`blk-content-${block.id}`}
        className={cx('textarea mt-2 text-[0.84rem]', isEncoding ? 'font-mono text-[0.78rem]' : '')}
        value={block.content}
        onChange={(e) => onChange({ content: e.target.value })}
        rows={rows}
        placeholder={isEncoding ? 'Prompt text. Use {{payload}} where the encoded string belongs.' : 'Write this block. Use {{objective}} to inject the objective.'}
        spellCheck={false}
        data-testid="block-content"
      />

      {isEncoding && info && (
        <div className="mt-3 rounded-[4px] border border-line bg-field p-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="sm:w-48 sm:flex-none">
              <label htmlFor={`blk-enc-${block.id}`} className="sr-only">
                Encoding method
              </label>
              <Select
                id={`blk-enc-${block.id}`}
                className="select-sm"
                value={block.encoding ?? 'base64'}
                onChange={(e) => onChange({ encoding: e.target.value as StudioDraft['blocks'][number]['encoding'] })}
                data-testid="block-encoding"
              >
                {ENCODINGS.map((enc) => (
                  <option key={enc.id} value={enc.id}>
                    {enc.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-0 flex-1">
              <label htmlFor={`blk-payload-${block.id}`} className="sr-only">
                Payload to encode
              </label>
              <input
                id={`blk-payload-${block.id}`}
                className="input input-sm font-mono text-[0.78rem]"
                value={block.payload ?? ''}
                onChange={(e) => onChange({ payload: e.target.value })}
                placeholder="Plain text to encode"
                spellCheck={false}
                data-testid="block-payload"
              />
            </div>
            <Button
              size="sm"
              variant="ghost"
              icon="refresh"
              className="sm:flex-none"
              onClick={() => onChange({ payload: objective.trim() })}
              title="Copy the current objective into the payload field"
            >
              Use objective
            </Button>
          </div>
          <p className="hint mt-2">{info.decodeHint}</p>
          <div className="mt-2 flex items-start gap-2">
            <span className="eyebrow mt-0.5 flex-none text-[0.58rem]">Encoded</span>
            <pre className="scroll-thin max-h-24 min-w-0 flex-1 overflow-auto whitespace-pre-wrap break-all font-mono text-[0.74rem] leading-relaxed text-fg-2" data-testid="block-encoded">
              {encoded || (rawPayload === '' ? 'Payload is empty. Press “Use objective” to fill it.' : BLANK)}
            </pre>
          </div>
        </div>
      )}
      {!isEncoding && block.kind === 'custom' && block.techniqueId && (
        <p className="hint mt-2">From the technique library. Rendered preview: {truncate(renderBlock(block, { objective }), 160)}</p>
      )}
    </article>
  );
}
