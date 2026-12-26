import type { CefrLevel, ExtensionSettings, SceneAnnotation } from '../../core/schema';
import { PinwordOverlay } from '../content/overlay';
import type { AnalyzeSuccessPayload } from '../messages';
import { resolveTheme } from '../theme';

const overlay = new PinwordOverlay();
const historyHash = new URLSearchParams(window.location.search).get('history');

if (historyHash && typeof chrome !== 'undefined' && chrome.runtime?.id) {
  void (async () => {
    const [settings, payload] = await Promise.all([
      chrome.runtime.sendMessage({ kind: 'GET_SETTINGS' }) as Promise<ExtensionSettings>,
      chrome.runtime.sendMessage({
        kind: 'GET_HISTORY_SCENE',
        imageHash: historyHash,
      }) as Promise<AnalyzeSuccessPayload | null>,
    ]);
    overlay.setTheme(resolveTheme(settings.theme));
    if (!payload) {
      window.close();
      return;
    }
    let activePayload = payload;
    const open = () => {
      overlay.openLightbox(activePayload, {
        onChangeLevel: (level: CefrLevel) => {
          activePayload = { ...activePayload, cefrLevel: level };
          open();
        },
        onSaveCard: async (annotation: SceneAnnotation, p: AnalyzeSuccessPayload) => {
          const resp = (await chrome.runtime.sendMessage({
            kind: 'SAVE_CARD',
            annotation,
            imageDataUrl: p.imageDataUrl,
            targetLang: p.targetLang,
            nativeLang: p.nativeLang,
            sourceUrl: p.sourceUrl,
            sourceTitle: p.sourceTitle,
          })) as { kind: string };
          return resp.kind === 'ok';
        },
        onClose: () => {
          window.close();
        },
      });
    };
    open();
  })();
} else {
  window.close();
}
