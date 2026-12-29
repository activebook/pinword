import { describe, expect, it } from 'vitest';
import {
  computeIoU,
  computeShortsOverlayOffset,
  computeViewportIntersectionArea,
  filterAndDedupeAnnotations,
  normalizeBox,
  solveLabelLayout,
  solveSurroundingCallouts,
} from '../src/core/geometry';
import {
  SAMPLE_SCENE_ANALYSIS,
  SAMPLE_SCENE_NATIVE_LANG,
  SAMPLE_SCENE_TARGET_LANG,
} from '../src/core/sampleScene';
import {
  ExportArchiveV1Schema,
  SceneAnalysisSchema,
  type SceneAnnotation,
} from '../src/core/schema';

function makeAnnotation(overrides: Partial<SceneAnnotation> & { id: string }): SceneAnnotation {
  return {
    box: { ymin: 0.2, xmin: 0.2, ymax: 0.4, xmax: 0.4 },
    term: `term ${overrides.id}`,
    lemma: `lemma_${overrides.id}`,
    part_of_speech: 'noun',
    cefr_level: 'B1',
    pronunciation_ipa: '/tɜːrm/',
    native_translation: '词条',
    example_sentence: 'Example sentence grounded in the scene.',
    category: 'object',
    pedagogical_priority: 0.8,
    confidence: 0.9,
    ...overrides,
  };
}

describe('schema validation (AC-1)', () => {
  it('accepts valid SceneAnalysis and rejects inverted bounding boxes', () => {
    const valid = SceneAnalysisSchema.safeParse(SAMPLE_SCENE_ANALYSIS);
    expect(valid.success).toBe(true);

    const inverted = SceneAnalysisSchema.safeParse({
      ...SAMPLE_SCENE_ANALYSIS,
      annotations: [
        makeAnnotation({
          id: 'bad_box',
          box: { ymin: 0.6, xmin: 0.2, ymax: 0.4, xmax: 0.5 },
        }),
      ],
    });
    expect(inverted.success).toBe(false);
  });

  it('rejects malformed export archives missing schema_version', () => {
    const parsed = ExportArchiveV1Schema.safeParse({ exported_at: '2026-12-25T00:00:00Z', cards: [] });
    expect(parsed.success).toBe(false);
  });
});

describe('geometry normalization & deduplication (AC-2)', () => {
  it('normalizes Gemini 0-1000 boxes and clamps out-of-range coordinates', () => {
    const box = normalizeBox({ ymin: -20, xmin: 120, ymax: 500, xmax: 1200 }, 'gemini_1000');
    expect(box).toEqual({ ymin: 0, xmin: 0.12, ymax: 0.5, xmax: 1 });
  });

  it('normalizes float 0-1 boxes and drops degenerate zero-area or NaN boxes', () => {
    expect(normalizeBox({ ymin: 0.2, xmin: 0.3, ymax: 0.2, xmax: 0.5 }, 'unit_float')).toBeNull();
    expect(normalizeBox({ ymin: Number.NaN, xmin: 0.1, ymax: 0.4, xmax: 0.5 }, 'unit_float')).toBeNull();
    expect(normalizeBox({ ymin: 0.5, xmin: 0.7, ymax: 0.2, xmax: 0.3 }, 'unit_float')).toEqual({
      ymin: 0.2,
      xmin: 0.3,
      ymax: 0.5,
      xmax: 0.7,
    });
  });

  it('computes accurate IoU', () => {
    const a = { ymin: 0, xmin: 0, ymax: 0.5, xmax: 0.5 };
    const b = { ymin: 0, xmin: 0, ymax: 0.5, xmax: 0.5 };
    const c = { ymin: 0.6, xmin: 0.6, ymax: 0.9, xmax: 0.9 };
    expect(computeIoU(a, b)).toBeCloseTo(1);
    expect(computeIoU(a, c)).toBe(0);
  });

  it('filters tiny/huge boxes, deduplicates IoU & lemma collisions, and caps maxItems', () => {
    const items: SceneAnnotation[] = [
      makeAnnotation({ id: 'tiny', box: { ymin: 0.1, xmin: 0.1, ymax: 0.11, xmax: 0.11 } }),
      makeAnnotation({ id: 'huge', box: { ymin: 0.01, xmin: 0.01, ymax: 0.98, xmax: 0.98 } }),
      makeAnnotation({
        id: 'keep_hi',
        lemma: 'mug',
        pedagogical_priority: 0.95,
        box: { ymin: 0.2, xmin: 0.2, ymax: 0.4, xmax: 0.4 },
      }),
      makeAnnotation({
        id: 'dup_iou',
        lemma: 'cup',
        pedagogical_priority: 0.7,
        box: { ymin: 0.21, xmin: 0.21, ymax: 0.39, xmax: 0.39 },
      }),
      makeAnnotation({
        id: 'dup_lemma',
        lemma: 'MUG',
        pedagogical_priority: 0.6,
        box: { ymin: 0.6, xmin: 0.6, ymax: 0.8, xmax: 0.8 },
      }),
      makeAnnotation({
        id: 'keep_2',
        lemma: 'kettle',
        box: { ymin: 0.5, xmin: 0.1, ymax: 0.7, xmax: 0.3 },
      }),
      makeAnnotation({
        id: 'keep_3',
        lemma: 'lamp',
        box: { ymin: 0.05, xmin: 0.5, ymax: 0.25, xmax: 0.7 },
      }),
    ];

    const filtered = filterAndDedupeAnnotations(items, { maxItems: 2 });
    expect(filtered.map((a) => a.id)).toEqual(['keep_hi', 'keep_2']);
  });
});

describe('solveLabelLayout (AC-3)', () => {
  it('places 8 densely clustered pins inside bounds with zero AABB overlap', () => {
    const cluster = Array.from({ length: 8 }, (_, idx) =>
      makeAnnotation({
        id: `c_${idx}`,
        term: `item ${idx + 1}`,
        box: {
          ymin: 0.42 + (idx % 3) * 0.01,
          xmin: 0.42 + (idx % 2) * 0.01,
          ymax: 0.48 + (idx % 3) * 0.01,
          xmax: 0.48 + (idx % 2) * 0.01,
        },
      }),
    );

    const canvasWidth = 760;
    const canvasHeight = 480;
    const placed = solveLabelLayout(cluster, { canvasWidth, canvasHeight });
    expect(placed).toHaveLength(8);

    for (const pin of placed) {
      expect(pin.pillX).toBeGreaterThanOrEqual(0);
      expect(pin.pillY).toBeGreaterThanOrEqual(0);
      expect(pin.pillX + pin.pillWidth).toBeLessThanOrEqual(canvasWidth);
      expect(pin.pillY + pin.pillHeight).toBeLessThanOrEqual(canvasHeight);
    }

    for (let i = 0; i < placed.length; i++) {
      const a = placed[i]!;
      for (let j = i + 1; j < placed.length; j++) {
        const b = placed[j]!;
        const overlapsX = a.pillX < b.pillX + b.pillWidth && a.pillX + a.pillWidth > b.pillX;
        const overlapsY = a.pillY < b.pillY + b.pillHeight && a.pillY + a.pillHeight > b.pillY;
        expect(overlapsX && overlapsY).toBe(false);
      }
    }
  });

  it('passes bundled English→Spanish sample scene cleanly through filter and layout (AC-8)', () => {
    expect(SAMPLE_SCENE_TARGET_LANG).toBe('English');
    expect(SAMPLE_SCENE_NATIVE_LANG).toBe('Spanish');
    const filtered = filterAndDedupeAnnotations(SAMPLE_SCENE_ANALYSIS.annotations, { maxItems: 8 });
    expect(filtered).toHaveLength(7);
    const placed = solveLabelLayout(filtered, { canvasWidth: 720, canvasHeight: 450 });
    expect(placed).toHaveLength(7);
  });
});

describe('solveSurroundingCallouts (unobstructed image rails)', () => {
  it('places all callouts strictly outside imageRect with zero overlap and monotonic rail Y ordering', () => {
    const imageRect = { left: 260, top: 100, width: 380, height: 380 };
    const result = solveSurroundingCallouts(SAMPLE_SCENE_ANALYSIS.annotations, {
      stageWidth: 900,
      stageHeight: 580,
      imageRect,
      calloutHeight: 38,
      minRailWidth: 140,
      connectorGap: 24,
      gap: 10,
      padding: 12,
    });

    expect(result.layoutMode).toBe('rails');
    expect(result.callouts).toHaveLength(7);

    const leftRail = result.callouts.filter((c) => c.side === 'left');
    const rightRail = result.callouts.filter((c) => c.side === 'right');
    expect(Math.abs(leftRail.length - rightRail.length)).toBeLessThanOrEqual(2);

    for (const c of result.callouts) {
      expect(c.calloutY).toBeGreaterThanOrEqual(12);
      expect(c.calloutY + c.calloutHeight).toBeLessThanOrEqual(568);
      if (c.side === 'left') {
        expect(c.calloutX + c.calloutWidth).toBeLessThanOrEqual(imageRect.left - 24);
      } else {
        expect(c.calloutX).toBeGreaterThanOrEqual(imageRect.left + imageRect.width + 24);
      }
    }

    for (const rail of [leftRail, rightRail]) {
      const byAnchor = rail.slice().sort((a, b) => a.anchorY - b.anchorY);
      for (let i = 1; i < byAnchor.length; i++) {
        const prev = byAnchor[i - 1]!;
        const curr = byAnchor[i]!;
        expect(curr.calloutY).toBeGreaterThanOrEqual(prev.calloutY + prev.calloutHeight - 0.1);
      }
    }
  });

  it('rebalances when all pins cluster on one side and falls back to tray on narrow stages', () => {
    const rightOnly = Array.from({ length: 6 }, (_, i) =>
      makeAnnotation({
        id: `r_${i}`,
        lemma: `right_${i}`,
        box: { ymin: 0.1 + i * 0.12, xmin: 0.65, ymax: 0.18 + i * 0.12, xmax: 0.9 },
      }),
    );

    const rails = solveSurroundingCallouts(rightOnly, {
      stageWidth: 900,
      stageHeight: 580,
      imageRect: { left: 260, top: 80, width: 380, height: 420 },
    });
    expect(rails.layoutMode).toBe('rails');
    const leftCount = rails.callouts.filter((c) => c.side === 'left').length;
    const rightCount = rails.callouts.filter((c) => c.side === 'right').length;
    expect(Math.abs(leftCount - rightCount)).toBeLessThanOrEqual(2);

    const narrow = solveSurroundingCallouts(rightOnly, {
      stageWidth: 500,
      stageHeight: 400,
      imageRect: { left: 50, top: 20, width: 400, height: 340 },
    });
    expect(narrow.layoutMode).toBe('tray');
  });
});

describe('YouTube Shorts geometry helpers', () => {
  it('computes viewport intersection area for visible, clipped, and off-screen reels', () => {
    expect(
      computeViewportIntersectionArea(
        { left: 400, top: 50, right: 850, bottom: 850, width: 450, height: 800 },
        1440,
        900,
      ),
    ).toBe(450 * 800);

    expect(
      computeViewportIntersectionArea(
        { left: 400, top: -200, right: 850, bottom: 300, width: 450, height: 500 },
        1440,
        900,
      ),
    ).toBe(450 * 300);

    expect(
      computeViewportIntersectionArea(
        { left: 400, top: 960, right: 850, bottom: 1760, width: 450, height: 800 },
        1440,
        900,
      ),
    ).toBe(0);
  });

  it('positions Shorts overlay button beside native top-right controls and falls back cleanly', () => {
    const player = { left: 100, top: 40, right: 550, bottom: 840, width: 450, height: 800 };

    // No top-right buttons -> default margin corner
    expect(computeShortsOverlayOffset(player, [])).toEqual({ top: 12, right: 12 });

    // Only top-left controls and lower right-rail controls -> ignored
    expect(
      computeShortsOverlayOffset(player, [
        { left: 112, top: 52, right: 152, bottom: 92, width: 40, height: 40 },
        { left: 498, top: 500, right: 538, bottom: 540, width: 40, height: 40 },
      ]),
    ).toEqual({ top: 12, right: 12 });

    // Sparkle + More cluster at top-right -> aligns center-Y and sits 8px left of sparkle
    const offset = computeShortsOverlayOffset(
      player,
      [
        { left: 450, top: 54, right: 490, bottom: 94, width: 40, height: 40 },
        { left: 498, top: 54, right: 538, bottom: 94, width: 40, height: 40 },
      ],
      40,
      12,
      8,
    );
    expect(offset).toEqual({ top: 14, right: 108 });

    // Very narrow viewport -> clamped so button never overflows past left margin
    const narrowPlayer = { left: 0, top: 0, right: 160, bottom: 400, width: 160, height: 400 };
    const clamped = computeShortsOverlayOffset(
      narrowPlayer,
      [{ left: 72, top: 12, right: 112, bottom: 52, width: 40, height: 40 }],
      80,
      12,
      8,
    );
    expect(clamped).toEqual({ top: 6, right: 68 });
  });
});
