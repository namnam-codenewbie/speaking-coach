import Dexie from 'dexie';

// ==========================================
// DEXIE INDEXEDDB SCHEMA (SUPABASE-READY)
// ==========================================
export const db = new Dexie('SpeakingCoachDB');

db.version(1).stores({
  sentences: 'id, text, order, createdAt, updatedAt',
  attempts: 'id, sentenceId, createdAt, [sentenceId+createdAt]',
});
