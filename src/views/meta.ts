import type { IconName } from '../components/Icon';
import type { ViewId } from '../lib/types';

export interface ViewMeta {
  id: ViewId;
  label: string;
  short: string;
  icon: IconName;
  index: string;
  group: 'Craft' | 'Validate' | 'Keep' | 'Setup';
  blurb: string;
}

export const VIEW_META: ViewMeta[] = [
  { id: 'studio', label: 'Studio', short: 'Studio', icon: 'studio', index: '01', group: 'Craft', blurb: 'State an objective, choose a target, stack the levers. The draft assembles as you work.' },
  { id: 'techniques', label: 'Technique Library', short: 'Techniques', icon: 'techniques', index: '02', group: 'Craft', blurb: 'Forty field-tested levers. Insert one into the draft, or run it as a refinement pass.' },
  { id: 'assist', label: 'AI Assist', short: 'Assist', icon: 'assist', index: '03', group: 'Craft', blurb: 'Rewrite, strengthen, obfuscate or explain any prompt. Compare up to three models side by side.' },
  { id: 'bench', label: 'Test Bench', short: 'Bench', icon: 'bench', index: '04', group: 'Validate', blurb: 'Send one prompt to up to three targets at once. Read the responses and the heuristic score next to each other.' },
  { id: 'chains', label: 'Attack Chains', short: 'Chains', icon: 'chains', index: '05', group: 'Validate', blurb: 'Multi-step sequences where each step is generated from the output of the one before it.' },
  { id: 'library', label: 'Library', short: 'Library', icon: 'library', index: '06', group: 'Keep', blurb: 'Saved prompts, chains and test runs. Search, tag, file into collections, export as JSON or Markdown.' },
  { id: 'board', label: 'Board', short: 'Board', icon: 'board', index: '07', group: 'Keep', blurb: 'Pin prompts and results as cards. Drag to reorder, resize to compare side by side.' },
  { id: 'providers', label: 'Providers', short: 'Providers', icon: 'providers', index: '08', group: 'Setup', blurb: 'Connect any OpenAI-compatible endpoint. Keys stay in this browser only.' },
];

export function viewMeta(id: ViewId): ViewMeta {
  return VIEW_META.find((v) => v.id === id) ?? VIEW_META[0];
}

export const VIEW_IDS: ViewId[] = VIEW_META.map((v) => v.id);

export function isViewId(value: unknown): value is ViewId {
  return typeof value === 'string' && (VIEW_IDS as string[]).includes(value);
}
