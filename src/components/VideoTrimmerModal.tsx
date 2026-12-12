import React, { useEffect, useRef, useState } from 'react';
import { trimVideoSegmentClientSide } from '../lib/cloudinary';
import { CloseIcon } from './Icons';

interface VideoTrimmerModalProps {
  file: File;
  duration: number;
  maxDuration?: number;
  onCancel: () => void;
  onConfirm: (result: {
    blob: Blob;
    previewUrl: string;
    trimStart: number;
    trimEnd: number;
    trimmedClientSide: boolean;
  }) => void;
}

export const VideoTrimmerModal: React.FC<VideoTrimmerModalProps> = ({
  file,
  duration,
  maxDuration = 30,
  onCancel,
  onConfirm,
}) => {
  const safeDuration = Math.max(1, duration);
  const [previewUrl] = useState(() => URL.createObjectURL(file));
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(Math.min(safeDuration, maxDuration));
  const [currentTime, setCurrentTime] = useState(0);
  const [trimming, setTrimming] = useState(false);
  const [trimProgress, setTrimProgress] = useState(0);
  const [error, setError] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    setCurrentTime(vid.currentTime);
    if (vid.currentTime < trimStart || vid.currentTime >= trimEnd) {
      vid.currentTime = trimStart;
    }
  };

  const handleStartChange = (nextStart: number) => {
    const clampedStart = Math.max(0, Math.min(nextStart, safeDuration - 1));
    setTrimStart(clampedStart);
    if (trimEnd <= clampedStart + 0.5) {
      setTrimEnd(Math.min(safeDuration, clampedStart + 1));
    } else if (trimEnd - clampedStart > maxDuration) {
      setTrimEnd(Math.min(safeDuration, clampedStart + maxDuration));
    }
    if (videoRef.current) {
      videoRef.current.currentTime = clampedStart;
    }
  };

  const handleEndChange = (nextEnd: number) => {
    const clampedEnd = Math.min(safeDuration, Math.max(1, nextEnd));
    setTrimEnd(clampedEnd);
    if (trimStart >= clampedEnd - 0.5) {
      setTrimStart(Math.max(0, clampedEnd - 1));
    } else if (clampedEnd - trimStart > maxDuration) {
      setTrimStart(Math.max(0, clampedEnd - maxDuration));
    }
    if (videoRef.current) {
      videoRef.current.currentTime = Math.max(0, clampedEnd - 1.5);
    }
  };

  const selectedLength = Math.max(0, trimEnd - trimStart);

  const handleConfirm = async () => {
    if (trimming) return;
    setError('');
    setTrimming(true);
    setTrimProgress(0);
    try {
      const { blob, trimmedClientSide } = await trimVideoSegmentClientSide(
        file,
        trimStart,
        trimEnd,
        setTrimProgress
      );
      const outPreviewUrl = URL.createObjectURL(blob);
      onConfirm({
        blob,
        previewUrl: outPreviewUrl,
        trimStart,
        trimEnd,
        trimmedClientSide,
      });
    } catch {
      setError('تعذر قص الفيديو في المتصفح، سيتم تطبيق القص السحابي عند الرفع.');
      const fallbackUrl = URL.createObjectURL(file);
      onConfirm({
        blob: file,
        previewUrl: fallbackUrl,
        trimStart,
        trimEnd,
        trimmedClientSide: false,
      });
    } finally {
      setTrimming(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[65] bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden flex flex-col">
        <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <button
            type="button"
            disabled={trimming}
            onClick={onCancel}
            aria-label="إلغاء القص"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white disabled:opacity-40"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
          <div className="text-center">
            <h3 className="text-sm font-display font-bold text-white">أداة قص الريلز</h3>
            <p className="text-[11px] text-amber-400">الحد الأقصى لمقطع الريلز هو {maxDuration} ثانية</p>
          </div>
          <span className="w-9" />
        </div>

        <div className="p-4 space-y-4">
          <div className="relative rounded-2xl overflow-hidden bg-black border border-zinc-800 aspect-[9/12] max-h-72 mx-auto flex items-center justify-center">
            <video
              ref={videoRef}
              src={previewUrl}
              autoPlay
              loop
              playsInline
              onTimeUpdate={handleTimeUpdate}
              className="w-full h-full object-contain"
            />
            <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/75 border border-white/15 text-[11px] font-mono-num text-white">
              {currentTime.toFixed(1)}ث / {safeDuration.toFixed(1)}ث
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-zinc-900/75 border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white">تحديد المقطع</span>
              <span className="font-mono-num text-sky-400 font-semibold">
                المدة المختارة: {selectedLength.toFixed(1)} ثانية
              </span>
            </div>

            {/* Visual Timeline Window */}
            <div className="relative h-2.5 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="absolute inset-y-0 bg-gradient-to-l from-sky-500 to-fuchsia-500 rounded-full"
                style={{
                  left: `${(trimStart / safeDuration) * 100}%`,
                  width: `${Math.max(2, ((trimEnd - trimStart) / safeDuration) * 100)}%`,
                }}
              />
            </div>

            <label className="block text-[11px] text-zinc-300 space-y-1">
              <div className="flex items-center justify-between">
                <span>بداية المقطع</span>
                <span className="font-mono-num text-white">{trimStart.toFixed(1)} ث</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, safeDuration - 1)}
                step={0.1}
                disabled={trimming}
                value={trimStart}
                onChange={(e) => handleStartChange(Number(e.target.value))}
                className="w-full accent-[#0095F6]"
              />
            </label>

            <label className="block text-[11px] text-zinc-300 space-y-1">
              <div className="flex items-center justify-between">
                <span>نهاية المقطع</span>
                <span className="font-mono-num text-white">{trimEnd.toFixed(1)} ث</span>
              </div>
              <input
                type="range"
                min={1}
                max={safeDuration}
                step={0.1}
                disabled={trimming}
                value={trimEnd}
                onChange={(e) => handleEndChange(Number(e.target.value))}
                className="w-full accent-fuchsia-500"
              />
            </label>
          </div>

          {trimming && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-sky-400">
                <span>جاري قص المقطع تمهيداً للرفع...</span>
                <span className="font-mono-num">{trimProgress}%</span>
              </div>
              <div className="h-2 rounded-full bg-zinc-900 overflow-hidden">
                <div
                  className="h-full bg-[#0095F6] transition-all duration-150"
                  style={{ width: `${trimProgress}%` }}
                />
              </div>
            </div>
          )}

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={trimming}
              onClick={onCancel}
              className="h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300 disabled:opacity-40"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={trimming}
              onClick={handleConfirm}
              className="h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-xs font-bold text-white"
            >
              {trimming ? 'جاري القص...' : 'اعتماد الجزء المقصوص'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
