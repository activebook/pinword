import { decideRevealAction } from '../../core/attention';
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
import type {
  AnalyzeResponse,
  AnalyzeSuccessPayload,
  BgToContentMessage,
  ContentToBgMessage,
  SaveCardResponse,
} from '../messages';
import {
  bindContextMenuTracker,
  extractVideoFrame,
  findPrimaryVideo,
  findVisualTargetAtPoint,
  getLastContextPoint,
  mountYouTubeControlButton,
  startRegionSelection,
  unmountYouTubeControlButton,
} from './capture';
import { resolveTheme } from '../theme';
import { PinwordOverlay } from './overlay';

interface GlobalWindowWithFlag extends Window {
  __pinwordInitialized?: boolean;
}

const win = window as GlobalWindowWithFlag;
if (!win.__pinwordInitialized) {
  win.__pinwordInitialized = true;

  const overlay = new PinwordOverlay();
  let requestSeq = 0;
  let pausedVideoForModal: HTMLVideoElement | null = null;

  bindContextMenuTracker();

  async function sendToBg<T>(msg: ContentToBgMessage): Promise<T> {
    return chrome.runtime.sendMessage(msg) as Promise<T>;
  }

  async function getSettingsSafe(): Promise<ExtensionSettings> {
    try {
      return await sendToBg<ExtensionSettings>({ kind: 'GET_SETTINGS' });
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  function resumePausedVideo(): void {
    if (pausedVideoForModal && pausedVideoForModal.paused) {
      void pausedVideoForModal.play().catch(() => {});
    }
    pausedVideoForModal = null;
  }

  async function loadSavedCardMap(payload: AnalyzeSuccessPayload): Promise<Map<string, string>> {
    try {
      const cards = await sendToBg<SavedCard[]>({ kind: 'LIST_CARDS' });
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

  async function openLightboxWithSavedState(payload: AnalyzeSuccessPayload): Promise<void> {
    const savedMap = await loadSavedCardMap(payload);
    overlay.openLightbox(payload, makeLightboxCallbacks(() => {}), false, savedMap);
  }

  function makeLightboxCallbacks(lastAction: () => void) {
    return {
      onChangeLevel: (level: CefrLevel) => {
        void lastActionWithLevel(level, lastAction);
      },
      onSaveCard: async (annotation: SceneAnnotation, payload: AnalyzeSuccessPayload) => {
        try {
          const resp = await sendToBg<SaveCardResponse>({
            kind: 'SAVE_CARD',
            annotation,
            imageDataUrl: payload.imageDataUrl,
            targetLang: payload.targetLang,
            nativeLang: payload.nativeLang,
            sourceUrl: payload.sourceUrl,
            sourceTitle: payload.sourceTitle,
            videoTimestampSec: payload.videoTimestampSec,
          });
          return resp.kind === 'ok' ? resp.value.id : null;
        } catch {
          return null;
        }
      },
      onRemoveCard: async (cardId: string) => {
        try {
          const resp = await sendToBg<Result<boolean, unknown>>({
            kind: 'DELETE_CARD',
            cardId,
          });
          return resp.kind === 'ok';
        } catch {
          return false;
        }
      },
      onClose: () => {
        resumePausedVideo();
      },
    };
  }

  let currentPayload: AnalyzeSuccessPayload | null = null;
  let lastRequestBuilder: ((levelOverride?: CefrLevel) => ContentToBgMessage) | null = null;

  function lastActionWithLevel(level: CefrLevel, _fallback: () => void): void {
    if (!lastRequestBuilder || !currentPayload) return;
    if (currentPayload.sourceUrl === 'pinword://sample-cafe') {
      // Bundled sample scene switches badge locally without consuming API calls
      const updated: AnalyzeSuccessPayload = { ...currentPayload, cefrLevel: level };
      currentPayload = updated;
      void openLightboxWithSavedState(updated);
      return;
    }
    void executeAnalysis(lastRequestBuilder(level), currentPayload.imageDataUrl);
  }

  function openSampleScene(): void {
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
    currentPayload = samplePayload;
    lastRequestBuilder = null;
    void openLightboxWithSavedState(samplePayload);
  }

  async function executeAnalysis(
    message: ContentToBgMessage,
    previewUrl?: string,
    videoEl?: HTMLVideoElement | null,
  ): Promise<void> {
    const seq = ++requestSeq;
    const startScrollY = window.scrollY;
    const startTime = Date.now();
    let userClickedSinceStart = false;

    const onDocClick = () => {
      userClickedSinceStart = true;
    };
    document.addEventListener('pointerdown', onDocClick, { capture: true, passive: true });

    overlay.showProcessingPill({
      thumbnailUrl: previewUrl,
      label: 'Analyzing scene…',
      sublabel: 'Keep reading — ready in a few seconds.',
      onCancel: () => {
        requestSeq += 1;
        document.removeEventListener('pointerdown', onDocClick, true);
        resumePausedVideo();
      },
    });

    const settings = await getSettingsSafe();
    let response: AnalyzeResponse;
    try {
      response = await sendToBg<AnalyzeResponse>(message);
    } catch {
      document.removeEventListener('pointerdown', onDocClick, true);
      if (seq !== requestSeq) return;
      overlay.showErrorPill(
        { kind: 'network', message: 'Extension service worker did not respond.' },
        {
          onRetry: () => void executeAnalysis(message, previewUrl, videoEl),
          onOpenSample: () => openSampleScene(),
          onDismiss: () => resumePausedVideo(),
        },
        previewUrl,
      );
      return;
    }

    document.removeEventListener('pointerdown', onDocClick, true);
    if (seq !== requestSeq) return;

    if (response.kind === 'err') {
      overlay.showErrorPill(
        response.error,
        {
          onRetry: () => void executeAnalysis(message, previewUrl, videoEl),
          onOpenSample: () => openSampleScene(),
          onDismiss: () => resumePausedVideo(),
        },
        previewUrl,
      );
      return;
    }

    const payload = response.value;
    currentPayload = payload;

    const reveal = decideRevealAction({
      revealMode: settings.revealMode,
      scrollDeltaPx: window.scrollY - startScrollY,
      userClickedSinceStart,
      elapsedMs: Date.now() - startTime,
    });

    const openNow = () => {
      if (videoEl && !videoEl.paused && !videoEl.ended) {
        videoEl.pause();
        pausedVideoForModal = videoEl;
      }
      void openLightboxWithSavedState(payload);
    };

    if (reveal === 'auto_open') {
      openNow();
    } else {
      overlay.showReadyPill(payload, openNow, () => resumePausedVideo());
    }
  }

  async function triggerRegionCapture(): Promise<void> {
    pausedVideoForModal = null;
    const rect = await startRegionSelection();
    if (!rect) return;

    const builder = (level?: CefrLevel): ContentToBgMessage => ({
      kind: 'CAPTURE_VISIBLE_RECT',
      rect,
      cefrLevelOverride: level,
      sourceUrl: window.location.href,
      sourceTitle: document.title,
    });
    lastRequestBuilder = builder;
    await executeAnalysis(builder());
  }

  async function triggerVideoCapture(preferredVideo?: HTMLVideoElement | null): Promise<void> {
    const video =
      preferredVideo?.isConnected && preferredVideo.readyState >= 2
        ? preferredVideo
        : findPrimaryVideo();
    if (!video) {
      overlay.showErrorPill(
        { kind: 'capture_failed', message: 'No active video element found on this page.' },
        { onOpenSample: () => openSampleScene(), onDismiss: () => {} },
      );
      return;
    }

    const wasPlaying = !video.paused && !video.ended;
    if (wasPlaying) {
      video.pause();
      pausedVideoForModal = video;
    } else {
      pausedVideoForModal = null;
    }

    const extracted = extractVideoFrame(video, 1024);
    if (extracted.kind === 'data_url') {
      const builder = (level?: CefrLevel): ContentToBgMessage => ({
        kind: 'ANALYZE_DATA_URL',
        imageDataUrl: extracted.dataUrl,
        cefrLevelOverride: level,
        sourceUrl: window.location.href,
        sourceTitle: document.title,
        subtitleContext: extracted.subtitleContext,
        videoTimestampSec: extracted.timestampSec,
      });
      lastRequestBuilder = builder;
      await executeAnalysis(builder(), extracted.dataUrl, video);
      return;
    }

    const builder = (level?: CefrLevel): ContentToBgMessage => ({
      kind: 'CAPTURE_VISIBLE_RECT',
      rect: extracted.rect,
      cefrLevelOverride: level,
      sourceUrl: window.location.href,
      sourceTitle: document.title,
      subtitleContext: extracted.subtitleContext,
      videoTimestampSec: extracted.timestampSec,
    });
    lastRequestBuilder = builder;
    await executeAnalysis(builder(), undefined, video);
  }

  async function triggerContextCapture(srcUrl?: string, mediaType?: string): Promise<void> {
    if (mediaType === 'video') {
      await triggerVideoCapture();
      return;
    }

    const point = getLastContextPoint();
    const target = point ? findVisualTargetAtPoint(point.x, point.y) : null;

    if (target?.kind === 'video') {
      await triggerVideoCapture();
      return;
    }

    pausedVideoForModal = null;
    const resolvedUrl = srcUrl ?? (target?.kind === 'image_url' ? target.url : undefined);
    const fallbackRect = target?.rect;

    if (resolvedUrl && !resolvedUrl.startsWith('blob:')) {
      const builder = (level?: CefrLevel): ContentToBgMessage => ({
        kind: 'ANALYZE_IMAGE_URL',
        srcUrl: resolvedUrl,
        fallbackRect,
        cefrLevelOverride: level,
        sourceUrl: window.location.href,
        sourceTitle: document.title,
      });
      lastRequestBuilder = builder;
      await executeAnalysis(builder(), resolvedUrl);
      return;
    }

    if (fallbackRect) {
      const builder = (level?: CefrLevel): ContentToBgMessage => ({
        kind: 'CAPTURE_VISIBLE_RECT',
        rect: fallbackRect,
        cefrLevelOverride: level,
        sourceUrl: window.location.href,
        sourceTitle: document.title,
      });
      lastRequestBuilder = builder;
      await executeAnalysis(builder());
      return;
    }

    await triggerRegionCapture();
  }

  const VALID_BG_KINDS: ReadonlySet<string> = new Set<BgToContentMessage['kind']>([
    'START_REGION_SELECT',
    'CAPTURE_ACTIVE_VIDEO',
    'TRIGGER_CONTEXT_CAPTURE',
    'SHOW_SAMPLE_SCENE',
    'SHOW_HISTORY_SCENE',
  ]);

  function isBgToContentMessage(value: unknown): value is BgToContentMessage {
    return (
      typeof value === 'object' &&
      value !== null &&
      'kind' in value &&
      typeof value.kind === 'string' &&
      VALID_BG_KINDS.has(value.kind)
    );
  }

  chrome.runtime.onMessage.addListener((message: unknown) => {
    if (!isBgToContentMessage(message)) return;
    switch (message.kind) {
      case 'START_REGION_SELECT':
        void triggerRegionCapture();
        break;
      case 'CAPTURE_ACTIVE_VIDEO':
        void triggerVideoCapture();
        break;
      case 'TRIGGER_CONTEXT_CAPTURE':
        void triggerContextCapture(message.srcUrl, message.mediaType);
        break;
      case 'SHOW_SAMPLE_SCENE':
        openSampleScene();
        break;
      case 'SHOW_HISTORY_SCENE': {
        const reopened = message.payload;
        currentPayload = reopened;
        lastRequestBuilder = (level?: CefrLevel): ContentToBgMessage => ({
          kind: 'ANALYZE_DATA_URL',
          imageDataUrl: reopened.imageDataUrl,
          cefrLevelOverride: level,
          sourceUrl: reopened.sourceUrl,
          sourceTitle: reopened.sourceTitle,
          videoTimestampSec: reopened.videoTimestampSec,
        });
        void openLightboxWithSavedState(reopened);
        break;
      }
      default: {
        const _exhaustive: never = message;
        return _exhaustive;
      }
    }
  });

  // Sync theme and YouTube player bar button from local settings
  let currentThemeMode = DEFAULT_SETTINGS.theme;
  const applyCurrentTheme = () => {
    overlay.setTheme(resolveTheme(currentThemeMode));
  };
  const syncYouTubeButton = (enabled: boolean) => {
    if (enabled) {
      mountYouTubeControlButton((video) => {
        void triggerVideoCapture(video);
      });
    } else {
      unmountYouTubeControlButton();
    }
  };

  void getSettingsSafe().then((settings) => {
    currentThemeMode = settings.theme;
    applyCurrentTheme();
    syncYouTubeButton(settings.youtubeButtonEnabled);
  });

  chrome.storage?.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.pinwordSettingsV1) return;
    void getSettingsSafe().then((settings) => {
      currentThemeMode = settings.theme;
      applyCurrentTheme();
      syncYouTubeButton(settings.youtubeButtonEnabled);
    });
  });

  if (typeof window.matchMedia === 'function') {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
      if (currentThemeMode === 'system') applyCurrentTheme();
    });
  }
}
