import { z } from 'zod';
import {
  err,
  getActiveApiKey,
  ok,
  SceneAnalysisSchema,
  type AppError,
  type CefrLevel,
  type ExtensionSettings,
  type Result,
  type SceneAnalysis,
  type SceneAnnotation,
  type ThinkingEffort,
  type VocabCategory,
} from './schema';
import { buildAnalysisPrompt, type BoxCoordinateFormat } from './prompt';
import { filterAndDedupeAnnotations, normalizeBox } from './geometry';

export interface AnalyzeImageRequest {
  readonly imageBase64: string;
  readonly mimeType: string;
  readonly subtitleContext?: string;
}

const GeminiEnvelopeSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(
                z.object({
                  text: z.string().optional(),
                  thought: z.boolean().optional(),
                }),
              )
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

function extractGeminiResponseText(bodyJson: unknown): string | undefined {
  const envelope = GeminiEnvelopeSchema.safeParse(bodyJson);
  if (!envelope.success) return undefined;
  const parts = envelope.data.candidates?.[0]?.content?.parts ?? [];
  const finalPart = parts.find(
    (p) => !p.thought && typeof p.text === 'string' && p.text.trim().length > 0,
  );
  if (finalPart?.text) return finalPart.text;
  return parts.find((p) => typeof p.text === 'string' && p.text.trim().length > 0)?.text;
}

function buildGeminiThinkingConfig(
  model: string,
  effort: ThinkingEffort,
): Record<string, unknown> | undefined {
  if (effort === 'default') return undefined;
  if (/gemini-2\.5/i.test(model)) {
    const budgetMap: Record<Exclude<ThinkingEffort, 'default'>, number> = {
      minimal: 0,
      low: 512,
      medium: 2048,
      high: 8192,
    };
    return { thinkingBudget: budgetMap[effort] };
  }
  return { thinkingLevel: effort };
}

function isOpenAiReasoningModel(model: string): boolean {
  const bare = model.trim().split('/').pop() ?? model.trim();
  return /^(?:o[134](?:\b|-)|gpt-[56](?:\b|[.-]))/i.test(bare);
}

const OpenAiEnvelopeSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z
          .object({
            content: z.string().nullable().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

export function extractJsonObject(rawText: string): Result<unknown, AppError> {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced && fenced[1] ? fenced[1].trim() : trimmed;

  const tryParse = (text: string): Result<unknown, AppError> => {
    try {
      return ok(JSON.parse(text));
    } catch {
      return err({ kind: 'invalid_response', message: 'Model returned non-JSON output.' });
    }
  };

  const direct = tryParse(candidate);
  if (direct.kind === 'ok') {
    return direct;
  }

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return tryParse(candidate.slice(firstBrace, lastBrace + 1));
  }

  return direct;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const n = Number(value.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function parseRawBox(raw: unknown): { ymin: number; xmin: number; ymax: number; xmax: number } | null {
  if (Array.isArray(raw) && raw.length >= 4) {
    const ymin = toFiniteNumber(raw[0]);
    const xmin = toFiniteNumber(raw[1]);
    const ymax = toFiniteNumber(raw[2]);
    const xmax = toFiniteNumber(raw[3]);
    if (ymin !== null && xmin !== null && ymax !== null && xmax !== null) {
      return { ymin, xmin, ymax, xmax };
    }
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const ymin = toFiniteNumber(obj.ymin ?? obj.y_min);
  const xmin = toFiniteNumber(obj.xmin ?? obj.x_min);
  const ymax = toFiniteNumber(obj.ymax ?? obj.y_max);
  const xmax = toFiniteNumber(obj.xmax ?? obj.x_max);
  if (ymin !== null && xmin !== null && ymax !== null && xmax !== null) {
    return { ymin, xmin, ymax, xmax };
  }
  return null;
}

function normalizeCefr(raw: unknown, fallback: CefrLevel): CefrLevel {
  if (typeof raw === 'string') {
    const match = raw.toUpperCase().match(/\b(A1|A2|B1|B2|C1|C2)\b/);
    if (match?.[1]) {
      const level = match[1];
      if (
        level === 'A1' ||
        level === 'A2' ||
        level === 'B1' ||
        level === 'B2' ||
        level === 'C1' ||
        level === 'C2'
      ) {
        return level;
      }
    }
  }
  return fallback;
}

function normalizeCategory(raw: unknown): VocabCategory {
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (s === 'action_state' || s === 'action' || s === 'state' || s === 'verb' || s === 'activity' || s === 'gesture') {
      return 'action_state';
    }
    if (s === 'material' || s === 'texture' || s === 'fabric' || s === 'metal' || s === 'wood') {
      return 'material';
    }
    if (s === 'part' || s === 'component' || s === 'detail' || s === 'feature') {
      return 'part';
    }
  }
  return 'object';
}

function normalizeScore(raw: unknown, fallback: number): number {
  const n = toFiniteNumber(raw);
  if (n === null) return fallback;
  let scaled = n;
  if (scaled > 1 && scaled <= 10) scaled = scaled / 10;
  else if (scaled > 10 && scaled <= 100) scaled = scaled / 100;
  return Math.min(1, Math.max(0, scaled));
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function finalizeAnalysis(
  rawJson: unknown,
  boxFormat: BoxCoordinateFormat,
  maxItems: number,
  fallbackLevel: CefrLevel,
  secretToRedact: string,
): Result<SceneAnalysis, AppError> {
  if (typeof rawJson !== 'object' || rawJson === null || Array.isArray(rawJson)) {
    return err({
      kind: 'invalid_response',
      message: 'Model JSON root must be an object.',
    });
  }

  const root = rawJson as Record<string, unknown>;
  const rawAnnotations = root.annotations;
  if (!Array.isArray(rawAnnotations)) {
    return err({
      kind: 'invalid_response',
      message: 'Model JSON did not match the Pinword schema (missing annotations array).',
    });
  }

  const rawScene =
    typeof root.scene === 'object' && root.scene !== null && !Array.isArray(root.scene)
      ? (root.scene as Record<string, unknown>)
      : {};
  const summaryTarget =
    nonEmptyString(rawScene.summary_target_lang) ?? 'Visual scene vocabulary.';
  const summaryNative =
    nonEmptyString(rawScene.summary_native_lang) ?? summaryTarget;
  const detectedSetting =
    nonEmptyString(rawScene.detected_setting) ?? 'scene';

  const normalized: SceneAnnotation[] = [];
  rawAnnotations.forEach((entry, idx) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return;
    const item = entry as Record<string, unknown>;
    const rawBox = parseRawBox(item.box ?? item.box_2d ?? item.bbox);
    if (!rawBox) return;
    const box = normalizeBox(rawBox, boxFormat);
    if (!box) return;

    const term = nonEmptyString(item.term);
    if (!term) return;
    const nativeTranslation = nonEmptyString(item.native_translation) ?? term;
    const exampleSentence = nonEmptyString(item.example_sentence) ?? term;

    normalized.push({
      id: nonEmptyString(item.id) ?? `pin_${String(idx + 1).padStart(2, '0')}`,
      box,
      term,
      lemma: nonEmptyString(item.lemma) ?? term,
      part_of_speech: nonEmptyString(item.part_of_speech) ?? 'noun',
      cefr_level: normalizeCefr(item.cefr_level, fallbackLevel),
      pronunciation_ipa: typeof item.pronunciation_ipa === 'string' ? item.pronunciation_ipa.trim() : '',
      native_translation: nativeTranslation,
      example_sentence: exampleSentence,
      category: normalizeCategory(item.category),
      pedagogical_priority: normalizeScore(item.pedagogical_priority, 0.7),
      confidence: normalizeScore(item.confidence, 0.8),
    });
  });

  if (normalized.length === 0) {
    return err({
      kind: 'invalid_response',
      message: redactSecret(
        'Model JSON did not match the Pinword schema (no valid annotated regions).',
        secretToRedact,
      ),
    });
  }

  const annotations = filterAndDedupeAnnotations(normalized, { maxItems });
  if (annotations.length === 0) {
    return err({
      kind: 'empty_scene',
      message: 'No clear vocabulary regions were found in this image.',
    });
  }

  const validated = SceneAnalysisSchema.safeParse({
    schema_version: '1.0',
    scene: {
      summary_target_lang: summaryTarget,
      summary_native_lang: summaryNative,
      detected_setting: detectedSetting,
    },
    annotations,
  });

  if (!validated.success) {
    const firstIssue = validated.error.issues[0];
    const detail = firstIssue ? `${firstIssue.path.join('.')}: ${firstIssue.message}` : 'unknown issue';
    return err({
      kind: 'invalid_response',
      message: redactSecret(`Model JSON did not match the Pinword schema (${detail}).`, secretToRedact),
    });
  }

  return ok(validated.data);
}

function redactSecret(text: string, secret: string): string {
  const cleaned = secret.trim();
  if (!cleaned) return text;
  return text.split(cleaned).join('[REDACTED]');
}

function classifyHttpError(status: number, apiKey: string, detail?: string): AppError {
  const suffix = detail ? ` (${redactSecret(detail.slice(0, 140), apiKey)})` : '';
  if (status === 401 || status === 403) {
    return {
      kind: 'auth_failed',
      status,
      message: `API authentication failed (HTTP ${status}). Check your key in Settings.${suffix}`,
    };
  }
  if (status === 429) {
    return {
      kind: 'rate_limited',
      status,
      message: `Rate limit reached (HTTP 429). Wait a moment and retry.`,
    };
  }
  return {
    kind: 'invalid_response',
    message: `VLM provider returned HTTP ${status}.${suffix}`,
  };
}

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['schema_version', 'scene', 'annotations'],
  properties: {
    schema_version: { type: 'STRING' },
    scene: {
      type: 'OBJECT',
      required: ['summary_target_lang', 'summary_native_lang', 'detected_setting'],
      properties: {
        summary_target_lang: { type: 'STRING' },
        summary_native_lang: { type: 'STRING' },
        detected_setting: { type: 'STRING' },
      },
    },
    annotations: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: [
          'id',
          'box',
          'term',
          'lemma',
          'part_of_speech',
          'cefr_level',
          'pronunciation_ipa',
          'native_translation',
          'example_sentence',
          'category',
          'pedagogical_priority',
          'confidence',
        ],
        properties: {
          id: { type: 'STRING' },
          box: {
            type: 'OBJECT',
            required: ['ymin', 'xmin', 'ymax', 'xmax'],
            properties: {
              ymin: { type: 'NUMBER' },
              xmin: { type: 'NUMBER' },
              ymax: { type: 'NUMBER' },
              xmax: { type: 'NUMBER' },
            },
          },
          term: { type: 'STRING' },
          lemma: { type: 'STRING' },
          part_of_speech: { type: 'STRING' },
          cefr_level: { type: 'STRING', enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] },
          pronunciation_ipa: { type: 'STRING' },
          native_translation: { type: 'STRING' },
          example_sentence: { type: 'STRING' },
          category: { type: 'STRING', enum: ['object', 'part', 'material', 'action_state'] },
          pedagogical_priority: { type: 'NUMBER' },
          confidence: { type: 'NUMBER' },
        },
      },
    },
  },
};

async function callGemini(
  req: AnalyzeImageRequest,
  settings: ExtensionSettings,
  fetchImpl: typeof fetch,
): Promise<Result<SceneAnalysis, AppError>> {
  const prompt = buildAnalysisPrompt({
    targetLang: settings.targetLang,
    nativeLang: settings.nativeLang,
    cefrLevel: settings.cefrLevel,
    maxItems: settings.maxItems,
    boxFormat: 'gemini_1000',
    subtitleContext: req.subtitleContext,
  });

  const apiKey = settings.geminiApiKey.trim();
  const base = settings.geminiBaseUrl.trim().replace(/\/+$/, '');
  const modelName = settings.geminiModel.trim();
  const model = encodeURIComponent(modelName);
  const url = `${base}/models/${model}:generateContent`;
  const thinkingConfig = buildGeminiThinkingConfig(modelName, settings.thinkingEffort);
  const generationConfig: Record<string, unknown> = {
    temperature: 0.2,
    responseMimeType: 'application/json',
    responseSchema: GEMINI_RESPONSE_SCHEMA,
  };
  if (thinkingConfig) {
    generationConfig.thinkingConfig = thinkingConfig;
  }

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: prompt.systemPrompt }] },
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt.userPrompt },
              {
                inlineData: {
                  mimeType: req.mimeType,
                  data: req.imageBase64,
                },
              },
            ],
          },
        ],
        generationConfig,
      }),
    });
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : 'Network request failed';
    return err({ kind: 'network', message: redactSecret(rawMsg, apiKey) });
  }

  if (!response.ok) {
    return err(classifyHttpError(response.status, apiKey));
  }

  let bodyJson: unknown;
  try {
    bodyJson = await response.json();
  } catch {
    return err({ kind: 'invalid_response', message: 'Gemini returned malformed JSON envelope.' });
  }

  const text = extractGeminiResponseText(bodyJson);
  if (!text) {
    return err({ kind: 'invalid_response', message: 'Gemini response contained no content text.' });
  }

  const extracted = extractJsonObject(text);
  if (extracted.kind === 'err') return extracted;

  return finalizeAnalysis(extracted.value, 'gemini_1000', settings.maxItems, settings.cefrLevel, apiKey);
}

async function callOpenAiCompatible(
  req: AnalyzeImageRequest,
  settings: ExtensionSettings,
  fetchImpl: typeof fetch,
): Promise<Result<SceneAnalysis, AppError>> {
  const prompt = buildAnalysisPrompt({
    targetLang: settings.targetLang,
    nativeLang: settings.nativeLang,
    cefrLevel: settings.cefrLevel,
    maxItems: settings.maxItems,
    boxFormat: 'unit_float',
    subtitleContext: req.subtitleContext,
  });

  const apiKey = settings.openaiApiKey.trim();
  const base = settings.openaiBaseUrl.trim().replace(/\/+$/, '');
  const modelName = settings.openaiModel.trim();
  const url = `${base}/chat/completions`;
  const dataUrl = `data:${req.mimeType};base64,${req.imageBase64}`;
  const effort = settings.thinkingEffort;
  const payload: Record<string, unknown> = {
    model: modelName,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: prompt.systemPrompt },
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt.userPrompt },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
  };

  if (effort !== 'default') {
    payload.reasoning_effort = effort === 'minimal' ? 'none' : effort;
  }
  const reasoningActive =
    effort === 'low' ||
    effort === 'medium' ||
    effort === 'high' ||
    (effort === 'default' && isOpenAiReasoningModel(modelName));
  if (!reasoningActive) {
    payload.temperature = 0.2;
  }

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : 'Network request failed';
    return err({ kind: 'network', message: redactSecret(rawMsg, apiKey) });
  }

  if (!response.ok) {
    return err(classifyHttpError(response.status, apiKey));
  }

  let bodyJson: unknown;
  try {
    bodyJson = await response.json();
  } catch {
    return err({ kind: 'invalid_response', message: 'Provider returned malformed JSON envelope.' });
  }

  const envelope = OpenAiEnvelopeSchema.safeParse(bodyJson);
  const text = envelope.success ? envelope.data.choices?.[0]?.message?.content : undefined;
  if (!text) {
    return err({ kind: 'invalid_response', message: 'Provider response contained no message content.' });
  }

  const extracted = extractJsonObject(text);
  if (extracted.kind === 'err') return extracted;

  return finalizeAnalysis(extracted.value, 'unit_float', settings.maxItems, settings.cefrLevel, apiKey);
}

export async function analyzeSceneWithVlm(
  req: AnalyzeImageRequest,
  settings: ExtensionSettings,
  fetchImpl: typeof fetch = fetch,
): Promise<Result<SceneAnalysis, AppError>> {
  const activeKey = getActiveApiKey(settings);
  if (activeKey.trim().length === 0) {
    return err({
      kind: 'missing_key',
      message: 'Add your API key in Settings to scan live images.',
    });
  }

  switch (settings.provider) {
    case 'gemini':
      return callGemini(req, settings, fetchImpl);
    case 'openai_compatible':
      return callOpenAiCompatible(req, settings, fetchImpl);
    default: {
      const _exhaustive: never = settings.provider;
      return _exhaustive;
    }
  }
}
