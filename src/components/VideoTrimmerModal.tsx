import React, { useEffect, useRef, useState } from 'react';
import { CloseIcon } from './Icons';

interface VideoTrimmerModalProps {
  file: File;
  duration: number;
  maxDuration?: number;
  initialStart?: number;
  initialEnd?: number;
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
  initialStart = 0,
  initialEnd,
  onCancel,
  onConfirm,
}) => {
  const safeDuration = Math.max(1, duration);
  const resolvedStart = Math.max(0, Math.min(initialStart, safeDuration - 0.5));
  const resolvedEnd =
    typeof initialEnd === 'number' && initialEnd > resolvedStart + 0.5
      ? Math.min(safeDuration, Math.min(resolvedStart + maxDuration, initialEnd))
      : Math.min(safeDuration, resolvedStart + maxDuration);

  const [previewUrl] = useState(() => URL.createObjectURL(file));
  const [trimStart, setTrimStart] = useState(resolvedStart);
  const [trimEnd, setTrimEnd] = useState(resolvedEnd);
  const [currentTime, setCurrentTime] = useState(resolvedStart);
  const [paused, setPaused] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (resolvedStart > 0) {
      vid.currentTime = resolvedStart;
    }
  };

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    setCurrentTime(vid.currentTime);
    if (vid.currentTime < trimStart || vid.currentTime >= trimEnd) {
      vid.currentTime = trimStart;
    }
  };

  const handleStartChange = (nextStart: number) => {
    const clampedStart = Math.max(0, Math.min(nextStart, safeDuration - 0.5));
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
    const clampedEnd = Math.min(safeDuration, Math.max(0.5, nextEnd));
    setTrimEnd(clampedEnd);
    if (trimStart >= clampedEnd - 0.5) {
      setTrimStart(Math.max(0, clampedEnd - 1));
    } else if (clampedEnd - trimStart > maxDuration) {
      setTrimStart(Math.max(0, clampedEnd - maxDuration));
    }
    if (videoRef.current) {
      videoRef.current.currentTime = Math.max(0, clampedEnd - 1.2);
    }
  };

  const applyQuickPreset = (presetSeconds: number) => {
    const nextLen = Math.min(maxDuration, safeDuration, presetSeconds);
    const nextStart = Math.min(trimStart, Math.max(0, safeDuration - nextLen));
    const nextEnd = Math.min(safeDuration, nextStart + nextLen);
    setTrimStart(nextStart);
    setTrimEnd(nextEnd);
    if (videoRef.current) {
      videoRef.current.currentTime = nextStart;
    }
  };

  const togglePreviewPlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => undefined);
      setPaused(false);
    } else {
      vid.pause();
      setPaused(true);
    }
  };

  const selectedLength = Math.max(0.5, trimEnd - trimStart);

  // Instant smart trim: keeps original high-quality stream & trims edge-side on upload with zero browser wait
  const handleConfirm = () => {
    const outPreviewUrl = URL.createObjectURL(file);
    onConfirm({
      blob: file,
      previewUrl: outPreviewUrl,
      trimStart,
      trimEnd,
      trimmedClientSide: false,
    });
  };

  return (
    <div className="fixed inset-0 z-[65] bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden flex flex-col">
        <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <button
            type="button"
            onClick={onCancel}
            aria-label="إلغاء القص"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
          <div className="text-center">
            <h3 className="text-sm font-display font-bold text-white">قص الفيديو الذكي</h3>
            <p className="text-[11px] text-emerald-400">
              حفظ فوري بدون انتظار وبنفس الجودة · حتى {maxDuration} ثانية
            </p>
          </div>
          <span className="w-9" />
        </div>

        <div className="p-4 space-y-4">
          <div
            onClick={togglePreviewPlay}
            className="relative rounded-2xl overflow-hidden bg-black border border-zinc-800 aspect-[9/12] max-h-72 mx-auto flex items-center justify-center cursor-pointer"
          >
            <video
              ref={videoRef}
              src={previewUrl}
              autoPlay
              loop
              playsInline
              onLoadedMetadata={handleLoadedMetadata}
              onTimeUpdate={handleTimeUpdate}
              className="w-full h-full object-contain"
            />
            {paused && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/30 pointer-events-none">
                <div className="w-12 h-12 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-white">
                  <svg viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6 translate-x-0.5">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </div>
              </div>
            )}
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

            {safeDuration > 10 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {[10, 15, 30]
                  .filter((sec) => sec <= maxDuration && sec <= safeDuration + 1)
                  .map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => applyQuickPreset(sec)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-semibold text-zinc-200 transition-colors"
                    >
                      {sec} ثانية
                    </button>
                  ))}
              </div>
            )}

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
                max={Math.max(0, safeDuration - 0.5)}
                step={0.1}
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
                min={0.5}
                max={safeDuration}
                step={0.1}
                value={trimEnd}
                onChange={(e) => handleEndChange(Number(e.target.value))}
                className="w-full accent-fuchsia-500"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-xs font-bold text-white"
            >
              حفظ القص فوراً
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
