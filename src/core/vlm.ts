import { z } from 'zod';
import {
  err,
  getActiveApiKey,
  ok,
  CefrLevelSchema,
  SceneSummarySchema,
  VocabCategorySchema,
  type AppError,
  type ExtensionSettings,
  type Result,
  type SceneAnalysis,
  type SceneAnnotation,
} from './schema';
import { buildAnalysisPrompt, type BoxCoordinateFormat } from './prompt';
import { filterAndDedupeAnnotations, normalizeBox } from './geometry';

export interface AnalyzeImageRequest {
  readonly imageBase64: string;
  readonly mimeType: string;
  readonly subtitleContext?: string;
}

const RawAnnotationSchema = z.object({
  id: z.string().min(1).optional(),
  box: z.object({
    ymin: z.number(),
    xmin: z.number(),
    ymax: z.number(),
    xmax: z.number(),
  }),
  term: z.string().min(1),
  lemma: z.string().min(1).optional(),
  part_of_speech: z.string().min(1).default('noun'),
  cefr_level: CefrLevelSchema.default('B1'),
  pronunciation_ipa: z.string().default(''),
  native_translation: z.string().min(1),
  example_sentence: z.string().min(1),
  category: VocabCategorySchema.default('object'),
  pedagogical_priority: z.number().finite().min(0).max(1).default(0.7),
  confidence: z.number().finite().min(0).max(1).default(0.8),
});

const RawAnalysisResponseSchema = z.object({
  schema_version: z.literal('1.0').optional(),
  scene: SceneSummarySchema,
  annotations: z.array(RawAnnotationSchema),
});

const GeminiEnvelopeSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(z.object({ text: z.string().optional() })).optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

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

function finalizeAnalysis(
  rawJson: unknown,
  boxFormat: BoxCoordinateFormat,
  maxItems: number,
): Result<SceneAnalysis, AppError> {
  const parsed = RawAnalysisResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    return err({
      kind: 'invalid_response',
      message: 'Model JSON did not match the Pinword schema.',
    });
  }

  const normalized: SceneAnnotation[] = [];
  parsed.data.annotations.forEach((raw, idx) => {
    const box = normalizeBox(raw.box, boxFormat);
    if (!box) return;
    normalized.push({
      id: raw.id ?? `pin_${String(idx + 1).padStart(2, '0')}`,
      box,
      term: raw.term.trim(),
      lemma: (raw.lemma ?? raw.term).trim(),
      part_of_speech: raw.part_of_speech,
      cefr_level: raw.cefr_level,
      pronunciation_ipa: raw.pronunciation_ipa,
      native_translation: raw.native_translation.trim(),
      example_sentence: raw.example_sentence.trim(),
      category: raw.category,
      pedagogical_priority: raw.pedagogical_priority,
      confidence: raw.confidence,
    });
  });

  const annotations = filterAndDedupeAnnotations(normalized, { maxItems });
  if (annotations.length === 0) {
    return err({
      kind: 'empty_scene',
      message: 'No clear vocabulary regions were found in this image.',
    });
  }

  return ok({
    schema_version: '1.0',
    scene: parsed.data.scene,
    annotations,
  });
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
          cefr_level: { type: 'STRING' },
          pronunciation_ipa: { type: 'STRING' },
          native_translation: { type: 'STRING' },
          example_sentence: { type: 'STRING' },
          category: { type: 'STRING' },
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
  const model = encodeURIComponent(settings.geminiModel.trim());
  const url = `${base}/models/${model}:generateContent`;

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
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_RESPONSE_SCHEMA,
        },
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

  const envelope = GeminiEnvelopeSchema.safeParse(bodyJson);
  const text = envelope.success
    ? envelope.data.candidates?.[0]?.content?.parts?.[0]?.text
    : undefined;
  if (!text) {
    return err({ kind: 'invalid_response', message: 'Gemini response contained no content text.' });
  }

  const extracted = extractJsonObject(text);
  if (extracted.kind === 'err') return extracted;

  return finalizeAnalysis(extracted.value, 'gemini_1000', settings.maxItems);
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
  const url = `${base}/chat/completions`;
  const dataUrl = `data:${req.mimeType};base64,${req.imageBase64}`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: settings.openaiModel.trim(),
        temperature: 0.2,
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
    return err({ kind: 'invalid_response', message: 'Provider returned malformed JSON envelope.' });
  }

  const envelope = OpenAiEnvelopeSchema.safeParse(bodyJson);
  const text = envelope.success ? envelope.data.choices?.[0]?.message?.content : undefined;
  if (!text) {
    return err({ kind: 'invalid_response', message: 'Provider response contained no message content.' });
  }

  const extracted = extractJsonObject(text);
  if (extracted.kind === 'err') return extracted;

  return finalizeAnalysis(extracted.value, 'unit_float', settings.maxItems);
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
