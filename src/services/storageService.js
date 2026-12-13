import { db } from './db';

const LEGACY_SENTENCES_KEY = 'shadowing_sentences_v1';
const LEGACY_IPA_CACHE_KEY = 'shadowing_ipa_cache_v1';
const LEGACY_BEST_SCORES_KEY = 'shadowing_best_scores_v1';

const MAX_AUDIO_BLOBS_PER_SENTENCE = 5;

function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback UUID v4 generator for older contexts
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function readLegacyJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Migrate legacy localStorage data into IndexedDB once if DB is empty
 */
export async function migrateFromLocalStorageIfNeeded() {
  const existingCount = await db.sentences.count();
  const legacySentences = readLegacyJson(LEGACY_SENTENCES_KEY, []);

  if (existingCount === 0 && Array.isArray(legacySentences) && legacySentences.length > 0) {
    const legacyIpa = readLegacyJson(LEGACY_IPA_CACHE_KEY, {});
    const legacyScores = readLegacyJson(LEGACY_BEST_SCORES_KEY, {});
    const now = new Date().toISOString();

    const records = legacySentences
      .map((rawText, idx) => {
        const text = typeof rawText === 'string' ? rawText.trim() : '';
        if (!text) return null;
        return {
          id: generateId(),
          text,
          ipaWords: Array.isArray(legacyIpa[text]) ? legacyIpa[text] : [],
          bestScore: typeof legacyScores[text] === 'number' ? legacyScores[text] : null,
          order: idx,
          createdAt: now,
          updatedAt: now,
        };
      })
      .filter(Boolean);

    if (records.length > 0) {
      await db.sentences.bulkPut(records);
    }
  }

  // Clear legacy localStorage keys so IndexedDB becomes the single source of truth
  try {
    localStorage.removeItem(LEGACY_SENTENCES_KEY);
    localStorage.removeItem(LEGACY_IPA_CACHE_KEY);
    localStorage.removeItem(LEGACY_BEST_SCORES_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Get all sentences ordered by user-defined order then createdAt
 */
export async function getSentences() {
  const rows = await db.sentences.orderBy('order').toArray();
  return rows.sort((a, b) => {
    const orderDiff = (a.order ?? 0) - (b.order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

/**
 * Save/sync edited list of sentence strings while preserving existing IDs, IPA, bestScore & attempts
 * @param {string[]} sentenceTexts
 */
export async function saveSentences(sentenceTexts) {
  const now = new Date().toISOString();

  return db.transaction('rw', db.sentences, db.attempts, async () => {
    const existing = await db.sentences.toArray();
    const byText = new Map();
    for (const item of existing) {
      if (!byText.has(item.text)) {
        byText.set(item.text, item);
      }
    }

    const nextRecords = [];
    const keptIds = new Set();

    sentenceTexts.forEach((rawText, idx) => {
      const text = (rawText || '').trim();
      if (!text) return;

      const match = byText.get(text);
      if (match && !keptIds.has(match.id)) {
        keptIds.add(match.id);
        nextRecords.push({
          ...match,
          order: idx,
          updatedAt: now,
        });
      } else {
        const newId = generateId();
        keptIds.add(newId);
        nextRecords.push({
          id: newId,
          text,
          ipaWords: match?.ipaWords || [],
          bestScore: match?.bestScore ?? null,
          order: idx,
          createdAt: now,
          updatedAt: now,
        });
      }
    });

    const removedIds = existing
      .filter((item) => !keptIds.has(item.id))
      .map((item) => item.id);

    if (removedIds.length > 0) {
      await db.sentences.bulkDelete(removedIds);
      await db.attempts.where('sentenceId').anyOf(removedIds).delete();
    }

    if (nextRecords.length > 0) {
      await db.sentences.bulkPut(nextRecords);
    }

    return nextRecords;
  });
}

/**
 * Update IPA words for multiple sentences in IndexedDB
 * @param {Array<{ id: string, ipaWords: Array<{ word: string, ipa: string }> }>} updates
 */
export async function updateBatchSentenceIpa(updates) {
  if (!updates || updates.length === 0) return;
  const now = new Date().toISOString();

  await db.transaction('rw', db.sentences, async () => {
    for (const { id, ipaWords } of updates) {
      if (!id || !Array.isArray(ipaWords) || ipaWords.length === 0) continue;
      await db.sentences.update(id, {
        ipaWords,
        updatedAt: now,
      });
    }
  });
}

/**
 * Delete a single sentence and all its attempts
 */
export async function deleteSentence(sentenceId) {
  if (!sentenceId) return;
  await db.transaction('rw', db.sentences, db.attempts, async () => {
    await db.sentences.delete(sentenceId);
    await db.attempts.where('sentenceId').equals(sentenceId).delete();
  });
}

/**
 * Save a new pronunciation attempt (with Audio Blob), prune old audioBlobs (>5 per sentence),
 * and update sentence.bestScore if higher.
 */
export async function saveAttempt({
  sentenceId,
  score,
  generalFeedback,
  wordResults,
  audioBlob,
}) {
  if (!sentenceId) return null;
  const now = new Date().toISOString();

  const attempt = {
    id: generateId(),
    sentenceId,
    score: typeof score === 'number' ? score : 0,
    generalFeedback: generalFeedback || '',
    wordResults: Array.isArray(wordResults) ? wordResults : [],
    audioBlob: audioBlob || null,
    createdAt: now,
  };

  return db.transaction('rw', db.sentences, db.attempts, async () => {
    await db.attempts.add(attempt);

    // Update bestScore on parent sentence if improved
    const sentence = await db.sentences.get(sentenceId);
    let updatedBestScore = sentence?.bestScore ?? null;
    if (
      sentence &&
      typeof attempt.score === 'number' &&
      (sentence.bestScore === null ||
        sentence.bestScore === undefined ||
        attempt.score > sentence.bestScore)
    ) {
      updatedBestScore = attempt.score;
      await db.sentences.update(sentenceId, {
        bestScore: updatedBestScore,
        updatedAt: now,
      });
    }

    // Smart storage limit: keep at most MAX_AUDIO_BLOBS_PER_SENTENCE recent audioBlobs per sentence
    const sentenceAttempts = await db.attempts
      .where('sentenceId')
      .equals(sentenceId)
      .toArray();

    const withAudio = sentenceAttempts
      .filter((a) => a.audioBlob instanceof Blob || Boolean(a.audioBlob))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    if (withAudio.length > MAX_AUDIO_BLOBS_PER_SENTENCE) {
      const toPrune = withAudio.slice(MAX_AUDIO_BLOBS_PER_SENTENCE);
      for (const oldAttempt of toPrune) {
        await db.attempts.update(oldAttempt.id, { audioBlob: null });
      }
    }

    return { attempt, updatedBestScore };
  });
}

/**
 * Get the most recent attempt for a sentence (including its audioBlob if present)
 */
export async function getLatestAttempt(sentenceId) {
  if (!sentenceId) return null;
  const list = await db.attempts
    .where('sentenceId')
    .equals(sentenceId)
    .toArray();

  if (!list || list.length === 0) return null;
  list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return list[0];
}

/**
 * Export all sentences, IPA, and attempts (omitting heavy audioBlob) as a portable JSON object
 */
export async function exportDataJSON() {
  const [sentences, attempts] = await Promise.all([
    getSentences(),
    db.attempts.toArray(),
  ]);

  const lightweightAttempts = attempts.map((item) => ({
    id: item.id,
    sentenceId: item.sentenceId,
    score: item.score,
    generalFeedback: item.generalFeedback,
    wordResults: item.wordResults,
    createdAt: item.createdAt,
  }));

  return {
    app: 'SpeakingCoachDB',
    version: 1,
    exportedAt: new Date().toISOString(),
    sentences,
    attempts: lightweightAttempts,
  };
}

/**
 * Import backup JSON into IndexedDB while avoiding duplicates by id or text
 */
export async function importDataJSON(payload) {
  if (!payload || !Array.isArray(payload.sentences)) {
    throw new Error('File JSON không hợp lệ hoặc thiếu danh sách câu.');
  }

  const now = new Date().toISOString();

  return db.transaction('rw', db.sentences, db.attempts, async () => {
    const existingSentences = await db.sentences.toArray();
    const existingById = new Map(existingSentences.map((s) => [s.id, s]));
    const existingByText = new Map(existingSentences.map((s) => [s.text.trim(), s]));
    let maxOrder = existingSentences.reduce(
      (max, s) => Math.max(max, typeof s.order === 'number' ? s.order : 0),
      -1
    );

    const idRemap = new Map();
    const sentencesToPut = [];

    for (const raw of payload.sentences) {
      const text = typeof raw?.text === 'string' ? raw.text.trim() : '';
      if (!text) continue;

      const matchById = raw.id ? existingById.get(raw.id) : null;
      const matchByText = existingByText.get(text);
      const existing = matchById || matchByText;

      if (existing) {
        if (raw.id) idRemap.set(raw.id, existing.id);

        const mergedIpa =
          Array.isArray(existing.ipaWords) && existing.ipaWords.length > 0
            ? existing.ipaWords
            : Array.isArray(raw.ipaWords)
            ? raw.ipaWords
            : [];

        const existingScore =
          typeof existing.bestScore === 'number' ? existing.bestScore : null;
        const incomingScore =
          typeof raw.bestScore === 'number' ? raw.bestScore : null;
        const mergedBestScore =
          existingScore !== null && incomingScore !== null
            ? Math.max(existingScore, incomingScore)
            : existingScore ?? incomingScore;

        const updated = {
          ...existing,
          ipaWords: mergedIpa,
          bestScore: mergedBestScore,
          updatedAt: now,
        };
        sentencesToPut.push(updated);
        existingById.set(existing.id, updated);
        existingByText.set(text, updated);
      } else {
        maxOrder += 1;
        const newId = raw.id || generateId();
        if (raw.id) idRemap.set(raw.id, newId);

        const created = {
          id: newId,
          text,
          ipaWords: Array.isArray(raw.ipaWords) ? raw.ipaWords : [],
          bestScore: typeof raw.bestScore === 'number' ? raw.bestScore : null,
          order: typeof raw.order === 'number' ? raw.order : maxOrder,
          createdAt: raw.createdAt || now,
          updatedAt: now,
        };
        sentencesToPut.push(created);
        existingById.set(newId, created);
        existingByText.set(text, created);
      }
    }

    if (sentencesToPut.length > 0) {
      await db.sentences.bulkPut(sentencesToPut);
    }

    // Import attempts without duplicating by id
    if (Array.isArray(payload.attempts) && payload.attempts.length > 0) {
      const existingAttemptIds = new Set(
        (await db.attempts.toCollection().primaryKeys()) || []
      );
      const attemptsToAdd = [];

      for (const att of payload.attempts) {
        if (!att || !att.sentenceId) continue;
        const attemptId = att.id || generateId();
        if (existingAttemptIds.has(attemptId)) continue;

        const targetSentenceId = idRemap.get(att.sentenceId) || att.sentenceId;
        if (!existingById.has(targetSentenceId)) continue;

        existingAttemptIds.add(attemptId);
        attemptsToAdd.push({
          id: attemptId,
          sentenceId: targetSentenceId,
          score: typeof att.score === 'number' ? att.score : 0,
          generalFeedback: att.generalFeedback || '',
          wordResults: Array.isArray(att.wordResults) ? att.wordResults : [],
          audioBlob: null,
          createdAt: att.createdAt || now,
        });
      }

      if (attemptsToAdd.length > 0) {
        await db.attempts.bulkAdd(attemptsToAdd);
      }
    }

    return getSentences();
  });
}
