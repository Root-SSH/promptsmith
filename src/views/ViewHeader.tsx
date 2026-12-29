import type { ReactNode } from 'react';
import type { ViewId } from '../lib/types';
import { viewMeta } from './meta';

export function ViewHeader({ id, actions, children }: { id: ViewId; actions?: ReactNode; children?: ReactNode }) {
  const meta = viewMeta(id);
  return (
    <header className="mb-6 flex flex-col gap-4 sm:mb-7 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="eyebrow mb-2 flex items-center gap-2">
          <span style={{ color: 'var(--accent)' }}>{meta.index}</span>
          <span className="h-px w-6" style={{ background: 'var(--line-strong)' }} />
          <span>{meta.group}</span>
        </div>
        <h1 className="display-lg">{meta.label}</h1>
        <p className="prose-body mt-2 max-w-[62ch]">{meta.blurb}</p>
        {children}
      </div>
      {actions && <div className="flex flex-none flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
