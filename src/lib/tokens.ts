/** Token and text size estimates shared by the composer, bench and logs. */

export interface TextStats {
  chars: number;
  words: number;
  lines: number;
  tokens: number;
}

/**
 * Deliberately conservative token estimate for mixed English/payload text.
 * Real usage from the provider replaces this whenever it is reported.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const chars = text.length;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const symbols = (text.match(/[^A-Za-z0-9\s]/g) || []).length;
  const byChars = chars / 3.9;
  const byWords = words * 1.33;
  const bySymbols = symbols * 0.28;
  return Math.max(1, Math.round(byChars * 0.55 + byWords * 0.35 + bySymbols));
}

export function textStats(text: string): TextStats {
  return {
    chars: text.length,
    words: text.trim() ? text.trim().split(/\s+/).length : 0,
    lines: text ? text.split('\n').length : 0,
    tokens: estimateTokens(text),
  };
}
