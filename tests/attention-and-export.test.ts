import { describe, expect, it } from 'vitest';
import { ATTENTION_SCROLL_THRESHOLD_PX, decideRevealAction } from '../src/core/attention';
import {
  formatAnkiTsv,
  matchSavedCardIds,
  mergeSavedCards,
  parseExportArchive,
  semanticCardKey,
  serializeExportArchive,
} from '../src/core/export';
import { computeCacheKey, sha256Hex } from '../src/core/hash';
import type { SavedCard } from '../src/core/schema';

function makeCard(overrides: Partial<SavedCard> = {}): SavedCard {
  return {
    id: 'card-1',
    created_at: '2026-12-25T10:00:00.000Z',
    term: 'gooseneck kettle',
    lemma: 'gooseneck kettle',
    part_of_speech: 'noun',
    cefr_level: 'C1',
    pronunciation_ipa: '/ˈɡuːsnɛk ˈkɛtəl/',
    native_translation: '细口手冲壶',
    example_sentence: 'Pour slowly\tfrom the kettle\ninto the filter.',
    category: 'object',
    target_lang: 'English',
    native_lang: 'Simplified Chinese',
    thumbnail_data_url: 'data:image/jpeg;base64,abc',
    source_url: 'https://www.youtube.com/watch?v=demo',
    source_title: 'Pour-Over Guide',
    video_timestamp_sec: 142,
    box: { ymin: 0.4, xmin: 0.4, ymax: 0.7, xmax: 0.6 },
    ...overrides,
  };
}

describe('attention-aware reveal state machine (AC-5)', () => {
  it('auto-opens when user stayed idle under attention_aware', () => {
    expect(
      decideRevealAction({
        revealMode: 'attention_aware',
        scrollDeltaPx: ATTENTION_SCROLL_THRESHOLD_PX,
        userClickedSinceStart: false,
        elapsedMs: 2800,
      }),
    ).toBe('auto_open');
  });

  it('shows ready pill when user scrolled past threshold or clicked elsewhere', () => {
    expect(
      decideRevealAction({
        revealMode: 'attention_aware',
        scrollDeltaPx: ATTENTION_SCROLL_THRESHOLD_PX + 1,
        userClickedSinceStart: false,
        elapsedMs: 2800,
      }),
    ).toBe('show_ready_pill');

    expect(
      decideRevealAction({
        revealMode: 'attention_aware',
        scrollDeltaPx: 0,
        userClickedSinceStart: true,
        elapsedMs: 1200,
      }),
    ).toBe('show_ready_pill');
  });

  it('respects explicit always_open and pill_only overrides', () => {
    expect(
      decideRevealAction({
        revealMode: 'always_open',
        scrollDeltaPx: 900,
        userClickedSinceStart: true,
        elapsedMs: 4000,
      }),
    ).toBe('auto_open');
    expect(
      decideRevealAction({
        revealMode: 'pill_only',
        scrollDeltaPx: 0,
        userClickedSinceStart: false,
        elapsedMs: 300,
      }),
    ).toBe('show_ready_pill');
  });
});

describe('export / import & Anki TSV (AC-6)', () => {
  it('round-trips JSON export and merges idempotently across double imports', () => {
    const cards = [makeCard({ id: 'a' }), makeCard({ id: 'b', lemma: 'mug', term: 'ceramic mug' })];
    const json = serializeExportArchive(cards, '2026-12-25T12:00:00.000Z');

    const parsed = parseExportArchive(json);
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;

    const first = mergeSavedCards([], parsed.value.cards);
    expect(first.addedCount).toBe(2);
    expect(first.skippedCount).toBe(0);

    const second = mergeSavedCards(first.merged, parsed.value.cards);
    expect(second.addedCount).toBe(0);
    expect(second.skippedCount).toBe(2);
    expect(second.merged).toHaveLength(2);
  });

  it('rejects corrupt JSON cleanly', () => {
    expect(parseExportArchive('{broken').kind).toBe('err');
    expect(parseExportArchive('{"schema_version":"2.0","cards":[]}').kind).toBe('err');
  });

  it('escapes tabs and newlines inside Anki TSV output', () => {
    const tsv = formatAnkiTsv([makeCard()]);
    const lines = tsv.split('\n');
    expect(lines).toHaveLength(1);
    const cols = lines[0]!.split('\t');
    expect(cols).toHaveLength(6);
    expect(cols[0]).toBe('gooseneck kettle');
    expect(cols[3]).not.toContain('\n');
    expect(cols[5]).toContain('(142s)');
  });

  it('normalizes semanticCardKey and matches persisted cards to scene annotations', () => {
    const keyA = semanticCardKey({
      lemma: '  Gooseneck Kettle ',
      target_lang: 'ENGLISH',
      source_url: 'https://Example.com/post',
    });
    const keyB = semanticCardKey({
      lemma: 'gooseneck kettle',
      target_lang: 'english',
      source_url: 'https://example.com/post',
    });
    expect(keyA).toBe(keyB);

    const saved = [
      makeCard({
        id: 'card-kettle',
        lemma: 'Gooseneck Kettle',
        target_lang: 'English',
        source_url: 'https://www.youtube.com/watch?v=demo',
      }),
      makeCard({
        id: 'card-other-scene',
        lemma: 'ceramic mug',
        target_lang: 'English',
        source_url: 'https://other.example/scene',
      }),
    ];

    const matched = matchSavedCardIds(
      {
        annotations: [
          {
            id: 'pin_01',
            box: { ymin: 0.4, xmin: 0.4, ymax: 0.7, xmax: 0.6 },
            term: 'gooseneck kettle',
            lemma: 'gooseneck kettle',
            part_of_speech: 'noun',
            cefr_level: 'C1',
            pronunciation_ipa: '',
            native_translation: '细口手冲壶',
            example_sentence: 'Example.',
            category: 'object',
            pedagogical_priority: 0.9,
            confidence: 0.95,
          },
          {
            id: 'pin_02',
            box: { ymin: 0.1, xmin: 0.1, ymax: 0.3, xmax: 0.3 },
            term: 'ceramic mug',
            lemma: 'ceramic mug',
            part_of_speech: 'noun',
            cefr_level: 'B1',
            pronunciation_ipa: '',
            native_translation: '陶瓷马克杯',
            example_sentence: 'Example.',
            category: 'object',
            pedagogical_priority: 0.8,
            confidence: 0.95,
          },
        ],
        targetLang: 'English',
        sourceUrl: 'https://www.youtube.com/watch?v=demo',
      },
      saved,
    );

    expect(matched.get('pin_01')).toBe('card-kettle');
    expect(matched.has('pin_02')).toBe(false);
  });
});

describe('cache key determinism (AC-7)', () => {
  it('generates stable distinct keys across level and languages', async () => {
    const hash = await sha256Hex('image-bytes');
    const k1 = computeCacheKey({ imageHash: hash, targetLang: 'English', nativeLang: 'Chinese', cefrLevel: 'B1' });
    const k2 = computeCacheKey({ imageHash: hash, targetLang: 'English', nativeLang: 'Chinese', cefrLevel: 'B1' });
    const k3 = computeCacheKey({ imageHash: hash, targetLang: 'English', nativeLang: 'Chinese', cefrLevel: 'C1' });
    const k4 = computeCacheKey({ imageHash: hash, targetLang: 'French', nativeLang: 'Chinese', cefrLevel: 'B1' });

    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).not.toBe(k4);
  });

  it('distinguishes cache keys by maxItems and defaults omitted maxItems to 8', async () => {
    const hash = await sha256Hex('image-bytes');
    const omitted = computeCacheKey({ imageHash: hash, targetLang: 'English', nativeLang: 'Chinese', cefrLevel: 'B1' });
    const explicit8 = computeCacheKey({ imageHash: hash, targetLang: 'English', nativeLang: 'Chinese', cefrLevel: 'B1', maxItems: 8 });
    const explicit12 = computeCacheKey({ imageHash: hash, targetLang: 'English', nativeLang: 'Chinese', cefrLevel: 'B1', maxItems: 12 });

    expect(omitted).toBe(explicit8);
    expect(omitted).not.toBe(explicit12);
  });
});
