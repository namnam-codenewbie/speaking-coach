// ==========================================
// AUDIO, TEXT & VOICE UTILITIES
// ==========================================

/**
 * Convert a Blob to Base64 string (without data URL prefix)
 */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        const base64 = result.split(',')[1];
        resolve(base64);
      } else {
        reject(new Error('Không thể chuyển đổi dữ liệu âm thanh.'));
      }
    };
    reader.onerror = () => reject(new Error('Lỗi khi đọc file âm thanh.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Get supported audio mimeType for MediaRecorder
 */
export function getSupportedMimeType() {
  const types = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const type of types) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

/**
 * Split raw paragraph / multi-line text into clean English sentences
 * Splits by '.', '?', '!' or line breaks while protecting common abbreviations.
 */
export function splitIntoSentences(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];

  const ABBREVIATIONS = /\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e)\./gi;
  const PLACEHOLDER = '∯';

  const lines = rawText
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const sentences = [];

  for (const line of lines) {
    const protectedLine = line
      .replace(ABBREVIATIONS, (match) => match.slice(0, -1) + PLACEHOLDER)
      .replace(/(\d)\.(\d)/g, `$1${PLACEHOLDER}$2`);

    const parts = protectedLine
      .split(/(?<=[.?!])\s+/)
      .map((part) => part.replaceAll(PLACEHOLDER, '.').trim())
      .filter(Boolean);

    for (const part of parts) {
      // Clean stray bullet numbers like "1. " or "- " at the start if user pasted a numbered list
      const cleaned = part.replace(/^(?:\d+[.)]\s+|[-•*]\s+)/, '').trim();
      if (cleaned) {
        sentences.push(cleaned);
      }
    }
  }

  return sentences;
}

/**
 * Normalize IPA string so it always displays cleanly with slashes `/.../`
 */
export function formatIpaDisplay(ipa, withSlashes = true) {
  if (!ipa) return '';
  const core = ipa.trim().replace(/^\/+|\/+$/g, '');
  if (!core) return '';
  return withSlashes ? `/${core}/` : core;
}

/**
 * Voice options required by UI
 */
export const VOICE_OPTIONS = [
  { id: 'uk-male', label: 'Anh - nam', lang: 'en-GB', gender: 'male' },
  { id: 'uk-female', label: 'Anh - nữ', lang: 'en-GB', gender: 'female' },
  { id: 'us-male', label: 'Mỹ - nam', lang: 'en-US', gender: 'male' },
  { id: 'us-female', label: 'Mỹ - nữ', lang: 'en-US', gender: 'female' },
];

const MALE_VOICE_KEYWORDS = [
  'male',
  'george',
  'ryan',
  'thomas',
  'oliver',
  'arthur',
  'daniel',
  'alfie',
  'elliot',
  'ethan',
  'david',
  'mark',
  'guy',
  'christopher',
  'eric',
  'roger',
  'steffan',
  'andrew',
  'brian',
  'davis',
  'jacob',
  'jason',
  'tony',
  'alex',
  'fred',
  'tom',
  'aaron',
  'evan',
  'nathan',
  'rishi',
  'james',
  'liam',
];

const FEMALE_VOICE_KEYWORDS = [
  'female',
  'hazel',
  'sonia',
  'libby',
  'maisie',
  'abbi',
  'bella',
  'hollie',
  'olivia',
  'kate',
  'serena',
  'martha',
  'stephanie',
  'zira',
  'aria',
  'jenny',
  'michelle',
  'ana',
  'ava',
  'emma',
  'sara',
  'nancy',
  'jane',
  'ashley',
  'amber',
  'cora',
  'elizabeth',
  'monica',
  'samantha',
  'victoria',
  'allison',
  'susan',
  'zoe',
  'karen',
  'moira',
  'tessa',
  'google us english', // Chrome's default "Google US English" is female
];

function detectVoiceGender(voiceName) {
  const lower = (voiceName || '').toLowerCase();
  // Check explicit "female" before "male" because "female" contains "male"
  if (lower.includes('female')) return 'female';
  if (/\bmale\b/.test(lower)) return 'male';

  for (const kw of MALE_VOICE_KEYWORDS) {
    if (kw !== 'male' && lower.includes(kw)) return 'male';
  }
  for (const kw of FEMALE_VOICE_KEYWORDS) {
    if (kw !== 'female' && lower.includes(kw)) return 'female';
  }
  return 'unknown';
}

function normalizeLang(lang) {
  return (lang || '').replace('_', '-').toLowerCase();
}

/**
 * Smart Web Speech API voice selector for en-GB / en-US Male & Female with smooth fallback
 */
export function pickBestVoice(voices, voiceOptionId) {
  const option = VOICE_OPTIONS.find((o) => o.id === voiceOptionId) || VOICE_OPTIONS[0];
  if (!voices || voices.length === 0) {
    return { voice: null, lang: option.lang, pitch: 1.0 };
  }

  const targetLang = option.lang.toLowerCase(); // 'en-gb' or 'en-us'
  const targetGender = option.gender; // 'male' or 'female'

  const englishVoices = voices.filter((v) => normalizeLang(v.lang).startsWith('en'));
  const pool = englishVoices.length > 0 ? englishVoices : voices;

  // Score each candidate voice so the highest-quality match wins
  let bestVoice = null;
  let bestScore = -1;
  let matchedGender = false;

  for (const v of pool) {
    const vLang = normalizeLang(v.lang);
    const vGender = detectVoiceGender(v.name);
    const lowerName = (v.name || '').toLowerCase();

    let score = 0;

    // Language match priority
    if (vLang === targetLang || vLang.startsWith(`${targetLang}-`)) {
      score += 50;
    } else if (
      (targetLang === 'en-gb' && (lowerName.includes('uk') || lowerName.includes('great britain') || lowerName.includes('british'))) ||
      (targetLang === 'en-us' && (lowerName.includes('us') || lowerName.includes('united states') || lowerName.includes('american')))
    ) {
      score += 45;
    } else if (vLang.startsWith('en')) {
      score += 15;
    }

    // Gender match priority
    if (vGender === targetGender) {
      score += 40;
    } else if (vGender === 'unknown') {
      score += 10;
    } else {
      score -= 15;
    }

    // Prefer natural / neural / Google / Microsoft Online voices
    if (lowerName.includes('natural') || lowerName.includes('online')) score += 12;
    if (lowerName.includes('google')) score += 10;
    if (lowerName.includes('microsoft')) score += 6;

    if (score > bestScore) {
      bestScore = score;
      bestVoice = v;
      matchedGender = vGender === targetGender;
    }
  }

  // Subtle pitch fallback only if device lacks the requested gender voice
  const fallbackPitch = matchedGender ? 1.0 : targetGender === 'male' ? 0.9 : 1.08;

  return {
    voice: bestVoice,
    lang: bestVoice?.lang || option.lang,
    pitch: fallbackPitch,
  };
}

/**
 * Estimate reading duration in milliseconds if utterance timing is very short or unavailable
 */
export function estimateSentenceDurationMs(sentence, speed = 1) {
  const words = (sentence || '').trim().split(/\s+/).filter(Boolean).length;
  const baseMs = Math.max(1400, words * 420);
  return Math.round(baseMs / Math.max(0.5, speed));
}

/**
 * Score badge color styling helper
 */
export function getScoreStyle(score) {
  if (score >= 80) {
    return {
      pill: 'bg-emerald-500/12 border-emerald-500/40 text-emerald-400',
      badge: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400',
    };
  }
  if (score >= 50) {
    return {
      pill: 'bg-amber-500/12 border-amber-500/45 text-amber-400',
      badge: 'bg-amber-500/15 border-amber-500/45 text-amber-400',
    };
  }
  return {
    pill: 'bg-rose-500/12 border-rose-500/45 text-rose-400',
    badge: 'bg-rose-500/15 border-rose-500/45 text-rose-400',
  };
}
