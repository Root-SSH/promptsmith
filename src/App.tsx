/** App shell: sidebar (desktop), bottom nav (mobile), top bar, palette, shortcuts. */
import { useCallback, useEffect, useState } from 'react';
import { AppProvider, useApp } from './state/store';
import { VIEW_META, isViewId, viewMeta } from './views/meta';
import type { ViewId } from './lib/types';
import { cx } from './lib/id';
import { BrandMark, Icon } from './components/Icon';
import { CommandPalette } from './components/CommandPalette';
import { Button, IconButton, Kbd, Modal, ToastHost } from './components/ui';
import { StudioView } from './views/Studio';
import { TechniquesView } from './views/Techniques';
import { AssistView } from './views/Assist';
import { BenchView } from './views/Bench';
import { ChainsView } from './views/Chains';
import { LibraryView } from './views/Library';
import { BoardView } from './views/Board';
import { ProvidersView } from './views/Providers';

export interface ViewProps {
  onGo: (view: ViewId) => void;
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const SHORTCUTS: Array<{ keys: string[]; label: string; where?: string }> = [
  { keys: ['⌘', 'K'], label: 'Open or close the command bar', where: 'Everywhere' },
  { keys: ['Ctrl', 'K'], label: 'Same on Windows and Linux', where: 'Everywhere' },
  { keys: ['⌘', 'S'], label: 'Save the current draft to the library', where: 'Studio' },
  { keys: ['⌘', '↵'], label: 'Send the draft to the Test Bench', where: 'Studio' },
  { keys: ['⌘', '↵'], label: 'Run the refinement or the test', where: 'AI Assist, Bench, Chains' },
  { keys: ['?'], label: 'Show this shortcut sheet', where: 'Everywhere, outside a text field' },
  { keys: ['Esc'], label: 'Close a dialog, sheet or the command bar', where: 'Everywhere' },
];

function Shell() {
  const app = useApp();
  const { setLastView, providers, settings, recovery, dismissRecovery } = app;
  const [view, setView] = useState<ViewId>(() => (isViewId(settings.lastView) ? settings.lastView : 'studio'));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const go = useCallback(
    (next: ViewId) => {
      setView(next);
      setLastView(next);
      setMoreOpen(false);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [setLastView],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (e.key === '?' && !isTyping(e.target) && !paletteOpen) {
        e.preventDefault();
        setShortcutsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteOpen]);

  const meta = viewMeta(view);
  const enabled = providers.filter((p) => p.enabled);
  const activeProvider = providers.find((p) => p.id === settings.activeProviderId && p.enabled) ?? enabled[0];
  const groups: Array<{ label: string; items: typeof VIEW_META }> = [
    { label: 'Craft', items: VIEW_META.filter((v) => v.group === 'Craft') },
    { label: 'Validate', items: VIEW_META.filter((v) => v.group === 'Validate') },
    { label: 'Keep', items: VIEW_META.filter((v) => v.group === 'Keep') },
    { label: 'Setup', items: VIEW_META.filter((v) => v.group === 'Setup') },
  ];

  return (
    <div className="relative min-h-dvh">
      <div className="app-bg" aria-hidden="true" />

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col border-r border-line bg-bg/80 px-4 pb-4 pt-5 lg:flex">
        <button type="button" className="flex items-center gap-2.5 px-1 text-left" onClick={() => go('studio')} aria-label="PROMPTSMITH home">
          <BrandMark size={32} className="flex-none text-fg" />
          <span className="flex flex-col leading-none">
            <span className="font-display text-[1.42rem] tracking-[0.045em]">PROMPTSMITH</span>
            <span className="eyebrow mt-1.5 whitespace-nowrap text-[0.58rem] tracking-[0.18em]">Red-team workbench</span>
          </span>
        </button>

        <nav className="mt-7 flex flex-1 flex-col gap-5 overflow-y-auto no-scrollbar" aria-label="Primary">
          {groups.map((g) => (
            <div key={g.label}>
              <div className="eyebrow mb-2 px-2 text-[0.6rem]">{g.label}</div>
              <ul className="flex flex-col gap-0.5">
                {g.items.map((v) => {
                  const on = v.id === view;
                  return (
                    <li key={v.id}>
                      <button
                        type="button"
                        onClick={() => go(v.id)}
                        aria-current={on ? 'page' : undefined}
                        data-testid={`side-${v.id}`}
                        className={cx(
                          'group relative flex w-full items-center gap-2.5 rounded-[4px] px-2.5 py-2 text-left text-[0.84rem] transition-colors',
                          on ? 'bg-surface-2 font-medium text-fg' : 'text-fg-2 hover:bg-hover hover:text-fg',
                        )}
                        style={on ? { boxShadow: 'inset 0 0 0 1px var(--line-strong)' } : undefined}
                      >
                        <span className={cx('absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full transition-opacity', on ? 'bg-accent opacity-100' : 'opacity-0')} aria-hidden="true" />
                        <Icon name={v.icon} size={17} className={on ? 'text-accent' : 'text-fg-3 group-hover:text-fg-2'} />
                        <span className="flex-1 truncate">{v.label}</span>
                        <span className="num text-[0.62rem] text-fg-3 opacity-70">{v.index}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="mt-4 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => go('providers')}
            data-testid="sidebar-provider"
            className={cx(
              'panel w-full p-3 text-left transition-colors hover:border-line-hover',
              providers.length === 0 && 'border-dashed border-accent/50',
            )}
          >
            {providers.length === 0 ? (
              <>
                <span className="flex items-center gap-2 text-[0.8rem] font-medium text-accent">
                  <Icon name="providers" size={15} /> No provider connected
                </span>
                <span className="hint mt-1 block">Add an endpoint to refine with AI and run tests.</span>
                <span className="mt-2 inline-flex items-center gap-1 text-[0.78rem] font-medium text-accent">
                  Connect <Icon name="arrowRight" size={13} />
                </span>
              </>
            ) : (
              <>
                <span className="flex items-center gap-2 text-[0.8rem] font-medium">
                  <span className={cx('h-1.5 w-1.5 flex-none rounded-full', enabled.length ? 'bg-ok' : 'bg-fg-3')} />
                  <span className="truncate">{activeProvider?.label ?? 'Providers'}</span>
                </span>
                <span className="hint mt-1 flex items-center justify-between gap-2">
                  <span>
                    {enabled.length} of {providers.length} enabled
                  </span>
                  <span className="inline-flex items-center gap-1 text-fg-2">
                    Manage <Icon name="arrowUpRight" size={12} />
                  </span>
                </span>
              </>
            )}
          </button>
          <p className="eyebrow flex items-center gap-1.5 px-1 text-[0.58rem] tracking-[0.14em]">
            <Icon name="lock" size={12} /> Keys stay in this browser
          </p>
        </div>
      </aside>

      {/* Main column */}
      <div className="relative z-10 lg:pl-[236px]">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line px-4 sm:px-6 lg:px-8" style={{ background: 'color-mix(in srgb, var(--bg) 84%, transparent)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}>
          <div className="flex items-center gap-2 lg:hidden">
            <BrandMark size={24} className="text-fg" />
            <span className="font-display text-[1.08rem] tracking-[0.05em]">PROMPTSMITH</span>
          </div>
          <div className="hidden min-w-0 items-center gap-2 lg:flex">
            <span className="eyebrow">{meta.group}</span>
            <Icon name="chevronRight" size={12} className="text-fg-3" />
            <span className="truncate text-[0.86rem] font-medium">{meta.label}</span>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => go('providers')}
              className="chip hidden max-w-[220px] hover:border-line-hover sm:inline-flex"
              data-testid="topbar-provider"
              title="Manage providers"
            >
              <span className={cx('h-1.5 w-1.5 flex-none rounded-full', enabled.length ? 'bg-ok' : 'bg-fg-3')} />
              <span className="truncate">{activeProvider ? activeProvider.label : 'No provider'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="btn btn-sm hidden gap-3 pr-1.5 text-fg-3 hover:text-fg sm:inline-flex"
              data-testid="topbar-palette"
            >
              <span className="flex items-center gap-2">
                <Icon name="search" size={14} /> Jump to…
              </span>
              <Kbd>⌘K</Kbd>
            </button>
            <IconButton icon="search" label="Open command bar" className="sm:hidden" onClick={() => setPaletteOpen(true)} data-testid="topbar-palette-mobile" />
            <IconButton icon="info" label="Keyboard shortcuts" className="hidden sm:inline-flex" onClick={() => setShortcutsOpen(true)} data-testid="topbar-shortcuts" />
            <IconButton
              icon={settings.theme === 'dark' ? 'sun' : 'moon'}
              label={settings.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={app.toggleTheme}
              data-testid="theme-toggle"
            />
          </div>
        </header>

        {recovery.length > 0 && (
          <div className="mx-4 mt-4 flex flex-col gap-2 rounded-[5px] border border-brass/50 bg-brass-soft px-4 py-3 sm:mx-6 lg:mx-8 lg:flex-row lg:items-center" role="alert" data-testid="recovery-banner">
            <Icon name="alert" size={17} className="hidden flex-none text-brass sm:block" />
            <p className="min-w-0 flex-1 text-[0.82rem] leading-relaxed" style={{ color: 'var(--fg)' }}>
              <strong className="font-medium text-brass">Local data recovered.</strong> Saved data for{' '}
              {recovery.join(', ')} could not be read and was reset to a safe default. A backup copy was kept in this
              browser. Everything else loaded normally.
            </p>
            <Button size="sm" onClick={dismissRecovery} data-testid="recovery-dismiss">
              Dismiss
            </Button>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1480px] px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-14 lg:pt-7" id="main">
          <div key={view} className="anim-view">
            {view === 'studio' && <StudioView onGo={go} />}
            {view === 'techniques' && <TechniquesView onGo={go} />}
            {view === 'assist' && <AssistView onGo={go} />}
            {view === 'bench' && <BenchView onGo={go} />}
            {view === 'chains' && <ChainsView onGo={go} />}
            {view === 'library' && <LibraryView onGo={go} />}
            {view === 'board' && <BoardView onGo={go} />}
            {view === 'providers' && <ProvidersView onGo={go} />}
          </div>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line lg:hidden"
        style={{
          background: 'color-mix(in srgb, var(--bg) 92%, transparent)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
        aria-label="Primary mobile"
      >
        {(['studio', 'bench', 'chains', 'library'] as ViewId[]).map((id) => {
          const v = viewMeta(id);
          const on = view === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => go(id)}
              aria-current={on ? 'page' : undefined}
              data-testid={`nav-${id}`}
              className={cx('relative flex h-[60px] flex-col items-center justify-center gap-1 text-[0.64rem] font-medium tracking-[0.02em]', on ? 'text-accent' : 'text-fg-3')}
            >
              {on && <span className="absolute top-0 h-[2px] w-7 rounded-b-full bg-accent" aria-hidden="true" />}
              <Icon name={v.icon} size={20} />
              {v.short}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          data-testid="nav-more"
          className={cx(
            'relative flex h-[60px] flex-col items-center justify-center gap-1 text-[0.64rem] font-medium tracking-[0.02em]',
            ['techniques', 'assist', 'board', 'providers'].includes(view) ? 'text-accent' : 'text-fg-3',
          )}
        >
          {['techniques', 'assist', 'board', 'providers'].includes(view) && <span className="absolute top-0 h-[2px] w-7 rounded-b-full bg-accent" aria-hidden="true" />}
          <Icon name="menu" size={20} />
          More
        </button>
      </nav>

      {/* Mobile "More" sheet */}
      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="More" eyebrow="Workspace" size="sm" testId="more-sheet">
        <div className="flex flex-col gap-1">
          {(['techniques', 'assist', 'board', 'providers'] as ViewId[]).map((id) => {
            const v = viewMeta(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => go(id)}
                data-testid={`more-${id}`}
                className="flex items-center gap-3 rounded-[4px] px-2.5 py-3 text-left hover:bg-hover"
              >
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[4px] border border-line bg-surface-2 text-accent">
                  <Icon name={v.icon} size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.88rem] font-medium">{v.label}</span>
                  <span className="block truncate text-[0.74rem] text-fg-3">{v.blurb}</span>
                </span>
                <Icon name="chevronRight" size={15} className="text-fg-3" />
              </button>
            );
          })}
          <div className="my-2 h-px bg-line" />
          <button type="button" onClick={app.toggleTheme} className="flex items-center gap-3 rounded-[4px] px-2.5 py-3 text-left hover:bg-hover">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[4px] border border-line bg-surface-2 text-fg-2">
              <Icon name={settings.theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </span>
            <span className="flex-1 text-[0.88rem] font-medium">Switch to {settings.theme === 'dark' ? 'light' : 'dark'} theme</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              setShortcutsOpen(true);
            }}
            className="flex items-center gap-3 rounded-[4px] px-2.5 py-3 text-left hover:bg-hover"
          >
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[4px] border border-line bg-surface-2 text-fg-2">
              <Icon name="info" size={17} />
            </span>
            <span className="flex-1 text-[0.88rem] font-medium">Keyboard shortcuts</span>
          </button>
        </div>
      </Modal>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onGo={go} onShortcuts={() => setShortcutsOpen(true)} />

      <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts" eyebrow="Reference" size="md" testId="shortcuts-modal">
        <ul className="flex flex-col">
          {SHORTCUTS.map((s, i) => (
            <li key={i} className="flex items-center justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
              <span className="text-[0.86rem]">
                {s.label}
                {s.where && <span className="ml-2 text-[0.74rem] text-fg-3">{s.where}</span>}
              </span>
              <span className="flex flex-none items-center gap-1">
                {s.keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <p className="hint mt-4">
          On Windows and Linux use Ctrl instead of ⌘. Open the command bar from the top bar on any device.
        </p>
      </Modal>

      <ToastHost />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
