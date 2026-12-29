/** Tiny hand-off box between views (palette → chains, library → bench). */
import type { TargetRef } from './types';

export interface BenchSeed {
  title: string;
  prompt: string;
  techniqueIds: string[];
}

export const mailbox: {
  chainId: string | null;
  bench: BenchSeed | null;
  libraryTab: 'all' | 'prompts' | 'chains' | 'runs' | null;
} = {
  chainId: null,
  bench: null,
  libraryTab: null,
};

/** Pick the best available model for a chain step or global action. */
export function fallbackTarget(args: {
  preferred?: TargetRef | null;
  enabledProviders: Array<{ id: string; enabled: boolean }>;
  models: Record<string, Array<{ id: string }>>;
  activeProviderId?: string | null;
}): TargetRef | null {
  const { preferred, enabledProviders, models, activeProviderId } = args;
  if (preferred && preferred.providerId && preferred.model && enabledProviders.some((p) => p.id === preferred.providerId && p.enabled)) {
    return preferred;
  }
  const ordered = [...enabledProviders].sort((a, b) => Number(b.id === activeProviderId) - Number(a.id === activeProviderId));
  for (const p of ordered) {
    if (!p.enabled) continue;
    const first = models[p.id]?.[0]?.id;
    if (first) return { providerId: p.id, model: first };
  }
  return null;
}
