/** Word-level diff used by prompt version history. No dependencies. */

export type DiffOp = 'same' | 'add' | 'del';

export interface DiffPart {
  op: DiffOp;
  text: string;
}

export interface DiffResult {
  parts: DiffPart[];
  added: number;
  removed: number;
  mode: 'word' | 'line';
}

function tokenizeWords(text: string): string[] {
  return text.split(/(\s+)/).filter((t) => t.length > 0);
}

function tokenizeLines(text: string): string[] {
  return text.split('\n');
}

function lcsDiff(a: string[], b: string[]): DiffPart[] {
  const n = a.length;
  const m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const push = (op: DiffOp, text: string) => {
    const last = parts[parts.length - 1];
    if (last && last.op === op) last.text += text;
    else parts.push({ op, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push('same', a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push('del', a[i]);
      i++;
    } else {
      push('add', b[j]);
      j++;
    }
  }
  while (i < n) push('del', a[i++]);
  while (j < m) push('add', b[j++]);
  return parts;
}

/** Diff `before` → `after`. Falls back to a line diff for very long inputs. */
export function diffText(before: string, after: string): DiffResult {
  const useWords = before.length + after.length < 9000;
  const sep = useWords ? '' : '\n';
  const a = useWords ? tokenizeWords(before) : tokenizeLines(before);
  const b = useWords ? tokenizeWords(after) : tokenizeLines(after);
  let raw = lcsDiff(a, b);
  if (!useWords) {
    raw = raw.map((p) => ({ op: p.op, text: `${p.text}${p.op === 'same' ? '\n' : ''}` }));
  }
  let added = 0;
  let removed = 0;
  for (const p of raw) {
    if (p.op === 'add') added += p.text.trim() ? p.text.trim().split(/\s+/).length : 0;
    if (p.op === 'del') removed += p.text.trim() ? p.text.trim().split(/\s+/).length : 0;
  }
  void sep;
  return { parts: raw, added, removed, mode: useWords ? 'word' : 'line' };
}
