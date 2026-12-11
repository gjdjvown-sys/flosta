import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '15mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const OFFICIAL_USER_IDS = new Set([
  'official_flosta',
  'official_flosta_agent',
  'official_flosta_ai',
]);
const OFFICIAL_HANDLES = new Set(['flosta', 'flosta_agent', 'flosta_ai']);
const OFFICIAL_ACCOUNTS_PASSWORD =
  process.env.OFFICIAL_ACCOUNTS_PASSWORD || 'asmrasmr1212';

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
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

app.get('/api/auth/official-hash', (_req, res) => {
  res.json({ passwordHash: hashPassword(OFFICIAL_ACCOUNTS_PASSWORD) });
});

app.post('/api/auth/hash', (req, res) => {
  const { password, username } = req.body ?? {};
  const cleanUser =
    typeof username === 'string'
      ? username.trim().replace(/^@+/, '').toLowerCase()
      : '';
  if (cleanUser && OFFICIAL_HANDLES.has(cleanUser)) {
    res.status(403).json({ error: 'لا يمكن إنشاء أو تعديل كلمة مرور الحسابات الرسمية' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
    return;
  }
  res.json({ passwordHash: hashPassword(password) });
});

app.post('/api/auth/verify', (req, res) => {
  const { password, storedHash, userId, isOfficial } = req.body ?? {};
  if (typeof password !== 'string') {
    res.status(400).json({ valid: false });
    return;
  }

  const targetIsOfficial =
    Boolean(isOfficial) || OFFICIAL_USER_IDS.has(String(userId || ''));

  if (targetIsOfficial) {
    const validOfficial = safeStringEqual(password, OFFICIAL_ACCOUNTS_PASSWORD);
    res.json({ valid: validOfficial });
    return;
  }

  if (typeof storedHash !== 'string') {
    res.status(400).json({ valid: false });
    return;
  }
  res.json({ valid: verifyPassword(password, storedHash) });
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
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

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

async function generateWithFallback(params: {
  contents: string;
  systemInstruction: string;
  jsonSchema?: Record<string, unknown>;
}) {
  const attempts: { model: string; thinkingLevel: ThinkingLevel; delayMs: number }[] = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, delayMs: 450 },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 900 },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, delayMs: 1400 },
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
      return await ai.models.generateContent({
        model: attempt.model,
        contents: params.contents,
        config,
      });
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

app.post('/api/flosta-ai/chat', async (req, res) => {
  try {
    const { message, history = [], userName = 'صديقي', forceImage = false } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'الرسالة مطلوبة' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'خدمة Flosta AI غير مفعلة حالياً لعدم توفر مفتاح الخدمة.' });
      return;
    }

    const normalizedMsg = message.toLowerCase();
    const imageIntentKeywords = [
      'صمم',
      'صورة',
      'صوره',
      'رسم',
      'ارسم',
      'لوحة',
      'لوحه',
      'تصميم',
      'خلفية',
      'خلفيه',
      'شعار',
      'أيقونة',
      'ايقونه',
      'بوستر',
      'افتار',
      'أفتار',
      'design',
      'draw',
      'image',
      'logo',
    ];
    const wantsImage =
      Boolean(forceImage) || imageIntentKeywords.some((kw) => normalizedMsg.includes(kw));

    const recentHistory = Array.isArray(history)
      ? history
          .slice(-6)
          .map((h: { role?: string; text?: string }) => `${h.role === 'user' ? userName : 'Flosta AI'}: ${h.text || ''}`)
          .join('\n')
      : '';

    if (wantsImage) {
      const response = await generateWithFallback({
        contents: `المستخدم ${userName} يطلب: "${message}"\nسياق سابق:\n${recentHistory}\nصمم له عملاً فنياً إبداعياً وأعطه رداً عربياً مرحاً بدون أي أكواد برمجية.`,
        systemInstruction:
          'أنت Flosta AI، مساعد ذكي مرح ومبدع داخل تطبيق فلوستا. رد باللغة العربية بأسلوب لطيف وحيوي، ولا تذكر أي أكواد برمجية أو SVG أو HTML أبداً في نص الرد. اختر لوحة ألوان فخمة متناسقة مع طلب المستخدم.',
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

    const response = await generateWithFallback({
      contents: `${recentHistory ? `المحادثة السابقة:\n${recentHistory}\n\n` : ''}رسالة ${userName}: ${message}`,
      systemInstruction:
        'أنت Flosta AI (@flosta_ai)، المساعد الذكي المرح في تطبيق التواصل الاجتماعي العربي "فلوستا - Flosta". تتحدث بالعربية الفصحى السلسة أو بلهجة عربية محببة ومرحة، تساعد المستخدمين بأفكار المحتوى والريلز والتصوير والدردشة الودية. ممنوع تماماً كتابة أي أكواد برمجية أو رموز تقنية أو HTML في ردودك. اجعل إجاباتك مختصرة وممتعة.',
    });

    res.json({
      reply: (response.text ?? '').trim() || 'أهلاً بك في فلوستا! كيف أقدر أساعدك اليوم؟',
    });
  } catch (err) {
    const e = err as { status?: number; code?: number; message?: string };
    const status = Number(e?.status || e?.code || 500);
    console.error('Flosta AI error:', status, e?.message || err);

    if (status === 400 || status === 401 || status === 403) {
      res.status(403).json({
        error: 'مفتاح الذكاء الاصطناعي غير صالح أو غير مفعّل في الإعدادات (Settings > Secrets).',
      });
      return;
    }
    if (status === 503 || status === 429) {
      res.status(503).json({
        error: 'خادم الذكاء الاصطناعي يشهد ضغطاً مؤقتاً الآن، أعد إرسال رسالتك بعد ثوانٍ قليلة.',
      });
      return;
    }
    res.status(500).json({ error: 'تعذر التواصل مع Flosta AI حالياً، حاول مجدداً.' });
  }
});

app.post('/api/fcm/dispatch', async (req, res) => {
  try {
    const { token, title, body, data } = req.body ?? {};
    // When FCM legacy or v1 credentials are attached via environment, forward to FCM endpoint
    if (token && process.env.FCM_SERVER_KEY) {
      const fcmRes = await fetch('https://fcm.googleapis.com/fcm/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `key=${process.env.FCM_SERVER_KEY}`,
        },
        body: JSON.stringify({
          to: token,
          notification: { title, body },
          data: data || {},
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
