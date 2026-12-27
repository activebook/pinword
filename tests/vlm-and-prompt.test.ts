import { describe, expect, it } from 'vitest';
import { buildAnalysisPrompt } from '../src/core/prompt';
import {
  DEFAULT_SETTINGS,
  SUPPORTED_LANGUAGES,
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

  it('produces distinct pedagogical guidance for each individual CEFR level A1-C2', () => {
    const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
    const prompts = levels.map(
      (cefrLevel) =>
        buildAnalysisPrompt({
          targetLang: 'English',
          nativeLang: 'Simplified Chinese',
          cefrLevel,
          maxItems: 8,
          boxFormat: 'gemini_1000',
        }).userPrompt,
    );
    expect(new Set(prompts).size).toBe(6);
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

  it('caps supported languages at 10 and falls back unsupported legacy languages while preserving keys', () => {
    expect(SUPPORTED_LANGUAGES.length).toBeLessThanOrEqual(10);
    const migrated = parseSettingsWithMigration({
      provider: 'gemini',
      geminiApiKey: 'keep-me',
      targetLang: 'Klingon',
      nativeLang: 'Esperanto',
    });
    expect(migrated.geminiApiKey).toBe('keep-me');
    expect(migrated.targetLang).toBe(DEFAULT_SETTINGS.targetLang);
    expect(migrated.nativeLang).toBe(DEFAULT_SETTINGS.nativeLang);
  });

  it('defaults theme to system, preserves dark/light, and falls back invalid theme values', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('system');
    expect(parseSettingsWithMigration({ theme: 'dark', geminiApiKey: 'k0' }).theme).toBe('dark');
    expect(parseSettingsWithMigration({ theme: 'light', geminiApiKey: 'k1' }).theme).toBe('light');
    expect(parseSettingsWithMigration({ theme: 'system', geminiApiKey: 'k2' }).theme).toBe('system');
    const fallback = parseSettingsWithMigration({ theme: 'neon', geminiApiKey: 'k3' });
    expect(fallback.theme).toBe('system');
    expect(fallback.geminiApiKey).toBe('k3');
  });

  it('uses updated default models and defaults thinkingEffort to default with safe fallback', () => {
    expect(DEFAULT_SETTINGS.geminiModel).toBe('gemini-flash-latest');
    expect(DEFAULT_SETTINGS.openaiModel).toBe('gpt-6-luna');
    expect(DEFAULT_SETTINGS.thinkingEffort).toBe('default');
    expect(parseSettingsWithMigration({ thinkingEffort: 'low' }).thinkingEffort).toBe('low');
    expect(parseSettingsWithMigration({ thinkingEffort: 'turbo' }).thinkingEffort).toBe('default');
  });
});

describe('thinking effort and reasoning model payloads', () => {
  it('omits thinkingConfig on default and selects thinkingLevel vs thinkingBudget by model', async () => {
    const captureBody = async (model: string, thinkingEffort: ExtensionSettings['thinkingEffort']) => {
      let sent: Record<string, unknown> = {};
      await analyzeSceneWithVlm(
        SAMPLE_REQ,
        {
          ...DEFAULT_SETTINGS,
          provider: 'gemini',
          geminiApiKey: 'test-key',
          geminiModel: model,
          thinkingEffort,
        },
        async (_url, init) => {
          sent = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
          return jsonResponse({
            candidates: [{ content: { parts: [{ text: VALID_GEMINI_BODY }] } }],
          });
        },
      );
      return sent.generationConfig as Record<string, unknown>;
    };

    const defCfg = await captureBody('gemini-flash-latest', 'default');
    expect(defCfg.thinkingConfig).toBeUndefined();

    const latestLow = await captureBody('gemini-flash-latest', 'low');
    expect(latestLow.thinkingConfig).toEqual({ thinkingLevel: 'low' });

    const legacyMin = await captureBody('gemini-2.5-flash', 'minimal');
    expect(legacyMin.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });

  it('handles reasoning_effort and temperature safely for OpenAI reasoning vs non-reasoning models', async () => {
    const captureBody = async (model: string, thinkingEffort: ExtensionSettings['thinkingEffort']) => {
      let sent: Record<string, unknown> = {};
      await analyzeSceneWithVlm(
        SAMPLE_REQ,
        {
          ...DEFAULT_SETTINGS,
          provider: 'openai_compatible',
          openaiApiKey: 'test-key',
          openaiModel: model,
          thinkingEffort,
        },
        async (_url, init) => {
          sent = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
          return jsonResponse({
            choices: [{ message: { content: VALID_OPENAI_BODY } }],
          });
        },
      );
      return sent;
    };

    const lunaDef = await captureBody('gpt-6-luna', 'default');
    expect(lunaDef.reasoning_effort).toBeUndefined();
    expect(lunaDef.temperature).toBeUndefined();

    const miniDef = await captureBody('gpt-4o-mini', 'default');
    expect(miniDef.reasoning_effort).toBeUndefined();
    expect(miniDef.temperature).toBe(0.2);

    const lunaMin = await captureBody('gpt-6-luna', 'minimal');
    expect(lunaMin.reasoning_effort).toBe('none');
    expect(lunaMin.temperature).toBe(0.2);

    const lunaHigh = await captureBody('gpt-6-luna', 'high');
    expect(lunaHigh.reasoning_effort).toBe('high');
    expect(lunaHigh.temperature).toBeUndefined();
  });

  it('skips thought: true parts when extracting Gemini JSON output', async () => {
    const res = await analyzeSceneWithVlm(
      SAMPLE_REQ,
      { ...DEFAULT_SETTINGS, provider: 'gemini', geminiApiKey: 'test-key' },
      async () =>
        jsonResponse({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'Internal reasoning about the desk...' },
                  { text: VALID_GEMINI_BODY },
                ],
              },
            },
          ],
        }),
    );
    expect(res.kind).toBe('ok');
    if (res.kind === 'ok') {
      expect(res.value.annotations[0]?.term).toBe('mechanical keyboard');
    }
  });
});

describe('resilient VLM response parsing', () => {
  it('normalizes drifted CEFR, synonym categories, array boxes, 1-10 scores, and skips invalid items', async () => {
    const messyPayload = JSON.stringify({
      scene: {
        summary_target_lang: 'Soldiers sharing a meal at a long table.',
      },
      annotations: [
        {
          box: [200, 100, 700, 480],
          term: 'camouflage jacket',
          cefr_level: 'B1/B2',
          category: 'clothing',
          pedagogical_priority: 9,
          confidence: 92,
          native_translation: '迷彩夹克',
          example_sentence: 'The soldier wears a heavy camouflage jacket.',
        },
        {
          box: { y_min: 300, x_min: 550, y_max: 750, x_max: 900 },
          term: 'serving dish',
          cefr_level: 'unknown',
          category: 'action',
          pedagogical_priority: '0.8',
          confidence: '0.85',
          native_translation: '餐盘',
          example_sentence: 'He lifts a white serving dish.',
        },
        {
          box: 'bad-box',
          term: 'should be skipped',
        },
      ],
    });

    const res = await analyzeSceneWithVlm(
      SAMPLE_REQ,
      { ...DEFAULT_SETTINGS, provider: 'gemini', geminiApiKey: 'test-key', cefrLevel: 'B2' },
      async () => jsonResponse({ candidates: [{ content: { parts: [{ text: messyPayload }] } }] }),
    );

    expect(res.kind).toBe('ok');
    if (res.kind !== 'ok') return;

    expect(res.value.annotations).toHaveLength(2);
    expect(res.value.scene.summary_native_lang).toBe('Soldiers sharing a meal at a long table.');
    expect(res.value.scene.detected_setting).toBe('scene');

    const first = res.value.annotations.find((a) => a.term === 'camouflage jacket');
    expect(first?.box).toEqual({ ymin: 0.2, xmin: 0.1, ymax: 0.7, xmax: 0.48 });
    expect(first?.cefr_level).toBe('B1');
    expect(first?.category).toBe('object');
    expect(first?.pedagogical_priority).toBeCloseTo(0.9);
    expect(first?.confidence).toBeCloseTo(0.92);

    const second = res.value.annotations.find((a) => a.term === 'serving dish');
    expect(second?.box).toEqual({ ymin: 0.3, xmin: 0.55, ymax: 0.75, xmax: 0.9 });
    expect(second?.cefr_level).toBe('B2');
    expect(second?.category).toBe('action_state');
  });
});
