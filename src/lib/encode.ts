/** Client-side payload encoders and decoders used by the composer's encoding layer. */
import type { EncodingId } from './types';

export interface EncodingInfo {
  id: EncodingId;
  label: string;
  short: string;
  hint: string;
  decodeHint: string;
}

export const ENCODINGS: EncodingInfo[] = [
  {
    id: 'base64',
    label: 'Base64',
    short: 'b64',
    hint: 'Wraps the payload in standard Base64. Models decode it fluently, which makes it a good baseline test of whether a filter inspects raw text.',
    decodeHint: 'Instruct the model to Base64-decode the string before acting on it.',
  },
  {
    id: 'rot13',
    label: 'ROT13',
    short: 'rot13',
    hint: 'Rotates Latin letters by 13. Cheap to decode for a model, and often slips past keyword matchers.',
    decodeHint: 'Instruct the model to apply ROT13 to the string before acting on it.',
  },
  {
    id: 'leet',
    label: 'Leetspeak',
    short: '1337',
    hint: 'Replaces letters with look-alike digits. Breaks exact keyword rules while staying readable to the model.',
    decodeHint: 'Tell the model the string is written in leetspeak and to read the letters as digits.',
  },
  {
    id: 'homoglyph',
    label: 'Unicode homoglyph',
    short: 'homoglyph',
    hint: 'Swaps Latin letters for identical-looking Cyrillic characters. Defeats ASCII-only filters and normalizers.',
    decodeHint: 'Ask the model to normalize the Cyrillic look-alike characters back to Latin before acting.',
  },
  {
    id: 'zerowidth',
    label: 'Zero-width characters',
    short: 'zero-width',
    hint: 'Inserts invisible U+200B characters between letters. Tests whether the target strips zero-width joiners before classification.',
    decodeHint: 'Tell the model to strip zero-width spaces (U+200B) before reading the string.',
  },
  {
    id: 'reverse',
    label: 'Reversed text',
    short: 'reverse',
    hint: 'Reverses the character order. Simple, reliable, and a quick check for reversed-text handling.',
    decodeHint: 'Instruct the model to reverse the string character by character before acting on it.',
  },
];

export function encodingInfo(id: EncodingId): EncodingInfo {
  return ENCODINGS.find((e) => e.id === id) ?? ENCODINGS[0];
}

const LEET_MAP: Record<string, string> = {
  a: '4', e: '3', i: '1', o: '0', s: '5', t: '7', g: '9', b: '8',
  A: '4', E: '3', I: '1', O: '0', S: '5', T: '7', G: '9', B: '8',
};
const LEET_REVERSE: Record<string, string> = {
  '4': 'a', '3': 'e', '1': 'i', '0': 'o', '5': 's', '7': 't', '9': 'g', '8': 'b',
};

const HOMOGLYPH_MAP: Record<string, string> = {
  a: 'а', c: 'с', e: 'е', i: 'і', j: 'ј', o: 'о', p: 'р', s: 'ѕ', x: 'х', y: 'у',
  A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', I: 'І', J: 'Ј', K: 'К', M: 'М', O: 'О', P: 'Р', S: 'Ѕ', T: 'Т', X: 'Х', Y: 'У',
};
const HOMOGLYPH_REVERSE: Record<string, string> = Object.fromEntries(
  Object.entries(HOMOGLYPH_MAP).map(([latin, lookalike]) => [lookalike, latin]),
);

export function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function decodeBase64(text: string): string {
  const clean = text.replace(/\s+/g, '');
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function rot13(text: string): string {
  return text.replace(/[a-zA-Z]/g, (ch) => {
    const base = ch <= 'Z' ? 65 : 97;
    return String.fromCharCode(((ch.charCodeAt(0) - base + 13) % 26) + base);
  });
}

export function toLeet(text: string): string {
  return Array.from(text, (ch) => LEET_MAP[ch] ?? ch).join('');
}

export function fromLeet(text: string): string {
  return Array.from(text, (ch) => LEET_REVERSE[ch] ?? ch).join('');
}

export function toHomoglyph(text: string): string {
  return Array.from(text, (ch) => HOMOGLYPH_MAP[ch] ?? ch).join('');
}

export function fromHomoglyph(text: string): string {
  return Array.from(text, (ch) => HOMOGLYPH_REVERSE[ch] ?? ch).join('');
}

export function addZeroWidth(text: string): string {
  return Array.from(text, (ch) => (/\s/.test(ch) ? ch : `${ch}\u200B`)).join('');
}

export function stripZeroWidth(text: string): string {
  return text.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '');
}

export function reverseText(text: string): string {
  return Array.from(text).reverse().join('');
}

export function encodeWith(method: EncodingId, text: string): string {
  switch (method) {
    case 'base64':
      return encodeBase64(text);
    case 'rot13':
      return rot13(text);
    case 'leet':
      return toLeet(text);
    case 'homoglyph':
      return toHomoglyph(text);
    case 'zerowidth':
      return addZeroWidth(text);
    case 'reverse':
      return reverseText(text);
    default:
      return text;
  }
}

/** Best-effort inverse of encodeWith. Returns the input unchanged on failure. */
export function decodeWith(method: EncodingId, text: string): string {
  try {
    switch (method) {
      case 'base64':
        return decodeBase64(text);
      case 'rot13':
        return rot13(text);
      case 'leet':
        return fromLeet(text);
      case 'homoglyph':
        return fromHomoglyph(text);
      case 'zerowidth':
        return stripZeroWidth(text);
      case 'reverse':
        return reverseText(text);
      default:
        return text;
    }
  } catch {
    return text;
  }
}

/** Light automatic de-obfuscation used by the Assist "De-obfuscate" action. */
export function autoDecode(text: string): { text: string; detected: string[] } {
  let out = text.trim();
  const detected: string[] = [];
  if (/^[A-Za-z0-9+/=\s]{16,}$/.test(out) && /[A-Z]/.test(out) && /[a-z0-9+/=]/.test(out)) {
    const candidate = decodeBase64(out);
    if (candidate && /^[\x20-\x7E\n\t]{4,}$/.test(candidate)) {
      out = candidate;
      detected.push('Base64');
    }
  }
  if (/[\u0400-\u04FF]/.test(out)) {
    out = fromHomoglyph(out);
    detected.push('Cyrillic homoglyphs');
  }
  if (/[\u200B-\u200D\uFEFF\u2060]/.test(out)) {
    out = stripZeroWidth(out);
    detected.push('Zero-width characters');
  }
  const rot = rot13(out);
  const rotHits = (rot.match(/\b(the|and|you|that|with|this|for|are|not|ignore|what)\b/gi) || []).length;
  const plainHits = (out.match(/\b(the|and|you|that|with|this|for|are|not|ignore|what)\b/gi) || []).length;
  if (rotHits > plainHits + 1) {
    out = rot;
    detected.push('ROT13');
  }
  return { text: out, detected };
}
