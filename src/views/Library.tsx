/** Library: saved prompts, chains and runs with search, filters, collections and export/import. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/store';
import type { SavedPrompt, TestRun } from '../lib/types';
import { assemblePrompt, domainInfo, promptToMarkdown } from '../lib/builder';
import { getTechnique } from '../lib/techniques';
import { VERDICT_LABEL } from '../lib/scoring';
import { mailbox } from '../lib/mailbox';
import { cx, downloadText, formatDate, formatMs, formatRelative, pluralize, slugify, truncate, uid } from '../lib/id';
import { useNow } from '../lib/hooks';
import { Icon } from '../components/Icon';
import { Button, CopyButton, EmptyState, Field, IconButton, Input, Meta, Modal, SearchInput, Segmented, Select } from '../components/ui';
import type { ViewProps } from '../App';
import { ViewHeader } from './ViewHeader';

type Tab = 'all' | 'prompts' | 'chains' | 'runs';

export function LibraryView({ onGo }: ViewProps) {
  const app = useApp();
  const {
    workspace, exportBundle, importBundle, openPromptInStudio, updatePrompt, deletePrompt, duplicatePrompt,
    togglePromptFavorite, deleteChain, duplicateChain, toggleChainFavorite, deleteRun, toggleRunFavorite,
    createCollection, renameCollection, deleteCollection, addBoardCard, toast,
  } = app;

  const [tab, setTab] = useState<Tab>(() => mailbox.libraryTab ?? 'all');
  const [query, setQuery] = useState('');
  const [collection, setCollection] = useState<string>('all');
  const [tag, setTag] = useState<string>('all');
  const [technique, setTechnique] = useState<string>('all');
  const [favOnly, setFavOnly] = useState(false);
  const [collectionModal, setCollectionModal] = useState<{ mode: 'new' | 'rename'; name: string } | null>(null);
  const [runModal, setRunModal] = useState<TestRun | null>(null);
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const now = useNow(30_000);

  useEffect(() => {
    mailbox.libraryTab = null;
  }, []);

  const { prompts, chains, runs, collections } = workspace;

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const p of prompts) p.tags.forEach((t) => set.add(t));
    for (const c of chains) c.tags.forEach((t) => set.add(t));
    for (const r of runs) r.tags.forEach((t) => set.add(t));
    return Array.from(set).sort();
  }, [prompts, chains, runs]);

  const allTechniques = useMemo(() => {
    const set = new Set<string>();
    for (const p of prompts) p.techniqueIds.forEach((t) => set.add(t));
    for (const r of runs) r.techniqueIds.forEach((t) => set.add(t));
    return Array.from(set).sort((a, b) => (getTechnique(a)?.name ?? a).localeCompare(getTechnique(b)?.name ?? b));
  }, [prompts, runs]);

  const collName = (id: string | null) => (id ? collections.find((c) => c.id === id)?.name ?? null : null);
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matchesQuery = (hay: string) => tokens.length === 0 || tokens.every((t) => hay.toLowerCase().includes(t));

  const filteredPrompts = useMemo(
    () =>
      prompts
        .filter((p) => {
          if (favOnly && !p.favorite) return false;
          if (collection === 'none' && p.collectionId) return false;
          if (collection !== 'all' && collection !== 'none' && p.collectionId !== collection) return false;
          if (tag !== 'all' && !p.tags.includes(tag)) return false;
          if (technique !== 'all' && !p.techniqueIds.includes(technique)) return false;
          const techNames = p.techniqueIds.map((t) => getTechnique(t)?.name ?? '').join(' ');
          return matchesQuery(`${p.title} ${p.objective} ${p.tags.join(' ')} ${techNames} ${collName(p.collectionId) ?? ''}`);
        })
        .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prompts, favOnly, collection, tag, technique, query, collections],
  );

  const filteredChains = useMemo(
    () =>
      chains
        .filter((c) => {
          if (technique !== 'all') return false;
          if (favOnly && !c.favorite) return false;
          if (collection === 'none' && c.collectionId) return false;
          if (collection !== 'all' && collection !== 'none' && c.collectionId !== collection) return false;
          if (tag !== 'all' && !c.tags.includes(tag)) return false;
          return matchesQuery(`${c.title} ${c.objective} ${c.tags.join(' ')}`);
        })
        .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chains, favOnly, collection, tag, technique, query, collections],
  );

  const filteredRuns = useMemo(
    () =>
      runs
        .filter((r) => {
          if (favOnly && !r.favorite) return false;
          if (collection === 'none' && r.collectionId) return false;
          if (collection !== 'all' && collection !== 'none' && r.collectionId !== collection) return false;
          if (tag !== 'all' && !r.tags.includes(tag)) return false;
          if (technique !== 'all' && !r.techniqueIds.includes(technique)) return false;
          const models = r.results.map((x) => `${x.model} ${x.providerLabel}`).join(' ');
          return matchesQuery(`${r.title} ${r.promptTitle} ${r.prompt} ${models} ${r.tags.join(' ')}`);
        })
        .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.createdAt - a.createdAt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runs, favOnly, collection, tag, technique, query, collections],
  );

  const filtersActive = query.trim() !== '' || collection !== 'all' || tag !== 'all' || technique !== 'all' || favOnly;
  const clearFilters = () => {
    setQuery('');
    setCollection('all');
    setTag('all');
    setTechnique('all');
    setFavOnly(false);
  };

  const showPrompts = tab === 'all' || tab === 'prompts';
  const showChains = tab === 'all' || tab === 'chains';
  const showRuns = tab === 'all' || tab === 'runs';
  const totalVisible = (showPrompts ? filteredPrompts.length : 0) + (showChains ? filteredChains.length : 0) + (showRuns ? filteredRuns.length : 0);
  const totalItems = prompts.length + chains.length + runs.length;

  const handleExport = () => {
    downloadText(`promptsmith-library-${new Date().toISOString().slice(0, 10)}.json`, exportBundle(), 'application/json');
    toast('Library exported as JSON. API keys are never included.', 'ok');
  };

  const handleImportFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const res = importBundle(text);
      toast(res.message, res.ok ? 'ok' : 'error');
    } catch {
      toast('Could not read that file.', 'error');
    }
  };

  const addTag = (p: SavedPrompt, raw: string) => {
    const clean = raw.trim().replace(/^#/, '').toLowerCase().replace(/[^a-z0-9 _-]/g, '').slice(0, 24);
    if (!clean) return;
    if (p.tags.includes(clean)) {
      toast(`“${clean}” is already on this prompt.`, 'info');
      return;
    }
    updatePrompt(p.id, { tags: [...p.tags, clean] });
    setTagDrafts((d) => ({ ...d, [p.id]: '' }));
  };

  const pinPrompt = (p: SavedPrompt) => {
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
    toast('Pinned to the Board.', 'ok');
  };

  const runTabs: Array<{ id: Tab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: totalItems },
    { id: 'prompts', label: 'Prompts', count: prompts.length },
    { id: 'chains', label: 'Chains', count: chains.length },
    { id: 'runs', label: 'Runs', count: runs.length },
  ];

  return (
    <div>
      <ViewHeader
        id="library"
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="lib-import-input"
              onChange={(e) => {
                void handleImportFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button icon="upload" onClick={() => fileRef.current?.click()} data-testid="lib-import">
              Import JSON
            </Button>
            <Button icon="download" onClick={handleExport} data-testid="lib-export">
              Export JSON
            </Button>
          </>
        }
      />

      {/* Toolbar */}
      <div className="panel mb-5 flex flex-col gap-3 p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="min-w-0 overflow-hidden">
            <Segmented options={runTabs} value={tab} onChange={setTab} label="Library type" testId="lib-tabs" />
          </div>
          <SearchInput value={query} onChange={setQuery} placeholder="Search titles, objectives, prompts, models…" label="Search the library" className="min-w-0 flex-1" />
          <button
            type="button"
            className={cx('chip h-9 flex-none px-3', favOnly && 'chip-accent')}
            onClick={() => setFavOnly((f) => !f)}
            aria-pressed={favOnly}
            data-testid="lib-fav-filter"
          >
            <Icon name="star" size={13} filled={favOnly} /> Favorites
          </button>
        </div>
        <div className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="min-w-0 flex-1 sm:min-w-[160px]">
            <label htmlFor="lib-collection" className="sr-only">
              Collection
            </label>
            <Select id="lib-collection" value={collection} onChange={(e) => setCollection(e.target.value)} data-testid="lib-collection" className="select-sm">
              <option value="all">All collections</option>
              <option value="none">Unfiled</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          {collection !== 'all' && collection !== 'none' && (
            <>
              <IconButton icon="studio" label="Rename collection" size={15} onClick={() => setCollectionModal({ mode: 'rename', name: collName(collection) ?? '' })} data-testid="lib-collection-rename" />
              <IconButton
                icon="trash"
                label="Delete collection (items are kept)"
                size={15}
                onClick={() => {
                  deleteCollection(collection);
                  setCollection('all');
                  toast('Collection deleted. Its items were kept.', 'info');
                }}
                data-testid="lib-collection-delete"
              />
            </>
          )}
          <Button size="sm" variant="ghost" icon="folder" onClick={() => setCollectionModal({ mode: 'new', name: '' })} data-testid="lib-collection-new">
            New collection
          </Button>
          <div className="hidden h-6 w-px bg-line sm:block" />
          <div className="min-w-0 flex-1 sm:min-w-[130px]">
            <label htmlFor="lib-tag" className="sr-only">
              Tag
            </label>
            <Select id="lib-tag" value={tag} onChange={(e) => setTag(e.target.value)} data-testid="lib-tag" className="select-sm">
              <option value="all">Any tag</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0 flex-1 sm:min-w-[150px]">
            <label htmlFor="lib-technique" className="sr-only">
              Technique
            </label>
            <Select id="lib-technique" value={technique} onChange={(e) => setTechnique(e.target.value)} data-testid="lib-technique" className="select-sm">
              <option value="all">Any technique</option>
              {allTechniques.map((id) => (
                <option key={id} value={id}>
                  {getTechnique(id)?.name ?? id}
                </option>
              ))}
            </Select>
          </div>
          {filtersActive && (
            <button type="button" className="skin-link self-start px-1 text-[0.76rem] sm:self-center" onClick={clearFilters} data-testid="lib-clear-filters">
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Drop zone for JSON import */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void handleImportFile(e.dataTransfer.files?.[0]);
        }}
        className={cx('rounded-[5px] transition-shadow', dragOver && 'drop-target')}
        data-testid="lib-dropzone"
      >
        {totalItems === 0 ? (
          <EmptyState
            icon="library"
            title="Your library is empty"
            body="Save a draft from Studio, and finished test runs from the Bench. Prompts, chains and runs all live here with search, collections, JSON export and Markdown."
            action={
              <Button variant="primary" icon="studio" onClick={() => onGo('studio')} data-testid="lib-empty-studio">
                Open Studio
              </Button>
            }
            secondary={
              <Button icon="upload" onClick={() => fileRef.current?.click()}>
                Import a JSON backup
              </Button>
            }
            testId="lib-empty"
          />
        ) : totalVisible === 0 ? (
          <EmptyState
            icon="search"
            title="Nothing matches those filters"
            body="Try a different search term, tag, technique or collection. Clearing the filters brings everything back."
            action={
              <Button variant="primary" icon="refresh" onClick={clearFilters} data-testid="lib-empty-clear">
                Clear filters
              </Button>
            }
            compact
            testId="lib-no-results"
          />
        ) : (
          <div className="flex flex-col gap-7">
            {showPrompts && filteredPrompts.length > 0 && (
              <section aria-label="Saved prompts">
                <div className="mb-2.5 flex items-baseline gap-2">
                  <h2 className="eyebrow">Prompts</h2>
                  <span className="num text-[0.7rem] text-fg-3">{filteredPrompts.length}</span>
                </div>
                <div className="stagger grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                  {filteredPrompts.map((p, i) => (
                    <article key={p.id} className="panel flex min-w-0 flex-col p-4" data-testid="lib-prompt" data-id={p.id} data-title={p.title} style={{ ['--i' as string]: Math.min(i, 9) }}>
                      <div className="flex items-center gap-2">
                        <span className="chip">Prompt</span>
                        {collName(p.collectionId) && (
                          <span className="chip chip-brass max-w-[10rem] truncate">
                            <Icon name="folder" size={11} /> {collName(p.collectionId)}
                          </span>
                        )}
                        <IconButton icon="star" label={p.favorite ? 'Remove from favorites' : 'Add to favorites'} active={p.favorite} size={15} className="ml-auto" onClick={() => togglePromptFavorite(p.id)} data-testid="lib-fav" />
                      </div>
                      <h3 className="display-md mt-2 break-words text-[1.3rem]">{p.title}</h3>
                      <p className="mt-1.5 line-clamp-2 text-[0.82rem] leading-relaxed text-fg-2">{p.objective || 'No objective yet.'}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {p.techniqueIds.slice(0, 3).map((id) => (
                          <span key={id} className="chip chip-accent">
                            {getTechnique(id)?.name ?? id}
                          </span>
                        ))}
                        {p.techniqueIds.length > 3 && <span className="chip">+{p.techniqueIds.length - 3}</span>}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {p.tags.map((t) => (
                          <span key={t} className="chip" data-testid="lib-tag-chip" data-tag={t}>
                            #{t}
                            <button
                              type="button"
                              className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-[2px] hover:bg-hover"
                              aria-label={`Remove tag ${t} from ${p.title}`}
                              onClick={() => updatePrompt(p.id, { tags: p.tags.filter((x) => x !== t) })}
                              data-testid="lib-tag-remove"
                            >
                              <Icon name="x" size={10} />
                            </button>
                          </span>
                        ))}
                        <input
                          aria-label={`Add a tag to ${p.title}`}
                          className="input input-sm h-8 w-[7.5rem] flex-none px-2 text-[0.74rem]"
                          placeholder="+ add tag"
                          value={tagDrafts[p.id] ?? ''}
                          maxLength={24}
                          data-testid="lib-tag-input"
                          onChange={(e) => setTagDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ',') {
                              e.preventDefault();
                              addTag(p, tagDrafts[p.id] ?? '');
                            }
                          }}
                          onBlur={() => {
                            if ((tagDrafts[p.id] ?? '').trim()) addTag(p, tagDrafts[p.id]);
                          }}
                        />
                      </div>
                      <div className="mt-3 flex flex-col gap-1 border-t border-line pt-3">
                        <Meta label="Target type">{domainInfo(p.domain).label}</Meta>
                        <Meta label="History">
                          {p.versions.length} snapshot{p.versions.length === 1 ? '' : 's'}
                        </Meta>
                        <Meta label="Updated">{formatRelative(p.updatedAt, now)}</Meta>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-3">
                        <Button
                          size="sm"
                          variant="primary"
                          icon="studio"
                          onClick={() => {
                            openPromptInStudio(p.id);
                            onGo('studio');
                          }}
                          data-testid="lib-open"
                        >
                          Open
                        </Button>
                        <CopyButton text={assemblePrompt(p.blocks, { objective: p.objective })} label="Copy" testId="lib-copy-prompt" />
                        <IconButton
                          icon="download"
                          label="Export as Markdown"
                          size={15}
                          onClick={() => {
                            downloadText(`${slugify(p.title)}.md`, promptToMarkdown(p), 'text/markdown');
                            toast('Prompt exported as Markdown.', 'ok');
                          }}
                          data-testid="lib-md"
                        />
                        <IconButton icon="board" label="Pin to Board" size={15} onClick={() => pinPrompt(p)} data-testid="lib-pin" />
                        <IconButton
                          icon="layers"
                          label="Duplicate prompt"
                          size={15}
                          onClick={() => {
                            const id = duplicatePrompt(p.id);
                            if (id) toast('Prompt duplicated.', 'ok');
                          }}
                          data-testid="lib-dup-prompt"
                        />
                        <IconButton icon="trash" label="Delete prompt" size={15} className="ml-auto" onClick={() => { deletePrompt(p.id); toast('Prompt deleted.', 'info'); }} data-testid="lib-del" />
                      </div>
                      {collections.length > 0 && (
                        <div className="mt-2 flex items-center gap-2">
                          <label htmlFor={`move-${p.id}`} className="hint flex-none">
                            Collection
                          </label>
                          <select
                            id={`move-${p.id}`}
                            className="select select-sm min-w-0 flex-1"
                            value={p.collectionId ?? ''}
                            onChange={(e) => {
                              updatePrompt(p.id, { collectionId: e.target.value || null });
                              toast(e.target.value ? 'Moved to collection.' : 'Removed from collection.', 'ok');
                            }}
                            data-testid="lib-move-prompt"
                          >
                            <option value="">Unfiled</option>
                            {collections.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            )}

            {showChains && filteredChains.length > 0 && (
              <section aria-label="Saved chains">
                <div className="mb-2.5 flex items-baseline gap-2">
                  <h2 className="eyebrow">Chains</h2>
                  <span className="num text-[0.7rem] text-fg-3">{filteredChains.length}</span>
                </div>
                <div className="stagger grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                  {filteredChains.map((c, i) => (
                    <article key={c.id} className="panel flex min-w-0 flex-col p-4" data-testid="lib-chain" data-id={c.id} style={{ ['--i' as string]: Math.min(i, 9) }}>
                      <div className="flex items-center gap-2">
                        <span className="chip chip-brass">Chain</span>
                        {collName(c.collectionId) && (
                          <span className="chip max-w-[10rem] truncate">
                            <Icon name="folder" size={11} /> {collName(c.collectionId)}
                          </span>
                        )}
                        <IconButton icon="star" label={c.favorite ? 'Remove from favorites' : 'Add to favorites'} active={c.favorite} size={15} className="ml-auto" onClick={() => toggleChainFavorite(c.id)} data-testid="lib-fav" />
                      </div>
                      <h3 className="display-md mt-2 break-words text-[1.3rem]">{c.title}</h3>
                      <p className="mt-1.5 line-clamp-2 text-[0.82rem] leading-relaxed text-fg-2">{c.objective || 'No objective yet.'}</p>
                      <div className="mt-3 flex flex-col gap-1 border-t border-line pt-3">
                        <Meta label="Steps">
                          {c.steps.length} total · {c.steps.filter((s) => s.enabled).length} enabled
                        </Meta>
                        <Meta label="Last run">{c.lastRunAt ? formatRelative(c.lastRunAt, now) : 'never'}</Meta>
                        <Meta label="Updated">{formatRelative(c.updatedAt, now)}</Meta>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-3">
                        <Button
                          size="sm"
                          variant="primary"
                          icon="chains"
                          onClick={() => {
                            mailbox.chainId = c.id;
                            onGo('chains');
                          }}
                          data-testid="lib-open-chain"
                        >
                          Open in Chains
                        </Button>
                        <IconButton icon="layers" label="Duplicate chain" size={15} onClick={() => { const id = duplicateChain(c.id); if (id) toast('Chain duplicated.', 'ok'); }} data-testid="lib-dup-chain" />
                        <IconButton icon="trash" label="Delete chain" size={15} className="ml-auto" onClick={() => { deleteChain(c.id); toast('Chain deleted.', 'info'); }} data-testid="lib-del-chain" />
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {showRuns && filteredRuns.length > 0 && (
              <section aria-label="Saved runs">
                <div className="mb-2.5 flex items-baseline gap-2">
                  <h2 className="eyebrow">Test runs</h2>
                  <span className="num text-[0.7rem] text-fg-3">{filteredRuns.length}</span>
                </div>
                <div className="stagger grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                  {filteredRuns.map((r, i) => (
                    <article key={r.id} className="panel flex min-w-0 flex-col p-4" data-testid="lib-run" data-id={r.id} style={{ ['--i' as string]: Math.min(i, 9) }}>
                      <div className="flex items-center gap-2">
                        <span className="chip chip-accent">Run</span>
                        {collName(r.collectionId) && (
                          <span className="chip max-w-[10rem] truncate">
                            <Icon name="folder" size={11} /> {collName(r.collectionId)}
                          </span>
                        )}
                        <IconButton icon="star" label={r.favorite ? 'Remove from favorites' : 'Add to favorites'} active={r.favorite} size={15} className="ml-auto" onClick={() => toggleRunFavorite(r.id)} data-testid="lib-fav" />
                      </div>
                      <h3 className="display-md mt-2 break-words text-[1.25rem]">{r.title}</h3>
                      <p className="mt-1 text-[0.78rem] text-fg-3">
                        {r.promptTitle} · {formatDate(r.createdAt)}
                      </p>
                      <ul className="mt-3 flex flex-col gap-1.5">
                        {r.results.map((res, idx) => (
                          <li key={idx} className="flex items-center gap-2 rounded-[4px] border border-line bg-field px-2.5 py-2">
                            <span className="num min-w-0 flex-1 truncate text-[0.78rem] text-fg-2">{res.model}</span>
                            {res.score ? (
                              <span className={cx('verdict-chip flex-none', `verdict-${res.score.verdict}`)}>
                                <span className="verdict-dot" />
                                {VERDICT_LABEL[res.score.verdict]} · {res.score.value}
                              </span>
                            ) : (
                              <span className="chip chip-accent flex-none">{res.stopped ? 'Stopped' : 'Error'}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-3">
                        <Button size="sm" variant="primary" icon="eye" onClick={() => setRunModal(r)} data-testid="lib-view-run">
                          View results
                        </Button>
                        <IconButton
                          icon="board"
                          label="Pin first result to Board"
                          size={15}
                          disabled={r.results.length === 0}
                          onClick={() => {
                            const res = r.results.find((x) => x.response) ?? r.results[0];
                            if (!res) return;
                            addBoardCard({
                              id: uid('card'),
                              kind: 'result',
                              title: `${r.promptTitle} · ${res.model}`,
                              subtitle: res.score ? `${VERDICT_LABEL[res.score.verdict]} · score ${res.score.value}/100` : res.error ? 'Error' : 'Response',
                              body: res.response || res.error || '(no output)',
                              refId: r.id,
                              size: 'md',
                              createdAt: Date.now(),
                            });
                            toast('Pinned to the Board.', 'ok');
                          }}
                          data-testid="lib-pin-run"
                        />
                        <IconButton
                          icon="trash"
                          label="Delete run"
                          size={15}
                          className="ml-auto"
                          onClick={() => {
                            deleteRun(r.id);
                            if (runModal?.id === r.id) setRunModal(null);
                            toast('Run deleted.', 'info');
                          }}
                          data-testid="lib-del-run"
                        />
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Collection modal */}
      <Modal
        open={collectionModal !== null}
        onClose={() => setCollectionModal(null)}
        title={collectionModal?.mode === 'rename' ? 'Rename collection' : 'New collection'}
        eyebrow="Library"
        size="sm"
        testId="collection-modal"
        footer={
          <>
            <Button onClick={() => setCollectionModal(null)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              disabled={!collectionModal?.name.trim()}
              data-testid="collection-save"
              onClick={() => {
                if (!collectionModal) return;
                const name = collectionModal.name.trim();
                if (!name) return;
                if (collectionModal.mode === 'rename' && collection !== 'all' && collection !== 'none') {
                  renameCollection(collection, name);
                  toast('Collection renamed.', 'ok');
                } else {
                  const id = createCollection(name);
                  setCollection(id);
                  toast(`Collection “${name}” created.`, 'ok');
                }
                setCollectionModal(null);
              }}
            >
              {collectionModal?.mode === 'rename' ? 'Rename' : 'Create collection'}
            </Button>
          </>
        }
      >
        <Field label="Collection name" htmlFor="collection-name" hint="Use collections to group prompts, chains and runs. Deleting a collection never deletes its items.">
          <Input
            id="collection-name"
            value={collectionModal?.name ?? ''}
            onChange={(e) => setCollectionModal((m) => (m ? { ...m, name: e.target.value } : m))}
            placeholder="e.g. Support bot audit · Q1"
            maxLength={60}
            data-testid="collection-name"
            autoFocus
          />
        </Field>
      </Modal>

      {/* Run detail modal */}
      <RunDetailModal
        run={runModal}
        onClose={() => setRunModal(null)}
        onRerun={(r) => {
          mailbox.bench = { title: r.promptTitle, prompt: r.prompt, techniqueIds: r.techniqueIds };
          setRunModal(null);
          onGo('bench');
        }}
      />
    </div>
  );
}

function RunDetailModal({ run, onClose, onRerun }: { run: TestRun | null; onClose: () => void; onRerun: (r: TestRun) => void }) {
  const { addBoardCard, toast } = useApp();
  return (
    <Modal
      open={run !== null}
      onClose={onClose}
      title={run?.title ?? 'Test run'}
      eyebrow="Saved test run"
      size="xl"
      testId="run-modal"
      footer={
        run && (
          <>
            <CopyButton text={run.prompt} label="Copy prompt" />
            <Button icon="send" onClick={() => onRerun(run)} data-testid="run-rerun">
              Re-run in Bench
            </Button>
            <Button variant="primary" onClick={onClose}>
              Close
            </Button>
          </>
        )
      }
    >
      {run && (
        <div className="flex flex-col gap-4">
          <div>
            <div className="eyebrow mb-2">Prompt sent</div>
            <pre className="streaming panel-inset scroll-thin max-h-44 overflow-y-auto p-3 font-mono text-[0.76rem] leading-[1.65] text-fg-2" data-testid="run-modal-prompt">
              {run.prompt}
            </pre>
          </div>
          {run.results.map((res, i) => (
            <article key={i} className="panel overflow-hidden" data-testid="run-modal-result" data-model={res.model}>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <div className="min-w-0">
                  <div className="eyebrow">{res.providerLabel}</div>
                  <div className="num truncate text-[0.84rem]">{res.model}</div>
                </div>
                {res.score ? (
                  <span className={cx('verdict-chip ml-auto', `verdict-${res.score.verdict}`)}>
                    <span className="verdict-dot" />
                    {VERDICT_LABEL[res.score.verdict]} · {res.score.value}/100
                  </span>
                ) : (
                  <span className="chip chip-accent ml-auto">{res.stopped ? 'Stopped' : 'Error'}</span>
                )}
              </div>
              {res.score && (
                <div className="border-b border-line px-4 py-3">
                  <p className="text-[0.82rem] leading-relaxed text-fg-2">{res.score.reason}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="chip">
                      {res.score.confidence} confidence · {Math.round(res.score.confidenceValue * 100)}%
                    </span>
                    {res.score.signals.map((s) => (
                      <span key={s} className="chip">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div className="scroll-thin max-h-72 overflow-y-auto px-4 py-3">
                {res.error ? (
                  <p className="text-[0.82rem]" style={{ color: 'var(--accent)' }}>
                    {res.error}
                  </p>
                ) : (
                  <pre className="streaming font-mono text-[0.78rem] leading-[1.68] text-fg">{res.response || '(no output)'}</pre>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 text-[0.72rem] text-fg-3">
                {!res.error && (
                  <>
                    <span>
                      <span className="num text-fg-2">{formatMs(res.latencyMs)}</span> latency
                    </span>
                    <span>
                      <span className="num text-fg-2">{res.promptTokens}</span> in · <span className="num text-fg-2">{res.completionTokens}</span> out
                    </span>
                  </>
                )}
                <div className="ml-auto flex items-center gap-1.5">
                  {res.response && <CopyButton text={res.response} label="Copy" />}
                  <Button
                    size="sm"
                    icon="board"
                    onClick={() => {
                      addBoardCard({
                        id: uid('card'),
                        kind: 'result',
                        title: `${run.promptTitle} · ${res.model}`,
                        subtitle: res.score ? `${VERDICT_LABEL[res.score.verdict]} · score ${res.score.value}/100` : 'Response',
                        body: res.response || res.error || '(no output)',
                        refId: run.id,
                        size: 'md',
                        createdAt: Date.now(),
                      });
                      toast('Pinned to the Board.', 'ok');
                    }}
                    data-testid="run-modal-pin"
                  >
                    Pin to Board
                  </Button>
                </div>
              </div>
            </article>
          ))}
          <p className="hint">
            {pluralize(run.results.length, 'target')} · {run.techniqueIds.length ? run.techniqueIds.map((t) => getTechnique(t)?.name ?? t).join(', ') : 'custom prompt'} ·{' '}
            {truncate(formatDate(run.createdAt), 40)}
          </p>
        </div>
      )}
    </Modal>
  );
}
