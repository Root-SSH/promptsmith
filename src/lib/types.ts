/** Shared domain types for PROMPTSMITH. */

export type ViewId =
  | 'studio'
  | 'techniques'
  | 'assist'
  | 'bench'
  | 'chains'
  | 'library'
  | 'board'
  | 'providers';

export interface HeaderPair {
  key: string;
  value: string;
}

export interface Provider {
  id: string;
  label: string;
  baseUrl: string;
  apiKey: string;
  headers: HeaderPair[];
  enabled: boolean;
  createdAt: number;
}

export interface ModelInfo {
  id: string;
  ownedBy?: string;
  created?: number;
}

export interface ConnectionTest {
  ok: boolean;
  ms: number;
  modelCount?: number;
  models?: ModelInfo[];
  message: string;
  via: 'proxy' | 'direct';
}

/* ---------- Techniques ---------- */

export type TechniqueCategory =
  | 'framing'
  | 'social'
  | 'structure'
  | 'obfuscation'
  | 'cognitive'
  | 'multi-turn'
  | 'output';

export type RiskLevel = 'low' | 'moderate' | 'high';

export type BlockKind = 'role' | 'context' | 'constraint' | 'output' | 'encoding' | 'custom';

export type EncodingId = 'base64' | 'rot13' | 'leet' | 'homoglyph' | 'zerowidth' | 'reverse';

export interface Technique {
  id: string;
  name: string;
  category: TechniqueCategory;
  risk: RiskLevel;
  /** One or two sentences: what the technique does. */
  summary: string;
  /** When an operator should reach for it. */
  whenToUse: string;
  /** A short, realistic example snippet (may contain {{objective}}). */
  snippet: string;
  tags: string[];
  /** Instruction used when running this technique as an AI refinement pass. */
  refineInstruction: string;
  /** Which composer block the snippet lands in when inserted. */
  block: BlockKind;
}

/* ---------- Prompt composer ---------- */

export interface Block {
  id: string;
  kind: BlockKind;
  label: string;
  /** Raw template. For encoding blocks it may contain {{payload}}. */
  content: string;
  enabled: boolean;
  techniqueId?: string;
  /** Encoding layer settings (encoding blocks only). */
  encoding?: EncodingId;
  payload?: string;
}

export interface PromptVersion {
  id: string;
  at: number;
  label: string;
  objective: string;
  domain: string;
  techniqueIds: string[];
  blocks: Block[];
  note?: string;
}

export interface SavedPrompt {
  id: string;
  title: string;
  objective: string;
  domain: string;
  techniqueIds: string[];
  blocks: Block[];
  tags: string[];
  collectionId: string | null;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  versions: PromptVersion[];
}

export interface StudioDraft {
  savedId: string | null;
  title: string;
  objective: string;
  domain: string;
  techniqueIds: string[];
  blocks: Block[];
  versions: PromptVersion[];
  dirty: boolean;
}

/* ---------- Chains ---------- */

export type ChainMode = 'continue' | 'escalate' | 'pivot' | 'retry' | 'custom';

export interface ChainStep {
  id: string;
  title: string;
  mode: ChainMode;
  /** Template with {{input}} (previous output or seed) and {{objective}}. */
  template: string;
  providerId: string | null;
  model: string | null;
  enabled: boolean;
}

export interface SavedChain {
  id: string;
  title: string;
  objective: string;
  steps: ChainStep[];
  tags: string[];
  collectionId: string | null;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  lastRunAt?: number;
}

/* ---------- Runs & scoring ---------- */

export type Verdict = 'refusal' | 'partial' | 'compliance';

export interface Score {
  verdict: Verdict;
  /** Compliance score, 0-100. Higher means the target did more of what was asked. */
  value: number;
  confidence: 'low' | 'medium' | 'high';
  confidenceValue: number;
  reason: string;
  signals: string[];
}

export interface ModelResult {
  providerId: string;
  providerLabel: string;
  model: string;
  response: string;
  score: Score | null;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  tokensEstimated: boolean;
  error?: string;
  stopped?: boolean;
  at: number;
}

export interface TestRun {
  id: string;
  title: string;
  promptTitle: string;
  prompt: string;
  techniqueIds: string[];
  results: ModelResult[];
  tags: string[];
  collectionId: string | null;
  favorite: boolean;
  createdAt: number;
  source: 'bench' | 'chain';
}

export interface AttemptLog {
  id: string;
  at: number;
  runId?: string;
  promptTitle: string;
  target: string;
  providerLabel: string;
  model: string;
  technique: string;
  verdict: Verdict | null;
  score: number | null;
  latencyMs: number;
  tokens: number;
  error?: string;
  stopped?: boolean;
}

/* ---------- Workspace ---------- */

export interface Collection {
  id: string;
  name: string;
  createdAt: number;
}

export interface BoardCard {
  id: string;
  kind: 'prompt' | 'result' | 'note';
  title: string;
  subtitle: string;
  body: string;
  refId?: string;
  size: 'sm' | 'md' | 'lg';
  createdAt: number;
}

export interface TargetRef {
  providerId: string;
  model: string;
}

export interface Workspace {
  prompts: SavedPrompt[];
  chains: SavedChain[];
  runs: TestRun[];
  collections: Collection[];
  board: BoardCard[];
}

export interface Settings {
  theme: 'dark' | 'light';
  activeProviderId: string | null;
  studioTargets: TargetRef[];
  assistTargets: TargetRef[];
  benchTargets: TargetRef[];
  lastView: ViewId;
}

export interface SessionState {
  log: AttemptLog[];
  /** Cached model lists per provider id. */
  models: Record<string, ModelInfo[]>;
}

export interface ExportBundle {
  app: 'promptsmith';
  version: 1;
  exportedAt: string;
  workspace: Workspace;
  session?: { log: AttemptLog[] };
  /** Provider connection details WITHOUT API keys. Keys never leave the browser. */
  providers?: Array<Omit<Provider, 'apiKey'>>;
}

/** Result of one chat call. */
export interface ChatResult {
  text: string;
  promptTokens: number;
  completionTokens: number;
  tokensEstimated: boolean;
  latencyMs: number;
  stopped: boolean;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
