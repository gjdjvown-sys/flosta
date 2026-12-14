// High-resolution SVG + Canvas PNG icon generator for Flosta external & splash branding

export function getFlostaAppIconSvg(size = 512, maskable = false): string {
  const rx = maskable ? 0 : Math.round(size * 0.2265);
  const scale = maskable ? 0.78 : 1;
  const offset = (size * (1 - scale)) / 2;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" fill="none">
  <defs>
    <linearGradient id="flostaBg" x1="48" y1="464" x2="464" y2="48" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#4C1D95" />
      <stop offset="52%" stop-color="#D91F88" />
      <stop offset="100%" stop-color="#FF6B1A" />
    </linearGradient>
    <radialGradient id="flostaGlow" cx="0.28" cy="0.22" r="0.65">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.24" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="512" height="512" rx="${Math.round((rx / size) * 512)}" fill="url(#flostaBg)" />
  <rect x="0" y="0" width="512" height="512" rx="${Math.round((rx / size) * 512)}" fill="url(#flostaGlow)" />
  <g transform="translate(${(offset / size) * 512}, ${(offset / size) * 512}) scale(${scale})">
    <rect x="102" y="102" width="308" height="308" rx="76" stroke="#FFFFFF" stroke-width="26" />
    <line x1="108" y1="186" x2="404" y2="186" stroke="#FFFFFF" stroke-width="22" stroke-linecap="round" />
    <line x1="184" y1="106" x2="218" y2="184" stroke="#FFFFFF" stroke-width="22" stroke-linecap="round" />
    <line x1="292" y1="106" x2="326" y2="184" stroke="#FFFFFF" stroke-width="22" stroke-linecap="round" />
    <path d="M206 356V230C206 222.268 212.268 216 220 216H326C334.837 216 342 223.163 342 232C342 240.837 334.837 248 326 248H240V278H304C312.837 278 320 285.163 320 294C320 302.837 312.837 310 304 310H240V356C240 365.941 231.941 374 222 374C212.059 374 206 365.941 206 356Z" fill="#FFFFFF" />
    <circle cx="348" cy="346" r="14" fill="#FFFFFF" fill-opacity="0.92" />
  </g>
</svg>`;
}

export async function convertFlostaIconSvgToPngDataUrl(
  size: 180 | 192 | 512,
  maskable = false
): Promise<string> {
  if (typeof document === 'undefined') return '';
  const svgStr = getFlostaAppIconSvg(size, maskable);
  return new Promise((resolve) => {
    try {
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, size, size);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL('image/png'));
        } else {
          URL.revokeObjectURL(url);
          resolve('');
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve('');
      };
      img.src = url;
    } catch {
      resolve('');
    }
  });
}

let iconsSyncedOnce = false;

export async function ensureRuntimeCanvasIconsLinked(): Promise<void> {
  if (iconsSyncedOnce || typeof document === 'undefined') return;
  iconsSyncedOnce = true;

  try {
    const [png192, png180] = await Promise.all([
      convertFlostaIconSvgToPngDataUrl(192, false),
      convertFlostaIconSvgToPngDataUrl(180, true),
    ]);
    if (png192) {
      const link = document.querySelector('link[rel="icon"][sizes="192x192"]') as HTMLLinkElement | null;
      if (link && !link.dataset.canvasBacked) {
        link.dataset.canvasBacked = '1';
      }
    }
    if (png180) {
      const appleLink = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
      if (appleLink && !appleLink.getAttribute('href')) {
        appleLink.href = png180;
      }
    }
  } catch {
    // Static /public PNGs remain active fallback
  }
}
