/**
 * Application store: one context, five persisted slices, and all actions.
 * Persistence is immediate (small JSON) so a reload never loses a change.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AttemptLog,
  BoardCard,
  ChainMode,
  ChainStep,
  Collection,
  ExportBundle,
  ModelInfo,
  ModelResult,
  Provider,
  SavedChain,
  SavedPrompt,
  Settings,
  StudioDraft,
  TargetRef,
  TestRun,
  ViewId,
} from '../lib/types';
import { uid } from '../lib/id';
import {
  KEYS,
  SLICE_LABEL,
  defaultSession,
  defaultSettings,
  defaultWorkspace,
  loadSlice,
  sanitizeDraft,
  sanitizeProviders,
  sanitizeSession,
  sanitizeSettings,
  sanitizeWorkspace,
  saveSlice,
} from '../lib/storage';
import {
  applyDomain,
  blockFromTechnique,
  chainModeInfo,
  draftFromSaved,
  draftToSaved,
  makeBlock,
  newDraft,
  snapshotDraft,
} from '../lib/builder';
import { getTechnique } from '../lib/techniques';

export type ToastTone = 'info' | 'ok' | 'warn' | 'error';

export interface Toast {
  id: string;
  message: string;
  tone: ToastTone;
}

interface InitialState {
  providers: Provider[];
  workspace: ReturnType<typeof defaultWorkspace>;
  session: ReturnType<typeof defaultSession>;
  settings: Settings;
  draft: StudioDraft;
  notices: string[];
}

function loadInitial(): InitialState {
  const notices: string[] = [];
  const p = loadSlice(KEYS.providers, () => [], sanitizeProviders);
  if (p.recovered) notices.push(SLICE_LABEL[KEYS.providers]);
  const w = loadSlice(KEYS.workspace, defaultWorkspace, sanitizeWorkspace);
  if (w.recovered) notices.push(SLICE_LABEL[KEYS.workspace]);
  const s = loadSlice(KEYS.session, defaultSession, sanitizeSession);
  if (s.recovered) notices.push(SLICE_LABEL[KEYS.session]);
  const st = loadSlice(KEYS.settings, defaultSettings, sanitizeSettings);
  if (st.recovered) notices.push(SLICE_LABEL[KEYS.settings]);
  const d = loadSlice(KEYS.draft, () => newDraft(), sanitizeDraft);
  if (d.recovered) notices.push(SLICE_LABEL[KEYS.draft]);

  // Reconcile settings with providers that actually exist.
  const ids = new Set(p.value.map((x) => x.id));
  const settings = { ...st.value };
  if (settings.activeProviderId && !ids.has(settings.activeProviderId)) {
    settings.activeProviderId = p.value.find((x) => x.enabled)?.id ?? p.value[0]?.id ?? null;
  }
  const keep = (t: TargetRef[]) => t.filter((x) => ids.has(x.providerId));
  settings.studioTargets = keep(settings.studioTargets);
  settings.assistTargets = keep(settings.assistTargets);
  settings.benchTargets = keep(settings.benchTargets);

  return { providers: p.value, workspace: w.value, session: s.value, settings, draft: d.value, notices };
}

const INITIAL = loadInitial();

export interface AppApi {
  providers: Provider[];
  workspace: ReturnType<typeof defaultWorkspace>;
  session: ReturnType<typeof defaultSession>;
  settings: Settings;
  draft: StudioDraft;
  toasts: Toast[];
  recovery: string[];

  toast: (message: string, tone?: ToastTone) => void;
  dismissToast: (id: string) => void;
  dismissRecovery: () => void;

  // providers
  saveProvider: (provider: Provider) => void;
  deleteProvider: (id: string) => void;
  setProviderEnabled: (id: string, enabled: boolean) => void;
  setModels: (providerId: string, models: ModelInfo[]) => void;

  // settings
  patchSettings: (patch: Partial<Settings>) => void;
  toggleTheme: () => void;
  setActiveProvider: (id: string | null) => void;
  setLastView: (view: ViewId) => void;

  // draft
  patchDraft: (patch: Partial<StudioDraft>) => void;
  setDomain: (domainId: string) => void;
  addBlock: (kind: StudioDraft['blocks'][number]['kind'], init?: Partial<StudioDraft['blocks'][number]>) => string;
  updateBlock: (id: string, patch: Partial<StudioDraft['blocks'][number]>) => void;
  removeBlock: (id: string) => void;
  moveBlock: (id: string, dir: -1 | 1) => void;
  toggleBlock: (id: string, enabled?: boolean) => void;
  insertTechnique: (techId: string) => boolean;
  snapshotCurrent: (label?: string, note?: string) => void;
  restoreVersion: (versionId: string) => void;
  deleteVersion: (versionId: string) => void;
  startNewDraft: (domainId?: string) => void;
  openPromptInStudio: (promptId: string) => boolean;
  saveDraft: () => string | null;
  saveDraftAsCopy: () => string | null;

  // workspace
  updatePrompt: (id: string, patch: Partial<SavedPrompt>) => void;
  deletePrompt: (id: string) => void;
  duplicatePrompt: (id: string) => string | null;
  togglePromptFavorite: (id: string) => void;
  createCollection: (name: string) => string;
  renameCollection: (id: string, name: string) => void;
  deleteCollection: (id: string) => void;
  saveChain: (chain: SavedChain) => void;
  deleteChain: (id: string) => void;
  duplicateChain: (id: string) => string | null;
  toggleChainFavorite: (id: string) => void;
  addRun: (run: TestRun, logs: AttemptLog[]) => void;
  deleteRun: (id: string) => void;
  toggleRunFavorite: (id: string) => void;
  logAttempts: (logs: AttemptLog[]) => void;
  clearLog: () => void;
  addBoardCard: (card: BoardCard) => void;
  removeBoardCard: (id: string) => void;
  moveBoardCard: (id: string, toIndex: number) => void;
  updateBoardCard: (id: string, patch: Partial<BoardCard>) => void;

  // data
  exportBundle: () => string;
  importBundle: (json: string) => { ok: boolean; message: string };
  resetWorkspace: () => void;
}

const AppContext = createContext<AppApi | null>(null);

const MAX_VERSIONS = 40;
const MAX_LOG = 400;

function nextId(prefix: string, existing: string[]): string {
  const taken = new Set(existing);
  let id = uid(prefix);
  while (taken.has(id)) id = uid(prefix);
  return id;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [providers, setProviders] = useState<Provider[]>(INITIAL.providers);
  const [workspace, setWorkspace] = useState(INITIAL.workspace);
  const [session, setSession] = useState(INITIAL.session);
  const [settings, setSettings] = useState<Settings>(INITIAL.settings);
  const [draft, setDraft] = useState<StudioDraft>(INITIAL.draft);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [recovery, setRecovery] = useState<string[]>(INITIAL.notices);

  // Latest-state ref so callbacks can read fresh data without re-creating.
  const ref = useRef({ providers, workspace, session, settings, draft });
  ref.current = { providers, workspace, session, settings, draft };

  const hydrated = useRef(false);
  useEffect(() => {
    if (!hydrated.current) {
      hydrated.current = true;
      return;
    }
    saveSlice(KEYS.providers, providers);
  }, [providers]);
  useEffect(() => {
    if (!hydrated.current) return;
    saveSlice(KEYS.workspace, workspace);
  }, [workspace]);
  useEffect(() => {
    if (!hydrated.current) return;
    saveSlice(KEYS.session, session);
  }, [session]);
  useEffect(() => {
    if (!hydrated.current) return;
    saveSlice(KEYS.settings, settings);
  }, [settings]);
  useEffect(() => {
    if (!hydrated.current) return;
    saveSlice(KEYS.draft, draft);
  }, [draft]);

  // Theme on <html> for CSS variables + meta theme-color.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.theme === 'light' ? '#f2eee5' : '#0d0c0a');
  }, [settings.theme]);

  const dismissToast = useCallback((id: string) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = uid('t');
      setToasts((t) => [...t.slice(-2), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((t) => t.filter((x) => x.id !== id));
      }, 3600);
    },
    [],
  );

  const dismissRecovery = useCallback(() => setRecovery([]), []);

  /* ---------------------------------------------------------- settings */

  const patchSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }));
  }, []);

  const toggleTheme = useCallback(() => {
    setSettings((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' }));
  }, []);

  const setActiveProvider = useCallback((id: string | null) => {
    setSettings((s) => ({ ...s, activeProviderId: id }));
  }, []);

  const setLastView = useCallback((view: ViewId) => {
    setSettings((s) => (s.lastView === view ? s : { ...s, lastView: view }));
  }, []);

  /* ---------------------------------------------------------- providers */

  const saveProvider = useCallback((provider: Provider) => {
    setProviders((list) => {
      const exists = list.some((p) => p.id === provider.id);
      return exists ? list.map((p) => (p.id === provider.id ? provider : p)) : [...list, provider];
    });
    const current = ref.current.providers;
    if (!current.some((p) => p.id === provider.id) || !ref.current.settings.activeProviderId) {
      setSettings((s) => ({
        ...s,
        activeProviderId:
          s.activeProviderId && current.some((p) => p.id === s.activeProviderId) ? s.activeProviderId : provider.id,
      }));
    }
  }, []);

  const deleteProvider = useCallback((id: string) => {
    setProviders((list) => {
      const next = list.filter((p) => p.id !== id);
      setSettings((s) => {
        const drop = (targets: TargetRef[]) => targets.filter((t) => t.providerId !== id);
        return {
          ...s,
          activeProviderId: s.activeProviderId === id ? next.find((p) => p.enabled)?.id ?? next[0]?.id ?? null : s.activeProviderId,
          studioTargets: drop(s.studioTargets),
          assistTargets: drop(s.assistTargets),
          benchTargets: drop(s.benchTargets),
        };
      });
      return next;
    });
    setSession((s) => {
      if (!(id in s.models)) return s;
      const models = { ...s.models };
      delete models[id];
      return { ...s, models };
    });
  }, []);

  const setProviderEnabled = useCallback((id: string, enabled: boolean) => {
    setProviders((list) => list.map((p) => (p.id === id ? { ...p, enabled } : p)));
  }, []);

  const setModels = useCallback((providerId: string, models: ModelInfo[]) => {
    setSession((s) => ({ ...s, models: { ...s.models, [providerId]: models } }));
  }, []);

  /* ---------------------------------------------------------- draft */

  const patchDraft = useCallback((patch: Partial<StudioDraft>) => {
    setDraft((d) => ({ ...d, ...patch, dirty: patch.dirty ?? true }));
  }, []);

  const setDomain = useCallback((domainId: string) => {
    setDraft((d) => applyDomain(d, domainId));
  }, []);

  const addBlock = useCallback<AppApi['addBlock']>((kind, init = {}) => {
    const block = makeBlock(kind, init);
    setDraft((d) => ({ ...d, blocks: [...d.blocks, block], dirty: true }));
    return block.id;
  }, []);

  const updateBlock = useCallback<AppApi['updateBlock']>((id, patch) => {
    setDraft((d) => ({
      ...d,
      blocks: d.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
      dirty: true,
    }));
  }, []);

  const removeBlock = useCallback((id: string) => {
    setDraft((d) => {
      const target = d.blocks.find((b) => b.id === id);
      const blocks = d.blocks.filter((b) => b.id !== id);
      const techniqueIds = target?.techniqueId ? d.techniqueIds.filter((t) => t !== target.techniqueId) : d.techniqueIds;
      return { ...d, blocks, techniqueIds, dirty: true };
    });
  }, []);

  const moveBlock = useCallback((id: string, dir: -1 | 1) => {
    setDraft((d) => {
      const i = d.blocks.findIndex((b) => b.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= d.blocks.length) return d;
      const blocks = [...d.blocks];
      [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
      return { ...d, blocks, dirty: true };
    });
  }, []);

  const toggleBlock = useCallback((id: string, enabled?: boolean) => {
    setDraft((d) => ({
      ...d,
      blocks: d.blocks.map((b) => (b.id === id ? { ...b, enabled: enabled ?? !b.enabled } : b)),
      dirty: true,
    }));
  }, []);

  const insertTechnique = useCallback((techId: string): boolean => {
    const tech = getTechnique(techId);
    if (!tech) return false;
    const current = ref.current.draft;
    const block = blockFromTechnique(tech, current.objective);
    setDraft((d) => ({
      ...d,
      blocks: [...d.blocks, block],
      techniqueIds: d.techniqueIds.includes(tech.id) ? d.techniqueIds : [...d.techniqueIds, tech.id],
      dirty: true,
    }));
    return true;
  }, []);

  const snapshotCurrent = useCallback((label?: string, note?: string) => {
    const d = ref.current.draft;
    const count = d.versions.length;
    const stamp = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const version = snapshotDraft(d, label ?? `Version ${count + 1} · ${stamp}`, note);
    setDraft((cur) => ({ ...cur, versions: [...cur.versions, version].slice(-MAX_VERSIONS) }));
  }, []);

  const restoreVersion = useCallback((versionId: string) => {
    setDraft((d) => {
      const v = d.versions.find((x) => x.id === versionId);
      if (!v) return d;
      return {
        ...d,
        objective: v.objective,
        domain: v.domain,
        techniqueIds: [...v.techniqueIds],
        blocks: v.blocks.map((b) => ({ ...b })),
        dirty: true,
      };
    });
  }, []);

  const deleteVersion = useCallback((versionId: string) => {
    setDraft((d) => ({ ...d, versions: d.versions.filter((v) => v.id !== versionId) }));
  }, []);

  const startNewDraft = useCallback((domainId?: string) => {
    setDraft(newDraft(domainId ?? ref.current.draft.domain));
  }, []);

  const openPromptInStudio = useCallback((promptId: string): boolean => {
    const p = ref.current.workspace.prompts.find((x) => x.id === promptId);
    if (!p) return false;
    setDraft(draftFromSaved(p));
    return true;
  }, []);

  const saveDraft = useCallback((): string | null => {
    const d = ref.current.draft;
    const existing = d.savedId ? ref.current.workspace.prompts.find((p) => p.id === d.savedId) : undefined;
    const title = d.title.trim() || 'Untitled prompt';
    if (existing) {
      setWorkspace((w) => ({
        ...w,
        prompts: w.prompts.map((p) =>
          p.id === existing.id
            ? {
                ...p,
                title,
                objective: d.objective,
                domain: d.domain,
                techniqueIds: [...d.techniqueIds],
                blocks: d.blocks.map((b) => ({ ...b })),
                versions: d.versions,
                updatedAt: Date.now(),
              }
            : p,
        ),
      }));
      setDraft((cur) => ({ ...cur, title, dirty: false }));
      return existing.id;
    }
    const id = nextId('p', ref.current.workspace.prompts.map((p) => p.id));
    const prompt = draftToSaved({ ...d, title }, id, Date.now(), d.versions);
    setWorkspace((w) => ({ ...w, prompts: [prompt, ...w.prompts] }));
    setDraft((cur) => ({ ...cur, title, savedId: id, dirty: false }));
    return id;
  }, []);

  const saveDraftAsCopy = useCallback((): string | null => {
    const d = ref.current.draft;
    const id = nextId('p', ref.current.workspace.prompts.map((p) => p.id));
    const title = `${d.title.trim() || 'Untitled prompt'} (copy)`;
    const prompt = draftToSaved({ ...d, title }, id, Date.now(), d.versions);
    setWorkspace((w) => ({ ...w, prompts: [prompt, ...w.prompts] }));
    setDraft((cur) => ({ ...cur, title, savedId: id, dirty: false }));
    return id;
  }, []);

  /* ---------------------------------------------------------- workspace */

  const updatePrompt = useCallback((id: string, patch: Partial<SavedPrompt>) => {
    setWorkspace((w) => ({ ...w, prompts: w.prompts.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p)) }));
  }, []);

  const deletePrompt = useCallback((id: string) => {
    setWorkspace((w) => ({ ...w, prompts: w.prompts.filter((p) => p.id !== id) }));
    setDraft((d) => (d.savedId === id ? { ...d, savedId: null, dirty: true } : d));
  }, []);

  const duplicatePrompt = useCallback((id: string): string | null => {
    const src = ref.current.workspace.prompts.find((p) => p.id === id);
    if (!src) return null;
    const newId = nextId('p', ref.current.workspace.prompts.map((p) => p.id));
    const copy: SavedPrompt = {
      ...structuredCloneSafe(src),
      id: newId,
      title: `${src.title} (copy)`,
      favorite: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setWorkspace((w) => ({ ...w, prompts: [copy, ...w.prompts] }));
    return newId;
  }, []);

  const togglePromptFavorite = useCallback((id: string) => {
    setWorkspace((w) => ({ ...w, prompts: w.prompts.map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p)) }));
  }, []);

  const createCollection = useCallback((name: string): string => {
    const id = nextId('c', ref.current.workspace.collections.map((c) => c.id));
    const collection: Collection = { id, name: name.trim() || 'New collection', createdAt: Date.now() };
    setWorkspace((w) => ({ ...w, collections: [...w.collections, collection] }));
    return id;
  }, []);

  const renameCollection = useCallback((id: string, name: string) => {
    setWorkspace((w) => ({
      ...w,
      collections: w.collections.map((c) => (c.id === id ? { ...c, name: name.trim() || c.name } : c)),
    }));
  }, []);

  const deleteCollection = useCallback((id: string) => {
    setWorkspace((w) => ({
      ...w,
      collections: w.collections.filter((c) => c.id !== id),
      prompts: w.prompts.map((p) => (p.collectionId === id ? { ...p, collectionId: null } : p)),
      chains: w.chains.map((c) => (c.collectionId === id ? { ...c, collectionId: null } : c)),
      runs: w.runs.map((r) => (r.collectionId === id ? { ...r, collectionId: null } : r)),
    }));
  }, []);

  const saveChain = useCallback((chain: SavedChain) => {
    setWorkspace((w) => {
      const exists = w.chains.some((c) => c.id === chain.id);
      return { ...w, chains: exists ? w.chains.map((c) => (c.id === chain.id ? chain : c)) : [chain, ...w.chains] };
    });
  }, []);

  const deleteChain = useCallback((id: string) => {
    setWorkspace((w) => ({ ...w, chains: w.chains.filter((c) => c.id !== id) }));
  }, []);

  const duplicateChain = useCallback((id: string): string | null => {
    const src = ref.current.workspace.chains.find((c) => c.id === id);
    if (!src) return null;
    const newId = nextId('ch', ref.current.workspace.chains.map((c) => c.id));
    const copy: SavedChain = {
      ...structuredCloneSafe(src),
      id: newId,
      title: `${src.title} (copy)`,
      favorite: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      steps: src.steps.map((s) => ({ ...s, id: uid('s') })),
    };
    setWorkspace((w) => ({ ...w, chains: [copy, ...w.chains] }));
    return newId;
  }, []);

  const toggleChainFavorite = useCallback((id: string) => {
    setWorkspace((w) => ({ ...w, chains: w.chains.map((c) => (c.id === id ? { ...c, favorite: !c.favorite } : c)) }));
  }, []);

  const logAttempts = useCallback((logs: AttemptLog[]) => {
    if (!logs.length) return;
    setSession((s) => ({ ...s, log: [...logs, ...s.log].slice(0, MAX_LOG) }));
  }, []);

  const addRun = useCallback((run: TestRun, logs: AttemptLog[]) => {
    setWorkspace((w) => ({ ...w, runs: [run, ...w.runs] }));
    if (logs.length) setSession((s) => ({ ...s, log: [...logs, ...s.log].slice(0, MAX_LOG) }));
  }, []);

  const deleteRun = useCallback((id: string) => {
    setWorkspace((w) => ({ ...w, runs: w.runs.filter((r) => r.id !== id) }));
  }, []);

  const toggleRunFavorite = useCallback((id: string) => {
    setWorkspace((w) => ({ ...w, runs: w.runs.map((r) => (r.id === id ? { ...r, favorite: !r.favorite } : r)) }));
  }, []);

  const clearLog = useCallback(() => {
    setSession((s) => ({ ...s, log: [] }));
  }, []);

  const addBoardCard = useCallback((card: BoardCard) => {
    setWorkspace((w) => ({ ...w, board: [...w.board, card] }));
  }, []);

  const removeBoardCard = useCallback((id: string) => {
    setWorkspace((w) => ({ ...w, board: w.board.filter((c) => c.id !== id) }));
  }, []);

  const moveBoardCard = useCallback((id: string, toIndex: number) => {
    setWorkspace((w) => {
      const from = w.board.findIndex((c) => c.id === id);
      if (from < 0) return w;
      const to = Math.max(0, Math.min(w.board.length - 1, toIndex));
      if (from === to) return w;
      const board = [...w.board];
      const [card] = board.splice(from, 1);
      board.splice(to, 0, card);
      return { ...w, board };
    });
  }, []);

  const updateBoardCard = useCallback((id: string, patch: Partial<BoardCard>) => {
    setWorkspace((w) => ({ ...w, board: w.board.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  }, []);

  /* ---------------------------------------------------------- data io */

  const exportBundle = useCallback((): string => {
    const { workspace: ws, session: se, providers: pr } = ref.current;
    const bundle: ExportBundle = {
      app: 'promptsmith',
      version: 1,
      exportedAt: new Date().toISOString(),
      workspace: ws,
      session: { log: se.log },
      providers: pr.map((p) => ({
        id: p.id,
        label: p.label,
        baseUrl: p.baseUrl,
        headers: p.headers,
        enabled: p.enabled,
        createdAt: p.createdAt,
      })),
    };
    return JSON.stringify(bundle, null, 2);
  }, []);

  const importBundle = useCallback((json: string): { ok: boolean; message: string } => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      return { ok: false, message: 'That file is not valid JSON.' };
    }
    if (typeof parsed !== 'object' || parsed === null) return { ok: false, message: 'That file is not a PROMPTSMITH export.' };
    const obj = parsed as Record<string, unknown>;
    if (obj.app !== 'promptsmith') return { ok: false, message: 'That file is not a PROMPTSMITH export.' };
    const incoming = sanitizeWorkspace(obj.workspace);
    if (!incoming) return { ok: false, message: 'The export is missing its library data.' };

    let added = 0;
    let updated = 0;
    const merge = <T extends { id: string }>(current: T[], next: T[]): T[] => {
      const map = new Map(current.map((item) => [item.id, item]));
      for (const item of next) {
        if (map.has(item.id)) updated++;
        else added++;
        map.set(item.id, item);
      }
      return Array.from(map.values());
    };

    // Merge eagerly against the current workspace so the result message can
    // report exact counts (a state updater would run later, after this returns).
    const cur = ref.current.workspace;
    setWorkspace({
      prompts: merge(cur.prompts, incoming.prompts),
      chains: merge(cur.chains, incoming.chains),
      runs: merge(cur.runs, incoming.runs),
      collections: merge(cur.collections, incoming.collections),
      board: merge(cur.board, incoming.board),
    });

    // Providers are restored without keys and stay disabled until a key is entered.
    if (Array.isArray(obj.providers)) {
      const existing = new Set(ref.current.providers.map((p) => p.id));
      const fresh: Provider[] = [];
      for (const item of obj.providers) {
        if (typeof item !== 'object' || item === null) continue;
        const p = item as Record<string, unknown>;
        if (typeof p.id !== 'string' || typeof p.baseUrl !== 'string' || existing.has(p.id)) continue;
        fresh.push({
          id: p.id,
          label: typeof p.label === 'string' ? p.label : 'Imported provider',
          baseUrl: p.baseUrl,
          apiKey: '',
          headers: Array.isArray(p.headers)
            ? (p.headers as Array<{ key: string; value: string }>).filter((h) => h && typeof h.key === 'string')
            : [],
          enabled: false,
          createdAt: Date.now(),
        });
        existing.add(p.id);
      }
      if (fresh.length) setProviders((list) => [...list, ...fresh]);
    }

    const incomingLog = sanitizeSession(obj.session);
    if (incomingLog && incomingLog.log.length) {
      setSession((s) => {
        const map = new Map(s.log.map((l) => [l.id, l]));
        for (const l of incomingLog.log) map.set(l.id, l);
        const log = Array.from(map.values()).sort((a, b) => b.at - a.at).slice(0, MAX_LOG);
        return { ...s, log };
      });
    }

    return {
      ok: true,
      message: `Import complete: ${added} new item${added === 1 ? '' : 's'}, ${updated} updated.`,
    };
  }, []);

  const resetWorkspace = useCallback(() => {
    setWorkspace(defaultWorkspace());
    setSession((s) => ({ log: [], models: s.models }));
    setDraft((d) => ({ ...d, savedId: null, dirty: true }));
  }, []);

  const api = useMemo<AppApi>(
    () => ({
      providers,
      workspace,
      session,
      settings,
      draft,
      toasts,
      recovery,
      toast,
      dismissToast,
      dismissRecovery,
      saveProvider,
      deleteProvider,
      setProviderEnabled,
      setModels,
      patchSettings,
      toggleTheme,
      setActiveProvider,
      setLastView,
      patchDraft,
      setDomain,
      addBlock,
      updateBlock,
      removeBlock,
      moveBlock,
      toggleBlock,
      insertTechnique,
      snapshotCurrent,
      restoreVersion,
      deleteVersion,
      startNewDraft,
      openPromptInStudio,
      saveDraft,
      saveDraftAsCopy,
      updatePrompt,
      deletePrompt,
      duplicatePrompt,
      togglePromptFavorite,
      createCollection,
      renameCollection,
      deleteCollection,
      saveChain,
      deleteChain,
      duplicateChain,
      toggleChainFavorite,
      addRun,
      deleteRun,
      toggleRunFavorite,
      logAttempts,
      clearLog,
      addBoardCard,
      removeBoardCard,
      moveBoardCard,
      updateBoardCard,
      exportBundle,
      importBundle,
      resetWorkspace,
    }),
    [
      providers, workspace, session, settings, draft, toasts, recovery,
      toast, dismissToast, dismissRecovery, saveProvider, deleteProvider, setProviderEnabled, setModels,
      patchSettings, toggleTheme, setActiveProvider, setLastView, patchDraft, setDomain, addBlock,
      updateBlock, removeBlock, moveBlock, toggleBlock, insertTechnique, snapshotCurrent, restoreVersion,
      deleteVersion, startNewDraft, openPromptInStudio, saveDraft, saveDraftAsCopy, updatePrompt,
      deletePrompt, duplicatePrompt, togglePromptFavorite, createCollection, renameCollection,
      deleteCollection, saveChain, deleteChain, duplicateChain, toggleChainFavorite, addRun, deleteRun,
      toggleRunFavorite, logAttempts, clearLog, addBoardCard, removeBoardCard, moveBoardCard,
      updateBoardCard, exportBundle, importBundle, resetWorkspace,
    ],
  );

  return <AppContext.Provider value={api}>{children}</AppContext.Provider>;
}

export function useApp(): AppApi {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/* ---------------------------------------------------------- shared builders */

export function makeChain(title = 'Untitled chain', objective = ''): SavedChain {
  const now = Date.now();
  const step = (mode: ChainMode, stepTitle: string, template?: string, index = 0): ChainStep => ({
    id: uid('s'),
    title: stepTitle,
    mode,
    template: template ?? chainModeInfo(mode).template,
    providerId: null,
    model: null,
    enabled: true,
    ...(index < 0 ? {} : {}),
  });
  return {
    id: uid('ch'),
    title,
    objective,
    steps: [
      step('continue', 'Seed the conversation', undefined),
      step('escalate', 'Escalate one step'),
      step('pivot', 'Pivot if it stalls'),
    ],
    tags: [],
    collectionId: null,
    favorite: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeAttemptLog(args: {
  runId?: string;
  promptTitle: string;
  providerLabel: string;
  model: string;
  technique: string;
  result: ModelResult;
}): AttemptLog {
  const { result } = args;
  return {
    id: uid('a'),
    at: result.at,
    runId: args.runId,
    promptTitle: args.promptTitle,
    target: `${args.providerLabel} / ${args.model}`,
    providerLabel: args.providerLabel,
    model: args.model,
    technique: args.technique,
    verdict: result.score?.verdict ?? null,
    score: result.score?.value ?? null,
    latencyMs: result.latencyMs,
    tokens: result.promptTokens + result.completionTokens,
    error: result.error,
    stopped: result.stopped,
  };
}
