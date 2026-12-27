import { z } from 'zod';

export const CefrLevelSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
export type CefrLevel = z.infer<typeof CefrLevelSchema>;

export const VocabCategorySchema = z.enum([
  'object',
  'part',
  'material',
  'action_state',
]);
export type VocabCategory = z.infer<typeof VocabCategorySchema>;

export const NormalizedBoxSchema = z
  .object({
    ymin: z.number().finite().min(0).max(1),
    xmin: z.number().finite().min(0).max(1),
    ymax: z.number().finite().min(0).max(1),
    xmax: z.number().finite().min(0).max(1),
  })
  .refine((b) => b.ymin < b.ymax && b.xmin < b.xmax, {
    message: 'Bounding box must satisfy ymin < ymax and xmin < xmax',
  });
export type NormalizedBox = z.infer<typeof NormalizedBoxSchema>;

export const SceneAnnotationSchema = z.object({
  id: z.string().min(1),
  box: NormalizedBoxSchema,
  term: z.string().min(1),
  lemma: z.string().min(1),
  part_of_speech: z.string().min(1),
  cefr_level: CefrLevelSchema,
  pronunciation_ipa: z.string(),
  native_translation: z.string().min(1),
  example_sentence: z.string().min(1),
  category: VocabCategorySchema,
  pedagogical_priority: z.number().finite().min(0).max(1),
  confidence: z.number().finite().min(0).max(1),
});
export type SceneAnnotation = z.infer<typeof SceneAnnotationSchema>;

export const SceneSummarySchema = z.object({
  summary_target_lang: z.string().min(1),
  summary_native_lang: z.string().min(1),
  detected_setting: z.string().min(1),
});

export const SceneAnalysisSchema = z.object({
  schema_version: z.literal('1.0'),
  scene: SceneSummarySchema,
  annotations: z.array(SceneAnnotationSchema),
});
export type SceneAnalysis = z.infer<typeof SceneAnalysisSchema>;

export const SavedCardSchema = z.object({
  id: z.string().min(1),
  created_at: z.string().min(1),
  term: z.string().min(1),
  lemma: z.string().min(1),
  part_of_speech: z.string().min(1),
  cefr_level: CefrLevelSchema,
  pronunciation_ipa: z.string(),
  native_translation: z.string().min(1),
  example_sentence: z.string().min(1),
  category: VocabCategorySchema,
  target_lang: z.string().min(1),
  native_lang: z.string().min(1),
  thumbnail_data_url: z.string(),
  source_url: z.string(),
  source_title: z.string(),
  video_timestamp_sec: z.number().int().nonnegative().optional(),
  box: NormalizedBoxSchema,
});
export type SavedCard = z.infer<typeof SavedCardSchema>;

export const ExportArchiveV1Schema = z.object({
  schema_version: z.literal('1.0'),
  exported_at: z.string().min(1),
  cards: z.array(SavedCardSchema),
});
export type ExportArchiveV1 = z.infer<typeof ExportArchiveV1Schema>;

export const ProviderKindSchema = z.enum(['gemini', 'openai_compatible']);
export type ProviderKind = z.infer<typeof ProviderKindSchema>;

export const RevealModeSchema = z.enum([
  'attention_aware',
  'always_open',
  'pill_only',
]);
export type RevealMode = z.infer<typeof RevealModeSchema>;

export const ThemeModeSchema = z.enum(['dark', 'light', 'system']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const ThinkingEffortSchema = z.enum(['default', 'minimal', 'low', 'medium', 'high']);
export type ThinkingEffort = z.infer<typeof ThinkingEffortSchema>;

export const SUPPORTED_LANGUAGES = [
  'English',
  'Simplified Chinese',
  'Traditional Chinese',
  'Japanese',
  'Korean',
  'Spanish',
  'French',
  'German',
  'Italian',
  'Portuguese',
] as const;
export const SupportedLanguageSchema = z.enum(SUPPORTED_LANGUAGES);
export type SupportedLanguage = z.infer<typeof SupportedLanguageSchema>;

export const ExtensionSettingsSchema = z.object({
  provider: ProviderKindSchema.default('gemini'),
  geminiApiKey: z.string().default(''),
  geminiBaseUrl: z.string().min(1).default('https://generativelanguage.googleapis.com/v1beta'),
  geminiModel: z.string().min(1).default('gemini-flash-latest'),
  openaiApiKey: z.string().default(''),
  openaiBaseUrl: z.string().min(1).default('https://api.openai.com/v1'),
  openaiModel: z.string().min(1).default('gpt-6-luna'),
  thinkingEffort: ThinkingEffortSchema.default('default'),
  targetLang: SupportedLanguageSchema.default('English'),
  nativeLang: SupportedLanguageSchema.default('Simplified Chinese'),
  cefrLevel: CefrLevelSchema.default('B1'),
  revealMode: RevealModeSchema.default('attention_aware'),
  maxItems: z.number().int().min(3).max(12).default(8),
  youtubeButtonEnabled: z.boolean().default(true),
  saveHistory: z.boolean().default(true),
  theme: ThemeModeSchema.default('system'),
});
export type ExtensionSettings = z.infer<typeof ExtensionSettingsSchema>;

export const SceneHistoryVariantSchema = z.object({
  variantKey: z.string().min(1),
  cefrLevel: CefrLevelSchema,
  targetLang: z.string().min(1),
  nativeLang: z.string().min(1),
  analysis: SceneAnalysisSchema,
  analyzedAt: z.string().min(1),
});
export type SceneHistoryVariant = z.infer<typeof SceneHistoryVariantSchema>;

export const SceneHistoryMetaSchema = z.object({
  imageHash: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  starred: z.boolean().default(false),
  sourceUrl: z.string(),
  sourceTitle: z.string(),
  videoTimestampSec: z.number().int().nonnegative().optional(),
  latestVariantKey: z.string().min(1),
  variants: z.record(z.string(), SceneHistoryVariantSchema),
});
export type SceneHistoryMeta = z.infer<typeof SceneHistoryMetaSchema>;

export const DEFAULT_SETTINGS: ExtensionSettings = ExtensionSettingsSchema.parse({});

export function getActiveApiKey(settings: ExtensionSettings): string {
  switch (settings.provider) {
    case 'gemini':
      return settings.geminiApiKey;
    case 'openai_compatible':
      return settings.openaiApiKey;
    default: {
      const _exhaustive: never = settings.provider;
      return _exhaustive;
    }
  }
}

export function parseSettingsWithMigration(raw: unknown): ExtensionSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return DEFAULT_SETTINGS;
  }

  const migrated: Record<string, unknown> = { ...raw };
  const legacyKey = typeof migrated.apiKey === 'string' ? migrated.apiKey : '';
  if (legacyKey.trim().length > 0) {
    const provider = migrated.provider === 'openai_compatible' ? 'openai_compatible' : 'gemini';
    if (
      provider === 'gemini' &&
      (typeof migrated.geminiApiKey !== 'string' || migrated.geminiApiKey.trim().length === 0)
    ) {
      migrated.geminiApiKey = legacyKey;
    } else if (
      provider === 'openai_compatible' &&
      (typeof migrated.openaiApiKey !== 'string' || migrated.openaiApiKey.trim().length === 0)
    ) {
      migrated.openaiApiKey = legacyKey;
    }
  }
  delete migrated.apiKey;

  if (!SupportedLanguageSchema.safeParse(migrated.targetLang).success) {
    delete migrated.targetLang;
  }
  if (!SupportedLanguageSchema.safeParse(migrated.nativeLang).success) {
    delete migrated.nativeLang;
  }
  if (!ThemeModeSchema.safeParse(migrated.theme).success) {
    delete migrated.theme;
  }
  if (!ThinkingEffortSchema.safeParse(migrated.thinkingEffort).success) {
    delete migrated.thinkingEffort;
  }

  const parsed = ExtensionSettingsSchema.safeParse(migrated);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export type AppError =
  | { readonly kind: 'missing_key'; readonly message: string }
  | { readonly kind: 'auth_failed'; readonly status: number; readonly message: string }
  | { readonly kind: 'rate_limited'; readonly status: number; readonly message: string }
  | { readonly kind: 'network'; readonly message: string }
  | { readonly kind: 'invalid_response'; readonly message: string }
  | { readonly kind: 'drm_protected'; readonly message: string }
  | { readonly kind: 'capture_failed'; readonly message: string }
  | { readonly kind: 'empty_scene'; readonly message: string };

export type Result<T, E> =
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'err'; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { kind: 'ok', value };
}

export function err<E>(error: E): Result<never, E> {
  return { kind: 'err', error };
}
