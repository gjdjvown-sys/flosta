const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

const SAFE_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const SAFE_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export function sanitizeMediaUrl(
  rawUrl?: string | null,
  options?: { allowDataImage?: boolean; allowBlob?: boolean }
): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  // Reject control characters or leading scheme bypasses
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return '';

  if (options?.allowDataImage !== false && SAFE_RASTER_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }

  if (options?.allowBlob && /^blob:https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  // Allow local static paths if any (excluding protocol-relative //)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }

  return '';
}

export function sanitizeExternalHref(rawUrl?: string | null): string {
  return sanitizeMediaUrl(rawUrl, { allowDataImage: false, allowBlob: false });
}

export function isSafeUploadFile(
  file: File,
  kind: 'image' | 'video' | 'image-or-video'
): boolean {
  const mime = (file.type || '').toLowerCase();
  if (!mime || mime === 'image/svg+xml') return false;

  if (kind === 'image') {
    return SAFE_IMAGE_MIME_TYPES.has(mime);
  }
  if (kind === 'video') {
    return SAFE_VIDEO_MIME_TYPES.has(mime);
  }
  return SAFE_IMAGE_MIME_TYPES.has(mime) || SAFE_VIDEO_MIME_TYPES.has(mime);
}
