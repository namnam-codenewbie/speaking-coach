import React from 'react';
import {
  SkipBack,
  RotateCcw,
  Play,
  Pause,
  SkipForward,
  Gauge,
  Repeat,
  Timer,
  ChevronDown,
} from 'lucide-react';

const SPEED_OPTIONS = [
  { value: 0.6, label: '0.6x' },
  { value: 0.75, label: '0.75x' },
  { value: 0.85, label: '0.85x' },
  { value: 1, label: '1x' },
  { value: 1.25, label: '1.25x' },
];

const REPEAT_OPTIONS = [
  { value: 1, label: 'x1' },
  { value: 2, label: 'x2' },
  { value: 3, label: 'x3' },
  { value: 5, label: 'x5' },
];

const FLOW_MODE_OPTIONS = [
  { value: 'wait_speak', label: 'Chờ nói' },
  { value: 'continuous', label: 'Đọc liên tục' },
  { value: 'manual', label: 'Thủ công' },
];

const WAIT_EXTRA_OPTIONS = [
  { value: 0.25, label: '+25%' },
  { value: 0.5, label: '+50%' },
  { value: 0.75, label: '+75%' },
  { value: 1.0, label: '+100%' },
];

function SelectPill({ value, onChange, options, disabled = false, ariaLabel }) {
  return (
    <div className="relative inline-flex items-center">
      <select
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="appearance-none bg-[#161e2e] hover:bg-[#1c263b] disabled:opacity-45 disabled:cursor-not-allowed text-slate-100 text-xs sm:text-sm font-medium pl-3.5 pr-8 py-2 rounded-xl border border-slate-700/70 focus:outline-none focus:border-blue-500/70 transition-colors cursor-pointer"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} className="bg-[#111827] text-slate-100">
            {opt.label}
          </option>
        ))}
      </select>
      <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5" />
    </div>
  );
}

export default function ControlBar({
  hasSentences,
  canPrev,
  canNext,
  isPlayingFlow,
  flowPhase, // 'idle' | 'speaking' | 'waiting'
  waitRemainingMs,
  waitTotalMs,
  currentRepeat,
  repeatCount,
  speed,
  onSpeedChange,
  onRepeatCountChange,
  flowMode,
  onFlowModeChange,
  extraWaitPct,
  onExtraWaitPctChange,
  onPrev,
  onReplay,
  onTogglePlay,
  onNext,
}) {
  const waitProgressPct =
    flowPhase === 'waiting' && waitTotalMs > 0
      ? Math.max(0, Math.min(100, ((waitTotalMs - waitRemainingMs) / waitTotalMs) * 100))
      : isPlayingFlow
      ? 100
      : 100;

  return (
    <section className="relative overflow-hidden bg-[#111827]/95 border border-slate-800/80 rounded-2xl px-4 sm:px-6 pt-5 pb-4 shadow-xl shadow-black/30">
      {/* Top blue accent / live wait progress bar */}
      <div className="absolute top-0 left-0 right-0 h-[3px] bg-slate-800/70">
        <div
          className="h-full bg-blue-500 transition-all duration-150"
          style={{ width: `${waitProgressPct}%` }}
        />
      </div>

      {/* Row 1: Main Transport Controls */}
      <div className="flex items-center justify-center gap-2.5 sm:gap-3">
        {/* Previous Sentence (←) */}
        <button
          type="button"
          onClick={onPrev}
          disabled={!hasSentences || !canPrev}
          title="Câu trước (Phím ←)"
          className="w-13 sm:w-14 h-13 rounded-xl bg-[#161e2e] hover:bg-[#1e293b] disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700/70 flex flex-col items-center justify-center gap-0.5 text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
        >
          <SkipBack className="w-4 h-4" />
          <span className="text-[10px] font-mono text-slate-400 leading-none">←</span>
        </button>

        {/* Replay Current Sentence (R) */}
        <button
          type="button"
          onClick={onReplay}
          disabled={!hasSentences}
          title="Đọc lại câu hiện tại (Phím R)"
          className="w-13 sm:w-14 h-13 rounded-xl bg-[#161e2e] hover:bg-[#1e293b] disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700/70 flex flex-col items-center justify-center gap-0.5 text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span className="text-[10px] font-mono text-slate-400 leading-none">R</span>
        </button>

        {/* Play / Pause (Space) */}
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={!hasSentences}
          title="Phát / Tạm dừng (Phím Space)"
          className="w-18 sm:w-20 h-13 rounded-xl bg-blue-500 hover:bg-blue-400 disabled:opacity-40 disabled:cursor-not-allowed border border-blue-400/50 flex flex-col items-center justify-center gap-0.5 text-white shadow-lg shadow-blue-500/25 transition-all active:scale-95 cursor-pointer"
        >
          {isPlayingFlow ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
          <span className="text-[10px] font-medium text-blue-100 leading-none">Space</span>
        </button>

        {/* Next Sentence (→) */}
        <button
          type="button"
          onClick={onNext}
          disabled={!hasSentences || !canNext}
          title="Câu tiếp theo (Phím →)"
          className="w-13 sm:w-14 h-13 rounded-xl bg-emerald-700/90 hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed border border-emerald-500/40 flex flex-col items-center justify-center gap-0.5 text-emerald-50 shadow-md shadow-emerald-900/30 transition-all active:scale-95 cursor-pointer"
        >
          <SkipForward className="w-4 h-4" />
          <span className="text-[10px] font-mono text-emerald-200 leading-none">→</span>
        </button>
      </div>

      {/* Row 2: Parameter Dropdowns */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
        <div className="inline-flex items-center gap-1.5">
          <Gauge className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <SelectPill
            ariaLabel="Tốc độ đọc"
            value={speed}
            onChange={(val) => onSpeedChange(Number(val))}
            options={SPEED_OPTIONS}
          />
        </div>

        <div className="inline-flex items-center gap-1.5">
          <Repeat className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <SelectPill
            ariaLabel="Số lần lặp lại"
            value={repeatCount}
            onChange={(val) => onRepeatCountChange(Number(val))}
            options={REPEAT_OPTIONS}
          />
        </div>

        <div className="inline-flex items-center gap-1.5">
          <Timer className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <SelectPill
            ariaLabel="Chế độ luồng"
            value={flowMode}
            onChange={onFlowModeChange}
            options={FLOW_MODE_OPTIONS}
          />
        </div>

        <SelectPill
          ariaLabel="Thời gian chờ cộng thêm"
          value={extraWaitPct}
          disabled={flowMode !== 'wait_speak'}
          onChange={(val) => onExtraWaitPctChange(Number(val))}
          options={WAIT_EXTRA_OPTIONS}
        />
      </div>

      {/* Row 3: Status / Caption */}
      <div className="mt-3 text-center space-y-0.5">
        {isPlayingFlow && (
          <p className="text-[11px] font-medium text-blue-400">
            {flowPhase === 'speaking'
              ? `Đang đọc mẫu${repeatCount > 1 ? ` (lần ${currentRepeat}/${repeatCount})` : ''}...`
              : flowPhase === 'waiting'
              ? `Đang chờ bạn nói lại... (${(waitRemainingMs / 1000).toFixed(1)}s)`
              : ''}
          </p>
        )}
        <p className="text-[11px] sm:text-xs text-slate-500">
          Thời gian chờ = độ dài câu + phần trăm đã chọn, rồi tự sang câu tiếp
        </p>
      </div>
    </section>
  );
}
