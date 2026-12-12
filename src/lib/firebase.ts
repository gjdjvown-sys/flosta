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

export { ref, set, get, push, update, remove, onValue, onChildAdded, runTransaction };

export function getChatId(userIdA: string, userIdB: string): string {
  return [userIdA, userIdB].sort().join('__');
}

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9._]/g, '');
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

const CREATOR_REEL_COMMENTS = [
  'محتوى رهيب ومميز جداً 🔥👏',
  'أبدعت والله، استمر بهالمستوى العالي! ✨',
  'لقطة احترافية وتستحق التفاعل ❤️🔥',
  'ما شاء الله فخم ومرتب جداً 🙌',
  'من أقوى مقاطع الريلز اليوم في فلوستا 🚀',
  'جمال الفكرة والتنفيذ، بانتظار القادم! 🌟',
  'تصوير راقي جداً وممتع للمشاهدة 😍',
  'تستاهل كل الدعم واللايكات 👏🔥',
];

export function buildCreatorReelEngagement(reelOrdinal: number, baseTime = Date.now()): {
  likes: Record<string, boolean>;
  viewsCount: number;
  sharesCount: number;
  comments: Record<string, import('../types').PostComment>;
  autoBoosted: true;
} {
  const seed = Math.max(1, reelOrdinal);
  const likeTotal = 195 + ((seed * 73) % 345);
  const viewsCount = likeTotal * 7 + 320 + ((seed * 197) % 950);
  const sharesCount = 16 + ((seed * 11) % 48);

  const likes: Record<string, boolean> = {};
  for (let i = 1; i <= likeTotal; i += 1) {
    likes[`fan_flosta_${i}`] = true;
  }
  likes[OFFICIAL_IDS.TREASURY] = true;
  likes[OFFICIAL_IDS.AI] = true;

  const c1Id = `c_boost_${baseTime}_1`;
  const c2Id = `c_boost_${baseTime}_2`;
  const text1 = CREATOR_REEL_COMMENTS[(seed - 1) % CREATOR_REEL_COMMENTS.length];
  const text2 = CREATOR_REEL_COMMENTS[(seed + 3) % CREATOR_REEL_COMMENTS.length];

  const comments: Record<string, import('../types').PostComment> = {
    [c1Id]: {
      id: c1Id,
      userId: OFFICIAL_IDS.AI,
      text: text1,
      likes: { [OFFICIAL_IDS.TREASURY]: true },
      createdAt: baseTime + 1000,
    },
    [c2Id]: {
      id: c2Id,
      userId: OFFICIAL_IDS.TREASURY,
      text: text2,
      likes: { [OFFICIAL_IDS.AI]: true },
      createdAt: baseTime + 2000,
    },
  };

  return {
    likes,
    viewsCount,
    sharesCount,
    comments,
    autoBoosted: true,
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
        createdAt: now - 86_400_000 * 30,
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
        createdAt: now - 86_400_000 * 28,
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
        createdAt: now - 86_400_000 * 25,
      },
    };

    const existingUsersSnap = await get(ref(db, 'users'));
    const existingUsers = existingUsersSnap.val() || {};

    const updates: Record<string, unknown> = {};
    for (const [id, userObj] of Object.entries(officialUsers)) {
      if (!existingUsers[id]) {
        updates[`users/${id}`] = userObj;
        updates[`usernames/${userObj.username}`] = id;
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
        updates[`usernames/${userObj.username}`] = id;
      }
    }

    const postsSnap = await get(ref(db, 'posts'));
    if (!postsSnap.exists()) {
      const samplePosts: Record<string, PostItem> = {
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
              createdAt: now - 3_600_000,
            },
          },
          sharesCount: 42,
          createdAt: now - 7_200_000,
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
          createdAt: now - 5_400_000,
        },
        seed_reel_1: {
          id: 'seed_reel_1',
          userId: OFFICIAL_IDS.TREASURY,
          type: 'reel',
          mediaUrl: ASSET_IMAGES.REEL_DUNES,
          mediaType: 'image',
          caption: 'لحظات الغروب الذهبي على الكثبان الرملية — شاركونا أجمل مقاطعكم في ريلز فلوستا.',
          likes: { [OFFICIAL_IDS.AI]: true, [OFFICIAL_IDS.AGENT]: true },
          comments: {},
          sharesCount: 84,
          createdAt: now - 4_200_000,
        },
      };
      updates['posts'] = samplePosts;
    }

    const storiesSnap = await get(ref(db, 'stories'));
    if (!storiesSnap.exists()) {
      const sampleStories: Record<string, StoryItem> = {
        seed_story_1: {
          id: 'seed_story_1',
          userId: OFFICIAL_IDS.TREASURY,
          mediaUrl: ASSET_IMAGES.REEL_DUNES,
          mediaType: 'image',
          caption: 'مرحباً بكم في قصص فلوستا 24 ساعة',
          createdAt: now - 1_800_000,
          expiresAt: now + 86_400_000,
        },
        seed_story_2: {
          id: 'seed_story_2',
          userId: OFFICIAL_IDS.AI,
          mediaUrl: ASSET_IMAGES.FEED_COFFEE,
          mediaType: 'image',
          caption: 'اسأل Flosta AI عن أي تصميم',
          createdAt: now - 1_200_000,
          expiresAt: now + 86_400_000,
        },
      };
      updates['stories'] = sampleStories;
    }

    // Ensure @dbjshvs has at least 1,000 followers
    const boostedSnap = await get(ref(db, `usernames/${BOOSTED_CREATOR_HANDLE}`));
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
