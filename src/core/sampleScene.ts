import { SceneAnalysisSchema, type SceneAnalysis } from './schema';

export const CAFE_SCENE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" width="960" height="600">
  <defs>
    <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#334155"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="counter" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#92623f"/>
      <stop offset="100%" stop-color="#5c3a22"/>
    </linearGradient>
    <linearGradient id="chrome" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#e2e8f0"/>
      <stop offset="48%" stop-color="#94a3b8"/>
      <stop offset="100%" stop-color="#475569"/>
    </linearGradient>
    <radialGradient id="lampGlow" cx="50%" cy="18%" r="55%">
      <stop offset="0%" stop-color="rgba(251,191,36,0.42)"/>
      <stop offset="55%" stop-color="rgba(245,158,11,0.10)"/>
      <stop offset="100%" stop-color="rgba(245,158,11,0)"/>
    </radialGradient>
    <linearGradient id="windowSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#fef3c7" stop-opacity="0.22"/>
    </linearGradient>
    <linearGradient id="brass" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#d97706"/>
      <stop offset="50%" stop-color="#fcd34d"/>
      <stop offset="100%" stop-color="#b45309"/>
    </linearGradient>
  </defs>

  <!-- Background wall & window -->
  <rect width="960" height="468" fill="url(#wall)"/>
  <g opacity="0.16" stroke="#cbd5e1" stroke-width="1">
    <line x1="0" y1="78" x2="960" y2="78"/>
    <line x1="0" y1="156" x2="960" y2="156"/>
    <line x1="0" y1="234" x2="960" y2="234"/>
    <line x1="0" y1="312" x2="960" y2="312"/>
    <line x1="0" y1="390" x2="960" y2="390"/>
  </g>
  <rect x="640" y="42" width="250" height="270" rx="8" fill="url(#windowSky)" stroke="#475569" stroke-width="8"/>
  <line x1="765" y1="42" x2="765" y2="312" stroke="#475569" stroke-width="6"/>
  <line x1="640" y1="176" x2="890" y2="176" stroke="#475569" stroke-width="6"/>
  <polygon points="400,152 620,152 840,480 210,480" fill="url(#lampGlow)"/>

  <!-- 1. Chalkboard menu (x: 72..298, y: 58..232) -->
  <g id="chalkboard">
    <rect x="72" y="58" width="226" height="174" rx="8" fill="#7c4a2d"/>
    <rect x="84" y="70" width="202" height="150" rx="4" fill="#18212b"/>
    <text x="185" y="102" fill="#f8fafc" font-family="Georgia, serif" font-size="18" text-anchor="middle" font-weight="700" letter-spacing="2">DAILY ROAST</text>
    <line x1="112" y1="112" x2="258" y2="112" stroke="#64748b" stroke-width="1.5"/>
    <text x="102" y="138" fill="#e2e8f0" font-family="ui-sans-serif, sans-serif" font-size="13">Espresso</text>
    <text x="268" y="138" fill="#fbbf24" font-family="ui-sans-serif, sans-serif" font-size="13" text-anchor="end">$3.50</text>
    <text x="102" y="164" fill="#e2e8f0" font-family="ui-sans-serif, sans-serif" font-size="13">Pour-Over</text>
    <text x="268" y="164" fill="#fbbf24" font-family="ui-sans-serif, sans-serif" font-size="13" text-anchor="end">$5.00</text>
    <text x="102" y="190" fill="#e2e8f0" font-family="ui-sans-serif, sans-serif" font-size="13">Croissant</text>
    <text x="268" y="190" fill="#fbbf24" font-family="ui-sans-serif, sans-serif" font-size="13" text-anchor="end">$4.25</text>
  </g>

  <!-- 2. Brass counter lamp (x: 445..575, y: 0..158) -->
  <g id="lamp">
    <rect x="507" y="0" width="6" height="78" fill="#1e293b"/>
    <ellipse cx="510" cy="82" rx="18" ry="10" fill="url(#brass)"/>
    <path d="M445 148 Q465 82 510 82 Q555 82 575 148 Z" fill="url(#brass)"/>
    <ellipse cx="510" cy="148" rx="65" ry="10" fill="#fef08a"/>
  </g>

  <!-- Wooden counter surface -->
  <rect x="0" y="458" width="960" height="26" fill="url(#counter)"/>
  <rect x="0" y="484" width="960" height="116" fill="#3f2818"/>
  <rect x="0" y="484" width="960" height="6" fill="#2b1b10" opacity="0.6"/>
  <line x1="240" y1="490" x2="240" y2="600" stroke="#2b1b10" stroke-width="3" opacity="0.45"/>
  <line x1="480" y1="490" x2="480" y2="600" stroke="#2b1b10" stroke-width="3" opacity="0.45"/>
  <line x1="720" y1="490" x2="720" y2="600" stroke="#2b1b10" stroke-width="3" opacity="0.45"/>

  <!-- Wall shelf for fern -->
  <rect x="742" y="388" width="182" height="14" rx="3" fill="#6b4428"/>

  <!-- 3. Potted fern (x: 755..908, y: 138..395) -->
  <g id="fern">
    <path d="M832 308 Q790 220 756 176" stroke="#22c55e" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M832 308 Q825 202 830 140" stroke="#16a34a" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M834 308 Q878 218 906 172" stroke="#22c55e" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M832 312 Q780 278 754 252" stroke="#15803d" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M834 312 Q885 276 908 248" stroke="#15803d" stroke-width="4" fill="none" stroke-linecap="round"/>
    <ellipse cx="775" cy="195" rx="18" ry="8" transform="rotate(-38 775 195)" fill="#4ade80"/>
    <ellipse cx="798" cy="232" rx="20" ry="9" transform="rotate(-30 798 232)" fill="#22c55e"/>
    <ellipse cx="830" cy="166" rx="17" ry="8" transform="rotate(-12 830 166)" fill="#4ade80"/>
    <ellipse cx="832" cy="212" rx="22" ry="9" transform="rotate(8 832 212)" fill="#22c55e"/>
    <ellipse cx="878" cy="202" rx="20" ry="8" transform="rotate(34 878 202)" fill="#4ade80"/>
    <ellipse cx="860" cy="240" rx="22" ry="9" transform="rotate(28 860 240)" fill="#22c55e"/>
    <ellipse cx="786" cy="272" rx="18" ry="8" transform="rotate(-18 786 272)" fill="#16a34a"/>
    <ellipse cx="876" cy="274" rx="18" ry="8" transform="rotate(20 876 274)" fill="#16a34a"/>
    <polygon points="790,308 876,308 862,388 804,388" fill="#c2410c"/>
    <rect x="784" y="298" width="98" height="16" rx="4" fill="#ea580c"/>
  </g>

  <!-- 4. Espresso machine (x: 92..340, y: 278..468) -->
  <g id="espresso-machine">
    <ellipse cx="216" cy="466" rx="126" ry="8" fill="#0f172a" opacity="0.35"/>
    <rect x="96" y="286" width="236" height="168" rx="10" fill="url(#chrome)" stroke="#334155" stroke-width="2"/>
    <rect x="112" y="278" width="204" height="14" rx="4" fill="#475569"/>
    <rect x="108" y="346" width="212" height="92" rx="4" fill="#1e293b"/>
    <circle cx="152" cy="316" r="14" fill="#f8fafc" stroke="#334155" stroke-width="3"/>
    <line x1="152" y1="316" x2="160" y2="309" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="214" cy="316" r="7" fill="#22c55e"/>
    <circle cx="242" cy="316" r="7" fill="#f59e0b"/>
    <rect x="180" y="354" width="58" height="22" rx="3" fill="#64748b"/>
    <rect x="234" y="361" width="66" height="9" rx="4" fill="#0f172a"/>
    <path d="M132 356 L112 426" stroke="#cbd5e1" stroke-width="6" stroke-linecap="round"/>
    <rect x="190" y="400" width="38" height="32" rx="5" fill="#f8fafc"/>
    <rect x="122" y="438" width="184" height="18" rx="2" fill="#94a3b8"/>
    <rect x="96" y="454" width="236" height="14" rx="4" fill="#334155"/>
  </g>

  <!-- 5. Gooseneck kettle (x: 392..546, y: 322..468) -->
  <g id="kettle">
    <ellipse cx="472" cy="466" rx="68" ry="8" fill="#0f172a" opacity="0.35"/>
    <path d="M518 432 Q546 420 538 358 Q536 340 546 334" stroke="#cbd5e1" stroke-width="9" fill="none" stroke-linecap="round"/>
    <path d="M424 366 Q392 372 396 426 Q398 446 422 442" stroke="#1f2937" stroke-width="11" fill="none" stroke-linecap="round"/>
    <polygon points="430,352 512,352 526,462 418,462" fill="#334155" stroke="#64748b" stroke-width="2"/>
    <rect x="424" y="340" width="94" height="14" rx="4" fill="#1e293b"/>
    <circle cx="471" cy="332" r="10" fill="#b45309"/>
    <path d="M452 362 L446 452" stroke="#94a3b8" stroke-width="5" opacity="0.35" stroke-linecap="round"/>
  </g>

  <!-- 6. Ceramic mug (x: 592..694, y: 384..468) -->
  <g id="mug">
    <ellipse cx="640" cy="466" rx="46" ry="7" fill="#0f172a" opacity="0.35"/>
    <path d="M622 376 Q616 356 626 344" stroke="#f8fafc" stroke-width="3.5" fill="none" opacity="0.45" stroke-linecap="round"/>
    <path d="M644 374 Q652 354 642 338" stroke="#f8fafc" stroke-width="3.5" fill="none" opacity="0.35" stroke-linecap="round"/>
    <path d="M674 402 Q696 402 694 426 Q692 446 672 446" stroke="#f1f5f9" stroke-width="10" fill="none" stroke-linecap="round"/>
    <rect x="594" y="388" width="84" height="76" rx="12" fill="#f8fafc"/>
    <rect x="594" y="438" width="84" height="26" rx="8" fill="#d6c5b3"/>
    <ellipse cx="636" cy="390" rx="42" ry="7" fill="#6f4e37"/>
  </g>

  <!-- 7. Flaky croissant on ceramic plate (x: 722..872, y: 422..486) -->
  <g id="croissant">
    <ellipse cx="798" cy="472" rx="74" ry="11" fill="#e2e8f0"/>
    <ellipse cx="798" cy="469" rx="58" ry="7" fill="#f8fafc"/>
    <path d="M736 462 Q754 422 798 424 Q842 422 862 462 Q846 472 824 460 Q798 470 774 460 Q752 472 736 462 Z" fill="#d97706"/>
    <path d="M768 428 Q760 448 766 462" stroke="#92400e" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M798 424 Q792 446 798 465" stroke="#92400e" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M828 428 Q836 448 830 462" stroke="#92400e" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M778 434 Q798 430 818 434" stroke="#fcd34d" stroke-width="4" fill="none" opacity="0.7" stroke-linecap="round"/>
  </g>
</svg>`;

export const SAMPLE_SCENE_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(CAFE_SCENE_SVG)}`;

export const SAMPLE_SCENE_TARGET_LANG = 'English' as const;
export const SAMPLE_SCENE_NATIVE_LANG = 'Spanish' as const;

export const SAMPLE_SCENE_ANALYSIS: SceneAnalysis = SceneAnalysisSchema.parse({
  schema_version: '1.0',
  scene: {
    summary_target_lang:
      'A warm specialty coffee bar lit by a brass pendant lamp, stocked for morning pour-over service.',
    summary_native_lang:
      'Una acogedora barra de café de especialidad iluminada por una lámpara colgante de latón, lista para preparar café de filtro por la mañana.',
    detected_setting: 'specialty_cafe_counter',
  },
  annotations: [
    {
      id: 'sample_01',
      box: { ymin: 0.463, xmin: 0.096, ymax: 0.78, xmax: 0.354 },
      term: 'espresso machine',
      lemma: 'espresso machine',
      part_of_speech: 'noun',
      cefr_level: 'B1',
      pronunciation_ipa: '/ɪˈsprɛsoʊ məˈʃiːn/',
      native_translation: 'cafetera exprés',
      example_sentence:
        'The barista flushed the stainless-steel espresso machine before pulling the first shot.',
      category: 'object',
      pedagogical_priority: 0.96,
      confidence: 0.99,
    },
    {
      id: 'sample_02',
      box: { ymin: 0.537, xmin: 0.408, ymax: 0.78, xmax: 0.569 },
      term: 'gooseneck kettle',
      lemma: 'gooseneck kettle',
      part_of_speech: 'noun',
      cefr_level: 'C1',
      pronunciation_ipa: '/ˈɡuːsnɛk ˈkɛtəl/',
      native_translation: 'hervidor cuello de cisne',
      example_sentence:
        'A gooseneck kettle gives you pinpoint flow control when blooming fresh coffee grounds.',
      category: 'object',
      pedagogical_priority: 0.95,
      confidence: 0.98,
    },
    {
      id: 'sample_03',
      box: { ymin: 0.64, xmin: 0.617, ymax: 0.78, xmax: 0.723 },
      term: 'ceramic mug',
      lemma: 'mug',
      part_of_speech: 'noun',
      cefr_level: 'B1',
      pronunciation_ipa: '/səˈræmɪk mʌɡ/',
      native_translation: 'taza de cerámica',
      example_sentence:
        'Steam curled gently out of the two-tone ceramic mug beside the kettle.',
      category: 'object',
      pedagogical_priority: 0.88,
      confidence: 0.97,
    },
    {
      id: 'sample_04',
      box: { ymin: 0.703, xmin: 0.752, ymax: 0.81, xmax: 0.908 },
      term: 'flaky croissant',
      lemma: 'croissant',
      part_of_speech: 'noun',
      cefr_level: 'B2',
      pronunciation_ipa: '/ˈfleɪki krəˈsɑːnt/',
      native_translation: 'cruasán hojaldrado',
      example_sentence:
        'A golden, flaky croissant rested on a white plate at the end of the counter.',
      category: 'object',
      pedagogical_priority: 0.91,
      confidence: 0.98,
    },
    {
      id: 'sample_05',
      box: { ymin: 0.097, xmin: 0.075, ymax: 0.387, xmax: 0.31 },
      term: 'chalkboard menu',
      lemma: 'chalkboard menu',
      part_of_speech: 'noun',
      cefr_level: 'B1',
      pronunciation_ipa: '/ˈtʃɔːkbɔːrd ˈmɛnjuː/',
      native_translation: 'pizarra del menú',
      example_sentence:
        'Today’s roast prices are neatly listed on the framed chalkboard menu.',
      category: 'object',
      pedagogical_priority: 0.86,
      confidence: 0.97,
    },
    {
      id: 'sample_06',
      box: { ymin: 0.0, xmin: 0.464, ymax: 0.263, xmax: 0.599 },
      term: 'brass pendant lamp',
      lemma: 'pendant lamp',
      part_of_speech: 'noun',
      cefr_level: 'B2',
      pronunciation_ipa: '/bræs ˈpɛndənt læmp/',
      native_translation: 'lámpara colgante de latón',
      example_sentence:
        'The brass pendant lamp casts a soft amber pool directly over the wooden counter.',
      category: 'material',
      pedagogical_priority: 0.9,
      confidence: 0.96,
    },
    {
      id: 'sample_07',
      box: { ymin: 0.23, xmin: 0.786, ymax: 0.658, xmax: 0.946 },
      term: 'potted fern',
      lemma: 'fern',
      part_of_speech: 'noun',
      cefr_level: 'B2',
      pronunciation_ipa: '/ˈpɒtɪd fɜːrn/',
      native_translation: 'helecho en maceta',
      example_sentence:
        'A potted fern perched on the wooden shelf brightens the corner beside the window.',
      category: 'object',
      pedagogical_priority: 0.84,
      confidence: 0.96,
    },
  ],
});
