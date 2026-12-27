import { mergeSavedCards } from '../core/export';
import { selectHistoryEvictionIds, upsertSceneHistoryMeta } from '../core/history';
import {
  CAFE_SCENE_SVG,
  SAMPLE_SCENE_ANALYSIS,
  SAMPLE_SCENE_NATIVE_LANG,
  SAMPLE_SCENE_TARGET_LANG,
} from '../core/sampleScene';
import {
  DEFAULT_SETTINGS,
  ExtensionSettingsSchema,
  SavedCardSchema,
  SceneAnalysisSchema,
  SceneHistoryMetaSchema,
  parseSettingsWithMigration,
  type CefrLevel,
  type ExtensionSettings,
  type SavedCard,
  type SceneAnalysis,
  type SceneHistoryMeta,
} from '../core/schema';
import { blobToDataUrl, createSceneThumbnailBlob } from './imageOps';
import type {
  AnalyzeSuccessPayload,
  HistoryStorageStats,
  SceneHistorySummary,
} from './messages';

const SETTINGS_STORAGE_KEY = 'pinwordSettingsV1';
const SAMPLE_SEEDED_LEGACY_KEY = 'pinwordSampleSeededV1';
const SAMPLE_SEEDED_KEY = 'pinwordSampleSeededV2';
const SAMPLE_HISTORY_HASH = 'sample-cafe-v1';
const SAMPLE_TIMESTAMP = '1970-01-01T00:00:00.000Z';
const DB_NAME = 'PinwordDB';
const DB_VERSION = 2;
const STORE_ANALYSES = 'analyses';
const STORE_CARDS = 'cards';
const STORE_HISTORY = 'history';
const MAX_CACHE_ENTRIES = 50;
const MAX_HISTORY_ENTRIES = 100;

interface CachedAnalysisRecord {
  readonly key: string;
  readonly analysis: SceneAnalysis;
  readonly savedAt: number;
}

interface StoredHistoryRecord {
  readonly imageHash: string;
  readonly meta: SceneHistoryMeta;
  readonly imageBlob: Blob;
  readonly thumbnailBlob: Blob;
  readonly updatedAt: string;
}

function isStoredHistoryRecord(value: unknown): value is StoredHistoryRecord {
  if (typeof value !== 'object' || value === null) return false;
  if (!('imageHash' in value) || typeof value.imageHash !== 'string') return false;
  if (!('meta' in value) || !('imageBlob' in value) || !('thumbnailBlob' in value)) return false;
  return value.imageBlob instanceof Blob && value.thumbnailBlob instanceof Blob;
}

export async function loadSettings(): Promise<ExtensionSettings> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return DEFAULT_SETTINGS;
  }
  const raw = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  const candidate: unknown = raw[SETTINGS_STORAGE_KEY];
  if (!candidate) {
    return DEFAULT_SETTINGS;
  }
  return parseSettingsWithMigration(candidate);
}

export async function saveSettings(settings: ExtensionSettings): Promise<ExtensionSettings> {
  const validated = ExtensionSettingsSchema.parse(settings);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: validated });
  }
  return validated;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ANALYSES)) {
        const analyses = db.createObjectStore(STORE_ANALYSES, { keyPath: 'key' });
        analyses.createIndex('savedAt', 'savedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CARDS)) {
        const cards = db.createObjectStore(STORE_CARDS, { keyPath: 'id' });
        cards.createIndex('created_at', 'created_at', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_HISTORY)) {
        const history = db.createObjectStore(STORE_HISTORY, { keyPath: 'imageHash' });
        history.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function getCachedAnalysis(key: string): Promise<SceneAnalysis | null> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_ANALYSES, 'readonly');
    const record: unknown = await reqToPromise(tx.objectStore(STORE_ANALYSES).get(key));
    if (!record || typeof record !== 'object' || !('analysis' in record)) {
      return null;
    }
    const parsed = SceneAnalysisSchema.safeParse(record.analysis);
    return parsed.success ? parsed.data : null;
  } finally {
    db.close();
  }
}

export async function putCachedAnalysis(key: string, analysis: SceneAnalysis): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_ANALYSES, 'readwrite');
    const store = tx.objectStore(STORE_ANALYSES);
    const entry: CachedAnalysisRecord = {
      key,
      analysis,
      savedAt: Date.now(),
    };
    store.put(entry);

    const all: unknown[] = await reqToPromise(store.getAll());
    if (all.length > MAX_CACHE_ENTRIES) {
      const sorted = all
        .filter(
          (item): item is { key: string; savedAt: number } =>
            typeof item === 'object' &&
            item !== null &&
            'key' in item &&
            typeof item.key === 'string' &&
            'savedAt' in item &&
            typeof item.savedAt === 'number',
        )
        .sort((a, b) => a.savedAt - b.savedAt);
      const toEvict = sorted.slice(0, sorted.length - MAX_CACHE_ENTRIES);
      for (const old of toEvict) {
        store.delete(old.key);
      }
    }
    await txComplete(tx);
  } finally {
    db.close();
  }
}

export async function saveSceneToHistory(input: {
  readonly imageHash: string;
  readonly imageBlob: Blob;
  readonly analysis: SceneAnalysis;
  readonly cefrLevel: CefrLevel;
  readonly targetLang: string;
  readonly nativeLang: string;
  readonly sourceUrl: string;
  readonly sourceTitle: string;
  readonly videoTimestampSec?: number;
}): Promise<boolean> {
  const thumbnailBlob = await createSceneThumbnailBlob(input.imageBlob, 260);
  const nowIso = new Date().toISOString();
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_HISTORY, 'readwrite');
    const store = tx.objectStore(STORE_HISTORY);
    const rawExisting: unknown = await reqToPromise(store.get(input.imageHash));
    const existingMeta =
      isStoredHistoryRecord(rawExisting)
        ? (() => {
            const parsed = SceneHistoryMetaSchema.safeParse(rawExisting.meta);
            return parsed.success ? parsed.data : null;
          })()
        : null;

    const meta = upsertSceneHistoryMeta(existingMeta, {
      imageHash: input.imageHash,
      analysis: input.analysis,
      cefrLevel: input.cefrLevel,
      targetLang: input.targetLang,
      nativeLang: input.nativeLang,
      sourceUrl: input.sourceUrl,
      sourceTitle: input.sourceTitle,
      videoTimestampSec: input.videoTimestampSec,
      nowIso,
    });

    const record: StoredHistoryRecord = {
      imageHash: input.imageHash,
      meta,
      imageBlob: isStoredHistoryRecord(rawExisting) ? rawExisting.imageBlob : input.imageBlob,
      thumbnailBlob: isStoredHistoryRecord(rawExisting) ? rawExisting.thumbnailBlob : thumbnailBlob,
      updatedAt: meta.updatedAt,
    };

    store.put(record);

    const allRows: unknown[] = await reqToPromise(store.getAll());
    const evictionCandidates = allRows.flatMap((row) => {
      if (!isStoredHistoryRecord(row)) return [];
      const parsed = SceneHistoryMetaSchema.safeParse(row.meta);
      if (!parsed.success) return [];
      return [
        {
          imageHash: parsed.data.imageHash,
          updatedAt: parsed.data.updatedAt,
          starred: parsed.data.starred,
        },
      ];
    });
    const toEvict = selectHistoryEvictionIds(evictionCandidates, MAX_HISTORY_ENTRIES);
    for (const evictId of toEvict) {
      store.delete(evictId);
    }
    await txComplete(tx);

    return meta.starred;
  } finally {
    db.close();
  }
}

export async function ensureDefaultSampleInHistory(): Promise<void> {
  let hadLegacySeed = false;
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const flags = await chrome.storage.local.get([SAMPLE_SEEDED_KEY, SAMPLE_SEEDED_LEGACY_KEY]);
    if (flags[SAMPLE_SEEDED_KEY]) {
      return;
    }
    hadLegacySeed = Boolean(flags[SAMPLE_SEEDED_LEGACY_KEY]);
  }

  const db = await openDb();
  try {
    const tx = db.transaction(STORE_HISTORY, 'readwrite');
    const store = tx.objectStore(STORE_HISTORY);
    const existingSample: unknown = await reqToPromise(store.get(SAMPLE_HISTORY_HASH));
    // Seed fresh installs, or upgrade an existing sample in-place (never resurrect if deleted)
    if (!existingSample && !hadLegacySeed || existingSample) {
      const svgBlob = new Blob([CAFE_SCENE_SVG], { type: 'image/svg+xml;charset=utf-8' });
      const meta = upsertSceneHistoryMeta(null, {
        imageHash: SAMPLE_HISTORY_HASH,
        analysis: SAMPLE_SCENE_ANALYSIS,
        cefrLevel: 'B1',
        targetLang: SAMPLE_SCENE_TARGET_LANG,
        nativeLang: SAMPLE_SCENE_NATIVE_LANG,
        sourceUrl: 'pinword://sample-cafe',
        sourceTitle: 'Sample · Specialty Café Counter',
        nowIso: SAMPLE_TIMESTAMP,
      });
      const record: StoredHistoryRecord = {
        imageHash: SAMPLE_HISTORY_HASH,
        meta,
        imageBlob: svgBlob,
        thumbnailBlob: svgBlob,
        updatedAt: meta.updatedAt,
      };
      store.put(record);
    }
    await txComplete(tx);
  } finally {
    db.close();
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [SAMPLE_SEEDED_KEY]: true });
  }
}

export async function listHistorySummaries(): Promise<SceneHistorySummary[]> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_HISTORY, 'readonly');
    const rows: unknown[] = await reqToPromise(tx.objectStore(STORE_HISTORY).getAll());
    const summaries: SceneHistorySummary[] = [];
    for (const row of rows) {
      if (!isStoredHistoryRecord(row)) continue;
      const parsed = SceneHistoryMetaSchema.safeParse(row.meta);
      if (!parsed.success) continue;
      const meta = parsed.data;
      const latestVariant =
        meta.variants[meta.latestVariantKey] ?? Object.values(meta.variants)[0];
      if (!latestVariant) continue;
      const thumbnailDataUrl = await blobToDataUrl(row.thumbnailBlob);
      summaries.push({
        imageHash: meta.imageHash,
        updatedAt: meta.updatedAt,
        sourceUrl: meta.sourceUrl,
        sourceTitle: meta.sourceTitle,
        cefrLevel: latestVariant.cefrLevel,
        targetLang: latestVariant.targetLang,
        nativeLang: latestVariant.nativeLang,
        pinCount: latestVariant.analysis.annotations.length,
        summaryTarget: latestVariant.analysis.scene.summary_target_lang,
        thumbnailDataUrl,
        variantCount: Object.keys(meta.variants).length,
        videoTimestampSec: meta.videoTimestampSec,
      });
    }
    summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return summaries;
  } finally {
    db.close();
  }
}

export async function getHistoryScene(
  imageHash: string,
  variantKey?: string,
): Promise<AnalyzeSuccessPayload | null> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_HISTORY, 'readonly');
    const raw: unknown = await reqToPromise(tx.objectStore(STORE_HISTORY).get(imageHash));
    if (!isStoredHistoryRecord(raw)) return null;
    const parsed = SceneHistoryMetaSchema.safeParse(raw.meta);
    if (!parsed.success) return null;
    const meta = parsed.data;
    const variant =
      (variantKey ? meta.variants[variantKey] : undefined) ??
      meta.variants[meta.latestVariantKey] ??
      Object.values(meta.variants)[0];
    if (!variant) return null;
    const imageDataUrl = await blobToDataUrl(raw.imageBlob);
    return {
      analysis: variant.analysis,
      imageDataUrl,
      cefrLevel: variant.cefrLevel,
      targetLang: variant.targetLang,
      nativeLang: variant.nativeLang,
      sourceUrl: meta.sourceUrl,
      sourceTitle: meta.sourceTitle,
      videoTimestampSec: meta.videoTimestampSec,
      fromCache: true,
      imageHash: meta.imageHash,
    };
  } finally {
    db.close();
  }
}

export async function deleteHistoryScene(imageHash: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_HISTORY, 'readwrite');
    tx.objectStore(STORE_HISTORY).delete(imageHash);
    await txComplete(tx);
  } finally {
    db.close();
  }
}

export async function deleteHistoryScenes(imageHashes: readonly string[]): Promise<number> {
  if (imageHashes.length === 0) return 0;
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_HISTORY, 'readwrite');
    const store = tx.objectStore(STORE_HISTORY);
    for (const hash of imageHashes) {
      store.delete(hash);
    }
    await txComplete(tx);
    return imageHashes.length;
  } finally {
    db.close();
  }
}

export async function getHistoryStats(): Promise<HistoryStorageStats> {
  const db = await openDb();
  let sceneCount = 0;
  try {
    const tx = db.transaction(STORE_HISTORY, 'readonly');
    const rows: unknown[] = await reqToPromise(tx.objectStore(STORE_HISTORY).getAll());
    for (const row of rows) {
      if (!isStoredHistoryRecord(row)) continue;
      if (SceneHistoryMetaSchema.safeParse(row.meta).success) {
        sceneCount += 1;
      }
    }
  } finally {
    db.close();
  }

  let usageBytes: number | undefined;
  try {
    const estimate = await navigator.storage?.estimate();
    if (estimate && typeof estimate.usage === 'number') {
      usageBytes = estimate.usage;
    }
  } catch {
    // Storage estimate unsupported
  }

  return { sceneCount, usageBytes };
}

export async function listSavedCards(): Promise<SavedCard[]> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_CARDS, 'readonly');
    const rows: unknown[] = await reqToPromise(tx.objectStore(STORE_CARDS).getAll());
    const cards: SavedCard[] = [];
    for (const row of rows) {
      const parsed = SavedCardSchema.safeParse(row);
      if (parsed.success) {
        cards.push(parsed.data);
      }
    }
    cards.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return cards;
  } finally {
    db.close();
  }
}

export async function putSavedCard(card: SavedCard): Promise<void> {
  const validated = SavedCardSchema.parse(card);
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_CARDS, 'readwrite');
    tx.objectStore(STORE_CARDS).put(validated);
    await txComplete(tx);
  } finally {
    db.close();
  }
}

export async function deleteSavedCard(cardId: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_CARDS, 'readwrite');
    tx.objectStore(STORE_CARDS).delete(cardId);
    await txComplete(tx);
  } finally {
    db.close();
  }
}

export async function deleteSavedCards(cardIds: readonly string[]): Promise<number> {
  if (cardIds.length === 0) return 0;
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_CARDS, 'readwrite');
    const store = tx.objectStore(STORE_CARDS);
    for (const id of cardIds) {
      store.delete(id);
    }
    await txComplete(tx);
    return cardIds.length;
  } finally {
    db.close();
  }
}

export async function mergeIntoSavedCards(
  incoming: readonly SavedCard[],
): Promise<{ addedCount: number; skippedCount: number; total: number }> {
  const existing = await listSavedCards();
  const result = mergeSavedCards(existing, incoming);
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_CARDS, 'readwrite');
    const store = tx.objectStore(STORE_CARDS);
    for (const card of result.merged) {
      store.put(card);
    }
    await txComplete(tx);
  } finally {
    db.close();
  }
  return {
    addedCount: result.addedCount,
    skippedCount: result.skippedCount,
    total: result.merged.length,
  };
}
