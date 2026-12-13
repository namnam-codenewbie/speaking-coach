// ==========================================
// GEMINI API SERVICE (Preserves original config & model)
// ==========================================

const GEMINI_AUDIO_MODEL = 'gemini-3-flash-preview';
const GEMINI_IPA_MODEL = 'gemini-2.5-flash-lite';

function getGeminiEndpoint(model = GEMINI_AUDIO_MODEL) {
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
}

async function callGeminiWithRetry(payload, { model = GEMINI_AUDIO_MODEL, maxRetries = 3 } = {}) {
  const apiUrl = getGeminiEndpoint(model);
  let delay = 1000;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        // Do not retry on 429 quota/rate-limit errors; only retry transient 5xx server errors
        if (response.status >= 500 && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, delay));
          delay *= 2;
          continue;
        }
        const errData = await response.json().catch(() => ({}));
        if (response.status === 429) {
          throw new Error(
            errData?.error?.message ||
              'Đã chạm giới hạn lượt gọi Gemini API (429). Vui lòng đợi một lát rồi thử lại.'
          );
        }
        throw new Error(errData?.error?.message || `Lỗi API (${response.status})`);
      }

      const result = await response.json();
      const text = result?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        throw new Error('AI không trả về dữ liệu hợp lệ.');
      }
      return JSON.parse(text);
    } catch (err) {
      if (attempt < maxRetries && (err.name === 'TypeError' || err.message?.includes('fetch'))) {
        await new Promise((r) => setTimeout(r, delay));
        delay *= 2;
        continue;
      }
      throw err;
    }
  }
}

/**
 * Generate word-by-word IPA transcriptions for a list of English sentences (Text-only)
 * @param {string[]} sentences
 * @returns {Promise<Array<{ sentence: string, words: Array<{ word: string, ipa: string }> }>>}
 */
export async function generateBatchSentenceIpa(sentences) {
  if (!sentences || sentences.length === 0) return [];

  const systemInstruction = `You are an expert English phonetician.
For each provided English sentence, split it into its exact surface whitespace-separated tokens (keeping punctuation attached to the word token as written, e.g. "week," or "again.") and provide the accurate dictionary IPA transcription wrapped in slashes (e.g. "/wiːk/", "/əˈɡen/") for each word token.`;

  const userPrompt = `Generate word-by-word IPA transcriptions for the following sentences (preserve order and exact word tokens):
${sentences.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}`;

  const payload = {
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                index: {
                  type: 'INTEGER',
                  description: '1-based index matching the input sentence list.',
                },
                words: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      word: {
                        type: 'STRING',
                        description: 'Exact surface word token from the sentence (with attached punctuation if any).',
                      },
                      ipa: {
                        type: 'STRING',
                        description: 'IPA transcription wrapped in slashes, e.g. /wɒz/.',
                      },
                    },
                    required: ['word', 'ipa'],
                  },
                },
              },
              required: ['index', 'words'],
            },
          },
        },
        required: ['items'],
      },
    },
  };

  const data = await callGeminiWithRetry(payload, { model: GEMINI_IPA_MODEL });
  return data?.items || [];
}

/**
 * Evaluate user's recorded shadowing audio word-by-word with Gemini Multimodal Audio
 */
export async function evaluateShadowingAudio({ base64Audio, mimeType, targetSentence }) {
  const cleanMimeType = mimeType ? mimeType.split(';')[0] : 'audio/webm';

  const systemInstruction = `You are an expert English Shadowing & Pronunciation Coach for Vietnamese learners.
Listen carefully to the user's spoken audio and compare it word-by-word against the target English sentence.
Evaluate every word in the target sentence in exact sequential order:
- "good": Pronounced accurately and clearly. Leave "tip" as an empty string "".
- "warning": Slightly off word stress, vowel length, linking, or slightly weak ending sound. Provide a concise Vietnamese explanation in "tip" (e.g., "Trọng âm hơi lệch sang âm hai", "Âm cuối /z/ còn hơi nhẹ").
- "error": Mispronounced vowel/consonant, missing ending sound, skipped/swallowed word, or wrong word spoken. Provide a specific, short Vietnamese explanation in "tip" (e.g., "Thiếu âm cuối /t/", "Đọc nhầm nguyên âm /ɪ/ thành /iː/", "Bỏ sót chưa đọc từ này").
If the audio is silent or unintelligible, return overall_score: 0, mark words as "error" with an appropriate tip, and explain in Vietnamese in general_feedback.`;

  const userPrompt = `Target sentence for shadowing: "${targetSentence}"

Listen to the attached recording and evaluate each word of the target sentence strictly following the JSON schema.`;

  const payload = {
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [
          { text: userPrompt },
          {
            inlineData: {
              mimeType: cleanMimeType,
              data: base64Audio,
            },
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          overall_score: {
            type: 'INTEGER',
            description: 'Overall pronunciation & shadowing score from 0 to 100.',
          },
          general_feedback: {
            type: 'STRING',
            description: 'Nhận xét tổng quan ngắn gọn bằng tiếng Việt.',
          },
          words: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                word: {
                  type: 'STRING',
                  description: 'Target word from the sentence.',
                },
                ipa: {
                  type: 'STRING',
                  description: 'Standard IPA transcription of this word wrapped in slashes, e.g. /wɒz/.',
                },
                status: {
                  type: 'STRING',
                  enum: ['good', 'warning', 'error'],
                  description: 'Evaluation status: good, warning, or error.',
                },
                tip: {
                  type: 'STRING',
                  description: 'Giải thích ngắn bằng tiếng Việt nếu có lỗi (warning/error), để rỗng "" nếu chuẩn (good).',
                },
              },
              required: ['word', 'ipa', 'status', 'tip'],
            },
          },
        },
        required: ['overall_score', 'general_feedback', 'words'],
      },
    },
  };

  return callGeminiWithRetry(payload);
}
