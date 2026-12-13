import React, { useState, useEffect, useRef, useCallback } from 'react';
import ControlBar from './components/ControlBar';
import SentenceCard from './components/SentenceCard';
import RecorderPanel from './components/RecorderPanel';
import SentenceList from './components/SentenceList';
import {
  generateBatchSentenceIpa,
  evaluateShadowingAudio,
} from './services/geminiService';
import {
  migrateFromLocalStorageIfNeeded,
  getSentences,
  saveSentences,
  updateBatchSentenceIpa,
  saveAttempt,
  getLatestAttempt,
  exportDataJSON,
  importDataJSON,
} from './services/storageService';
import {
  blobToBase64,
  getSupportedMimeType,
  splitIntoSentences,
  pickBestVoice,
  estimateSentenceDurationMs,
} from './utils/shadowingUtils';

export default function App() {
  // ==========================================
  // SENTENCES & STORAGE STATE (INDEXEDDB)
  // ==========================================
  const [sentences, setSentences] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isStorageReady, setIsStorageReady] = useState(false);
  const [isGeneratingIpa, setIsGeneratingIpa] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);

  // ==========================================
  // SHADOWING CONTROLS & DISPLAY PREFERENCES
  // ==========================================
  const [speed, setSpeed] = useState(1);
  const [repeatCount, setRepeatCount] = useState(1);
  const [flowMode, setFlowMode] = useState('wait_speak'); // 'wait_speak' | 'continuous' | 'manual'
  const [extraWaitPct, setExtraWaitPct] = useState(0.5); // +50%
  const [voiceId, setVoiceId] = useState('uk-male');
  const [showIpa, setShowIpa] = useState(true);
  const [hideText, setHideText] = useState(false);
  const [autoRecord, setAutoRecord] = useState(false);

  // ==========================================
  // PLAYBACK FLOW & RECORDING STATE
  // ==========================================
  const [availableVoices, setAvailableVoices] = useState([]);
  const [isPlayingFlow, setIsPlayingFlow] = useState(false);
  const [flowPhase, setFlowPhase] = useState('idle'); // 'idle' | 'speaking' | 'waiting'
  const [currentRepeat, setCurrentRepeat] = useState(1);
  const [waitRemainingMs, setWaitRemainingMs] = useState(0);
  const [waitTotalMs, setWaitTotalMs] = useState(0);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [autoRecordStopRemainingMs, setAutoRecordStopRemainingMs] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [micError, setMicError] = useState('');
  const [analysisError, setAnalysisError] = useState('');
  const [isPlayingBackUserAudio, setIsPlayingBackUserAudio] = useState(false);

  // Active sentence evaluation & audio object URL (loaded from IndexedDB)
  const [currentEvaluation, setCurrentEvaluation] = useState(null);
  const [currentUserAudioUrl, setCurrentUserAudioUrl] = useState(null);

  // ==========================================
  // REFS FOR RACE-FREE ASYNC ORCHESTRATION
  // ==========================================
  const flowSessionRef = useRef(0);
  const activeUtteranceRef = useRef(null); // Prevents Chromium GC bug on SpeechSynthesisUtterance
  const stepTimeoutRef = useRef(null);
  const waitIntervalRef = useRef(null);

  const mediaRecorderRef = useRef(null);
  const micStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordingAbortedRef = useRef(false);
  const recordTimerRef = useRef(null);
  const autoRecordStopTimeoutRef = useRef(null);
  const autoRecordCountdownRef = useRef(null);
  const userAudioPlayerRef = useRef(null);
  const activeAudioObjectUrlRef = useRef(null);

  // Live settings refs so async speech/recording callbacks always see fresh values
  const settingsRef = useRef({
    sentences,
    currentIndex,
    speed,
    repeatCount,
    flowMode,
    extraWaitPct,
    voiceId,
    autoRecord,
    availableVoices,
  });

  useEffect(() => {
    settingsRef.current = {
      sentences,
      currentIndex,
      speed,
      repeatCount,
      flowMode,
      extraWaitPct,
      voiceId,
      autoRecord,
      availableVoices,
    };
  }, [
    sentences,
    currentIndex,
    speed,
    repeatCount,
    flowMode,
    extraWaitPct,
    voiceId,
    autoRecord,
    availableVoices,
  ]);

  const currentSentenceObj = sentences[currentIndex] || null;
  const currentSentenceText = currentSentenceObj?.text || '';
  const currentSentenceId = currentSentenceObj?.id || null;
  const currentWordIpa =
    currentSentenceObj?.ipaWords?.length > 0 ? currentSentenceObj.ipaWords : null;

  // Helper to safely replace & revoke active ObjectURL
  const replaceActiveAudioUrl = useCallback((nextBlobOrNull) => {
    if (activeAudioObjectUrlRef.current) {
      URL.revokeObjectURL(activeAudioObjectUrlRef.current);
      activeAudioObjectUrlRef.current = null;
    }
    if (nextBlobOrNull instanceof Blob && nextBlobOrNull.size > 0) {
      const nextUrl = URL.createObjectURL(nextBlobOrNull);
      activeAudioObjectUrlRef.current = nextUrl;
      setCurrentUserAudioUrl(nextUrl);
    } else {
      setCurrentUserAudioUrl(null);
    }
  }, []);

  // ==========================================
  // LOAD WEB SPEECH VOICES
  // ==========================================
  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;

    const updateVoices = () => {
      const list = window.speechSynthesis.getVoices() || [];
      if (list.length > 0) {
        setAvailableVoices(list);
      }
    };

    updateVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', updateVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', updateVoices);
    };
  }, []);

  // ==========================================
  // BATCH IPA GENERATION & INDEXEDDB PERSISTENCE
  // ==========================================
  const ensureIpaForSentences = useCallback(async (sentenceRecords) => {
    if (!sentenceRecords || sentenceRecords.length === 0) return;

    const missing = sentenceRecords.filter(
      (s) => s.text && (!Array.isArray(s.ipaWords) || s.ipaWords.length === 0)
    );
    if (missing.length === 0) return;

    setIsGeneratingIpa(true);
    try {
      const items = await generateBatchSentenceIpa(missing.map((m) => m.text));
      if (items && items.length > 0) {
        const updates = [];
        const updatesById = new Map();

        items.forEach((item, posIdx) => {
          const targetIdx =
            typeof item.index === 'number' &&
            item.index >= 1 &&
            item.index <= missing.length
              ? item.index - 1
              : posIdx;
          const targetRecord = missing[targetIdx];
          if (targetRecord && Array.isArray(item.words) && item.words.length > 0) {
            updates.push({ id: targetRecord.id, ipaWords: item.words });
            updatesById.set(targetRecord.id, item.words);
          }
        });

        if (updates.length > 0) {
          await updateBatchSentenceIpa(updates);
          setSentences((prev) =>
            prev.map((s) =>
              updatesById.has(s.id) ? { ...s, ipaWords: updatesById.get(s.id) } : s
            )
          );
        }
      }
    } catch {
      // Non-fatal: sentence text still renders cleanly even if IPA pre-generation fails
    } finally {
      setIsGeneratingIpa(false);
    }
  }, []);

  // ==========================================
  // INITIALIZE INDEXEDDB & MIGRATE LEGACY DATA
  // ==========================================
  useEffect(() => {
    let cancelled = false;

    async function initStorage() {
      try {
        await migrateFromLocalStorageIfNeeded();
        const stored = await getSentences();
        if (cancelled) return;

        setSentences(stored);
        if (stored.length === 0) {
          setIsEditorOpen(true);
        } else {
          ensureIpaForSentences(stored);
        }
      } catch {
        if (!cancelled) {
          setIsEditorOpen(true);
        }
      } finally {
        if (!cancelled) {
          setIsStorageReady(true);
        }
      }
    }

    initStorage();
    return () => {
      cancelled = true;
    };
  }, [ensureIpaForSentences]);

  // ==========================================
  // LOAD LATEST ATTEMPT WHEN SENTENCE CHANGES
  // ==========================================
  useEffect(() => {
    if (!isStorageReady) return;
    let cancelled = false;

    async function loadSentenceHistory() {
      if (!currentSentenceId) {
        if (!cancelled) {
          setCurrentEvaluation(null);
          replaceActiveAudioUrl(null);
        }
        return;
      }

      try {
        const latest = await getLatestAttempt(currentSentenceId);
        if (cancelled) return;

        if (latest) {
          setCurrentEvaluation({
            overall_score: latest.score,
            general_feedback: latest.generalFeedback,
            words: latest.wordResults || [],
          });
          replaceActiveAudioUrl(latest.audioBlob || null);
        } else {
          setCurrentEvaluation(null);
          replaceActiveAudioUrl(null);
        }
      } catch {
        if (!cancelled) {
          setCurrentEvaluation(null);
          replaceActiveAudioUrl(null);
        }
      }
    }

    loadSentenceHistory();
    return () => {
      cancelled = true;
    };
  }, [isStorageReady, currentSentenceId, replaceActiveAudioUrl]);

  // ==========================================
  // CLEANUP & ABORT HELPERS
  // ==========================================
  const clearFlowTimers = useCallback(() => {
    if (stepTimeoutRef.current) {
      clearTimeout(stepTimeoutRef.current);
      stepTimeoutRef.current = null;
    }
    if (waitIntervalRef.current) {
      clearInterval(waitIntervalRef.current);
      waitIntervalRef.current = null;
    }
  }, []);

  const clearRecordingTimers = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (autoRecordStopTimeoutRef.current) {
      clearTimeout(autoRecordStopTimeoutRef.current);
      autoRecordStopTimeoutRef.current = null;
    }
    if (autoRecordCountdownRef.current) {
      clearInterval(autoRecordCountdownRef.current);
      autoRecordCountdownRef.current = null;
    }
    setAutoRecordStopRemainingMs(null);
  }, []);

  const stopUserAudioPlayback = useCallback(() => {
    if (userAudioPlayerRef.current) {
      userAudioPlayerRef.current.pause();
      userAudioPlayerRef.current.currentTime = 0;
      userAudioPlayerRef.current = null;
    }
    setIsPlayingBackUserAudio(false);
  }, []);

  const abortActiveRecording = useCallback(() => {
    clearRecordingTimers();
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      recordingAbortedRef.current = true;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setIsRecording(false);
    setRecordingSeconds(0);
  }, [clearRecordingTimers]);

  const stopAllActiveOperations = useCallback(
    ({ abortRecording = true } = {}) => {
      flowSessionRef.current += 1;
      activeUtteranceRef.current = null;
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      clearFlowTimers();
      stopUserAudioPlayback();
      setIsPlayingFlow(false);
      setFlowPhase('idle');
      setWaitRemainingMs(0);
      setWaitTotalMs(0);
      setCurrentRepeat(1);

      if (abortRecording) {
        abortActiveRecording();
      }
    },
    [clearFlowTimers, stopUserAudioPlayback, abortActiveRecording]
  );

  // Unmount cleanup
  useEffect(() => {
    return () => {
      stopAllActiveOperations({ abortRecording: true });
      if (activeAudioObjectUrlRef.current) {
        URL.revokeObjectURL(activeAudioObjectUrlRef.current);
        activeAudioObjectUrlRef.current = null;
      }
    };
  }, [stopAllActiveOperations]);

  // ==========================================
  // GEMINI AUDIO EVALUATION & RECORDING ENGINE
  // ==========================================
  const submitAudioForEvaluation = useCallback(
    async (blob, mimeType, targetSentenceObj) => {
      if (!blob || blob.size === 0 || !targetSentenceObj?.id) return;

      setIsAnalyzing(true);
      setAnalysisError('');

      try {
        const base64Audio = await blobToBase64(blob);
        const result = await evaluateShadowingAudio({
          base64Audio,
          mimeType,
          targetSentence: targetSentenceObj.text,
        });

        // Persist attempt + audioBlob to IndexedDB (pruning >5 audio blobs per sentence)
        const saved = await saveAttempt({
          sentenceId: targetSentenceObj.id,
          score: result?.overall_score ?? 0,
          generalFeedback: result?.general_feedback || '',
          wordResults: result?.words || [],
          audioBlob: blob,
        });

        // Update IPA on sentence if it didn't have cached IPA yet
        let newIpaWords = null;
        if (
          Array.isArray(result?.words) &&
          result.words.length > 0 &&
          (!Array.isArray(targetSentenceObj.ipaWords) ||
            targetSentenceObj.ipaWords.length === 0)
        ) {
          newIpaWords = result.words.map((w) => ({ word: w.word, ipa: w.ipa }));
          await updateBatchSentenceIpa([
            { id: targetSentenceObj.id, ipaWords: newIpaWords },
          ]);
        }

        // Update sentences state (bestScore + optional ipaWords)
        setSentences((prev) =>
          prev.map((s) => {
            if (s.id !== targetSentenceObj.id) return s;
            return {
              ...s,
              bestScore:
                saved?.updatedBestScore !== undefined
                  ? saved.updatedBestScore
                  : s.bestScore,
              ipaWords: newIpaWords || s.ipaWords,
            };
          })
        );

        // Update UI only if user is still viewing this sentence
        const activeObj = settingsRef.current.sentences[settingsRef.current.currentIndex];
        if (activeObj?.id === targetSentenceObj.id) {
          setCurrentEvaluation(result);
        }
      } catch (err) {
        setAnalysisError(
          err.message || 'Đã xảy ra lỗi khi chấm điểm giọng nói. Vui lòng thử lại.'
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    []
  );

  /**
   * Start MediaRecorder (supports manual toggle or timed auto-recording)
   */
  const startRecordingSession = useCallback(
    async ({ targetSentenceObj, autoStopDurationMs = null } = {}) => {
      const sentenceObj =
        targetSentenceObj ||
        settingsRef.current.sentences[settingsRef.current.currentIndex];
      if (!sentenceObj?.id) return false;

      setMicError('');
      setAnalysisError('');
      stopUserAudioPlayback();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMicError(
          'Trình duyệt không hỗ trợ ghi âm trực tiếp. Hãy dùng Chrome hoặc Edge mới nhất.'
        );
        return false;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        micStreamRef.current = stream;
        recordingAbortedRef.current = false;
        audioChunksRef.current = [];

        const mimeType = getSupportedMimeType();
        const effectiveMime = mimeType || 'audio/webm';
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        return await new Promise((resolve) => {
          recorder.ondataavailable = (event) => {
            if (event.data && event.data.size > 0) {
              audioChunksRef.current.push(event.data);
            }
          };

          recorder.onstop = () => {
            clearRecordingTimers();
            setIsRecording(false);

            if (micStreamRef.current) {
              micStreamRef.current.getTracks().forEach((track) => track.stop());
              micStreamRef.current = null;
            }

            if (recordingAbortedRef.current) {
              resolve(false);
              return;
            }

            const blob = new Blob(audioChunksRef.current, { type: effectiveMime });
            if (blob.size > 0) {
              const activeObj =
                settingsRef.current.sentences[settingsRef.current.currentIndex];
              if (activeObj?.id === sentenceObj.id) {
                replaceActiveAudioUrl(blob);
              }
              submitAudioForEvaluation(blob, effectiveMime, sentenceObj);
            }
            resolve(true);
          };

          mediaRecorderRef.current = recorder;
          recorder.start(200);
          setIsRecording(true);
          setRecordingSeconds(0);

          clearRecordingTimers();
          recordTimerRef.current = setInterval(() => {
            setRecordingSeconds((prev) => prev + 1);
          }, 1000);

          if (autoStopDurationMs && autoStopDurationMs > 0) {
            const endAt = Date.now() + autoStopDurationMs;
            setAutoRecordStopRemainingMs(autoStopDurationMs);

            autoRecordCountdownRef.current = setInterval(() => {
              const rem = Math.max(0, endAt - Date.now());
              setAutoRecordStopRemainingMs(rem);
            }, 100);

            autoRecordStopTimeoutRef.current = setTimeout(() => {
              if (
                mediaRecorderRef.current &&
                mediaRecorderRef.current.state !== 'inactive'
              ) {
                mediaRecorderRef.current.stop();
              }
            }, autoStopDurationMs);
          }
        });
      } catch (err) {
        clearRecordingTimers();
        setIsRecording(false);
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          setMicError(
            'Bạn đã từ chối quyền truy cập Micro. Vui lòng cấp quyền Micro trên trình duyệt và thử lại.'
          );
        } else if (err.name === 'NotFoundError') {
          setMicError('Không tìm thấy thiết bị Micro. Hãy kiểm tra lại tai nghe hoặc mic.');
        } else {
          setMicError(`Không thể khởi động Micro: ${err.message}`);
        }
        return false;
      }
    },
    [
      clearRecordingTimers,
      stopUserAudioPlayback,
      replaceActiveAudioUrl,
      submitAudioForEvaluation,
    ]
  );

  const stopManualRecording = useCallback(() => {
    clearRecordingTimers();
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      recordingAbortedRef.current = false;
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }, [clearRecordingTimers]);

  // ==========================================
  // TTS SINGLE UTTERANCE PROMISE WRAPPER
  // ==========================================
  const speakSingleUtterance = useCallback((text, sessionId) => {
    return new Promise((resolve) => {
      if (
        typeof window === 'undefined' ||
        !window.speechSynthesis ||
        !text ||
        flowSessionRef.current !== sessionId
      ) {
        resolve({ cancelled: true, durationMs: 0 });
        return;
      }

      window.speechSynthesis.cancel();

      const { speed: rate, voiceId: vId, availableVoices: voices } = settingsRef.current;
      const estimatedMs = estimateSentenceDurationMs(text, rate);

      stepTimeoutRef.current = setTimeout(() => {
        if (flowSessionRef.current !== sessionId) {
          resolve({ cancelled: true, durationMs: 0 });
          return;
        }

        const utterance = new SpeechSynthesisUtterance(text);
        const { voice, lang, pitch } = pickBestVoice(
          voices.length > 0 ? voices : window.speechSynthesis.getVoices(),
          vId
        );

        if (voice) utterance.voice = voice;
        utterance.lang = lang;
        utterance.rate = rate;
        utterance.pitch = pitch;

        activeUtteranceRef.current = utterance;
        const startedAt = Date.now();
        let settled = false;

        const finish = (cancelled) => {
          if (settled) return;
          settled = true;
          if (safetyTimer) clearTimeout(safetyTimer);
          if (activeUtteranceRef.current === utterance) {
            activeUtteranceRef.current = null;
          }
          const elapsed = Date.now() - startedAt;
          resolve({
            cancelled: cancelled || flowSessionRef.current !== sessionId,
            durationMs: Math.max(1200, elapsed > 400 ? elapsed : estimatedMs),
          });
        };

        const safetyTimer = setTimeout(() => {
          finish(false);
        }, estimatedMs * 2.5 + 3500);

        utterance.onend = () => finish(false);
        utterance.onerror = () => finish(flowSessionRef.current !== sessionId);

        window.speechSynthesis.speak(utterance);
      }, 35);
    });
  }, []);

  // ==========================================
  // SHADOWING MAIN LOOP ORCHESTRATOR
  // ==========================================
  const runShadowingFromIndex = useCallback(
    async (startIndex) => {
      const list = settingsRef.current.sentences;
      if (!list || list.length === 0 || startIndex < 0 || startIndex >= list.length) {
        return;
      }

      stopAllActiveOperations({ abortRecording: true });
      const sessionId = ++flowSessionRef.current;

      setIsPlayingFlow(true);
      setMicError('');
      setAnalysisError('');

      let idx = startIndex;

      while (idx < settingsRef.current.sentences.length && flowSessionRef.current === sessionId) {
        const sentenceObj = settingsRef.current.sentences[idx];
        const sentenceText = sentenceObj?.text || '';
        setCurrentIndex(idx);

        let lastSpeakDurationMs = estimateSentenceDurationMs(
          sentenceText,
          settingsRef.current.speed
        );

        // Repeat reading N times
        let rep = 1;
        while (rep <= settingsRef.current.repeatCount && flowSessionRef.current === sessionId) {
          setFlowPhase('speaking');
          setCurrentRepeat(rep);

          const { cancelled, durationMs } = await speakSingleUtterance(
            sentenceText,
            sessionId
          );
          if (cancelled || flowSessionRef.current !== sessionId) return;

          lastSpeakDurationMs = durationMs;

          if (rep < settingsRef.current.repeatCount) {
            await new Promise((res) => {
              stepTimeoutRef.current = setTimeout(res, 450);
            });
          }
          rep += 1;
        }

        if (flowSessionRef.current !== sessionId) return;

        const mode = settingsRef.current.flowMode;
        const extraPct = settingsRef.current.extraWaitPct;
        const shouldAutoRecord = settingsRef.current.autoRecord;
        const waitMs = Math.round(lastSpeakDurationMs * (1 + extraPct));

        if (mode === 'manual') {
          setIsPlayingFlow(false);
          setFlowPhase('idle');
          if (shouldAutoRecord) {
            await startRecordingSession({
              targetSentenceObj: sentenceObj,
              autoStopDurationMs: waitMs,
            });
          }
          return;
        }

        if (mode === 'continuous') {
          if (idx + 1 >= settingsRef.current.sentences.length) {
            setIsPlayingFlow(false);
            setFlowPhase('idle');
            return;
          }
          await new Promise((res) => {
            stepTimeoutRef.current = setTimeout(res, 500);
          });
          idx += 1;
          continue;
        }

        // Wait to Speak Mode ('Chờ nói')
        setFlowPhase('waiting');
        setWaitTotalMs(waitMs);
        setWaitRemainingMs(waitMs);

        if (shouldAutoRecord) {
          const endAt = Date.now() + waitMs;
          waitIntervalRef.current = setInterval(() => {
            setWaitRemainingMs(Math.max(0, endAt - Date.now()));
          }, 80);

          const recordedOk = await startRecordingSession({
            targetSentenceObj: sentenceObj,
            autoStopDurationMs: waitMs,
          });

          clearFlowTimers();
          if (!recordedOk || flowSessionRef.current !== sessionId) return;
        } else {
          await new Promise((res) => {
            const endAt = Date.now() + waitMs;
            waitIntervalRef.current = setInterval(() => {
              const rem = Math.max(0, endAt - Date.now());
              setWaitRemainingMs(rem);
            }, 80);

            stepTimeoutRef.current = setTimeout(() => {
              clearFlowTimers();
              res();
            }, waitMs);
          });
        }

        if (flowSessionRef.current !== sessionId) return;

        setWaitRemainingMs(0);
        setWaitTotalMs(0);

        if (idx + 1 < settingsRef.current.sentences.length) {
          idx += 1;
        } else {
          setIsPlayingFlow(false);
          setFlowPhase('idle');
          return;
        }
      }
    },
    [
      stopAllActiveOperations,
      speakSingleUtterance,
      startRecordingSession,
      clearFlowTimers,
    ]
  );

  // ==========================================
  // USER TRANSPORT & INTERACTION HANDLERS
  // ==========================================
  const handleTogglePlay = useCallback(() => {
    if (sentences.length === 0) return;
    if (isPlayingFlow) {
      stopAllActiveOperations({ abortRecording: true });
    } else {
      runShadowingFromIndex(currentIndex);
    }
  }, [sentences.length, isPlayingFlow, stopAllActiveOperations, runShadowingFromIndex, currentIndex]);

  const handleReplayCurrent = useCallback(() => {
    if (sentences.length === 0) return;
    runShadowingFromIndex(currentIndex);
  }, [sentences.length, runShadowingFromIndex, currentIndex]);

  const handleSelectSentence = useCallback(
    (newIndex) => {
      if (newIndex < 0 || newIndex >= sentences.length) return;
      const wasPlaying = isPlayingFlow;
      stopAllActiveOperations({ abortRecording: true });
      setMicError('');
      setAnalysisError('');
      setCurrentIndex(newIndex);
      if (wasPlaying) {
        setTimeout(() => {
          runShadowingFromIndex(newIndex);
        }, 20);
      }
    },
    [sentences.length, isPlayingFlow, stopAllActiveOperations, runShadowingFromIndex]
  );

  const handlePrevSentence = useCallback(() => {
    if (currentIndex > 0) {
      handleSelectSentence(currentIndex - 1);
    }
  }, [currentIndex, handleSelectSentence]);

  const handleNextSentence = useCallback(() => {
    if (currentIndex < sentences.length - 1) {
      handleSelectSentence(currentIndex + 1);
    }
  }, [currentIndex, sentences.length, handleSelectSentence]);

  const handleToggleManualRecord = useCallback(() => {
    if (!currentSentenceObj || isAnalyzing) return;
    if (isRecording) {
      flowSessionRef.current += 1;
      clearFlowTimers();
      setIsPlayingFlow(false);
      setFlowPhase('idle');
      stopManualRecording();
    } else {
      stopAllActiveOperations({ abortRecording: false });
      startRecordingSession({
        targetSentenceObj: currentSentenceObj,
        autoStopDurationMs: null,
      });
    }
  }, [
    currentSentenceObj,
    isAnalyzing,
    isRecording,
    clearFlowTimers,
    stopManualRecording,
    stopAllActiveOperations,
    startRecordingSession,
  ]);

  const handlePlayUserAudio = useCallback(() => {
    if (!currentUserAudioUrl) return;

    if (isPlayingBackUserAudio) {
      stopUserAudioPlayback();
      return;
    }

    if (isPlayingFlow) {
      stopAllActiveOperations({ abortRecording: false });
    }

    const audio = new Audio(currentUserAudioUrl);
    userAudioPlayerRef.current = audio;
    setIsPlayingBackUserAudio(true);

    audio.onended = () => {
      setIsPlayingBackUserAudio(false);
      userAudioPlayerRef.current = null;
    };
    audio.onerror = () => {
      setIsPlayingBackUserAudio(false);
      userAudioPlayerRef.current = null;
    };

    audio.play().catch(() => {
      setIsPlayingBackUserAudio(false);
      userAudioPlayerRef.current = null;
    });
  }, [
    currentUserAudioUrl,
    isPlayingBackUserAudio,
    isPlayingFlow,
    stopUserAudioPlayback,
    stopAllActiveOperations,
  ]);

  const handleSaveCustomText = useCallback(
    async (rawText) => {
      stopAllActiveOperations({ abortRecording: true });
      const parsedTexts = splitIntoSentences(rawText);
      const savedRecords = await saveSentences(parsedTexts);

      setSentences(savedRecords);
      setCurrentIndex(0);
      setMicError('');
      setAnalysisError('');
      setIsEditorOpen(false);

      if (savedRecords.length > 0) {
        ensureIpaForSentences(savedRecords);
      }
    },
    [stopAllActiveOperations, ensureIpaForSentences]
  );

  // ==========================================
  // BACKUP EXPORT / IMPORT JSON
  // ==========================================
  const handleExportJson = useCallback(async () => {
    try {
      const data = await exportDataJSON();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateTag = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `speaking-coach-backup-${dateTag}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setAnalysisError(err.message || 'Không thể xuất file backup.');
    }
  }, []);

  const handleImportJson = useCallback(
    async (parsedPayload, parseError) => {
      if (parseError) {
        setAnalysisError(parseError);
        return;
      }
      try {
        stopAllActiveOperations({ abortRecording: true });
        const merged = await importDataJSON(parsedPayload);
        setSentences(merged);
        setCurrentIndex(0);
        setAnalysisError('');
        if (merged.length > 0) {
          ensureIpaForSentences(merged);
        }
      } catch (err) {
        setAnalysisError(err.message || 'Không thể nhập dữ liệu từ file JSON.');
      }
    },
    [stopAllActiveOperations, ensureIpaForSentences]
  );

  // ==========================================
  // KEYBOARD SHORTCUTS (Disabled when typing)
  // ==========================================
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (isEditorOpen) return;

      const target = e.target;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevSentence();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextSentence();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleReplayCurrent();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isEditorOpen,
    handleTogglePlay,
    handlePrevSentence,
    handleNextSentence,
    handleReplayCurrent,
  ]);

  // ==========================================
  // RENDER 2-COLUMN SHADOWING WORKSPACE
  // ==========================================
  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 font-sans selection:bg-blue-500/30 selection:text-blue-200">
      <main className="max-w-[1360px] mx-auto px-3.5 sm:px-6 py-4 sm:py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
          {/* LEFT COLUMN: 3 Stacked Shadowing Blocks */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-4">
            {/* Block 1: Shadowing Control Toolbar */}
            <ControlBar
              hasSentences={sentences.length > 0}
              canPrev={currentIndex > 0}
              canNext={currentIndex < sentences.length - 1}
              isPlayingFlow={isPlayingFlow}
              flowPhase={flowPhase}
              waitRemainingMs={waitRemainingMs}
              waitTotalMs={waitTotalMs}
              currentRepeat={currentRepeat}
              repeatCount={repeatCount}
              speed={speed}
              onSpeedChange={setSpeed}
              onRepeatCountChange={setRepeatCount}
              flowMode={flowMode}
              onFlowModeChange={setFlowMode}
              extraWaitPct={extraWaitPct}
              onExtraWaitPctChange={setExtraWaitPct}
              onPrev={handlePrevSentence}
              onReplay={handleReplayCurrent}
              onTogglePlay={handleTogglePlay}
              onNext={handleNextSentence}
            />

            {/* Block 2: Sentence Display & Word-Aligned IPA */}
            <SentenceCard
              sentence={currentSentenceText}
              currentIndex={currentIndex}
              totalSentences={sentences.length}
              wordIpaList={currentWordIpa}
              isIpaLoading={isGeneratingIpa}
              voiceId={voiceId}
              onVoiceChange={setVoiceId}
              showIpa={showIpa}
              onToggleIpa={() => setShowIpa((prev) => !prev)}
              hideText={hideText}
              onToggleHideText={() => setHideText((prev) => !prev)}
              onOpenEditor={() => {
                stopAllActiveOperations({ abortRecording: true });
                setIsEditorOpen(true);
              }}
            />

            {/* Block 3: Recording & Word-by-Word Pronunciation Evaluation */}
            <RecorderPanel
              hasSentences={sentences.length > 0}
              isRecording={isRecording}
              recordingSeconds={recordingSeconds}
              autoRecordStopRemainingMs={autoRecordStopRemainingMs}
              isAnalyzing={isAnalyzing}
              autoRecord={autoRecord}
              onToggleAutoRecord={() => setAutoRecord((prev) => !prev)}
              hasRecordedAudio={Boolean(currentUserAudioUrl)}
              isPlayingBackUserAudio={isPlayingBackUserAudio}
              onToggleRecord={handleToggleManualRecord}
              onPlayUserAudio={handlePlayUserAudio}
              micError={micError}
              analysisError={analysisError}
              evaluation={currentEvaluation}
            />
          </div>

          {/* RIGHT COLUMN: Sentence List Sidebar */}
          <div className="lg:col-span-5 xl:col-span-4">
            <SentenceList
              sentences={sentences}
              currentIndex={currentIndex}
              onSelectSentence={handleSelectSentence}
              isGeneratingIpa={isGeneratingIpa}
              isEditorOpen={isEditorOpen}
              onOpenEditor={() => {
                stopAllActiveOperations({ abortRecording: true });
                setIsEditorOpen(true);
              }}
              onCloseEditor={() => setIsEditorOpen(false)}
              onSaveText={handleSaveCustomText}
              onExportJson={handleExportJson}
              onImportJson={handleImportJson}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
