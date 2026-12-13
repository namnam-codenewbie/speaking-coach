import React from 'react';
import { Eye, EyeOff, ChevronDown, AudioLines, Pencil } from 'lucide-react';
import { VOICE_OPTIONS, formatIpaDisplay } from '../utils/shadowingUtils';

export default function SentenceCard({
  sentence,
  currentIndex,
  totalSentences,
  wordIpaList,
  isIpaLoading,
  voiceId,
  onVoiceChange,
  showIpa,
  onToggleIpa,
  hideText,
  onToggleHideText,
  onOpenEditor,
}) {
  // Fallback token list when wordIpaList hasn't resolved yet
  const tokens = React.useMemo(() => {
    if (!sentence) return [];
    const rawWords = sentence.trim().split(/\s+/).filter(Boolean);
    if (wordIpaList && wordIpaList.length > 0) {
      // Align with wordIpaList if lengths match, otherwise use wordIpaList directly
      if (wordIpaList.length === rawWords.length) {
        return rawWords.map((w, idx) => ({
          word: w,
          ipa: formatIpaDisplay(wordIpaList[idx]?.ipa, true),
        }));
      }
      return wordIpaList.map((item) => ({
        word: item.word,
        ipa: formatIpaDisplay(item.ipa, true),
      }));
    }
    return rawWords.map((w) => ({
      word: w,
      ipa: isIpaLoading ? '/.../' : '',
    }));
  }, [sentence, wordIpaList, isIpaLoading]);

  return (
    <section className="bg-[#111827]/95 border border-slate-800/80 rounded-2xl px-5 sm:px-8 py-6 shadow-xl shadow-black/30 flex flex-col justify-between">
      {!sentence ? (
        <div className="py-10 text-center space-y-4">
          <p className="text-xs font-semibold tracking-widest uppercase text-slate-500">
            CHƯA CÓ CÂU LUYỆN TẬP
          </p>
          <p className="text-sm sm:text-base text-slate-400 max-w-md mx-auto">
            Dán một câu hoặc đoạn văn tiếng Anh bất kỳ để hệ thống tự động tách câu và tạo phiên âm IPA từng từ.
          </p>
          <button
            type="button"
            onClick={onOpenEditor}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-500 hover:bg-blue-400 text-white text-sm font-semibold shadow-lg shadow-blue-500/20 transition-all cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
            <span>Nhập văn bản luyện tập</span>
          </button>
        </div>
      ) : (
        <>
          {/* Sentence Index Title */}
          <div className="text-center mb-5">
            <span className="text-xs font-semibold tracking-widest uppercase text-slate-400">
              CÂU {currentIndex + 1}/{totalSentences}
            </span>
          </div>

          {/* Sentence & Aligned Word-by-Word IPA */}
          <div
            className={`min-h-[108px] flex items-center justify-center py-2 transition-all duration-200 ${
              hideText ? 'blur-[8px] select-none opacity-40' : ''
            }`}
          >
            <div className="flex flex-wrap items-start justify-center gap-x-3.5 sm:gap-x-4 gap-y-4 max-w-3xl">
              {tokens.map((item, idx) => (
                <div key={`${item.word}-${idx}`} className="inline-flex flex-col items-center text-center">
                  <span className="text-2xl sm:text-[28px] font-semibold text-slate-100 leading-snug tracking-tight">
                    {item.word}
                  </span>
                  {showIpa && (
                    <span
                      className={`mt-1 text-xs sm:text-[13px] font-mono leading-tight ${
                        isIpaLoading && !wordIpaList
                          ? 'text-slate-600 animate-pulse'
                          : 'text-slate-400/90'
                      }`}
                    >
                      {item.ipa || '\u00A0'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Sub-toolbar */}
      <div className="mt-6 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-center gap-2.5">
        {/* Voice Selector */}
        <div className="relative inline-flex items-center">
          <select
            aria-label="Chọn giọng đọc"
            value={voiceId}
            onChange={(e) => onVoiceChange(e.target.value)}
            className="appearance-none bg-[#161e2e] hover:bg-[#1c263b] text-slate-100 text-xs sm:text-sm font-medium pl-3.5 pr-8 py-2 rounded-xl border border-slate-700/70 focus:outline-none focus:border-blue-500/70 transition-colors cursor-pointer"
          >
            {VOICE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-[#111827] text-slate-100">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5" />
        </div>

        {/* Toggle IPA */}
        <button
          type="button"
          onClick={onToggleIpa}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-all cursor-pointer ${
            showIpa
              ? 'bg-blue-500/15 border-blue-500/60 text-blue-400 shadow-sm shadow-blue-500/10'
              : 'bg-[#161e2e] hover:bg-[#1c263b] border-slate-700/70 text-slate-400 hover:text-slate-200'
          }`}
        >
          <AudioLines className="w-3.5 h-3.5" />
          <span>IPA</span>
        </button>

        {/* Toggle Hide Text */}
        <button
          type="button"
          onClick={onToggleHideText}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-all cursor-pointer ${
            hideText
              ? 'bg-blue-500/15 border-blue-500/60 text-blue-400 shadow-sm shadow-blue-500/10'
              : 'bg-[#161e2e] hover:bg-[#1c263b] border-slate-700/70 text-slate-300 hover:text-white'
          }`}
        >
          {hideText ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          <span>Ẩn chữ</span>
        </button>
      </div>
    </section>
  );
}
