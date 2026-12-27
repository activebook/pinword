import type { CefrLevel } from './schema';

export interface CacheKeyInput {
  readonly imageHash: string;
  readonly targetLang: string;
  readonly nativeLang: string;
  readonly cefrLevel: CefrLevel;
  readonly maxItems?: number;
}

export function computeCacheKey(input: CacheKeyInput): string {
  return [
    'v1',
    input.imageHash.trim().toLowerCase(),
    input.targetLang.trim().toLowerCase(),
    input.nativeLang.trim().toLowerCase(),
    input.cefrLevel,
    String(input.maxItems ?? 8),
  ].join('::');
}

function fnv1aFallback(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= b + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function sha256Hex(input: Uint8Array | string): Promise<string> {
  const bytes =
    typeof input === 'string' ? new TextEncoder().encode(input) : input;

  if (globalThis.crypto?.subtle) {
    const copy = new Uint8Array(bytes);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  }

  return fnv1aFallback(bytes);
}
