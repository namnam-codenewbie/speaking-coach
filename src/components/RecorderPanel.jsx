import React, { useState, useEffect, useRef } from 'react';
import { Mic, Square, Ear, Volume2, Loader2, AlertCircle } from 'lucide-react';
import { formatIpaDisplay, getScoreStyle } from '../utils/shadowingUtils';

function WordResultItem({ item, index, activeTipIdx, setActiveTipIdx }) {
  const hasTip = (item.status === 'warning' || item.status === 'error') && Boolean(item.tip?.trim());
  const isOpen = activeTipIdx === index;

  let wordClass = 'text-emerald-400';
  let ipaClass = 'text-emerald-400/80';

  if (item.status === 'warning') {
    wordClass = 'text-amber-400';
    ipaClass = 'text-amber-400/85';
  } else if (item.status === 'error') {
    wordClass = 'text-rose-400 underline decoration-rose-500 decoration-2 underline-offset-4';
    ipaClass = 'text-rose-400/90 underline decoration-rose-500/80 underline-offset-2';
  }

  return (
    <div
      className={`group relative inline-flex flex-col items-start sm:items-center ${
        hasTip ? 'cursor-pointer' : ''
      }`}
      onClick={(e) => {
        if (!hasTip) return;
        e.stopPropagation();
        setActiveTipIdx(isOpen ? null : index);
      }}
    >
      <span className={`text-base sm:text-lg font-medium leading-snug ${wordClass}`}>
        {item.word}
      </span>
      <span className={`text-xs sm:text-[13px] font-mono mt-0.5 ${ipaClass}`}>
        {formatIpaDisplay(item.ipa, false) || '\u00A0'}
      </span>

      {/* Tooltip on hover (desktop) or tap/click (mobile & desktop) */}
      {hasTip && (
        <div
          className={`pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 w-56 sm:w-64 p-2.5 rounded-xl bg-[#0b0f19] border border-slate-700 shadow-2xl text-left z-30 transition-all duration-150 ${
            isOpen
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs font-bold text-white">{item.word}</span>
            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                item.status === 'error'
                  ? 'bg-rose-500/15 text-rose-300'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {formatIpaDisplay(item.ipa, true)}
            </span>
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">{item.tip}</p>
          <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-px border-4 border-transparent border-t-slate-700" />
        </div>
      )}
    </div>
  );
}

export default function RecorderPanel({
  hasSentences,
  isRecording,
  recordingSeconds,
  autoRecordStopRemainingMs,
  isAnalyzing,
  autoRecord,
  onToggleAutoRecord,
  hasRecordedAudio,
  isPlayingBackUserAudio,
  onToggleRecord,
  onPlayUserAudio,
  micError,
  analysisError,
  evaluation,
}) {
  const [activeTipState, setActiveTipState] = useState({ evalRef: null, idx: null });
  const panelRef = useRef(null);

  const activeTipIdx = activeTipState.evalRef === evaluation ? activeTipState.idx : null;
  const setActiveTipIdx = (nextIdx) => {
    setActiveTipState({ evalRef: evaluation, idx: nextIdx });
  };

  useEffect(() => {
    const handleOutsideClick = () => setActiveTipState({ evalRef: null, idx: null });
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  const scoreStyle = getScoreStyle(evaluation?.overall_score ?? 0);

  return (
    <section
      ref={panelRef}
      className="bg-[#111827]/95 border border-slate-800/80 rounded-2xl p-4 sm:p-6 shadow-xl shadow-black/30 space-y-5"
    >
      {/* Top Recording Controls Row */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {/* Mic Button + Prompt Box */}
        <div
          onClick={() => {
            if (hasSentences && !isAnalyzing) onToggleRecord();
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && hasSentences && !isAnalyzing) {
              e.preventDefault();
              onToggleRecord();
            }
          }}
          className={`flex-1 flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl border transition-all ${
            !hasSentences || isAnalyzing
              ? 'opacity-60 cursor-not-allowed border-slate-800 bg-[#0e1422]'
              : isRecording
              ? 'cursor-pointer border-rose-500/50 bg-rose-500/10'
              : 'cursor-pointer border-slate-800/90 bg-[#0e1422] hover:border-slate-700'
          }`}
        >
          {/* Round Mic Button */}
          <div className="relative shrink-0">
            {isRecording && (
              <span className="absolute inset-0 rounded-full bg-rose-500/40 animate-ping" />
            )}
            <div
              className={`relative w-11 h-11 rounded-full flex items-center justify-center border transition-all ${
                isRecording
                  ? 'bg-rose-500 border-rose-400 text-white shadow-lg shadow-rose-500/30'
                  : 'bg-blue-500/12 border-blue-500/50 text-blue-400'
              }`}
            >
              {isAnalyzing ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : isRecording ? (
                <Square className="w-4 h-4 fill-current" />
              ) : (
                <Mic className="w-5 h-5" />
              )}
            </div>
          </div>

          {/* Label & Subtitle */}
          <div className="flex-1 text-center sm:pr-4">
            <p className="text-xs sm:text-sm font-semibold text-slate-100">
              {isAnalyzing
                ? 'Đang chấm điểm phát âm...'
                : isRecording
                ? autoRecordStopRemainingMs !== null
                  ? `Đang tự thu âm (${(autoRecordStopRemainingMs / 1000).toFixed(1)}s)`
                  : `Đang ghi âm (${recordingSeconds}s) — Nhấn để dừng`
                : 'Nhấn để ghi âm'}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {isAnalyzing
                ? 'Gemini Audio đang phân tích từng từ của bạn'
                : 'Nói lại câu sau giọng đọc, rồi nhấn lần nữa'}
            </p>
          </div>
        </div>

        {/* Right Side Controls: Auto Record & Listen Back */}
        <div className="flex items-center justify-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleAutoRecord}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium border transition-all cursor-pointer ${
              autoRecord
                ? 'bg-blue-500/15 border-blue-500/60 text-blue-400 shadow-sm shadow-blue-500/10'
                : 'bg-[#161e2e] hover:bg-[#1c263b] border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <span
              className={`w-2.5 h-2.5 rounded-full border ${
                autoRecord
                  ? 'bg-blue-400 border-blue-300 shadow-sm shadow-blue-400'
                  : 'bg-slate-600 border-slate-500'
              }`}
            />
            <span>Tự thu âm</span>
          </button>

          <button
            type="button"
            onClick={onPlayUserAudio}
            disabled={!hasRecordedAudio}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              isPlayingBackUserAudio
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                : 'bg-[#161e2e] hover:bg-[#1c263b] border-slate-700/70 text-slate-200 hover:text-white'
            }`}
          >
            {isPlayingBackUserAudio ? (
              <Volume2 className="w-4 h-4 text-emerald-400 animate-pulse" />
            ) : (
              <Ear className="w-4 h-4 text-slate-400" />
            )}
            <span>Nghe lại giọng mình</span>
          </button>
        </div>
      </div>

      {/* Error Messages */}
      {(micError || analysisError) && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{micError || analysisError}</span>
        </div>
      )}

      {/* Gemini Evaluation Results */}
      {evaluation && (
        <div className="pt-3 border-t border-slate-800/80 space-y-4">
          {/* Score Badge + General Feedback */}
          <div className="flex flex-col items-center text-center space-y-2">
            <div
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border text-sm font-semibold ${scoreStyle.pill}`}
            >
              <span>Điểm của bạn:</span>
              <span className="text-base font-bold">{evaluation.overall_score}</span>
            </div>

            {evaluation.general_feedback && (
              <p className="text-xs text-slate-400 max-w-xl leading-relaxed">
                {evaluation.general_feedback}
              </p>
            )}
          </div>

          {/* Word-by-word Colored Evaluation */}
          {evaluation.words && evaluation.words.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-start gap-x-3.5 gap-y-3 px-1">
                {evaluation.words.map((item, idx) => (
                  <WordResultItem
                    key={`${item.word}-${idx}`}
                    item={item}
                    index={idx}
                    activeTipIdx={activeTipIdx}
                    setActiveTipIdx={setActiveTipIdx}
                  />
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                Di chuột hoặc chạm vào các từ màu vàng / đỏ để xem chi tiết lỗi phát âm.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
