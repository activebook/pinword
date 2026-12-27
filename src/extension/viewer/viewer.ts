import { matchSavedCardIds } from '../../core/export';
import {
  SAMPLE_SCENE_ANALYSIS,
  SAMPLE_SCENE_DATA_URL,
  SAMPLE_SCENE_NATIVE_LANG,
  SAMPLE_SCENE_TARGET_LANG,
} from '../../core/sampleScene';
import {
  DEFAULT_SETTINGS,
  type CefrLevel,
  type ExtensionSettings,
  type Result,
  type SavedCard,
  type SceneAnnotation,
} from '../../core/schema';
import { PinwordOverlay } from '../content/overlay';
import type { AnalyzeResponse, AnalyzeSuccessPayload, SaveCardResponse } from '../messages';
import { resolveTheme } from '../theme';

const isExtensionEnv = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
const overlay = new PinwordOverlay();
const params = new URLSearchParams(window.location.search);
const historyHash = params.get('history');
const isUploadMode = params.get('mode') === 'upload';

const uploadPanel = document.getElementById('upload-panel') as HTMLElement | null;
const chooseBtn = document.getElementById('btn-choose-image') as HTMLButtonElement | null;
const fileInput = document.getElementById('local-image-input') as HTMLInputElement | null;
const uploadStatus = document.getElementById('upload-status') as HTMLElement | null;

let currentThemeMode = DEFAULT_SETTINGS.theme;
let requestSeq = 0;

function applyTheme(): void {
  const resolved = resolveTheme(currentThemeMode);
  document.documentElement.dataset.theme = resolved;
  overlay.setTheme(resolved);
}

function showUploadStatus(message: string): void {
  if (!uploadStatus) return;
  uploadStatus.textContent = message;
  uploadStatus.hidden = message.length === 0;
}

function showUploadPanel(): void {
  if (uploadPanel) uploadPanel.hidden = false;
}

function hideUploadPanel(): void {
  if (uploadPanel) uploadPanel.hidden = true;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image file.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function openSampleScene(onReturn: () => void): void {
  const samplePayload: AnalyzeSuccessPayload = {
    analysis: SAMPLE_SCENE_ANALYSIS,
    imageDataUrl: SAMPLE_SCENE_DATA_URL,
    cefrLevel: 'B1',
    targetLang: SAMPLE_SCENE_TARGET_LANG,
    nativeLang: SAMPLE_SCENE_NATIVE_LANG,
    sourceUrl: 'pinword://sample-cafe',
    sourceTitle: 'Sample Specialty Café Counter',
    fromCache: true,
  };
  openPayload(samplePayload, onReturn);
}

async function loadSavedCardMap(payload: AnalyzeSuccessPayload): Promise<Map<string, string>> {
  if (!isExtensionEnv) return new Map();
  try {
    const cards = (await chrome.runtime.sendMessage({ kind: 'LIST_CARDS' })) as SavedCard[];
    return matchSavedCardIds(
      {
        annotations: payload.analysis.annotations,
        targetLang: payload.targetLang,
        sourceUrl: payload.sourceUrl,
      },
      Array.isArray(cards) ? cards : [],
    );
  } catch {
    return new Map();
  }
}

async function openPayload(payload: AnalyzeSuccessPayload, onCloseLightbox: () => void): Promise<void> {
  const savedMap = await loadSavedCardMap(payload);
  let activePayload = payload;
  overlay.openLightbox(
    activePayload,
    {
      onChangeLevel: (level: CefrLevel) => {
        if (activePayload.sourceUrl === 'pinword://sample-cafe') {
          activePayload = { ...activePayload, cefrLevel: level };
          void openPayload(activePayload, onCloseLightbox);
          return;
        }
        void analyzeDataUrl({
          dataUrl: activePayload.imageDataUrl,
          sourceUrl: activePayload.sourceUrl,
          sourceTitle: activePayload.sourceTitle,
          cefrLevelOverride: level,
          videoTimestampSec: activePayload.videoTimestampSec,
          onCloseLightbox,
          onCancelOrDismiss: () => void openPayload(activePayload, onCloseLightbox),
        });
      },
      onSaveCard: async (annotation: SceneAnnotation, p: AnalyzeSuccessPayload) => {
        if (!isExtensionEnv) return null;
        try {
          const resp = (await chrome.runtime.sendMessage({
            kind: 'SAVE_CARD',
            annotation,
            imageDataUrl: p.imageDataUrl,
            targetLang: p.targetLang,
            nativeLang: p.nativeLang,
            sourceUrl: p.sourceUrl,
            sourceTitle: p.sourceTitle,
            videoTimestampSec: p.videoTimestampSec,
          })) as SaveCardResponse;
          return resp.kind === 'ok' ? resp.value.id : null;
        } catch {
          return null;
        }
      },
      onRemoveCard: async (cardId: string) => {
        if (!isExtensionEnv) return false;
        try {
          const resp = (await chrome.runtime.sendMessage({
            kind: 'DELETE_CARD',
            cardId,
          })) as Result<boolean, unknown>;
          return resp.kind === 'ok';
        } catch {
          return false;
        }
      },
      onClose: onCloseLightbox,
    },
    false,
    savedMap,
  );
}

async function analyzeDataUrl(opts: {
  dataUrl: string;
  sourceUrl: string;
  sourceTitle: string;
  cefrLevelOverride?: CefrLevel;
  videoTimestampSec?: number;
  onCloseLightbox: () => void;
  onCancelOrDismiss: () => void;
}): Promise<void> {
  const seq = ++requestSeq;
  hideUploadPanel();
  showUploadStatus('');

  overlay.showProcessingPill({
    thumbnailUrl: opts.dataUrl,
    label: 'Analyzing scene…',
    sublabel: 'Ready in a few seconds.',
    onCancel: () => {
      requestSeq += 1;
      opts.onCancelOrDismiss();
    },
  });

  if (!isExtensionEnv) {
    if (seq !== requestSeq) return;
    overlay.showErrorPill(
      { kind: 'capture_failed', message: 'Load as an unpacked Chrome extension to analyze images.' },
      {
        onOpenSample: () => openSampleScene(opts.onCloseLightbox),
        onDismiss: opts.onCancelOrDismiss,
      },
      opts.dataUrl,
    );
    return;
  }

  let response: AnalyzeResponse;
  try {
    response = (await chrome.runtime.sendMessage({
      kind: 'ANALYZE_DATA_URL',
      imageDataUrl: opts.dataUrl,
      cefrLevelOverride: opts.cefrLevelOverride,
      sourceUrl: opts.sourceUrl,
      sourceTitle: opts.sourceTitle,
      videoTimestampSec: opts.videoTimestampSec,
    })) as AnalyzeResponse;
  } catch {
    if (seq !== requestSeq) return;
    overlay.showErrorPill(
      { kind: 'network', message: 'Extension service worker did not respond.' },
      {
        onRetry: () => void analyzeDataUrl(opts),
        onOpenSample: () => openSampleScene(opts.onCloseLightbox),
        onDismiss: opts.onCancelOrDismiss,
      },
      opts.dataUrl,
    );
    return;
  }

  if (seq !== requestSeq) return;
  if (response.kind === 'err') {
    overlay.showErrorPill(
      response.error,
      {
        onRetry: () => void analyzeDataUrl(opts),
        onOpenSample: () => openSampleScene(opts.onCloseLightbox),
        onDismiss: opts.onCancelOrDismiss,
      },
      opts.dataUrl,
    );
    return;
  }

  openPayload(response.value, opts.onCloseLightbox);
}

async function syncThemeFromStorage(): Promise<void> {
  if (!isExtensionEnv) {
    applyTheme();
    return;
  }
  try {
    const settings = (await chrome.runtime.sendMessage({
      kind: 'GET_SETTINGS',
    })) as ExtensionSettings;
    currentThemeMode = settings.theme;
  } catch {
    currentThemeMode = DEFAULT_SETTINGS.theme;
  }
  applyTheme();
}

function bindUploadUi(): void {
  showUploadPanel();
  if (!chooseBtn || !fileInput) return;

  chooseBtn.addEventListener('click', () => {
    showUploadStatus('');
    fileInput.click();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showUploadStatus('Please choose a valid image file.');
      return;
    }

    let dataUrl: string;
    try {
      dataUrl = await readFileAsDataUrl(file);
    } catch (error) {
      showUploadStatus(error instanceof Error ? error.message : 'Could not read image file.');
      return;
    }

    await analyzeDataUrl({
      dataUrl,
      sourceUrl: 'pinword://local-image',
      sourceTitle: file.name || 'Local image',
      onCloseLightbox: () => showUploadPanel(),
      onCancelOrDismiss: () => showUploadPanel(),
    });
  });
}

if (isExtensionEnv) {
  chrome.storage?.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.pinwordSettingsV1) return;
    void syncThemeFromStorage();
  });
}

if (typeof window.matchMedia === 'function') {
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (currentThemeMode === 'system') applyTheme();
  });
}

if (isUploadMode) {
  void syncThemeFromStorage();
  bindUploadUi();
} else if (historyHash && isExtensionEnv) {
  void (async () => {
    const [, payload] = await Promise.all([
      syncThemeFromStorage(),
      chrome.runtime.sendMessage({
        kind: 'GET_HISTORY_SCENE',
        imageHash: historyHash,
      }) as Promise<AnalyzeSuccessPayload | null>,
    ]);
    if (!payload) {
      window.close();
      return;
    }
    openPayload(payload, () => window.close());
  })();
} else {
  window.close();
}
