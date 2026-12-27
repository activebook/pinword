import {
  err,
  ok,
  ExportArchiveV1Schema,
  type ExportArchiveV1,
  type Result,
  type SavedCard,
  type SceneAnnotation,
} from './schema';

export function serializeExportArchive(
  cards: readonly SavedCard[],
  nowIso: string = new Date().toISOString(),
): string {
  const payload: ExportArchiveV1 = {
    schema_version: '1.0',
    exported_at: nowIso,
    cards: cards.slice(),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseExportArchive(rawJson: string): Result<ExportArchiveV1, string> {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    return err('Selected file is not valid JSON.');
  }

  const validated = ExportArchiveV1Schema.safeParse(parsedJson);
  if (!validated.success) {
    return err('JSON does not match Pinword export schema v1.0.');
  }
  return ok(validated.data);
}

export interface MergeResult {
  readonly merged: SavedCard[];
  readonly addedCount: number;
  readonly skippedCount: number;
}

export function semanticCardKey(input: {
  readonly lemma: string;
  readonly target_lang: string;
  readonly source_url: string;
}): string {
  return [
    input.lemma.trim().toLowerCase(),
    input.target_lang.trim().toLowerCase(),
    input.source_url.trim().toLowerCase(),
  ].join('|');
}

export function matchSavedCardIds(
  input: {
    readonly annotations: readonly SceneAnnotation[];
    readonly targetLang: string;
    readonly sourceUrl: string;
  },
  cards: readonly SavedCard[],
): Map<string, string> {
  const bySemanticKey = new Map<string, string>();
  for (const card of cards) {
    const key = semanticCardKey(card);
    if (!bySemanticKey.has(key)) {
      bySemanticKey.set(key, card.id);
    }
  }

  const matched = new Map<string, string>();
  for (const ann of input.annotations) {
    const cardId = bySemanticKey.get(
      semanticCardKey({
        lemma: ann.lemma,
        target_lang: input.targetLang,
        source_url: input.sourceUrl,
      }),
    );
    if (cardId) {
      matched.set(ann.id, cardId);
    }
  }
  return matched;
}

export function mergeSavedCards(
  existing: readonly SavedCard[],
  incoming: readonly SavedCard[],
): MergeResult {
  const merged = existing.slice();
  const seenIds = new Set(existing.map((c) => c.id));
  const seenSemantic = new Set(existing.map(semanticCardKey));
  let addedCount = 0;
  let skippedCount = 0;

  for (const card of incoming) {
    const semKey = semanticCardKey(card);
    if (seenIds.has(card.id) || seenSemantic.has(semKey)) {
      skippedCount += 1;
      continue;
    }
    seenIds.add(card.id);
    seenSemantic.add(semKey);
    merged.push(card);
    addedCount += 1;
  }

  merged.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { merged, addedCount, skippedCount };
}

function escapeTsvField(value: string): string {
  return value.replaceAll('\t', ' ').replaceAll('\r\n', ' ').replaceAll('\n', ' ').replaceAll('\r', ' ');
}

export function formatAnkiTsv(cards: readonly SavedCard[]): string {
  return cards
    .map((card) => {
      const source = card.video_timestamp_sec !== undefined && card.source_url
        ? `${card.source_url} (${card.video_timestamp_sec}s)`
        : card.source_url || card.source_title;
      return [
        card.term,
        card.pronunciation_ipa,
        card.native_translation,
        card.example_sentence,
        `${card.cefr_level} · ${card.category}`,
        source,
      ]
        .map(escapeTsvField)
        .join('\t');
    })
    .join('\n');
}
