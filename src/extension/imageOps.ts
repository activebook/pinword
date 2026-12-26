import { err, ok, type AppError, type NormalizedBox, type Result } from '../core/schema';
import type { CropRect } from './messages';

export interface EncodedImage {
  readonly dataUrl: string;
  readonly base64: string;
  readonly mimeType: string;
  readonly width: number;
  readonly height: number;
  readonly blob: Blob;
}

const MAX_ANALYSIS_DIM = 1024;
const DEFAULT_JPEG_QUALITY = 0.84;

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode image as data URL'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

export function extractBase64(dataUrl: string): { base64: string; mimeType: string } | null {
  const match = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
  if (!match || !match[1] || !match[2]) {
    return null;
  }
  return { mimeType: match[1], base64: match[2] };
}

export function isLikelyBlackFrame(
  ctx: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
): boolean {
  if (width <= 0 || height <= 0) return true;
  const cols = 8;
  const rows = 8;
  let brightSamples = 0;
  let totalSamples = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx = Math.min(width - 1, Math.floor(((c + 0.5) / cols) * width));
      const sy = Math.min(height - 1, Math.floor(((r + 0.5) / rows) * height));
      const data = ctx.getImageData(sx, sy, 1, 1).data;
      const lum = (data[0] ?? 0) * 0.299 + (data[1] ?? 0) * 0.587 + (data[2] ?? 0) * 0.114;
      if (lum > 6) {
        brightSamples += 1;
      }
      totalSamples += 1;
    }
  }

  return totalSamples > 0 && brightSamples / totalSamples < 0.03;
}

async function encodeBitmapToJpeg(
  bitmap: ImageBitmap,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  maxDim: number,
  quality: number,
  checkBlackFrame: boolean,
): Promise<Result<EncodedImage, AppError>> {
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const canvas = new OffscreenCanvas(dw, dh);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return err({ kind: 'capture_failed', message: 'OffscreenCanvas 2D context unavailable.' });
  }

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, dw, dh);
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh);

  if (checkBlackFrame && isLikelyBlackFrame(ctx, dw, dh)) {
    return err({
      kind: 'drm_protected',
      message: 'Captured frame is blank or DRM-protected and cannot be analyzed.',
    });
  }

  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  const dataUrl = await blobToDataUrl(blob);
  const parts = extractBase64(dataUrl);
  if (!parts) {
    return err({ kind: 'capture_failed', message: 'Could not encode JPEG base64 payload.' });
  }

  return ok({
    dataUrl,
    base64: parts.base64,
    mimeType: parts.mimeType,
    width: dw,
    height: dh,
    blob,
  });
}

export async function createSceneThumbnailBlob(
  sourceBlob: Blob,
  maxWidth: number = 260,
): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(sourceBlob);
    try {
      const scale = Math.min(1, maxWidth / Math.max(1, bitmap.width));
      const dw = Math.max(1, Math.round(bitmap.width * scale));
      const dh = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = new OffscreenCanvas(dw, dh);
      const ctx = canvas.getContext('2d');
      if (!ctx) return sourceBlob;
      ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, dw, dh);
      return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.76 });
    } finally {
      bitmap.close();
    }
  } catch {
    return sourceBlob;
  }
}

export async function fetchImageAsJpeg(
  url: string,
  maxDim: number = MAX_ANALYSIS_DIM,
): Promise<Result<EncodedImage, AppError>> {
  try {
    const response = await fetch(url, { credentials: 'omit' });
    if (!response.ok) {
      return err({ kind: 'capture_failed', message: `Image fetch failed (HTTP ${response.status}).` });
    }
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    try {
      return await encodeBitmapToJpeg(
        bitmap,
        0,
        0,
        bitmap.width,
        bitmap.height,
        maxDim,
        DEFAULT_JPEG_QUALITY,
        false,
      );
    } finally {
      bitmap.close();
    }
  } catch (error) {
    return err({
      kind: 'capture_failed',
      message: error instanceof Error ? error.message : 'Unable to fetch image.',
    });
  }
}

export async function downscaleDataUrl(
  dataUrl: string,
  maxDim: number = MAX_ANALYSIS_DIM,
  checkBlackFrame: boolean = true,
): Promise<Result<EncodedImage, AppError>> {
  try {
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    try {
      return await encodeBitmapToJpeg(
        bitmap,
        0,
        0,
        bitmap.width,
        bitmap.height,
        maxDim,
        DEFAULT_JPEG_QUALITY,
        checkBlackFrame,
      );
    } finally {
      bitmap.close();
    }
  } catch (error) {
    return err({
      kind: 'capture_failed',
      message: error instanceof Error ? error.message : 'Unable to decode image data URL.',
    });
  }
}

export async function cropTabScreenshot(
  tabPngDataUrl: string,
  rect: CropRect,
  maxDim: number = MAX_ANALYSIS_DIM,
): Promise<Result<EncodedImage, AppError>> {
  try {
    const response = await fetch(tabPngDataUrl);
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    try {
      const dpr = rect.devicePixelRatio > 0 ? rect.devicePixelRatio : 1;
      const sx = Math.max(0, Math.min(bitmap.width - 1, Math.round(rect.x * dpr)));
      const sy = Math.max(0, Math.min(bitmap.height - 1, Math.round(rect.y * dpr)));
      const sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(rect.width * dpr)));
      const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(rect.height * dpr)));

      return await encodeBitmapToJpeg(
        bitmap,
        sx,
        sy,
        sw,
        sh,
        maxDim,
        DEFAULT_JPEG_QUALITY,
        true,
      );
    } finally {
      bitmap.close();
    }
  } catch (error) {
    return err({
      kind: 'capture_failed',
      message: error instanceof Error ? error.message : 'Unable to crop tab screenshot.',
    });
  }
}

export async function cropAnnotationThumbnail(
  sourceDataUrl: string,
  box: NormalizedBox,
  maxWidth: number = 280,
): Promise<string> {
  try {
    const response = await fetch(sourceDataUrl);
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    try {
      // Expand box slightly so flashcards retain visual context around the object
      const padX = (box.xmax - box.xmin) * 0.14;
      const padY = (box.ymax - box.ymin) * 0.14;
      const xmin = Math.max(0, box.xmin - padX);
      const ymin = Math.max(0, box.ymin - padY);
      const xmax = Math.min(1, box.xmax + padX);
      const ymax = Math.min(1, box.ymax + padY);

      const sx = Math.round(xmin * bitmap.width);
      const sy = Math.round(ymin * bitmap.height);
      const sw = Math.max(1, Math.round((xmax - xmin) * bitmap.width));
      const sh = Math.max(1, Math.round((ymax - ymin) * bitmap.height));

      const scale = Math.min(1, maxWidth / sw);
      const dw = Math.max(1, Math.round(sw * scale));
      const dh = Math.max(1, Math.round(sh * scale));

      const canvas = new OffscreenCanvas(dw, dh);
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh);
      const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.78 });
      return await blobToDataUrl(outBlob);
    } finally {
      bitmap.close();
    }
  } catch {
    return '';
  }
}
