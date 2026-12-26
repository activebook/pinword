import type {
  AppError,
  CefrLevel,
  ExtensionSettings,
  NormalizedBox,
  Result,
  SavedCard,
  SceneAnalysis,
  SceneAnnotation,
} from '../core/schema';

export interface CropRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
}

export interface AnalyzeSuccessPayload {
  readonly analysis: SceneAnalysis;
  readonly imageDataUrl: string;
  readonly cefrLevel: CefrLevel;
  readonly targetLang: string;
  readonly nativeLang: string;
  readonly sourceUrl: string;
  readonly sourceTitle: string;
  readonly videoTimestampSec?: number;
  readonly fromCache: boolean;
  readonly imageHash?: string;
  readonly starred?: boolean;
}

export interface SceneHistorySummary {
  readonly imageHash: string;
  readonly updatedAt: string;
  readonly starred: boolean;
  readonly sourceUrl: string;
  readonly sourceTitle: string;
  readonly cefrLevel: CefrLevel;
  readonly targetLang: string;
  readonly nativeLang: string;
  readonly pinCount: number;
  readonly summaryTarget: string;
  readonly thumbnailDataUrl: string;
  readonly variantCount: number;
  readonly videoTimestampSec?: number;
}

export interface HistoryStorageStats {
  readonly sceneCount: number;
  readonly starredCount: number;
  readonly usageBytes?: number;
}

export type ContentToBgMessage =
  | {
      readonly kind: 'ANALYZE_IMAGE_URL';
      readonly srcUrl: string;
      readonly fallbackRect?: CropRect;
      readonly cefrLevelOverride?: CefrLevel;
      readonly sourceUrl: string;
      readonly sourceTitle: string;
      readonly subtitleContext?: string;
      readonly videoTimestampSec?: number;
    }
  | {
      readonly kind: 'ANALYZE_DATA_URL';
      readonly imageDataUrl: string;
      readonly cefrLevelOverride?: CefrLevel;
      readonly sourceUrl: string;
      readonly sourceTitle: string;
      readonly subtitleContext?: string;
      readonly videoTimestampSec?: number;
    }
  | {
      readonly kind: 'CAPTURE_VISIBLE_RECT';
      readonly rect: CropRect;
      readonly cefrLevelOverride?: CefrLevel;
      readonly sourceUrl: string;
      readonly sourceTitle: string;
      readonly subtitleContext?: string;
      readonly videoTimestampSec?: number;
    }
  | {
      readonly kind: 'SAVE_CARD';
      readonly annotation: SceneAnnotation;
      readonly imageDataUrl: string;
      readonly targetLang: string;
      readonly nativeLang: string;
      readonly sourceUrl: string;
      readonly sourceTitle: string;
      readonly videoTimestampSec?: number;
    }
  | { readonly kind: 'DELETE_CARD'; readonly cardId: string }
  | { readonly kind: 'LIST_CARDS' }
  | { readonly kind: 'GET_SETTINGS' }
  | { readonly kind: 'SAVE_SETTINGS'; readonly settings: ExtensionSettings }
  | { readonly kind: 'MERGE_CARDS'; readonly cards: readonly SavedCard[] }
  | { readonly kind: 'OPEN_DEMO_TAB' }
  | { readonly kind: 'TRIGGER_POPUP_SETTINGS_HINT' }
  | { readonly kind: 'LIST_HISTORY' }
  | { readonly kind: 'GET_HISTORY_SCENE'; readonly imageHash: string; readonly variantKey?: string }
  | { readonly kind: 'TOGGLE_HISTORY_STAR'; readonly imageHash: string }
  | { readonly kind: 'DELETE_HISTORY_SCENE'; readonly imageHash: string }
  | { readonly kind: 'CLEAR_UNSTARRED_HISTORY' }
  | { readonly kind: 'GET_HISTORY_STATS' };

export type BgToContentMessage =
  | { readonly kind: 'START_REGION_SELECT' }
  | { readonly kind: 'CAPTURE_ACTIVE_VIDEO' }
  | { readonly kind: 'TRIGGER_CONTEXT_CAPTURE'; readonly srcUrl?: string; readonly mediaType?: string }
  | { readonly kind: 'SHOW_SAMPLE_SCENE' }
  | { readonly kind: 'SHOW_HISTORY_SCENE'; readonly payload: AnalyzeSuccessPayload };

export type AnalyzeResponse = Result<AnalyzeSuccessPayload, AppError>;
export type CropAndAnalyzeResponse = AnalyzeResponse;
export type SaveCardResponse = Result<SavedCard, AppError>;

export interface MergeCardsResponse {
  readonly addedCount: number;
  readonly skippedCount: number;
  readonly total: number;
}

export function isBoxValid(box: NormalizedBox): boolean {
  return box.ymin < box.ymax && box.xmin < box.xmax;
}
