import {
  solveSurroundingCallouts,
  type PixelRect,
  type SurroundingCallout,
} from '../../core/geometry';
import {
  CefrLevelSchema,
  type AppError,
  type CefrLevel,
  type SceneAnnotation,
} from '../../core/schema';
import {
  createBookmarkIcon,
  createChevronIcon,
  createCloseIcon,
  createQuizIcon,
  createSpeakerIcon,
} from '../icons';
import type { AnalyzeSuccessPayload } from '../messages';
import overlayStyles from './overlay.css?inline';

export interface LightboxCallbacks {
  readonly onChangeLevel: (level: CefrLevel) => void;
  readonly onSaveCard: (annotation: SceneAnnotation, payload: AnalyzeSuccessPayload) => Promise<string | null>;
  readonly onRemoveCard: (cardId: string) => Promise<boolean>;
  readonly onClose: () => void;
}

export interface ErrorPillCallbacks {
  readonly onRetry?: () => void;
  readonly onOpenSample: () => void;
  readonly onDismiss: () => void;
}

interface CanvasRefs {
  readonly summaryBtn: HTMLButtonElement;
  readonly inlineBrief: HTMLDivElement;
  readonly quizBtn: HTMLButtonElement;
  readonly diagram: HTMLDivElement;
  readonly imageFrame: HTMLDivElement;
  readonly stageImg: HTMLImageElement;
  readonly svgLayer: SVGSVGElement;
  readonly bboxHighlight: HTMLDivElement;
  readonly dotsLayer: HTMLDivElement;
  readonly railsLayer: HTMLDivElement;
  readonly tray: HTMLDivElement;
  readonly dockMain: HTMLDivElement;
  readonly saveBtn: HTMLButtonElement;
  readonly stepCount: HTMLSpanElement;
  readonly dotMap: Map<string, HTMLButtonElement>;
  readonly calloutMap: Map<string, HTMLDivElement>;
  readonly calloutTextMap: Map<string, HTMLSpanElement>;
  readonly overflowCalloutIds: Set<string>;
  readonly lineGroupMap: Map<string, SVGGElement>;
  readonly trayCalloutMap: Map<string, HTMLDivElement>;
  readonly trayTextMap: Map<string, HTMLSpanElement>;
  calloutData: SurroundingCallout[];
}

const HOST_ID = 'pinword-shadow-host';

function formatTimestamp(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const SPEECH_LANG_MAP: Readonly<Record<string, string>> = {
  English: 'en-US',
  'Simplified Chinese': 'zh-CN',
  'Traditional Chinese': 'zh-TW',
  Japanese: 'ja-JP',
  Korean: 'ko-KR',
  Spanish: 'es-ES',
  French: 'fr-FR',
  German: 'de-DE',
  Italian: 'it-IT',
  Portuguese: 'pt-PT',
};

function speakText(text: string, lang?: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const mapped = lang ? SPEECH_LANG_MAP[lang] : undefined;
    if (mapped) utter.lang = mapped;
    utter.rate = 0.94;
    window.speechSynthesis.speak(utter);
  } catch {
    // Speech synthesis unavailable in headless or restricted contexts
  }
}

function computeCenteredImageRect(
  stageWidth: number,
  stageHeight: number,
  naturalWidth: number,
  naturalHeight: number,
  layoutModeHint: 'rails' | 'tray',
): PixelRect {
  const aspect = naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 4 / 3;
  const maxW =
    layoutModeHint === 'rails'
      ? Math.max(200, Math.min(stageWidth * 0.52, stageWidth - 360))
      : Math.max(200, stageWidth - 28);
  const maxH = Math.max(160, stageHeight - 16);

  let width = maxW;
  let height = width / aspect;
  if (height > maxH) {
    height = maxH;
    width = height * aspect;
  }

  const left = Math.round((stageWidth - width) / 2);
  const top = Math.round((stageHeight - height) / 2);
  return { left, top, width: Math.round(width), height: Math.round(height) };
}

function appendHighlightedExample(container: HTMLElement, sentence: string, term: string, lemma: string): void {
  const candidates = [term.trim(), lemma.trim()].filter((s) => s.length >= 2);
  if (candidates.length === 0) {
    container.textContent = sentence;
    return;
  }
  const escaped = candidates.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = sentence.split(regex);
  parts.forEach((part, idx) => {
    if (!part) return;
    if (idx % 2 === 1) {
      const mark = document.createElement('mark');
      mark.className = 'sl-mark';
      mark.textContent = part;
      container.append(mark);
    } else {
      container.append(document.createTextNode(part));
    }
  });
}

export class PinwordOverlay {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private layerRoot: HTMLDivElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private keyHandler: ((event: KeyboardEvent) => void) | null = null;

  private activePayload: AnalyzeSuccessPayload | null = null;
  private refs: CanvasRefs | null = null;
  private activeIndex = 0;
  private quizMode = false;
  private briefOpen = false;
  private revealedIds = new Set<string>();
  private savedCardIds = new Map<string, string>();
  private savingInFlight = false;
  private currentTheme: 'dark' | 'light' = 'dark';
  private currentCallbacks: LightboxCallbacks | null = null;

  setTheme(theme: 'dark' | 'light'): void {
    this.currentTheme = theme;
    if (this.layerRoot) {
      this.layerRoot.dataset.theme = theme;
    }
  }

  private ensureRoot(): HTMLDivElement {
    if (this.host && this.shadow && this.layerRoot && this.host.isConnected) {
      this.layerRoot.dataset.theme = this.currentTheme;
      return this.layerRoot;
    }

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'position:fixed;z-index:2147483647;inset:0;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = overlayStyles;

    const layer = document.createElement('div');
    layer.className = 'sl-root';
    layer.dataset.theme = this.currentTheme;

    shadow.append(style, layer);
    document.documentElement.append(host);

    this.host = host;
    this.shadow = shadow;
    this.layerRoot = layer;
    return layer;
  }

  private clearLayer(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler, true);
      this.keyHandler = null;
    }
    this.refs = null;
    if (this.layerRoot) {
      this.layerRoot.replaceChildren();
    }
  }

  dismiss(): void {
    const callbacks = this.currentCallbacks;
    this.clearLayer();
    this.activePayload = null;
    this.currentCallbacks = null;
    this.host?.remove();
    this.host = null;
    this.shadow = null;
    this.layerRoot = null;
    callbacks?.onClose();
  }

  showProcessingPill(opts: {
    thumbnailUrl?: string;
    label: string;
    sublabel: string;
    onCancel: () => void;
  }): void {
    this.clearLayer();
    const root = this.ensureRoot();

    const pill = document.createElement('div');
    pill.className = 'sl-pill';

    if (opts.thumbnailUrl) {
      const img = document.createElement('img');
      img.className = 'sl-pill-thumb';
      img.src = opts.thumbnailUrl;
      img.alt = '';
      pill.append(img);
    }

    const body = document.createElement('div');
    body.className = 'sl-pill-body';

    const title = document.createElement('div');
    title.className = 'sl-pill-title';
    const spinner = document.createElement('span');
    spinner.className = 'sl-spinner';
    title.append(spinner, document.createTextNode(opts.label));

    const sub = document.createElement('div');
    sub.className = 'sl-pill-sub';
    sub.textContent = opts.sublabel;

    body.append(title, sub);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'sl-icon-close';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Cancel');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      opts.onCancel();
      this.dismiss();
    });

    pill.append(body, closeBtn);
    root.append(pill);
  }

  showReadyPill(
    payload: AnalyzeSuccessPayload,
    onOpen: () => void,
    onDismiss?: () => void,
  ): void {
    this.clearLayer();
    const root = this.ensureRoot();

    const pill = document.createElement('div');
    pill.className = 'sl-pill is-ready';

    const img = document.createElement('img');
    img.className = 'sl-pill-thumb';
    img.src = payload.imageDataUrl;
    img.alt = '';

    const body = document.createElement('div');
    body.className = 'sl-pill-body';

    const title = document.createElement('div');
    title.className = 'sl-pill-title';
    const dot = document.createElement('span');
    dot.className = 'sl-dot-ready';
    title.append(dot, document.createTextNode(`${payload.analysis.annotations.length} words ready`));

    const sub = document.createElement('div');
    sub.className = 'sl-pill-sub';
    sub.textContent = payload.analysis.scene.summary_target_lang;

    const actions = document.createElement('div');
    actions.className = 'sl-pill-actions';
    const openBtn = document.createElement('button');
    openBtn.className = 'sl-btn-xs is-amber';
    openBtn.type = 'button';
    openBtn.textContent = 'Open scene';
    openBtn.addEventListener('click', () => onOpen());
    actions.append(openBtn);

    body.append(title, sub, actions);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'sl-icon-close';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Dismiss');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      onDismiss?.();
      this.dismiss();
    });

    pill.append(img, body, closeBtn);
    root.append(pill);
  }

  showErrorPill(error: AppError, callbacks: ErrorPillCallbacks, thumbnailUrl?: string): void {
    this.clearLayer();
    const root = this.ensureRoot();

    const pill = document.createElement('div');
    pill.className = 'sl-pill is-error';

    if (thumbnailUrl) {
      const img = document.createElement('img');
      img.className = 'sl-pill-thumb';
      img.src = thumbnailUrl;
      img.alt = '';
      pill.append(img);
    }

    const body = document.createElement('div');
    body.className = 'sl-pill-body';

    const title = document.createElement('div');
    title.className = 'sl-pill-title';
    title.textContent =
      error.kind === 'missing_key'
        ? 'API key required'
        : error.kind === 'drm_protected'
          ? 'Protected video frame'
          : error.kind === 'rate_limited'
            ? 'Rate limit reached'
            : 'Could not scan scene';

    const sub = document.createElement('div');
    sub.className = 'sl-pill-sub';
    sub.textContent = error.message;

    const actions = document.createElement('div');
    actions.className = 'sl-pill-actions';

    if (error.kind === 'missing_key') {
      const sampleBtn = document.createElement('button');
      sampleBtn.className = 'sl-btn-xs is-primary';
      sampleBtn.type = 'button';
      sampleBtn.textContent = 'Try sample scene';
      sampleBtn.addEventListener('click', () => callbacks.onOpenSample());
      actions.append(sampleBtn);
    } else if (
      callbacks.onRetry &&
      (error.kind === 'rate_limited' || error.kind === 'network' || error.kind === 'invalid_response')
    ) {
      const retryBtn = document.createElement('button');
      retryBtn.className = 'sl-btn-xs is-primary';
      retryBtn.type = 'button';
      retryBtn.textContent = 'Retry';
      retryBtn.addEventListener('click', () => callbacks.onRetry?.());
      actions.append(retryBtn);
    }

    body.append(title, sub);
    if (actions.childNodes.length > 0) {
      body.append(actions);
    }

    const closeBtn = document.createElement('button');
    closeBtn.className = 'sl-icon-close';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Dismiss');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      callbacks.onDismiss();
      this.dismiss();
    });

    pill.append(body, closeBtn);
    root.append(pill);
  }

  openLightbox(
    payload: AnalyzeSuccessPayload,
    callbacks: LightboxCallbacks,
    initialQuizMode: boolean = false,
    initialSavedCardIds?: ReadonlyMap<string, string>,
  ): void {
    this.clearLayer();
    this.activePayload = payload;
    this.activeIndex = 0;
    this.quizMode = initialQuizMode;
    this.briefOpen = false;
    this.revealedIds.clear();
    this.savedCardIds = new Map(initialSavedCardIds);
    this.savingInFlight = false;
    this.currentCallbacks = callbacks;

    this.mountCanvasOnce();

    this.keyHandler = (event: KeyboardEvent) => {
      if (!this.activePayload) return;
      const total = this.activePayload.analysis.annotations.length;
      if (total === 0) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.dismiss();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        this.selectPin((this.activeIndex + 1) % total);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        this.selectPin((this.activeIndex - 1 + total) % total);
      } else if (event.key === 'q' || event.key === 'Q') {
        if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        event.stopPropagation();
        this.toggleQuizMode();
      } else if (event.key === 's' || event.key === 'S') {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        event.stopPropagation();
        void this.toggleSaveActivePin();
      } else if (event.key === ' ') {
        if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLSelectElement) return;
        event.preventDefault();
        event.stopPropagation();
        const active = this.activePayload.analysis.annotations[this.activeIndex];
        if (active && (!this.quizMode || this.revealedIds.has(active.id))) {
          speakText(active.term, this.activePayload.targetLang);
        }
      }
    };
    window.addEventListener('keydown', this.keyHandler, true);
  }

  private selectPin(index: number, revealIfQuiz: boolean = false): void {
    if (!this.activePayload) return;
    const next = this.activePayload.analysis.annotations[index];
    if (!next) return;

    const changed = index !== this.activeIndex;
    this.activeIndex = index;
    if (revealIfQuiz && this.quizMode && !this.revealedIds.has(next.id)) {
      this.revealedIds.add(next.id);
      this.syncAllState();
      return;
    }
    if (changed) {
      this.syncAllState();
    }
  }

  private toggleQuizMode(): void {
    this.quizMode = !this.quizMode;
    this.revealedIds.clear();
    this.syncAllState();
  }

  private handlePinClick(index: number): void {
    if (!this.activePayload) return;
    const target = this.activePayload.analysis.annotations[index];
    if (!target) return;

    this.activeIndex = index;
    if (this.quizMode && !this.revealedIds.has(target.id)) {
      this.revealedIds.add(target.id);
      this.syncAllState();
      return;
    }

    this.syncAllState();
    void this.toggleSaveActivePin();
  }

  private async toggleSaveActivePin(): Promise<void> {
    if (!this.activePayload || !this.currentCallbacks || this.savingInFlight) return;
    const active = this.activePayload.analysis.annotations[this.activeIndex];
    if (!active) return;

    this.savingInFlight = true;
    try {
      const existingCardId = this.savedCardIds.get(active.id);
      if (existingCardId) {
        const removed = await this.currentCallbacks.onRemoveCard(existingCardId);
        if (removed) {
          this.savedCardIds.delete(active.id);
        }
      } else {
        const savedCardId = await this.currentCallbacks.onSaveCard(active, this.activePayload);
        if (savedCardId) {
          this.savedCardIds.set(active.id, savedCardId);
        }
      }
    } finally {
      this.savingInFlight = false;
      this.syncAllState();
    }
  }

  private mountCanvasOnce(): void {
    const payload = this.activePayload;
    const callbacks = this.currentCallbacks;
    if (!payload || !callbacks) return;

    const root = this.ensureRoot();
    root.replaceChildren();

    const backdrop = document.createElement('div');
    backdrop.className = 'sl-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-label', 'Pinword vocabulary canvas');
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        this.dismiss();
      }
    });

    // 1. Slim Floating Top Bar + Flat Inline Translate Strip (Concept B hybrid)
    const topbarShell = document.createElement('div');
    topbarShell.className = 'sl-topbar-shell';

    const topbarRow = document.createElement('div');
    topbarRow.className = 'sl-topbar-row';

    const levelSelect = document.createElement('select');
    levelSelect.className = 'sl-select';
    levelSelect.setAttribute('aria-label', 'CEFR level');
    for (const lvl of CefrLevelSchema.options) {
      const opt = document.createElement('option');
      opt.value = lvl;
      opt.textContent = lvl;
      if (lvl === payload.cefrLevel) opt.selected = true;
      levelSelect.append(opt);
    }
    levelSelect.addEventListener('change', () => {
      const parsed = CefrLevelSchema.safeParse(levelSelect.value);
      if (parsed.success && parsed.data !== payload.cefrLevel) {
        callbacks.onChangeLevel(parsed.data);
      }
    });

    const summaryBtn = document.createElement('button');
    summaryBtn.type = 'button';
    summaryBtn.className = 'sl-summary-btn';
    summaryBtn.title = 'Click to show/hide scene translation';
    const summaryText = document.createElement('span');
    summaryText.className = 'sl-summary-text';
    summaryText.textContent = payload.analysis.scene.summary_target_lang;
    const summaryCaret = document.createElement('span');
    summaryCaret.className = 'sl-summary-caret';
    summaryCaret.textContent = '▾';
    summaryBtn.append(summaryText, summaryCaret);
    summaryBtn.addEventListener('click', () => {
      this.briefOpen = !this.briefOpen;
      this.syncTopbar();
    });

    const quizBtn = document.createElement('button');
    quizBtn.type = 'button';
    quizBtn.className = 'sl-topbar-btn';
    quizBtn.title = 'Quiz Mode (Q)';
    quizBtn.setAttribute('aria-label', 'Toggle Quiz Mode');
    quizBtn.append(createQuizIcon(15));
    quizBtn.addEventListener('click', () => this.toggleQuizMode());

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sl-icon-close';
    closeBtn.title = 'Close (Esc)';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.append(createCloseIcon(16));
    closeBtn.addEventListener('click', () => this.dismiss());

    topbarRow.append(levelSelect, summaryBtn, quizBtn, closeBtn);

    // Flat inline translation strip with smooth 0fr -> 1fr upward reveal (zero photo shift)
    const inlineBrief = document.createElement('div');
    inlineBrief.className = 'sl-inline-brief-clip';
    inlineBrief.setAttribute('aria-hidden', 'true');

    const inlineInner = document.createElement('div');
    inlineInner.className = 'sl-inline-brief-inner';

    const inlineBody = document.createElement('div');
    inlineBody.className = 'sl-inline-brief';

    const inlineTextWrap = document.createElement('div');
    inlineTextWrap.className = 'sl-inline-brief-text';
    const inlineTarget = document.createElement('p');
    inlineTarget.className = 'sl-inline-target';
    inlineTarget.textContent = payload.analysis.scene.summary_target_lang;
    const inlineNative = document.createElement('p');
    inlineNative.className = 'sl-inline-native';
    inlineNative.textContent = payload.analysis.scene.summary_native_lang;
    inlineTextWrap.append(inlineTarget, inlineNative);

    const briefListenBtn = document.createElement('button');
    briefListenBtn.type = 'button';
    briefListenBtn.className = 'sl-audio-btn';
    briefListenBtn.title = 'Listen to summary';
    briefListenBtn.setAttribute('aria-label', 'Listen to summary');
    briefListenBtn.append(createSpeakerIcon(14));
    briefListenBtn.addEventListener('click', () =>
      speakText(payload.analysis.scene.summary_target_lang, payload.targetLang),
    );

    inlineBody.append(inlineTextWrap, briefListenBtn);
    inlineInner.append(inlineBody);
    inlineBrief.append(inlineInner);
    topbarShell.append(topbarRow, inlineBrief);

    // 2. Floating Center Diagram (Photo + Dots + Dual-Stroke Leaders + Rails)
    const diagramWrap = document.createElement('div');
    diagramWrap.className = 'sl-diagram-wrap';

    const diagram = document.createElement('div');
    diagram.className = 'sl-diagram';

    const imageFrame = document.createElement('div');
    imageFrame.className = 'sl-image-frame';

    const stageImg = document.createElement('img');
    stageImg.className = 'sl-stage-img';
    stageImg.src = payload.imageDataUrl;
    stageImg.alt = payload.analysis.scene.summary_target_lang;

    const bboxHighlight = document.createElement('div');
    bboxHighlight.className = 'sl-bbox-highlight';

    imageFrame.append(stageImg, bboxHighlight);

    const svgLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgLayer.setAttribute('class', 'sl-svg-layer');

    const dotsLayer = document.createElement('div');
    dotsLayer.className = 'sl-dots-layer';

    const railsLayer = document.createElement('div');
    railsLayer.className = 'sl-rails-layer';

    diagram.append(imageFrame, svgLayer, dotsLayer, railsLayer);

    const tray = document.createElement('div');
    tray.className = 'sl-tray';

    diagramWrap.append(diagram, tray);

    // 3. Compact Floating Bottom Word Dock
    const wordDock = document.createElement('div');
    wordDock.className = 'sl-word-dock';

    const dockMain = document.createElement('div');
    dockMain.className = 'sl-dock-main';

    const dockActions = document.createElement('div');
    dockActions.className = 'sl-dock-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'sl-save-btn';
    saveBtn.title = 'Save word (S)';
    saveBtn.setAttribute('aria-label', 'Save word');
    saveBtn.append(createBookmarkIcon(false, 15));
    saveBtn.addEventListener('click', () => {
      void this.toggleSaveActivePin();
    });

    const stepper = document.createElement('div');
    stepper.className = 'sl-stepper';

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'sl-step-btn';
    prevBtn.title = 'Previous (←)';
    prevBtn.setAttribute('aria-label', 'Previous pin');
    prevBtn.append(createChevronIcon('left', 15));
    prevBtn.addEventListener('click', () => {
      const total = payload.analysis.annotations.length;
      this.selectPin((this.activeIndex - 1 + total) % total);
    });

    const stepCount = document.createElement('span');
    stepCount.className = 'sl-step-count';

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'sl-step-btn';
    nextBtn.title = 'Next (→)';
    nextBtn.setAttribute('aria-label', 'Next pin');
    nextBtn.append(createChevronIcon('right', 15));
    nextBtn.addEventListener('click', () => {
      const total = payload.analysis.annotations.length;
      this.selectPin((this.activeIndex + 1) % total);
    });

    stepper.append(prevBtn, stepCount, nextBtn);
    dockActions.append(saveBtn, stepper);
    wordDock.append(dockMain, dockActions);

    backdrop.append(topbarShell, diagramWrap, wordDock);
    root.append(backdrop);

    this.refs = {
      summaryBtn,
      inlineBrief,
      quizBtn,
      diagram,
      imageFrame,
      stageImg,
      svgLayer,
      bboxHighlight,
      dotsLayer,
      railsLayer,
      tray,
      dockMain,
      saveBtn,
      stepCount,
      dotMap: new Map(),
      calloutMap: new Map(),
      calloutTextMap: new Map(),
      overflowCalloutIds: new Set(),
      lineGroupMap: new Map(),
      trayCalloutMap: new Map(),
      trayTextMap: new Map(),
      calloutData: [],
    };

    const runLayout = () => this.layoutDiagramGeometry();
    stageImg.addEventListener('load', runLayout, { once: true });
    if (stageImg.complete) {
      requestAnimationFrame(runLayout);
    }

    this.resizeObserver = new ResizeObserver(() => runLayout());
    this.resizeObserver.observe(diagram);

    this.syncTopbar();
    this.syncWordDock();
  }

  private layoutDiagramGeometry(): void {
    const refs = this.refs;
    const payload = this.activePayload;
    if (!refs || !payload) return;

    const stageW = refs.diagram.clientWidth;
    const stageH = refs.diagram.clientHeight;
    if (stageW < 80 || stageH < 80) return;

    const natW = refs.stageImg.naturalWidth || 960;
    const natH = refs.stageImg.naturalHeight || 600;
    const annotations = payload.analysis.annotations;

    const canTryRails = stageW >= 620;
    let imageRect = computeCenteredImageRect(stageW, stageH, natW, natH, canTryRails ? 'rails' : 'tray');
    let result = solveSurroundingCallouts(annotations, {
      stageWidth: stageW,
      stageHeight: stageH,
      imageRect,
      calloutHeight: 42,
      minRailWidth: 140,
      maxRailWidth: 256,
      connectorGap: 26,
      gap: 10,
      padding: 12,
    });

    if (result.layoutMode === 'tray' && canTryRails) {
      imageRect = computeCenteredImageRect(stageW, stageH, natW, natH, 'tray');
      result = solveSurroundingCallouts(annotations, {
        stageWidth: stageW,
        stageHeight: stageH,
        imageRect,
        calloutHeight: 34,
      });
    }

    refs.calloutData = result.callouts;

    refs.imageFrame.style.left = `${imageRect.left}px`;
    refs.imageFrame.style.top = `${imageRect.top}px`;
    refs.imageFrame.style.width = `${imageRect.width}px`;
    refs.imageFrame.style.height = `${imageRect.height}px`;

    refs.svgLayer.setAttribute('viewBox', `0 0 ${stageW} ${stageH}`);
    refs.svgLayer.replaceChildren();
    refs.dotsLayer.replaceChildren();
    refs.railsLayer.replaceChildren();
    refs.tray.replaceChildren();
    refs.dotMap.clear();
    refs.calloutMap.clear();
    refs.calloutTextMap.clear();
    refs.overflowCalloutIds.clear();
    refs.lineGroupMap.clear();
    refs.trayCalloutMap.clear();
    refs.trayTextMap.clear();

    const useTray = result.layoutMode === 'tray';
    refs.tray.classList.toggle('is-visible', useTray);

    result.callouts.forEach((item, listIdx) => {
      const ann = annotations.find((a) => a.id === item.annotationId);
      if (!ann) return;

      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'sl-pin-dot';
      dot.style.left = `${item.anchorX}px`;
      dot.style.top = `${item.anchorY}px`;
      dot.textContent = String(item.index);
      dot.setAttribute('aria-label', `Pin ${item.index}`);
      dot.addEventListener('pointerenter', () => this.selectPin(listIdx, false));
      dot.addEventListener('click', () => this.handlePinClick(listIdx));
      refs.dotsLayer.append(dot);
      refs.dotMap.set(ann.id, dot);

      if (!useTray) {
        const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        group.setAttribute('class', 'sl-leader-group');
        const pts = item.elbowPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

        const halo = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        halo.setAttribute('points', pts);
        halo.setAttribute('class', 'sl-leader-halo');

        const core = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        core.setAttribute('points', pts);
        core.setAttribute('class', 'sl-leader-core');

        group.append(halo, core);
        refs.svgLayer.append(group);
        refs.lineGroupMap.set(ann.id, group);

        const callout = document.createElement('div');
        callout.setAttribute('role', 'button');
        callout.tabIndex = 0;
        callout.className = 'sl-callout';
        callout.style.left = `${item.calloutX}px`;
        callout.style.top = `${item.calloutY}px`;
        callout.style.width = `${item.calloutWidth}px`;
        callout.style.height = `${item.calloutHeight}px`;

        const num = document.createElement('span');
        num.className = 'sl-callout-num';
        num.textContent = String(item.index);

        const text = document.createElement('span');
        text.className = 'sl-callout-text';

        const savedDot = document.createElement('span');
        savedDot.className = 'sl-callout-saved';

        const speakBtn = document.createElement('button');
        speakBtn.type = 'button';
        speakBtn.className = 'sl-callout-speak';
        speakBtn.title = 'Listen (Space)';
        speakBtn.setAttribute('aria-label', `Listen to ${ann.term}`);
        speakBtn.append(createSpeakerIcon(13));
        speakBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          speakText(ann.term, payload.targetLang);
          speakBtn.blur();
        });

        callout.append(num, text, savedDot, speakBtn);
        callout.addEventListener('pointerenter', () => this.selectPin(listIdx, false));
        callout.addEventListener('click', () => this.handlePinClick(listIdx));
        callout.addEventListener('keydown', (event) => {
          if (event.target !== callout) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            this.handlePinClick(listIdx);
          }
        });
        refs.railsLayer.append(callout);
        refs.calloutMap.set(ann.id, callout);
        refs.calloutTextMap.set(ann.id, text);
        // Track overflow so tooltip appends full term when clamped
        requestAnimationFrame(() => {
          if (text.scrollHeight > text.clientHeight + 1) {
            refs.overflowCalloutIds.add(ann.id);
            this.syncPinsVisualState();
          }
        });
      } else {
        const chip = document.createElement('div');
        chip.setAttribute('role', 'button');
        chip.tabIndex = 0;
        chip.className = 'sl-callout';
        const num = document.createElement('span');
        num.className = 'sl-callout-num';
        num.textContent = String(item.index);
        const text = document.createElement('span');
        text.className = 'sl-callout-text';
        const savedDot = document.createElement('span');
        savedDot.className = 'sl-callout-saved';
        chip.append(num, text, savedDot);
        chip.addEventListener('pointerenter', () => this.selectPin(listIdx, false));
        chip.addEventListener('click', () => this.handlePinClick(listIdx));
        chip.addEventListener('keydown', (event) => {
          if (event.target !== chip) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            this.handlePinClick(listIdx);
          }
        });
        refs.tray.append(chip);
        refs.trayCalloutMap.set(ann.id, chip);
        refs.trayTextMap.set(ann.id, text);
      }
    });

    this.syncAllState();
  }

  private syncTopbar(): void {
    const refs = this.refs;
    if (!refs) return;

    refs.summaryBtn.classList.toggle('is-open', this.briefOpen);
    refs.inlineBrief.classList.toggle('is-open', this.briefOpen);
    refs.inlineBrief.setAttribute('aria-hidden', String(!this.briefOpen));
    refs.quizBtn.classList.toggle('is-active', this.quizMode);
    refs.quizBtn.setAttribute('aria-pressed', String(this.quizMode));
  }

  private syncAllState(): void {
    this.syncTopbar();
    this.syncPinsVisualState();
    this.syncWordDock();
  }

  private syncPinsVisualState(): void {
    const refs = this.refs;
    const payload = this.activePayload;
    if (!refs || !payload) return;

    const annotations = payload.analysis.annotations;
    const active = annotations[this.activeIndex];
    if (!active) return;

    const imgW = refs.imageFrame.clientWidth;
    const imgH = refs.imageFrame.clientHeight;
    if (imgW > 0 && imgH > 0) {
      refs.bboxHighlight.style.left = `${active.box.xmin * imgW}px`;
      refs.bboxHighlight.style.top = `${active.box.ymin * imgH}px`;
      refs.bboxHighlight.style.width = `${Math.max(4, (active.box.xmax - active.box.xmin) * imgW)}px`;
      refs.bboxHighlight.style.height = `${Math.max(4, (active.box.ymax - active.box.ymin) * imgH)}px`;
    }

    for (const ann of annotations) {
      const isActive = ann.id === active.id;
      const isHidden = this.quizMode && !this.revealedIds.has(ann.id);
      const isSaved = this.savedCardIds.has(ann.id);
      const actionHint = isHidden
        ? 'Click to reveal'
        : isSaved
          ? 'Click to remove saved word'
          : 'Click to save word';

      const dot = refs.dotMap.get(ann.id);
      if (dot) {
        dot.classList.toggle('is-active', isActive);
        dot.title = actionHint;
      }

      const lineGroup = refs.lineGroupMap.get(ann.id);
      if (lineGroup) {
        lineGroup.classList.toggle('is-active', isActive);
        if (isActive) refs.svgLayer.append(lineGroup);
      }

      const callout = refs.calloutMap.get(ann.id);
      const calloutText = refs.calloutTextMap.get(ann.id);
      if (callout && calloutText) {
        callout.classList.toggle('is-active', isActive);
        callout.classList.toggle('is-quiz-hidden', isHidden);
        callout.classList.toggle('is-saved', isSaved);
        calloutText.textContent = isHidden ? '???' : ann.term;
        callout.title = isHidden
          ? 'Click to reveal'
          : refs.overflowCalloutIds.has(ann.id)
            ? `${ann.term} — ${isSaved ? 'Click to remove' : 'Click to save'}`
            : actionHint;
      }

      const trayChip = refs.trayCalloutMap.get(ann.id);
      const trayText = refs.trayTextMap.get(ann.id);
      if (trayChip && trayText) {
        trayChip.classList.toggle('is-active', isActive);
        trayChip.classList.toggle('is-quiz-hidden', isHidden);
        trayChip.classList.toggle('is-saved', isSaved);
        trayText.textContent = isHidden ? '???' : ann.term;
        trayChip.title = actionHint;
      }
    }
  }

  private syncWordDock(): void {
    const refs = this.refs;
    const payload = this.activePayload;
    if (!refs || !payload) return;

    const annotations = payload.analysis.annotations;
    const active = annotations[this.activeIndex];
    if (!active) return;

    refs.dockMain.replaceChildren();

    const activeHidden = this.quizMode && !this.revealedIds.has(active.id);
    if (activeHidden) {
      const inline = document.createElement('div');
      inline.className = 'sl-quiz-inline';
      const promptMsg = document.createElement('span');
      promptMsg.textContent = `Guess #${this.activeIndex + 1} in ${payload.targetLang}`;
      const hint = document.createElement('span');
      hint.className = 'sl-quiz-hint';
      hint.textContent = `Hint: ${active.native_translation}`;
      const revealBtn = document.createElement('button');
      revealBtn.type = 'button';
      revealBtn.className = 'sl-btn-xs is-amber';
      revealBtn.textContent = 'Reveal';
      revealBtn.addEventListener('click', () => {
        this.revealedIds.add(active.id);
        this.syncAllState();
      });
      inline.append(promptMsg, hint, revealBtn);
      refs.dockMain.append(inline);
    } else {
      const wordRow = document.createElement('div');
      wordRow.className = 'sl-dock-row-word';

      const word = document.createElement('h2');
      word.className = 'sl-dock-word';
      word.textContent = active.term;
      wordRow.append(word);

      if (active.pronunciation_ipa) {
        const ipa = document.createElement('span');
        ipa.className = 'sl-ipa';
        ipa.textContent = active.pronunciation_ipa;
        wordRow.append(ipa);
      }

      const audioBtn = document.createElement('button');
      audioBtn.type = 'button';
      audioBtn.className = 'sl-audio-btn';
      audioBtn.title = 'Listen (Space)';
      audioBtn.setAttribute('aria-label', 'Listen');
      audioBtn.append(createSpeakerIcon(14));
      audioBtn.addEventListener('click', () => speakText(active.term, payload.targetLang));
      wordRow.append(audioBtn);

      const transRow = document.createElement('div');
      transRow.className = 'sl-dock-row-trans';

      const trans = document.createElement('span');
      trans.className = 'sl-dock-trans';
      trans.textContent = active.native_translation;
      transRow.append(trans);

      const meta = document.createElement('span');
      meta.className = 'sl-dock-meta';
      meta.textContent = `${active.cefr_level} · ${active.part_of_speech}`;
      transRow.append(meta);

      const example = document.createElement('p');
      example.className = 'sl-dock-example';
      appendHighlightedExample(example, active.example_sentence, active.term, active.lemma);

      if (payload.videoTimestampSec !== undefined && payload.sourceUrl.startsWith('http')) {
        const tsLink = document.createElement('a');
        tsLink.className = 'sl-timestamp-link';
        const url = new URL(payload.sourceUrl);
        if (url.hostname.includes('youtube.com')) {
          url.searchParams.set('t', `${payload.videoTimestampSec}s`);
        }
        tsLink.href = url.toString();
        tsLink.target = '_blank';
        tsLink.rel = 'noopener noreferrer';
        tsLink.textContent = `@ ${formatTimestamp(payload.videoTimestampSec)}`;
        example.append(tsLink);
      }

      refs.dockMain.append(wordRow, transRow, example);
    }

    const isSaved = this.savedCardIds.has(active.id);
    refs.saveBtn.className = isSaved ? 'sl-save-btn is-saved' : 'sl-save-btn';
    refs.saveBtn.title = isSaved ? 'Remove saved word (S)' : 'Save word (S)';
    refs.saveBtn.setAttribute('aria-label', isSaved ? 'Remove saved word' : 'Save word');
    refs.saveBtn.replaceChildren(createBookmarkIcon(isSaved, 15));
    refs.stepCount.textContent = `${this.activeIndex + 1}/${annotations.length}`;
  }
}
