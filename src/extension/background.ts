import { computeCacheKey, sha256Hex } from '../core/hash';
import { err, ok, type CefrLevel, type SavedCard } from '../core/schema';
import { analyzeSceneWithVlm } from '../core/vlm';
import {
  cropAnnotationThumbnail,
  cropTabScreenshot,
  downscaleDataUrl,
  fetchImageAsJpeg,
  type EncodedImage,
} from './imageOps';
import type {
  AnalyzeResponse,
  BgToContentMessage,
  ContentToBgMessage,
  CropRect,
  SaveCardResponse,
} from './messages';
import {
  clearUnstarredHistory,
  deleteHistoryScene,
  deleteSavedCard,
  ensureDefaultSampleInHistory,
  getCachedAnalysis,
  getHistoryScene,
  getHistoryStats,
  listHistorySummaries,
  listSavedCards,
  loadSettings,
  mergeIntoSavedCards,
  putCachedAnalysis,
  putSavedCard,
  saveSceneToHistory,
  saveSettings,
  toggleHistoryStar,
} from './storage';

const MENU_IMAGE = 'pinword-pin-image';
const MENU_VIDEO = 'pinword-pin-video';
const MENU_REGION = 'pinword-select-region';

function setupContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_IMAGE,
      title: 'Pin vocabulary in this image',
      contexts: ['image', 'link', 'frame'],
    });
    chrome.contextMenus.create({
      id: MENU_VIDEO,
      title: 'Pin vocabulary in this video frame',
      contexts: ['video'],
    });
    chrome.contextMenus.create({
      id: MENU_REGION,
      title: 'Select area to learn vocabulary',
      contexts: ['all'],
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
  void ensureDefaultSampleInHistory();
});

chrome.runtime.onStartup.addListener(() => {
  setupContextMenus();
});

async function sendToTab(tabId: number, msg: BgToContentMessage): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    // Restricted pages (chrome://, Web Store) do not host content scripts
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === MENU_REGION) {
    void sendToTab(tab.id, { kind: 'START_REGION_SELECT' });
    return;
  }
  if (info.menuItemId === MENU_VIDEO) {
    void sendToTab(tab.id, { kind: 'CAPTURE_ACTIVE_VIDEO' });
    return;
  }
  if (info.menuItemId === MENU_IMAGE) {
    void sendToTab(tab.id, {
      kind: 'TRIGGER_CONTEXT_CAPTURE',
      srcUrl: info.srcUrl,
      mediaType: info.mediaType,
    });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  if (command === 'select-region') {
    await sendToTab(tab.id, { kind: 'START_REGION_SELECT' });
  } else if (command === 'capture-video-frame') {
    await sendToTab(tab.id, { kind: 'CAPTURE_ACTIVE_VIDEO' });
  }
});

async function runAnalysisPipeline(params: {
  encoded: EncodedImage;
  cefrLevelOverride?: CefrLevel;
  sourceUrl: string;
  sourceTitle: string;
  subtitleContext?: string;
  videoTimestampSec?: number;
}): Promise<AnalyzeResponse> {
  const loaded = await loadSettings();
  const settings = params.cefrLevelOverride
    ? { ...loaded, cefrLevel: params.cefrLevelOverride }
    : loaded;

  const imageHash = await sha256Hex(params.encoded.base64);
  const cacheKey = computeCacheKey({
    imageHash,
    targetLang: settings.targetLang,
    nativeLang: settings.nativeLang,
    cefrLevel: settings.cefrLevel,
  });

  const cached = await getCachedAnalysis(cacheKey);
  if (cached) {
    let starred = false;
    if (settings.saveHistory) {
      starred = await saveSceneToHistory({
        imageHash,
        imageBlob: params.encoded.blob,
        analysis: cached,
        cefrLevel: settings.cefrLevel,
        targetLang: settings.targetLang,
        nativeLang: settings.nativeLang,
        sourceUrl: params.sourceUrl,
        sourceTitle: params.sourceTitle,
        videoTimestampSec: params.videoTimestampSec,
      });
    }
    return ok({
      analysis: cached,
      imageDataUrl: params.encoded.dataUrl,
      cefrLevel: settings.cefrLevel,
      targetLang: settings.targetLang,
      nativeLang: settings.nativeLang,
      sourceUrl: params.sourceUrl,
      sourceTitle: params.sourceTitle,
      videoTimestampSec: params.videoTimestampSec,
      fromCache: true,
      imageHash: settings.saveHistory ? imageHash : undefined,
      starred,
    });
  }

  const vlmResult = await analyzeSceneWithVlm(
    {
      imageBase64: params.encoded.base64,
      mimeType: params.encoded.mimeType,
      subtitleContext: params.subtitleContext,
    },
    settings,
  );

  if (vlmResult.kind === 'err') {
    return vlmResult;
  }

  await putCachedAnalysis(cacheKey, vlmResult.value);

  let starred = false;
  if (settings.saveHistory) {
    starred = await saveSceneToHistory({
      imageHash,
      imageBlob: params.encoded.blob,
      analysis: vlmResult.value,
      cefrLevel: settings.cefrLevel,
      targetLang: settings.targetLang,
      nativeLang: settings.nativeLang,
      sourceUrl: params.sourceUrl,
      sourceTitle: params.sourceTitle,
      videoTimestampSec: params.videoTimestampSec,
    });
  }

  return ok({
    analysis: vlmResult.value,
    imageDataUrl: params.encoded.dataUrl,
    cefrLevel: settings.cefrLevel,
    targetLang: settings.targetLang,
    nativeLang: settings.nativeLang,
    sourceUrl: params.sourceUrl,
    sourceTitle: params.sourceTitle,
    videoTimestampSec: params.videoTimestampSec,
    fromCache: false,
    imageHash: settings.saveHistory ? imageHash : undefined,
    starred,
  });
}

async function captureVisibleRect(windowId: number | undefined, rect: CropRect) {
  const pngUrl =
    windowId !== undefined
      ? await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
      : await chrome.tabs.captureVisibleTab({ format: 'png' });
  return cropTabScreenshot(pngUrl, rect);
}

async function handleMessage(
  msg: ContentToBgMessage,
  sender: chrome.runtime.MessageSender,
): Promise<unknown> {
  switch (msg.kind) {
    case 'GET_SETTINGS':
      return loadSettings();

    case 'SAVE_SETTINGS':
      return saveSettings(msg.settings);

    case 'LIST_CARDS':
      return listSavedCards();

    case 'DELETE_CARD':
      await deleteSavedCard(msg.cardId);
      return ok(true);

    case 'MERGE_CARDS':
      return mergeIntoSavedCards(msg.cards);

    case 'OPEN_DEMO_TAB':
    case 'TRIGGER_POPUP_SETTINGS_HINT':
      await chrome.tabs.create({ url: chrome.runtime.getURL('demo.html?mode=open') });
      return ok(true);

    case 'LIST_HISTORY':
      await ensureDefaultSampleInHistory();
      return listHistorySummaries();

    case 'GET_HISTORY_SCENE':
      return getHistoryScene(msg.imageHash, msg.variantKey);

    case 'TOGGLE_HISTORY_STAR':
      return toggleHistoryStar(msg.imageHash);

    case 'DELETE_HISTORY_SCENE':
      await deleteHistoryScene(msg.imageHash);
      return ok(true);

    case 'CLEAR_UNSTARRED_HISTORY':
      return clearUnstarredHistory();

    case 'GET_HISTORY_STATS':
      await ensureDefaultSampleInHistory();
      return getHistoryStats();

    case 'ANALYZE_DATA_URL': {
      const encoded = await downscaleDataUrl(msg.imageDataUrl, 1024, true);
      if (encoded.kind === 'err') return encoded;
      return runAnalysisPipeline({
        encoded: encoded.value,
        cefrLevelOverride: msg.cefrLevelOverride,
        sourceUrl: msg.sourceUrl,
        sourceTitle: msg.sourceTitle,
        subtitleContext: msg.subtitleContext,
        videoTimestampSec: msg.videoTimestampSec,
      });
    }

    case 'ANALYZE_IMAGE_URL': {
      const fetched = await fetchImageAsJpeg(msg.srcUrl, 1024);
      if (fetched.kind === 'ok') {
        return runAnalysisPipeline({
          encoded: fetched.value,
          cefrLevelOverride: msg.cefrLevelOverride,
          sourceUrl: msg.sourceUrl,
          sourceTitle: msg.sourceTitle,
          subtitleContext: msg.subtitleContext,
          videoTimestampSec: msg.videoTimestampSec,
        });
      }

      if (msg.fallbackRect && sender.tab) {
        try {
          const cropped = await captureVisibleRect(sender.tab.windowId, msg.fallbackRect);
          if (cropped.kind === 'ok') {
            return runAnalysisPipeline({
              encoded: cropped.value,
              cefrLevelOverride: msg.cefrLevelOverride,
              sourceUrl: msg.sourceUrl,
              sourceTitle: msg.sourceTitle,
              subtitleContext: msg.subtitleContext,
              videoTimestampSec: msg.videoTimestampSec,
            });
          }
          return cropped;
        } catch (error) {
          return err({
            kind: 'capture_failed',
            message: error instanceof Error ? error.message : 'Tab capture fallback failed.',
          });
        }
      }

      return fetched;
    }

    case 'CAPTURE_VISIBLE_RECT': {
      try {
        const cropped = await captureVisibleRect(sender.tab?.windowId, msg.rect);
        if (cropped.kind === 'err') return cropped;
        return runAnalysisPipeline({
          encoded: cropped.value,
          cefrLevelOverride: msg.cefrLevelOverride,
          sourceUrl: msg.sourceUrl,
          sourceTitle: msg.sourceTitle,
          subtitleContext: msg.subtitleContext,
          videoTimestampSec: msg.videoTimestampSec,
        });
      } catch (error) {
        return err({
          kind: 'capture_failed',
          message: error instanceof Error ? error.message : 'Visible tab capture failed.',
        });
      }
    }

    case 'SAVE_CARD': {
      const thumbnail = await cropAnnotationThumbnail(msg.imageDataUrl, msg.annotation.box, 280);
      const cardId = `${msg.annotation.lemma.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
      const card: SavedCard = {
        id: cardId,
        created_at: new Date().toISOString(),
        term: msg.annotation.term,
        lemma: msg.annotation.lemma,
        part_of_speech: msg.annotation.part_of_speech,
        cefr_level: msg.annotation.cefr_level,
        pronunciation_ipa: msg.annotation.pronunciation_ipa,
        native_translation: msg.annotation.native_translation,
        example_sentence: msg.annotation.example_sentence,
        category: msg.annotation.category,
        target_lang: msg.targetLang,
        native_lang: msg.nativeLang,
        thumbnail_data_url: thumbnail,
        source_url: msg.sourceUrl,
        source_title: msg.sourceTitle,
        video_timestamp_sec: msg.videoTimestampSec,
        box: msg.annotation.box,
      };
      await putSavedCard(card);
      const resp: SaveCardResponse = ok(card);
      return resp;
    }

    default: {
      const _exhaustive: never = msg;
      return _exhaustive;
    }
  }
}

const VALID_MESSAGE_KINDS: ReadonlySet<string> = new Set<ContentToBgMessage['kind']>([
  'ANALYZE_IMAGE_URL',
  'ANALYZE_DATA_URL',
  'CAPTURE_VISIBLE_RECT',
  'SAVE_CARD',
  'DELETE_CARD',
  'LIST_CARDS',
  'GET_SETTINGS',
  'SAVE_SETTINGS',
  'MERGE_CARDS',
  'OPEN_DEMO_TAB',
  'TRIGGER_POPUP_SETTINGS_HINT',
  'LIST_HISTORY',
  'GET_HISTORY_SCENE',
  'TOGGLE_HISTORY_STAR',
  'DELETE_HISTORY_SCENE',
  'CLEAR_UNSTARRED_HISTORY',
  'GET_HISTORY_STATS',
]);

function isContentToBgMessage(value: unknown): value is ContentToBgMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    typeof value.kind === 'string' &&
    VALID_MESSAGE_KINDS.has(value.kind)
  );
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (!isContentToBgMessage(message)) {
    return false;
  }
  handleMessage(message, sender)
    .then((result) => sendResponse(result))
    .catch((error: unknown) => {
      sendResponse(
        err({
          kind: 'capture_failed',
          message: error instanceof Error ? error.message : 'Unexpected extension error.',
        }),
      );
    });
  return true;
});
