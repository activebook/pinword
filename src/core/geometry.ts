import type { NormalizedBox, SceneAnnotation } from './schema';
import type { BoxCoordinateFormat } from './prompt';

export interface RawBoxLike {
  readonly ymin: number;
  readonly xmin: number;
  readonly ymax: number;
  readonly xmax: number;
}

export function normalizeBox(
  raw: RawBoxLike,
  format: BoxCoordinateFormat,
): NormalizedBox | null {
  const { ymin, xmin, ymax, xmax } = raw;
  if (
    !Number.isFinite(ymin) ||
    !Number.isFinite(xmin) ||
    !Number.isFinite(ymax) ||
    !Number.isFinite(xmax)
  ) {
    return null;
  }

  const divisor = format === 'gemini_1000' ? 1000 : 1;
  const clamp = (v: number): number => Math.min(1, Math.max(0, v));

  const nYmin = clamp(Math.min(ymin, ymax) / divisor);
  const nYmax = clamp(Math.max(ymin, ymax) / divisor);
  const nXmin = clamp(Math.min(xmin, xmax) / divisor);
  const nXmax = clamp(Math.max(xmin, xmax) / divisor);

  if (nYmin >= nYmax || nXmin >= nXmax) {
    return null;
  }

  return { ymin: nYmin, xmin: nXmin, ymax: nYmax, xmax: nXmax };
}

export function boxArea(box: NormalizedBox): number {
  return (box.ymax - box.ymin) * (box.xmax - box.xmin);
}

export function computeIoU(a: NormalizedBox, b: NormalizedBox): number {
  const iyMin = Math.max(a.ymin, b.ymin);
  const ixMin = Math.max(a.xmin, b.xmin);
  const iyMax = Math.min(a.ymax, b.ymax);
  const ixMax = Math.min(a.xmax, b.xmax);

  if (iyMax <= iyMin || ixMax <= ixMin) {
    return 0;
  }

  const intersection = (iyMax - iyMin) * (ixMax - ixMin);
  const union = boxArea(a) + boxArea(b) - intersection;
  return union > 0 ? intersection / union : 0;
}

export interface FilterOptions {
  readonly minArea?: number;
  readonly maxArea?: number;
  readonly iouThreshold?: number;
  readonly maxItems?: number;
}

export function filterAndDedupeAnnotations(
  annotations: readonly SceneAnnotation[],
  options: FilterOptions = {},
): SceneAnnotation[] {
  const minArea = options.minArea ?? 0.0004;
  const maxArea = options.maxArea ?? 0.88;
  const iouThreshold = options.iouThreshold ?? 0.65;
  const maxItems = options.maxItems ?? 8;

  const ranked = annotations
    .filter((item) => {
      const area = boxArea(item.box);
      return area >= minArea && area <= maxArea;
    })
    .slice()
    .sort((a, b) => {
      const scoreA = a.pedagogical_priority * 0.7 + a.confidence * 0.3;
      const scoreB = b.pedagogical_priority * 0.7 + b.confidence * 0.3;
      return scoreB - scoreA;
    });

  const kept: SceneAnnotation[] = [];
  const seenLemmas = new Set<string>();

  for (const candidate of ranked) {
    if (kept.length >= maxItems) break;

    const lemmaKey = candidate.lemma.trim().toLowerCase();
    if (seenLemmas.has(lemmaKey)) continue;

    const overlaps = kept.some((existing) => computeIoU(existing.box, candidate.box) >= iouThreshold);
    if (overlaps) continue;

    seenLemmas.add(lemmaKey);
    kept.push(candidate);
  }

  return kept;
}

export interface LayoutOptions {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly pillHeight?: number;
  readonly padding?: number;
  readonly gap?: number;
  readonly maxIterations?: number;
  readonly quizMode?: boolean;
}

export interface PixelRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PlacedPin {
  readonly annotationId: string;
  readonly index: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly pillX: number;
  readonly pillY: number;
  readonly pillWidth: number;
  readonly pillHeight: number;
  readonly needsLeaderLine: boolean;
  readonly boxRect: PixelRect;
}

interface MutableNode {
  readonly annotation: SceneAnnotation;
  readonly index: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly width: number;
  readonly height: number;
  readonly boxRect: PixelRect;
  cx: number;
  cy: number;
}

function estimatePillWidth(term: string, quizMode: boolean): number {
  if (quizMode) {
    return 60;
  }
  const charUnits = [...term].reduce((acc, ch) => {
    // CJK/wide glyphs take roughly double width
    return acc + (ch.charCodeAt(0) > 0x2e7f ? 13.5 : 7.4);
  }, 0);
  return Math.min(230, Math.max(76, Math.round(44 + charUnits)));
}

function clampCenter(value: number, halfSize: number, limit: number, padding: number): number {
  const minCenter = padding + halfSize;
  const maxCenter = limit - padding - halfSize;
  if (minCenter > maxCenter) {
    return limit / 2;
  }
  return Math.min(maxCenter, Math.max(minCenter, value));
}

export function solveLabelLayout(
  annotations: readonly SceneAnnotation[],
  options: LayoutOptions,
): PlacedPin[] {
  const { canvasWidth, canvasHeight } = options;
  if (annotations.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return [];
  }

  const pillHeight = options.pillHeight ?? 28;
  const padding = options.padding ?? 8;
  const gap = options.gap ?? 6;
  const maxIterations = options.maxIterations ?? 80;
  const quizMode = options.quizMode ?? false;

  const nodes: MutableNode[] = annotations.map((annotation, idx) => {
    const left = annotation.box.xmin * canvasWidth;
    const top = annotation.box.ymin * canvasHeight;
    const width = Math.max(1, (annotation.box.xmax - annotation.box.xmin) * canvasWidth);
    const height = Math.max(1, (annotation.box.ymax - annotation.box.ymin) * canvasHeight);
    const anchorX = left + width / 2;
    const anchorY = top + height / 2;
    const pillW = Math.min(estimatePillWidth(annotation.term, quizMode), Math.max(52, canvasWidth - padding * 2));

    // Tiny deterministic spiral offset prevents identical-center deadlock
    const angle = idx * 2.3999632; // golden angle
    const jitter = 2 + (idx % 3) * 1.5;

    return {
      annotation,
      index: idx + 1,
      anchorX,
      anchorY,
      width: pillW,
      height: pillHeight,
      boxRect: { left, top, width, height },
      cx: clampCenter(anchorX + Math.cos(angle) * jitter, pillW / 2, canvasWidth, padding),
      cy: clampCenter(anchorY + Math.sin(angle) * jitter, pillHeight / 2, canvasHeight, padding),
    };
  });

  // Pass 1: iterative overlap repulsion with gentle anchor tether
  for (let iter = 0; iter < maxIterations; iter++) {
    let moved = false;

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]!;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]!;
        const reqX = (a.width + b.width) / 2 + gap;
        const reqY = (a.height + b.height) / 2 + gap;
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const overlapX = reqX - Math.abs(dx);
        const overlapY = reqY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX) {
            const sign = dy === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dy);
            const push = overlapY / 2 + 0.5;
            a.cy -= sign * push;
            b.cy += sign * push;
          } else {
            const sign = dx === 0 ? (j % 2 === 0 ? 1 : -1) : Math.sign(dx);
            const push = overlapX / 2 + 0.5;
            a.cx -= sign * push;
            b.cx += sign * push;
          }
        }
      }
    }

    // Tether lightly during early iterations so labels stay close to objects
    if (iter < Math.floor(maxIterations * 0.45)) {
      for (const node of nodes) {
        node.cx += (node.anchorX - node.cx) * 0.08;
        node.cy += (node.anchorY - node.cy) * 0.08;
      }
    }

    for (const node of nodes) {
      node.cx = clampCenter(node.cx, node.width / 2, canvasWidth, padding);
      node.cy = clampCenter(node.cy, node.height / 2, canvasHeight, padding);
    }

    if (!moved && iter > 6) {
      break;
    }
  }

  // Pass 2: final pure separation sweep (no tether) to guarantee zero overlap when space permits
  for (let iter = 0; iter < 40; iter++) {
    let anyOverlap = false;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]!;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]!;
        const reqX = (a.width + b.width) / 2 + gap;
        const reqY = (a.height + b.height) / 2 + gap;
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const overlapX = reqX - Math.abs(dx);
        const overlapY = reqY - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          anyOverlap = true;
          const signY = dy === 0 ? 1 : Math.sign(dy);
          const signX = dx === 0 ? 1 : Math.sign(dx);
          if (overlapY <= overlapX * 1.2) {
            const push = overlapY / 2 + 0.5;
            a.cy -= signY * push;
            b.cy += signY * push;
          } else {
            const push = overlapX / 2 + 0.5;
            a.cx -= signX * push;
            b.cx += signX * push;
          }
          a.cx = clampCenter(a.cx, a.width / 2, canvasWidth, padding);
          a.cy = clampCenter(a.cy, a.height / 2, canvasHeight, padding);
          b.cx = clampCenter(b.cx, b.width / 2, canvasWidth, padding);
          b.cy = clampCenter(b.cy, b.height / 2, canvasHeight, padding);
        }
      }
    }
    if (!anyOverlap) break;
  }

  return nodes.map((node) => {
    const pillX = node.cx - node.width / 2;
    const pillY = node.cy - node.height / 2;
    const dist = Math.hypot(node.cx - node.anchorX, node.cy - node.anchorY);
    return {
      annotationId: node.annotation.id,
      index: node.index,
      anchorX: node.anchorX,
      anchorY: node.anchorY,
      pillX,
      pillY,
      pillWidth: node.width,
      pillHeight: node.height,
      needsLeaderLine: dist > Math.max(node.height, 26),
      boxRect: node.boxRect,
    };
  });
}
