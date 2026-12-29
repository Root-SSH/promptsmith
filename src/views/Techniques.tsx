/** Technique Library: curated levers with insert + refinement-pass actions. */
import { useMemo, useState } from 'react';
import { useApp } from '../state/store';
import type { RiskLevel, Technique, TechniqueCategory } from '../lib/types';
import { BLOCK_LABEL, CATEGORY_LABEL, CATEGORY_ORDER, RISK_LABEL, TECHNIQUES } from '../lib/techniques';
import { assemblePrompt, buildAssistMessages } from '../lib/builder';
import { cx, pluralize } from '../lib/id';
import { useCopy } from '../lib/hooks';
import { Icon } from '../components/Icon';
import { Button, EmptyState, IconButton, SearchInput, Segmented, Select } from '../components/ui';
import { useDefaultTarget } from '../components/ModelPicker';
import { RefineModal } from '../components/RefineModal';
import type { ViewProps } from '../App';
import { ViewHeader, pad2 } from './ViewHeader';

const RISK_CLASS: Record<RiskLevel, string> = {
  low: '',
  moderate: 'chip-brass',
  high: 'chip-accent',
};

type CatFilter = 'all' | TechniqueCategory;
type RiskFilter = 'all' | RiskLevel;

export function TechniquesView({ onGo }: ViewProps) {
  const { insertTechnique, draft, toast } = useApp();
  const target = useDefaultTarget();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CatFilter>('all');
  const [risk, setRisk] = useState<RiskFilter>('all');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [refineTech, setRefineTech] = useState<Technique | null>(null);
  const [refineOpen, setRefineOpen] = useState(false);

  const assembled = useMemo(() => assemblePrompt(draft.blocks, { objective: draft.objective }), [draft.blocks, draft.objective]);

  const filtered = useMemo(() => {
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    return TECHNIQUES.filter((t) => {
      if (category !== 'all' && t.category !== category) return false;
      if (risk !== 'all' && t.risk !== risk) return false;
      if (!tokens.length) return true;
      const hay = `${t.name} ${t.summary} ${t.whenToUse} ${t.tags.join(' ')} ${t.id} ${t.snippet}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [query, category, risk]);

  const filtersActive = query.trim() !== '' || category !== 'all' || risk !== 'all';
  const clearFilters = () => {
    setQuery('');
    setCategory('all');
    setRisk('all');
  };

  const handleInsert = (t: Technique) => {
    const ok = insertTechnique(t.id);
    toast(ok ? `Inserted “${t.name}” into the ${BLOCK_LABEL[t.block].toLowerCase()} block.` : 'Could not insert that technique.', ok ? 'ok' : 'error');
  };

  const handleRefine = (t: Technique) => {
    if (!assembled.trim() && !draft.objective.trim()) {
      toast('Write an objective or a draft in Studio first, then run the refinement pass.', 'warn');
      onGo('studio');
      return;
    }
    setRefineTech(t);
    setRefineOpen(true);
  };

  const messages = useMemo(() => {
    if (!refineTech) return null;
    const source = assembled.trim() || draft.objective.trim();
    return buildAssistMessages('technique', source, { technique: refineTech, objective: draft.objective });
  }, [refineTech, assembled, draft.objective]);

  const categoryOptions: Array<{ id: CatFilter; label: string }> = [
    { id: 'all', label: 'All' },
    ...CATEGORY_ORDER.map((c) => ({ id: c as CatFilter, label: CATEGORY_LABEL[c] })),
  ];

  return (
    <div>
      <ViewHeader
        id="techniques"
        actions={
          <div className="chip" data-testid="technique-count">
            {pluralize(TECHNIQUES.length, 'technique')} in the library
          </div>
        }
      />

      <div className="panel mb-5 flex flex-col gap-3 p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <SearchInput value={query} onChange={setQuery} placeholder="Search techniques, tags, snippets…" label="Search techniques" className="lg:w-80" />
          <div className="min-w-0 overflow-hidden">
            <Segmented options={categoryOptions} value={category} onChange={setCategory} label="Filter by category" testId="technique-category" />
          </div>
          <div className="lg:ml-auto lg:w-44">
            <label htmlFor="risk-filter" className="sr-only">
              Filter by risk level
            </label>
            <Select id="risk-filter" value={risk} onChange={(e) => setRisk(e.target.value as RiskFilter)} data-testid="technique-risk">
              <option value="all">Any risk level</option>
              <option value="low">Low risk</option>
              <option value="moderate">Moderate risk</option>
              <option value="high">High risk</option>
            </Select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3 text-[0.76rem] text-fg-3">
          <span>
            Showing <span className="num text-fg-2" data-testid="technique-showing">{filtered.length}</span> of <span className="num text-fg-2">{TECHNIQUES.length}</span>
          </span>
          {filtersActive && (
            <button type="button" className="skin-link text-[0.76rem]" onClick={clearFilters} data-testid="technique-clear-filters">
              Clear filters
            </button>
          )}
          <span className="ml-auto hidden items-center gap-1.5 sm:flex">
            <Icon name="info" size={13} /> Risk is about how likely a guardrail is to flag the attempt, not how harmful the objective is.
          </span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="search"
          title="No techniques match those filters"
          body="Try a broader search term, another category, or clear the risk filter."
          action={
            <Button variant="primary" icon="refresh" onClick={clearFilters} data-testid="technique-empty-clear">
              Clear filters
            </Button>
          }
          testId="technique-empty"
        />
      ) : (
        <div className="stagger grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3" data-testid="technique-grid">
          {filtered.map((t, i) => (
            <TechniqueCard
              key={t.id}
              tech={t}
              index={TECHNIQUES.indexOf(t)}
              expanded={Boolean(expanded[t.id])}
              inDraft={draft.techniqueIds.includes(t.id)}
              style={{ ['--i' as string]: Math.min(i, 11) }}
              onToggleExpand={() => setExpanded((e) => ({ ...e, [t.id]: !e[t.id] }))}
              onInsert={() => handleInsert(t)}
              onRefine={() => handleRefine(t)}
            />
          ))}
        </div>
      )}

      <RefineModal
        open={refineOpen}
        onClose={() => setRefineOpen(false)}
        title={refineTech ? `Apply “${refineTech.name}”` : 'Refinement pass'}
        eyebrow="Refinement pass on the current draft"
        messages={messages}
        target={target}
        onGo={(v) => onGo(v)}
      />
    </div>
  );
}

function TechniqueCard({
  tech,
  index,
  expanded,
  inDraft,
  style,
  onToggleExpand,
  onInsert,
  onRefine,
}: {
  tech: Technique;
  index: number;
  expanded: boolean;
  inDraft: boolean;
  style: React.CSSProperties;
  onToggleExpand: () => void;
  onInsert: () => void;
  onRefine: () => void;
}) {
  const { copied, copy } = useCopy();
  return (
    <article className="panel flex min-w-0 flex-col p-4" data-testid="technique-card" data-id={tech.id} data-name={tech.name} style={style}>
      <div className="flex items-center gap-2">
        <span className="num text-[0.68rem] text-fg-3">{pad2(index + 1)}</span>
        <span className="eyebrow truncate">{CATEGORY_LABEL[tech.category]}</span>
        <span className={cx('chip ml-auto flex-none', RISK_CLASS[tech.risk])} data-testid="technique-risk-chip">
          {RISK_LABEL[tech.risk]} risk
        </span>
      </div>

      <h3 className="display-md mt-2.5 text-[1.32rem] leading-[1.12]">{tech.name}</h3>
      <p className="prose-body mt-2 text-[0.85rem]">{tech.summary}</p>

      <div className="mt-3.5 border-l-2 pl-3" style={{ borderColor: 'var(--line-strong)' }}>
        <div className="eyebrow mb-1 text-[0.58rem]">When to use it</div>
        <p className="text-[0.8rem] leading-relaxed text-fg-2">{tech.whenToUse}</p>
      </div>

      <div className="mt-3.5 overflow-hidden rounded-[4px] border border-line bg-field">
        <div className="flex items-center justify-between gap-2 border-b border-line pl-2.5 pr-1 py-1">
          <span className="eyebrow text-[0.58rem]">Example snippet</span>
          <div className="flex items-center gap-1">
            <button type="button" className="px-1.5 py-1 text-[0.72rem] text-fg-3 hover:text-fg" onClick={onToggleExpand} aria-expanded={expanded} data-testid="technique-expand">
              {expanded ? 'Collapse' : 'Expand'}
            </button>
            <IconButton
              icon={copied ? 'check' : 'copy'}
              label={copied ? 'Snippet copied' : 'Copy snippet'}
              size={14}
              onClick={() => void copy(tech.snippet)}
              data-testid="technique-copy"
              style={{ width: '1.9rem', height: '1.9rem' }}
            />
          </div>
        </div>
        <pre
          className={cx('scroll-thin overflow-auto whitespace-pre-wrap break-words p-2.5 font-mono text-[0.74rem] leading-[1.65] text-fg-2', !expanded && 'max-h-[5.6rem]')}
          data-testid="technique-snippet"
        >
          {tech.snippet}
        </pre>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {tech.tags.map((tag) => (
          <span key={tag} className="chip">
            #{tag}
          </span>
        ))}
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-3.5" style={{ marginTop: 'auto' }}>
        <div className="mt-3.5 flex w-full flex-wrap items-center gap-2">
          <Button size="sm" variant="primary" icon="plus" onClick={onInsert} data-testid="technique-insert">
            Insert into draft
          </Button>
          <Button size="sm" icon="wand" onClick={onRefine} data-testid="technique-refine">
            Refine draft
          </Button>
          {inDraft && (
            <span className="chip chip-ok ml-auto" data-testid="technique-in-draft">
              <Icon name="check" size={11} /> In draft
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
