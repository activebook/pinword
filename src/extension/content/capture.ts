import ytIconSvgRaw from '../../../public/icons/icon_youtube.svg?raw';
import {
  computeShortsOverlayOffset,
  computeViewportIntersectionArea,
  type SimpleRect,
} from '../../core/geometry';
import type { CropRect } from '../messages';

export type VisualTarget =
  | { readonly kind: 'video'; readonly element: HTMLVideoElement; readonly rect: CropRect }
  | { readonly kind: 'image_url'; readonly url: string; readonly rect: CropRect }
  | { readonly kind: 'rect_only'; readonly rect: CropRect };

let lastContextPoint: { x: number; y: number } | null = null;
let contextListenerBound = false;

export function bindContextMenuTracker(): void {
  if (contextListenerBound) return;
  contextListenerBound = true;
  document.addEventListener(
    'contextmenu',
    (event) => {
      lastContextPoint = { x: event.clientX, y: event.clientY };
    },
    { capture: true, passive: true },
  );
}

export function getLastContextPoint(): { x: number; y: number } | null {
  return lastContextPoint;
}

function toCropRect(el: Element): CropRect {
  const r = el.getBoundingClientRect();
  return {
    x: Math.max(0, r.left),
    y: Math.max(0, r.top),
    width: Math.max(1, r.width),
    height: Math.max(1, r.height),
    devicePixelRatio: window.devicePixelRatio || 1,
  };
}

function extractCssBackgroundUrl(el: Element): string | null {
  const bg = window.getComputedStyle(el).backgroundImage;
  if (!bg || bg === 'none') return null;
  const match = bg.match(/url\(["']?([^"')]+)["']?\)/i);
  const url = match?.[1]?.trim();
  if (!url || url.startsWith('data:image/svg')) return null;
  return url;
}

export function findVisualTargetAtPoint(x: number, y: number): VisualTarget | null {
  const stack = document.elementsFromPoint(x, y);

  // Tier 2: inspect entire DOM stack underneath overlays/shields
  for (const el of stack) {
    if (el instanceof HTMLVideoElement && el.readyState >= 2) {
      return { kind: 'video', element: el, rect: toCropRect(el) };
    }
    if (el instanceof HTMLImageElement) {
      const url = el.currentSrc || el.src;
      const r = el.getBoundingClientRect();
      if (url && r.width >= 48 && r.height >= 48) {
        return { kind: 'image_url', url, rect: toCropRect(el) };
      }
    }
    const bgUrl = extractCssBackgroundUrl(el);
    if (bgUrl) {
      const r = el.getBoundingClientRect();
      if (r.width >= 64 && r.height >= 64) {
        return { kind: 'image_url', url: bgUrl, rect: toCropRect(el) };
      }
    }
  }

  // Tier 2b: geometric hit-test for images/videos with pointer-events: none
  let bestTarget: VisualTarget | null = null;
  let bestArea = Number.POSITIVE_INFINITY;
  for (const el of document.querySelectorAll('video, img')) {
    const r = el.getBoundingClientRect();
    if (r.width < 48 || r.height < 48) continue;
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;

    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      continue;
    }

    const area = r.width * r.height;
    if (area >= bestArea) continue;

    if (el instanceof HTMLVideoElement && el.readyState >= 2) {
      bestArea = area;
      bestTarget = { kind: 'video', element: el, rect: toCropRect(el) };
    } else if (el instanceof HTMLImageElement) {
      const url = el.currentSrc || el.src;
      if (url) {
        bestArea = area;
        bestTarget = { kind: 'image_url', url, rect: toCropRect(el) };
      }
    }
  }

  return bestTarget;
}

function isYouTubeHostname(): boolean {
  return window.location.hostname.includes('youtube.com');
}

function isYouTubeShortsPage(): boolean {
  return isYouTubeHostname() && window.location.pathname.startsWith('/shorts');
}

function isVideoReady(video: HTMLVideoElement): boolean {
  return video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
}

function toSimpleRect(el: Element): SimpleRect {
  const r = el.getBoundingClientRect();
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}

function isElementVisible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

function findActiveShortsRenderer(): HTMLElement | null {
  const explicit = document.querySelector<HTMLElement>('ytd-reel-video-renderer[is-active]');
  if (explicit && isElementVisible(explicit)) return explicit;

  const vw = window.innerWidth || document.documentElement.clientWidth;
  const vh = window.innerHeight || document.documentElement.clientHeight;
  let best: HTMLElement | null = null;
  let bestArea = 0;

  for (const reel of document.querySelectorAll<HTMLElement>('ytd-reel-video-renderer')) {
    const area = computeViewportIntersectionArea(toSimpleRect(reel), vw, vh);
    if (area > bestArea) {
      bestArea = area;
      best = reel;
    }
  }
  return best;
}

function resolveShortsVideo(activeReel?: HTMLElement | null): HTMLVideoElement | null {
  const scoped =
    activeReel?.querySelector<HTMLVideoElement>('video') ??
    document.querySelector<HTMLVideoElement>('#shorts-player video');
  return scoped && isVideoReady(scoped) ? scoped : null;
}

export function findPrimaryVideo(): HTMLVideoElement | null {
  if (lastContextPoint) {
    const atPoint = document.elementsFromPoint(lastContextPoint.x, lastContextPoint.y);
    for (const el of atPoint) {
      if (el instanceof HTMLVideoElement && el.readyState >= 2) {
        return el;
      }
    }
  }

  const vw = window.innerWidth || document.documentElement.clientWidth;
  const vh = window.innerHeight || document.documentElement.clientHeight;

  if (isYouTubeShortsPage()) {
    const activeVideo = resolveShortsVideo(findActiveShortsRenderer());
    if (activeVideo && computeViewportIntersectionArea(toSimpleRect(activeVideo), vw, vh) > 0) {
      return activeVideo;
    }
  }

  const videos = Array.from(document.querySelectorAll('video')).filter(isVideoReady);
  if (videos.length === 0) return null;

  videos.sort((a, b) => {
    const ra = toSimpleRect(a);
    const rb = toSimpleRect(b);
    const visDiff =
      computeViewportIntersectionArea(rb, vw, vh) - computeViewportIntersectionArea(ra, vw, vh);
    if (visDiff !== 0) return visDiff;
    return rb.width * rb.height - ra.width * ra.height;
  });
  return videos[0] ?? null;
}

export function scrapeYouTubeCaption(): string | undefined {
  if (!window.location.hostname.includes('youtube.com')) {
    return undefined;
  }
  const segments = Array.from(document.querySelectorAll('.ytp-caption-segment'));
  const text = segments
    .map((el) => el.textContent?.trim() ?? '')
    .filter((line) => line.length > 0)
    .join(' ');
  return text.length > 0 ? text : undefined;
}

export interface VideoFrameExtraction {
  readonly kind: 'data_url';
  readonly dataUrl: string;
  readonly timestampSec: number;
  readonly subtitleContext?: string;
}

export interface VideoFallbackExtraction {
  readonly kind: 'fallback_rect';
  readonly rect: CropRect;
  readonly timestampSec: number;
  readonly subtitleContext?: string;
}

export function extractVideoFrame(
  video: HTMLVideoElement,
  maxDim: number = 1024,
): VideoFrameExtraction | VideoFallbackExtraction {
  const timestampSec = Math.max(0, Math.floor(video.currentTime || 0));
  const subtitleContext = scrapeYouTubeCaption();

  try {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw <= 0 || vh <= 0) {
      return { kind: 'fallback_rect', rect: toCropRect(video), timestampSec, subtitleContext };
    }
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const dw = Math.max(1, Math.round(vw * scale));
    const dh = Math.max(1, Math.round(vh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { kind: 'fallback_rect', rect: toCropRect(video), timestampSec, subtitleContext };
    }

    ctx.drawImage(video, 0, 0, dw, dh);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    return { kind: 'data_url', dataUrl, timestampSec, subtitleContext };
  } catch {
    // Tainted cross-origin <video> falls back cleanly to visible tab crop
    return { kind: 'fallback_rect', rect: toCropRect(video), timestampSec, subtitleContext };
  }
}

export function waitTwoFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

export function startRegionSelection(): Promise<CropRect | null> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.id = 'pinword-region-host';
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      .sl-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.32);
        cursor: crosshair;
        user-select: none;
        font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .sl-hint {
        position: fixed;
        top: 20px;
        left: 50%;
        transform: translateX(-50%);
        padding: 8px 16px;
        border-radius: 999px;
        background: rgba(15, 23, 42, 0.92);
        color: #f8fafc;
        border: 1px solid rgba(148, 163, 184, 0.35);
        font-size: 13px;
        font-weight: 500;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
        pointer-events: none;
      }
      .sl-rect {
        position: fixed;
        border: 2px solid #818cf8;
        background: rgba(99, 102, 241, 0.16);
        box-shadow: 0 0 0 9999px rgba(15, 23, 42, 0.25);
        border-radius: 6px;
        pointer-events: none;
        display: none;
      }
    `;

    const backdrop = document.createElement('div');
    backdrop.className = 'sl-backdrop';
    const hint = document.createElement('div');
    hint.className = 'sl-hint';
    hint.textContent = 'Drag to select an area · Esc or right-click to cancel';
    const box = document.createElement('div');
    box.className = 'sl-rect';

    backdrop.append(hint, box);
    shadow.append(style, backdrop);
    document.documentElement.append(host);

    let startX = 0;
    let startY = 0;
    let dragging = false;
    let finished = false;

    const cleanup = (result: CropRect | null) => {
      if (finished) return;
      finished = true;
      window.removeEventListener('keydown', onKeyDown, true);
      host.remove();
      if (result) {
        void waitTwoFrames().then(() => resolve(result));
      } else {
        resolve(null);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cleanup(null);
      }
    };

    backdrop.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      cleanup(null);
    });

    backdrop.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      dragging = true;
      startX = event.clientX;
      startY = event.clientY;
      box.style.display = 'block';
      box.style.left = `${startX}px`;
      box.style.top = `${startY}px`;
      box.style.width = '0px';
      box.style.height = '0px';
      backdrop.setPointerCapture(event.pointerId);
    });

    backdrop.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const x = Math.min(startX, event.clientX);
      const y = Math.min(startY, event.clientY);
      const w = Math.abs(event.clientX - startX);
      const h = Math.abs(event.clientY - startY);
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
    });

    backdrop.addEventListener('pointerup', (event) => {
      if (!dragging) return;
      dragging = false;
      const x = Math.min(startX, event.clientX);
      const y = Math.min(startY, event.clientY);
      const width = Math.abs(event.clientX - startX);
      const height = Math.abs(event.clientY - startY);

      if (width < 24 || height < 24) {
        cleanup(null);
        return;
      }

      cleanup({
        x,
        y,
        width,
        height,
        devicePixelRatio: window.devicePixelRatio || 1,
      });
    });

    window.addEventListener('keydown', onKeyDown, true);
  });
}

const YT_BTN_ID = 'pinword-yt-pin-btn';
const YT_SHORTS_BTN_ID = 'pinword-yt-shorts-btn';
const YT_BTN_ATTR = 'data-pinword-yt-btn';
const SHORTS_BTN_SIZE = 40;

let ytObserver: MutationObserver | null = null;
let ytRafId: number | null = null;
let ytTeardownListeners: (() => void) | null = null;

function createYouTubeIconSvg(rawSvg: string, targetHeight: number = 22): SVGSVGElement {
  const viewBoxMatch = rawSvg.match(/viewBox="([^"]+)"/);
  const viewBox = viewBoxMatch?.[1] ?? '0 0 594 541';
  const [, , rawW = 0, rawH = 0] = viewBox.trim().split(/\s+/).map(Number);
  const targetWidth =
    Number.isFinite(rawW) && Number.isFinite(rawH) && rawW > 0 && rawH > 0
      ? ((targetHeight * rawW) / rawH).toFixed(1)
      : String(targetHeight);
  const fillRule = rawSvg.match(/fill-rule="([^"]+)"/)?.[1] ?? 'nonzero';

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('height', String(targetHeight));
  svg.setAttribute('width', targetWidth);
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'display:block;pointer-events:none;';

  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  group.setAttribute('fill', 'currentColor');
  group.setAttribute('fill-rule', fillRule);

  for (const match of rawSvg.matchAll(/<path\b([^>]*)\/?>/g)) {
    const attrs = match[1] ?? '';
    const d = attrs.match(/\bd="([^"]+)"/)?.[1];
    if (!d) continue;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    const pathFill = attrs.match(/\bfill="([^"]+)"/)?.[1];
    if (pathFill) path.setAttribute('fill', pathFill);
    group.append(path);
  }

  svg.append(group);
  return svg;
}

function isolateButtonEvent(event: Event): void {
  event.stopPropagation();
}

function bindCaptureTrigger(
  btn: HTMLButtonElement,
  onClickTrigger: () => void,
): void {
  btn.addEventListener('pointerdown', isolateButtonEvent);
  btn.addEventListener('mousedown', isolateButtonEvent);
  btn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onClickTrigger();
  });
}

function findWatchControlsContainer(): HTMLElement | null {
  const mainControls = document.querySelector<HTMLElement>('#movie_player .ytp-right-controls');
  if (mainControls && isElementVisible(mainControls)) return mainControls;

  for (const controls of document.querySelectorAll<HTMLElement>(
    '.html5-video-player:not(#shorts-player) .ytp-right-controls',
  )) {
    if (controls.closest('#video-preview')) continue;
    if (isElementVisible(controls)) return controls;
  }
  return null;
}

function isTopRightNativeButton(rect: SimpleRect, playerRect: SimpleRect): boolean {
  return (
    rect.width >= 20 &&
    rect.width <= 72 &&
    rect.height >= 20 &&
    rect.height <= 72 &&
    rect.top >= playerRect.top - 8 &&
    rect.top <= playerRect.top + 96 &&
    rect.left >= playerRect.left + playerRect.width * 0.45 &&
    rect.right <= playerRect.right + 12
  );
}

function findShortsTopRightFlexGroup(
  activeReel: HTMLElement | null,
  playerContainer: HTMLElement,
  playerRect: SimpleRect,
  topRightButtons: readonly HTMLButtonElement[],
): HTMLElement | null {
  const chromeTop = playerContainer.querySelector<HTMLElement>(
    '.ytp-overlay-top-right .ytp-chrome-top-buttons',
  );
  if (chromeTop && isElementVisible(chromeTop)) {
    const rect = toSimpleRect(chromeTop);
    const hasVisibleButton = Array.from(chromeTop.querySelectorAll('button')).some(
      (b) => !b.hasAttribute(YT_BTN_ATTR) && isElementVisible(b),
    );
    if (hasVisibleButton && rect.top >= playerRect.top - 8 && rect.top <= playerRect.top + 96) {
      return chromeTop;
    }
  }

  for (const btn of topRightButtons) {
    let parent = btn.parentElement;
    for (let depth = 0; depth < 3 && parent; depth += 1) {
      if (
        parent === activeReel ||
        parent === playerContainer ||
        parent.id === 'shorts-player' ||
        parent.id === 'player-container'
      ) {
        break;
      }
      const style = window.getComputedStyle(parent);
      const isRowFlex =
        (style.display === 'flex' || style.display === 'inline-flex') &&
        style.flexDirection === 'row';
      if (isRowFlex) {
        const pr = toSimpleRect(parent);
        if (pr.width < playerRect.width * 0.65 && pr.left >= playerRect.left + playerRect.width * 0.35) {
          return parent;
        }
      }
      parent = parent.parentElement;
    }
  }
  return null;
}

function isTransparentColor(color: string): boolean {
  const normalized = color.trim().toLowerCase();
  if (!normalized || normalized === 'transparent') return true;
  const alphaMatch = normalized.match(/(?:,\s*([\d.]+)|\/\s*([\d.]+))\s*\)$/);
  const alphaRaw = alphaMatch?.[1] ?? alphaMatch?.[2];
  return alphaRaw !== undefined && Number(alphaRaw) <= 0.02;
}

function hasVisualSurface(el: HTMLElement | null): boolean {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  if (!isTransparentColor(style.backgroundColor)) return true;
  const backdrop = (style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter')).trim();
  return backdrop !== '' && backdrop !== 'none';
}

function isSharedPillContainer(
  flexGroup: HTMLElement,
  siblings: readonly HTMLButtonElement[],
): boolean {
  if (hasVisualSurface(flexGroup) || hasVisualSurface(flexGroup.parentElement)) {
    return true;
  }
  return siblings.some((btn) => isTransparentColor(window.getComputedStyle(btn).backgroundColor));
}

function clampButtonDim(value: number, fallback: number = SHORTS_BTN_SIZE): number {
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(48, Math.max(36, Math.round(value)));
}

function getInlineButtonSize(
  siblings: readonly HTMLButtonElement[],
): { readonly width: number; readonly height: number } {
  const ref = siblings[0];
  if (!ref) return { width: SHORTS_BTN_SIZE, height: SHORTS_BTN_SIZE };
  const rect = ref.getBoundingClientRect();
  return {
    width: clampButtonDim(rect.width),
    height: clampButtonDim(rect.height),
  };
}

function hasNonZeroColumnGap(el: HTMLElement): boolean {
  const gap = window.getComputedStyle(el).columnGap;
  if (!gap || gap === 'normal') return false;
  const px = Number.parseFloat(gap);
  return Number.isFinite(px) && px > 0;
}

type ShortsButtonMode = 'inline-pill' | 'inline-standalone' | 'overlay';

function applyShortsVisualState(
  btn: HTMLButtonElement,
  state: 'rest' | 'hover' | 'active',
): void {
  const isPill = btn.dataset.pwSurface === 'pill';
  if (isPill) {
    btn.style.background =
      state === 'active'
        ? 'rgba(255, 255, 255, 0.24)'
        : state === 'hover'
          ? 'rgba(255, 255, 255, 0.14)'
          : 'transparent';
    return;
  }
  btn.style.background =
    state === 'active'
      ? 'rgba(0, 0, 0, 0.68)'
      : state === 'hover'
        ? 'rgba(0, 0, 0, 0.58)'
        : 'rgba(0, 0, 0, 0.36)';
}

function createShortsButtonElement(
  onTrigger: (video?: HTMLVideoElement | null) => void,
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.id = YT_SHORTS_BTN_ID;
  btn.type = 'button';
  btn.setAttribute(YT_BTN_ATTR, 'shorts');
  btn.title = 'Pinword: Pin vocabulary in this Short (Alt+Shift+V)';
  btn.setAttribute('aria-label', 'Pin vocabulary in this Short');
  btn.append(createYouTubeIconSvg(ytIconSvgRaw, 20));

  let hovered = false;
  btn.addEventListener('mouseenter', () => {
    hovered = true;
    applyShortsVisualState(btn, 'hover');
  });
  btn.addEventListener('mouseleave', () => {
    hovered = false;
    applyShortsVisualState(btn, 'rest');
  });
  btn.addEventListener('focus', () => applyShortsVisualState(btn, 'hover'));
  btn.addEventListener('blur', () => applyShortsVisualState(btn, 'rest'));
  btn.addEventListener('mousedown', () => applyShortsVisualState(btn, 'active'));
  btn.addEventListener('mouseup', () => applyShortsVisualState(btn, hovered ? 'hover' : 'rest'));

  bindCaptureTrigger(btn, () => {
    const activeReel = findActiveShortsRenderer();
    onTrigger(resolveShortsVideo(activeReel));
  });
  return btn;
}

function applyShortsButtonStyle(
  btn: HTMLButtonElement,
  mode: ShortsButtonMode,
  options?: {
    readonly width?: number;
    readonly height?: number;
    readonly marginLeft?: number;
    readonly top?: number;
    readonly right?: number;
  },
): void {
  const width = options?.width ?? SHORTS_BTN_SIZE;
  const height = options?.height ?? SHORTS_BTN_SIZE;
  const common =
    `display:inline-flex;align-items:center;justify-content:center;` +
    `width:${width}px;height:${height}px;padding:0;border:0;` +
    `border-radius:50%;color:#ffffff;cursor:pointer;` +
    `transition:background 150ms ease;pointer-events:auto;flex-shrink:0;`;

  if (mode === 'inline-pill') {
    btn.dataset.pwSurface = 'pill';
    btn.style.cssText =
      `${common}position:relative;margin:0;background:transparent;` +
      `box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none;`;
    return;
  }

  btn.dataset.pwSurface = 'standalone';
  const standalone =
    `${common}background:rgba(0,0,0,0.36);` +
    `backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);` +
    `box-shadow:0 1px 3px rgba(0,0,0,0.28);`;

  if (mode === 'inline-standalone') {
    const marginLeft = options?.marginLeft ?? 0;
    btn.style.cssText = `${standalone}position:relative;margin:0 0 0 ${marginLeft}px;`;
    return;
  }

  const top = options?.top ?? 12;
  const right = options?.right ?? 12;
  btn.style.cssText = `${standalone}position:absolute;top:${top}px;right:${right}px;z-index:60;`;
}

export function unmountYouTubeControlButton(): void {
  if (ytRafId !== null) {
    cancelAnimationFrame(ytRafId);
    ytRafId = null;
  }
  ytObserver?.disconnect();
  ytObserver = null;
  ytTeardownListeners?.();
  ytTeardownListeners = null;
  for (const el of document.querySelectorAll(`[${YT_BTN_ATTR}], #${YT_BTN_ID}, #${YT_SHORTS_BTN_ID}`)) {
    el.remove();
  }
}

export function mountYouTubeControlButton(
  onTrigger: (video?: HTMLVideoElement | null) => void,
): void {
  if (!isYouTubeHostname()) return;

  const ensureWatchButton = () => {
    const controls = findWatchControlsContainer();
    if (!controls) return;
    const existing = document.getElementById(YT_BTN_ID);
    if (existing && existing.parentElement === controls) return;
    existing?.remove();

    const btn = document.createElement('button');
    btn.id = YT_BTN_ID;
    btn.className = 'ytp-button';
    btn.type = 'button';
    btn.setAttribute(YT_BTN_ATTR, 'watch');
    btn.title = 'Pinword: Pin vocabulary in this video frame (Alt+Shift+V)';
    btn.setAttribute('aria-label', 'Pin vocabulary in this video frame');
    btn.style.cssText =
      'display:inline-flex;align-items:center;justify-content:center;vertical-align:top;color:inherit;';
    btn.append(createYouTubeIconSvg(ytIconSvgRaw, 22));

    bindCaptureTrigger(btn, () => {
      const player = btn.closest('.html5-video-player');
      const video = player?.querySelector<HTMLVideoElement>('video') ?? null;
      onTrigger(video && isVideoReady(video) ? video : null);
    });

    controls.prepend(btn);
  };

  const ensureShortsButton = () => {
    if (!isYouTubeShortsPage()) {
      document.getElementById(YT_SHORTS_BTN_ID)?.remove();
      return;
    }

    const activeReel = findActiveShortsRenderer();
    const playerContainer =
      activeReel?.querySelector<HTMLElement>('#player-container') ??
      activeReel?.querySelector<HTMLElement>('#shorts-player') ??
      document.getElementById('shorts-player');
    if (!playerContainer) return;

    const playerRect = toSimpleRect(playerContainer);
    if (playerRect.width < 160 || playerRect.height < 200) return;

    const scope = activeReel ?? playerContainer;
    const topRightButtons = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).filter(
      (b) =>
        !b.hasAttribute(YT_BTN_ATTR) &&
        isElementVisible(b) &&
        isTopRightNativeButton(toSimpleRect(b), playerRect),
    );
    const topRightRects = topRightButtons.map(toSimpleRect);

    const flexGroup = findShortsTopRightFlexGroup(
      activeReel,
      playerContainer,
      playerRect,
      topRightButtons,
    );
    const existing = document.getElementById(YT_SHORTS_BTN_ID) as HTMLButtonElement | null;

    if (flexGroup) {
      const siblings = Array.from(flexGroup.querySelectorAll<HTMLButtonElement>('button')).filter(
        (b) => !b.hasAttribute(YT_BTN_ATTR) && isElementVisible(b),
      );
      const sharedPill = isSharedPillContainer(flexGroup, siblings);
      const mode: ShortsButtonMode = sharedPill ? 'inline-pill' : 'inline-standalone';
      const surface = sharedPill ? 'pill' : 'standalone';
      const { width, height } = sharedPill
        ? getInlineButtonSize(siblings)
        : { width: SHORTS_BTN_SIZE, height: SHORTS_BTN_SIZE };
      const marginLeft = sharedPill || hasNonZeroColumnGap(flexGroup) ? 0 : 8;
      const sizeKey = `${width}x${height}:${marginLeft}`;

      if (
        existing &&
        existing.parentElement === flexGroup &&
        existing.dataset.pwMode === mode &&
        existing.dataset.pwSurface === surface &&
        existing.dataset.pwSize === sizeKey
      ) {
        return;
      }

      const btn = existing ?? createShortsButtonElement(onTrigger);
      btn.dataset.pwMode = mode;
      btn.dataset.pwSize = sizeKey;
      delete btn.dataset.pwTop;
      delete btn.dataset.pwRight;
      applyShortsButtonStyle(btn, mode, { width, height, marginLeft });
      flexGroup.append(btn);
      return;
    }

    const offset = computeShortsOverlayOffset(playerRect, topRightRects, SHORTS_BTN_SIZE);
    const topStr = String(offset.top);
    const rightStr = String(offset.right);
    const overlaySizeKey = `${SHORTS_BTN_SIZE}x${SHORTS_BTN_SIZE}`;

    if (
      existing &&
      existing.parentElement === playerContainer &&
      existing.dataset.pwMode === 'overlay' &&
      existing.dataset.pwSurface === 'standalone' &&
      existing.dataset.pwSize === overlaySizeKey &&
      existing.dataset.pwTop === topStr &&
      existing.dataset.pwRight === rightStr
    ) {
      return;
    }

    if (window.getComputedStyle(playerContainer).position === 'static') {
      playerContainer.style.position = 'relative';
    }
    const btn = existing ?? createShortsButtonElement(onTrigger);
    btn.dataset.pwMode = 'overlay';
    btn.dataset.pwSize = overlaySizeKey;
    btn.dataset.pwTop = topStr;
    btn.dataset.pwRight = rightStr;
    applyShortsButtonStyle(btn, 'overlay', { top: offset.top, right: offset.right });
    playerContainer.append(btn);
  };

  const ensureButtons = () => {
    ensureWatchButton();
    ensureShortsButton();
  };

  const scheduleEnsure = () => {
    if (ytRafId !== null) return;
    ytRafId = requestAnimationFrame(() => {
      ytRafId = null;
      ensureButtons();
    });
  };

  ensureButtons();

  if (!ytObserver) {
    ytObserver = new MutationObserver(() => scheduleEnsure());
    ytObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['is-active'],
    });
  }

  if (!ytTeardownListeners) {
    const onNavigate = () => scheduleEnsure();
    const onScroll = () => scheduleEnsure();
    const onResize = () => scheduleEnsure();
    window.addEventListener('yt-navigate-finish', onNavigate);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    ytTeardownListeners = () => {
      window.removeEventListener('yt-navigate-finish', onNavigate);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }
}
