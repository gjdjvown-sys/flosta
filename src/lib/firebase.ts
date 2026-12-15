import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getDatabase,
  ref,
  set,
  get,
  push,
  update,
  remove,
  onValue,
  onChildAdded,
  runTransaction,
} from 'firebase/database';
import { getAuth, setPersistence, browserLocalPersistence } from 'firebase/auth';
import { getMessaging, getToken, onMessage, isSupported, Messaging } from 'firebase/messaging';
import { FlostaUser, PostItem, StoryItem } from '../types';

export const FIREBASE_DATABASE_URL = 'https://laqta-1e281-default-rtdb.firebaseio.com/';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'laqta-1e281.firebaseapp.com',
  databaseURL: FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'laqta-1e281',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'laqta-1e281.appspot.com',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || undefined,
};

const app: FirebaseApp = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const db = getDatabase(app);

export const auth = firebaseConfig.apiKey ? getAuth(app) : null;
if (auth && typeof window !== 'undefined') {
  setPersistence(auth, browserLocalPersistence).catch(() => undefined);
}

export function getTodayDayKey(ts = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export { ref, set, get, push, update, remove, onValue, onChildAdded, runTransaction };

export function getChatId(userIdA: string, userIdB: string): string {
  return [String(userIdA || '').trim(), String(userIdB || '').trim()].sort().join('__');
}

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9._]/g, '');
}

// Firebase RTDB keys forbid '.', '#', '$', '/', '[', ']'
export function encodeUsernameKey(raw: string): string {
  return normalizeUsername(raw).replace(/\./g, ',');
}

export function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) {
    const val = num / 1_000_000;
    return Number.isInteger(val) ? `${val}M` : `${val.toFixed(1)}M`;
  }
  if (num >= 1_000) {
    const val = num / 1_000;
    return Number.isInteger(val) ? `${val}K` : `${val.toFixed(1)}K`;
  }
  return String(num);
}

export const OFFICIAL_IDS = {
  TREASURY: 'official_flosta',
  AGENT: 'official_flosta_agent',
  AI: 'official_flosta_ai',
} as const;

export const OFFICIAL_HANDLES = ['flosta', 'flosta_agent', 'flosta_ai'] as const;

const OFFICIAL_CANONICAL_SET = new Set(
  OFFICIAL_HANDLES.map((h) => h.toLowerCase().replace(/[._]/g, ''))
);

export function isOfficialReservedHandle(raw: string): boolean {
  const clean = normalizeUsername(raw);
  if (!clean) return false;
  if ((OFFICIAL_HANDLES as readonly string[]).includes(clean)) return true;
  const canonical = clean.replace(/[._]/g, '');
  return OFFICIAL_CANONICAL_SET.has(canonical);
}

export function isPrimaryAdminUser(user?: FlostaUser | null): boolean {
  return Boolean(
    user &&
      user.id === OFFICIAL_IDS.TREASURY &&
      user.isOfficial &&
      user.username.toLowerCase() === 'flosta'
  );
}

export const ASSET_IMAGES = {
  FLOSTA_LOGO: '/src/assets/images/flosta_logo_avatar_1796978507762.jpg',
  FLOSTA_AGENT: '/src/assets/images/flosta_agent_avatar_1796978508285.jpg',
  FLOSTA_AI: '/src/assets/images/flosta_ai_avatar_1796978508067.jpg',
  FEED_NIGHT: '/src/assets/images/feed_dubai_night_1796978508497.jpg',
  FEED_COFFEE: '/src/assets/images/feed_arabic_coffee_1796978508441.jpg',
  REEL_DUNES: '/src/assets/images/reel_desert_dunes_1796978510010.jpg',
};

export const BOOSTED_CREATOR_HANDLE = 'dbjshvs';
export const FIRST_REELS_BOOST_LIMIT = 500;
export const MIN_BOOSTED_REEL_LIKES = 18_000;

export const VIRTUAL_FAN_PROFILES: Array<{
  id: string;
  username: string;
  fullName: string;
  bio: string;
  followersCount: number;
  verified?: boolean;
}> = [
  { id: 'fan_acc_1', username: 'sara.ahmad98', fullName: 'سارة الأحمد', bio: 'مصورة وصانعة محتوى ✨', followersCount: 1420 },
  { id: 'fan_acc_2', username: 'khaled_otb', fullName: 'خالد العتيبي', bio: 'عاشق السفر والمونتاج 🎬', followersCount: 2890 },
  { id: 'fan_acc_3', username: 'youssef.shami', fullName: 'يوسف الشامي', bio: 'يوميات وإبداع على فلوستا 🔥', followersCount: 940 },
  { id: 'fan_acc_4', username: 'noor.alhuda', fullName: 'نور الهدى', bio: 'فن وتصوير وأفكار جديدة 🌸', followersCount: 3150, verified: true },
  { id: 'fan_acc_5', username: 'rami_halabi', fullName: 'رامي الحلبي', bio: 'صانع ريلز وموسيقى 🎵', followersCount: 780 },
  { id: 'fan_acc_6', username: 'reem.aldossari', fullName: 'ريم الدوسري', bio: 'أهلاً بكم في عالمي البسيط ✨', followersCount: 1650 },
  { id: 'fan_acc_7', username: 'omar_mansour', fullName: 'عمر المنصور', bio: 'مبدع محتوى تقني ومرئي 📱', followersCount: 4120 },
  { id: 'fan_acc_8', username: 'tala.hassan7', fullName: 'تالا حسن', bio: 'حياة، قهوة، ولحظات جميلة ☕', followersCount: 620 },
  { id: 'fan_acc_9', username: 'ahmad_zhr', fullName: 'أحمد الزهراني', bio: 'متابع لأجمل المبدعين في فلوستا 🙌', followersCount: 1180 },
  { id: 'fan_acc_10', username: 'layan.omari', fullName: 'ليان العمري', bio: 'تصميم وإلهام كل يوم 🎨', followersCount: 2340 },
  { id: 'fan_acc_11', username: 'mazen_khatib', fullName: 'مازن الخطيب', bio: 'تحديات ومقاطع قصيرة ⚡', followersCount: 890 },
  { id: 'fan_acc_12', username: 'jana.saeed', fullName: 'جنى السعيد', bio: 'أشارككم طاقتي الإيجابية 💫', followersCount: 1970 },
  { id: 'fan_acc_13', username: 'faisal_qahtani', fullName: 'فيصل القحطاني', bio: 'دعم المواهب الصاعدة دائماً 👏', followersCount: 3560 },
  { id: 'fan_acc_14', username: 'dana.nasser', fullName: 'دانا ناصر', bio: 'ذوق وإبداع في كل لقطة 🌟', followersCount: 1290 },
  { id: 'fan_acc_15', username: 'kareem.masri', fullName: 'كريم المصري', bio: 'صوت وصورة بجودة عالية 🎥', followersCount: 2740 },
  { id: 'fan_acc_16', username: 'malak_salem', fullName: 'ملاك السالم', bio: 'ابتسم فالحياة أجمل هنا ❤️', followersCount: 840 },
  { id: 'fan_acc_17', username: 'zaid.baghdadi', fullName: 'زيد البغدادي', bio: 'نشر الفرح والتشجيع للجميع 🚀', followersCount: 1530 },
  { id: 'fan_acc_18', username: 'shahad_harbi', fullName: 'شهد الحربي', bio: 'أحب المحتوى الراقي والملهم ✨', followersCount: 2110 },
];

const CREATOR_REEL_COMMENTS = [
  'ما شاء الله مبدع والله، استمر بهالمستوى العالي! 🔥👏',
  'أجمل ريلز شفته اليوم بدون مبالغة ❤️✨',
  'تستاهل ملايين اللايكات والمشاهدات 🚀🙌',
  'فنان بمعنى الكلمة، بانتظار المقطع الجاي 😍',
  'المونتاج والتصوير رهيب جداً 🔥🔥',
  'استمر يا بطل محتواك يفتح النفس 👏🌟',
  'حبيت الفكرة جداً، برافو عليك 🙌✨',
  'كل التوفيق إلك يا مبدع 💫❤️',
  'لقطة احترافية وتستحق كل الدعم والتشجيع 🔥',
  'الله يعطيك العافية شغل مرتب وفخم جداً 👌',
  'من أقوى الحسابات الصاعدة في فلوستا حالياً 🚀✨',
  'أبدعت والله، دائماً مقاطعك مميزة وملهمة 😍👏',
  'تفاعل مستحق من القلب، واصل ولا تتوقف ❤️🔥',
  'ذوق رفيع واختيار موفق للمحتوى 🌟',
  'حفظت المقطع بالمفضلة من جماله 😍🙌',
  'محتوى راقي ويستاهل الانتشار السريع 🔥✨',
  'كل مقطع أحلى من اللي قبله، استمر! 👏❤️',
  'طاقة إيجابية جميلة جداً في هذا الفيديو 💫🌸',
  'تحية كبيرة لك على هذا الإبداع المتواصل 🙌🔥',
  'واضح التعب والاحترافية، بالتوفيق الدائم 🚀👏',
  'فخم بمعنى الكلمة! ننتظر جديدك يومياً ✨😍',
  'ممتع جداً ومشجع، كفو عليك والله 🔥👌',
  'أحلى لايك ومتابعة لأجمل مبدع في فلوستا ❤️🌟',
  'جمال الفكرة والتنفيذ يبهر الجميع 👏✨',
];

export function buildCreatorReelEngagement(reelOrdinal: number, baseTime = Date.now()): {
  likes: Record<string, boolean>;
  baseLikesCount: number;
  viewsCount: number;
  sharesCount: number;
  comments: Record<string, import('../types').PostComment>;
  autoBoosted: true;
} {
  const seed = Math.max(1, reelOrdinal);
  const baseLikesCount = 18_250 + ((seed * 1_733) % 24_650);
  const viewsCount = baseLikesCount * 4 + 3_500 + ((seed * 917) % 12_000);
  const sharesCount = 240 + ((seed * 79) % 860);

  const likes: Record<string, boolean> = {
    [OFFICIAL_IDS.TREASURY]: true,
    [OFFICIAL_IDS.AI]: true,
  };

  const fanCountForComments = 5 + (seed % 4); // 5 to 8 encouraging comments per reel
  const comments: Record<string, import('../types').PostComment> = {};
  const fanTotal = VIRTUAL_FAN_PROFILES.length;
  const msgTotal = CREATOR_REEL_COMMENTS.length;

  for (let i = 0; i < fanCountForComments; i += 1) {
    const fan = VIRTUAL_FAN_PROFILES[(seed * 5 + i * 3) % fanTotal];
    const fanLiker = VIRTUAL_FAN_PROFILES[(seed * 7 + i * 2 + 1) % fanTotal];
    const commentText = CREATOR_REEL_COMMENTS[(seed * 3 + i * 5) % msgTotal];
    const commentId = `c_fan_${baseTime}_${seed}_${i + 1}`;
    comments[commentId] = {
      id: commentId,
      userId: fan.id,
      text: commentText,
      likes: {
        [fanLiker.id]: true,
        ...(i % 2 === 0 ? { [OFFICIAL_IDS.TREASURY]: true } : {}),
      },
      createdAt: baseTime + (i + 1) * 42_000 + ((seed * 1300) % 19_000),
    };
  }

  return {
    likes,
    baseLikesCount,
    viewsCount,
    sharesCount,
    comments,
    autoBoosted: true,
  };
}

export function buildDefaultSeedSnapshot(baseNow = Date.now(), officialPasswordHash = ''): {
  users: Record<string, FlostaUser>;
  posts: Record<string, PostItem>;
  stories: Record<string, StoryItem>;
} {
  const officialUsers: Record<string, FlostaUser> = {
    [OFFICIAL_IDS.TREASURY]: {
      id: OFFICIAL_IDS.TREASURY,
      username: 'flosta',
      fullName: 'فلوستا الرسمي',
      bio: 'الحساب الرسمي لمنصة فلوستا · الخزينة الرئيسية واستقبال البلاغات',
      avatar: ASSET_IMAGES.FLOSTA_LOGO,
      passwordHash: officialPasswordHash,
      verified: true,
      isOfficial: true,
      officialRole: 'treasury',
      followersCount: 1_000_000,
      followingIds: {},
      followerIds: {},
      points: 0,
      coins: 500_000,
      usdBalance: 0,
      createdAt: baseNow - 86_400_000 * 30,
    },
    [OFFICIAL_IDS.AGENT]: {
      id: OFFICIAL_IDS.AGENT,
      username: 'flosta_agent',
      fullName: 'وكيل فلوستا المالي',
      bio: 'الوكيل المالي المعتمد لسحب الأرباح · شام كاش، سيريتل، MTN، الهرم، USDT',
      avatar: ASSET_IMAGES.FLOSTA_AGENT,
      passwordHash: officialPasswordHash,
      verified: true,
      isOfficial: true,
      officialRole: 'agent',
      followersCount: 100_000,
      followingIds: {},
      followerIds: {},
      points: 0,
      coins: 0,
      usdBalance: 0,
      createdAt: baseNow - 86_400_000 * 28,
    },
    [OFFICIAL_IDS.AI]: {
      id: OFFICIAL_IDS.AI,
      username: 'flosta_ai',
      fullName: 'Flosta AI',
      bio: 'مساعدك الذكي المرح في فلوستا · دردشة عربية وتصميم صور بالذكاء الاصطناعي',
      avatar: ASSET_IMAGES.FLOSTA_AI,
      passwordHash: officialPasswordHash,
      verified: true,
      isOfficial: true,
      officialRole: 'ai',
      followersCount: 500_000,
      followingIds: {},
      followerIds: {},
      points: 0,
      coins: 0,
      usdBalance: 0,
      createdAt: baseNow - 86_400_000 * 25,
    },
  };

  const fanUsers: Record<string, FlostaUser> = {};
  VIRTUAL_FAN_PROFILES.forEach((fan, idx) => {
    fanUsers[fan.id] = {
      id: fan.id,
      username: fan.username,
      fullName: fan.fullName,
      bio: fan.bio,
      avatar: '',
      passwordHash: '',
      verified: Boolean(fan.verified),
      isVirtualFan: true,
      followersCount: fan.followersCount,
      followingIds: { [OFFICIAL_IDS.TREASURY]: true },
      followerIds: {},
      points: 0,
      coins: 0,
      usdBalance: 0,
      createdAt: baseNow - 86_400_000 * (20 - (idx % 14)),
    };
  });

  const reelBoost = buildCreatorReelEngagement(1, baseNow - 4_200_000);
  const posts: Record<string, PostItem> = {
    seed_post_1: {
      id: 'seed_post_1',
      userId: OFFICIAL_IDS.TREASURY,
      type: 'post',
      mediaUrl: ASSET_IMAGES.FEED_NIGHT,
      mediaType: 'image',
      caption: 'أهلاً بكم في فلوستا — عالمكم الجديد للتصوير والريلز والبث المباشر والمكافآت الفورية.',
      likes: { [OFFICIAL_IDS.AI]: true, [OFFICIAL_IDS.AGENT]: true },
      comments: {
        seed_c1: {
          id: 'seed_c1',
          userId: OFFICIAL_IDS.AI,
          text: 'نورتوا فلوستا! جاهز لتصميم صوركم والإجابة عن أفكاركم في أي وقت.',
          createdAt: baseNow - 3_600_000,
        },
      },
      sharesCount: 42,
      createdAt: baseNow - 7_200_000,
    },
    seed_post_2: {
      id: 'seed_post_2',
      userId: OFFICIAL_IDS.AI,
      type: 'post',
      mediaUrl: ASSET_IMAGES.FEED_COFFEE,
      mediaType: 'image',
      caption: 'صباح الإبداع والقهوة المختصة. أرسل لي أي فكرة في الخاص وسأصمم لك لوحتك فوراً.',
      likes: { [OFFICIAL_IDS.TREASURY]: true },
      comments: {},
      sharesCount: 19,
      createdAt: baseNow - 5_400_000,
    },
    seed_reel_1: {
      id: 'seed_reel_1',
      userId: OFFICIAL_IDS.TREASURY,
      type: 'reel',
      mediaUrl: 'https://res.cloudinary.com/demo/video/upload/f_mp4,q_auto/sea_turtle.mp4',
      mediaType: 'video',
      caption: 'لحظات استكشاف أعماق البحر وسحر الطبيعة مع فلوستا 🌊 شاركونا مقاطعكم الحقيقية!',
      likes: reelBoost.likes,
      baseLikesCount: reelBoost.baseLikesCount,
      viewsCount: reelBoost.viewsCount,
      comments: reelBoost.comments,
      sharesCount: reelBoost.sharesCount,
      autoBoosted: true,
      createdAt: baseNow - 4_200_000,
    },
    seed_reel_2: {
      id: 'seed_reel_2',
      userId: OFFICIAL_IDS.AGENT,
      type: 'reel',
      mediaUrl: 'https://res.cloudinary.com/demo/video/upload/f_mp4,q_auto/elephants.mp4',
      mediaType: 'video',
      caption: 'عالم الحياة البرية وروعة الطبيعة 🐘 ريلز فلوستا الحصرية',
      likes: { [OFFICIAL_IDS.AGENT]: true },
      baseLikesCount: 1840,
      viewsCount: 8900,
      sharesCount: 92,
      createdAt: baseNow - 8_400_000,
    },
    seed_reel_3: {
      id: 'seed_reel_3',
      userId: OFFICIAL_IDS.AI,
      type: 'reel',
      mediaUrl: 'https://res.cloudinary.com/demo/video/upload/f_mp4,q_auto/dog.mp4',
      mediaType: 'video',
      caption: 'لحظات النشاط والمرح 🐕 شاركنا يومياتك وأجمل مقاطعك في فلوستا',
      likes: { [OFFICIAL_IDS.TREASURY]: true },
      baseLikesCount: 2420,
      viewsCount: 14200,
      sharesCount: 185,
      createdAt: baseNow - 12_600_000,
    },
  };

  const stories: Record<string, StoryItem> = {
    seed_story_1: {
      id: 'seed_story_1',
      userId: OFFICIAL_IDS.TREASURY,
      mediaUrl: ASSET_IMAGES.REEL_DUNES,
      mediaType: 'image',
      caption: 'مرحباً بكم في قصص فلوستا 24 ساعة',
      createdAt: baseNow - 1_800_000,
      expiresAt: baseNow + 86_400_000,
    },
    seed_story_2: {
      id: 'seed_story_2',
      userId: OFFICIAL_IDS.AI,
      mediaUrl: ASSET_IMAGES.FEED_COFFEE,
      mediaType: 'image',
      caption: 'اسأل Flosta AI عن أي تصميم',
      createdAt: baseNow - 1_200_000,
      expiresAt: baseNow + 86_400_000,
    },
  };

  return {
    users: { ...officialUsers, ...fanUsers },
    posts,
    stories,
  };
}

let seededOnce = false;

export async function seedOfficialAccountsAndContent(): Promise<void> {
  if (seededOnce) return;
  seededOnce = true;

  try {
    let officialPasswordHash = '';
    try {
      const hashRes = await fetch('/api/auth/official-hash');
      if (hashRes.ok) {
        const hashJson = (await hashRes.json()) as { configured?: boolean; passwordHash?: string | null };
        if (hashJson.configured && hashJson.passwordHash) {
          officialPasswordHash = hashJson.passwordHash;
        }
      }
    } catch {
      // Server hash endpoint optional during early boot
    }

    const now = Date.now();
    const seedSnapshot = buildDefaultSeedSnapshot(now, officialPasswordHash);
    const officialUsers: Record<string, FlostaUser> = {
      [OFFICIAL_IDS.TREASURY]: seedSnapshot.users[OFFICIAL_IDS.TREASURY],
      [OFFICIAL_IDS.AGENT]: seedSnapshot.users[OFFICIAL_IDS.AGENT],
      [OFFICIAL_IDS.AI]: seedSnapshot.users[OFFICIAL_IDS.AI],
    };

    const existingUsersSnap = await get(ref(db, 'users'));
    const existingUsers = existingUsersSnap.val() || {};

    const updates: Record<string, unknown> = {};
    for (const [id, userObj] of Object.entries(officialUsers)) {
      const safeHandleKey = encodeUsernameKey(userObj.username);
      if (!existingUsers[id]) {
        updates[`users/${id}`] = userObj;
        updates[`usernames/${safeHandleKey}`] = id;
      } else {
        // Pin & protect official identity fields against external tampering
        updates[`users/${id}/id`] = id;
        updates[`users/${id}/username`] = userObj.username;
        updates[`users/${id}/fullName`] = userObj.fullName;
        updates[`users/${id}/bio`] = userObj.bio;
        updates[`users/${id}/avatar`] = userObj.avatar;
        updates[`users/${id}/verified`] = true;
        updates[`users/${id}/isOfficial`] = true;
        updates[`users/${id}/officialRole`] = userObj.officialRole;
        if (officialPasswordHash.includes(':')) {
          updates[`users/${id}/passwordHash`] = officialPasswordHash;
        }
        if ((existingUsers[id].followersCount || 0) < userObj.followersCount) {
          updates[`users/${id}/followersCount`] = userObj.followersCount;
        }
        updates[`usernames/${safeHandleKey}`] = id;
      }
    }

    // Seed lightweight virtual encouraging fan accounts (for realistic community comments)
    VIRTUAL_FAN_PROFILES.forEach((fan, idx) => {
      if (!existingUsers[fan.id]) {
        updates[`users/${fan.id}`] = {
          id: fan.id,
          username: fan.username,
          fullName: fan.fullName,
          bio: fan.bio,
          avatar: '',
          passwordHash: '',
          verified: Boolean(fan.verified),
          isVirtualFan: true,
          followersCount: fan.followersCount,
          followingIds: { [OFFICIAL_IDS.TREASURY]: true },
          followerIds: {},
          points: 0,
          coins: 0,
          usdBalance: 0,
          createdAt: now - 86_400_000 * (20 - (idx % 14)),
        } as FlostaUser;
        updates[`usernames/${encodeUsernameKey(fan.username)}`] = fan.id;
      }
    });

    const postsSnap = await get(ref(db, 'posts'));
    if (!postsSnap.exists()) {
      updates['posts'] = seedSnapshot.posts;
    }

    const storiesSnap = await get(ref(db, 'stories'));
    if (!storiesSnap.exists()) {
      updates['stories'] = seedSnapshot.stories;
    }

    // Ensure @dbjshvs has at least 1,000 followers
    const boostedSnap = await get(ref(db, `usernames/${encodeUsernameKey(BOOSTED_CREATOR_HANDLE)}`));
    if (boostedSnap.exists()) {
      const boostedUid = String(boostedSnap.val() || '');
      const boostedUser = existingUsers[boostedUid] as FlostaUser | undefined;
      if (boostedUid && boostedUser && !boostedUser.initialFollowersBoosted) {
        if ((boostedUser.followersCount || 0) < 1000) {
          updates[`users/${boostedUid}/followersCount`] = 1000;
        }
        updates[`users/${boostedUid}/initialFollowersBoosted`] = true;
      }
    }

    if (Object.keys(updates).length > 0) {
      await update(ref(db), updates);
    }
  } catch (err) {
    console.error('Error seeding official accounts:', err);
  }
}

let swRegistration: ServiceWorkerRegistration | null = null;
let messagingInstance: Messaging | null = null;

export async function registerMessagingServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (swRegistration) return swRegistration;
  try {
    swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    return swRegistration;
  } catch (err) {
    console.warn('Service worker registration skipped:', err);
    return null;
  }
}

export async function requestPushNotificationsSetup(
  userId: string,
  onForegroundMessage: (payload: { title: string; body: string; data?: Record<string, string> }) => void
): Promise<{ granted: boolean; fcmToken?: string }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { granted: false };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  const reg = await registerMessagingServiceWorker();
  let fcmToken: string | undefined;

  try {
    const supported = await isSupported();
    const hasFullWebConfig = Boolean(
      firebaseConfig.apiKey && firebaseConfig.appId && firebaseConfig.messagingSenderId
    );

    if (supported && hasFullWebConfig && permission === 'granted') {
      messagingInstance = getMessaging(app);
      const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
      if (vapidKey && reg) {
        fcmToken = await getToken(messagingInstance, {
          vapidKey,
          serviceWorkerRegistration: reg,
        });
      }
      onMessage(messagingInstance, (payload) => {
        onForegroundMessage({
          title: payload.notification?.title || 'فلوستا',
          body: payload.notification?.body || '',
          data: payload.data as Record<string, string> | undefined,
        });
      });
    }
  } catch (err) {
    console.warn('FCM token initialization note:', err);
  }

  if (userId) {
    const patch: Record<string, unknown> = {
      pushEnabled: permission === 'granted',
    };
    if (fcmToken) {
      patch.fcmToken = fcmToken;
    }
    await update(ref(db, `users/${userId}`), patch);
  }

  return { granted: permission === 'granted', fcmToken };
}
