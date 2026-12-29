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

export type CalloutSide = 'left' | 'right' | 'tray';

export interface SurroundingCalloutOptions {
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly imageRect: PixelRect;
  readonly calloutHeight?: number;
  readonly minRailWidth?: number;
  readonly maxRailWidth?: number;
  readonly connectorGap?: number;
  readonly gap?: number;
  readonly padding?: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface SurroundingCallout {
  readonly annotationId: string;
  readonly index: number;
  readonly side: CalloutSide;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly calloutX: number;
  readonly calloutY: number;
  readonly calloutWidth: number;
  readonly calloutHeight: number;
  readonly elbowPoints: readonly [Point, Point, Point];
  readonly boxRect: PixelRect;
}

export interface SurroundingCalloutResult {
  readonly layoutMode: 'rails' | 'tray';
  readonly callouts: SurroundingCallout[];
}

interface RailCandidate {
  readonly annotation: SceneAnnotation;
  readonly index: number;
  readonly boxCenterX: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly boxRect: PixelRect;
}

function solveVerticalRail(
  items: readonly RailCandidate[],
  stageHeight: number,
  calloutHeight: number,
  gap: number,
  padding: number,
): number[] {
  if (items.length === 0) return [];
  const step = calloutHeight + gap;
  const minY = padding;
  const maxY = Math.max(minY, stageHeight - padding - calloutHeight);

  // If total height exceeds available rail space, compress gap cleanly
  const totalNeeded = items.length * calloutHeight + Math.max(0, items.length - 1) * gap;
  const available = Math.max(calloutHeight, maxY - minY + calloutHeight);
  const effectiveStep =
    totalNeeded > available && items.length > 1
      ? Math.max(calloutHeight + 2, (available - calloutHeight) / (items.length - 1))
      : step;

  // Initial desired positions centered on anchorY
  const ys = items.map((item) => Math.min(maxY, Math.max(minY, item.anchorY - calloutHeight / 2)));

  // Forward pass: push overlapping neighbors downward
  for (let i = 1; i < ys.length; i++) {
    const prev = ys[i - 1]!;
    if (ys[i]! < prev + effectiveStep) {
      ys[i] = prev + effectiveStep;
    }
  }

  // Clamp bottom and backward pass upward
  const lastIdx = ys.length - 1;
  if (ys[lastIdx]! > maxY) {
    ys[lastIdx] = maxY;
  }
  for (let i = lastIdx - 1; i >= 0; i--) {
    const next = ys[i + 1]!;
    if (ys[i]! > next - effectiveStep) {
      ys[i] = next - effectiveStep;
    }
  }
  if (ys[0]! < minY) {
    ys[0] = minY;
    for (let i = 1; i < ys.length; i++) {
      const prev = ys[i - 1]!;
      ys[i] = Math.min(maxY, Math.max(ys[i]!, prev + effectiveStep));
    }
  }

  // Gently recenter block around the mean anchorY without violating bounds or spacing
  const meanAnchor = items.reduce((sum, item) => sum + item.anchorY, 0) / items.length;
  const blockTop = ys[0]!;
  const blockBottom = ys[lastIdx]! + calloutHeight;
  const blockCenter = (blockTop + blockBottom) / 2;
  const shift = meanAnchor - blockCenter;
  const clampedShift = Math.max(minY - blockTop, Math.min(maxY - ys[lastIdx]!, shift));

  return ys.map((y) => Math.round((y + clampedShift) * 10) / 10);
}

export function solveSurroundingCallouts(
  annotations: readonly SceneAnnotation[],
  options: SurroundingCalloutOptions,
): SurroundingCalloutResult {
  if (annotations.length === 0) {
    return { layoutMode: 'rails', callouts: [] };
  }

  const { stageWidth, stageHeight, imageRect } = options;
  const calloutHeight = options.calloutHeight ?? 36;
  const minRailWidth = options.minRailWidth ?? 136;
  const maxRailWidth = options.maxRailWidth ?? 220;
  const connectorGap = options.connectorGap ?? 24;
  const gap = options.gap ?? 10;
  const padding = options.padding ?? 12;

  const candidates: RailCandidate[] = annotations.map((annotation, idx) => {
    const left = imageRect.left + annotation.box.xmin * imageRect.width;
    const top = imageRect.top + annotation.box.ymin * imageRect.height;
    const width = Math.max(1, (annotation.box.xmax - annotation.box.xmin) * imageRect.width);
    const height = Math.max(1, (annotation.box.ymax - annotation.box.ymin) * imageRect.height);
    return {
      annotation,
      index: idx + 1,
      boxCenterX: (annotation.box.xmin + annotation.box.xmax) / 2,
      anchorX: left + width / 2,
      anchorY: top + height / 2,
      boxRect: { left, top, width, height },
    };
  });

  const leftSpace = imageRect.left - connectorGap - padding;
  const rightSpace = stageWidth - (imageRect.left + imageRect.width) - connectorGap - padding;
  const canUseRails = leftSpace >= minRailWidth && rightSpace >= minRailWidth;

  if (!canUseRails) {
    return {
      layoutMode: 'tray',
      callouts: candidates.map((c) => {
        const pt: Point = { x: c.anchorX, y: c.anchorY };
        return {
          annotationId: c.annotation.id,
          index: c.index,
          side: 'tray',
          anchorX: c.anchorX,
          anchorY: c.anchorY,
          calloutX: 0,
          calloutY: 0,
          calloutWidth: 0,
          calloutHeight,
          elbowPoints: [pt, pt, pt],
          boxRect: c.boxRect,
        };
      }),
    };
  }

  const leftRail: RailCandidate[] = [];
  const rightRail: RailCandidate[] = [];
  for (const c of candidates) {
    if (c.boxCenterX < 0.5) leftRail.push(c);
    else rightRail.push(c);
  }

  // Rebalance if one side is overly crowded (|left - right| > 2)
  while (leftRail.length - rightRail.length > 2) {
    leftRail.sort((a, b) => b.boxCenterX - a.boxCenterX);
    const moved = leftRail.shift();
    if (moved) rightRail.push(moved);
  }
  while (rightRail.length - leftRail.length > 2) {
    rightRail.sort((a, b) => a.boxCenterX - b.boxCenterX);
    const moved = rightRail.shift();
    if (moved) leftRail.push(moved);
  }

  // Sort strictly by anchorY so elbow leader lines never cross within a rail
  leftRail.sort((a, b) => a.anchorY - b.anchorY);
  rightRail.sort((a, b) => a.anchorY - b.anchorY);

  const leftWidth = Math.min(maxRailWidth, Math.floor(leftSpace));
  const rightWidth = Math.min(maxRailWidth, Math.floor(rightSpace));

  const leftYs = solveVerticalRail(leftRail, stageHeight, calloutHeight, gap, padding);
  const rightYs = solveVerticalRail(rightRail, stageHeight, calloutHeight, gap, padding);

  const placed: SurroundingCallout[] = [];
  const leftCalloutX = imageRect.left - connectorGap - leftWidth;
  const rightCalloutX = imageRect.left + imageRect.width + connectorGap;

  leftRail.forEach((item, idx) => {
    const calloutY = leftYs[idx]!;
    const midY = calloutY + calloutHeight / 2;
    const edgeX = leftCalloutX + leftWidth;
    const elbowX = imageRect.left - Math.round(connectorGap * 0.45);
    placed.push({
      annotationId: item.annotation.id,
      index: item.index,
      side: 'left',
      anchorX: item.anchorX,
      anchorY: item.anchorY,
      calloutX: leftCalloutX,
      calloutY,
      calloutWidth: leftWidth,
      calloutHeight,
      elbowPoints: [
        { x: item.anchorX, y: item.anchorY },
        { x: elbowX, y: midY },
        { x: edgeX, y: midY },
      ],
      boxRect: item.boxRect,
    });
  });

  rightRail.forEach((item, idx) => {
    const calloutY = rightYs[idx]!;
    const midY = calloutY + calloutHeight / 2;
    const edgeX = rightCalloutX;
    const elbowX = imageRect.left + imageRect.width + Math.round(connectorGap * 0.45);
    placed.push({
      annotationId: item.annotation.id,
      index: item.index,
      side: 'right',
      anchorX: item.anchorX,
      anchorY: item.anchorY,
      calloutX: rightCalloutX,
      calloutY,
      calloutWidth: rightWidth,
      calloutHeight,
      elbowPoints: [
        { x: item.anchorX, y: item.anchorY },
        { x: elbowX, y: midY },
        { x: edgeX, y: midY },
      ],
      boxRect: item.boxRect,
    });
  });

  placed.sort((a, b) => a.index - b.index);
  return { layoutMode: 'rails', callouts: placed };
}

export interface SimpleRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export function computeViewportIntersectionArea(
  rect: SimpleRect,
  viewportWidth: number,
  viewportHeight: number,
): number {
  const overlapWidth = Math.max(0, Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0));
  const overlapHeight = Math.max(0, Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0));
  return overlapWidth * overlapHeight;
}

export function computeShortsOverlayOffset(
  playerRect: SimpleRect,
  topRightButtons: readonly SimpleRect[],
  buttonSize: number = 40,
  margin: number = 12,
  gap: number = 8,
): { readonly top: number; readonly right: number } {
  const candidates = topRightButtons.filter(
    (btn) =>
      btn.width >= 20 &&
      btn.width <= 72 &&
      btn.height >= 20 &&
      btn.height <= 72 &&
      btn.top >= playerRect.top - 8 &&
      btn.top <= playerRect.top + 96 &&
      btn.left >= playerRect.left + playerRect.width * 0.45 &&
      btn.right <= playerRect.right + 12,
  );

  if (candidates.length === 0) {
    return { top: margin, right: margin };
  }

  const avgCenterY =
    candidates.reduce((sum, btn) => sum + (btn.top + btn.bottom) / 2, 0) / candidates.length;
  const minLeft = candidates.reduce((min, btn) => Math.min(min, btn.left), candidates[0]!.left);
  const maxRight = Math.max(margin, Math.round(playerRect.width - buttonSize - margin));
  const desiredTop = Math.max(6, Math.round(avgCenterY - playerRect.top - buttonSize / 2));
  const desiredRight = Math.round(playerRect.right - minLeft + gap);

  return {
    top: desiredTop,
    right: Math.min(maxRight, Math.max(margin, desiredRight)),
  };
}
