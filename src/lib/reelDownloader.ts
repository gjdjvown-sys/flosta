import { optimizeCloudinaryVideoUrl } from './cloudinary';
import { sanitizeMediaUrl } from './urlSafety';

export interface ReelDownloadParams {
  mediaUrl: string;
  mediaType?: 'image' | 'video' | 'ai_reel';
  authorUsername?: string;
  onProgress?: (percent: number, stageLabel: string) => void;
  signal?: AbortSignal;
}

export interface ReelDownloadResult {
  watermarked: boolean;
  filename: string;
}

function triggerBrowserDownload(blobOrUrl: Blob | string, filename: string): void {
  const isBlob = blobOrUrl instanceof Blob;
  const href = isBlob ? URL.createObjectURL(blobOrUrl) : blobOrUrl;
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
    if (isBlob) {
      URL.revokeObjectURL(href);
    }
  }, 1500);
}

function buildCloudinaryAttachmentUrl(url: string, baseFileName: string): string {
  if (!url.includes('res.cloudinary.com') || !url.includes('/video/upload/')) {
    return url;
  }
  const safeAttachName = baseFileName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const marker = '/video/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1) return url;
  const prefix = url.slice(0, idx + marker.length);
  const rest = url.slice(idx + marker.length);
  if (rest.includes('fl_attachment')) return url;
  return `${prefix}fl_attachment:${safeAttachName}/${rest}`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Draws an Instagram / TikTok-style Flosta branded watermark badge onto the canvas.
 * Switches smoothly between top-left and bottom-right corners over time during video playback.
 */
function drawFlostaWatermarkBadge(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  authorUsername: string,
  elapsedSec = 0
): void {
  const cleanHandle = (authorUsername || 'flosta').replace(/^@+/, '') || 'flosta';
  const handleText = `@${cleanHandle}`;
  const brandText = 'Flosta · فلوستا';

  const minSide = Math.min(canvasWidth, canvasHeight);
  const scale = Math.max(0.72, Math.min(1.55, minSide / 520));

  const paddingX = Math.round(11 * scale);
  const paddingY = Math.round(8 * scale);
  const iconSize = Math.round(28 * scale);
  const gap = Math.round(9 * scale);
  const titleFontSize = Math.round(13.5 * scale);
  const handleFontSize = Math.round(11.5 * scale);

  ctx.save();
  ctx.direction = 'ltr';
  ctx.font = `700 ${titleFontSize}px Cairo, Tajawal, system-ui, sans-serif`;
  const titleWidth = ctx.measureText(brandText).width;
  ctx.font = `600 ${handleFontSize}px "JetBrains Mono", system-ui, sans-serif`;
  const handleWidth = ctx.measureText(handleText).width;

  const textWidth = Math.max(titleWidth, handleWidth);
  const pillW = Math.round(paddingX * 2 + iconSize + gap + textWidth + 4 * scale);
  const pillH = Math.round(paddingY * 2 + iconSize);
  const marginX = Math.round(18 * scale);
  const marginY = Math.round(22 * scale);

  // TikTok-style alternating corner position every 3.5 seconds
  const phase = Math.floor(elapsedSec / 3.5) % 2;
  const x = phase === 0 ? marginX : Math.max(marginX, canvasWidth - pillW - marginX);
  const y = phase === 0 ? marginY : Math.max(marginY, canvasHeight - pillH - marginY);

  // Translucent dark glass pill with subtle border + drop shadow
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = Math.round(14 * scale);
  ctx.shadowOffsetY = Math.round(3 * scale);

  drawRoundedRectPath(ctx, x, y, pillW, pillH, Math.round(14 * scale));
  ctx.fillStyle = 'rgba(9, 9, 11, 0.62)';
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = Math.max(1, 1.2 * scale);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.stroke();

  // Flosta brand icon squircle
  const iconX = x + paddingX;
  const iconY = y + paddingY;
  const iconGrad = ctx.createLinearGradient(iconX, iconY, iconX + iconSize, iconY + iconSize);
  iconGrad.addColorStop(0, '#0095F6');
  iconGrad.addColorStop(0.55, '#d946ef');
  iconGrad.addColorStop(1, '#f59e0b');
  drawRoundedRectPath(ctx, iconX, iconY, iconSize, iconSize, Math.round(8 * scale));
  ctx.fillStyle = iconGrad;
  ctx.fill();

  // Inner geometric camera lens + spark dot inside Flosta icon
  const cx = iconX + iconSize / 2;
  const cy = iconY + iconSize / 2;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.4, 1.9 * scale);
  ctx.beginPath();
  ctx.arc(cx, cy, iconSize * 0.24, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(iconX + iconSize * 0.74, iconY + iconSize * 0.26, Math.max(1.5, 1.7 * scale), 0, Math.PI * 2);
  ctx.fill();

  // Brand title + Creator handle
  const textX = iconX + iconSize + gap;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.font = `700 ${titleFontSize}px Cairo, Tajawal, system-ui, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(brandText, textX, iconY + Math.round(1 * scale));

  ctx.font = `600 ${handleFontSize}px "JetBrains Mono", system-ui, sans-serif`;
  ctx.fillStyle = '#bae6fd';
  ctx.fillText(handleText, textX, iconY + Math.round(titleFontSize + 2.5 * scale));

  ctx.restore();
}

async function downloadImageReelWithWatermark(
  safeUrl: string,
  cleanHandle: string,
  onProgress?: (percent: number, stageLabel: string) => void
): Promise<ReelDownloadResult> {
  const filename = `flosta-reel-${cleanHandle}.jpg`;
  onProgress?.(20, 'جاري تجهيز صورة الريلز بشعار فلوستا...');

  const res = await fetch(safeUrl, { mode: 'cors' });
  const srcBlob = await res.blob();
  const objUrl = URL.createObjectURL(srcBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر تحميل الصورة'));
      el.src = objUrl;
    });

    const maxDim = 1080;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 720, img.naturalHeight || 1280));
    const w = Math.max(360, Math.round((img.naturalWidth || 720) * scale));
    const h = Math.max(360, Math.round((img.naturalHeight || 1280) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    ctx.drawImage(img, 0, 0, w, h);
    drawFlostaWatermarkBadge(ctx, w, h, cleanHandle, 4);

    onProgress?.(85, 'جاري حفظ الريلز مع شعار فلوستا...');
    const outBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('فشل إنشاء الصورة'))),
        'image/jpeg',
        0.94
      );
    });

    onProgress?.(100, 'اكتمل التجهيز');
    triggerBrowserDownload(outBlob, filename);
    return { watermarked: true, filename };
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export async function downloadReelWithFlostaWatermark({
  mediaUrl,
  mediaType = 'video',
  authorUsername = 'flosta',
  onProgress,
  signal,
}: ReelDownloadParams): Promise<ReelDownloadResult> {
  const cleanHandle = (authorUsername || 'flosta').replace(/[^a-zA-Z0-9._-]/g, '') || 'flosta';
  const safeRaw = sanitizeMediaUrl(mediaUrl);
  if (!safeRaw) {
    throw new Error('رابط الريلز غير صالح للتنزيل.');
  }

  const optimizedUrl = mediaType === 'video' ? optimizeCloudinaryVideoUrl(safeRaw) : safeRaw;

  if (mediaType === 'image') {
    try {
      return await downloadImageReelWithWatermark(optimizedUrl, cleanHandle, onProgress);
    } catch {
      const filename = `flosta-reel-${cleanHandle}.jpg`;
      triggerBrowserDownload(optimizedUrl, filename);
      return { watermarked: false, filename };
    }
  }

  // Video Reel Download with Flosta Watermark
  onProgress?.(6, 'جاري تحميل الفيديو لإضافة شعار فلوستا...');
  let fetchedBlob: Blob | null = null;
  try {
    const response = await fetch(optimizedUrl, { mode: 'cors', signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    fetchedBlob = await response.blob();
  } catch (err) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const attachUrl = buildCloudinaryAttachmentUrl(optimizedUrl, `flosta_reel_${cleanHandle}`);
    const filename = `flosta-reel-${cleanHandle}.mp4`;
    onProgress?.(100, 'جاري تنزيل الريلز...');
    triggerBrowserDownload(attachUrl, filename);
    return { watermarked: false, filename };
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  onProgress?.(16, 'جاري وضع شعار فلوستا على الفيديو...');

  const canRecordCanvas =
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';

  if (!canRecordCanvas) {
    const filename = `flosta-reel-${cleanHandle}.mp4`;
    onProgress?.(100, 'جاري تنزيل الريلز...');
    triggerBrowserDownload(fetchedBlob, filename);
    return { watermarked: false, filename };
  }

  const videoObjUrl = URL.createObjectURL(fetchedBlob);
  const video = document.createElement('video');
  video.src = videoObjUrl;
  video.playsInline = true;
  video.preload = 'auto';
  video.muted = false;
  video.crossOrigin = 'anonymous';

  let audioCtx: AudioContext | null = null;
  let rafId: number | null = null;
  let recorder: MediaRecorder | null = null;
  let canvasStream: MediaStream | null = null;

  const cleanup = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore
    }
    canvasStream?.getTracks().forEach((t) => t.stop());
    if (audioCtx && audioCtx.state !== 'closed') {
      audioCtx.close().catch(() => undefined);
    }
    URL.revokeObjectURL(videoObjUrl);
  };

  const onAbort = () => {
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    cleanup();
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('تعذر قراءة ملف الفيديو'));
    });

    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const natW = video.videoWidth || 720;
    const natH = video.videoHeight || 1280;
    const scale = Math.min(1, 720 / Math.max(natW, 1));
    const width = Math.max(320, Math.round((natW * scale) / 2) * 2);
    const height = Math.max(320, Math.round((natH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');

    canvasStream = canvas.captureStream(30);
    const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Capture audio silently into the recorded stream without playing out of user speakers
    try {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxCtor) {
        audioCtx = new AudioCtxCtor();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => undefined);
        }
        const source = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => combinedTracks.push(t));
      }
    } catch {
      // Proceed with video-only export if audio context capture is unsupported
    }

    const composedStream = new MediaStream(combinedTracks);
    const mimeCandidates = [
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

    recorder = chosenMime
      ? new MediaRecorder(composedStream, { mimeType: chosenMime, videoBitsPerSecond: 2_800_000 })
      : new MediaRecorder(composedStream);

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const totalDuration = Math.max(1, Number.isFinite(video.duration) ? video.duration : 15);
    const exportTimeoutMs = Math.min(90_000, Math.max(25_000, totalDuration * 1500 + 10_000));

    const exportedBlob = await new Promise<Blob>((resolve, reject) => {
      if (!recorder) {
        reject(new Error('MediaRecorder unavailable'));
        return;
      }
      let settled = false;
      const failTimer = window.setTimeout(() => {
        if (settled) return;
        if (recorder && recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
        }
      }, exportTimeoutMs);

      recorder.onstop = () => {
        window.clearTimeout(failTimer);
        if (settled) return;
        settled = true;
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        const out = new Blob(chunks, { type: chosenMime || 'video/webm' });
        if (out.size > 2048) {
          resolve(out);
        } else {
          reject(new Error('حجم الفيديو الناتج غير مكتمل'));
        }
      };

      recorder.onerror = () => {
        window.clearTimeout(failTimer);
        if (settled) return;
        settled = true;
        reject(new Error('تعذر تسجيل الفيديو مع العلامة المائية'));
      };

      const renderFrame = () => {
        if (signal?.aborted) return;
        if (video.readyState >= 2) {
          ctx.drawImage(video, 0, 0, width, height);
          drawFlostaWatermarkBadge(ctx, width, height, cleanHandle, video.currentTime || 0);
        }
        const pct = Math.min(98, 16 + Math.round(((video.currentTime || 0) / totalDuration) * 82));
        onProgress?.(pct, 'جاري ختم الريلز بشعار فلوستا...');

        if (video.ended) {
          if (recorder && recorder.state !== 'inactive') {
            recorder.stop();
          }
          return;
        }
        rafId = requestAnimationFrame(renderFrame);
      };

      video.onended = () => {
        ctx.drawImage(video, 0, 0, width, height);
        drawFlostaWatermarkBadge(ctx, width, height, cleanHandle, totalDuration);
        if (recorder && recorder.state !== 'inactive') {
          recorder.stop();
        }
      };

      recorder.start(250);
      video
        .play()
        .then(() => {
          rafId = requestAnimationFrame(renderFrame);
        })
        .catch(() => {
          // Retry muted if unmuted autoplay was blocked by WebView policy
          video.muted = true;
          video
            .play()
            .then(() => {
              rafId = requestAnimationFrame(renderFrame);
            })
            .catch((playErr) => {
              if (!settled) {
                settled = true;
                window.clearTimeout(failTimer);
                reject(playErr);
              }
            });
        });
    });

    const isMp4 = (chosenMime || exportedBlob.type).includes('mp4');
    const filename = `flosta-reel-${cleanHandle}.${isMp4 ? 'mp4' : 'webm'}`;
    onProgress?.(100, 'اكتمل تجهيز الريلز بشعار فلوستا');
    triggerBrowserDownload(exportedBlob, filename);
    return { watermarked: true, filename };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
    // Safe direct fallback if client-side transcoding wasn't supported on this device
    const filename = `flosta-reel-${cleanHandle}.mp4`;
    onProgress?.(100, 'جاري تنزيل الريلز...');
    triggerBrowserDownload(fetchedBlob, filename);
    return { watermarked: false, filename };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    cleanup();
  }
}
