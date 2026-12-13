import React, { useState, useRef } from 'react';
import { Pencil, Lightbulb, X, Check, Loader2, Download, Upload } from 'lucide-react';
import { getScoreStyle } from '../utils/shadowingUtils';

function EditSentencesModal({ initialText, onClose, onSave }) {
  const [draftText, setDraftText] = useState(initialText);

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(draftText);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-2xl bg-[#111827] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-100">
              Nhập văn bản luyện Shadowing
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Tự động tách thành từng câu theo dấu chấm (.), chấm hỏi (?), chấm than (!) hoặc xuống dòng.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <textarea
            autoFocus
            rows={8}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Dán một câu hoặc cả đoạn văn tiếng Anh bạn muốn luyện tập vào đây..."
            className="w-full bg-[#0b0f19] border border-slate-700/80 rounded-xl p-4 text-sm sm:text-base text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500 leading-relaxed resize-y"
          />

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-xs text-slate-500">
              Phiên âm IPA từng từ sẽ được Gemini sinh tự động và lưu cache trên trình duyệt.
            </span>
            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-500 hover:bg-blue-400 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-blue-500/20 transition-all cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Lưu</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function SentenceList({
  sentences,
  currentIndex,
  onSelectSentence,
  isGeneratingIpa,
  isEditorOpen,
  onOpenEditor,
  onCloseEditor,
  onSaveText,
  onExportJson,
  onImportJson,
}) {
  const fileInputRef = useRef(null);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        onImportJson?.(parsed);
      } catch {
        onImportJson?.(null, 'File JSON không đúng định dạng.');
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  return (
    <>
      <aside className="bg-[#111827]/95 border border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-xl shadow-black/30 flex flex-col max-h-[calc(100vh-3rem)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold text-slate-100">
              {sentences.length} câu
            </span>
            {isGeneratingIpa && (
              <span className="inline-flex items-center gap-1 text-[11px] text-blue-400 bg-blue-500/10 border border-blue-500/30 px-2 py-0.5 rounded-full">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Đang tạo IPA...</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onExportJson}
              disabled={sentences.length === 0}
              title="Xuất dữ liệu backup (.json)"
              aria-label="Xuất dữ liệu backup (.json)"
              className="p-1.5 rounded-xl bg-[#161e2e] hover:bg-[#1e293b] disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700/70 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Nhập dữ liệu backup (.json)"
              aria-label="Nhập dữ liệu backup (.json)"
              className="p-1.5 rounded-xl bg-[#161e2e] hover:bg-[#1e293b] border border-slate-700/70 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />

            <button
              type="button"
              onClick={onOpenEditor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#161e2e] hover:bg-[#1e293b] border border-slate-700/70 text-xs font-medium text-slate-200 hover:text-white transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-slate-400" />
              <span>Sửa</span>
            </button>
          </div>
        </div>

        {/* Hint Box */}
        <div className="mt-3.5 px-3 py-2 rounded-xl bg-[#0d1320] border border-slate-800/80 flex items-center gap-2 text-xs text-slate-400">
          <Lightbulb className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
          <span>Bấm vào câu bất kỳ để luyện câu đó.</span>
        </div>

        {/* Sentence List */}
        <div className="mt-3.5 flex-1 overflow-y-auto space-y-2 pr-0.5">
          {sentences.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-800 text-xs text-slate-500 space-y-3">
              <p>Danh sách câu đang trống.</p>
              <button
                type="button"
                onClick={onOpenEditor}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-500/15 border border-blue-500/40 text-blue-400 hover:bg-blue-500/25 font-medium transition-colors cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
                <span>Dán văn bản ngay</span>
              </button>
            </div>
          ) : (
            sentences.map((sentenceObj, idx) => {
              const isSelected = idx === currentIndex;
              const bestScore = sentenceObj.bestScore;
              const hasScore = typeof bestScore === 'number';
              const scoreStyle = hasScore ? getScoreStyle(bestScore) : null;

              return (
                <button
                  key={sentenceObj.id || `${idx}-${sentenceObj.text}`}
                  type="button"
                  onClick={() => onSelectSentence(idx)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                    isSelected
                      ? 'bg-[#172135] border-slate-700/80 border-l-[3px] border-l-blue-500 shadow-md shadow-black/20'
                      : 'bg-[#0e1422]/80 hover:bg-[#141c2e] border-slate-800/80'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`mt-0.5 w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-blue-500 text-white shadow-sm shadow-blue-500/40'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <p
                      className={`text-xs sm:text-sm leading-relaxed break-words ${
                        isSelected ? 'text-slate-100 font-medium' : 'text-slate-300'
                      }`}
                    >
                      {sentenceObj.text}
                    </p>
                  </div>

                  {hasScore && (
                    <span
                      title={`Điểm cao nhất: ${bestScore}`}
                      className={`shrink-0 min-w-8 h-8 px-2 rounded-full border text-xs font-bold flex items-center justify-center ${scoreStyle.badge}`}
                    >
                      {bestScore}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Edit / Custom Input Modal */}
      {isEditorOpen && (
        <EditSentencesModal
          initialText={sentences.map((s) => s.text).join('\n')}
          onClose={onCloseEditor}
          onSave={onSaveText}
        />
      )}
    </>
  );
}
