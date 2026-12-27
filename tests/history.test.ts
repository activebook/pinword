import { describe, expect, it } from 'vitest';
import {
  makeVariantKey,
  selectHistoryEvictionIds,
  upsertSceneHistoryMeta,
} from '../src/core/history';
import { buildAnalysisPrompt } from '../src/core/prompt';
import { SAMPLE_SCENE_ANALYSIS } from '../src/core/sampleScene';
import { DEFAULT_SETTINGS, ExtensionSettingsSchema } from '../src/core/schema';

describe('scene history core helpers', () => {
  it('defaults saveHistory to true in ExtensionSettingsSchema', () => {
    expect(DEFAULT_SETTINGS.saveHistory).toBe(true);
    expect(ExtensionSettingsSchema.parse({}).saveHistory).toBe(true);
  });

  it('merges multiple CEFR/language variants under one imageHash while preserving starred & createdAt', () => {
    const first = upsertSceneHistoryMeta(null, {
      imageHash: 'hash_abc',
      analysis: SAMPLE_SCENE_ANALYSIS,
      cefrLevel: 'B1',
      targetLang: 'English',
      nativeLang: 'Simplified Chinese',
      sourceUrl: 'https://example.com/article',
      sourceTitle: 'Morning Café',
      nowIso: '2026-12-26T01:00:00.000Z',
    });

    const starredFirst = { ...first, starred: true };

    const updated = upsertSceneHistoryMeta(starredFirst, {
      imageHash: 'hash_abc',
      analysis: SAMPLE_SCENE_ANALYSIS,
      cefrLevel: 'C1',
      targetLang: 'English',
      nativeLang: 'Japanese',
      sourceUrl: 'https://example.com/article',
      sourceTitle: 'Morning Café',
      nowIso: '2026-12-26T02:00:00.000Z',
    });

    expect(updated.imageHash).toBe('hash_abc');
    expect(updated.createdAt).toBe('2026-12-26T01:00:00.000Z');
    expect(updated.updatedAt).toBe('2026-12-26T02:00:00.000Z');
    expect(updated.starred).toBe(true);
    expect(Object.keys(updated.variants)).toHaveLength(2);
    expect(updated.latestVariantKey).toBe(
      makeVariantKey({ targetLang: 'English', nativeLang: 'Japanese', cefrLevel: 'C1' }),
    );
  });

  it('evicts oldest unstarred entries while strictly protecting starred scenes', () => {
    const items = [
      { imageHash: 'old_starred', updatedAt: '2026-12-01T00:00:00Z', starred: true },
      { imageHash: 'old_1', updatedAt: '2026-12-02T00:00:00Z', starred: false },
      { imageHash: 'mid_2', updatedAt: '2026-12-03T00:00:00Z', starred: false },
      { imageHash: 'new_3', updatedAt: '2026-12-04T00:00:00Z', starred: false },
    ];

    expect(selectHistoryEvictionIds(items, 4)).toEqual([]);
    expect(selectHistoryEvictionIds(items, 2)).toEqual(['old_1', 'mid_2']);
    expect(selectHistoryEvictionIds(items, 1)).toEqual(['old_1', 'mid_2', 'new_3']);
  });

  it('requests CEFR-calibrated 1-2 sentence scene summaries in analysis prompt', () => {
    const prompt = buildAnalysisPrompt({
      targetLang: 'English',
      nativeLang: 'Japanese',
      cefrLevel: 'C2',
      maxItems: 8,
      boxFormat: 'gemini_1000',
    });
    expect(prompt.userPrompt).toContain('1-2 vivid, natural sentences');
    expect(prompt.userPrompt).toContain('roughly 20-45 words');
    expect(prompt.userPrompt).toContain("learner's CEFR level");
  });
});
