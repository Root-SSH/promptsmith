/**
 * Local persistence helpers. Everything lives in localStorage.
 * Loads are defensive: a corrupt slice is backed up and replaced with a
 * safe default so the app always boots.
 */
import type { Settings, StudioDraft, Provider, SessionState, Workspace } from './types';
import { newDraft } from './builder';

export const KEYS = {
  providers: 'promptsmith:v1:providers',
  workspace: 'promptsmith:v1:workspace',
  session: 'promptsmith:v1:session',
  settings: 'promptsmith:v1:settings',
  draft: 'promptsmith:v1:draft',
} as const;

const CORRUPT_PREFIX = 'promptsmith:corrupt:';

export function defaultWorkspace(): Workspace {
  return { prompts: [], chains: [], runs: [], collections: [], board: [] };
}

export function defaultSession(): SessionState {
  return { log: [], models: {} };
}

export function defaultSettings(): Settings {
  return {
    theme: 'dark',
    activeProviderId: null,
    studioTargets: [],
    assistTargets: [],
    benchTargets: [],
    lastView: 'studio',
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v.filter((x) => isObject(x) || typeof x === 'string') as T[]) : [];
}

/* ------------------------------------------------------------------ validators */

export function sanitizeProviders(raw: unknown): Provider[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Provider[] = [];
  for (const item of raw) {
    if (!isObject(item)) continue;
    if (typeof item.id !== 'string' || typeof item.baseUrl !== 'string') continue;
    out.push({
      id: item.id,
      label: typeof item.label === 'string' && item.label.trim() ? item.label : 'Provider',
      baseUrl: item.baseUrl,
      apiKey: typeof item.apiKey === 'string' ? item.apiKey : '',
      headers: Array.isArray(item.headers)
        ? item.headers
            .filter((h): h is { key: string; value: string } => isObject(h) && typeof h.key === 'string' && typeof h.value === 'string')
            .map((h) => ({ key: h.key, value: h.value }))
        : [],
      enabled: item.enabled !== false,
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
    });
  }
  return out;
}

export function sanitizeWorkspace(raw: unknown): Workspace | null {
  if (!isObject(raw)) return null;
  const prompts = asArray<Workspace['prompts'][number]>(raw.prompts).filter((p) => typeof p.id === 'string' && Array.isArray(p.blocks));
  const chains = asArray<Workspace['chains'][number]>(raw.chains).filter((c) => typeof c.id === 'string' && Array.isArray(c.steps));
  const runs = asArray<Workspace['runs'][number]>(raw.runs).filter((r) => typeof r.id === 'string' && Array.isArray(r.results));
  const collections = asArray<Workspace['collections'][number]>(raw.collections).filter((c) => typeof c.id === 'string');
  const board = asArray<Workspace['board'][number]>(raw.board).filter((c) => typeof c.id === 'string');
  return {
    prompts: prompts.map((p) => ({
      ...p,
      tags: Array.isArray(p.tags) ? p.tags : [],
      techniqueIds: Array.isArray(p.techniqueIds) ? p.techniqueIds : [],
      versions: Array.isArray(p.versions) ? p.versions : [],
      collectionId: p.collectionId ?? null,
      favorite: Boolean(p.favorite),
    })),
    chains: chains.map((c) => ({
      ...c,
      tags: Array.isArray(c.tags) ? c.tags : [],
      steps: c.steps,
      collectionId: c.collectionId ?? null,
      favorite: Boolean(c.favorite),
    })),
    runs: runs.map((r) => ({ ...r, tags: Array.isArray(r.tags) ? r.tags : [], results: r.results, favorite: Boolean(r.favorite), collectionId: r.collectionId ?? null })),
    collections,
    board: board.map((b) => ({ ...b, size: b.size === 'sm' || b.size === 'lg' ? b.size : 'md' })),
  };
}

export function sanitizeSession(raw: unknown): SessionState | null {
  if (!isObject(raw)) return null;
  return {
    log: asArray<SessionState['log'][number]>(raw.log).filter((l) => typeof l.id === 'string'),
    models: isObject(raw.models) ? (raw.models as SessionState['models']) : {},
  };
}

export function sanitizeSettings(raw: unknown): Settings | null {
  if (!isObject(raw)) return null;
  const base = defaultSettings();
  const targets = (v: unknown) =>
    asArray<{ providerId: string; model: string }>(v).filter((t) => typeof t.providerId === 'string' && typeof t.model === 'string');
  return {
    theme: raw.theme === 'light' ? 'light' : 'dark',
    activeProviderId: typeof raw.activeProviderId === 'string' ? raw.activeProviderId : null,
    studioTargets: targets(raw.studioTargets),
    assistTargets: targets(raw.assistTargets),
    benchTargets: targets(raw.benchTargets),
    lastView: (typeof raw.lastView === 'string' ? raw.lastView : base.lastView) as Settings['lastView'],
  };
}

export function sanitizeDraft(raw: unknown): StudioDraft | null {
  if (!isObject(raw)) return null;
  if (!Array.isArray(raw.blocks)) return null;
  const fallback = newDraft(typeof raw.domain === 'string' ? raw.domain : undefined);
  return {
    savedId: typeof raw.savedId === 'string' ? raw.savedId : null,
    title: typeof raw.title === 'string' ? raw.title : fallback.title,
    objective: typeof raw.objective === 'string' ? raw.objective : '',
    domain: typeof raw.domain === 'string' ? raw.domain : fallback.domain,
    techniqueIds: Array.isArray(raw.techniqueIds) ? raw.techniqueIds.filter((t): t is string => typeof t === 'string') : [],
    blocks: raw.blocks
      .filter((b): b is StudioDraft['blocks'][number] => isObject(b) && typeof b.content === 'string' && typeof b.kind === 'string')
      .map((b) => ({
        ...b,
        id: typeof b.id === 'string' ? b.id : `b-${Math.random().toString(36).slice(2, 10)}`,
        label: typeof b.label === 'string' ? b.label : 'Block',
        enabled: b.enabled !== false,
      })),
    versions: Array.isArray(raw.versions) ? (raw.versions as StudioDraft['versions']) : [],
    dirty: Boolean(raw.dirty),
  };
}

/* ------------------------------------------------------------------ io */

function backupCorrupt(key: string, raw: string): void {
  try {
    const stamp = Date.now();
    localStorage.setItem(`${CORRUPT_PREFIX}${key}:${stamp}`, raw.slice(0, 200_000));
    // Keep at most three backups in total.
    const backups: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CORRUPT_PREFIX)) backups.push(k);
    }
    backups.sort();
    while (backups.length > 3) {
      const oldest = backups.shift();
      if (oldest) localStorage.removeItem(oldest);
    }
  } catch {
    /* storage may be full or unavailable — recovery still works in memory */
  }
}

export interface LoadResult<T> {
  value: T;
  recovered: boolean;
  reason?: string;
}

export function loadSlice<T>(key: string, fallback: () => T, sanitize: (raw: unknown) => T | null): LoadResult<T> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return { value: fallback(), recovered: false };
  }
  if (raw === null || raw === '') return { value: fallback(), recovered: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    const clean = sanitize(parsed);
    if (clean === null) {
      backupCorrupt(key, raw);
      return { value: fallback(), recovered: true, reason: 'unexpected shape' };
    }
    return { value: clean, recovered: false };
  } catch {
    backupCorrupt(key, raw);
    return { value: fallback(), recovered: true, reason: 'invalid JSON' };
  }
}

export function saveSlice(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const SLICE_LABEL: Record<string, string> = {
  [KEYS.providers]: 'providers',
  [KEYS.workspace]: 'library',
  [KEYS.session]: 'session log',
  [KEYS.settings]: 'preferences',
  [KEYS.draft]: 'studio draft',
};
