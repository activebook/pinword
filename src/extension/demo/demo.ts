import { SAMPLE_SCENE_ANALYSIS, SAMPLE_SCENE_DATA_URL } from '../../core/sampleScene';
import type { CefrLevel, SceneAnnotation } from '../../core/schema';
import { PinwordOverlay } from '../content/overlay';
import type { AnalyzeSuccessPayload } from '../messages';

const overlay = new PinwordOverlay();

const photo = document.getElementById('sample-photo');
if (photo instanceof HTMLImageElement) {
  photo.src = SAMPLE_SCENE_DATA_URL;
}

const samplePayload: AnalyzeSuccessPayload = {
  analysis: SAMPLE_SCENE_ANALYSIS,
  imageDataUrl: SAMPLE_SCENE_DATA_URL,
  cefrLevel: 'B1',
  targetLang: 'English',
  nativeLang: 'Simplified Chinese',
  sourceUrl: 'pinword://sample-cafe',
  sourceTitle: 'Sample Specialty Café Counter',
  fromCache: true,
};

let activePayload = samplePayload;

function openModal(initialQuiz: boolean): void {
  overlay.openLightbox(
    activePayload,
    {
      onChangeLevel: (level: CefrLevel) => {
        activePayload = { ...activePayload, cefrLevel: level };
        openModal(initialQuiz);
      },
      onSaveCard: async (annotation: SceneAnnotation, payload: AnalyzeSuccessPayload) => {
        if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
          const resp = (await chrome.runtime.sendMessage({
            kind: 'SAVE_CARD',
            annotation,
            imageDataUrl: payload.imageDataUrl,
            targetLang: payload.targetLang,
            nativeLang: payload.nativeLang,
            sourceUrl: payload.sourceUrl,
            sourceTitle: payload.sourceTitle,
          })) as { kind: string };
          return resp.kind === 'ok';
        }
        return true;
      },
      onToggleStar: async (imageHash: string) => {
        if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
          return (await chrome.runtime.sendMessage({
            kind: 'TOGGLE_HISTORY_STAR',
            imageHash,
          })) as boolean | null;
        }
        return null;
      },
      onClose: () => {},
    },
    initialQuiz,
  );
}

document.getElementById('btn-open')?.addEventListener('click', () => openModal(false));
document.getElementById('btn-quiz')?.addEventListener('click', () => openModal(true));
document.getElementById('btn-pill')?.addEventListener('click', () => {
  overlay.showReadyPill(activePayload, () => openModal(false));
});

const params = new URLSearchParams(window.location.search);
const historyHash = params.get('history');
const mode = params.get('mode');

if (historyHash && typeof chrome !== 'undefined' && chrome.runtime?.id) {
  void (async () => {
    const payload = (await chrome.runtime.sendMessage({
      kind: 'GET_HISTORY_SCENE',
      imageHash: historyHash,
    })) as AnalyzeSuccessPayload | null;
    if (payload) {
      activePayload = payload;
      openModal(false);
    }
  })();
} else if (mode === 'open') {
  openModal(false);
} else if (mode === 'quiz') {
  openModal(true);
}
