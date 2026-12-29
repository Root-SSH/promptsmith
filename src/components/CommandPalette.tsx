/** Ctrl/Cmd+K command palette: views, saved prompts, chains, techniques, actions. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../state/store';
import { TECHNIQUES, CATEGORY_LABEL } from '../lib/techniques';
import { mailbox } from '../lib/mailbox';
import type { ViewId } from '../lib/types';
import { cx, downloadText } from '../lib/id';
import { Icon, type IconName } from './Icon';
import { Kbd } from './ui';
import { VIEW_META } from '../views/meta';

interface PaletteItem {
  key: string;
  group: string;
  label: string;
  hint?: string;
  icon: IconName;
  keywords?: string;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onGo,
  onShortcuts,
}: {
  open: boolean;
  onClose: () => void;
  onGo: (view: ViewId) => void;
  onShortcuts: () => void;
}) {
  const app = useApp();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!open) return [];
    const list: PaletteItem[] = [];

    for (const v of VIEW_META) {
      list.push({
        key: `view-${v.id}`,
        group: 'Views',
        label: v.label,
        hint: v.blurb,
        icon: v.icon,
        keywords: `go open view ${v.id} ${v.group}`,
        run: () => onGo(v.id),
      });
    }

    for (const p of [...app.workspace.prompts].sort((a, b) => b.updatedAt - a.updatedAt)) {
      list.push({
        key: `prompt-${p.id}`,
        group: 'Saved prompts',
        label: p.title,
        hint: p.objective || 'No objective yet',
        icon: 'bookmark',
        keywords: `prompt saved ${p.tags.join(' ')} ${p.techniqueIds.join(' ')}`,
        run: () => {
          app.openPromptInStudio(p.id);
          app.toast(`Opened “${p.title}” in Studio.`, 'ok');
          onGo('studio');
        },
      });
    }

    for (const c of [...app.workspace.chains].sort((a, b) => b.updatedAt - a.updatedAt)) {
      list.push({
        key: `chain-${c.id}`,
        group: 'Chains',
        label: c.title,
        hint: `${c.steps.length} step${c.steps.length === 1 ? '' : 's'}`,
        icon: 'chains',
        keywords: `chain attack sequence ${c.tags.join(' ')}`,
        run: () => {
          mailbox.chainId = c.id;
          onGo('chains');
        },
      });
    }

    for (const t of TECHNIQUES) {
      list.push({
        key: `tech-${t.id}`,
        group: 'Techniques',
        label: t.name,
        hint: `${CATEGORY_LABEL[t.category]} · ${t.risk} risk`,
        icon: 'techniques',
        keywords: `technique insert ${t.id} ${t.tags.join(' ')} ${t.category}`,
        run: () => {
          const ok = app.insertTechnique(t.id);
          app.toast(ok ? `Inserted “${t.name}” into the draft.` : 'Technique not found.', ok ? 'ok' : 'error');
          if (ok) onGo('studio');
        },
      });
    }

    list.push(
      {
        key: 'action-theme',
        group: 'Actions',
        label: `Switch to ${app.settings.theme === 'dark' ? 'light' : 'dark'} theme`,
        icon: app.settings.theme === 'dark' ? 'sun' : 'moon',
        keywords: 'theme appearance dark light mode toggle',
        run: () => app.toggleTheme(),
      },
      {
        key: 'action-new-draft',
        group: 'Actions',
        label: 'New draft',
        icon: 'plus',
        keywords: 'new draft reset studio clear',
        run: () => {
          app.startNewDraft();
          app.toast('Started a new draft.', 'info');
          onGo('studio');
        },
      },
      {
        key: 'action-save',
        group: 'Actions',
        label: 'Save current draft to library',
        icon: 'bookmark',
        keywords: 'save draft library persist',
        run: () => {
          const id = app.saveDraft();
          app.toast(id ? 'Draft saved to library.' : 'Nothing to save.', id ? 'ok' : 'warn');
        },
      },
      {
        key: 'action-export',
        group: 'Actions',
        label: 'Export library as JSON',
        icon: 'download',
        keywords: 'export download backup json library',
        run: () => {
          downloadText(`promptsmith-library-${new Date().toISOString().slice(0, 10)}.json`, app.exportBundle(), 'application/json');
          app.toast('Library exported. API keys are not included.', 'ok');
        },
      },
      {
        key: 'action-shortcuts',
        group: 'Actions',
        label: 'Keyboard shortcuts',
        icon: 'info',
        keywords: 'keyboard shortcuts help keys',
        run: () => onShortcuts(),
      },
    );

    return list;
  }, [open, app, onGo, onShortcuts]);

  const filtered = useMemo(() => {
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return items.filter((it) => it.group === 'Views' || it.group === 'Actions' || it.group === 'Saved prompts').slice(0, 16);
    const scored: Array<{ item: PaletteItem; score: number }> = [];
    for (const item of items) {
      const hay = `${item.label} ${item.hint ?? ''} ${item.keywords ?? ''} ${item.group}`.toLowerCase();
      if (!tokens.every((t) => hay.includes(t))) continue;
      const label = item.label.toLowerCase();
      let score = item.group === 'Views' ? 6 : item.group === 'Saved prompts' ? 5 : item.group === 'Chains' ? 4 : item.group === 'Techniques' ? 3 : 2;
      if (label.startsWith(tokens[0])) score += 4;
      scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 24).map((s) => s.item);
  }, [items, query]);

  useEffect(() => {
    setActive((i) => Math.min(i, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const runActive = (index: number) => {
    const item = filtered[index];
    if (!item) return;
    closeRef.current();
    // Let the palette unmount before the action navigates.
    window.setTimeout(() => item.run(), 0);
  };

  let lastGroup = '';
  const rendered: React.ReactNode[] = [];
  filtered.forEach((item, index) => {
    if (item.group !== lastGroup) {
      lastGroup = item.group;
      rendered.push(
        <div key={`g-${item.group}`} className="eyebrow px-2.5 pb-1.5 pt-3 first:pt-1.5">
          {item.group}
        </div>,
      );
    }
    rendered.push(
      <button
        key={item.key}
        type="button"
        role="option"
        aria-selected={index === active}
        data-index={index}
        data-testid="palette-item"
        data-label={item.label}
        className={cx(
          'flex w-full items-center gap-3 rounded-[4px] px-2.5 py-2 text-left transition-colors',
          index === active ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:bg-hover hover:text-fg',
        )}
        style={index === active ? { boxShadow: 'inset 0 0 0 1px var(--line-strong)' } : undefined}
        onMouseMove={() => setActive(index)}
        onClick={() => runActive(index)}
      >
        <span className={cx('flex h-7 w-7 flex-none items-center justify-center rounded-[4px] border', index === active ? 'border-accent/50 bg-accent-soft text-accent' : 'border-line text-fg-3')}>
          <Icon name={item.icon} size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.85rem] font-medium">{item.label}</span>
          {item.hint && <span className="block truncate text-[0.74rem] text-fg-3">{item.hint}</span>}
        </span>
        {index === active && <Icon name="arrowRight" size={14} className="flex-none text-fg-3" />}
      </button>,
    );
  });

  return createPortal(
    <div
      className="modal-backdrop"
      style={{ alignItems: 'flex-start', paddingTop: '9vh', paddingBottom: '1rem' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-panel anim-pop"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        style={{ maxWidth: 640, borderRadius: 8 }}
        data-testid="palette"
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Icon name="search" size={17} className="flex-none text-fg-3" />
          <input
            ref={inputRef}
            className="h-13 min-w-0 flex-1 bg-transparent py-4 text-[0.95rem] outline-none placeholder:text-fg-3"
            style={{ height: '3.25rem' }}
            placeholder="Jump to a view, technique, saved prompt or action…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => (filtered.length ? (i + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runActive(active);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={`palette-opt-${active}`}
            data-testid="palette-input"
            autoComplete="off"
            spellCheck={false}
          />
          <Kbd>esc</Kbd>
        </div>
        <div ref={listRef} id="palette-list" role="listbox" className="scroll-thin max-h-[56dvh] overflow-y-auto p-2" data-testid="palette-list">
          {rendered.length > 0 ? (
            rendered
          ) : (
            <div className="px-3 py-8 text-center" data-testid="palette-empty">
              <p className="text-sm text-fg-2">No matches for “{query}”.</p>
              <p className="hint mt-1">Try a view name, a technique like “base64”, or a saved prompt title.</p>
            </div>
          )}
        </div>
        <div className="hidden items-center gap-4 border-t border-line px-4 py-2.5 text-[0.72rem] text-fg-3 sm:flex">
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> navigate
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>↵</Kbd> run
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>esc</Kbd> close
          </span>
          <span className="ml-auto">PROMPTSMITH command bar</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
