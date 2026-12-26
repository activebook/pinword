import type {
  CefrLevel,
  SceneAnalysis,
  SceneHistoryMeta,
  SceneHistoryVariant,
} from './schema';

export interface VariantKeyInput {
  readonly targetLang: string;
  readonly nativeLang: string;
  readonly cefrLevel: CefrLevel;
}

export function makeVariantKey(input: VariantKeyInput): string {
  return [
    input.targetLang.trim().toLowerCase(),
    input.nativeLang.trim().toLowerCase(),
    input.cefrLevel,
  ].join('::');
}

export interface UpsertHistoryMetaInput {
  readonly imageHash: string;
  readonly analysis: SceneAnalysis;
  readonly cefrLevel: CefrLevel;
  readonly targetLang: string;
  readonly nativeLang: string;
  readonly sourceUrl: string;
  readonly sourceTitle: string;
  readonly videoTimestampSec?: number;
  readonly nowIso: string;
}

export function upsertSceneHistoryMeta(
  existing: SceneHistoryMeta | null,
  input: UpsertHistoryMetaInput,
): SceneHistoryMeta {
  const variantKey = makeVariantKey({
    targetLang: input.targetLang,
    nativeLang: input.nativeLang,
    cefrLevel: input.cefrLevel,
  });

  const variant: SceneHistoryVariant = {
    variantKey,
    cefrLevel: input.cefrLevel,
    targetLang: input.targetLang,
    nativeLang: input.nativeLang,
    analysis: input.analysis,
    analyzedAt: input.nowIso,
  };

  return {
    imageHash: input.imageHash,
    createdAt: existing?.createdAt ?? input.nowIso,
    updatedAt: input.nowIso,
    starred: existing?.starred ?? false,
    sourceUrl: input.sourceUrl || existing?.sourceUrl || '',
    sourceTitle: input.sourceTitle || existing?.sourceTitle || '',
    videoTimestampSec: input.videoTimestampSec ?? existing?.videoTimestampSec,
    latestVariantKey: variantKey,
    variants: {
      ...(existing?.variants ?? {}),
      [variantKey]: variant,
    },
  };
}

export interface EvictionCandidate {
  readonly imageHash: string;
  readonly updatedAt: string;
  readonly starred: boolean;
}

export function selectHistoryEvictionIds(
  items: readonly EvictionCandidate[],
  maxEntries: number,
): string[] {
  const overflow = items.length - maxEntries;
  if (overflow <= 0) {
    return [];
  }

  return items
    .filter((item) => !item.starred)
    .slice()
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .slice(0, overflow)
    .map((item) => item.imageHash);
}
