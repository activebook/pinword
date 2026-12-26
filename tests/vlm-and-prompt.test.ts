import { describe, expect, it } from 'vitest';
import { buildAnalysisPrompt } from '../src/core/prompt';
import {
  DEFAULT_SETTINGS,
  parseSettingsWithMigration,
  type ExtensionSettings,
} from '../src/core/schema';
import { analyzeSceneWithVlm, extractJsonObject } from '../src/core/vlm';

const SAMPLE_REQ = {
  imageBase64: 'YWJj',
  mimeType: 'image/jpeg',
};

const VALID_GEMINI_BODY = JSON.stringify({
  schema_version: '1.0',
  scene: {
    summary_target_lang: 'A quiet wooden desk.',
    summary_native_lang: '一张安静的木质书桌。',
    detected_setting: 'home_office',
  },
  annotations: [
    {
      id: 'pin_01',
      box: { ymin: 200, xmin: 300, ymax: 600, xmax: 700 },
      term: 'mechanical keyboard',
      lemma: 'mechanical keyboard',
      part_of_speech: 'noun',
      cefr_level: 'B2',
      pronunciation_ipa: '/məˈkænɪkəl ˈkiːbɔːrd/',
      native_translation: '机械键盘',
      example_sentence: 'A compact mechanical keyboard sits in the center of the desk.',
      category: 'object',
      pedagogical_priority: 0.92,
      confidence: 0.95,
    },
  ],
});

const VALID_OPENAI_BODY = JSON.stringify({
  schema_version: '1.0',
  scene: {
    summary_target_lang: 'A sunny kitchen counter.',
    summary_native_lang: '阳光明媚的厨房台面。',
    detected_setting: 'kitchen',
  },
  annotations: [
    {
      id: 'pin_01',
      box: { ymin: 0.15, xmin: 0.25, ymax: 0.55, xmax: 0.65 },
      term: 'cast-iron skillet',
      lemma: 'skillet',
      part_of_speech: 'noun',
      cefr_level: 'C1',
      pronunciation_ipa: '/ˈkæst aɪərn ˈskɪlɪt/',
      native_translation: '铸铁煎锅',
      example_sentence: 'The cast-iron skillet gleams beside the gas burner.',
      category: 'material',
      pedagogical_priority: 0.9,
      confidence: 0.93,
    },
  ],
});

function jsonResponse(payload: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('prompt builder', () => {
  it('includes target/native languages, CEFR level, coordinate spec, and optional subtitles', () => {
    const prompt = buildAnalysisPrompt({
      targetLang: 'English',
      nativeLang: 'Japanese',
      cefrLevel: 'C1',
      maxItems: 8,
      boxFormat: 'gemini_1000',
      subtitleContext: 'We are blooming the coffee grounds slowly.',
    });
    expect(prompt.systemPrompt).toContain('0 to 1000');
    expect(prompt.userPrompt).toContain('English');
    expect(prompt.userPrompt).toContain('Japanese');
    expect(prompt.userPrompt).toContain('C1');
    expect(prompt.userPrompt).toContain('blooming the coffee grounds');
  });
});

describe('extractJsonObject', () => {
  it('parses fenced markdown JSON and rejects garbage', () => {
    const fenced = '```json\n{"ok":true}\n```';
    const res = extractJsonObject(fenced);
    expect(res.kind).toBe('ok');
    expect(extractJsonObject('not json at all').kind).toBe('err');
  });
});

describe('VLM adapters & error handling (AC-4)', () => {
  const secretKey = 'super-secret-api-key-12345';
  const otherKey = 'other-provider-key-99999';

  it('returns missing_key immediately when active provider key is blank', async () => {
    const res = await analyzeSceneWithVlm(SAMPLE_REQ, {
      ...DEFAULT_SETTINGS,
      provider: 'gemini',
      geminiApiKey: '   ',
      openaiApiKey: otherKey,
    });
    expect(res.kind).toBe('err');
    if (res.kind === 'err') {
      expect(res.error.kind).toBe('missing_key');
    }
  });

  it('parses Gemini 0-1000 response, uses custom geminiBaseUrl, and sends only geminiApiKey', async () => {
    const settings: ExtensionSettings = {
      ...DEFAULT_SETTINGS,
      provider: 'gemini',
      geminiApiKey: secretKey,
      geminiBaseUrl: 'https://proxy.example.com/v1beta/',
      geminiModel: 'gemini-flash-lite-latest',
      openaiApiKey: otherKey,
    };
    let capturedUrl = '';
    let capturedHeader: string | null = null;
    const res = await analyzeSceneWithVlm(SAMPLE_REQ, settings, async (url, init) => {
      capturedUrl = String(url);
      capturedHeader = new Headers(init?.headers).get('x-goog-api-key');
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: VALID_GEMINI_BODY }] } }],
      });
    });

    expect(capturedUrl).toBe('https://proxy.example.com/v1beta/models/gemini-flash-lite-latest:generateContent');
    expect(capturedHeader).toBe(secretKey);
    expect(res.kind).toBe('ok');
    if (res.kind === 'ok') {
      expect(res.value.annotations[0]?.box).toEqual({
        ymin: 0.2,
        xmin: 0.3,
        ymax: 0.6,
        xmax: 0.7,
      });
    }
  });

  it('parses OpenAI-compatible response including fenced JSON and sends only openaiApiKey', async () => {
    const settings: ExtensionSettings = {
      ...DEFAULT_SETTINGS,
      provider: 'openai_compatible',
      geminiApiKey: otherKey,
      openaiApiKey: secretKey,
      openaiBaseUrl: 'https://openrouter.ai/api/v1/',
    };
    let capturedUrl = '';
    let capturedAuth: string | null = null;
    const res = await analyzeSceneWithVlm(SAMPLE_REQ, settings, async (url, init) => {
      capturedUrl = String(url);
      capturedAuth = new Headers(init?.headers).get('authorization');
      return jsonResponse({
        choices: [{ message: { content: `\`\`\`json\n${VALID_OPENAI_BODY}\n\`\`\`` } }],
      });
    });

    expect(capturedUrl).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(capturedAuth).toBe(`Bearer ${secretKey}`);
    expect(res.kind).toBe('ok');
    if (res.kind === 'ok') {
      expect(res.value.annotations[0]?.term).toBe('cast-iron skillet');
    }
  });

  it('maps HTTP 401, HTTP 429, malformed JSON, and network errors without leaking API key', async () => {
    const settings: ExtensionSettings = {
      ...DEFAULT_SETTINGS,
      provider: 'gemini',
      geminiApiKey: secretKey,
    };

    const r401 = await analyzeSceneWithVlm(SAMPLE_REQ, settings, async () => jsonResponse({}, 401));
    expect(r401.kind === 'err' && r401.error.kind === 'auth_failed').toBe(true);
    if (r401.kind === 'err') expect(r401.error.message).not.toContain(secretKey);

    const r429 = await analyzeSceneWithVlm(SAMPLE_REQ, settings, async () => jsonResponse({}, 429));
    expect(r429.kind === 'err' && r429.error.kind === 'rate_limited').toBe(true);

    const rBad = await analyzeSceneWithVlm(SAMPLE_REQ, settings, async () =>
      jsonResponse({ candidates: [{ content: { parts: [{ text: 'oops not json' }] } }] }),
    );
    expect(rBad.kind === 'err' && rBad.error.kind === 'invalid_response').toBe(true);

    const rNet = await analyzeSceneWithVlm(SAMPLE_REQ, settings, async () => {
      throw new Error(`Request failed for ${secretKey}`);
    });
    expect(rNet.kind === 'err' && rNet.error.kind === 'network').toBe(true);
    if (rNet.kind === 'err') expect(rNet.error.message).not.toContain(secretKey);
  });
});

describe('parseSettingsWithMigration', () => {
  it('migrates legacy apiKey to active provider without overwriting existing dedicated keys', () => {
    const gem = parseSettingsWithMigration({ provider: 'gemini', apiKey: 'legacy-gem' });
    expect(gem.geminiApiKey).toBe('legacy-gem');
    expect(gem.openaiApiKey).toBe('');

    const oai = parseSettingsWithMigration({ provider: 'openai_compatible', apiKey: 'legacy-oai' });
    expect(oai.openaiApiKey).toBe('legacy-oai');
    expect(oai.geminiApiKey).toBe('');

    const keepExisting = parseSettingsWithMigration({
      provider: 'gemini',
      apiKey: 'legacy-gem',
      geminiApiKey: 'new-gem',
    });
    expect(keepExisting.geminiApiKey).toBe('new-gem');
  });
});
