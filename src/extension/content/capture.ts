import ytIconSvgRaw from '../../../public/icons/icon_youtube.svg?raw';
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

export function findPrimaryVideo(): HTMLVideoElement | null {
  if (lastContextPoint) {
    const atPoint = document.elementsFromPoint(lastContextPoint.x, lastContextPoint.y);
    for (const el of atPoint) {
      if (el instanceof HTMLVideoElement && el.readyState >= 2) {
        return el;
      }
    }
  }

  const videos = Array.from(document.querySelectorAll('video')).filter(
    (v) => v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0,
  );
  if (videos.length === 0) return null;

  // Prefer the largest visible video in the viewport
  videos.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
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
let ytObserver: MutationObserver | null = null;

function createYouTubeIconSvg(rawSvg: string): SVGSVGElement {
  const viewBoxMatch = rawSvg.match(/viewBox="([^"]+)"/);
  const viewBox = viewBoxMatch?.[1] ?? '0 0 574 745';
  const [, , rawW = 0, rawH = 0] = viewBox.trim().split(/\s+/).map(Number);
  const targetHeight = 22;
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

export function unmountYouTubeControlButton(): void {
  ytObserver?.disconnect();
  ytObserver = null;
  document.getElementById(YT_BTN_ID)?.remove();
}

export function mountYouTubeControlButton(onTrigger: () => void): void {
  if (!window.location.hostname.includes('youtube.com')) return;

  const ensureButton = () => {
    const controls = document.querySelector('.ytp-right-controls');
    if (!controls || document.getElementById(YT_BTN_ID)) return;

    const btn = document.createElement('button');
    btn.id = YT_BTN_ID;
    btn.className = 'ytp-button';
    btn.type = 'button';
    btn.title = 'Pinword: Pin vocabulary in this video frame (Alt+Shift+V)';
    btn.setAttribute('aria-label', 'Pin vocabulary in this video frame');
    btn.style.cssText =
      'display:inline-flex;align-items:center;justify-content:center;vertical-align:top;color:inherit;';

    btn.append(createYouTubeIconSvg(ytIconSvgRaw));

    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onTrigger();
    });

    controls.prepend(btn);
  };

  ensureButton();
  if (!ytObserver) {
    ytObserver = new MutationObserver(() => ensureButton());
    ytObserver.observe(document.body, { childList: true, subtree: true });
  }
}
