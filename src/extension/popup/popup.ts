import { formatAnkiTsv, parseExportArchive, serializeExportArchive } from '../../core/export';
import { SAMPLE_SCENE_ANALYSIS } from '../../core/sampleScene';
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
import type { ContentToBgMessage, MergeCardsResponse } from '../messages';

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

let cachedCards: SavedCard[] = [];

function renderDeck(cards: SavedCard[]): void {
  cachedCards = cards;
  getEl('deck-count').textContent = String(cards.length);
  const list = getEl('deck-list');
  list.replaceChildren();

  if (cards.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'deck-empty';
    empty.textContent = 'No saved cards yet. Click "Try Sample Scene" or right-click any image to save words.';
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
    listenBtn.className = 'btn-mini';
    listenBtn.type = 'button';
    listenBtn.textContent = 'Listen';
    listenBtn.addEventListener('click', () => speakWord(card.term));

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-mini';
    delBtn.type = 'button';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      populateLanguageSelect(getEl<HTMLSelectElement>('target-lang'));
  populateLanguageSelect(getEl<HTMLSelectElement>('native-lang'));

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
  applyProviderVisibility();
}

async function openSampleInActiveTab(): Promise<void> {
  if (!isExtensionEnv) {
    window.open('./demo.html?mode=open', '_blank');
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ?? '';
  if (tab?.id && /^https?:\/\//.test(url)) {
    try {
      await chrome.tabs.sendMessage(tab.id, { kind: 'SHOW_SAMPLE_SCENE' });
      window.close();
      return;
    } catch {
      // Content script not injected yet on this tab; fall back to demo.html
    }
  }
  await chrome.tabs.create({ url: chrome.runtime.getURL('demo.html?mode=open') });
  window.close();
}

async function triggerRegionInActiveTab(): Promise<void> {
  if (!isExtensionEnv) {
    showStatus(getEl('deck-status'), 'Load as unpacked Chrome extension to select regions on web tabs.', true);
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
  showStatus(getEl('deck-status'), 'Switch to a regular http(s) webpage first to select a region.', true);
}

async function init(): Promise<void> {
  const tabDeck = getEl('tab-deck');
  const tabSettings = getEl('tab-settings');
  const panelDeck = getEl('panel-deck');
  const panelSettings = getEl('panel-settings');

  const selectTab = (which: 'deck' | 'settings') => {
    const isDeck = which === 'deck';
    tabDeck.classList.toggle('is-active', isDeck);
    tabDeck.setAttribute('aria-selected', String(isDeck));
    tabSettings.classList.toggle('is-active', !isDeck);
    tabSettings.setAttribute('aria-selected', String(!isDeck));
    panelDeck.classList.toggle('is-active', isDeck);
    panelSettings.classList.toggle('is-active', !isDeck);
  };

  tabDeck.addEventListener('click', () => selectTab('deck'));
  tabSettings.addEventListener('click', () => selectTab('settings'));

  getEl('btn-sample').addEventListener('click', () => void openSampleInActiveTab());
  getEl('btn-region').addEventListener('click', () => void triggerRegionInActiveTab());
  getEl('provider').addEventListener('change', applyProviderVisibility);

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
    populateLanguageSelect(getEl<HTMLSelectElement>('target-lang'));
  populateLanguageSelect(getEl<HTMLSelectElement>('native-lang'));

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
      maxItems: DEFAULT_SETTINGS.maxItems,
    });

    if (!candidate.success) {
      showStatus(statusEl, 'Please check all fields before saving.', true);
      return;
    }

    populateLanguageSelect(getEl<HTMLSelectElement>('target-lang'));
  populateLanguageSelect(getEl<HTMLSelectElement>('native-lang'));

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
  } else {
    fillSettingsForm(DEFAULT_SETTINGS);
    renderDeck(PREVIEW_CARDS);
  }
}

void init();
