import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic,
  Square,
  Play,
  Volume2,
  Sparkles,
  History,
  X,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  BookOpen,
  MessageSquare,
  Cpu,
  FileText,
  Trash2,
  ChevronRight,
  Award,
  Gauge,
  Loader2,
  RotateCcw,
  ArrowRight,
  Wand2
} from 'lucide-react';

// ==========================================
// CONSTANTS & PRACTICE PROMPTS
// ==========================================
const STORAGE_KEY = 'english_speaking_coach_history_v1';

const PRACTICE_MODES = [
  {
    id: 'free_talk',
    label: 'Free Talk',
    viLabel: 'Nói tự do',
    icon: MessageSquare,
    description: 'Nói bất kỳ chủ đề nào bạn thích trong 15–60 giây.',
    prompts: [
      'Talk about something interesting that happened to you recently.',
      'What is a skill you really want to master this year and why?',
      'Describe your ideal weekend from morning to night.'
    ]
  },
  {
    id: 'daily_life',
    label: 'Daily Life',
    viLabel: 'Giao tiếp hàng ngày',
    icon: BookOpen,
    description: 'Luyện phản xạ các tình huống đời sống quen thuộc.',
    prompts: [
      'You are ordering coffee and a sandwich at a busy cafe. Make a polite request with one customization.',
      'Explain to a friend why you had to reschedule dinner tonight and suggest a new time.',
      'Describe your morning routine and how you stay productive during the day.'
    ]
  },
  {
    id: 'academic_tech',
    label: 'Academic / Tech',
    viLabel: 'Học thuật / Công nghệ',
    icon: Cpu,
    description: 'Luyện trình bày ý tưởng chuyên sâu, phỏng vấn hoặc thuyết trình.',
    prompts: [
      'Explain how artificial intelligence is changing the way people learn new skills.',
      'Describe a technical problem you solved recently and what you learned from it.',
      'What are the pros and cons of remote work for software teams?'
    ]
  },
  {
    id: 'read_aloud',
    label: 'Read Aloud',
    viLabel: 'Đọc mẫu chuẩn âm',
    icon: FileText,
    description: 'Đọc theo câu mẫu để AI soi kỹ từng âm cuối, trọng âm và ngữ điệu.',
    prompts: [
      'Although the weather forecast predicted heavy rain, we decided to stick to our original schedule and explore the coastal trail.',
      'Developing strong communication skills requires consistent practice, active listening, and the willingness to learn from constructive feedback.',
      'Modern web applications rely on asynchronous architecture to deliver smooth, responsive experiences across different devices.',
      'She sells seashells by the seashore, and the shells she sells are surely seashells.'
    ]
  }
];

// ==========================================
// HELPER FUNCTIONS
// ==========================================

/**
 * Format seconds into MM:SS
 */
function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Convert a Blob to Base64 string (without data URL prefix)
 */
function blobToBase64(blob) {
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
function getSupportedMimeType() {
  const types = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus'
  ];
  for (const type of types) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

/**
 * Color helpers based on score
 */
function getScoreColor(score) {
  if (score >= 85) return { text: 'text-emerald-400', bg: 'bg-emerald-500', ring: 'stroke-emerald-400', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
  if (score >= 70) return { text: 'text-indigo-400', bg: 'bg-indigo-500', ring: 'stroke-indigo-400', badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' };
  if (score >= 50) return { text: 'text-amber-400', bg: 'bg-amber-500', ring: 'stroke-amber-400', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
  return { text: 'text-rose-400', bg: 'bg-rose-500', ring: 'stroke-rose-400', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30' };
}

/**
 * Call Gemini API with exponential backoff
 */
async function evaluateAudioWithGemini({ base64Audio, mimeType, mode, promptText }) {
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY; // Runtime environment injects API key automatically
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${apiKey}`;

  const cleanMimeType = mimeType ? mimeType.split(';')[0] : 'audio/webm';

  const systemInstruction = `You are an expert English Speaking Coach for Vietnamese learners.
Listen carefully to the user's spoken English audio. Evaluate their actual pronunciation (phonemes, ending sounds like /s/, /z/, /t/, /d/, /ed/, word stress, intonation), grammar, fluency, and vocabulary.
Provide all coaching explanations, tips, reasons, and summary feedback in natural, encouraging Vietnamese.
Keep transcripts, IPA transcriptions, corrected English phrases, and the natural version in English.
If the audio is silent or unintelligible, still return valid JSON with overall_score: 0 and explain clearly in Vietnamese in summary_feedback.`;

  const userPrompt = `Practice Mode: ${mode.label} (${mode.viLabel}).
${mode.id === 'read_aloud' ? `Target sentence the user tried to read: "${promptText}"` : `Suggested topic/prompt: "${promptText}"`}

Please listen to the attached audio and return a strict JSON evaluation.`;

  const payload = {
    systemInstruction: {
      parts: [{ text: systemInstruction }]
    },
    contents: [
      {
        role: 'user',
        parts: [
          { text: userPrompt },
          {
            inlineData: {
              mimeType: cleanMimeType,
              data: base64Audio
            }
          }
        ]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          transcript: {
            type: 'STRING',
            description: 'Exact transcript of what the user actually said in English.'
          },
          overall_score: {
            type: 'INTEGER',
            description: 'Overall speaking score from 0 to 100.'
          },
          sub_scores: {
            type: 'OBJECT',
            properties: {
              pronunciation: { type: 'INTEGER' },
              grammar: { type: 'INTEGER' },
              fluency: { type: 'INTEGER' },
              vocabulary: { type: 'INTEGER' }
            },
            required: ['pronunciation', 'grammar', 'fluency', 'vocabulary']
          },
          pronunciation_errors: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                word: { type: 'STRING', description: 'The mispronounced English word.' },
                issue: { type: 'STRING', description: 'Short Vietnamese description of the pronunciation error (e.g., thiếu âm cuối /s/, sai trọng âm).' },
                ipa: { type: 'STRING', description: 'Correct IPA transcription of the word, e.g., /ˈskedʒ.uːl/.' },
                tip: { type: 'STRING', description: 'Actionable Vietnamese tip to fix this sound.' }
              },
              required: ['word', 'issue', 'ipa', 'tip']
            }
          },
          grammar_fixes: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                original: { type: 'STRING', description: 'Original phrase with grammar or expression issue.' },
                corrected: { type: 'STRING', description: 'Corrected, natural English phrase.' },
                reason: { type: 'STRING', description: 'Clear Vietnamese explanation of why it was corrected.' }
              },
              required: ['original', 'corrected', 'reason']
            }
          },
          natural_version: {
            type: 'STRING',
            description: 'A natural, native-like version of what the user wanted to say in English.'
          },
          summary_feedback: {
            type: 'STRING',
            description: 'Concise, encouraging coaching advice in Vietnamese (2-3 sentences).'
          }
        },
        required: [
          'transcript',
          'overall_score',
          'sub_scores',
          'pronunciation_errors',
          'grammar_fixes',
          'natural_version',
          'summary_feedback'
        ]
      }
    }
  };

  const maxRetries = 3;
  let delay = 1000;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        if (response.status === 429 || response.status >= 500) {
          if (attempt < maxRetries) {
            await new Promise((r) => setTimeout(r, delay));
            delay *= 2;
            continue;
          }
        }
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData?.error?.message || `Lỗi API (${response.status})`);
      }

      const result = await response.json();
      const text = result?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        throw new Error('AI không trả về dữ liệu đánh giá hợp lệ.');
      }
      return JSON.parse(text);
    } catch (err) {
      if (attempt < maxRetries && (err.name === 'TypeError' || err.message.includes('fetch'))) {
        await new Promise((r) => setTimeout(r, delay));
        delay *= 2;
        continue;
      }
      throw err;
    }
  }
}

// ==========================================
// SUB-COMPONENTS
// ==========================================

/**
 * Circular Score Gauge
 */
function ScoreRing({ score }) {
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score || 0));
  const offset = circumference - (clamped / 100) * circumference;
  const colors = getScoreColor(clamped);

  return (
    <div className="relative flex items-center justify-center w-28 h-28 shrink-0">
      <svg className="w-28 h-28 -rotate-90" viewBox="0 0 112 112">
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
          className="text-slate-800"
        />
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={`${colors.ring} transition-all duration-700 ease-out`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`text-3xl font-bold tracking-tight ${colors.text}`}>{clamped}</span>
        <span className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">/ 100</span>
      </div>
    </div>
  );
}

/**
 * Sub-score Progress Bar
 */
function SubScoreBar({ label, score }) {
  const clamped = Math.max(0, Math.min(100, score || 0));
  const colors = getScoreColor(clamped);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-300 font-medium">{label}</span>
        <span className={`font-semibold ${colors.text}`}>{clamped}%</span>
      </div>
      <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full ${colors.bg} transition-all duration-700 ease-out`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

// ==========================================
// MAIN APP COMPONENT
// ==========================================
export default function App() {
  // Practice mode & prompt state
  const [selectedModeId, setSelectedModeId] = useState('read_aloud');
  const [promptIndex, setPromptIndex] = useState(0);
  const [customReadAloud, setCustomReadAloud] = useState('');
  const [useCustomText, setUseCustomText] = useState(false);

  // Audio recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [audioMimeType, setAudioMimeType] = useState('audio/webm');
  const [micError, setMicError] = useState('');
  const [audioLevels, setAudioLevels] = useState(new Array(16).fill(12));

  // Evaluation state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [evaluation, setEvaluation] = useState(null);

  // TTS state
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [speakingId, setSpeakingId] = useState(null);

  // History state
  const [history, setHistory] = useState([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  // Refs for MediaRecorder & Audio Visualizer
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const animFrameRef = useRef(null);

  const currentMode = PRACTICE_MODES.find((m) => m.id === selectedModeId) || PRACTICE_MODES[0];
  const activePromptText =
    selectedModeId === 'read_aloud' && useCustomText && customReadAloud.trim()
      ? customReadAloud.trim()
      : currentMode.prompts[promptIndex % currentMode.prompts.length];

  // Load history from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        setHistory(JSON.parse(saved));
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Cleanup audio URL and recording resources on unmount
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      stopVisualizer();
      if (timerRef.current) clearInterval(timerRef.current);
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    };
  }, [audioUrl]);

  const saveToHistory = useCallback((newResult, modeObj, promptUsed) => {
    const entry = {
      id: Date.now().toString(),
      timestamp: new Date().toISOString(),
      modeId: modeObj.id,
      modeLabel: modeObj.label,
      prompt: promptUsed,
      evaluation: newResult
    };
    setHistory((prev) => {
      const updated = [entry, ...prev].slice(0, 25);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Ignore quota errors
      }
      return updated;
    });
  }, []);

  const deleteHistoryItem = (id, e) => {
    e.stopPropagation();
    setHistory((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Ignore
      }
      return updated;
    });
  };

  const clearAllHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  // Stop audio visualizer
  const stopVisualizer = () => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setAudioLevels(new Array(16).fill(12));
  };

  // Start recording
  const startRecording = async () => {
    setMicError('');
    setAnalysisError('');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError('Trình duyệt của bạn không hỗ trợ ghi âm trực tiếp. Hãy dùng Chrome hoặc Edge phiên bản mới.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      streamRef.current = stream;

      const mimeType = getSupportedMimeType();
      setAudioMimeType(mimeType || 'audio/webm');

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: mimeType || 'audio/webm' });
        setAudioBlob(blob);
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);

        // Stop all mic tracks
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
        stopVisualizer();
      };

      mediaRecorderRef.current = recorder;
      recorder.start(200);
      setIsRecording(true);
      setRecordingTime(0);

      // Timer
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);

      // Real-time Audio Visualizer
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const audioCtx = new AudioCtx();
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        const source = audioCtx.createMediaStreamSource(stream);
        source.connect(analyser);

        audioContextRef.current = audioCtx;
        analyserRef.current = analyser;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const updateBars = () => {
          if (!analyserRef.current) return;
          analyserRef.current.getByteFrequencyData(dataArray);
          const bars = [];
          for (let i = 0; i < 16; i++) {
            const val = dataArray[i] || 0;
            const height = Math.max(12, Math.min(100, Math.round((val / 255) * 100)));
            bars.push(height);
          }
          setAudioLevels(bars);
          animFrameRef.current = requestAnimationFrame(updateBars);
        };
        updateBars();
      } catch {
        // Fallback if Web Audio API fails
      }
    } catch (err) {
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setMicError('Bạn đã từ chối quyền truy cập Micro. Vui lòng bật quyền Micro trên thanh địa chỉ trình duyệt và thử lại.');
      } else if (err.name === 'NotFoundError') {
        setMicError('Không tìm thấy thiết bị Micro. Hãy kiểm tra lại tai nghe hoặc mic của bạn.');
      } else {
        setMicError(`Không thể khởi động Micro: ${err.message}`);
      }
    }
  };

  // Stop recording
  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
  };

  // Reset recording
  const resetRecording = () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioBlob(null);
    setAudioUrl(null);
    setRecordingTime(0);
    setAnalysisError('');
  };

  // Analyze audio with Gemini
  const handleAnalyze = async () => {
    if (!audioBlob) return;
    setIsAnalyzing(true);
    setAnalysisError('');

    try {
      const base64Audio = await blobToBase64(audioBlob);
      const result = await evaluateAudioWithGemini({
        base64Audio,
        mimeType: audioMimeType,
        mode: currentMode,
        promptText: activePromptText
      });
      setEvaluation(result);
      saveToHistory(result, currentMode, activePromptText);
    } catch (err) {
      setAnalysisError(err.message || 'Đã xảy ra lỗi khi phân tích giọng nói. Vui lòng thử lại.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Text-to-Speech helper
  const speakText = (text, id, speedOverride = null) => {
    if (!window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();

    if (speakingId === id) {
      setSpeakingId(null);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = speedOverride ?? ttsSpeed;

    // Prefer a natural en-US voice if available
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice =
      voices.find((v) => v.lang === 'en-US' && (v.name.includes('Google') || v.name.includes('Natural'))) ||
      voices.find((v) => v.lang.startsWith('en-US')) ||
      voices.find((v) => v.lang.startsWith('en'));
    if (preferredVoice) utterance.voice = preferredVoice;

    utterance.onstart = () => setSpeakingId(id);
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);

    window.speechSynthesis.speak(utterance);
  };

  // Switch practice mode
  const handleModeChange = (modeId) => {
    setSelectedModeId(modeId);
    setPromptIndex(0);
    setUseCustomText(false);
  };

  const handleNextPrompt = () => {
    setPromptIndex((prev) => (prev + 1) % currentMode.prompts.length);
    setUseCustomText(false);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans selection:bg-indigo-500/30 selection:text-indigo-200">
      {/* Subtle Background Glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 -left-40 w-96 h-96 bg-indigo-600/15 rounded-full blur-3xl" />
        <div className="absolute top-1/3 -right-40 w-96 h-96 bg-violet-600/10 rounded-full blur-3xl" />
      </div>

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white leading-tight">
                AI Speaking Coach
              </h1>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Luyện nói tiếng Anh trực tiếp • Chấm phát âm & ngữ pháp bằng Gemini Audio
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-xs text-slate-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Gemini Multimodal Audio</span>
            </div>
            <button
              onClick={() => setIsHistoryOpen(true)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-sm font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <History className="w-4 h-4 text-indigo-400" />
              <span>Lịch sử</span>
              {history.length > 0 && (
                <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded-md bg-indigo-500/20 text-indigo-300">
                  {history.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Bento Grid Content */}
      <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* TOP BENTO ROW: Mode Selector + Recorder Studio */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT CARD: Practice Mode & Prompt (7 cols) */}
          <section className="lg:col-span-7 bg-slate-900/75 border border-slate-800/90 rounded-2xl p-5 sm:p-6 flex flex-col justify-between shadow-xl shadow-black/20">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                  1. Chọn chế độ luyện tập
                </h2>
                <span className="text-xs text-indigo-400 font-medium">{currentMode.viLabel}</span>
              </div>

              {/* Mode Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {PRACTICE_MODES.map((mode) => {
                  const Icon = mode.icon;
                  const active = mode.id === selectedModeId;
                  return (
                    <button
                      key={mode.id}
                      onClick={() => handleModeChange(mode.id)}
                      className={`flex flex-col items-start gap-1.5 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? 'bg-indigo-500/15 border-indigo-500/60 text-white shadow-sm shadow-indigo-500/10'
                          : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-indigo-400' : 'text-slate-500'}`} />
                      <span className="text-xs font-semibold leading-tight">{mode.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Prompt / Sentence Box */}
              <div className="mt-4 p-4 rounded-xl bg-slate-950/80 border border-slate-800/80 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-400">
                    {selectedModeId === 'read_aloud' ? 'Câu mẫu để đọc to:' : 'Gợi ý chủ đề nói:'}
                  </span>
                  <div className="flex items-center gap-2">
                    {selectedModeId === 'read_aloud' && (
                      <button
                        onClick={() => setUseCustomText((prev) => !prev)}
                        className="text-xs text-indigo-400 hover:text-indigo-300 font-medium transition-colors cursor-pointer"
                      >
                        {useCustomText ? 'Dùng câu mẫu' : 'Tự nhập câu'}
                      </button>
                    )}
                    {!useCustomText && (
                      <button
                        onClick={handleNextPrompt}
                        className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Đổi gợi ý</span>
                      </button>
                    )}
                  </div>
                </div>

                {selectedModeId === 'read_aloud' && useCustomText ? (
                  <textarea
                    value={customReadAloud}
                    onChange={(e) => setCustomReadAloud(e.target.value)}
                    placeholder="Nhập hoặc dán đoạn tiếng Anh bạn muốn luyện đọc vào đây..."
                    rows={3}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 resize-none"
                  />
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-base sm:text-lg font-medium text-slate-100 leading-relaxed">
                      "{activePromptText}"
                    </p>
                    {selectedModeId === 'read_aloud' && (
                      <button
                        onClick={() => speakText(activePromptText, 'prompt-tts')}
                        title="Nghe đọc mẫu"
                        className={`shrink-0 p-2.5 rounded-xl border transition-colors cursor-pointer ${
                          speakingId === 'prompt-tts'
                            ? 'bg-indigo-500 border-indigo-400 text-white'
                            : 'bg-slate-900 border-slate-700 text-indigo-400 hover:bg-slate-800'
                        }`}
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <p className="text-xs text-slate-500 mt-4">
              Mẹo: Nói rõ ràng, tự nhiên và giữ khoảng cách 15–20cm với micro để AI nhận diện chính xác âm cuối (ending sounds).
            </p>
          </section>

          {/* RIGHT CARD: Audio Recording Studio (5 cols) */}
          <section className="lg:col-span-5 bg-slate-900/75 border border-slate-800/90 rounded-2xl p-5 sm:p-6 flex flex-col justify-between shadow-xl shadow-black/20">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                2. Phòng thu giọng nói
              </h2>
              <div className="flex items-center gap-2">
                {isRecording && (
                  <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-xs font-semibold text-rose-400">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                    REC {formatTime(recordingTime)}
                  </span>
                )}
                {!isRecording && audioBlob && (
                  <span className="text-xs font-medium text-emerald-400">
                    Đã thu • {formatTime(recordingTime)}
                  </span>
                )}
              </div>
            </div>

            {/* Visualizer & Mic Button */}
            <div className="flex-1 flex flex-col items-center justify-center py-4 space-y-5">
              {/* Animated Audio Bars */}
              <div className="h-14 flex items-center justify-center gap-1.5 w-full max-w-xs">
                {audioLevels.map((level, idx) => (
                  <div
                    key={idx}
                    className={`w-1.5 rounded-full transition-all duration-75 ${
                      isRecording
                        ? 'bg-gradient-to-t from-indigo-500 to-violet-400'
                        : 'bg-slate-800'
                    }`}
                    style={{
                      height: isRecording ? `${Math.max(16, level)}%` : '18%'
                    }}
                  />
                ))}
              </div>

              {/* Record / Stop Button */}
              <div className="flex items-center gap-4">
                {!isRecording ? (
                  <button
                    onClick={startRecording}
                    disabled={isAnalyzing}
                    className="group relative flex items-center justify-center w-20 h-20 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 text-white shadow-lg shadow-indigo-500/30 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  >
                    <Mic className="w-8 h-8" />
                  </button>
                ) : (
                  <button
                    onClick={stopRecording}
                    className="relative flex items-center justify-center w-20 h-20 rounded-full bg-rose-500 hover:bg-rose-400 text-white shadow-lg shadow-rose-500/30 transition-all active:scale-95 cursor-pointer"
                  >
                    <span className="absolute inset-0 rounded-full border-2 border-rose-400 animate-ping opacity-40" />
                    <Square className="w-7 h-7 fill-current" />
                  </button>
                )}
              </div>

              <p className="text-xs text-slate-400 text-center">
                {isRecording
                  ? 'Đang thu âm... Nhấn nút đỏ để dừng lại'
                  : audioBlob
                  ? 'Nghe lại bản thu hoặc bấm Phân tích ngay bên dưới'
                  : 'Nhấn vào Micro để bắt đầu nói tiếng Anh'}
              </p>
            </div>

            {/* Error Alerts */}
            {micError && (
              <div className="mb-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{micError}</span>
              </div>
            )}

            {analysisError && (
              <div className="mb-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{analysisError}</span>
              </div>
            )}

            {/* Playback & Analyze Controls */}
            {audioUrl && !isRecording && (
              <div className="space-y-3 pt-3 border-t border-slate-800/80">
                <div className="flex items-center gap-2">
                  <audio
                    controls
                    src={audioUrl}
                    className="w-full h-9 rounded-lg accent-indigo-500"
                  />
                  <button
                    onClick={resetRecording}
                    title="Thu lại"
                    className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>

                <button
                  onClick={handleAnalyze}
                  disabled={isAnalyzing}
                  className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-600/50 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20 transition-all cursor-pointer"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Gemini đang nghe & chấm điểm...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-4 h-4" />
                      <span>Phân tích & Sửa lỗi bằng AI</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </section>
        </div>

        {/* EVALUATION DASHBOARD */}
        {isAnalyzing && !evaluation && (
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-12 flex flex-col items-center justify-center text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center">
              <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">Đang phân tích giọng nói của bạn...</h3>
              <p className="text-sm text-slate-400 mt-1">
                AI đang kiểm tra phát âm từng âm tiết, trọng âm, ngữ pháp và đề xuất cách diễn đạt tự nhiên hơn.
              </p>
            </div>
          </div>
        )}

        {evaluation && (
          <div className="space-y-5 animate-fadeIn">
            {/* ROW 1: Score Overview + Feedback (4 cols) & Transcript vs Natural Version (8 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Score Overview Card */}
              <div className="lg:col-span-5 bg-slate-900/75 border border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xl shadow-black/20">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-indigo-400" />
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                      Điểm tổng quan
                    </h3>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-6">
                  <ScoreRing score={evaluation.overall_score} />
                  <div className="flex-1 w-full space-y-3">
                    <SubScoreBar label="Phát âm (Pronunciation)" score={evaluation.sub_scores?.pronunciation} />
                    <SubScoreBar label="Ngữ pháp (Grammar)" score={evaluation.sub_scores?.grammar} />
                    <SubScoreBar label="Độ trôi chảy (Fluency)" score={evaluation.sub_scores?.fluency} />
                    <SubScoreBar label="Từ vựng (Vocabulary)" score={evaluation.sub_scores?.vocabulary} />
                  </div>
                </div>

                {/* Summary Coaching Feedback */}
                <div className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
                  <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300 mb-1">
                    Nhận xét từ Coach
                  </p>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    {evaluation.summary_feedback}
                  </p>
                </div>
              </div>

              {/* Transcript & Natural Version Card */}
              <div className="lg:col-span-7 bg-slate-900/75 border border-slate-800/90 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-xl shadow-black/20">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1">
                  {/* What you said */}
                  <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                      Bạn đã nói (Transcript)
                    </span>
                    <p className="text-sm sm:text-base text-slate-200 leading-relaxed flex-1">
                      {evaluation.transcript || '(Không nhận diện được lời nói)'}
                    </p>
                  </div>

                  {/* Natural Version */}
                  <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/25 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                          Phiên bản tự nhiên hơn
                        </span>
                      </div>
                      <p className="text-sm sm:text-base text-emerald-50 font-medium leading-relaxed">
                        {evaluation.natural_version}
                      </p>
                    </div>

                    {/* TTS Controls */}
                    <div className="mt-4 pt-3 border-t border-emerald-500/15 flex items-center justify-between gap-2 flex-wrap">
                      <button
                        onClick={() => speakText(evaluation.natural_version, 'natural-tts')}
                        className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                          speakingId === 'natural-tts'
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        <Volume2 className="w-4 h-4" />
                        <span>{speakingId === 'natural-tts' ? 'Đang phát...' : 'Nghe mẫu (en-US)'}</span>
                      </button>

                      {/* Speed Selector */}
                      <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
                        <Gauge className="w-3.5 h-3.5 text-slate-400 ml-1" />
                        {[0.8, 1.0].map((speed) => (
                          <button
                            key={speed}
                            onClick={() => setTtsSpeed(speed)}
                            className={`px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                              ttsSpeed === speed
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {speed}x
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ROW 2: Pronunciation Clinic (6 cols) & Grammar Fixes (6 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Pronunciation Clinic */}
              <div className="lg:col-span-6 bg-slate-900/75 border border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4 shadow-xl shadow-black/20">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                    Phòng khám phát âm (Pronunciation Clinic)
                  </h3>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">
                    {evaluation.pronunciation_errors?.length || 0} điểm cần lưu ý
                  </span>
                </div>

                {!evaluation.pronunciation_errors || evaluation.pronunciation_errors.length === 0 ? (
                  <div className="p-6 rounded-xl bg-emerald-500/5 border border-emerald-500/20 flex items-center gap-3 text-emerald-300 text-sm">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span>Tuyệt vời! AI không phát hiện lỗi phát âm đáng kể nào trong lượt nói này.</span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {evaluation.pronunciation_errors.map((err, idx) => (
                      <div
                        key={idx}
                        className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-slate-700 transition-colors space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-base font-bold text-white">{err.word}</span>
                            <span className="px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/30 text-xs font-mono text-indigo-300">
                              {err.ipa}
                            </span>
                          </div>
                          <button
                            onClick={() => speakText(err.word, `word-${idx}`, 0.85)}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                              speakingId === `word-${idx}`
                                ? 'bg-indigo-500 text-white'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                            }`}
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>Nghe từ</span>
                          </button>
                        </div>
                        <p className="text-xs font-medium text-amber-300">
                          Lỗi: {err.issue}
                        </p>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          Mẹo sửa: {err.tip}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Grammar & Expression Fixes */}
              <div className="lg:col-span-6 bg-slate-900/75 border border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4 shadow-xl shadow-black/20">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                    Sửa ngữ pháp & Cách diễn đạt
                  </h3>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">
                    {evaluation.grammar_fixes?.length || 0} gợi ý
                  </span>
                </div>

                {!evaluation.grammar_fixes || evaluation.grammar_fixes.length === 0 ? (
                  <div className="p-6 rounded-xl bg-emerald-500/5 border border-emerald-500/20 flex items-center gap-3 text-emerald-300 text-sm">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span>Ngữ pháp và cách diễn đạt của bạn rất chuẩn xác!</span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {evaluation.grammar_fixes.map((fix, idx) => (
                      <div
                        key={idx}
                        className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-sm">
                          <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 line-through decoration-rose-400/70">
                            {fix.original}
                          </span>
                          <ArrowRight className="w-4 h-4 text-slate-500 hidden sm:block shrink-0" />
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-medium">
                            {fix.corrected}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          {fix.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* SESSION HISTORY DRAWER */}
      {isHistoryOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setIsHistoryOpen(false)}
          />
          <aside className="relative z-10 w-full max-w-md bg-slate-900 border-l border-slate-800 h-full flex flex-col shadow-2xl">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-indigo-400" />
                <h2 className="text-base font-bold text-white">Lịch sử luyện tập</h2>
              </div>
              <div className="flex items-center gap-2">
                {history.length > 0 && (
                  <button
                    onClick={clearAllHistory}
                    className="text-xs text-rose-400 hover:text-rose-300 px-2 py-1 rounded-lg hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    Xóa tất cả
                  </button>
                )}
                <button
                  onClick={() => setIsHistoryOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {history.length === 0 ? (
                <div className="text-center py-16 text-slate-500 text-sm">
                  Chưa có phiên luyện tập nào được lưu.
                </div>
              ) : (
                history.map((item) => {
                  const scoreColors = getScoreColor(item.evaluation?.overall_score || 0);
                  const dateStr = new Date(item.timestamp).toLocaleString('vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    day: '2-digit',
                    month: '2-digit'
                  });
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        setEvaluation(item.evaluation);
                        setIsHistoryOpen(false);
                      }}
                      className="group p-4 rounded-xl bg-slate-950/70 hover:bg-slate-800/80 border border-slate-800 hover:border-indigo-500/40 transition-all cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-indigo-300">
                            {item.modeLabel}
                          </span>
                          <span className="text-[11px] text-slate-500">• {dateStr}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-md border text-xs font-bold ${scoreColors.badge}`}>
                            {item.evaluation?.overall_score ?? 0}đ
                          </span>
                          <button
                            onClick={(e) => deleteHistoryItem(item.id, e)}
                            className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-500 hover:text-rose-400 transition-all cursor-pointer"
                            title="Xóa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-300 line-clamp-2">
                        "{item.evaluation?.transcript || '...'}"
                      </p>
                      <div className="flex items-center text-[11px] text-indigo-400 font-medium pt-1">
                        <span>Xem chi tiết</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}