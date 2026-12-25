import { mergeSavedCards } from '../core/export';
import {
  DEFAULT_SETTINGS,
  ExtensionSettingsSchema,
  SavedCardSchema,
  SceneAnalysisSchema,
  type ExtensionSettings,
  type SavedCard,
  type SceneAnalysis,
} from '../core/schema';

const SETTINGS_STORAGE_KEY = 'sceneLexSettingsV1';
const DB_NAME = 'SceneLexDB';
const DB_VERSION = 1;
const STORE_ANALYSES = 'analyses';
const STORE_CARDS = 'cards';
const MAX_CACHE_ENTRIES = 50;

interface CachedAnalysisRecord {
  readonly key: string;
  readonly analysis: SceneAnalysis;
  readonly savedAt: number;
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
  const parsed = ExtensionSettingsSchema.safeParse(candidate);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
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
    await reqToPromise(store.put(entry));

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
        await reqToPromise(store.delete(old.key));
      }
    }
  } finally {
    db.close();
  }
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
    await reqToPromise(tx.objectStore(STORE_CARDS).put(validated));
  } finally {
    db.close();
  }
}

export async function deleteSavedCard(cardId: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_CARDS, 'readwrite');
    await reqToPromise(tx.objectStore(STORE_CARDS).delete(cardId));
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
      await reqToPromise(store.put(card));
    }
  } finally {
    db.close();
  }
  return {
    addedCount: result.addedCount,
    skippedCount: result.skippedCount,
    total: result.merged.length,
  };
}
