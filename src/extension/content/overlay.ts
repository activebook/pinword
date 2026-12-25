import { solveLabelLayout } from '../../core/geometry';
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
  readonly onClose: () => void;
}

export interface ErrorPillCallbacks {
  readonly onRetry?: () => void;
  readonly onOpenSample: () => void;
  readonly onDismiss: () => void;
}

const HOST_ID = 'scene-lex-shadow-host';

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

export class SceneLexOverlay {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private layerRoot: HTMLDivElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private keyHandler: ((event: KeyboardEvent) => void) | null = null;

  private activePayload: AnalyzeSuccessPayload | null = null;
  private activeIndex = 0;
  private quizMode = false;
  private revealedIds = new Set<string>();
  private savedIds = new Set<string>();
  private showNativeSummary = false;
  private currentCallbacks: LightboxCallbacks | null = null;

  private ensureRoot(): HTMLDivElement {
    if (this.host && this.shadow && this.layerRoot && this.host.isConnected) {
      return this.layerRoot;
    }

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;inset:0;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = overlayStyles;

    const layer = document.createElement('div');
    layer.style.cssText = 'pointer-events:auto;';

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
    const count = payload.analysis.annotations.length;
    title.append(dot, document.createTextNode(`${count} words ready`));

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
    this.revealedIds.clear();
    this.showNativeSummary = false;
    this.currentCallbacks = callbacks;

    this.renderLightbox();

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
        this.activeIndex = (this.activeIndex + 1) % total;
        this.renderLightbox();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        this.activeIndex = (this.activeIndex - 1 + total) % total;
        this.renderLightbox();
      } else if (event.key === 'q' || event.key === 'Q') {
        if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        event.stopPropagation();
        this.quizMode = !this.quizMode;
        this.revealedIds.clear();
        this.renderLightbox();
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

  private renderLightbox(): void {
    const payload = this.activePayload;
    const callbacks = this.currentCallbacks;
    if (!payload || !callbacks) return;

    const root = this.ensureRoot();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    root.replaceChildren();

    const annotations = payload.analysis.annotations;
    const active = annotations[this.activeIndex] ?? annotations[0];
    if (!active) return;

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
    modal.setAttribute('aria-label', 'SceneLex vocabulary lightbox');

    // Top bar
    const topbar = document.createElement('div');
    topbar.className = 'sl-topbar';

    const brand = document.createElement('div');
    brand.className = 'sl-brand';
    const brandDot = document.createElement('span');
    brandDot.className = 'sl-brand-dot';
    brand.append(brandDot, document.createTextNode('SceneLex'));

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
    summaryBtn.title = 'Click to toggle target / native scene summary';
    const summaryTag = document.createElement('span');
    summaryTag.className = 'sl-summary-tag';
    summaryTag.textContent = this.showNativeSummary ? 'Native' : 'Scene';
    const summaryText = document.createElement('span');
    summaryText.className = 'sl-summary-text';
    summaryText.textContent = this.showNativeSummary
      ? payload.analysis.scene.summary_native_lang
      : payload.analysis.scene.summary_target_lang;
    summaryBtn.append(summaryTag, summaryText);
    summaryBtn.addEventListener('click', () => {
      this.showNativeSummary = !this.showNativeSummary;
      this.renderLightbox();
    });

    const quizBtn = document.createElement('button');
    quizBtn.type = 'button';
    quizBtn.className = this.quizMode ? 'sl-quiz-toggle is-active' : 'sl-quiz-toggle';
    quizBtn.textContent = this.quizMode ? '? Quiz On' : 'Quiz Mode';
    quizBtn.addEventListener('click', () => {
      this.quizMode = !this.quizMode;
      this.revealedIds.clear();
      this.renderLightbox();
    });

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
    topbar.append(quizBtn, closeBtn);

    // Body: Left Hero Stage + Right Active Word Card
    const body = document.createElement('div');
    body.className = 'sl-body';

    const stageWrap = document.createElement('div');
    stageWrap.className = 'sl-stage-wrap';

    const stage = document.createElement('div');
    stage.className = 'sl-stage';

    const img = document.createElement('img');
    img.className = 'sl-stage-img';
    img.src = payload.imageDataUrl;
    img.alt = payload.analysis.scene.summary_target_lang;

    const svgLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgLayer.setAttribute('class', 'sl-svg-layer');

    const bboxHighlight = document.createElement('div');
    bboxHighlight.className = 'sl-bbox-highlight';

    const pinsLayer = document.createElement('div');
    pinsLayer.style.cssText = 'position:absolute;inset:0;';

    stage.append(img, svgLayer, bboxHighlight, pinsLayer);
    stageWrap.append(stage);

    const drawPins = () => {
      const rect = img.getBoundingClientRect();
      const cw = rect.width;
      const ch = rect.height;
      if (cw < 40 || ch < 40) return;

      svgLayer.setAttribute('viewBox', `0 0 ${cw} ${ch}`);
      svgLayer.replaceChildren();
      pinsLayer.replaceChildren();

      const placed = solveLabelLayout(annotations, {
        canvasWidth: cw,
        canvasHeight: ch,
        quizMode: this.quizMode && this.revealedIds.size < annotations.length,
      });

      const activePlaced = placed.find((p) => p.annotationId === active.id);
      if (activePlaced) {
        bboxHighlight.style.display = 'block';
        bboxHighlight.style.left = `${activePlaced.boxRect.left}px`;
        bboxHighlight.style.top = `${activePlaced.boxRect.top}px`;
        bboxHighlight.style.width = `${activePlaced.boxRect.width}px`;
        bboxHighlight.style.height = `${activePlaced.boxRect.height}px`;
      } else {
        bboxHighlight.style.display = 'none';
      }

      for (const pin of placed) {
        const ann = annotations.find((a) => a.id === pin.annotationId);
        if (!ann) continue;
        const isActive = ann.id === active.id;
        const isHidden = this.quizMode && !this.revealedIds.has(ann.id);

        if (pin.needsLeaderLine || isActive) {
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          line.setAttribute('x1', String(pin.anchorX));
          line.setAttribute('y1', String(pin.anchorY));
          line.setAttribute('x2', String(pin.pillX + pin.pillWidth / 2));
          line.setAttribute('y2', String(pin.pillY + pin.pillHeight / 2));
          line.setAttribute('stroke', isActive ? '#f59e0b' : 'rgba(226,232,240,0.68)');
          line.setAttribute('stroke-width', isActive ? '2.2' : '1.4');
          line.setAttribute('stroke-dasharray', isActive ? '' : '3 3');
          svgLayer.append(line);

          const anchorDot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          anchorDot.setAttribute('cx', String(pin.anchorX));
          anchorDot.setAttribute('cy', String(pin.anchorY));
          anchorDot.setAttribute('r', isActive ? '4.5' : '3');
          anchorDot.setAttribute('fill', isActive ? '#f59e0b' : '#f8fafc');
          anchorDot.setAttribute('stroke', '#0f172a');
          anchorDot.setAttribute('stroke-width', '1.5');
          svgLayer.append(anchorDot);
        }

        const pillBtn = document.createElement('button');
        pillBtn.type = 'button';
        pillBtn.className = 'sl-pin-pill';
        if (isActive) pillBtn.classList.add('is-active');
        if (isHidden) pillBtn.classList.add('is-quiz-hidden');
        pillBtn.style.left = `${pin.pillX}px`;
        pillBtn.style.top = `${pin.pillY}px`;
        pillBtn.style.maxWidth = `${Math.max(54, cw - 12)}px`;

        const num = document.createElement('span');
        num.className = 'sl-pin-num';
        num.textContent = String(pin.index);

        const label = document.createElement('span');
        label.textContent = isHidden ? '?' : ann.term;
        pillBtn.append(num, label);

        pillBtn.addEventListener('click', () => {
          const targetIdx = annotations.findIndex((a) => a.id === ann.id);
          if (targetIdx >= 0) {
            this.activeIndex = targetIdx;
            if (this.quizMode && isHidden) {
              this.revealedIds.add(ann.id);
            }
            this.renderLightbox();
          }
        });

        pinsLayer.append(pillBtn);
      }
    };

    // Right Active Word Card
    const inspector = document.createElement('aside');
    inspector.className = 'sl-inspector';

    const cardTop = document.createElement('div');
    cardTop.className = 'sl-card-top';

    const metaRow = document.createElement('div');
    metaRow.className = 'sl-meta-row';
    const cefrChip = document.createElement('span');
    cefrChip.className = 'sl-chip sl-chip-cefr';
    cefrChip.textContent = active.cefr_level;
    const catChip = document.createElement('span');
    catChip.className = 'sl-chip sl-chip-cat';
    catChip.textContent = `${active.part_of_speech} · ${active.category.replace('_', ' ')}`;
    metaRow.append(cefrChip, catChip);

    cardTop.append(metaRow);

    const activeHidden = this.quizMode && !this.revealedIds.has(active.id);
    if (activeHidden) {
      const maskCard = document.createElement('div');
      maskCard.className = 'sl-quiz-mask-card';
      const promptMsg = document.createElement('div');
      promptMsg.textContent = `Guess the highlighted #${this.activeIndex + 1} term in ${payload.targetLang}.`;
      const hintLine = document.createElement('div');
      hintLine.style.color = '#cbd5e1';
      hintLine.style.fontSize = '12px';
      hintLine.textContent = `Hint: ${active.native_translation}`;
      const revealBtn = document.createElement('button');
      revealBtn.type = 'button';
      revealBtn.className = 'sl-btn-xs is-amber';
      revealBtn.textContent = 'Reveal answer';
      revealBtn.addEventListener('click', () => {
        this.revealedIds.add(active.id);
        this.renderLightbox();
      });
      maskCard.append(promptMsg, hintLine, revealBtn);
      cardTop.append(maskCard);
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
      exText.textContent = active.example_sentence;

      cardTop.append(heading, ipaRow, transBox, exLabel, exText);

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
        cardTop.append(tsLink);
      }
    }

    const footer = document.createElement('div');
    footer.className = 'sl-card-footer';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    const isSaved = this.savedIds.has(active.id);
    saveBtn.className = isSaved ? 'sl-save-btn is-saved' : 'sl-save-btn';
    saveBtn.textContent = isSaved ? 'Saved to Deck' : 'Save to Deck';
    saveBtn.addEventListener('click', async () => {
      if (this.savedIds.has(active.id)) return;
      saveBtn.textContent = 'Saving…';
      const success = await callbacks.onSaveCard(active, payload);
      if (success) {
        this.savedIds.add(active.id);
        this.renderLightbox();
      } else {
        saveBtn.textContent = 'Save failed · Retry';
      }
    });

    const navRow = document.createElement('div');
    navRow.className = 'sl-nav-row';
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'sl-nav-btn';
    prevBtn.textContent = '← Prev';
    prevBtn.addEventListener('click', () => {
      this.activeIndex = (this.activeIndex - 1 + annotations.length) % annotations.length;
      this.renderLightbox();
    });
    const navCount = document.createElement('span');
    navCount.className = 'sl-nav-count';
    navCount.textContent = `${this.activeIndex + 1} / ${annotations.length}`;
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'sl-nav-btn';
    nextBtn.textContent = 'Next →';
    nextBtn.addEventListener('click', () => {
      this.activeIndex = (this.activeIndex + 1) % annotations.length;
      this.renderLightbox();
    });
    navRow.append(prevBtn, navCount, nextBtn);

    const kbdHint = document.createElement('div');
    kbdHint.className = 'sl-kbd-hint';
    kbdHint.textContent = '←/→ navigate · Space listen · Q quiz · Esc close';

    footer.append(saveBtn, navRow, kbdHint);
    inspector.append(cardTop, footer);

    body.append(stageWrap, inspector);
    modal.append(topbar, body);
    backdrop.append(modal);
    root.append(backdrop);

    img.addEventListener('load', () => drawPins(), { once: true });
    if (img.complete) {
      requestAnimationFrame(() => drawPins());
    }

    this.resizeObserver = new ResizeObserver(() => drawPins());
    this.resizeObserver.observe(img);
  }
}
