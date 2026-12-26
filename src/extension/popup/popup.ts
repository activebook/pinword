import { formatAnkiTsv, parseExportArchive, serializeExportArchive } from '../../core/export';
import { SAMPLE_SCENE_ANALYSIS, SAMPLE_SCENE_DATA_URL } from '../../core/sampleScene';
import {
  CefrLevelSchema,
  DEFAULT_SETTINGS,
  ExtensionSettingsSchema,
  ProviderKindSchema,
  RevealModeSchema,
  SUPPORTED_LANGUAGES,
  SupportedLanguageSchema,
  type ExtensionSettings,
  type SavedCard,
} from '../../core/schema';
import { createSpeakerIcon, createTrashIcon } from '../icons';
import type {
  AnalyzeSuccessPayload,
  ContentToBgMessage,
  HistoryStorageStats,
  MergeCardsResponse,
  SceneHistorySummary,
} from '../messages';

const isExtensionEnv = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing popup element #${id}`);
  }
  return el as T;
}

const PREVIEW_CARDS: SavedCard[] = SAMPLE_SCENE_ANALYSIS.annotations.slice(0, 3).map((ann, i) => ({
  id: `preview-${i}`,
  created_at: new Date(Date.now() - i * 3600_000).toISOString(),
  term: ann.term,
  lemma: ann.lemma,
  part_of_speech: ann.part_of_speech,
  cefr_level: ann.cefr_level,
  pronunciation_ipa: ann.pronunciation_ipa,
  native_translation: ann.native_translation,
  example_sentence: ann.example_sentence,
  category: ann.category,
  target_lang: 'English',
  native_lang: 'Simplified Chinese',
  thumbnail_data_url: '',
  source_url: 'pinword://sample-cafe',
  source_title: 'Sample Café Counter',
  box: ann.box,
}));

const PREVIEW_HISTORY: SceneHistorySummary[] = [
  {
    imageHash: 'sample-cafe-v1',
    updatedAt: '1970-01-01T00:00:00.000Z',
    sourceUrl: 'pinword://sample-cafe',
    sourceTitle: 'Sample · Specialty Café Counter',
    cefrLevel: 'B1',
    targetLang: 'English',
    nativeLang: 'Simplified Chinese',
    pinCount: SAMPLE_SCENE_ANALYSIS.annotations.length,
    summaryTarget: SAMPLE_SCENE_ANALYSIS.scene.summary_target_lang,
    thumbnailDataUrl: SAMPLE_SCENE_DATA_URL,
    variantCount: 1,
  },
];

async function sendBg<T>(msg: ContentToBgMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function speakWord(term: string): void {
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(term));
  } catch {
    // Unavailable
  }
}

function showStatus(el: HTMLElement, text: string, isError: boolean = false): void {
  el.textContent = text;
  el.hidden = false;
  el.classList.toggle('is-error', isError);
}

function formatHistoryWhen(item: SceneHistorySummary): string {
  if (item.sourceUrl === 'pinword://sample-cafe' || item.updatedAt.startsWith('1970-')) {
    return 'Sample';
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(item.updatedAt)) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatDomain(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    return u.hostname.replace(/^www\./, '');
  } catch {
    return urlStr.slice(0, 24);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

let cachedCards: SavedCard[] = [];
let cachedHistory: SceneHistorySummary[] = [];
let cachedStats: HistoryStorageStats | undefined;
let clearMode = false;
const selectedHistoryIds = new Set<string>();

function syncClearToolbar(): void {
  getEl('history-toolbar-normal').hidden = clearMode;
  getEl('history-toolbar-select').hidden = !clearMode;
  getEl('btn-clear-mode').hidden = cachedHistory.length === 0;

  const delBtn = getEl<HTMLButtonElement>('btn-delete-selected');
  delBtn.textContent = `Delete (${selectedHistoryIds.size})`;
  delBtn.disabled = selectedHistoryIds.size === 0;

  const selectAll = getEl<HTMLInputElement>('checkbox-select-all');
  const allSelected =
    cachedHistory.length > 0 && cachedHistory.every((h) => selectedHistoryIds.has(h.imageHash));
  selectAll.checked = allSelected;
  selectAll.indeterminate = selectedHistoryIds.size > 0 && !allSelected;
}

function renderHistory(items: SceneHistorySummary[], stats?: HistoryStorageStats): void {
  cachedHistory = items;
  if (stats) cachedStats = stats;

  // Prune any stale selections
  const present = new Set(items.map((h) => h.imageHash));
  for (const id of Array.from(selectedHistoryIds)) {
    if (!present.has(id)) selectedHistoryIds.delete(id);
  }
  if (items.length === 0) clearMode = false;

  getEl('history-count').textContent = String(items.length);
  const statsText =
    cachedStats?.usageBytes !== undefined
      ? `${cachedStats.sceneCount} scene(s) · ${formatBytes(cachedStats.usageBytes)}`
      : `${items.length} scene(s)`;
  getEl('history-stats').textContent = statsText;

  syncClearToolbar();

  const list = getEl('history-list');
  list.replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'deck-empty';
    empty.textContent = 'Scanned scenes appear here so you can reopen and quiz them anytime.';
    list.append(empty);
    return;
  }

  for (const item of items) {
    const isSelected = selectedHistoryIds.has(item.imageHash);
    const row = document.createElement('div');
    row.className = clearMode && isSelected ? 'history-row is-selected' : 'history-row';
    row.title = clearMode ? 'Toggle selection' : 'Click to open scene';

    if (clearMode) {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'row-checkbox';
      cb.checked = isSelected;
      cb.setAttribute('aria-label', `Select ${item.sourceTitle || item.imageHash}`);
      cb.addEventListener('click', (event) => {
        event.stopPropagation();
        if (cb.checked) selectedHistoryIds.add(item.imageHash);
        else selectedHistoryIds.delete(item.imageHash);
        row.classList.toggle('is-selected', cb.checked);
        syncClearToolbar();
      });
      row.append(cb);
    }

    const img = document.createElement('img');
    img.className = 'history-thumb';
    img.src = item.thumbnailDataUrl;
    img.alt = '';

    const content = document.createElement('div');
    content.className = 'card-content';

    const head = document.createElement('div');
    head.className = 'card-head';
    const title = document.createElement('span');
    title.className = 'card-term';
    title.textContent = item.sourceTitle ? item.sourceTitle.slice(0, 28) : formatDomain(item.sourceUrl);
    const badge = document.createElement('span');
    badge.className = 'card-cefr';
    badge.textContent = item.cefrLevel;
    head.append(title, badge);

    const summary = document.createElement('div');
    summary.className = 'history-summary';
    summary.textContent = item.summaryTarget;

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    const when = formatHistoryWhen(item);
    const variantsNote = item.variantCount > 1 ? ` · ${item.variantCount} lvls` : '';
    const domainPart = when === 'Sample' ? 'Built-in sample' : formatDomain(item.sourceUrl);
    meta.textContent = `${domainPart} · ${item.pinCount} pins${variantsNote} · ${when}`;

    content.append(head, summary, meta);
    row.append(img, content);

    if (!clearMode) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-icon is-danger';
      delBtn.title = 'Delete scene';
      delBtn.setAttribute('aria-label', 'Delete scene');
      delBtn.append(createTrashIcon(14));
      delBtn.addEventListener('click', async (event) => {
        event.stopPropagation();
        if (!isExtensionEnv) {
          renderHistory(cachedHistory.filter((h) => h.imageHash !== item.imageHash));
          return;
        }
        await sendBg({ kind: 'DELETE_HISTORY_SCENE', imageHash: item.imageHash });
        await refreshHistory();
      });
      row.append(delBtn);
    }

    row.addEventListener('click', () => {
      if (clearMode) {
        if (selectedHistoryIds.has(item.imageHash)) selectedHistoryIds.delete(item.imageHash);
        else selectedHistoryIds.add(item.imageHash);
        renderHistory(cachedHistory);
      } else {
        void openHistoryScene(item.imageHash);
      }
    });
    list.append(row);
  }
}

async function refreshHistory(): Promise<void> {
  if (!isExtensionEnv) {
    renderHistory(PREVIEW_HISTORY);
    return;
  }
  const [items, stats] = await Promise.all([
    sendBg<SceneHistorySummary[]>({ kind: 'LIST_HISTORY' }),
    sendBg<HistoryStorageStats>({ kind: 'GET_HISTORY_STATS' }),
  ]);
  renderHistory(items, stats);
}

async function openHistoryScene(imageHash: string): Promise<void> {
  if (!isExtensionEnv) {
    window.open(`./viewer.html?history=${encodeURIComponent(imageHash)}`, '_blank');
    return;
  }
  const payload = await sendBg<AnalyzeSuccessPayload | null>({
    kind: 'GET_HISTORY_SCENE',
    imageHash,
  });
  if (!payload) {
    showStatus(getEl('history-status'), 'Scene is no longer in local history.', true);
    await refreshHistory();
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id && /^https?:\/\//.test(tab.url ?? '')) {
    try {
      await chrome.tabs.sendMessage(tab.id, { kind: 'SHOW_HISTORY_SCENE', payload });
      window.close();
      return;
    } catch {
      // Restricted or non-injected tab; open minimal viewer tab
    }
  }
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`viewer.html?history=${encodeURIComponent(imageHash)}`),
  });
  window.close();
}

function renderDeck(cards: SavedCard[]): void {
  cachedCards = cards;
  getEl('deck-count').textContent = String(cards.length);
  const list = getEl('deck-list');
  list.replaceChildren();

  if (cards.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'deck-empty';
    empty.textContent = 'No saved cards yet. Open a scene from History or right-click any image to save words.';
    list.append(empty);
    return;
  }

  for (const card of cards) {
    const row = document.createElement('div');
    row.className = 'card-row';

    if (card.thumbnail_data_url) {
      const img = document.createElement('img');
      img.className = 'card-thumb';
      img.src = card.thumbnail_data_url;
      img.alt = card.term;
      row.append(img);
    }

    const content = document.createElement('div');
    content.className = 'card-content';

    const head = document.createElement('div');
    head.className = 'card-head';
    const term = document.createElement('span');
    term.className = 'card-term';
    term.textContent = card.term;
    const badge = document.createElement('span');
    badge.className = 'card-cefr';
    badge.textContent = card.cefr_level;
    head.append(term, badge);

    const trans = document.createElement('div');
    trans.className = 'card-trans';
    trans.textContent = card.native_translation;

    const ex = document.createElement('div');
    ex.className = 'card-example';
    ex.textContent = card.example_sentence;

    content.append(head, trans, ex);

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const listenBtn = document.createElement('button');
    listenBtn.className = 'btn-icon';
    listenBtn.type = 'button';
    listenBtn.title = 'Listen';
    listenBtn.setAttribute('aria-label', `Listen to ${card.term}`);
    listenBtn.append(createSpeakerIcon(14));
    listenBtn.addEventListener('click', () => speakWord(card.term));

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-icon is-danger';
    delBtn.type = 'button';
    delBtn.title = 'Delete card';
    delBtn.setAttribute('aria-label', `Delete ${card.term}`);
    delBtn.append(createTrashIcon(14));
    delBtn.addEventListener('click', async () => {
      if (isExtensionEnv) {
        await sendBg({ kind: 'DELETE_CARD', cardId: card.id });
        renderDeck(await sendBg<SavedCard[]>({ kind: 'LIST_CARDS' }));
      } else {
        renderDeck(cachedCards.filter((c) => c.id !== card.id));
      }
    });

    actions.append(listenBtn, delBtn);
    row.append(content, actions);
    list.append(row);
  }
}

function applyProviderVisibility(): void {
  const providerEl = getEl<HTMLSelectElement>('provider');
  const isGemini = providerEl.value === 'gemini';
  getEl('gemini-fields').hidden = !isGemini;
  getEl('openai-fields').hidden = isGemini;
}

function populateLanguageSelect(select: HTMLSelectElement): void {
  select.replaceChildren();
  for (const lang of SUPPORTED_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = lang;
    opt.textContent = lang;
    select.append(opt);
  }
}

function fillSettingsForm(settings: ExtensionSettings): void {
  getEl<HTMLSelectElement>('provider').value = settings.provider;
  getEl<HTMLInputElement>('gemini-api-key').value = settings.geminiApiKey;
  getEl<HTMLInputElement>('gemini-base').value = settings.geminiBaseUrl;
  getEl<HTMLInputElement>('gemini-model').value = settings.geminiModel;
  getEl<HTMLInputElement>('openai-api-key').value = settings.openaiApiKey;
  getEl<HTMLInputElement>('openai-base').value = settings.openaiBaseUrl;
  getEl<HTMLInputElement>('openai-model').value = settings.openaiModel;
  getEl<HTMLSelectElement>('target-lang').value = settings.targetLang;
  getEl<HTMLSelectElement>('native-lang').value = settings.nativeLang;
  getEl<HTMLSelectElement>('cefr-level').value = settings.cefrLevel;
  getEl<HTMLSelectElement>('reveal-mode').value = settings.revealMode;
  getEl<HTMLInputElement>('yt-btn-enabled').checked = settings.youtubeButtonEnabled;
  getEl<HTMLInputElement>('save-history-enabled').checked = settings.saveHistory;
  applyProviderVisibility();
}

async function triggerRegionInActiveTab(): Promise<void> {
  if (!isExtensionEnv) {
    showStatus(getEl('history-status'), 'Load as unpacked Chrome extension to select regions on web tabs.', true);
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id && /^https?:\/\//.test(tab.url ?? '')) {
    try {
      await chrome.tabs.sendMessage(tab.id, { kind: 'START_REGION_SELECT' });
      window.close();
      return;
    } catch {
      // Fall through to status hint
    }
  }
  showStatus(getEl('history-status'), 'Switch to a regular http(s) webpage first to select a region.', true);
}

async function init(): Promise<void> {
  const tabHistory = getEl('tab-history');
  const tabDeck = getEl('tab-deck');
  const tabSettings = getEl('tab-settings');
  const panelHistory = getEl('panel-history');
  const panelDeck = getEl('panel-deck');
  const panelSettings = getEl('panel-settings');

  const selectTab = (which: 'history' | 'deck' | 'settings') => {
    const map = [
      { key: 'history', tab: tabHistory, panel: panelHistory },
      { key: 'deck', tab: tabDeck, panel: panelDeck },
      { key: 'settings', tab: tabSettings, panel: panelSettings },
    ] as const;
    for (const entry of map) {
      const active = entry.key === which;
      entry.tab.classList.toggle('is-active', active);
      entry.tab.setAttribute('aria-selected', String(active));
      entry.panel.classList.toggle('is-active', active);
    }
  };

  tabHistory.addEventListener('click', () => selectTab('history'));
  tabDeck.addEventListener('click', () => selectTab('deck'));
  tabSettings.addEventListener('click', () => selectTab('settings'));

  getEl('btn-region').addEventListener('click', () => void triggerRegionInActiveTab());
  getEl('provider').addEventListener('change', applyProviderVisibility);

  // History multi-select Clear mode
  getEl('btn-clear-mode').addEventListener('click', () => {
    clearMode = true;
    selectedHistoryIds.clear();
    getEl('history-status').hidden = true;
    renderHistory(cachedHistory);
  });

  getEl('btn-cancel-clear').addEventListener('click', () => {
    clearMode = false;
    selectedHistoryIds.clear();
    renderHistory(cachedHistory);
  });

  getEl('checkbox-select-all').addEventListener('change', (event) => {
    const checked = event.target instanceof HTMLInputElement && event.target.checked;
    selectedHistoryIds.clear();
    if (checked) {
      for (const h of cachedHistory) selectedHistoryIds.add(h.imageHash);
    }
    renderHistory(cachedHistory);
  });

  getEl('btn-delete-selected').addEventListener('click', async () => {
    const ids = Array.from(selectedHistoryIds);
    if (ids.length === 0) return;
    if (!isExtensionEnv) {
      const idSet = new Set(ids);
      clearMode = false;
      selectedHistoryIds.clear();
      renderHistory(cachedHistory.filter((h) => !idSet.has(h.imageHash)));
      showStatus(getEl('history-status'), `Deleted ${ids.length} scene(s).`);
      return;
    }
    const removed = await sendBg<number>({ kind: 'DELETE_HISTORY_SCENES', imageHashes: ids });
    clearMode = false;
    selectedHistoryIds.clear();
    await refreshHistory();
    showStatus(getEl('history-status'), `Deleted ${removed} scene(s).`);
  });

  const bindKeyToggle = (inputId: string, btnId: string) => {
    getEl(btnId).addEventListener('click', () => {
      const input = getEl<HTMLInputElement>(inputId);
      const hidden = input.type === 'password';
      input.type = hidden ? 'text' : 'password';
      getEl(btnId).textContent = hidden ? 'Hide' : 'Show';
    });
  };
  bindKeyToggle('gemini-api-key', 'btn-toggle-gemini-key');
  bindKeyToggle('openai-api-key', 'btn-toggle-openai-key');

  getEl('btn-export-json').addEventListener('click', () => {
    const json = serializeExportArchive(cachedCards);
    downloadTextFile(`pinword-deck-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json');
    showStatus(getEl('deck-status'), `Exported ${cachedCards.length} cards to JSON.`);
  });

  getEl('btn-export-anki').addEventListener('click', () => {
    const tsv = formatAnkiTsv(cachedCards);
    downloadTextFile(`pinword-anki-${new Date().toISOString().slice(0, 10)}.tsv`, tsv, 'text/tab-separated-values');
    showStatus(getEl('deck-status'), `Exported ${cachedCards.length} cards as Anki TSV.`);
  });

  const fileInput = getEl<HTMLInputElement>('input-import-file');
  getEl('btn-import-json').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = parseExportArchive(text);
    if (parsed.kind === 'err') {
      showStatus(getEl('deck-status'), parsed.error, true);
      return;
    }
    if (isExtensionEnv) {
      const merged = await sendBg<MergeCardsResponse>({ kind: 'MERGE_CARDS', cards: parsed.value.cards });
      renderDeck(await sendBg<SavedCard[]>({ kind: 'LIST_CARDS' }));
      showStatus(
        getEl('deck-status'),
        `Imported ${merged.addedCount} new card(s), skipped ${merged.skippedCount} duplicate(s).`,
      );
    }
  });

  getEl<HTMLFormElement>('settings-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const statusEl = getEl('settings-status');
    const candidate = ExtensionSettingsSchema.safeParse({
      provider: ProviderKindSchema.parse(getEl<HTMLSelectElement>('provider').value),
      geminiApiKey: getEl<HTMLInputElement>('gemini-api-key').value.trim(),
      geminiBaseUrl: getEl<HTMLInputElement>('gemini-base').value.trim() || DEFAULT_SETTINGS.geminiBaseUrl,
      geminiModel: getEl<HTMLInputElement>('gemini-model').value.trim() || DEFAULT_SETTINGS.geminiModel,
      openaiApiKey: getEl<HTMLInputElement>('openai-api-key').value.trim(),
      openaiBaseUrl: getEl<HTMLInputElement>('openai-base').value.trim() || DEFAULT_SETTINGS.openaiBaseUrl,
      openaiModel: getEl<HTMLInputElement>('openai-model').value.trim() || DEFAULT_SETTINGS.openaiModel,
      targetLang: SupportedLanguageSchema.parse(getEl<HTMLSelectElement>('target-lang').value),
      nativeLang: SupportedLanguageSchema.parse(getEl<HTMLSelectElement>('native-lang').value),
      cefrLevel: CefrLevelSchema.parse(getEl<HTMLSelectElement>('cefr-level').value),
      revealMode: RevealModeSchema.parse(getEl<HTMLSelectElement>('reveal-mode').value),
      youtubeButtonEnabled: getEl<HTMLInputElement>('yt-btn-enabled').checked,
      saveHistory: getEl<HTMLInputElement>('save-history-enabled').checked,
      maxItems: DEFAULT_SETTINGS.maxItems,
    });

    if (!candidate.success) {
      showStatus(statusEl, 'Please check all fields before saving.', true);
      return;
    }

    if (isExtensionEnv) {
      await sendBg({ kind: 'SAVE_SETTINGS', settings: candidate.data });
    }
    showStatus(statusEl, 'Settings saved locally.');
  });

  populateLanguageSelect(getEl<HTMLSelectElement>('target-lang'));
  populateLanguageSelect(getEl<HTMLSelectElement>('native-lang'));

  if (isExtensionEnv) {
    const [settings, cards] = await Promise.all([
      sendBg<ExtensionSettings>({ kind: 'GET_SETTINGS' }),
      sendBg<SavedCard[]>({ kind: 'LIST_CARDS' }),
    ]);
    fillSettingsForm(settings);
    renderDeck(cards);
    await refreshHistory();
  } else {
    fillSettingsForm(DEFAULT_SETTINGS);
    renderDeck(PREVIEW_CARDS);
    renderHistory(PREVIEW_HISTORY);
  }
}

void init();
