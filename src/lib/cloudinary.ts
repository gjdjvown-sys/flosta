import { CLOUDINARY_CLOUD_NAME, CLOUDINARY_UPLOAD_PRESET } from './constants';

export type CloudinaryResourceType = 'image' | 'video' | 'auto';

export async function uploadToCloudinary(
  file: Blob | File,
  resourceType: CloudinaryResourceType = 'auto',
  onProgress?: (percent: number) => void
): Promise<string> {
  const endpoint = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`;
  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          secure_url?: string;
          url?: string;
          error?: { message?: string };
        };
        if (xhr.status >= 200 && xhr.status < 300 && (parsed.secure_url || parsed.url)) {
          onProgress?.(100);
          resolve(parsed.secure_url || parsed.url || '');
        } else {
          reject(
            new Error(parsed.error?.message || `فشل الرفع السحابي (${xhr.status})`)
          );
        }
      } catch {
        reject(new Error('استجابة غير صالحة من خدمة التخزين السحابي'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('تعذر الاتصال بخدمة Cloudinary للرفع السحابي'));
    };

    xhr.send(formData);
  });
}

export async function uploadDataUrlToCloudinary(
  dataUrl: string,
  resourceType: CloudinaryResourceType = 'image'
): Promise<string> {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  return uploadToCloudinary(blob, resourceType);
}

/**
 * Applies Cloudinary server-side trim transformations (so_<start>,eo_<end>) to an uploaded video URL
 * as a fast, zero-quality-loss fallback when browser MediaRecorder stream capture is unavailable.
 */
export function applyCloudinaryVideoTrim(
  cloudinaryUrl: string,
  startSec: number,
  endSec: number
): string {
  if (!cloudinaryUrl.includes('/video/upload/')) return cloudinaryUrl;
  const s = Math.max(0, Number(startSec.toFixed(1)));
  const e = Math.max(s + 0.5, Number(endSec.toFixed(1)));
  return cloudinaryUrl.replace('/video/upload/', `/video/upload/so_${s},eo_${e}/`);
}

/**
 * Normalizes Cloudinary video URLs with /upload/f_mp4,q_auto/ for universal Android WebView playback.
 */
export function optimizeCloudinaryVideoUrl(url: string): string {
  if (!url || typeof url !== 'string') return url;
  if (!url.includes('res.cloudinary.com') || !url.includes('/video/upload/')) return url;
  if (url.includes('/video/upload/f_mp4,q_auto')) return url;

  const marker = '/video/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1) return url;
  const prefix = url.slice(0, idx + marker.length);
  const rest = url.slice(idx + marker.length);
  if (/^(so_|eo_|f_|q_|w_|h_|c_)/.test(rest)) {
    const slashIdx = rest.indexOf('/');
    if (slashIdx !== -1) {
      const existingTransforms = rest.slice(0, slashIdx);
      const tail = rest.slice(slashIdx + 1);
      if (existingTransforms.includes('f_mp4')) return url;
      return `${prefix}f_mp4,q_auto,${existingTransforms}/${tail}`;
    }
  }
  return `${prefix}f_mp4,q_auto/${rest}`;
}

/**
 * Optimizes Cloudinary banner video URLs with economical quality (/upload/f_mp4,q_auto:eco/)
 * for fast, low-bandwidth looping behind profile headers.
 */
export function optimizeCloudinaryBannerVideoUrl(url: string): string {
  if (!url || typeof url !== 'string') return url;
  if (!url.includes('res.cloudinary.com') || !url.includes('/video/upload/')) return url;
  if (url.includes('/video/upload/f_mp4,q_auto:eco')) return url;

  const marker = '/video/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1) return url;
  const prefix = url.slice(0, idx + marker.length);
  const rest = url.slice(idx + marker.length);
  if (/^(so_|eo_|f_|q_|w_|h_|c_)/.test(rest)) {
    const slashIdx = rest.indexOf('/');
    if (slashIdx !== -1) {
      const tail = rest.slice(slashIdx + 1);
      return `${prefix}f_mp4,q_auto:eco/${tail}`;
    }
  }
  return `${prefix}f_mp4,q_auto:eco/${rest}`;
}

/**
 * Derives a fast JPEG first-frame poster URL for Cloudinary videos so Android WebView
 * never flashes a gray native play icon while buffering.
 */
export function getCloudinaryVideoPosterUrl(url: string): string {
  if (!url || typeof url !== 'string') return '';
  if (!url.includes('res.cloudinary.com') || !url.includes('/video/upload/')) return '';
  const marker = '/video/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1) return '';
  const prefix = url.slice(0, idx + marker.length);
  let rest = url.slice(idx + marker.length);
  // Strip any existing transform segment if present
  if (/^(so_|eo_|f_|q_|w_|h_|c_)/.test(rest)) {
    const slashIdx = rest.indexOf('/');
    if (slashIdx !== -1) {
      rest = rest.slice(slashIdx + 1);
    }
  }
  const cleanWithoutQuery = rest.split('?')[0];
  const jpgRest = cleanWithoutQuery.replace(/\.[a-zA-Z0-9]+$/, '.jpg');
  const finalRest = jpgRest.endsWith('.jpg') ? jpgRest : `${jpgRest}.jpg`;
  return `${prefix}so_0,f_jpg,q_auto/${finalRest}`;
}

/**
 * Extracts a lightweight MP3 audio stream URL from a Cloudinary video URL so Reels & Stories
 * can play another Reel's music track cleanly without downloading a second full video.
 */
export function getCloudinaryAudioUrl(url: string): string {
  if (!url || typeof url !== 'string') return '';
  if (!url.includes('res.cloudinary.com') || !url.includes('/video/upload/')) {
    return url;
  }
  const marker = '/video/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1) return url;
  const prefix = url.slice(0, idx + marker.length);
  let rest = url.slice(idx + marker.length);
  let keptTransforms: string[] = [];
  if (/^(so_|eo_|f_|q_|w_|h_|c_)/.test(rest)) {
    const slashIdx = rest.indexOf('/');
    if (slashIdx !== -1) {
      keptTransforms = rest
        .slice(0, slashIdx)
        .split(',')
        .filter((part) => part.startsWith('so_') || part.startsWith('eo_'));
      rest = rest.slice(slashIdx + 1);
    }
  }
  const cleanWithoutQuery = rest.split('?')[0];
  const mp3Rest = cleanWithoutQuery.replace(/\.[a-zA-Z0-9]+$/, '.mp3');
  const finalRest = mp3Rest.endsWith('.mp3') ? mp3Rest : `${mp3Rest}.mp3`;
  const transformSegment = ['f_mp3', 'q_auto', ...keptTransforms].join(',');
  return `${prefix}${transformSegment}/${finalRest}`;
}

/**
 * Trims a video file client-side to [startSec, endSec] (max 30s) when supported by browser MediaRecorder.
 * Returns a trimmed Blob ready to upload directly to Cloudinary.
 */
export async function trimVideoSegmentClientSide(
  file: File,
  startSec: number,
  endSec: number,
  onProgress?: (percent: number) => void
): Promise<{ blob: Blob; trimmedClientSide: boolean }> {
  const clampedStart = Math.max(0, startSec);
  const clampedEnd = Math.min(clampedStart + 30, Math.max(clampedStart + 1, endSec));
  const targetDuration = clampedEnd - clampedStart;

  if (typeof MediaRecorder === 'undefined') {
    return { blob: file, trimmedClientSide: false };
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  video.muted = false;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('تعذر قراءة بيانات الفيديو'));
    });

    const captureFn =
      (video as HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream })
        .captureStream ||
      (video as HTMLVideoElement & { mozCaptureStream?: () => MediaStream }).mozCaptureStream;

    if (!captureFn) {
      URL.revokeObjectURL(objectUrl);
      return { blob: file, trimmedClientSide: false };
    }

    video.currentTime = clampedStart;
    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
    });

    // Keep playback silent locally while capturing stream tracks if supported
    video.volume = 0.001;
    await video.play();
    const stream = captureFn.call(video);
    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 })
      : new MediaRecorder(stream);

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const recordedBlob = await new Promise<Blob>((resolve, reject) => {
      let stopped = false;
      const finish = () => {
        if (stopped) return;
        stopped = true;
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      };

      const progressTimer = window.setInterval(() => {
        const elapsed = Math.max(0, video.currentTime - clampedStart);
        const pct = Math.min(98, Math.round((elapsed / targetDuration) * 100));
        onProgress?.(pct);
        if (video.currentTime >= clampedEnd || video.ended) {
          window.clearInterval(progressTimer);
          finish();
        }
      }, 150);

      recorder.onstop = () => {
        window.clearInterval(progressTimer);
        video.pause();
        stream.getTracks().forEach((t) => t.stop());
        const out = new Blob(chunks, { type: mimeType || 'video/webm' });
        if (out.size > 1024) {
          onProgress?.(100);
          resolve(out);
        } else {
          reject(new Error('ملف القص فارغ'));
        }
      };

      recorder.onerror = () => {
        window.clearInterval(progressTimer);
        video.pause();
        reject(new Error('فشل تسجيل الجزء المقصوص'));
      };

      recorder.start(250);
    });

    URL.revokeObjectURL(objectUrl);
    return { blob: recordedBlob, trimmedClientSide: true };
  } catch {
    URL.revokeObjectURL(objectUrl);
    return { blob: file, trimmedClientSide: false };
  }
}
