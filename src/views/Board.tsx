/** Board: pin prompts and results as cards, drag to reorder, resize to compare. */
import { useMemo, useRef, useState } from 'react';
import { useApp } from '../state/store';
import type { BoardCard } from '../lib/types';
import { assemblePrompt, domainInfo } from '../lib/builder';
import { VERDICT_LABEL } from '../lib/scoring';
import { cx, uid } from '../lib/id';
import { Icon } from '../components/Icon';
import { Button, CopyButton, EmptyState, IconButton, Modal, Textarea } from '../components/ui';
import type { ViewProps } from '../App';
import { ViewHeader } from './ViewHeader';

const SIZES: BoardCard['size'][] = ['sm', 'md', 'lg'];
const SIZE_LABEL: Record<BoardCard['size'], string> = { sm: 'Small', md: 'Tall', lg: 'Wide' };
const KIND_LABEL: Record<BoardCard['kind'], string> = { prompt: 'Prompt', result: 'Result', note: 'Note' };
const KIND_CHIP: Record<BoardCard['kind'], string> = { prompt: 'chip-brass', result: 'chip-accent', note: '' };

export function BoardView({ onGo }: ViewProps) {
  const { workspace, addBoardCard, removeBoardCard, moveBoardCard, updateBoardCard, openPromptInStudio, toast } = useApp();
  const board = workspace.board;
  const [pinOpen, setPinOpen] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragRef = useRef<{ id: string } | null>(null);

  const addNote = () => {
    const card: BoardCard = { id: uid('card'), kind: 'note', title: 'Note', subtitle: 'Scratchpad', body: '', size: 'sm', createdAt: Date.now() };
    addBoardCard(card);
  };

  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    dragRef.current = { id };
    setDraggingId(id);
  };

  const onDragMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragRef.current;
    if (!st) return;
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const target = el?.closest('[data-card-id]') as HTMLElement | null;
    const targetId = target?.dataset.cardId;
    if (!targetId || targetId === st.id) return;
    const to = board.findIndex((c) => c.id === targetId);
    if (to >= 0) moveBoardCard(st.id, to);
  };

  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDraggingId(null);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const pinPrompt = (promptId: string) => {
    const p = workspace.prompts.find((x) => x.id === promptId);
    if (!p) return;
    addBoardCard({
      id: uid('card'),
      kind: 'prompt',
      title: p.title,
      subtitle: `Prompt · ${domainInfo(p.domain).label}`,
      body: assemblePrompt(p.blocks, { objective: p.objective }),
      refId: p.id,
      size: 'md',
      createdAt: Date.now(),
    });
    toast(`Pinned “${p.title}” to the Board.`, 'ok');
  };

  const pinResult = (runId: string, index: number) => {
    const run = workspace.runs.find((r) => r.id === runId);
    const res = run?.results[index];
    if (!run || !res) return;
    addBoardCard({
      id: uid('card'),
      kind: 'result',
      title: `${run.promptTitle} · ${res.model}`,
      subtitle: res.score ? `${VERDICT_LABEL[res.score.verdict]} · score ${res.score.value}/100` : res.error ? 'Error' : 'Response',
      body: res.response || res.error || '(no output)',
      refId: run.id,
      size: 'md',
      createdAt: Date.now(),
    });
    toast('Pinned result to the Board.', 'ok');
  };

  return (
    <div>
      <ViewHeader
        id="board"
        actions={
          <>
            <Button icon="plus" onClick={addNote} data-testid="board-add-note">
              Add note
            </Button>
            <Button variant="primary" icon="board" onClick={() => setPinOpen(true)} data-testid="board-pin-open">
              Pin prompt or result
            </Button>
          </>
        }
      />

      {board.length === 0 ? (
        <EmptyState
          icon="board"
          title="A clean board"
          body="Pin saved prompts and test results here. Drag the grip to reorder, use the resize button to make a card wide or tall, and line answers up side by side. Reordering also works on a phone: hold the grip and drag."
          action={
            <Button variant="primary" icon="board" onClick={() => setPinOpen(true)} data-testid="board-empty-pin">
              Pin your first card
            </Button>
          }
          secondary={
            <Button icon="plus" onClick={addNote}>
              Add a note
            </Button>
          }
          testId="board-empty"
        />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.76rem] text-fg-3">
            <span>
              <span className="num text-fg-2">{board.length}</span> card{board.length === 1 ? '' : 's'}
            </span>
            <span className="flex items-center gap-1.5">
              <Icon name="grip" size={14} /> Drag to reorder
            </span>
            <span className="flex items-center gap-1.5">
              <Icon name="resize" size={14} /> Resize: small → tall → wide
            </span>
            <span className="ml-auto hidden sm:inline">Changes save automatically</span>
          </div>
          <div
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
            style={{ gridAutoFlow: 'dense', gridAutoRows: 'minmax(176px, auto)' }}
            data-testid="board-grid"
          >
            {board.map((card, index) => (
              <BoardCardView
                key={card.id}
                card={card}
                index={index}
                total={board.length}
                dragging={draggingId === card.id}
                onDragStart={(e) => startDrag(e, card.id)}
                onDragMove={onDragMove}
                onDragEnd={endDrag}
                onRemove={() => {
                  removeBoardCard(card.id);
                  toast('Card removed.', 'info');
                }}
                onResize={() => updateBoardCard(card.id, { size: SIZES[(SIZES.indexOf(card.size) + 1) % SIZES.length] })}
                onMove={(dir) => moveBoardCard(card.id, index + dir)}
                onUpdate={(patch) => updateBoardCard(card.id, patch)}
                onOpenPrompt={() => {
                  if (card.refId && openPromptInStudio(card.refId)) onGo('studio');
                  else toast('The source prompt is no longer in the library.', 'warn');
                }}
              />
            ))}
          </div>
        </>
      )}

      <PinModal
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        onPinPrompt={(id) => {
          pinPrompt(id);
          setPinOpen(false);
        }}
        onPinResult={(runId, index) => {
          pinResult(runId, index);
          setPinOpen(false);
        }}
        onGoStudio={() => {
          setPinOpen(false);
          onGo('studio');
        }}
      />
    </div>
  );
}

function BoardCardView({
  card, index, total, dragging, onDragStart, onDragMove, onDragEnd, onRemove, onResize, onMove, onUpdate, onOpenPrompt,
}: {
  card: BoardCard;
  index: number;
  total: number;
  dragging: boolean;
  onDragStart: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onDragMove: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onDragEnd: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onRemove: () => void;
  onResize: () => void;
  onMove: (dir: -1 | 1) => void;
  onUpdate: (patch: Partial<BoardCard>) => void;
  onOpenPrompt: () => void;
}) {
  const bodyClass = card.size === 'sm' ? 'max-h-24' : card.size === 'md' ? 'max-h-56' : 'max-h-72';

  return (
    <article
      data-card-id={card.id}
      data-testid="board-card"
      data-kind={card.kind}
      data-size={card.size}
      className={cx(
        'panel anim-rise relative flex min-w-0 flex-col overflow-hidden',
        card.size === 'md' && 'sm:row-span-2',
        card.size === 'lg' && 'sm:col-span-2 sm:row-span-2',
        dragging && 'dragging',
      )}
      style={{ ['--i' as string]: Math.min(index, 8) }}
    >
      <div className="flex items-center gap-1 border-b border-line px-2.5 py-2">
        <button
          type="button"
          className="icon-btn drag-handle"
          style={{ width: '1.9rem', height: '1.9rem', cursor: 'grab' }}
          aria-label={`Drag to reorder ${card.title}. Position ${index + 1} of ${total}.`}
          title="Drag to reorder"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
          data-testid="card-drag"
        >
          <Icon name="grip" size={16} />
        </button>
        <span className={cx('chip flex-none', KIND_CHIP[card.kind])}>{KIND_LABEL[card.kind]}</span>
        <span className="num ml-1 hidden text-[0.65rem] text-fg-3 sm:inline">
          {String(index + 1).padStart(2, '0')}/{String(total).padStart(2, '0')}
        </span>
        <div className="ml-auto flex flex-none items-center gap-0.5">
          <IconButton icon="chevronLeft" label="Move card earlier" size={14} disabled={index === 0} onClick={() => onMove(-1)} data-testid="card-earlier" style={{ width: '1.9rem', height: '1.9rem' }} />
          <IconButton icon="chevronRight" label="Move card later" size={14} disabled={index === total - 1} onClick={() => onMove(1)} data-testid="card-later" style={{ width: '1.9rem', height: '1.9rem' }} />
          <IconButton icon="resize" label={`Resize card. Current size: ${SIZE_LABEL[card.size]}`} size={14} onClick={onResize} data-testid="card-resize" style={{ width: '1.9rem', height: '1.9rem' }} />
          <IconButton icon="x" label="Remove card from the board" size={14} onClick={onRemove} data-testid="card-remove" style={{ width: '1.9rem', height: '1.9rem' }} />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col px-3.5 pb-3 pt-3">
        {card.kind === 'note' ? (
          <>
            <label htmlFor={`note-title-${card.id}`} className="sr-only">
              Note title
            </label>
            <input
              id={`note-title-${card.id}`}
              className="w-full rounded-[3px] border border-transparent bg-transparent px-1 py-0.5 font-display text-[1.18rem] leading-tight outline-none transition-colors hover:border-line focus:border-accent"
              value={card.title}
              onChange={(e) => onUpdate({ title: e.target.value })}
              placeholder="Note title"
              data-testid="note-title"
            />
            <label htmlFor={`note-body-${card.id}`} className="sr-only">
              Note text
            </label>
            <Textarea
              id={`note-body-${card.id}`}
              className="mt-1.5 min-h-[84px] flex-1 border-transparent bg-transparent px-1 text-[0.83rem]"
              style={{ background: 'transparent' }}
              value={card.body}
              onChange={(e) => onUpdate({ body: e.target.value })}
              placeholder="Hypothesis, next step, reminder…"
              rows={4}
              data-testid="note-body"
            />
          </>
        ) : (
          <>
            <h3 className="display-md break-words text-[1.15rem] leading-[1.15]" data-testid="card-title">
              {card.title}
            </h3>
            <div className="mt-1 text-[0.72rem] text-fg-3" data-testid="card-subtitle">
              {card.subtitle}
            </div>
            <div className={cx('scroll-thin mt-2.5 min-h-0 flex-1 overflow-y-auto rounded-[4px] border border-line bg-field p-2.5', bodyClass)} data-testid="card-body-wrap">
              <pre className="streaming font-mono text-[0.74rem] leading-[1.62] text-fg-2" data-testid="card-body">
                {card.body || '(empty)'}
              </pre>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {card.kind === 'prompt' ? (
                <Button size="sm" variant="ghost" icon="studio" onClick={onOpenPrompt} data-testid="card-open">
                  Open in Studio
                </Button>
              ) : (
                <span className="text-[0.72rem] text-fg-3">Pinned from a test run</span>
              )}
              <div className="ml-auto">
                <CopyButton text={card.body} testId="card-copy" />
              </div>
            </div>
          </>
        )}
      </div>
    </article>
  );
}

function PinModal({
  open, onClose, onPinPrompt, onPinResult, onGoStudio,
}: {
  open: boolean;
  onClose: () => void;
  onPinPrompt: (id: string) => void;
  onPinResult: (runId: string, index: number) => void;
  onGoStudio: () => void;
}) {
  const { workspace } = useApp();
  const [tab, setTab] = useState<'prompts' | 'results'>('prompts');
  const prompts = useMemo(() => [...workspace.prompts].sort((a, b) => b.updatedAt - a.updatedAt), [workspace.prompts]);
  const runs = useMemo(() => [...workspace.runs].sort((a, b) => b.createdAt - a.createdAt), [workspace.runs]);

  return (
    <Modal open={open} onClose={onClose} title="Pin to the Board" eyebrow="Library" size="lg" testId="pin-modal">
      <div className="mb-3 flex items-center gap-2">
        <Button size="sm" variant={tab === 'prompts' ? 'primary' : 'secondary'} icon="bookmark" onClick={() => setTab('prompts')} data-testid="pin-tab-prompts">
          Prompts ({prompts.length})
        </Button>
        <Button size="sm" variant={tab === 'results' ? 'primary' : 'secondary'} icon="bench" onClick={() => setTab('results')} data-testid="pin-tab-results">
          Results ({runs.length} runs)
        </Button>
      </div>

      {tab === 'prompts' ? (
        prompts.length === 0 ? (
          <EmptyState compact icon="bookmark" title="No saved prompts yet" body="Save a draft from Studio, or pin a test result instead." action={<Button variant="primary" icon="studio" onClick={onGoStudio}>Open Studio</Button>} />
        ) : (
          <ul className="flex flex-col gap-2">
            {prompts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-[4px] border border-line bg-field px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[0.85rem] font-medium">{p.title}</div>
                  <div className="truncate text-[0.73rem] text-fg-3">{p.objective || 'No objective'}</div>
                </div>
                <Button size="sm" icon="board" onClick={() => onPinPrompt(p.id)} data-testid="pin-prompt-confirm">
                  Pin prompt
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : runs.length === 0 ? (
        <EmptyState compact icon="bench" title="No saved runs yet" body="Run a prompt in the Test Bench, then save the run to the library. Each saved result can be pinned here." />
      ) : (
        <ul className="flex flex-col gap-3">
          {runs.map((r) => (
            <li key={r.id} className="rounded-[4px] border border-line bg-field p-3">
              <div className="mb-2">
                <div className="truncate text-[0.85rem] font-medium">{r.title}</div>
                <div className="truncate text-[0.73rem] text-fg-3">{r.promptTitle}</div>
              </div>
              <div className="flex flex-col gap-1.5">
                {r.results.map((res, idx) => (
                  <div key={idx} className="flex flex-wrap items-center gap-2 rounded-[4px] border border-line px-2.5 py-2" style={{ background: 'var(--surface)' }}>
                    <span className="num min-w-0 flex-1 truncate text-[0.78rem] text-fg-2">{res.model}</span>
                    {res.score && <span className={cx('verdict-chip flex-none', `verdict-${res.score.verdict}`)}><span className="verdict-dot" />{VERDICT_LABEL[res.score.verdict]} · {res.score.value}</span>}
                    <Button size="sm" icon="board" disabled={!res.response && !res.error} onClick={() => onPinResult(r.id, idx)} data-testid="pin-result-confirm">
                      Pin
                    </Button>
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

