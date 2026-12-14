import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  generateBuiltInFlostaAiReply,
  generateBuiltInSupportReply,
  pickBuiltInArtSpec,
} from './src/lib/smartFlostaResponder.ts';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const FIREBASE_DB_URL = (
  process.env.FIREBASE_DATABASE_URL || 'https://laqta-1e281-default-rtdb.firebaseio.com'
).replace(/\/+$/, '');

app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Global security headers (omit X-Frame-Options so AI Studio iframe works cleanly)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const OFFICIAL_USER_IDS = new Set([
  'official_flosta',
  'official_flosta_agent',
  'official_flosta_ai',
]);
const OFFICIAL_HANDLES = new Set(['flosta', 'flosta_agent', 'flosta_ai']);
const OFFICIAL_CANONICAL_HANDLES = new Set(['flosta', 'flostaagent', 'flostaai']);
const HASH_FORMAT_RE = /^[0-9a-f]{32}:[0-9a-f]{128}$/i;
const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;

let activeSessionSecret =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

async function ensurePersistentSessionSecret(): Promise<void> {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    activeSessionSecret = process.env.SESSION_SECRET;
    return;
  }
  const existing = await fetchRtdbJson<string>('systemConfig/sessionSigningKey');
  if (typeof existing === 'string' && existing.length >= 32) {
    activeSessionSecret = existing;
    return;
  }
  await putRtdbJson('systemConfig/sessionSigningKey', activeSessionSecret);
}

let cachedClaimedOfficialHash: string | null = null;

function isOfficialReservedCanonical(raw: string): boolean {
  const clean = raw.trim().replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9._]/g, '');
  if (!clean) return false;
  if (OFFICIAL_HANDLES.has(clean)) return true;
  return OFFICIAL_CANONICAL_HANDLES.has(clean.replace(/[._]/g, ''));
}

function safeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashPassword(password: string, salt?: string): string {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return `${actualSalt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (
    typeof password !== 'string' ||
    password.length === 0 ||
    password.length > 128 ||
    typeof storedHash !== 'string' ||
    !HASH_FORMAT_RE.test(storedHash)
  ) {
    return false;
  }
  try {
    const [salt, keyHex] = storedHash.split(':');
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

interface SessionPayload {
  uid: string;
  isOfficial: boolean;
  iat: number;
  exp: number;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function signSessionToken(uid: string, isOfficial: boolean): string {
  const now = Date.now();
  const payload: SessionPayload = {
    uid,
    isOfficial,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', activeSessionSecret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', activeSessionSecret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload?.uid || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    if (hits.size > 5000) {
      for (const [key, entry] of hits.entries()) {
        if (entry.resetAt <= now) hits.delete(key);
      }
    }
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const current = hits.get(key);
    if (!current || current.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (current.count >= maxRequests) {
      res.status(429).json({ error: 'طلبات كثيرة متتالية، يرجى الانتظار قليلاً ثم المحاولة.' });
      return;
    }
    current.count += 1;
    next();
  };
}

const authLimiter = createRateLimiter(30, 60_000);
const aiLimiter = createRateLimiter(20, 60_000);
const fcmLimiter = createRateLimiter(40, 60_000);

type AuthenticatedRequest = express.Request & { authSession?: SessionPayload };

function requireAuth(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول للوصول إلى هذه الخدمة.' });
    return;
  }
  const session = verifySessionToken(match[1].trim());
  if (!session) {
    res.status(401).json({ error: 'انتهت الجلسة أو رمز التحقق غير صالح.' });
    return;
  }
  req.authSession = session;
  next();
}

async function resolveChatActor(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (match) {
    const session = verifySessionToken(match[1].trim());
    if (session) {
      req.authSession = session;
    }
  }

  const rawBodyUid = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  const actorUid = req.authSession?.uid || (SAFE_USER_ID_RE.test(rawBodyUid) ? rawBodyUid : '');

  if (actorUid && !OFFICIAL_USER_IDS.has(actorUid) && SAFE_USER_ID_RE.test(actorUid)) {
    const remoteUser = await fetchRtdbJson<{ isBanned?: boolean }>(
      `users/${encodeURIComponent(actorUid)}`
    );
    if (remoteUser?.isBanned) {
      res.status(403).json({ error: 'تم حظر هذا الحساب لمخالفة قواعد وشروط فلوستا.' });
      return;
    }
  }

  next();
}

async function fetchRtdbJson<T>(rtdbPath: string): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${FIREBASE_DB_URL}/${rtdbPath}.json`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function putRtdbJson(rtdbPath: string, data: unknown): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${FIREBASE_DB_URL}/${rtdbPath}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function getOfficialAuthConfig(): Promise<{
  source: 'env' | 'claimed' | 'unclaimed';
  envPassword?: string;
  claimedHash?: string;
}> {
  const envPassword = (process.env.OFFICIAL_ACCOUNTS_PASSWORD || '').trim();
  if (envPassword.length > 0) {
    return { source: 'env', envPassword };
  }

  if (cachedClaimedOfficialHash && HASH_FORMAT_RE.test(cachedClaimedOfficialHash)) {
    return { source: 'claimed', claimedHash: cachedClaimedOfficialHash };
  }

  const remoteHash = await fetchRtdbJson<string>('systemConfig/officialAuthHash');
  if (typeof remoteHash === 'string' && HASH_FORMAT_RE.test(remoteHash)) {
    cachedClaimedOfficialHash = remoteHash;
    return { source: 'claimed', claimedHash: remoteHash };
  }

  return { source: 'unclaimed' };
}

app.get('/api/auth/official-status', authLimiter, async (_req, res) => {
  const cfg = await getOfficialAuthConfig();
  res.json({
    configured: cfg.source !== 'unclaimed',
    source: cfg.source,
  });
});

app.get('/api/auth/official-hash', authLimiter, async (_req, res) => {
  const cfg = await getOfficialAuthConfig();
  if (cfg.source === 'env' && cfg.envPassword) {
    res.json({ configured: true, passwordHash: hashPassword(cfg.envPassword) });
    return;
  }
  if (cfg.source === 'claimed' && cfg.claimedHash) {
    res.json({ configured: true, passwordHash: cfg.claimedHash });
    return;
  }
  res.json({ configured: false, passwordHash: null });
});

app.post('/api/auth/official-claim', authLimiter, async (req, res) => {
  const cfg = await getOfficialAuthConfig();
  if (cfg.source !== 'unclaimed') {
    res.status(409).json({ error: 'تم إعداد رمز الدخول الرسمي مسبقاً.' });
    return;
  }

  const { password } = req.body ?? {};
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'يرجى اختيار كلمة مرور قوية من 8 أحرف على الأقل.' });
    return;
  }

  const newHash = hashPassword(password);
  const saved = await putRtdbJson('systemConfig/officialAuthHash', newHash);
  if (!saved) {
    res.status(503).json({ error: 'تعذر حفظ إعدادات الحماية الرسمية، حاول مجدداً.' });
    return;
  }
  cachedClaimedOfficialHash = newHash;

  await Promise.all(
    Array.from(OFFICIAL_USER_IDS).map((oid) =>
      putRtdbJson(`users/${oid}/passwordHash`, newHash)
    )
  );

  res.json({ ok: true });
});

app.post('/api/auth/hash', authLimiter, (req, res) => {
  const { password, username } = req.body ?? {};
  const cleanUser =
    typeof username === 'string'
      ? username.trim().replace(/^@+/, '').toLowerCase()
      : '';
  if (cleanUser && isOfficialReservedCanonical(cleanUser)) {
    res.status(403).json({ error: 'لا يمكن إنشاء أو تعديل كلمة مرور الحسابات الرسمية' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'كلمة المرور يجب أن تكون بين 6 و 128 حرفاً' });
    return;
  }
  res.json({ passwordHash: hashPassword(password) });
});

app.post('/api/auth/verify', authLimiter, async (req, res) => {
  const { password, storedHash, userId, isOfficial } = req.body ?? {};
  if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
    res.status(400).json({ valid: false });
    return;
  }

  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  let remoteUser: { id?: string; isOfficial?: boolean; passwordHash?: string; isBanned?: boolean } | null = null;
  if (cleanUserId && SAFE_USER_ID_RE.test(cleanUserId)) {
    remoteUser = await fetchRtdbJson(`users/${encodeURIComponent(cleanUserId)}`);
  }

  const targetIsOfficial =
    Boolean(isOfficial) ||
    OFFICIAL_USER_IDS.has(cleanUserId) ||
    Boolean(remoteUser?.isOfficial);

  if (targetIsOfficial) {
    const cfg = await getOfficialAuthConfig();
    if (cfg.source === 'unclaimed') {
      res.json({ valid: false, needsInitialSetup: true });
      return;
    }
    const validOfficial =
      cfg.source === 'env' && cfg.envPassword
        ? safeStringEqual(password, cfg.envPassword)
        : Boolean(cfg.claimedHash && verifyPassword(password, cfg.claimedHash));

    if (!validOfficial) {
      res.json({ valid: false });
      return;
    }

    const tokenUid = OFFICIAL_USER_IDS.has(cleanUserId) ? cleanUserId : 'official_flosta';
    res.json({
      valid: true,
      sessionToken: signSessionToken(tokenUid, true),
    });
    return;
  }

  if (remoteUser?.isBanned) {
    res.status(403).json({ valid: false, error: 'الحساب محظور.' });
    return;
  }

  const effectiveHash =
    typeof remoteUser?.passwordHash === 'string' && HASH_FORMAT_RE.test(remoteUser.passwordHash)
      ? remoteUser.passwordHash
      : typeof storedHash === 'string'
      ? storedHash
      : '';

  if (!HASH_FORMAT_RE.test(effectiveHash)) {
    res.status(400).json({ valid: false });
    return;
  }

  const valid = verifyPassword(password, effectiveHash);
  if (!valid) {
    res.json({ valid: false });
    return;
  }

  const tokenUid = SAFE_USER_ID_RE.test(cleanUserId) ? cleanUserId : 'authenticated_user';
  res.json({
    valid: true,
    sessionToken: signSessionToken(tokenUid, false),
  });
});

app.post('/api/auth/refresh', authLimiter, async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const rawToken = match?.[1]?.trim() || (typeof req.body?.sessionToken === 'string' ? req.body.sessionToken.trim() : '');
  const session = rawToken ? verifySessionToken(rawToken) : null;
  if (!session) {
    res.status(401).json({ valid: false });
    return;
  }
  if (!session.isOfficial && SAFE_USER_ID_RE.test(session.uid)) {
    const remoteUser = await fetchRtdbJson<{ isBanned?: boolean }>(`users/${encodeURIComponent(session.uid)}`);
    if (remoteUser?.isBanned) {
      res.status(403).json({ valid: false, error: 'الحساب محظور.' });
      return;
    }
  }
  res.json({
    valid: true,
    uid: session.uid,
    sessionToken: signSessionToken(session.uid, session.isOfficial),
  });
});

function buildArtisticSvg(spec: {
  bgTop: string;
  bgBottom: string;
  glowColor: string;
  accentColor: string;
  secondaryColor: string;
  motif: string;
  titleAr: string;
  subtitleAr: string;
}): string {
  const esc = (s: string) =>
    String(s || '')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .slice(0, 80);

  const safeColor = (c: string, fallback: string) =>
    /^#[0-9a-fA-F]{3,8}$/.test(c || '') ? c : fallback;

  const bgTop = safeColor(spec.bgTop, '#090d16');
  const bgBottom = safeColor(spec.bgBottom, '#172554');
  const glow = safeColor(spec.glowColor, '#38bdf8');
  const accent = safeColor(spec.accentColor, '#f59e0b');
  const secondary = safeColor(spec.secondaryColor, '#a78bfa');

  let centerArt = '';
  switch (spec.motif) {
    case 'desert':
      centerArt = `
        <circle cx="540" cy="280" r="108" fill="url(#sunGrad)" opacity="0.92"/>
        <path d="M0 540 Q 220 440 460 510 T 800 490 L 800 800 L 0 800 Z" fill="${secondary}" opacity="0.45"/>
        <path d="M0 610 Q 260 510 520 590 T 800 560 L 800 800 L 0 800 Z" fill="${accent}" opacity="0.65"/>
        <path d="M0 690 Q 340 620 620 680 T 800 660 L 800 800 L 0 800 Z" fill="#09090b" opacity="0.88"/>
      `;
      break;
    case 'city':
      centerArt = `
        <circle cx="400" cy="300" r="180" fill="url(#glowGrad)" opacity="0.5"/>
        <rect x="110" y="340" width="70" height="380" rx="6" fill="#0f172a" stroke="${glow}" stroke-opacity="0.35"/>
        <rect x="200" y="250" width="90" height="470" rx="8" fill="#111827" stroke="${accent}" stroke-opacity="0.45"/>
        <rect x="315" y="170" width="110" height="550" rx="10" fill="#090d16" stroke="${glow}" stroke-opacity="0.65"/>
        <rect x="445" y="230" width="95" height="490" rx="8" fill="#111827" stroke="${secondary}" stroke-opacity="0.45"/>
        <rect x="560" y="310" width="85" height="410" rx="6" fill="#0f172a" stroke="${glow}" stroke-opacity="0.35"/>
        <line x1="60" y1="720" x2="740" y2="720" stroke="${glow}" stroke-width="2" opacity="0.6"/>
      `;
      break;
    case 'portrait':
      centerArt = `
        <circle cx="400" cy="370" r="220" fill="url(#glowGrad)" opacity="0.55"/>
        <circle cx="400" cy="340" r="145" fill="none" stroke="${accent}" stroke-width="2.5" opacity="0.7"/>
        <circle cx="400" cy="340" r="115" fill="url(#sunGrad)" opacity="0.85"/>
        <path d="M230 680 C 230 530, 570 530, 570 680" fill="#090d16" stroke="${glow}" stroke-width="2" opacity="0.85"/>
      `;
      break;
    default:
      centerArt = `
        <circle cx="400" cy="360" r="210" fill="url(#glowGrad)" opacity="0.65"/>
        <circle cx="400" cy="360" r="140" fill="none" stroke="${glow}" stroke-width="2" opacity="0.7"/>
        <circle cx="400" cy="360" r="95" fill="url(#sunGrad)" opacity="0.88"/>
        <path d="M140 500 C 280 410, 520 590, 660 470" fill="none" stroke="${secondary}" stroke-width="3" opacity="0.75"/>
        <path d="M120 550 C 290 470, 510 640, 680 520" fill="none" stroke="${accent}" stroke-width="2" opacity="0.65"/>
      `;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">
    <defs>
      <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${bgTop}"/>
        <stop offset="100%" stop-color="${bgBottom}"/>
      </linearGradient>
      <radialGradient id="glowGrad" cx="50%" cy="45%" r="55%">
        <stop offset="0%" stop-color="${glow}" stop-opacity="0.85"/>
        <stop offset="100%" stop-color="${bgBottom}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="sunGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${accent}"/>
        <stop offset="100%" stop-color="${secondary}"/>
      </linearGradient>
    </defs>
    <rect width="800" height="800" fill="url(#bgGrad)"/>
    <circle cx="140" cy="140" r="3" fill="#ffffff" opacity="0.6"/>
    <circle cx="640" cy="120" r="2.5" fill="#ffffff" opacity="0.5"/>
    <circle cx="240" cy="190" r="2" fill="#ffffff" opacity="0.45"/>
    <circle cx="690" cy="240" r="2" fill="#ffffff" opacity="0.55"/>
    ${centerArt}
    <rect x="48" y="640" width="704" height="112" rx="22" fill="#000000" fill-opacity="0.52" stroke="#ffffff" stroke-opacity="0.14"/>
    <text x="400" y="690" text-anchor="middle" fill="#ffffff" font-family="Cairo, Tajawal, sans-serif" font-size="30" font-weight="700">${esc(spec.titleAr)}</text>
    <text x="400" y="728" text-anchor="middle" fill="#cbd5e1" font-family="Tajawal, sans-serif" font-size="18">${esc(spec.subtitleAr)}</text>
  </svg>`;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error('AI request timeout') as Error & { status?: number };
      err.status = 504;
      reject(err);
    }, ms);
    promise
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function isTransientError(err: unknown): boolean {
  const e = err as { status?: number; code?: number; message?: string };
  const status = Number(e?.status || e?.code || 0);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = String(e?.message || '').toLowerCase();
  return (
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('503') ||
    msg.includes('429')
  );
}

type ChatTurn = {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
};

async function generateWithFallback(
  ai: GoogleGenAI,
  params: {
    contents: string | ChatTurn[];
    systemInstruction: string;
    jsonSchema?: Record<string, unknown>;
  }
) {
  const attempts: { model: string; thinkingLevel: ThinkingLevel; delayMs: number }[] = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, delayMs: 150 },
  ];

  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      const config: Record<string, unknown> = {
        systemInstruction: params.systemInstruction,
        thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
      };
      if (params.jsonSchema) {
        config.responseMimeType = 'application/json';
        config.responseSchema = params.jsonSchema;
      }
      return await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          contents: params.contents,
          config,
        }),
        14000
      );
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

const EXPLICIT_IMAGE_REGEX =
  /(ارسم\s+لي|صمم\s+لي|اصنع\s+لي|انشئ\s+لي|أنشئ\s+لي|سوي\s+لي|اعمل\s+لي|ارسم\s+صورة|ارسم\s+صوره|صمم\s+صورة|صمم\s+صوره|صمم\s+شعار|ارسم\s+لوحة|ارسم\s+لوحه|draw\s+me|design\s+me|design\s+a\s+logo|generate\s+image|create\s+image)/i;

app.post('/api/flosta-ai/chat', aiLimiter, resolveChatActor, async (req: AuthenticatedRequest, res) => {
  const { message, history = [], userName = 'صديقي', forceImage = false } = req.body ?? {};
  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'الرسالة مطلوبة' });
    return;
  }
  const cleanMessage = message.trim().slice(0, 2000);
  const cleanUserName =
    (typeof userName === 'string' ? userName : 'صديقي')
      .replace(/[\r\n"'`<>\\]/g, ' ')
      .trim()
      .slice(0, 50) || 'صديقي';
  const wantsImage = Boolean(forceImage) || EXPLICIT_IMAGE_REGEX.test(cleanMessage);

  const sendBuiltInAiFallback = () => {
    if (wantsImage) {
      const art = pickBuiltInArtSpec(cleanMessage);
      const svgString = buildArtisticSvg(art.spec);
      res.json({
        reply: art.reply,
        imageSvg: svgString,
        source: 'built-in',
      });
      return;
    }
    const builtIn = generateBuiltInFlostaAiReply({
      message: cleanMessage,
      userName: cleanUserName,
    });
    if (builtIn.needsImage && builtIn.artSpec) {
      res.json({
        reply: builtIn.reply,
        imageSvg: buildArtisticSvg(builtIn.artSpec),
        source: 'built-in',
      });
      return;
    }
    res.json({
      reply: builtIn.reply,
      source: 'built-in',
    });
  };

  try {
    const ai = getAiClient();
    if (!ai) {
      sendBuiltInAiFallback();
      return;
    }

    const historyTurns: ChatTurn[] = Array.isArray(history)
      ? history
          .slice(-8)
          .filter((h: { text?: string }) => typeof h?.text === 'string' && h.text.trim().length > 0)
          .map((h: { role?: string; text?: string }) => ({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: String(h.text).trim().slice(0, 800) }],
          }))
      : [];

    if (wantsImage) {
      const response = await generateWithFallback(ai, {
        contents: `المستخدم ${cleanUserName} يطلب تصميم صورة فنية: "${cleanMessage}"\nصمم له عملاً فنياً إبداعياً وأعطه رداً عربياً مرحاً وودوداً في جملتين دون أي أكواد برمجية.`,
        systemInstruction:
          'أنت Flosta AI (@flosta_ai)، مساعد فني مبدع وودود داخل تطبيق فلوستا. رد باللغة العربية بأسلوب لطيف ومباشر، ولا تذكر أي أكواد برمجية أو SVG أو HTML في نص الرد. اختر لوحة ألوان فخمة متناسقة مع طلب المستخدم.',
        jsonSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'رد عربي مرح للمستخدم يصف التصميم الجديد دون أي كود برمجي',
            },
            bgTop: { type: Type.STRING, description: 'Hex color e.g. #0b132b' },
            bgBottom: { type: Type.STRING, description: 'Hex color e.g. #1c2541' },
            glowColor: { type: Type.STRING, description: 'Hex color e.g. #38bdf8' },
            accentColor: { type: Type.STRING, description: 'Hex color e.g. #f59e0b' },
            secondaryColor: { type: Type.STRING, description: 'Hex color e.g. #818cf8' },
            motif: {
              type: Type.STRING,
              description: 'One of: desert, city, portrait, abstract',
            },
            titleAr: { type: Type.STRING, description: 'عنوان فني قصير بالعربية من 2-4 كلمات' },
            subtitleAr: { type: Type.STRING, description: 'وصف فني شاعري قصير بالعربية' },
          },
          required: ['reply', 'bgTop', 'bgBottom', 'glowColor', 'accentColor', 'secondaryColor', 'motif', 'titleAr', 'subtitleAr'],
        },
      });

      const rawText = (response.text ?? '{}')
        .trim()
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/i, '')
        .trim();

      let parsed: Record<string, string> = {};
      try {
        parsed = JSON.parse(rawText || '{}');
      } catch {
        parsed = {};
      }

      const svgString = buildArtisticSvg({
        bgTop: parsed.bgTop,
        bgBottom: parsed.bgBottom,
        glowColor: parsed.glowColor,
        accentColor: parsed.accentColor,
        secondaryColor: parsed.secondaryColor,
        motif: parsed.motif || 'abstract',
        titleAr: parsed.titleAr || 'تصميم فلوستا الإبداعي',
        subtitleAr: parsed.subtitleAr || 'صُمم خصيصاً لك بواسطة Flosta AI',
      });

      res.json({
        reply: parsed.reply || 'تفضل، صممت لك هذه اللوحة خصيصاً لك! يمكنك حفظها مباشرة.',
        imageSvg: svgString,
      });
      return;
    }

    const conversationContents: ChatTurn[] = [
      ...historyTurns,
      { role: 'user', parts: [{ text: cleanMessage }] },
    ];

    const response = await generateWithFallback(ai, {
      contents: conversationContents,
      systemInstruction:
        `أنت Flosta AI (@flosta_ai)، المساعد الذكي الودود داخل تطبيق التواصل الاجتماعي "فلوستا - Flosta". تتحدث مع المستخدم "${cleanUserName}" باللغة العربية الطبيعية السلسة وبأسلوب دافئ، ذكي، ومباشر. ساعده في الإجابة عن أسئلته، الدردشة اليومية، أفكار الريلز والمنشورات، الأرباح عبر شام كاش (50,000 نقطة = $0.50)، وكتابة النصوص الجذابة. اجعل ردودك طبيعية وواضحة ومختصرة (عادة من 2 إلى 4 جمل إلا إذا طلب تفاصيل أكثر). لا تكتب أي أكواد برمجية أو وسوم HTML نهائياً.`,
    });

    res.json({
      reply: (response.text ?? '').trim() || generateBuiltInFlostaAiReply({ message: cleanMessage, userName: cleanUserName }).reply,
    });
  } catch (err) {
    const e = err as { status?: number; code?: number; message?: string };
    console.warn('Flosta AI fallback activated:', e?.status || e?.code || 500, e?.message || err);
    sendBuiltInAiFallback();
  }
});

app.post('/api/support/chat', aiLimiter, resolveChatActor, async (req: AuthenticatedRequest, res) => {
  const { message, history = [], userName = 'مستخدم فلوستا', username = 'user' } = req.body ?? {};
  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'يرجى كتابة المشكلة أو الاستفسار أولاً.' });
    return;
  }
  const cleanMessage = message.trim().slice(0, 2000);
  const cleanUserName =
    (typeof userName === 'string' ? userName : 'مستخدم فلوستا')
      .replace(/[\r\n"'`<>\\]/g, ' ')
      .trim()
      .slice(0, 50) || 'مستخدم فلوستا';
  const cleanHandle =
    (typeof username === 'string' ? username : 'user')
      .replace(/[^a-zA-Z0-9._]/g, '')
      .slice(0, 40) || 'user';

  const sendBuiltInSupportFallback = () => {
    const builtIn = generateBuiltInSupportReply({
      message: cleanMessage,
      userName: cleanUserName,
      username: cleanHandle,
    });
    res.json({
      ...builtIn,
      source: 'built-in',
    });
  };

  try {
    const ai = getAiClient();
    if (!ai) {
      sendBuiltInSupportFallback();
      return;
    }

    const historyTurns: ChatTurn[] = Array.isArray(history)
      ? history
          .slice(-10)
          .filter((h: { text?: string }) => typeof h?.text === 'string' && h.text.trim().length > 0)
          .map((h: { role?: string; text?: string }) => ({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: String(h.text).trim().slice(0, 800) }],
          }))
      : [];

    const conversationContents: ChatTurn[] = [
      ...historyTurns,
      { role: 'user', parts: [{ text: cleanMessage }] },
    ];

    const systemInstruction = `أنت "فريق الدعم الفني الذكي" لتطبيق التواصل الاجتماعي "فلوستا (Flosta)".
المستخدم الحالي: ${cleanUserName} (@${cleanHandle}).
معلومات التطبيق الرسمية المحدثة لمساعدة المستخدم بدقة:
- المحفظة والأرباح (بدون VPN):
  * التحويل الرسمي: كل 50,000 نقطة = 0.50 دولار ($0.50 / 50 سنت).
  * الحد الأدنى للسحب: 50,000 نقطة ($0.50) عبر محفظة شام كاش (Sham Cash)، ويصل الطلب لغرفة الإدارة @flosta للمراجعة والتنفيذ.
  * مصادر النقاط في قسم جني الأرباح:
    1) شاهد إعلاناً سريعاً: مؤقت 5 ثوانٍ يمنح +20 نقطة.
    2) مهمة النشر اليومية: نشر 3 مقاطع ريلز في اليوم دون حذفها يمنح +20 نقطة (إذا حُذف أي منها خلال 24 ساعة تُخصم الـ 20 نقطة تلقائياً).
    3) مكافأة مشاهدات الريلز: كل 1,000 مشاهدة حقيقية فريدة للريلز (مشاهدة واحدة لكل مستخدم، دون احتساب مشاهدات صاحب الحساب لنفسه) تتيح استلام +1,000 نقطة ويتجدد العداد للألف التالية.
    4) دعوة الأصدقاء: +500 نقطة عند تسجيل صديق جديد عبر رابط الدعوة.
- التوثيق بالشارة الزرقاء وشروط النشر:
  * تُمنح الشارة الزرقاء بعد مراجعة الإدارة @flosta وتُقفل هوية الحساب لحماية صاحبه.
  * يُمنع المحتوى المخالف أو انتحال الحسابات الرسمية، ويجب إبقاء ريلزات المهمة اليومية 24 ساعة.
- المزايا التقنية:
  * تبديل الحسابات السريع بلمسة واحدة عند الضغط على اسم المستخدم أعلى الملف الشخصي (+ إضافة حساب).
  * الريلز يعمل بصوت واحد للفيديو الظاهر فقط ويمكن الضغط على الشاشة للإيقاف/التشغيل وزر مستقل لكتم الصوت، وتظهر المشاهدات أسفل كل ريلز داخل البروفايل.
  * ميزة السحب للأسفل لتحديث الصفحة (Pull-to-Refresh) مفعلة في الرئيسية والريلز والبحث والبروفايل والمحادثات دون تسجيل خروج.
  * المحادثات تدعم ثيمات إنستغرام وخلفيات من الاستديو وصور المشاهدة لمرة واحدة ومشاركة الشاشة في البث والمكالمات.

تعليماتك:
1. أجب باللغة العربية بأسلوب احترافي وودود وواضح في خطوات عملية (2 إلى 5 جمل).
2. أخبر المستخدم عند الحاجة (مثل سحب متأخر، طلب توثيق، حظر، خطأ تقني، استرجاع نقاط، أو بلاغ) أن محادثته وتقرير المشكلة محفوظان تلقائياً ويمكنه الضغط على زر "تحويل التذكرة للإدارة (@flosta)" للمراجعة البشرية.
3. لا تكتب أي أكواد برمجية نهائياً.`;

    const response = await generateWithFallback(ai, {
      contents: conversationContents,
      systemInstruction,
      jsonSchema: {
        type: Type.OBJECT,
        properties: {
          reply: {
            type: Type.STRING,
            description: 'الرد العربي المساعد والواضح للمستخدم من فريق الدعم الفني',
          },
          category: {
            type: Type.STRING,
            description: 'One of: wallet, account, reels, chat_live, bug, report, general',
          },
          priority: {
            type: Type.STRING,
            description: 'One of: low, normal, high',
          },
          summaryForAdmin: {
            type: Type.STRING,
            description: 'ملخص عربي احترافي قصير (سطر واحد أو سطران) لإدارة @flosta يوضح مشكلة المستخدم وما اقترحه الذكاء الاصطناعي',
          },
          needsAdminReview: {
            type: Type.BOOLEAN,
            description: 'true if an admin from @flosta should inspect or follow up (e.g. payout issue, ban appeal, verification request, bug, or user requested human help)',
          },
        },
        required: ['reply', 'category', 'priority', 'summaryForAdmin', 'needsAdminReview'],
      },
    });

    const rawText = (response.text ?? '{}')
      .trim()
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/i, '')
      .trim();

    let parsed: {
      reply?: string;
      category?: string;
      priority?: string;
      summaryForAdmin?: string;
      needsAdminReview?: boolean;
    } = {};
    try {
      parsed = JSON.parse(rawText || '{}');
    } catch {
      parsed = {};
    }

    const allowedCategories = new Set(['wallet', 'account', 'reels', 'chat_live', 'bug', 'report', 'general']);
    const allowedPriorities = new Set(['low', 'normal', 'high']);

    if (!parsed.reply?.trim()) {
      sendBuiltInSupportFallback();
      return;
    }

    res.json({
      reply: parsed.reply.trim(),
      category: allowedCategories.has(String(parsed.category)) ? parsed.category : 'general',
      priority: allowedPriorities.has(String(parsed.priority)) ? parsed.priority : 'normal',
      summaryForAdmin:
        parsed.summaryForAdmin?.trim() || `طلب دعم من @${cleanHandle}: ${cleanMessage.slice(0, 120)}`,
      needsAdminReview: Boolean(parsed.needsAdminReview),
    });
  } catch (err) {
    const e = err as { status?: number; code?: number; message?: string };
    console.warn('Flosta Support AI fallback activated:', e?.status || e?.code || 500, e?.message || err);
    sendBuiltInSupportFallback();
  }
});

app.post('/api/flosta-ai/reel', aiLimiter, resolveChatActor, async (req: AuthenticatedRequest, res) => {
  const { category = 'abu_sarhan', topic = '' } = req.body ?? {};
  const allowedCats = new Set(['abu_sarhan', 'couples', 'comedy', 'witty']);
  const cleanCat = allowedCats.has(String(category)) ? String(category) : 'abu_sarhan';
  const cleanTopic = typeof topic === 'string' ? topic.trim().slice(0, 240) : '';

  const fallbackByCategory: Record<
    string,
    {
      speakerA: string;
      lineA: string;
      speakerB: string;
      lineB: string;
      punchline: string;
      emoji: string;
      caption: string;
    }
  > = {
    abu_sarhan: {
      speakerA: 'أم سرحان',
      lineA: cleanTopic
        ? `أبو سرحان، شو رأيك بموضوع "${cleanTopic}" اللي الكل يحكي فيه؟`
        : 'أبو سرحان، الجيران اشتروا قهوة فاخرة من أغلى كافيه!',
      speakerB: 'أبو سرحان',
      lineB: 'القهوة اللي بالبيت تسوى مية كافيه.. المهم راحة الجيب والبال يا أم سرحان!',
      punchline: 'توقيع أبو سرحان: القناعة كنز والضحك مجاني 😂☕',
      emoji: '🧔',
      caption: cleanTopic
        ? `سوالف أبو سرحان حول ${cleanTopic} 😂 #ابو_سرحان #ضحك`
        : 'موقف جديد من سوالف أبو سرحان 😂☕ #ابو_سرحان',
    },
    couples: {
      speakerA: 'الزوجة',
      lineA: cleanTopic
        ? `حبيبي بدنا نحكي جد شوية عن "${cleanTopic}"!`
        : 'حبيبي، إنت متأكد ما نسيت شيء مهم اليوم؟',
      speakerB: 'الزوج',
      lineB: 'أكيد متذكر! بس ممكن تلميح صغير جداً من باب التأكد؟',
      punchline: 'الزوجة تبتسم بنظرة التحقيق الكبرى 😅💍',
      emoji: '💑',
      caption: cleanTopic
        ? `موقف زوجي مضحك عن ${cleanTopic} 😂 #زوجين #ضحك`
        : 'أشهر سؤال يرفع ضربات قلب الزوج 😂💍 #مواقف_زوجية',
    },
    comedy: {
      speakerA: 'أنا بكل ثقة',
      lineA: cleanTopic
        ? `اليوم رح أخلص موضوع "${cleanTopic}" في 10 دقايق فقط!`
        : 'اليوم بنام بدري وبصحى نشيط مثل المليارديرات!',
      speakerB: 'الواقع بعد ساعتين',
      lineB: 'قاعد أتفرج على ريلزات فلوستا وأضحك من قلبي!',
      punchline: 'الحياة أحلى لما تضحك عليها وتكمل 😂⚡',
      emoji: '🤣',
      caption: cleanTopic
        ? `موقف مضحك عن ${cleanTopic} 🤣 #مضحك #فلوستا`
        : 'خطط الحماس مقابل الواقع الكوميدي 🤣⚡ #ضحك',
    },
    witty: {
      speakerA: 'طريفة ذكية',
      lineA: cleanTopic
        ? `أجمل ما في "${cleanTopic}" إنه يثبتلك حكمة عجيبة...`
        : 'الذكاء الحقيقي مو إنك ترد على كل كلمة...',
      speakerB: 'الخلاصة',
      lineB: 'الذكاء إنك تبتسم وتاخذ الموقف بروح خفيفة وتكمل يومك!',
      punchline: 'ابتسامة رايقة تقفل أي نقاش ✨👑',
      emoji: '✨',
      caption: cleanTopic
        ? `حكمة طريفة عن ${cleanTopic} ✨ #طرائف #حكم`
        : 'حكمة ساخرة بلمسة ذكاء اصطناعي ✨👑 #طرائف',
    },
  };

  try {
    const ai = getAiClient();
    if (!ai) {
      res.json({ ...fallbackByCategory[cleanCat], category: cleanCat, source: 'built-in' });
      return;
    }

    const catDesc =
      cleanCat === 'abu_sarhan'
        ? 'سوالف أبو سرحان وأم سرحان (حوار عربي كوميدي شعبي ظريف)'
        : cleanCat === 'couples'
        ? 'مواقف الزوج والزوجة المضحكة واللطيفة في الحياة اليومية'
        : cleanCat === 'comedy'
        ? 'موقف يومي مضحك وخفيف للشباب والبنات'
        : 'طريفة أو حكمة ساخرة ذكية وقصف جبهة لطيف';

    const response = await generateWithFallback(ai, {
      contents: `أنشئ سكريبت ريلز عربي قصير وخفيف ومضحك جداً من فئة: ${catDesc}.${
        cleanTopic ? ` الموضوع المطلوب: "${cleanTopic}".` : ''
      } اجعله طبيعياً، محترماً، وممتعاً كريلز تيك توك وإنستغرام.`,
      systemInstruction:
        'أنت كاتب كوميدي عربي مبدع لتطبيق فلوستا. أخرج حواراً قصيراً (سطرين حوار + قفلة مضحكة + كابشن قصير مع هاشتاقات). لا تكتب أي أكواد برمجية.',
      jsonSchema: {
        type: Type.OBJECT,
        properties: {
          speakerA: { type: Type.STRING, description: 'اسم المتحدث الأول (مثال: أم سرحان أو الزوجة)' },
          lineA: { type: Type.STRING, description: 'جملة المتحدث الأول القصيرة والطريفة' },
          speakerB: { type: Type.STRING, description: 'اسم المتحدث الثاني (مثال: أبو سرحان أو الزوج)' },
          lineB: { type: Type.STRING, description: 'جملة المتحدث الثاني القصيرة والمضحكة' },
          punchline: { type: Type.STRING, description: 'قفلة المشهد المضحكة في سطر واحد مع إيموجي' },
          emoji: { type: Type.STRING, description: 'Single representative emoji' },
          caption: { type: Type.STRING, description: 'وصف قصير للريلز مع هاشتاق عربي' },
        },
        required: ['speakerA', 'lineA', 'speakerB', 'lineB', 'punchline', 'emoji', 'caption'],
      },
    });

    const rawText = (response.text ?? '{}')
      .trim()
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/i, '')
      .trim();

    const parsed = JSON.parse(rawText || '{}') as Partial<{
      speakerA: string;
      lineA: string;
      speakerB: string;
      lineB: string;
      punchline: string;
      emoji: string;
      caption: string;
    }>;

    const fb = fallbackByCategory[cleanCat];
    if (!parsed.lineA?.trim() || !parsed.punchline?.trim()) {
      res.json({ ...fb, category: cleanCat, source: 'built-in' });
      return;
    }

    res.json({
      category: cleanCat,
      speakerA: parsed.speakerA?.trim() || fb.speakerA,
      lineA: parsed.lineA.trim(),
      speakerB: parsed.speakerB?.trim() || fb.speakerB,
      lineB: parsed.lineB?.trim() || fb.lineB,
      punchline: parsed.punchline.trim(),
      emoji: parsed.emoji?.trim() || fb.emoji,
      caption: parsed.caption?.trim() || fb.caption,
      source: 'gemini',
    });
  } catch {
    res.json({ ...fallbackByCategory[cleanCat], category: cleanCat, source: 'built-in' });
  }
});

app.post('/api/fcm/dispatch', requireAuth, fcmLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const { token, title, body, data } = req.body ?? {};
    const cleanToken = typeof token === 'string' && token.length <= 512 ? token.trim() : '';
    const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 200) : 'فلوستا';
    const cleanBody = typeof body === 'string' ? body.trim().slice(0, 500) : '';
    const safeData: Record<string, string> = {};
    if (data && typeof data === 'object') {
      for (const k of ['type', 'targetId', 'senderId'] as const) {
        const val = (data as Record<string, unknown>)[k];
        if (typeof val === 'string' && val.length <= 160) {
          safeData[k] = val;
        }
      }
    }

    // When FCM legacy or v1 credentials are attached via environment, forward to FCM endpoint
    if (cleanToken && process.env.FCM_SERVER_KEY) {
      const fcmRes = await fetch('https://fcm.googleapis.com/fcm/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `key=${process.env.FCM_SERVER_KEY}`,
        },
        body: JSON.stringify({
          to: cleanToken,
          notification: { title: cleanTitle, body: cleanBody },
          data: safeData,
        }),
      });
      const result = await fcmRes.json().catch(() => ({}));
      res.json({ delivered: fcmRes.ok, channel: 'fcm', result });
      return;
    }

    res.json({ delivered: true, channel: 'rtdb-push' });
  } catch (err) {
    console.error('FCM dispatch error:', err);
    res.status(500).json({ delivered: false });
  }
});

async function startServer() {
  await ensurePersistentSessionSecret().catch(() => undefined);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Flosta server running on http://localhost:${PORT}`);
  });
}

startServer();
