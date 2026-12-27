import type { CefrLevel } from './schema';

export type BoxCoordinateFormat = 'gemini_1000' | 'unit_float';

export interface PromptInput {
  readonly targetLang: string;
  readonly nativeLang: string;
  readonly cefrLevel: CefrLevel;
  readonly maxItems: number;
  readonly boxFormat: BoxCoordinateFormat;
  readonly subtitleContext?: string;
}

export interface PromptPair {
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

function levelGuidance(level: CefrLevel): string {
  switch (level) {
    case 'A1':
      return 'Prioritize concrete everyday nouns, basic colors, and simple visible actions using high-frequency words. Write short present-tense example sentences (5-8 words) with no idioms.';
    case 'A2':
      return 'Focus on everyday objects along with common descriptive modifiers, spatial relations, and routine actions or states. Use clear, simple example sentences with everyday collocations.';
    case 'B1':
      return 'Select specific object terms, functional parts, common materials, and observable states (avoid generic filler like wall/floor/sky unless notable). Write natural everyday example sentences with practical collocations.';
    case 'B2':
      return 'Emphasize precise subcategories, textures, materials, phrasal expressions, and nuanced visible states or conditions. Write natural multi-clause example sentences incorporating idiomatic phrasing.';
    case 'C1':
      return 'Favor domain-specific terminology, architectural or craftsmanship details, fixtures, precise modifiers, and sophisticated collocations rather than basic nouns. Write fluent, stylistically crisp example sentences.';
    case 'C2':
      return 'Prioritize specialist or rare nomenclature, subtle aesthetic or structural nuances, figurative phrasing, and native-level idiomatic precision. Write evocative, finely crafted example sentences.';
    default: {
      const _exhaustive: never = level;
      return _exhaustive;
    }
  }
}

export function buildAnalysisPrompt(input: PromptInput): PromptPair {
  const coordSpec =
    input.boxFormat === 'gemini_1000'
      ? 'Use normalized integer bounding boxes on a 0 to 1000 grid: {"ymin": int, "xmin": int, "ymax": int, "xmax": int} where 0 is top/left and 1000 is bottom/right.'
      : 'Use normalized floating-point bounding boxes in [0.0, 1.0]: {"ymin": number, "xmin": number, "ymax": number, "xmax": number} where 0.0 is top/left and 1.0 is bottom/right.';

  const systemPrompt = [
    'You are an expert visual language tutor that pins vocabulary words directly onto photographs and video frames.',
    'Respond with STRICT JSON only (no prose, no markdown fences).',
    coordSpec,
    'Every bounding box must tightly enclose the named visible region and satisfy ymin < ymax and xmin < xmax.',
    'Avoid duplicate labels for the same physical object, and never label giant background spans (>85% of the frame).',
    'Assign each item its honest CEFR level and a grounded example sentence describing THIS exact scene.',
  ].join(' ');

  const lines = [
    `Target language to learn: ${input.targetLang}`,
    `Learner native language: ${input.nativeLang}`,
    `Target proficiency level: ${input.cefrLevel}. ${levelGuidance(input.cefrLevel)}`,
    `Return up to ${input.maxItems} highest-value annotations ranked by pedagogical_priority.`,
  ];

  if (input.subtitleContext && input.subtitleContext.trim().length > 0) {
    lines.push(
      `Video caption context at this exact moment: "${input.subtitleContext.trim().slice(0, 280)}"`,
    );
  }

  lines.push(
    'Return JSON matching exactly:',
    '{',
    '  "schema_version": "1.0",',
    '  "scene": {',
    '    "summary_target_lang": "1-2 vivid, natural sentences in target language (roughly 20-45 words) tailored to the learner\'s CEFR level.",',
    '    "summary_native_lang": "Accurate, natural translation of the scene summary into learner native language.",',
    '    "detected_setting": "snake_case_setting"',
    '  },',
    '  "annotations": [',
    '    {',
    '      "id": "pin_01",',
    '      "box": { "ymin": 0, "xmin": 0, "ymax": 0, "xmax": 0 },',
    '      "term": "vocabulary phrase in target language",',
    '      "lemma": "canonical base lemma",',
    '      "part_of_speech": "noun|verb|adjective|phrase",',
    '      "cefr_level": "A1|A2|B1|B2|C1|C2",',
    '      "pronunciation_ipa": "/IPA/",',
    '      "native_translation": "accurate concise translation in native language",',
    '      "example_sentence": "Natural sentence in target language grounded in this image.",',
    '      "category": "object|part|material|action_state",',
    '      "pedagogical_priority": 0.0,',
    '      "confidence": 0.0',
    '    }',
    '  ]',
    '}',
  );

  return {
    systemPrompt,
    userPrompt: lines.join('\n'),
  };
}
