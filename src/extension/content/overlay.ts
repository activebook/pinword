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
import type { AnalyzeSuccessPayload } from '../messages';
import overlayStyles from './overlay.css?inline';

export interface LightboxCallbacks {
  readonly onChangeLevel: (level: CefrLevel) => void;
  readonly onSaveCard: (annotation: SceneAnnotation, payload: AnalyzeSuccessPayload) => Promise<boolean>;
  readonly onToggleStar?: (imageHash: string) => Promise<boolean | null>;
  readonly onClose: () => void;
}

export interface ErrorPillCallbacks {
  readonly onRetry?: () => void;
  readonly onOpenSample: () => void;
  readonly onDismiss: () => void;
}

interface LightboxRefs {
  readonly summaryBtn: HTMLButtonElement;
  readonly summaryTag: HTMLSpanElement;
  readonly summaryText: HTMLSpanElement;
  readonly briefPopover: HTMLDivElement;
  readonly starBtn: HTMLButtonElement | null;
  readonly quizBtn: HTMLButtonElement;
  readonly diagram: HTMLDivElement;
  readonly imageFrame: HTMLDivElement;
  readonly stageImg: HTMLImageElement;
  readonly svgLayer: SVGSVGElement;
  readonly bboxHighlight: HTMLDivElement;
  readonly dotsLayer: HTMLDivElement;
  readonly railsLayer: HTMLDivElement;
  readonly tray: HTMLDivElement;
  readonly inspectorTop: HTMLDivElement;
  readonly saveBtn: HTMLButtonElement;
  readonly navCount: HTMLSpanElement;
  readonly dotMap: Map<string, HTMLButtonElement>;
  readonly calloutMap: Map<string, HTMLButtonElement>;
  readonly calloutTextMap: Map<string, HTMLSpanElement>;
  readonly lineGroupMap: Map<string, SVGGElement>;
  readonly trayCalloutMap: Map<string, HTMLButtonElement>;
  readonly trayTextMap: Map<string, HTMLSpanElement>;
  calloutData: SurroundingCallout[];
}

const HOST_ID = 'pinword-shadow-host';

function formatTimestamp(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function speakText(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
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
  const maxW = layoutModeHint === 'rails' ? Math.max(180, Math.min(stageWidth * 0.52, stageWidth - 360)) : Math.max(180, stageWidth - 36);
  const maxH = Math.max(160, stageHeight - 40);

  let width = maxW;
  let height = width / aspect;
  if (height > maxH) {
    height = maxH;
    width = height * aspect;
  }

  // Gently prevent tiny square icons from floating miniscule on large monitors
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
  private refs: LightboxRefs | null = null;
  private activeIndex = 0;
  private quizMode = false;
  private briefOpen = false;
  private starred = false;
  private revealedIds = new Set<string>();
  private savedIds = new Set<string>();
  private savingInFlight = false;
  private currentCallbacks: LightboxCallbacks | null = null;

  private ensureRoot(): HTMLDivElement {
    if (this.host && this.shadow && this.layerRoot && this.host.isConnected) {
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

  showReadyPill(payload: AnalyzeSuccessPayload, onOpen: () => void): void {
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
    closeBtn.addEventListener('click', () => this.dismiss());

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
  ): void {
    this.clearLayer();
    this.activePayload = payload;
    this.activeIndex = 0;
    this.quizMode = initialQuizMode;
    this.briefOpen = false;
    this.starred = Boolean(payload.starred);
    this.revealedIds.clear();
    this.savingInFlight = false;
    this.currentCallbacks = callbacks;

    this.mountLightboxOnce();

    this.keyHandler = (event: KeyboardEvent) => {
      if (!this.activePayload) return;
      const total = this.activePayload.analysis.annotations.length;
      if (total === 0) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (this.briefOpen) {
          this.briefOpen = false;
          this.syncTopbarSummary();
        } else {
          this.dismiss();
        }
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
      } else if (event.key === ' ') {
        if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLSelectElement) return;
        event.preventDefault();
        event.stopPropagation();
        const active = this.activePayload.analysis.annotations[this.activeIndex];
        if (active && (!this.quizMode || this.revealedIds.has(active.id))) {
          speakText(active.term);
        }
      }
    };
    window.addEventListener('keydown', this.keyHandler, true);
  }

  private selectPin(index: number, revealIfQuiz: boolean = false): void {
    if (!this.activePayload) return;
    const annotations = this.activePayload.analysis.annotations;
    const next = annotations[index];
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

  private mountLightboxOnce(): void {
    const payload = this.activePayload;
    const callbacks = this.currentCallbacks;
    if (!payload || !callbacks) return;

    const root = this.ensureRoot();
    root.replaceChildren();

    const backdrop = document.createElement('div');
    backdrop.className = 'sl-modal-backdrop';
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        this.dismiss();
      }
    });

    const modal = document.createElement('div');
    modal.className = 'sl-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Pinword vocabulary lightbox');

    // Top bar
    const topbar = document.createElement('div');
    topbar.className = 'sl-topbar';

    const brand = document.createElement('div');
    brand.className = 'sl-brand';
    const brandDot = document.createElement('span');
    brandDot.className = 'sl-brand-dot';
    brand.append(brandDot, document.createTextNode('Pinword'));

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
    summaryBtn.title = 'Click to view full bilingual scene brief';
    const summaryTag = document.createElement('span');
    summaryTag.className = 'sl-summary-tag';
    summaryTag.textContent = 'Scene';
    const summaryText = document.createElement('span');
    summaryText.className = 'sl-summary-text';
    const summaryCaret = document.createElement('span');
    summaryCaret.className = 'sl-summary-caret';
    summaryCaret.textContent = '▾';
    summaryBtn.append(summaryTag, summaryText, summaryCaret);
    summaryBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.briefOpen = !this.briefOpen;
      this.syncTopbarSummary();
    });

    const briefPopover = document.createElement('div');
    briefPopover.className = 'sl-brief-popover';
    briefPopover.hidden = true;
    briefPopover.addEventListener('click', (event) => event.stopPropagation());

    const targetRow = document.createElement('div');
    targetRow.className = 'sl-brief-row';
    const targetCol = document.createElement('div');
    targetCol.className = 'sl-brief-col';
    const targetLabel = document.createElement('div');
    targetLabel.className = 'sl-label';
    targetLabel.textContent = payload.targetLang;
    const targetText = document.createElement('p');
    targetText.className = 'sl-brief-target';
    targetText.textContent = payload.analysis.scene.summary_target_lang;
    targetCol.append(targetLabel, targetText);
    const briefListenBtn = document.createElement('button');
    briefListenBtn.type = 'button';
    briefListenBtn.className = 'sl-audio-btn';
    briefListenBtn.textContent = 'Listen';
    briefListenBtn.addEventListener('click', () => speakText(payload.analysis.scene.summary_target_lang));
    targetRow.append(targetCol, briefListenBtn);

    const nativeCol = document.createElement('div');
    const nativeLabel = document.createElement('div');
    nativeLabel.className = 'sl-label';
    nativeLabel.textContent = payload.nativeLang;
    const nativeText = document.createElement('p');
    nativeText.className = 'sl-brief-native';
    nativeText.textContent = payload.analysis.scene.summary_native_lang;
    nativeCol.append(nativeLabel, nativeText);

    const briefMeta = document.createElement('div');
    briefMeta.className = 'sl-brief-meta';
    const settingSpan = document.createElement('span');
    settingSpan.textContent = `Setting: ${payload.analysis.scene.detected_setting.replaceAll('_', ' ')}`;
    const sourceSpan = document.createElement('span');
    sourceSpan.textContent = payload.sourceTitle || payload.sourceUrl;
    briefMeta.append(settingSpan, sourceSpan);

    briefPopover.append(targetRow, nativeCol, briefMeta);

    modal.addEventListener('click', () => {
      if (this.briefOpen) {
        this.briefOpen = false;
        this.syncTopbarSummary();
      }
    });

    const quizBtn = document.createElement('button');
    quizBtn.type = 'button';
    quizBtn.className = 'sl-quiz-toggle';
    quizBtn.addEventListener('click', () => this.toggleQuizMode());

    let starBtn: HTMLButtonElement | null = null;
    if (payload.imageHash && callbacks.onToggleStar) {
      const hash = payload.imageHash;
      const toggleFn = callbacks.onToggleStar;
      starBtn = document.createElement('button');
      starBtn.type = 'button';
      starBtn.className = 'sl-star-btn';
      starBtn.title = 'Star to keep this scene from auto-eviction';
      starBtn.addEventListener('click', async () => {
        const next = await toggleFn(hash);
        if (next !== null) {
          this.starred = next;
          this.syncTopbarSummary();
        }
      });
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sl-icon-close';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.dismiss());

    topbar.append(brand, levelSelect, summaryBtn);
    if (payload.fromCache) {
      const cachedBadge = document.createElement('span');
      cachedBadge.className = 'sl-badge-cache';
      cachedBadge.textContent = 'Cached';
      topbar.append(cachedBadge);
    }
    if (starBtn) {
      topbar.append(starBtn);
    }
    topbar.append(quizBtn, closeBtn, briefPopover);

    // Body: Diagram Pane (Left) + Active Word Card (Right)
    const body = document.createElement('div');
    body.className = 'sl-body';

    const diagramPane = document.createElement('div');
    diagramPane.className = 'sl-diagram-pane';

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

    diagramPane.append(diagram, tray);

    // Right Active Word Card
    const inspector = document.createElement('aside');
    inspector.className = 'sl-inspector';

    const inspectorTop = document.createElement('div');
    inspectorTop.className = 'sl-card-top';

    const footer = document.createElement('div');
    footer.className = 'sl-card-footer';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'sl-save-btn';
    saveBtn.addEventListener('click', async () => {
      if (!this.activePayload || this.savingInFlight) return;
      const active = this.activePayload.analysis.annotations[this.activeIndex];
      if (!active || this.savedIds.has(active.id)) return;
      this.savingInFlight = true;
      saveBtn.textContent = 'Saving…';
      const ok = await callbacks.onSaveCard(active, this.activePayload);
      this.savingInFlight = false;
      if (ok) {
        this.savedIds.add(active.id);
      } else {
        saveBtn.textContent = 'Save failed · Retry';
      }
      this.syncAllState();
    });

    const navRow = document.createElement('div');
    navRow.className = 'sl-nav-row';
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'sl-nav-btn';
    prevBtn.textContent = '← Prev';
    prevBtn.addEventListener('click', () => {
      const total = payload.analysis.annotations.length;
      this.selectPin((this.activeIndex - 1 + total) % total);
    });
    const navCount = document.createElement('span');
    navCount.className = 'sl-nav-count';
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'sl-nav-btn';
    nextBtn.textContent = 'Next →';
    nextBtn.addEventListener('click', () => {
      const total = payload.analysis.annotations.length;
      this.selectPin((this.activeIndex + 1) % total);
    });
    navRow.append(prevBtn, navCount, nextBtn);

    const kbdHint = document.createElement('div');
    kbdHint.className = 'sl-kbd-hint';
    kbdHint.textContent = 'Hover or click dots · ←/→ · Space listen · Q quiz · Esc';

    footer.append(saveBtn, navRow, kbdHint);
    inspector.append(inspectorTop, footer);

    body.append(diagramPane, inspector);
    modal.append(topbar, body);
    backdrop.append(modal);
    root.append(backdrop);

    this.refs = {
      summaryBtn,
      summaryTag,
      summaryText,
      briefPopover,
      starBtn,
      quizBtn,
      diagram,
      imageFrame,
      stageImg,
      svgLayer,
      bboxHighlight,
      dotsLayer,
      railsLayer,
      tray,
      inspectorTop,
      saveBtn,
      navCount,
      dotMap: new Map(),
      calloutMap: new Map(),
      calloutTextMap: new Map(),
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

    this.syncTopbarSummary();
    this.syncInspector();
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

    // First try side-rail mode with generous gutters for callout cards
    const canTryRails = stageW >= 620;
    let imageRect = computeCenteredImageRect(stageW, stageH, natW, natH, canTryRails ? 'rails' : 'tray');
    let result = solveSurroundingCallouts(annotations, {
      stageWidth: stageW,
      stageHeight: stageH,
      imageRect,
      calloutHeight: 44,
      minRailWidth: 140,
      maxRailWidth: 256,
      connectorGap: 26,
      gap: 10,
      padding: 14,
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

    // Position the image frame inside diagram stage
    refs.imageFrame.style.left = `${imageRect.left}px`;
    refs.imageFrame.style.top = `${imageRect.top}px`;
    refs.imageFrame.style.width = `${imageRect.width}px`;
    refs.imageFrame.style.height = `${imageRect.height}px`;

    // Rebuild geometry elements only on mount/resize (NEVER on pin click!)
    refs.svgLayer.setAttribute('viewBox', `0 0 ${stageW} ${stageH}`);
    refs.svgLayer.replaceChildren();
    refs.dotsLayer.replaceChildren();
    refs.railsLayer.replaceChildren();
    refs.tray.replaceChildren();
    refs.dotMap.clear();
    refs.calloutMap.clear();
    refs.calloutTextMap.clear();
    refs.lineGroupMap.clear();
    refs.trayCalloutMap.clear();
    refs.trayTextMap.clear();

    const useTray = result.layoutMode === 'tray';
    refs.tray.classList.toggle('is-visible', useTray);

    result.callouts.forEach((item, listIdx) => {
      const ann = annotations.find((a) => a.id === item.annotationId);
      if (!ann) return;

      // Clean numbered dot ON the image (zero text over the photo)
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'sl-pin-dot';
      dot.style.left = `${item.anchorX}px`;
      dot.style.top = `${item.anchorY}px`;
      dot.textContent = String(item.index);
      dot.setAttribute('aria-label', `Pin ${item.index}`);
      dot.addEventListener('pointerenter', () => this.selectPin(listIdx, false));
      dot.addEventListener('click', () => this.selectPin(listIdx, true));
      refs.dotsLayer.append(dot);
      refs.dotMap.set(ann.id, dot);

      if (!useTray) {
        // Dual-stroke halo + crisp off-white core SVG polyline for universal background contrast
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

        // Surrounding word callout card in left or right rail
        const callout = document.createElement('button');
        callout.type = 'button';
        callout.className = 'sl-callout';
        callout.title = ann.term;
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
        savedDot.title = 'Saved to Deck';

        callout.append(num, text, savedDot);
        callout.addEventListener('pointerenter', () => this.selectPin(listIdx, false));
        callout.addEventListener('click', () => this.selectPin(listIdx, true));
        refs.railsLayer.append(callout);
        refs.calloutMap.set(ann.id, callout);
        refs.calloutTextMap.set(ann.id, text);
      } else {
        // Narrow viewport: chip tray cleanly below image
        const chip = document.createElement('button');
        chip.type = 'button';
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
        chip.addEventListener('click', () => this.selectPin(listIdx, true));
        refs.tray.append(chip);
        refs.trayCalloutMap.set(ann.id, chip);
        refs.trayTextMap.set(ann.id, text);
      }
    });

    this.syncAllState();
  }

  private syncTopbarSummary(): void {
    const refs = this.refs;
    const payload = this.activePayload;
    if (!refs || !payload) return;

    refs.summaryTag.textContent = 'Scene';
    refs.summaryText.textContent = payload.analysis.scene.summary_target_lang;
    refs.summaryBtn.classList.toggle('is-open', this.briefOpen);
    refs.briefPopover.hidden = !this.briefOpen;
    if (refs.starBtn) {
      refs.starBtn.classList.toggle('is-starred', this.starred);
      refs.starBtn.textContent = this.starred ? '★ Kept' : '☆ Keep';
    }
    refs.quizBtn.classList.toggle('is-active', this.quizMode);
    refs.quizBtn.textContent = this.quizMode ? '? Quiz On' : 'Quiz Mode';
  }

  private syncAllState(): void {
    this.syncTopbarSummary();
    this.syncPinsVisualState();
    this.syncInspector();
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
      const isSaved = this.savedIds.has(ann.id);

      const dot = refs.dotMap.get(ann.id);
      if (dot) {
        dot.classList.toggle('is-active', isActive);
      }

      const lineGroup = refs.lineGroupMap.get(ann.id);
      if (lineGroup) {
        lineGroup.classList.toggle('is-active', isActive);
        if (isActive) {
          refs.svgLayer.append(lineGroup);
        }
      }

      const callout = refs.calloutMap.get(ann.id);
      const calloutText = refs.calloutTextMap.get(ann.id);
      if (callout && calloutText) {
        callout.classList.toggle('is-active', isActive);
        callout.classList.toggle('is-quiz-hidden', isHidden);
        callout.classList.toggle('is-saved', isSaved);
        calloutText.textContent = isHidden ? '???' : ann.term;
      }

      const trayChip = refs.trayCalloutMap.get(ann.id);
      const trayText = refs.trayTextMap.get(ann.id);
      if (trayChip && trayText) {
        trayChip.classList.toggle('is-active', isActive);
        trayChip.classList.toggle('is-quiz-hidden', isHidden);
        trayChip.classList.toggle('is-saved', isSaved);
        trayText.textContent = isHidden ? '???' : ann.term;
      }
    }
  }

  private syncInspector(): void {
    const refs = this.refs;
    const payload = this.activePayload;
    if (!refs || !payload) return;

    const annotations = payload.analysis.annotations;
    const active = annotations[this.activeIndex];
    if (!active) return;

    refs.inspectorTop.replaceChildren();

    const metaRow = document.createElement('div');
    metaRow.className = 'sl-meta-row';
    const cefrChip = document.createElement('span');
    cefrChip.className = 'sl-chip sl-chip-cefr';
    cefrChip.textContent = active.cefr_level;
    const catChip = document.createElement('span');
    catChip.className = 'sl-chip sl-chip-cat';
    catChip.textContent = `${active.part_of_speech} · ${active.category.replace('_', ' ')}`;
    metaRow.append(cefrChip, catChip);
    refs.inspectorTop.append(metaRow);

    const activeHidden = this.quizMode && !this.revealedIds.has(active.id);
    if (activeHidden) {
      const maskCard = document.createElement('div');
      maskCard.className = 'sl-quiz-mask-card';
      const promptMsg = document.createElement('div');
      promptMsg.textContent = `Guess pin #${this.activeIndex + 1} in ${payload.targetLang}.`;
      const hintLine = document.createElement('div');
      hintLine.style.color = '#cbd5e1';
      hintLine.style.fontSize = '12.5px';
      hintLine.textContent = `Hint: ${active.native_translation}`;
      const revealBtn = document.createElement('button');
      revealBtn.type = 'button';
      revealBtn.className = 'sl-btn-xs is-amber';
      revealBtn.textContent = 'Reveal answer';
      revealBtn.addEventListener('click', () => {
        this.revealedIds.add(active.id);
        this.syncAllState();
      });
      maskCard.append(promptMsg, hintLine, revealBtn);
      refs.inspectorTop.append(maskCard);
    } else {
      const heading = document.createElement('h2');
      heading.className = 'sl-word-heading';
      heading.textContent = active.term;

      const ipaRow = document.createElement('div');
      ipaRow.className = 'sl-ipa-row';
      if (active.pronunciation_ipa) {
        const ipa = document.createElement('span');
        ipa.className = 'sl-ipa';
        ipa.textContent = active.pronunciation_ipa;
        ipaRow.append(ipa);
      }
      const audioBtn = document.createElement('button');
      audioBtn.type = 'button';
      audioBtn.className = 'sl-audio-btn';
      audioBtn.textContent = 'Listen';
      audioBtn.addEventListener('click', () => speakText(active.term));
      ipaRow.append(audioBtn);

      const transBox = document.createElement('div');
      transBox.className = 'sl-translation-box';
      const transLabel = document.createElement('div');
      transLabel.className = 'sl-label';
      transLabel.textContent = payload.nativeLang;
      const transVal = document.createElement('div');
      transVal.className = 'sl-translation';
      transVal.textContent = active.native_translation;
      transBox.append(transLabel, transVal);

      const exLabel = document.createElement('div');
      exLabel.className = 'sl-label';
      exLabel.textContent = 'In this scene';
      const exText = document.createElement('p');
      exText.className = 'sl-example';
      appendHighlightedExample(exText, active.example_sentence, active.term, active.lemma);

      refs.inspectorTop.append(heading, ipaRow, transBox, exLabel, exText);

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
        tsLink.textContent = `Jump to frame at ${formatTimestamp(payload.videoTimestampSec)}`;
        refs.inspectorTop.append(tsLink);
      }
    }

    const isSaved = this.savedIds.has(active.id);
    refs.saveBtn.className = isSaved ? 'sl-save-btn is-saved' : 'sl-save-btn';
    if (!this.savingInFlight) {
      refs.saveBtn.textContent = isSaved ? 'Saved to Deck' : 'Save to Deck';
    }
    refs.navCount.textContent = `${this.activeIndex + 1} / ${annotations.length}`;
  }
}
