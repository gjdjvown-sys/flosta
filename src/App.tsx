import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AdminRoomModal } from './components/AdminRoomModal';
import { AuthScreen } from './components/AuthScreen';
import { Avatar, UserNameBadge } from './components/Avatar';
import { CallModal } from './components/CallModal';
import { ChatView, RawChatThread } from './components/ChatView';
import { CommentsSheet } from './components/CommentsSheet';
import { CreateModal, SharedQaDraft, StartBackgroundUploadPayload } from './components/CreateModal';
import {
  BellIcon,
  CloseIcon,
  CreateIcon,
  DownloadIcon,
  FlostaAppIcon,
  FlostaBrandMark,
  GlobeIcon,
  HomeIcon,
  LiveRadioIcon,
  MessengerIcon,
  MoonIcon,
  ReelsIcon,
  SearchIcon,
  SparkIcon,
  SunIcon,
  WalletIcon,
} from './components/Icons';
import { LiveStreamModal } from './components/LiveStreamModal';
import { NotificationsModal } from './components/NotificationsModal';
import { PostCard } from './components/PostCard';
import { ProfileView } from './components/ProfileView';
import { PullToRefreshIndicator, usePullToRefresh } from './components/PullToRefresh';
import { ReelsView } from './components/ReelsView';
import { ReportModal, ReportTarget } from './components/ReportModal';
import { RepostModal } from './components/RepostModal';
import { extractMentionedUsers } from './components/RichMentionText';
import { SearchView } from './components/SearchView';
import { StoryViewer } from './components/StoryViewer';
import { SupportModal } from './components/SupportModal';
import { WalletModal } from './components/WalletModal';
import { AI_REEL_CREATORS, getAiComedyReelsCatalog } from './lib/aiReelsCatalog';
import { ensureRuntimeCanvasIconsLinked } from './lib/appIconGenerator';
import { setAuthSessionToken } from './lib/authSession';
import { useBackHandler } from './lib/backStack';
import {
  applyCloudinaryVideoTrim,
  uploadDataUrlToCloudinary,
  uploadToCloudinary,
} from './lib/cloudinary';
import { DAILY_REELS_REWARD_POINTS, DAILY_REELS_TARGET } from './lib/constants';
import {
  buildCreatorReelEngagement,
  buildDefaultSeedSnapshot,
  db,
  FIRST_REELS_BOOST_LIMIT,
  get,
  getChatId,
  getTodayDayKey,
  isPrimaryAdminUser,
  MIN_BOOSTED_REEL_LIKES,
  OFFICIAL_IDS,
  onValue,
  push,
  ref,
  registerMessagingServiceWorker,
  remove,
  requestPushNotificationsSetup,
  runTransaction,
  seedOfficialAccountsAndContent,
  set,
  update,
} from './lib/firebase';
import { useAppPreferences } from './lib/preferences';
import { downloadReelWithFlostaWatermark } from './lib/reelDownloader';
import { sanitizeMediaUrl } from './lib/urlSafety';
import {
  notifyFollowersOfLive,
  playNotificationChime,
  sendPushNotification,
  triggerSystemBrowserNotification,
} from './services/notifications';
import {
  AiReelPayload,
  BackgroundUploadJob,
  CallLogItem,
  CallSession,
  ChatMessage,
  CommentReactionKey,
  FlostaUser,
  GroupChat,
  LiveBattleInvite,
  LiveStream,
  NavTab,
  PostComment,
  PostItem,
  PushNotificationItem,
  ReelSoundTrack,
  SavedSession,
  StoryItem,
} from './types';

const SAVED_ACCOUNTS_KEY = 'flosta_saved_accounts_v1';
const ACTIVE_UID_KEY = 'flosta_active_uid_v1';
const FEED_CACHE_KEY = 'flosta_feed_cache_v1';
const MAX_CACHED_POSTS = 24;
const INITIAL_FEED_BATCH = 12;

interface WarmFeedCache {
  savedAt: number;
  users: Record<string, FlostaUser>;
  posts: PostItem[];
  stories: StoryItem[];
}

function sanitizeUserForCache(user: FlostaUser): FlostaUser {
  const { passwordHash: _ph, fcmToken: _fcm, email: _em, phone: _pn, ...safeUser } = user;
  return {
    ...safeUser,
    passwordHash: '',
  };
}

function normalizePostsList(raw: unknown): PostItem[] {
  if (!raw || typeof raw !== 'object') return [];
  const entries: Array<[string, unknown]> = Array.isArray(raw)
    ? raw.map((item, idx) => [String((item as Partial<PostItem> | null)?.id || idx), item])
    : Object.entries(raw as Record<string, unknown>);

  const result: PostItem[] = [];
  for (const [key, item] of entries) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<PostItem>;
    const id = typeof p.id === 'string' && p.id ? p.id : key;
    if (!id || typeof p.userId !== 'string' || !p.userId) continue;
    result.push({
      ...p,
      id,
      userId: p.userId,
      type: p.type === 'reel' ? 'reel' : 'post',
      mediaUrl: typeof p.mediaUrl === 'string' ? p.mediaUrl : '',
      mediaType:
        p.mediaType === 'video' || p.mediaType === 'ai_reel' ? p.mediaType : 'image',
      caption: typeof p.caption === 'string' ? p.caption : '',
      likes: p.likes && typeof p.likes === 'object' ? p.likes : {},
      sharesCount: typeof p.sharesCount === 'number' ? p.sharesCount : 0,
      createdAt: typeof p.createdAt === 'number' ? p.createdAt : 0,
    } as PostItem);
  }
  return result.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function normalizeStoriesList(raw: unknown, now = Date.now()): StoryItem[] {
  if (!raw || typeof raw !== 'object') return [];
  const entries: Array<[string, unknown]> = Array.isArray(raw)
    ? raw.map((item, idx) => [String((item as Partial<StoryItem> | null)?.id || idx), item])
    : Object.entries(raw as Record<string, unknown>);

  const result: StoryItem[] = [];
  for (const [key, item] of entries) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<StoryItem>;
    const id = typeof s.id === 'string' && s.id ? s.id : key;
    if (!id || typeof s.userId !== 'string' || !s.userId) continue;
    if (typeof s.expiresAt === 'number' && s.expiresAt <= now) continue;
    result.push({
      ...s,
      id,
      userId: s.userId,
      mediaUrl: typeof s.mediaUrl === 'string' ? s.mediaUrl : '',
      mediaType:
        s.mediaType === 'video' || s.mediaType === 'text' ? s.mediaType : 'image',
      createdAt: typeof s.createdAt === 'number' ? s.createdAt : 0,
      expiresAt: typeof s.expiresAt === 'number' ? s.expiresAt : now + 60_000,
    } as StoryItem);
  }
  return result.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function readFeedCache(): WarmFeedCache | null {
  try {
    const raw = localStorage.getItem(FEED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WarmFeedCache>;
    if (!parsed || typeof parsed !== 'object') return null;
    const now = Date.now();
    const users = parsed.users && typeof parsed.users === 'object' ? parsed.users : {};
    const posts = normalizePostsList(parsed.posts);
    const stories = normalizeStoriesList(parsed.stories, now);
    if (posts.length === 0 && Object.keys(users).length === 0) return null;
    return {
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : now,
      users,
      posts,
      stories,
    };
  } catch {
    return null;
  }
}

function normalizeUsersMap(raw: Record<string, FlostaUser>): Record<string, FlostaUser> {
  const normalized: Record<string, FlostaUser> = {};
  Object.entries(raw || {}).forEach(([uid, u]) => {
    if (u && typeof u === 'object') {
      normalized[uid] = {
        ...u,
        id: u.id || uid,
        username: u.username || uid,
        fullName: u.fullName || u.username || uid,
        avatar: u.avatar || '',
      };
    }
  });
  return normalized;
}

function getInitialBootData(): {
  users: Record<string, FlostaUser>;
  posts: PostItem[];
  stories: StoryItem[];
} {
  const seed = buildDefaultSeedSnapshot();
  const seedPosts = normalizePostsList(seed.posts);
  const seedStories = normalizeStoriesList(seed.stories);
  const cached = readFeedCache();
  if (!cached) {
    return {
      users: normalizeUsersMap(seed.users),
      posts: seedPosts,
      stories: seedStories,
    };
  }
  return {
    users: normalizeUsersMap({ ...seed.users, ...cached.users }),
    posts: cached.posts.length > 0 ? cached.posts : seedPosts,
    stories: cached.stories.length > 0 ? cached.stories : seedStories,
  };
}

const INITIAL_BOOT_DATA = getInitialBootData();

function buildSavedSessionFallback(acc: SavedSession): FlostaUser {
  return {
    id: acc.id,
    username: acc.username,
    fullName: acc.fullName,
    bio: '',
    avatar: acc.avatar,
    passwordHash: '',
    verified: acc.verified,
    followersCount: 0,
    followingIds: {},
    followerIds: {},
    points: 0,
    coins: 0,
    usdBalance: 0,
    createdAt: Date.now(),
  };
}

function readStoredSavedAccounts(): SavedSession[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    return raw ? (JSON.parse(raw) as SavedSession[]) : [];
  } catch {
    return [];
  }
}

function canViewUserContent(
  viewer: FlostaUser | null,
  target: FlostaUser | undefined
): boolean {
  if (!target) return false;
  if (target.isPrivate !== true) return true;
  if (!viewer) return false;
  if (target.id === viewer.id) return true;
  return Boolean(viewer.followingIds?.[target.id] || target.followerIds?.[viewer.id]);
}

export default function App() {
  const { isDark, toggleTheme, lang, toggleLang, tr } = useAppPreferences();
  const [savedAccounts, setSavedAccounts] = useState<SavedSession[]>(readStoredSavedAccounts);
  const [activeUid, setActiveUid] = useState<string | null>(() => {
    try {
      const storedUid = localStorage.getItem(ACTIVE_UID_KEY);
      if (!storedUid) return null;
      const list = readStoredSavedAccounts();
      const matched = list.find((a) => a.id === storedUid);
      if (matched?.sessionToken) {
        setAuthSessionToken(matched.sessionToken);
      }
      return storedUid;
    } catch {
      return null;
    }
  });
  const [sessionUserFallback, setSessionUserFallback] = useState<FlostaUser | null>(() => {
    try {
      const storedUid = localStorage.getItem(ACTIVE_UID_KEY);
      if (!storedUid) return null;
      const matched = readStoredSavedAccounts().find((a) => a.id === storedUid);
      return matched ? buildSavedSessionFallback(matched) : null;
    } catch {
      return null;
    }
  });
  const [booting, setBooting] = useState(() => {
    try {
      const storedUid = localStorage.getItem(ACTIVE_UID_KEY);
      if (!storedUid) return false;
      const hasFallback = readStoredSavedAccounts().some((a) => a.id === storedUid);
      return !(hasFallback || Boolean(INITIAL_BOOT_DATA.users[storedUid]));
    } catch {
      return false;
    }
  });
  const [introSplashPhase, setIntroSplashPhase] = useState<'in' | 'out' | 'done'>('in');
  const [switchPrefillIdentifier, setSwitchPrefillIdentifier] = useState('');

  useEffect(() => {
    if (booting) return;
    const tOut = window.setTimeout(() => setIntroSplashPhase('out'), 360);
    const tDone = window.setTimeout(() => setIntroSplashPhase('done'), 600);
    return () => {
      window.clearTimeout(tOut);
      window.clearTimeout(tDone);
    };
  }, [booting]);

  // Cloud synchronized RTDB collections (pre-populated synchronously from warm cache / starter snapshot)
  const [usersMap, setUsersMap] = useState<Record<string, FlostaUser>>(() => INITIAL_BOOT_DATA.users);
  const [posts, setPosts] = useState<PostItem[]>(() => INITIAL_BOOT_DATA.posts);
  const [stories, setStories] = useState<StoryItem[]>(() => INITIAL_BOOT_DATA.stories);
  const [liveStreams, setLiveStreams] = useState<LiveStream[]>([]);
  const [homeRefreshing, setHomeRefreshing] = useState(false);
  const lastHomeTapAtRef = useRef(0);
  const homeRefreshingRef = useRef(false);
  const lastHomeSmartRefreshAtRef = useRef(0);
  const [notifications, setNotifications] = useState<PushNotificationItem[]>([]);
  const [chatsSummaryMap, setChatsSummaryMap] = useState<
    Record<
      string,
      {
        messages?: Record<string, ChatMessage>;
        lastReadAt?: Record<string, number>;
        mutedBy?: Record<string, boolean>;
        acceptedBy?: Record<string, boolean>;
      }
    >
  >({});
  const [groupsSummaryMap, setGroupsSummaryMap] = useState<Record<string, GroupChat>>({});
  const [callLogs, setCallLogs] = useState<CallLogItem[]>([]);
  const [feedRenderLimit, setFeedRenderLimit] = useState(INITIAL_FEED_BATCH);

  // Navigation & overlays
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [viewedProfileId, setViewedProfileId] = useState<string | null>(null);
  const [navTrail, setNavTrail] = useState<Array<{ tab: NavTab; viewedProfileId: string | null }>>([]);
  const [reelsBackRefreshed, setReelsBackRefreshed] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createInitialKind, setCreateInitialKind] = useState<'post' | 'reel' | 'story'>('post');
  const [sharedQaDraft, setSharedQaDraft] = useState<SharedQaDraft | null>(null);
  const [initialSoundDraft, setInitialSoundDraft] = useState<ReelSoundTrack | null>(null);
  const [initialStoryFile, setInitialStoryFile] = useState<File | null>(null);
  const storyQuickInputRef = useRef<HTMLInputElement | null>(null);
  const createQuickInputRef = useRef<HTMLInputElement | null>(null);
  const createQuickKindRef = useRef<'post' | 'reel' | null>(null);
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatPartnerId, setChatPartnerId] = useState<string | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [adminRoomOpen, setAdminRoomOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [reportDecisionModal, setReportDecisionModal] = useState<{
    title: string;
    message: string;
    decision?: 'accepted' | 'rejected';
  } | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);

  // Interactive media modals
  const [commentsPostId, setCommentsPostId] = useState<string | null>(null);
  const [storyViewerState, setStoryViewerState] = useState<{
    groups: StoryItem[][];
    initialGroupIndex: number;
    initialStoryId?: string;
  } | null>(null);
  const [activeLive, setActiveLive] = useState<LiveStream | null>(null);
  const [preacquiredLiveStream, setPreacquiredLiveStream] = useState<MediaStream | null>(null);
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);
  const [incomingBattleInvite, setIncomingBattleInvite] = useState<LiveBattleInvite | null>(null);
  const [sharePostTarget, setSharePostTarget] = useState<{
    postId?: string;
    authorId?: string;
    authorName?: string;
    authorUsername?: string;
    type: 'post' | 'reel' | 'live';
    mediaType?: 'image' | 'video' | 'ai_reel';
    mediaUrl?: string;
    title: string;
    text: string;
  } | null>(null);
  const [shareNote, setShareNote] = useState('');
  const [shareSearch, setShareSearch] = useState('');
  const [sentShareIds, setSentShareIds] = useState<Record<string, boolean>>({});
  const [reelDownloadState, setReelDownloadState] = useState<{
    active: boolean;
    progress: number;
    label: string;
  }>({ active: false, progress: 0, label: '' });
  const reelDownloadAbortRef = useRef<AbortController | null>(null);
  const [uploadJobs, setUploadJobs] = useState<BackgroundUploadJob[]>([]);
  const uploadPayloadsRef = useRef<Record<string, StartBackgroundUploadPayload>>({});
  const uploadPreviewUrlsRef = useRef<Record<string, string>>({});
  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const [focusedReelPostId, setFocusedReelPostId] = useState<string | null>(null);
  const [repostTargetPost, setRepostTargetPost] = useState<PostItem | null>(null);
  const [startLiveModalOpen, setStartLiveModalOpen] = useState(false);
  const [liveTitle, setLiveTitle] = useState('');

  // Push notification banner & permission state
  const [pushBanner, setPushBanner] = useState<PushNotificationItem | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const notifBootstrappedRef = useRef<boolean>(false);
  const seenChatMsgIdsRef = useRef<Set<string>>(new Set());
  const chatBootstrappedRef = useRef<boolean>(false);
  const lastChimeAtRef = useRef<number>(0);
  const viewedVideosSessionRef = useRef<Set<string>>(new Set());
  const boostedReelsCheckedRef = useRef<Set<string>>(new Set());
  const postsSyncedFromCloudRef = useRef<boolean>(false);
  const storiesSyncedFromCloudRef = useRef<boolean>(false);
  const cacheWriteTimerRef = useRef<number | null>(null);
  const latestCachePayloadRef = useRef<{
    users: Record<string, FlostaUser>;
    posts: PostItem[];
    stories: StoryItem[];
  }>({
    users: INITIAL_BOOT_DATA.users,
    posts: INITIAL_BOOT_DATA.posts,
    stories: INITIAL_BOOT_DATA.stories,
  });
  const feedSentinelRef = useRef<HTMLDivElement | null>(null);
  const usersMapRef = useRef(usersMap);
  usersMapRef.current = usersMap;
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;

  const scheduleWriteFeedCache = (partial: {
    users?: Record<string, FlostaUser>;
    posts?: PostItem[];
    stories?: StoryItem[];
  }) => {
    latestCachePayloadRef.current = {
      users: partial.users ?? latestCachePayloadRef.current.users,
      posts: partial.posts ?? latestCachePayloadRef.current.posts,
      stories: partial.stories ?? latestCachePayloadRef.current.stories,
    };
    if (cacheWriteTimerRef.current !== null) {
      window.clearTimeout(cacheWriteTimerRef.current);
    }
    cacheWriteTimerRef.current = window.setTimeout(() => {
      cacheWriteTimerRef.current = null;
      try {
        const snapshot = latestCachePayloadRef.current;
        const topPosts = snapshot.posts.slice(0, MAX_CACHED_POSTS);
        const now = Date.now();
        const activeStories = snapshot.stories.filter((s) => s.expiresAt > now).slice(0, 20);
        const keepUserIds = new Set<string>(Object.values(OFFICIAL_IDS));
        if (activeUid) keepUserIds.add(activeUid);
        topPosts.forEach((p) => keepUserIds.add(p.userId));
        activeStories.forEach((s) => keepUserIds.add(s.userId));
        const compactUsers: Record<string, FlostaUser> = {};
        keepUserIds.forEach((uid) => {
          const u = snapshot.users[uid];
          if (u) compactUsers[uid] = sanitizeUserForCache(u);
        });
        localStorage.setItem(
          FEED_CACHE_KEY,
          JSON.stringify({
            savedAt: now,
            users: compactUsers,
            posts: topPosts,
            stories: activeStories,
          } satisfies WarmFeedCache)
        );
      } catch {
        // Ignore storage quota errors
      }
    }, 900);
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  const refreshFeedAndAccountData = async (
    scope: 'home' | 'reels' | 'profile' | 'search' | 'all' = 'all'
  ) => {
    const uid = activeUid;
    const tasks: Promise<unknown>[] = [
      get(ref(db, 'users')).then((snap) => {
        const val = (snap.val() || {}) as Record<string, FlostaUser>;
        if (Object.keys(val).length > 0) {
          const normalized = normalizeUsersMap(val);
          setUsersMap(normalized);
          scheduleWriteFeedCache({ users: normalized });
        }
      }),
      get(ref(db, 'posts')).then((snap) => {
        const sorted = normalizePostsList(snap.val());
        if (sorted.length > 0 || postsSyncedFromCloudRef.current) {
          postsSyncedFromCloudRef.current = true;
          setPosts(sorted);
          scheduleWriteFeedCache({ posts: sorted });
        }
      }),
      get(ref(db, 'stories')).then((snap) => {
        const valid = normalizeStoriesList(snap.val(), Date.now());
        if (valid.length > 0 || storiesSyncedFromCloudRef.current) {
          storiesSyncedFromCloudRef.current = true;
          setStories(valid);
          scheduleWriteFeedCache({ stories: valid });
        }
      }),
      get(ref(db, 'liveStreams')).then((snap) => {
        const val = (snap.val() || {}) as Record<string, LiveStream>;
        const active = Object.values(val)
          .filter((l) => l.active)
          .sort((a, b) => b.startedAt - a.startedAt);
        setLiveStreams(active);
      }),
    ];

    if (uid && scope !== 'home') {
      tasks.push(
        get(ref(db, `notifications/${uid}`)).then((snap) => {
          const val = (snap.val() || {}) as Record<string, PushNotificationItem>;
          const sorted = Object.values(val).sort((a, b) => b.createdAt - a.createdAt);
          setNotifications(sorted);
        }),
        get(ref(db, `callLogs/${uid}`)).then((snap) => {
          const val = (snap.val() || {}) as Record<string, CallLogItem>;
          const sorted = Object.values(val).sort((a, b) => b.createdAt - a.createdAt);
          setCallLogs(sorted);
        })
      );
    }

    await Promise.allSettled(tasks);
    if (uid && scope !== 'home') {
      const saved = readStoredSavedAccounts().find((a) => a.id === uid);
      if (saved?.sessionToken) {
        refreshDeviceToken(uid, saved.sessionToken);
      }
    }
  };

  const triggerSmartHomeRefresh = async () => {
    const now = Date.now();
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    if (homeRefreshingRef.current) return;
    if (now - lastHomeSmartRefreshAtRef.current < 2000) return;

    homeRefreshingRef.current = true;
    lastHomeSmartRefreshAtRef.current = now;
    setHomeRefreshing(true);
    setFeedRenderLimit(INITIAL_FEED_BATCH);

    try {
      await Promise.allSettled([
        refreshFeedAndAccountData('home'),
        new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
      ]);
    } finally {
      homeRefreshingRef.current = false;
      setHomeRefreshing(false);
    }
  };

  const handleHomeNavClick = () => {
    const now = Date.now();
    if (activeTab !== 'home') {
      lastHomeTapAtRef.current = now;
      navigateToScreen('home', null);
      return;
    }

    const isDoubleTap = now - lastHomeTapAtRef.current <= 420;
    if (isDoubleTap) {
      lastHomeTapAtRef.current = 0;
      void triggerSmartHomeRefresh();
    } else {
      lastHomeTapAtRef.current = now;
      mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const refreshDeviceToken = (uid: string, token?: string) => {
    if (!token) return;
    fetch('/api/auth/refresh', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sessionToken: token }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { valid?: boolean; sessionToken?: string } | null) => {
        if (!data?.valid || !data.sessionToken) return;
        const freshToken = data.sessionToken;
        setActiveUid((cur) => {
          if (cur === uid) {
            setAuthSessionToken(freshToken);
          }
          return cur;
        });
        setSavedAccounts((prev) => {
          const next = prev.map((a) =>
            a.id === uid ? { ...a, sessionToken: freshToken } : a
          );
          try {
            localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
          } catch {
            // Ignore storage quota
          }
          return next;
        });
      })
      .catch(() => undefined);
  };

  // Seed official accounts & subscribe to core RTDB streams without blocking initial paint
  useEffect(() => {
    const bootFallbackTimer = window.setTimeout(() => setBooting(false), 450);
    seedOfficialAccountsAndContent().catch(() => undefined);
    registerMessagingServiceWorker();
    ensureRuntimeCanvasIconsLinked();

    if (activeUid) {
      const saved = readStoredSavedAccounts().find((a) => a.id === activeUid);
      if (saved?.sessionToken) {
        refreshDeviceToken(activeUid, saved.sessionToken);
      }
    }

    const unsubUsers = onValue(ref(db, 'users'), (snap) => {
      const val = (snap.val() || {}) as Record<string, FlostaUser>;
      if (Object.keys(val).length > 0) {
        const normalized = normalizeUsersMap(val);
        setUsersMap(normalized);
        scheduleWriteFeedCache({ users: normalized });
      }
      setBooting(false);
    });

    const unsubPosts = onValue(ref(db, 'posts'), (snap) => {
      const sorted = normalizePostsList(snap.val());
      if (sorted.length > 0) {
        postsSyncedFromCloudRef.current = true;
        setPosts(sorted);
        scheduleWriteFeedCache({ posts: sorted });
      } else if (postsSyncedFromCloudRef.current) {
        setPosts([]);
        scheduleWriteFeedCache({ posts: [] });
      }
    });

    const unsubStories = onValue(ref(db, 'stories'), (snap) => {
      const valid = normalizeStoriesList(snap.val(), Date.now());
      if (valid.length > 0) {
        storiesSyncedFromCloudRef.current = true;
        setStories(valid);
        scheduleWriteFeedCache({ stories: valid });
      } else if (storiesSyncedFromCloudRef.current) {
        setStories([]);
        scheduleWriteFeedCache({ stories: [] });
      }
    });

    const unsubLives = onValue(ref(db, 'liveStreams'), (snap) => {
      const val = (snap.val() || {}) as Record<string, LiveStream>;
      const active = Object.values(val)
        .filter((l) => l.active)
        .sort((a, b) => b.startedAt - a.startedAt);
      setLiveStreams(active);
    });

    return () => {
      window.clearTimeout(bootFallbackTimer);
      if (cacheWriteTimerRef.current !== null) {
        window.clearTimeout(cacheWriteTimerRef.current);
      }
      unsubUsers();
      unsubPosts();
      unsubStories();
      unsubLives();
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'reels') {
      setReelsBackRefreshed(false);
      setFocusedReelPostId(null);
    }
  }, [activeTab]);

  const navigateToScreen = (nextTab: NavTab, nextProfileId: string | null = null) => {
    if (nextTab === activeTab && nextProfileId === viewedProfileId) {
      return;
    }
    if (nextTab === 'home' && nextProfileId === null) {
      setNavTrail([]);
    } else {
      setNavTrail((prev) => {
        const top = prev[prev.length - 1];
        if (top && top.tab === activeTab && top.viewedProfileId === viewedProfileId) {
          return prev;
        }
        return [...prev.slice(-11), { tab: activeTab, viewedProfileId }];
      });
    }
    setActiveTab(nextTab);
    setViewedProfileId(nextProfileId);
  };

  const openUserProfile = (uid: string) => {
    const nextId = currentUser && uid === currentUser.id ? null : uid;
    navigateToScreen('profile', nextId);
  };

  const stepBackFromProfileOrSearch = () => {
    const previous = navTrail[navTrail.length - 1];
    if (previous) {
      const remainingDepth = Math.max(0, navTrail.length - 1);
      setNavTrail((prev) => prev.slice(0, -1));
      setActiveTab(previous.tab);
      setViewedProfileId(previous.viewedProfileId);
      if (remainingDepth >= 6) return false;
      return;
    }
    if (viewedProfileId !== null) {
      setViewedProfileId(null);
      setActiveTab('profile');
      return;
    }
    setActiveTab('home');
    setViewedProfileId(null);
  };

  // Pause all home feed videos whenever leaving home or opening any fullscreen overlay/modal
  useEffect(() => {
    if (
      activeTab !== 'home' ||
      chatOpen ||
      Boolean(storyViewerState) ||
      createOpen ||
      Boolean(activeLive) ||
      Boolean(activeCall) ||
      Boolean(commentsPostId) ||
      Boolean(notificationsOpen) ||
      Boolean(detailPostId) ||
      Boolean(repostTargetPost)
    ) {
      window.dispatchEvent(new CustomEvent('flosta:pause-feed-videos'));
    }
  }, [
    activeTab,
    chatOpen,
    storyViewerState,
    createOpen,
    activeLive,
    activeCall,
    commentsPostId,
    notificationsOpen,
    detailPostId,
    repostTargetPost,
  ]);

  // Hardware Back button / browser popstate LIFO navigation for Reels (2-step), Profile (step-by-step), Search & all modals
  const nonHomeDepth =
    Boolean(activeUid) && (activeTab === 'profile' || activeTab === 'search')
      ? Math.max(1, navTrail.length)
      : 0;

  useBackHandler(nonHomeDepth >= 1, stepBackFromProfileOrSearch);
  useBackHandler(nonHomeDepth >= 2, stepBackFromProfileOrSearch);
  useBackHandler(nonHomeDepth >= 3, stepBackFromProfileOrSearch);
  useBackHandler(nonHomeDepth >= 4, stepBackFromProfileOrSearch);
  useBackHandler(nonHomeDepth >= 5, stepBackFromProfileOrSearch);
  useBackHandler(nonHomeDepth >= 6, stepBackFromProfileOrSearch);

  useBackHandler(Boolean(activeUid) && activeTab === 'reels', () => {
    setReelsBackRefreshed(false);
    setNavTrail([]);
    setActiveTab('home');
    setViewedProfileId(null);
  });
  useBackHandler(
    Boolean(activeUid) && activeTab === 'reels' && !reelsBackRefreshed,
    () => {
      setReelsBackRefreshed(true);
      window.dispatchEvent(new CustomEvent('flosta:reels-refresh'));
      showToast(
        tr(
          'تم تحديث الريلز · اضغط رجوع مرة أخرى للعودة للرئيسية',
          'Reels refreshed · Press back again to return Home'
        )
      );
    }
  );
  useBackHandler(chatOpen, () => setChatOpen(false));
  useBackHandler(Boolean(storyViewerState), () => setStoryViewerState(null));
  useBackHandler(Boolean(commentsPostId), () => setCommentsPostId(null));
  useBackHandler(Boolean(detailPostId), () => setDetailPostId(null));
  useBackHandler(walletOpen, () => setWalletOpen(false));
  useBackHandler(adminRoomOpen, () => setAdminRoomOpen(false));
  useBackHandler(supportOpen, () => setSupportOpen(false));
  useBackHandler(notificationsOpen, () => setNotificationsOpen(false));
  useBackHandler(createOpen, () => {
    setCreateOpen(false);
    setCreateInitialKind('post');
    setSharedQaDraft(null);
    setInitialSoundDraft(null);
    setInitialStoryFile(null);
  });
  useBackHandler(Boolean(reportTarget), () => setReportTarget(null));
  useBackHandler(Boolean(repostTargetPost), () => setRepostTargetPost(null));
  useBackHandler(startLiveModalOpen, () => setStartLiveModalOpen(false));
  useBackHandler(Boolean(sharePostTarget), () => {
    reelDownloadAbortRef.current?.abort();
    reelDownloadAbortRef.current = null;
    setReelDownloadState({ active: false, progress: 0, label: '' });
    setSharePostTarget(null);
  });
  useBackHandler(addAccountOpen, () => {
    setAddAccountOpen(false);
    setSwitchPrefillIdentifier('');
  });
  useBackHandler(Boolean(activeLive), () => {
    preacquiredLiveStream?.getTracks().forEach((t) => t.stop());
    setPreacquiredLiveStream(null);
    setActiveLive(null);
  });
  useBackHandler(Boolean(activeCall), () => setActiveCall(null));
  useBackHandler(Boolean(reportDecisionModal), () => setReportDecisionModal(null));
  useBackHandler(Boolean(incomingBattleInvite), () => setIncomingBattleInvite(null));

  const currentUser = activeUid
    ? usersMap[activeUid]
      ? {
          ...usersMap[activeUid],
          id: usersMap[activeUid].id || activeUid,
          fullName: usersMap[activeUid].fullName || usersMap[activeUid].username || 'مستخدم فلوستا',
          username: usersMap[activeUid].username || activeUid,
          avatar: usersMap[activeUid].avatar || '',
        }
      : sessionUserFallback?.id === activeUid
      ? sessionUserFallback
      : undefined
    : undefined;

  useEffect(() => {
    return () => {
      Object.values(uploadPreviewUrlsRef.current).forEach((url) => {
        if (url && url.startsWith('blob:')) {
          URL.revokeObjectURL(url);
        }
      });
    };
  }, []);

  // Ensure first 500 published reels receive at least 18,000 likes & engagement
  useEffect(() => {
    if (posts.length === 0) return;

    const first500ReelsAsc = posts
      .filter((p) => p && p.type === 'reel' && !p.isAiCatalog && !(p.id || '').startsWith('ai_reel_'))
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      .slice(0, FIRST_REELS_BOOST_LIMIT);

    const batchUpdates: Record<string, unknown> = {};

    first500ReelsAsc.forEach((reel, idx) => {
      if (
        !reel ||
        (reel.autoBoosted && (reel.baseLikesCount || 0) >= MIN_BOOSTED_REEL_LIKES) ||
        boostedReelsCheckedRef.current.has(reel.id)
      ) {
        return;
      }
      const currentLikesTotal =
        (reel.baseLikesCount || 0) + Object.keys(reel.likes || {}).length;
      const hasFanComments = Object.keys(reel.comments || {}).some((cid) =>
        String(cid || '').startsWith('c_fan_')
      );
      if (currentLikesTotal >= MIN_BOOSTED_REEL_LIKES && hasFanComments) {
        boostedReelsCheckedRef.current.add(reel.id);
        return;
      }
      boostedReelsCheckedRef.current.add(reel.id);

      const engagement = buildCreatorReelEngagement(idx + 1, reel.createdAt || Date.now());
      const mergedLikes = { ...engagement.likes, ...(reel.likes || {}) };
      const mergedComments = { ...engagement.comments, ...(reel.comments || {}) };

      batchUpdates[`posts/${reel.id}/likes`] = mergedLikes;
      batchUpdates[`posts/${reel.id}/baseLikesCount`] = Math.max(
        reel.baseLikesCount || 0,
        engagement.baseLikesCount
      );
      batchUpdates[`posts/${reel.id}/comments`] = mergedComments;
      batchUpdates[`posts/${reel.id}/sharesCount`] = Math.max(
        reel.sharesCount || 0,
        engagement.sharesCount
      );
      batchUpdates[`posts/${reel.id}/viewsCount`] = Math.max(
        reel.viewsCount || 0,
        engagement.viewsCount
      );
      batchUpdates[`posts/${reel.id}/autoBoosted`] = true;
    });

    if (Object.keys(batchUpdates).length > 0) {
      update(ref(db), batchUpdates).catch(() => undefined);
    }
  }, [posts]);

  // Keep savedAccounts list synchronized with currentUser edits while preserving sessionToken
  useEffect(() => {
    if (!currentUser) return;
    setSavedAccounts((prev) => {
      const existing = prev.find((a) => a.id === currentUser.id);
      const nextSession: SavedSession = {
        id: currentUser.id,
        username: currentUser.username,
        fullName: currentUser.fullName,
        avatar: currentUser.avatar,
        verified: currentUser.verified,
        ...(existing?.sessionToken ? { sessionToken: existing.sessionToken } : {}),
      };
      const filtered = prev.filter((a) => a.id !== currentUser.id);
      const next = [nextSession, ...filtered];
      try {
        localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota error
      }
      return next;
    });
  }, [
    currentUser?.id,
    currentUser?.username,
    currentUser?.fullName,
    currentUser?.avatar,
    currentUser?.verified,
  ]);

  // Listen to real-time notifications for active user + trigger instant FCM/browser push banners
  useEffect(() => {
    seenNotificationIdsRef.current.clear();
    notifBootstrappedRef.current = false;

    if (!activeUid) {
      setNotifications([]);
      return;
    }

    const unsubNotifs = onValue(ref(db, `notifications/${activeUid}`), (snap) => {
      const val = (snap.val() || {}) as Record<string, PushNotificationItem>;
      const sorted = Object.values(val).sort((a, b) => b.createdAt - a.createdAt);
      setNotifications(sorted);

      if (!notifBootstrappedRef.current) {
        sorted.forEach((n) => seenNotificationIdsRef.current.add(n.id));
        notifBootstrappedRef.current = true;
        return;
      }

      const newestUnread = sorted.find(
        (n) => !n.read && !seenNotificationIdsRef.current.has(n.id)
      );
    if (newestUnread) {
        seenNotificationIdsRef.current.add(newestUnread.id);
        setPushBanner(newestUnread);
        const now = Date.now();
        if (now - lastChimeAtRef.current > 1200) {
          lastChimeAtRef.current = now;
          playNotificationChime();
        }
        triggerSystemBrowserNotification(
          newestUnread.title,
          newestUnread.body,
          newestUnread.senderAvatar
        );
        window.setTimeout(() => {
          setPushBanner((cur) => (cur?.id === newestUnread.id ? null : cur));
        }, 4500);
      }
    });

    // Listen for real-time incoming DMs & group messages for accurate unread counts + system notifications
    seenChatMsgIdsRef.current.clear();
    chatBootstrappedRef.current = false;

    const triggerIncomingChatAlert = (
      senderId: string,
      threadUnreadCount: number,
      previewText: string,
      groupName?: string
    ) => {
      const sender = usersMapRef.current[senderId];
      const senderName = sender?.fullName || 'مستخدم فلوستا';
      const countPhrase =
        threadUnreadCount <= 1
          ? 'أرسل لك رسالة'
          : threadUnreadCount === 2
          ? 'أرسل لك رسالتين'
          : `أرسل لك ${threadUnreadCount} رسائل`;
      const title = groupName ? `${groupName} · ${senderName}` : `${senderName} ${countPhrase}`;
      const body = previewText || 'رسالة جديدة في فلوستا';

      const now = Date.now();
      if (now - lastChimeAtRef.current > 1200) {
        lastChimeAtRef.current = now;
        playNotificationChime();
      }
      triggerSystemBrowserNotification(title, body, sender?.avatar);
    };

    const unsubChatsSummary = onValue(ref(db, 'chats'), (snap) => {
      const val = (snap.val() || {}) as Record<
        string,
        {
          messages?: Record<string, ChatMessage>;
          lastReadAt?: Record<string, number>;
          mutedBy?: Record<string, boolean>;
          acceptedBy?: Record<string, boolean>;
        }
      >;
      setChatsSummaryMap(val);

      if (!chatBootstrappedRef.current) {
        Object.values(val).forEach((t) => {
          Object.keys(t?.messages || {}).forEach((mid) => seenChatMsgIdsRef.current.add(mid));
        });
        chatBootstrappedRef.current = true;
        return;
      }

      Object.entries(val).forEach(([chatId, thread]) => {
        if (!chatId.includes(activeUid) || thread?.mutedBy?.[activeUid]) return;
        const myLastRead = thread?.lastReadAt?.[activeUid] || 0;
        const threadMsgs = Object.values(thread?.messages || {});
        const newIncoming = threadMsgs.filter(
          (m) =>
            m &&
            m.senderId !== activeUid &&
            !m.isSystemAlert &&
            !m.deletedFor?.[activeUid] &&
            !seenChatMsgIdsRef.current.has(m.id)
        );
        if (newIncoming.length === 0) return;

        newIncoming.forEach((m) => seenChatMsgIdsRef.current.add(m.id));
        if (chatOpenRef.current) return;

        const latest = newIncoming.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
        if (usersMapRef.current[activeUid]?.blockedIds?.[latest.senderId]) return;
        const unreadInThread = threadMsgs.filter(
          (m) =>
            m &&
            m.senderId !== activeUid &&
            !m.isSystemAlert &&
            !m.deletedFor?.[activeUid] &&
            !m.viewedBy?.[activeUid] &&
            (m.createdAt || 0) > myLastRead
        ).length;
        triggerIncomingChatAlert(
          latest.senderId,
          Math.max(1, unreadInThread),
          latest.text || (latest.imageUrl ? 'صورة' : latest.videoUrl ? 'فيديو' : 'رسالة صوتية')
        );
      });
    });

    const unsubGroupsSummary = onValue(ref(db, 'groups'), (snap) => {
      const val = (snap.val() || {}) as Record<string, GroupChat>;
      setGroupsSummaryMap(val);

      if (!chatBootstrappedRef.current) {
        Object.values(val).forEach((g) => {
          Object.keys(g?.messages || {}).forEach((mid) => seenChatMsgIdsRef.current.add(mid));
        });
        return;
      }

      Object.values(val).forEach((grp) => {
        if (grp?.members?.[activeUid]?.status !== 'active') return;
        const myLastRead = grp.lastReadAt?.[activeUid] || 0;
        const grpMsgs = Object.values(grp.messages || {});
        const newIncoming = grpMsgs.filter(
          (m) =>
            m &&
            m.senderId !== activeUid &&
            !m.isSystemAlert &&
            !m.deletedFor?.[activeUid] &&
            !seenChatMsgIdsRef.current.has(m.id)
        );
        if (newIncoming.length === 0) return;

        newIncoming.forEach((m) => seenChatMsgIdsRef.current.add(m.id));
        if (chatOpenRef.current) return;

        const latest = newIncoming.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
        const unreadInGroup = grpMsgs.filter(
          (m) =>
            m &&
            m.senderId !== activeUid &&
            !m.isSystemAlert &&
            !m.deletedFor?.[activeUid] &&
            !m.viewedBy?.[activeUid] &&
            (m.createdAt || 0) > myLastRead
        ).length;
        triggerIncomingChatAlert(
          latest.senderId,
          Math.max(1, unreadInGroup),
          latest.text || 'رسالة جديدة في المجموعة',
          grp.name
        );
      });
    });

    // Listen for incoming audio/video calls
    const unsubCalls = onValue(ref(db, 'calls'), (snap) => {
      const val = (snap.val() || {}) as Record<string, CallSession>;
      const ringingForMe = Object.values(val).find(
        (c) =>
          c.status === 'ringing' &&
          c.calleeId === activeUid &&
          Date.now() - c.createdAt < 60_000
      );
      setIncomingCall(ringingForMe || null);
    });

    const unsubCallLogs = onValue(ref(db, `callLogs/${activeUid}`), (snap) => {
      const val = (snap.val() || {}) as Record<string, CallLogItem>;
      const sorted = Object.values(val).sort((a, b) => b.createdAt - a.createdAt);
      setCallLogs(sorted);
    });

    const unsubBattleInvites = onValue(ref(db, `battleInvites/${activeUid}`), (snap) => {
      const val = (snap.val() || {}) as Record<string, LiveBattleInvite>;
      const pending = Object.values(val)
        .filter((b) => b.status === 'pending' && Date.now() - b.createdAt < 90_000)
        .sort((a, b) => b.createdAt - a.createdAt)[0];
      setIncomingBattleInvite(pending || null);
    });

    return () => {
      unsubNotifs();
      unsubChatsSummary();
      unsubGroupsSummary();
      unsubCalls();
      unsubCallLogs();
      unsubBattleInvites();
    };
  }, [activeUid]);

  // Prompt Notification permission on active session & set up FCM foreground handler
  useEffect(() => {
    if (!activeUid) return;
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission()
        .then((perm) => {
          setPushPermission(perm);
        })
        .catch(() => undefined);
    }
    if (pushPermission !== 'granted') return;
    requestPushNotificationsSetup(activeUid, (payload) => {
      showToast(`${payload.title}: ${payload.body}`);
    });
  }, [activeUid, pushPermission]);

  const usersList = useMemo(() => Object.values(usersMap), [usersMap]);
  const mergedUsersMap = useMemo(() => ({ ...AI_REEL_CREATORS, ...usersMap }), [usersMap]);
  const aiCatalogReels = useMemo(() => getAiComedyReelsCatalog(), []);
  const postsById = useMemo(() => {
    const map: Record<string, PostItem> = {};
    posts.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [posts]);

  const storiesByUser = useMemo(() => {
    const map: Record<string, StoryItem[]> = {};
    for (const st of stories) {
      if (!map[st.userId]) map[st.userId] = [];
      map[st.userId].push(st);
    }
    for (const uid of Object.keys(map)) {
      map[uid].sort((a, b) => a.createdAt - b.createdAt);
    }
    return map;
  }, [stories]);

  const visiblePosts = useMemo(() => {
    if (!currentUser) return [];
    return posts.filter((p) => {
      if (!p || p.isAiCatalog || (p.id || '').startsWith('ai_reel_')) return false;
      const author = mergedUsersMap[p.userId];
      if (author?.isBanned) return false;
      if (currentUser.blockedIds?.[p.userId] || author?.blockedIds?.[currentUser.id]) return false;
      if (author && !canViewUserContent(currentUser, author)) return false;
      return true;
    });
  }, [posts, currentUser, mergedUsersMap]);

  const visibleAiReels = useMemo(() => {
    if (!currentUser) return [];
    return aiCatalogReels
      .filter((item) => !currentUser.blockedIds?.[item.userId])
      .map((item) => {
        const persisted = postsById[item.id];
        if (!persisted) return item;
        return {
          ...item,
          ...persisted,
          aiReel: item.aiReel,
          isAiCatalog: true,
        };
      });
  }, [aiCatalogReels, postsById, currentUser]);

  const allVisiblePostsAndAiReels = useMemo(
    () => visiblePosts,
    [visiblePosts]
  );

  const feedPosts = useMemo(
    () => visiblePosts.filter((p) => p && (p.type === 'post' || Boolean(p.repostOf))),
    [visiblePosts]
  );

  const displayedFeedPosts = useMemo(
    () => feedPosts.slice(0, feedRenderLimit),
    [feedPosts, feedRenderLimit]
  );

  useEffect(() => {
    if (activeTab !== 'home') return;
    const sentinel = feedSentinelRef.current;
    if (!sentinel || feedRenderLimit >= feedPosts.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setFeedRenderLimit((prev) => Math.min(feedPosts.length, prev + INITIAL_FEED_BATCH));
        }
      },
      { rootMargin: '480px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [activeTab, feedPosts.length, feedRenderLimit]);

  const reelPosts = useMemo(
    () =>
      visiblePosts.filter(
        (p) =>
          p &&
          !p.isAiCatalog &&
          !(p.id || '').startsWith('ai_reel_') &&
          (p.type === 'reel' ||
            p.mediaType === 'video' ||
            Boolean((p as any).videoUrl) ||
            (p.mediaUrl &&
              (p.mediaUrl.endsWith('.mp4') ||
                p.mediaUrl.endsWith('.webm') ||
                p.mediaUrl.includes('/video/'))))
      ),
    [visiblePosts]
  );

  const focusedPostForReels = useMemo(
    () =>
      focusedReelPostId
        ? visiblePosts.find((p) => p.id === focusedReelPostId) || null
        : null,
    [focusedReelPostId, visiblePosts]
  );

  const reelsForView = useMemo(() => {
    const fallbackReels: PostItem[] = [
      {
        id: 'seed_reel_1',
        userId: OFFICIAL_IDS.TREASURY,
        type: 'reel',
        mediaUrl: 'https://res.cloudinary.com/demo/video/upload/f_mp4,q_auto/sea_turtle.mp4',
        mediaType: 'video',
        caption: 'لحظات استكشاف أعماق البحر وسحر الطبيعة مع فلوستا 🌊 شاركونا مقاطعكم الحقيقية!',
        likes: { [OFFICIAL_IDS.TREASURY]: true, [OFFICIAL_IDS.AI]: true },
        baseLikesCount: 3200,
        viewsCount: 15400,
        sharesCount: 240,
        createdAt: Date.now() - 3600000,
      },
      {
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
        createdAt: Date.now() - 7200000,
      },
      {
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
        createdAt: Date.now() - 10800000,
      },
    ];

    const base = reelPosts.length > 0 ? reelPosts : fallbackReels;
    if (focusedPostForReels && (focusedPostForReels.mediaType === 'video' || focusedPostForReels.type === 'reel')) {
      return [focusedPostForReels, ...base.filter((r) => r.id !== focusedPostForReels.id)];
    }
    return base;
  }, [focusedPostForReels, reelPosts]);

  const openPostInReels = (post: PostItem) => {
    document.querySelectorAll('video[data-post-video="true"]').forEach((node) => {
      if (node instanceof HTMLVideoElement && !node.paused) {
        node.pause();
      }
    });
    window.dispatchEvent(new CustomEvent('flosta:pause-feed-videos'));
    setDetailPostId(null);
    setNotificationsOpen(false);
    setChatOpen(false);
    setFocusedReelPostId(post.id);
    navigateToScreen('reels', null);
  };

  const savedPosts = useMemo(() => {
    if (!currentUser?.savedPostIds) return [];
    return allVisiblePostsAndAiReels.filter((p) => currentUser.savedPostIds?.[p.id]);
  }, [allVisiblePostsAndAiReels, currentUser?.savedPostIds]);

  const unreadNotifsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  // Accurate global unread incoming messages badge (Primary DMs + Active Groups), zeroed on thread open
  const unreadMessagesCount = useMemo(() => {
    if (!currentUser) return 0;
    const uid = currentUser.id;
    let total = 0;

    Object.entries(chatsSummaryMap).forEach(([chatId, thread]) => {
      const parts = chatId.split('__');
      if (parts.length !== 2 || !parts.includes(uid)) return;
      const otherId = parts[0] === uid ? parts[1] : parts[0];
      const other = usersMap[otherId];
      if (
        !other ||
        other.isBanned ||
        other.isVirtualFan ||
        currentUser.blockedIds?.[otherId] ||
        other.blockedIds?.[uid]
      ) {
        return;
      }

      const msgs = Object.values(thread?.messages || {}).filter((m) => !m.deletedFor?.[uid]);
      const areFriends = Boolean(currentUser.followingIds?.[otherId] && other.followingIds?.[uid]);
      const isAccepted = Boolean(thread?.acceptedBy?.[uid]);
      const iSentAny = msgs.some((m) => m.senderId === uid);
      const theySentAny = msgs.some((m) => m.senderId === otherId);
      const isPendingDmRequest =
        !other.isOfficial && !areFriends && !isAccepted && !iSentAny && theySentAny;
      if (isPendingDmRequest) return;

      const myLastRead = thread?.lastReadAt?.[uid] || 0;
      total += msgs.filter(
        (m) => m.senderId !== uid && !m.isSystemAlert && !m.viewedBy?.[uid] && (m.createdAt || 0) > myLastRead
      ).length;
    });

    Object.values(groupsSummaryMap).forEach((grp) => {
      const membership = grp?.members?.[uid];
      if (!membership || membership.status !== 'active') return;
      const myLastRead = grp.lastReadAt?.[uid] || 0;
      Object.values(grp.messages || {}).forEach((m) => {
        if (
          m &&
          m.senderId !== uid &&
          !m.isSystemAlert &&
          !m.deletedFor?.[uid] &&
          !m.viewedBy?.[uid] &&
          (m.createdAt || 0) > myLastRead
        ) {
          total += 1;
        }
      });
    });

    return total;
  }, [currentUser, chatsSummaryMap, groupsSummaryMap, usersMap]);

  const handleAuthSuccess = (user: FlostaUser, sessionToken?: string) => {
    if (sessionToken) {
      setAuthSessionToken(sessionToken);
    }
    setSavedAccounts((prev) => {
      const existing = prev.find((a) => a.id === user.id);
      const nextEntry: SavedSession = {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        avatar: user.avatar,
        verified: user.verified,
        ...(sessionToken || existing?.sessionToken
          ? { sessionToken: sessionToken || existing?.sessionToken }
          : {}),
      };
      const next = [nextEntry, ...prev.filter((a) => a.id !== user.id)];
      try {
        localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
        localStorage.setItem(ACTIVE_UID_KEY, user.id);
      } catch {
        // Ignore storage quota error
      }
      return next;
    });
    setSessionUserFallback(user);
    setActiveUid(user.id);
    setAddAccountOpen(false);
    setSwitchPrefillIdentifier('');
    setNavTrail([]);
    setActiveTab('home');
    setViewedProfileId(null);

    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        Notification.requestPermission()
          .then((perm) => {
            setPushPermission(perm);
            if (perm === 'granted') {
              requestPushNotificationsSetup(user.id, (payload) => {
                showToast(`${payload.title}: ${payload.body}`);
              });
            }
          })
          .catch(() => undefined);
      } else {
        setPushPermission(Notification.permission);
      }
    }
  };

  const handleSwitchAccount = async (userId: string) => {
    const targetUser = usersMap[userId];
    const targetSaved = savedAccounts.find((a) => a.id === userId);
    const handle = targetUser?.username || targetSaved?.username || '';
    if (targetUser?.isBanned) {
      showToast('تم حظر هذا الحساب لمخالفة قواعد وشروط فلوستا.');
      return;
    }
    if (!targetSaved && !targetUser) {
      setSwitchPrefillIdentifier(handle ? `@${handle}` : '');
      setAddAccountOpen(true);
      return;
    }

    setAuthSessionToken(targetSaved?.sessionToken || null);
    try {
      localStorage.setItem(ACTIVE_UID_KEY, userId);
    } catch {
      // Ignore storage quota error
    }
    setSessionUserFallback(
      targetUser || (targetSaved ? buildSavedSessionFallback(targetSaved) : null)
    );
    setActiveUid(userId);
    setAddAccountOpen(false);
    setAdminRoomOpen(false);
    setWalletOpen(false);
    setSupportOpen(false);
    setChatOpen(false);
    setNavTrail([]);
    setViewedProfileId(null);
    setActiveTab('home');

    if (targetSaved?.sessionToken) {
      refreshDeviceToken(userId, targetSaved.sessionToken);
    }
    showToast(`تم التبديل السريع إلى @${handle}`);
  };

  const handleLogout = () => {
    setAuthSessionToken(null);
    try {
      localStorage.removeItem(ACTIVE_UID_KEY);
    } catch {
      // Ignore storage error
    }
    setSessionUserFallback(null);
    setActiveUid(null);
    setAdminRoomOpen(false);
    setWalletOpen(false);
    setSupportOpen(false);
    setChatOpen(false);
  };

  const handleEnablePush = async () => {
    if (!currentUser) return;
    const res = await requestPushNotificationsSetup(currentUser.id, (payload) => {
      showToast(`${payload.title}: ${payload.body}`);
    });
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPushPermission(Notification.permission);
    }
    if (res.granted) {
      showToast('تم تفعيل إشعارات Firebase الفورية بنجاح');
    } else {
      showToast('يرجى السماح بالإشعارات من إعدادات المتصفح لتلقي التنبيهات');
    }
  };

  const ensureAiCatalogPostExists = async (post: PostItem) => {
    if (!post?.isAiCatalog && !(post?.id || '').startsWith('ai_reel_')) return;
    if (postsById[post.id]) return;
    await update(ref(db, `posts/${post.id}`), {
      id: post.id,
      userId: post.userId,
      type: 'reel',
      mediaUrl: '',
      mediaType: 'ai_reel',
      caption: post.caption,
      ...(post.aiReel ? { aiReel: post.aiReel } : {}),
      isAiCatalog: true,
      baseLikesCount: post.baseLikesCount || 0,
      sharesCount: post.sharesCount || 0,
      viewsCount: post.viewsCount || 0,
      autoBoosted: true,
      createdAt: post.createdAt,
    });
  };

  const handleToggleLike = async (post: PostItem) => {
    if (!currentUser) return;
    const targetPost =
      post.repostOf?.postId && postsById[post.repostOf.postId]
        ? postsById[post.repostOf.postId]
        : post;
    await ensureAiCatalogPostExists(targetPost);
    const isLiked = Boolean(targetPost.likes?.[currentUser.id]);
    await update(ref(db, `posts/${targetPost.id}/likes`), {
      [currentUser.id]: isLiked ? null : true,
    });

    if (!isLiked && targetPost.userId !== currentUser.id && !AI_REEL_CREATORS[targetPost.userId]) {
      await sendPushNotification({
        recipientId: targetPost.userId,
        sender: currentUser,
        type: 'like',
        title: `إعجاب جديد من ${currentUser.fullName}`,
        body: targetPost.caption ? `أعجب بمنشورك: "${targetPost.caption.slice(0, 40)}"` : 'أعجب بمنشورك',
        targetId: targetPost.id,
      });
    }
  };

  const handleRecordVideoView = (post: PostItem) => {
    if (!currentUser) return;
    const targetPost =
      post.repostOf?.postId && postsById[post.repostOf.postId]
        ? postsById[post.repostOf.postId]
        : post;
    if (
      targetPost.mediaType !== 'video' &&
      targetPost.mediaType !== 'ai_reel' &&
      targetPost.type !== 'reel'
    ) {
      return;
    }
    if (viewedVideosSessionRef.current.has(targetPost.id)) return;
    viewedVideosSessionRef.current.add(targetPost.id);

    if (targetPost.isAiCatalog && !postsById[targetPost.id]) {
      return;
    }

    runTransaction(ref(db, `posts/${targetPost.id}/viewsCount`), (count) => (count || 0) + 1).catch(
      () => undefined
    );
    update(ref(db, `posts/${targetPost.id}/viewedBy`), {
      [currentUser.id]: true,
    }).catch(() => undefined);
  };

  const handleAddComment = async (
    post: PostItem,
    commentText: string,
    replyTarget?: { parentId: string; replyToUserId: string }
  ) => {
    if (!currentUser) return;
    await ensureAiCatalogPostExists(post);
    const cRef = push(ref(db, `posts/${post.id}/comments`));
    await set(cRef, {
      id: cRef.key || String(Date.now()),
      userId: currentUser.id,
      text: commentText,
      ...(replyTarget
        ? {
            parentId: replyTarget.parentId,
            replyToUserId: replyTarget.replyToUserId,
          }
        : {}),
      createdAt: Date.now(),
    });

    if (replyTarget && replyTarget.replyToUserId !== currentUser.id && !AI_REEL_CREATORS[replyTarget.replyToUserId]) {
      await sendPushNotification({
        recipientId: replyTarget.replyToUserId,
        sender: currentUser,
        type: 'comment',
        title: `رد جديد من ${currentUser.fullName} على تعليقك`,
        body: commentText,
        targetId: post.id,
      });
    } else if (post.userId !== currentUser.id && !AI_REEL_CREATORS[post.userId]) {
      await sendPushNotification({
        recipientId: post.userId,
        sender: currentUser,
        type: 'comment',
        title: `تعليق جديد من ${currentUser.fullName}`,
        body: commentText,
        targetId: post.id,
      });
    }

    const mentionedUsers = extractMentionedUsers(commentText, usersList);
    for (const target of mentionedUsers) {
      if (
        target.id !== currentUser.id &&
        !target.isOfficial &&
        target.id !== replyTarget?.replyToUserId
      ) {
        await sendPushNotification({
          recipientId: target.id,
          sender: currentUser,
          type: 'mention',
          title: `أشار إليك ${currentUser.fullName} في تعليق`,
          body: commentText,
          targetId: post.id,
        });
      }
    }
  };

  const handleToggleCommentLike = async (post: PostItem, comment: PostComment) => {
    if (!currentUser) return;
    await ensureAiCatalogPostExists(post);
    const isLiked = Boolean(comment.likes?.[currentUser.id]);
    await update(ref(db, `posts/${post.id}/comments/${comment.id}/likes`), {
      [currentUser.id]: isLiked ? null : true,
    });

    if (!isLiked && comment.userId !== currentUser.id && !AI_REEL_CREATORS[comment.userId]) {
      await sendPushNotification({
        recipientId: comment.userId,
        sender: currentUser,
        type: 'like',
        title: `أعجب ${currentUser.fullName} بتعليقك`,
        body: comment.text,
        targetId: post.id,
      });
    }
  };

  const handleReactComment = async (
    post: PostItem,
    comment: PostComment,
    reaction: CommentReactionKey
  ) => {
    if (!currentUser) return;
    await ensureAiCatalogPostExists(post);
    const existing = comment.reactions?.[currentUser.id];
    const removing = existing === reaction;
    await update(ref(db, `posts/${post.id}/comments/${comment.id}/reactions`), {
      [currentUser.id]: removing ? null : reaction,
    });

    if (!removing && comment.userId !== currentUser.id && !AI_REEL_CREATORS[comment.userId]) {
      const legacyMap: Record<string, string> = {
        heart: '❤️',
        star: '⭐',
        flame: '🔥',
        clap: '👏',
        smile: '😂',
      };
      const emojiDisplay = legacyMap[reaction] || reaction;
      await sendPushNotification({
        recipientId: comment.userId,
        sender: currentUser,
        type: 'like',
        title: `تفاعل ${currentUser.fullName} مع تعليقك`,
        body: `${emojiDisplay} "${comment.text.slice(0, 40)}"`,
        targetId: post.id,
      });
    }
  };

  const handleToggleSave = async (postId: string) => {
    if (!currentUser) return;
    const isSaved = Boolean(currentUser.savedPostIds?.[postId]);
    await update(ref(db, `users/${currentUser.id}/savedPostIds`), {
      [postId]: isSaved ? null : true,
    });
    showToast(isSaved ? tr('تمت الإزالة من العناصر المحفوظة', 'Removed from Saved') : tr('تم الحفظ في العناصر المحفوظة', 'Saved'));
  };

  const handleToggleFollow = async (targetId: string) => {
    if (!currentUser || targetId === currentUser.id) return;
    const isFollowing = Boolean(currentUser.followingIds?.[targetId]);
    const targetUser = mergedUsersMap[targetId];

    if (AI_REEL_CREATORS[targetId]) {
      await update(ref(db, `users/${currentUser.id}/followingIds`), {
        [targetId]: isFollowing ? null : true,
      });
      return;
    }

    if (isFollowing) {
      await update(ref(db, `users/${currentUser.id}/followingIds`), {
        [targetId]: null,
      });
      await update(ref(db, `users/${targetId}/followerIds`), {
        [currentUser.id]: null,
      });
      await runTransaction(ref(db, `users/${targetId}/followersCount`), (count) => {
        const next = (count || 0) - 1;
        return Math.max(0, next);
      });
      return;
    }

    if (targetUser?.isPrivate) {
      const isRequested = Boolean(targetUser.followRequestIds?.[currentUser.id]);
      await update(ref(db, `users/${targetId}/followRequestIds`), {
        [currentUser.id]: isRequested ? null : true,
      });

      if (!isRequested && !targetUser.isOfficial) {
        await sendPushNotification({
          recipientId: targetId,
          sender: currentUser,
          type: 'follow_request',
          title: tr(
            `${currentUser.fullName} يطلب متابعتك`,
            `${currentUser.fullName} requested to follow you`
          ),
          body: `@${currentUser.username}`,
          targetId: currentUser.id,
        });
      }

      showToast(
        isRequested
          ? tr('تم إلغاء طلب المتابعة', 'Follow request canceled')
          : tr('تم إرسال طلب المتابعة', 'Follow request sent')
      );
      return;
    }

    await update(ref(db, `users/${currentUser.id}/followingIds`), {
      [targetId]: true,
    });
    await update(ref(db, `users/${targetId}/followerIds`), {
      [currentUser.id]: true,
    });
    await runTransaction(ref(db, `users/${targetId}/followersCount`), (count) => {
      const next = (count || 0) + 1;
      return Math.max(0, next);
    });

    await sendPushNotification({
      recipientId: targetId,
      sender: currentUser,
      type: 'follow',
      title: `${currentUser.fullName} بدأ بمتابعتك`,
      body: `@${currentUser.username}`,
      targetId: currentUser.id,
    });
  };

  const handleRespondFollowRequest = async (requesterId: string, accept: boolean) => {
    if (!currentUser || !requesterId) return;
    await update(ref(db, `users/${currentUser.id}/followRequestIds`), {
      [requesterId]: null,
    });

    if (accept) {
      const alreadyFollower = Boolean(currentUser.followerIds?.[requesterId]);
      await update(ref(db, `users/${requesterId}/followingIds`), {
        [currentUser.id]: true,
      });
      await update(ref(db, `users/${currentUser.id}/followerIds`), {
        [requesterId]: true,
      });
      if (!alreadyFollower) {
        await runTransaction(ref(db, `users/${currentUser.id}/followersCount`), (count) =>
          Math.max(0, (count || 0) + 1)
        );
      }
      const requester = usersMap[requesterId];
      if (requester && !requester.isOfficial) {
        await sendPushNotification({
          recipientId: requesterId,
          sender: currentUser,
          type: 'follow',
          title: tr(
            `${currentUser.fullName} وافق على طلب متابعتك`,
            `${currentUser.fullName} accepted your follow request`
          ),
          body: `@${currentUser.username}`,
          targetId: currentUser.id,
        });
      }
      showToast(tr('تم قبول طلب المتابعة', 'Follow request accepted'));
    } else {
      showToast(tr('تم رفض طلب المتابعة', 'Follow request declined'));
    }
  };

  const handleToggleAccountPrivacy = async (nextPrivate: boolean) => {
    if (!currentUser) return;
    await update(ref(db, `users/${currentUser.id}`), {
      isPrivate: nextPrivate,
    });

    if (!nextPrivate) {
      const pendingIds = Object.keys(currentUser.followRequestIds || {}).filter(
        (uid) => Boolean(currentUser.followRequestIds?.[uid])
      );
      if (pendingIds.length > 0) {
        const bulkUpdates: Record<string, unknown> = {};
        let newlyAcceptedCount = 0;
        pendingIds.forEach((uid) => {
          bulkUpdates[`users/${currentUser.id}/followRequestIds/${uid}`] = null;
          const requester = usersMap[uid];
          if (
            requester &&
            !requester.isBanned &&
            !currentUser.blockedIds?.[uid] &&
            !requester.blockedIds?.[currentUser.id]
          ) {
            if (!currentUser.followerIds?.[uid]) {
              newlyAcceptedCount += 1;
            }
            bulkUpdates[`users/${uid}/followingIds/${currentUser.id}`] = true;
            bulkUpdates[`users/${currentUser.id}/followerIds/${uid}`] = true;
          }
        });
        await update(ref(db), bulkUpdates);
        if (newlyAcceptedCount > 0) {
          await runTransaction(ref(db, `users/${currentUser.id}/followersCount`), (count) =>
            Math.max(0, (count || 0) + newlyAcceptedCount)
          );
        }
      }
    }

    showToast(
      nextPrivate
        ? tr('تم تحويل حسابك إلى حساب خاص', 'Switched to Private Account')
        : tr('تم تحويل حسابك إلى حساب عام', 'Switched to Public Account')
    );
  };

  const handleReportPost = (post: PostItem) => {
    const author = usersMap[post.userId];
    setReportTarget({
      targetType: post.type === 'reel' ? 'reel' : 'post',
      targetId: post.id,
      targetUserId: post.userId,
      targetUserName: author?.fullName,
      targetUsername: author?.username,
      previewText: post.caption,
    });
  };

  const handleConfirmRepost = (targetPost: PostItem, rawNote: string) => {
    if (!currentUser) return;
    const cleanNote = rawNote.trim();
    const now = Date.now();
    const postRef = push(ref(db, 'posts'));
    const newPostId = postRef.key || `repost_${now}`;
    const originalUser = mergedUsersMap[targetPost.userId];
    const rootMeta = targetPost.repostOf
      ? targetPost.repostOf
      : {
          postId: targetPost.id,
          authorId: targetPost.userId,
          authorName: originalUser?.fullName || tr('مبدع فلوستا', 'Flosta Creator'),
          authorUsername: originalUser?.username || 'flosta',
          authorAvatar: originalUser?.avatar || '',
          originalCaption: targetPost.caption || '',
          originalType: targetPost.type === 'reel' ? ('reel' as const) : ('post' as const),
          originalCreatedAt: targetPost.createdAt || now,
        };

    const isVideoMedia = targetPost.mediaType === 'video' || targetPost.type === 'reel';
    const optimisticPost: PostItem = {
      id: newPostId,
      userId: currentUser.id,
      type: isVideoMedia ? 'reel' : 'post',
      mediaUrl: targetPost.mediaUrl || '',
      mediaType:
        targetPost.mediaType === 'ai_reel'
          ? 'ai_reel'
          : isVideoMedia
          ? 'video'
          : 'image',
      caption: cleanNote || rootMeta.originalCaption || '',
      repostOf: rootMeta,
      ...(cleanNote ? { repostNote: cleanNote } : {}),
      ...(targetPost.aiReel ? { aiReel: targetPost.aiReel } : {}),
      ...(targetPost.trimStart !== undefined ? { trimStart: targetPost.trimStart } : {}),
      ...(targetPost.trimEnd !== undefined ? { trimEnd: targetPost.trimEnd } : {}),
      ...(targetPost.soundTrack ? { soundTrack: targetPost.soundTrack } : {}),
      likes: {},
      sharesCount: 0,
      repostsCount: 0,
      createdAt: now,
    };

    const mentionedFriends = cleanNote
      ? extractMentionedUsers(cleanNote, usersList).filter(
          (friend) =>
            friend &&
            friend.id !== currentUser.id &&
            !friend.isOfficial &&
            !friend.isVirtualFan
        )
      : [];

    // 1. Instant UI feedback: close modal, update local feed & counter, and show toast immediately
    setRepostTargetPost(null);
    setPosts((prev) => {
      const updated = prev.map((p) => {
        if (p.id !== targetPost.id) return p;
        return {
          ...p,
          repostedBy: { ...(p.repostedBy || {}), [currentUser.id]: true },
          repostsCount: Math.max(1, (p.repostsCount || 0) + 1),
        };
      });
      return [optimisticPost, ...updated.filter((p) => p.id !== newPostId)];
    });

    showToast(
      mentionedFriends.length > 0
        ? tr(
            `تمت إعادة النشر وإرسال إشعار منشن إلى ${mentionedFriends.length} من أصدقائك`,
            `Reposted & notified ${mentionedFriends.length} mentioned friend(s)`
          )
        : tr('تمت إعادة النشر بنجاح على حسابك', 'Reposted to your feed!')
    );

    // 2. Sync to Firebase RTDB & dispatch all notifications in parallel in the background
    const notificationTasks: Promise<unknown>[] = [];

    if (
      targetPost.userId &&
      targetPost.userId !== currentUser.id &&
      !AI_REEL_CREATORS[targetPost.userId]
    ) {
      notificationTasks.push(
        sendPushNotification({
          recipientId: targetPost.userId,
          sender: currentUser,
          type: 'repost',
          title: tr(
            `أعاد ${currentUser.fullName} نشر ${isVideoMedia ? 'الريلز' : 'منشورك'}`,
            `${currentUser.fullName} reposted your ${isVideoMedia ? 'reel' : 'post'}`
          ),
          body: cleanNote || rootMeta.originalCaption || tr('إعادة نشر جديدة', 'New repost'),
          targetId: newPostId,
        })
      );
    }

    if (
      rootMeta.authorId &&
      rootMeta.authorId !== targetPost.userId &&
      rootMeta.authorId !== currentUser.id &&
      !AI_REEL_CREATORS[rootMeta.authorId]
    ) {
      notificationTasks.push(
        sendPushNotification({
          recipientId: rootMeta.authorId,
          sender: currentUser,
          type: 'repost',
          title: tr(
            `أعاد ${currentUser.fullName} نشر ${isVideoMedia ? 'الريلز' : 'منشورك'}`,
            `${currentUser.fullName} reposted your ${isVideoMedia ? 'reel' : 'post'}`
          ),
          body: cleanNote || rootMeta.originalCaption || tr('إعادة نشر جديدة', 'New repost'),
          targetId: newPostId,
        })
      );
    }

    for (const friend of mentionedFriends) {
      notificationTasks.push(
        sendPushNotification({
          recipientId: friend.id,
          sender: currentUser,
          type: 'mention',
          title: tr(
            `أشار إليك ${currentUser.fullName} في إعادة نشر`,
            `${currentUser.fullName} mentioned you in a repost`
          ),
          body: cleanNote,
          targetId: newPostId,
        })
      );
    }

    void Promise.allSettled([
      set(postRef, JSON.parse(JSON.stringify(optimisticPost))),
      update(ref(db, `posts/${targetPost.id}/repostedBy`), {
        [currentUser.id]: true,
      }),
      runTransaction(ref(db, `posts/${targetPost.id}/repostsCount`), (cnt) =>
        Math.max(1, (cnt || 0) + 1)
      ),
      ...notificationTasks,
    ]).then(([createResult]) => {
      if (createResult.status === 'rejected') {
        setPosts((prev) => prev.filter((p) => p.id !== newPostId));
        showToast(tr('تعذر حفظ إعادة النشر، حاول مرة أخرى', 'Failed to save repost, please try again'));
      }
    });
  };

  const handleDeletePost = async (post: PostItem) => {
    if (!currentUser) return;
    const isAdmin = isPrimaryAdminUser(currentUser);
    if (post.userId !== currentUser.id && !isAdmin) return;
    try {
      await remove(ref(db, `posts/${post.id}`));
      let clawedBackDaily = false;

      // Auto-deduct the 20 daily points if a user deletes an original reel within 24 hours
      if (post.type === 'reel' && !post.repostOf && Date.now() - post.createdAt < 24 * 60 * 60 * 1000) {
        const postDayKey = getTodayDayKey(post.createdAt);
        const remainingTodayReels = posts.filter(
          (p) =>
            p.id !== post.id &&
            p.userId === post.userId &&
            p.type === 'reel' &&
            !p.repostOf &&
            getTodayDayKey(p.createdAt) === postDayKey
        ).length;

        if (remainingTodayReels < DAILY_REELS_TARGET) {
          const txRes = await runTransaction(ref(db, `users/${post.userId}`), (userObj) => {
            if (!userObj || typeof userObj !== 'object') return userObj;
            const u = userObj as FlostaUser;
            if (u.dailyReelTask?.dayKey !== postDayKey || !u.dailyReelTask?.rewarded) {
              return;
            }
            return {
              ...u,
              points: Math.max(0, Number(u.points || 0) - DAILY_REELS_REWARD_POINTS),
              dailyReelTask: {
                dayKey: postDayKey,
                rewarded: false,
                clawedBack: true,
                rewardedAt: u.dailyReelTask.rewardedAt || Date.now(),
              },
            };
          });
          clawedBackDaily = Boolean(txRes.committed);
        }
      }

      if (detailPostId === post.id) setDetailPostId(null);
      if (commentsPostId === post.id) setCommentsPostId(null);
      showToast(
        clawedBackDaily
          ? 'تم حذف الريلز وخصم 20 نقطة تلقائياً لحذفه خلال 24 ساعة'
          : post.type === 'reel'
          ? 'تم حذف الريلز بنجاح'
          : 'تم حذف المنشور بنجاح'
      );
    } catch {
      showToast('تعذر الحذف الآن، حاول مرة أخرى');
    }
  };

  const handleToggleBlockUser = async (targetUserId: string) => {
    if (!currentUser || targetUserId === currentUser.id) return;
    const isBlocked = Boolean(currentUser.blockedIds?.[targetUserId]);
    await update(ref(db, `users/${currentUser.id}/blockedIds`), {
      [targetUserId]: isBlocked ? null : true,
    });

    if (!isBlocked) {
      const wasFollowing = Boolean(currentUser.followingIds?.[targetUserId]);
      if (wasFollowing) {
        await update(ref(db, `users/${currentUser.id}/followingIds`), {
          [targetUserId]: null,
        });
        await update(ref(db, `users/${targetUserId}/followerIds`), {
          [currentUser.id]: null,
        });
        await runTransaction(ref(db, `users/${targetUserId}/followersCount`), (count) =>
          Math.max(0, (count || 0) - 1)
        );
      }
      if (detailPostId && posts.find((p) => p.id === detailPostId)?.userId === targetUserId) {
        setDetailPostId(null);
      }
      if (commentsPostId && posts.find((p) => p.id === commentsPostId)?.userId === targetUserId) {
        setCommentsPostId(null);
      }
    }

    showToast(isBlocked ? 'تم إلغاء حظر المستخدم' : 'تم حظر المستخدم بنجاح');
  };

  const handleOpenUserStory = (userId: string, storyId?: string) => {
    const userStories = storiesByUser[userId] || [];
    if (storyId && !userStories.some((s) => s.id === storyId)) {
      showToast(tr('انتهت صلاحية هذه القصة (24 ساعة)', 'This story has expired (24h)'));
      return;
    }
    if (userStories.length === 0 || !currentUser) return;
    if (userId !== currentUser.id && !canViewUserContent(currentUser, usersMap[userId])) {
      showToast(
        tr(
          'هذا الحساب خاص، تابعه أولاً لمشاهدة قصصه',
          'This account is private. Follow to view their stories'
        )
      );
      return;
    }
    setCommentsPostId(null);

    if (userId === currentUser.id) {
      setStoryViewerState({
        groups: [userStories],
        initialGroupIndex: 0,
        initialStoryId: storyId,
      });
      return;
    }

    const friendAuthorIds = Array.from(new Set(stories.map((s) => s.userId))).filter(
      (uid) =>
        uid !== currentUser.id &&
        !usersMap[uid]?.isBanned &&
        !currentUser.blockedIds?.[uid] &&
        !usersMap[uid]?.blockedIds?.[currentUser.id] &&
        canViewUserContent(currentUser, usersMap[uid]) &&
        (storiesByUser[uid]?.length || 0) > 0
    );
    friendAuthorIds.sort((a, b) => {
      const aViewed = (storiesByUser[a] || []).every((s) => Boolean(s.viewers?.[currentUser.id]));
      const bViewed = (storiesByUser[b] || []).every((s) => Boolean(s.viewers?.[currentUser.id]));
      if (aViewed === bViewed) return 0;
      return aViewed ? 1 : -1;
    });

    const groups = friendAuthorIds.map((uid) => storiesByUser[uid]);
    const idx = friendAuthorIds.indexOf(userId);
    setStoryViewerState({
      groups: groups.length > 0 ? groups : [userStories],
      initialGroupIndex: idx >= 0 ? idx : 0,
      initialStoryId: storyId,
    });
  };

  const handleStartLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    // Request camera & microphone immediately within the synchronous user gesture
    let capturedStream: MediaStream | null = null;
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      const attempts: MediaStreamConstraints[] = [
        { video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true },
        { video: true, audio: true },
        { video: true, audio: false },
        { video: false, audio: true },
      ];
      for (const c of attempts) {
        try {
          capturedStream = await navigator.mediaDevices.getUserMedia(c);
          break;
        } catch {
          // Try softer fallback constraints
        }
      }
    }

    try {
      const streamRef = push(ref(db, 'liveStreams'));
      const stream: LiveStream = {
        id: streamRef.key || String(Date.now()),
        hostId: currentUser.id,
        title: liveTitle.trim() || `بث مباشر مع ${currentUser.fullName}`,
        active: true,
        viewersCount: 1,
        likesCount: 0,
        hostCameraOff: !capturedStream || capturedStream.getVideoTracks().length === 0,
        hostMuted: false,
        startedAt: Date.now(),
      };
      await set(streamRef, stream);
      setStartLiveModalOpen(false);
      setLiveTitle('');
      setPreacquiredLiveStream(capturedStream);
      setActiveLive(stream);

      // Notify all followers via push notification
      notifyFollowersOfLive(currentUser, stream.id, stream.title).catch(() => undefined);
    } catch {
      capturedStream?.getTracks().forEach((t) => t.stop());
      showToast('تعذر بدء البث المباشر الآن، حاول مرة أخرى.');
    }
  };

  const handleStartCall = async (partnerId: string, mode: 'audio' | 'video') => {
    if (!currentUser) return;
    const partner = usersMap[partnerId];
    if (!partner) return;
    const callRef = push(ref(db, 'calls'));
    const callObj: CallSession = {
      id: callRef.key || String(Date.now()),
      callerId: currentUser.id,
      calleeId: partnerId,
      mode,
      status: 'ringing',
      participants: {
        [currentUser.id]: { name: currentUser.fullName, muted: false, cameraOff: mode === 'audio' },
        [partnerId]: { name: partner.fullName, muted: false, cameraOff: mode === 'audio' },
      },
      createdAt: Date.now(),
    };
    await set(callRef, callObj);
    setActiveCall(callObj);

    if (!partner.isOfficial) {
      await sendPushNotification({
        recipientId: partner.id,
        sender: currentUser,
        type: 'call',
        title: mode === 'video' ? `مكالمة فيديو من ${currentUser.fullName}` : `مكالمة صوتية من ${currentUser.fullName}`,
        body: 'يتصل بك الآن عبر فلوستا',
        targetId: callObj.id,
      });
    }
  };

  const openShareModal = (target: {
    postId?: string;
    authorId?: string;
    authorName?: string;
    authorUsername?: string;
    type: 'post' | 'reel' | 'live';
    mediaType?: 'image' | 'video' | 'ai_reel';
    mediaUrl?: string;
    title: string;
    text: string;
  }) => {
    setShareNote('');
    setShareSearch('');
    setSentShareIds({});
    reelDownloadAbortRef.current?.abort();
    reelDownloadAbortRef.current = null;
    setReelDownloadState({ active: false, progress: 0, label: '' });
    setSharePostTarget(target);
  };

  const closeShareModal = () => {
    reelDownloadAbortRef.current?.abort();
    reelDownloadAbortRef.current = null;
    setReelDownloadState({ active: false, progress: 0, label: '' });
    setSharePostTarget(null);
  };

  const handleDownloadSharedReel = async () => {
    if (!sharePostTarget || sharePostTarget.type !== 'reel' || !sharePostTarget.mediaUrl) return;
    if (reelDownloadState.active) return;

    const controller = new AbortController();
    reelDownloadAbortRef.current = controller;
    setReelDownloadState({
      active: true,
      progress: 4,
      label: 'جاري تجهيز الريلز بشعار فلوستا...',
    });

    try {
      const result = await downloadReelWithFlostaWatermark({
        mediaUrl: sharePostTarget.mediaUrl,
        mediaType: sharePostTarget.mediaType || 'video',
        authorUsername: sharePostTarget.authorUsername || 'flosta',
        signal: controller.signal,
        onProgress: (progress, label) => {
          setReelDownloadState({ active: true, progress, label });
        },
      });
      showToast(
        result.watermarked
          ? 'تم تنزيل الريلز مع شعار فلوستا بنجاح'
          : 'تم بدء تنزيل الريلز بنجاح'
      );
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        showToast('تعذر تنزيل الريلز حالياً، حاول مرة أخرى');
      }
    } finally {
      if (reelDownloadAbortRef.current === controller) {
        reelDownloadAbortRef.current = null;
      }
      setReelDownloadState({ active: false, progress: 0, label: '' });
    }
  };

  const handleShareToFriend = async (friendId: string) => {
    if (!currentUser || !sharePostTarget) return;
    const note = shareNote.trim();
    const now = Date.now();
    const chatId = getChatId(currentUser.id, friendId);
    const msgRef = push(ref(db, `chats/${chatId}/messages`));
    const msgId = msgRef.key || String(now);

    const payload: Record<string, unknown> = {
      id: msgId,
      senderId: currentUser.id,
      seen: false,
      readBy: { [currentUser.id]: true },
      ...(note ? { text: note } : !sharePostTarget.postId ? { text: sharePostTarget.title } : {}),
      ...(sharePostTarget.postId
        ? {
            sharedPost: {
              postId: sharePostTarget.postId,
              authorId: sharePostTarget.authorId || currentUser.id,
              authorName: sharePostTarget.authorName || 'فلوستا',
              authorUsername: sharePostTarget.authorUsername || 'flosta',
              type: sharePostTarget.type,
              ...(sharePostTarget.mediaType ? { mediaType: sharePostTarget.mediaType } : {}),
              ...(sharePostTarget.mediaUrl ? { mediaUrl: sharePostTarget.mediaUrl } : {}),
              ...(sharePostTarget.text ? { caption: sharePostTarget.text } : {}),
            },
          }
        : sharePostTarget.mediaUrl
        ? { imageUrl: sharePostTarget.mediaUrl }
        : {}),
      createdAt: now,
    };

    await set(msgRef, payload);
    await update(ref(db, `chats/${chatId}`), {
      conversationId: chatId,
      participants: { [currentUser.id]: true, [friendId]: true },
      [`acceptedBy/${currentUser.id}`]: true,
      [`lastReadAt/${currentUser.id}`]: now,
      lastMessageText: note || sharePostTarget.title,
      lastMessageAt: now,
      lastSenderId: currentUser.id,
    }).catch(() => undefined);

    if ((sharePostTarget.type === 'post' || sharePostTarget.type === 'reel') && sharePostTarget.postId) {
      runTransaction(ref(db, `posts/${sharePostTarget.postId}/sharesCount`), (c) => (c || 0) + 1).catch(
        () => undefined
      );
    }

    setSentShareIds((prev) => ({ ...prev, [friendId]: true }));

    const friend = usersMap[friendId];
    if (friend && !friend.isOfficial) {
      await sendPushNotification({
        recipientId: friendId,
        sender: currentUser,
        type: 'message',
        title: `مشاركة جديدة من ${currentUser.fullName}`,
        body: note || sharePostTarget.title,
        targetId: currentUser.id,
      });
    }
    showToast('تمت المشاركة في المحادثة');
  };

  const handleSelectNotification = async (notif: PushNotificationItem) => {
    if (!currentUser) return;
    await update(ref(db, `notifications/${currentUser.id}/${notif.id}`), { read: true });
    setNotificationsOpen(false);
    setPushBanner(null);

    if (notif.type === 'report_result' || notif.officialMessage) {
      setReportDecisionModal({
        title: notif.title,
        message: notif.officialMessage || notif.body,
        decision: notif.officialDecision,
      });
    } else if (notif.type === 'message' || notif.type === 'call') {
      setChatPartnerId(notif.senderId);
      setChatOpen(true);
    } else if (notif.type === 'live' && notif.targetId) {
      const foundStream = liveStreams.find((l) => l.id === notif.targetId);
      if (foundStream) {
        setActiveLive(foundStream);
      } else {
        showToast('انتهى هذا البث المباشر');
      }
    } else if (
      (notif.type === 'like' || notif.type === 'comment' || notif.type === 'repost') &&
      notif.targetId
    ) {
      const targetPost = visiblePosts.find((p) => p.id === notif.targetId);
      if (targetPost) {
        if (notif.type === 'repost' && targetPost.type === 'post') {
          setDetailPostId(targetPost.id);
        } else {
          openPostInReels(targetPost);
        }
      } else {
        setDetailPostId(notif.targetId);
      }
    } else if (notif.type === 'story_reaction' || notif.type === 'story_question') {
      handleOpenUserStory(notif.targetId || currentUser.id, notif.storyId);
    } else if (notif.type === 'mention') {
      const targetPost = notif.targetId
        ? visiblePosts.find((p) => p.id === notif.targetId)
        : undefined;
      if (targetPost) {
        openPostInReels(targetPost);
      } else if (notif.targetId && storiesByUser[notif.targetId]?.length) {
        handleOpenUserStory(notif.targetId, notif.storyId);
      } else {
        openUserProfile(notif.senderId);
      }
    } else if (notif.type === 'follow_request') {
      navigateToScreen('profile', null);
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('flosta:open-follow-requests'));
      }, 60);
    } else if (notif.type === 'follow') {
      openUserProfile(notif.senderId);
    }
  };

  const introSplashOverlay =
    introSplashPhase !== 'done' ? (
      <div
        className={`fixed inset-0 z-[100] bg-white dark:bg-black flex flex-col items-center justify-center gap-3.5 pointer-events-none flosta-splash-overlay ${
          introSplashPhase === 'out' ? 'opacity-0' : 'opacity-100'
        }`}
        aria-hidden="true"
      >
        <div className="flosta-splash-logo flex flex-col items-center gap-3">
          <FlostaAppIcon className="w-20 h-20 rounded-[22px] shadow-[0_14px_40px_rgba(217,31,136,0.32)]" />
          <span className="text-xl font-display font-extrabold text-zinc-900 dark:text-white tracking-tight">
            {tr('فلوستا', 'Flosta')}
          </span>
        </div>
      </div>
    ) : null;

  if (booting) {
    return (
      <div className="h-[100dvh] w-screen overflow-hidden bg-white dark:bg-black flex flex-col items-center justify-center gap-4">
        <div className="flosta-splash-logo flex flex-col items-center gap-3">
          <FlostaAppIcon className="w-20 h-20 rounded-[22px] shadow-[0_12px_40px_rgba(217,31,136,0.35)]" />
          <div className="text-center space-y-1">
            <p className="text-lg font-display font-extrabold text-zinc-900 dark:text-white tracking-tight">
              {tr('فلوستا', 'Flosta')}
            </p>
            <p className="text-[11px] text-zinc-500">{tr('جاري الفتح الفوري...', 'Opening instantly...')}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        {introSplashOverlay}
        <AuthScreen
          onSuccess={handleAuthSuccess}
          onQuickSwitch={handleSwitchAccount}
          savedAccounts={savedAccounts}
        />
      </>
    );
  }

  if (currentUser.isBanned) {
    return (
      <div className="min-h-screen bg-white dark:bg-black flex flex-col items-center justify-center p-6 text-center">
        {introSplashOverlay}
        <div className="w-full max-w-sm bg-zinc-50 dark:bg-zinc-950 border border-rose-500/30 rounded-3xl p-6 space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500 dark:text-rose-400 text-2xl font-bold">
            !
          </div>
          <h1 className="text-lg font-display font-bold text-zinc-900 dark:text-white">
            {tr('تم حظر هذا الحساب', 'Account Suspended')}
          </h1>
          <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
            {tr(
              `تم إزالة وحظر حسابك (@${currentUser.username}) لمخالفة قواعد وشروط مجتمع فلوستا.`,
              `Your account (@${currentUser.username}) was suspended for violating Flosta Community Guidelines.`
            )}
          </p>
          {currentUser.bannedReason && (
            <p className="text-[11px] text-rose-600 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl p-2.5">
              {tr('السبب:', 'Reason:')} {currentUser.bannedReason}
            </p>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-11 rounded-xl bg-zinc-200 dark:bg-zinc-900 hover:bg-zinc-300 dark:hover:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-xs font-bold text-zinc-900 dark:text-white transition-colors"
          >
            {tr('تسجيل الخروج', 'Log Out')}
          </button>
        </div>
      </div>
    );
  }

  const updateUploadJob = (jobId: string, patch: Partial<BackgroundUploadJob>) => {
    setUploadJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, ...patch } : j)));
  };

  const handleDismissUploadJob = (jobId: string) => {
    delete uploadPayloadsRef.current[jobId];
    const url = uploadPreviewUrlsRef.current[jobId];
    if (url && url.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
    delete uploadPreviewUrlsRef.current[jobId];
    setUploadJobs((prev) => prev.filter((j) => j.id !== jobId));
  };

  const runBackgroundUploadJob = async (
    jobId: string,
    payload: StartBackgroundUploadPayload,
    uploader: FlostaUser
  ) => {
    try {
      let uploadedMediaUrl = payload.remoteMediaUrl || '';
      if (payload.mediaType !== 'text') {
        if (!payload.selectedBlob && !uploadedMediaUrl) {
          throw new Error('NO_MEDIA');
        }
        if (payload.selectedBlob) {
          uploadedMediaUrl = await uploadToCloudinary(
            payload.selectedBlob,
            payload.mediaType === 'video' ? 'video' : 'image',
            (pct) => {
              updateUploadJob(jobId, {
                progress: Math.min(90, Math.max(8, Math.round(pct * 0.9))),
                status: 'uploading',
              });
            }
          );
        }
        if (
          (payload.kind === 'story' || payload.reelNeedsServerTrim) &&
          payload.mediaType === 'video' &&
          payload.originalVideoDuration > payload.trimEnd - payload.trimStart + 0.4
        ) {
          uploadedMediaUrl = applyCloudinaryVideoTrim(
            uploadedMediaUrl,
            payload.trimStart,
            payload.trimEnd
          );
        }
      }

      updateUploadJob(jobId, { progress: 93, status: 'publishing' });

      const now = Date.now();
      if (payload.kind === 'story') {
        let drawingUrl = '';
        if (payload.storyExtras?.drawingDataUrl) {
          drawingUrl = await uploadDataUrlToCloudinary(
            payload.storyExtras.drawingDataUrl,
            'image'
          );
        }

        const storyExtras = payload.storyExtras;
        const captionMentioned = extractMentionedUsers(payload.caption, usersList);
        const allMentionUsernames = Array.from(
          new Set([
            ...(storyExtras?.mentionStickers || []).map((m) => m.username),
            ...captionMentioned.map((u) => u.username),
          ])
        );

        const textLayers = storyExtras?.textLayers || [];
        const firstText = textLayers[0];
        const storyRef = push(ref(db, 'stories'));
        const storyId = storyRef.key || String(now);
        const storyPayload: StoryItem = {
          id: storyId,
          userId: uploader.id,
          mediaUrl: payload.mediaType === 'text' ? '' : uploadedMediaUrl,
          mediaType: payload.mediaType,
          caption: payload.caption,
          ...(payload.mediaType === 'text'
            ? { bgGradient: storyExtras?.bgGradient }
            : {}),
          ...(storyExtras?.filterCss && storyExtras.filterCss !== 'none'
            ? { filterCss: storyExtras.filterCss }
            : {}),
          ...(payload.mediaType === 'video'
            ? { trimStart: payload.trimStart, trimEnd: payload.trimEnd }
            : {}),
          ...(payload.selectedSound ? { soundTrack: payload.selectedSound } : {}),
          ...(textLayers.length > 0 ? { textLayers } : {}),
          ...(firstText
            ? {
                overlayText: firstText.text,
                overlayColor: firstText.color,
                overlayPosition:
                  firstText.y < 35 ? 'top' : firstText.y > 65 ? 'bottom' : 'center',
                overlayStyle:
                  firstText.bgStyle === 'neon' ? 'solid' : firstText.bgStyle,
                overlaySize:
                  firstText.scale >= 1.25
                    ? 'lg'
                    : firstText.scale <= 0.85
                    ? 'sm'
                    : 'md',
              }
            : {}),
          ...(drawingUrl ? { drawingUrl } : {}),
          ...(allMentionUsernames.length > 0
            ? { mentions: allMentionUsernames }
            : {}),
          ...(storyExtras?.mentionStickers && storyExtras.mentionStickers.length > 0
            ? { mentionStickers: storyExtras.mentionStickers }
            : {}),
          ...(storyExtras?.questionEnabled
            ? {
                questionSticker: {
                  prompt: storyExtras.questionPrompt || 'اسألني سؤالاً',
                  color: storyExtras.questionColor,
                  x: storyExtras.questionPos.x,
                  y: storyExtras.questionPos.y,
                  scale: storyExtras.questionPos.scale,
                },
              }
            : {}),
          ...(storyExtras?.sharedQa
            ? {
                sharedQaCard: {
                  ...storyExtras.sharedQa,
                  x: storyExtras.sharedQaPos.x,
                  y: storyExtras.sharedQaPos.y,
                  scale: storyExtras.sharedQaPos.scale,
                },
              }
            : {}),
          likes: {},
          createdAt: now,
          expiresAt: now + 24 * 60 * 60 * 1000,
        };
        await set(storyRef, storyPayload);

        const mentionedTextUsers = extractMentionedUsers(
          textLayers.map((l) => l.text).join(' '),
          usersList
        );
        const notifyMap = new Map<string, FlostaUser>();
        for (const u of [...captionMentioned, ...mentionedTextUsers]) {
          if (u.id !== uploader.id && !u.isOfficial && !u.isVirtualFan) {
            notifyMap.set(u.id, u);
          }
        }
        for (const uname of (storyExtras?.mentionStickers || []).map((m) => m.username)) {
          const matched = usersList.find(
            (u) => u.username.toLowerCase() === uname.toLowerCase()
          );
          if (
            matched &&
            matched.id !== uploader.id &&
            !matched.isOfficial &&
            !matched.isVirtualFan
          ) {
            notifyMap.set(matched.id, matched);
          }
        }
        for (const target of notifyMap.values()) {
          sendPushNotification({
            recipientId: target.id,
            sender: uploader,
            type: 'mention',
            title: `ذكرك ${uploader.fullName} في قصته`,
            body:
              textLayers[0]?.text ||
              payload.caption ||
              'أشار إليك داخل قصة جديدة في فلوستا',
            targetId: uploader.id,
            storyId,
          }).catch(() => undefined);
        }
      } else {
        const postRef = push(ref(db, 'posts'));
        const postId = postRef.key || String(now);
        const isReel = payload.kind === 'reel';
        const isVideo = payload.mediaType === 'video';

        let boostLikes: Record<string, boolean> = {};
        let boostBaseLikesCount = 0;
        let boostComments: Record<string, PostComment> = {};
        let boostShares = 0;
        let boostViews = 0;
        let autoBoosted = false;

        if (isReel) {
          const allPostsSnap = await get(ref(db, 'posts'));
          const allReelsList = normalizePostsList(allPostsSnap.val()).filter(
            (p) =>
              p.type === 'reel' &&
              !p.repostOf &&
              !p.isAiCatalog &&
              !(p.id || '').startsWith('ai_reel_')
          );
          const totalReelsCount = allReelsList.length;

          if (totalReelsCount < FIRST_REELS_BOOST_LIMIT) {
            const engagement = buildCreatorReelEngagement(totalReelsCount + 1, now);
            boostLikes = engagement.likes;
            boostBaseLikesCount = engagement.baseLikesCount;
            boostComments = engagement.comments;
            boostShares = engagement.sharesCount;
            boostViews = engagement.viewsCount;
            autoBoosted = true;
          }

          const todayKey = getTodayDayKey(now);
          const userTodayReelsBefore = allReelsList.filter(
            (p) => p.userId === uploader.id && getTodayDayKey(p.createdAt) === todayKey
          ).length;

          if (userTodayReelsBefore + 1 >= DAILY_REELS_TARGET) {
            await runTransaction(ref(db, `users/${uploader.id}`), (userObj) => {
              if (!userObj || typeof userObj !== 'object') return userObj;
              const u = userObj as FlostaUser;
              if (u.dailyReelTask?.dayKey === todayKey && u.dailyReelTask?.rewarded) {
                return u;
              }
              return {
                ...u,
                points: Number(u.points || 0) + DAILY_REELS_REWARD_POINTS,
                dailyReelTask: {
                  dayKey: todayKey,
                  rewarded: true,
                  rewardedAt: Date.now(),
                },
              };
            });
          }
        }

        await set(postRef, {
          id: postId,
          userId: uploader.id,
          type: payload.kind,
          mediaUrl: uploadedMediaUrl,
          mediaType: isVideo ? 'video' : 'image',
          caption: payload.caption,
          ...(isVideo ? { trimStart: payload.trimStart, trimEnd: payload.trimEnd } : {}),
          ...(payload.selectedSound ? { soundTrack: payload.selectedSound } : {}),
          likes: boostLikes,
          baseLikesCount: boostBaseLikesCount,
          ...(Object.keys(boostComments).length > 0 ? { comments: boostComments } : {}),
          sharesCount: boostShares,
          viewsCount: boostViews,
          ...(autoBoosted ? { autoBoosted: true } : {}),
          createdAt: now,
        });

        const captionMentions = extractMentionedUsers(payload.caption, usersList);
        for (const target of captionMentions) {
          if (target.id !== uploader.id && !target.isOfficial && !target.isVirtualFan) {
            sendPushNotification({
              recipientId: target.id,
              sender: uploader,
              type: 'mention',
              title: `أشار إليك ${uploader.fullName} في ${isReel ? 'ريلز' : 'منشور'}`,
              body: payload.caption,
              targetId: postId,
            }).catch(() => undefined);
          }
        }
      }

      updateUploadJob(jobId, { progress: 100, status: 'done' });
      showToast(
        payload.kind === 'story'
          ? tr('تم نشر القصة لمدة 24 ساعة', 'Story shared for 24 hours')
          : payload.kind === 'reel'
          ? tr('تم نشر مقطع الريلز بنجاح', 'Reel published!')
          : tr('تم نشر المنشور بنجاح', 'Post shared!')
      );

      window.setTimeout(() => {
        handleDismissUploadJob(jobId);
      }, 2400);
    } catch {
      updateUploadJob(jobId, {
        status: 'error',
        errorMessage: tr('فشل النشر، أعد المحاولة', 'Upload failed, tap retry'),
      });
      showToast(tr('تعذر إكمال النشر في الخلفية', 'Background upload failed'));
    }
  };

  const handleStartBackgroundUpload = (payload: StartBackgroundUploadPayload) => {
    if (!currentUser) return;
    const jobId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let ownedPreview = payload.previewUrl;
    if (payload.selectedBlob) {
      try {
        ownedPreview = URL.createObjectURL(payload.selectedBlob);
        uploadPreviewUrlsRef.current[jobId] = ownedPreview;
      } catch {
        ownedPreview = payload.previewUrl;
      }
    }
    uploadPayloadsRef.current[jobId] = payload;

    const job: BackgroundUploadJob = {
      id: jobId,
      kind: payload.kind,
      mediaType: payload.mediaType,
      previewUrl: ownedPreview,
      progress: payload.mediaType === 'text' ? 40 : 6,
      status: 'uploading',
      caption: payload.caption,
    };
    setUploadJobs((prev) => [job, ...prev]);
    void runBackgroundUploadJob(jobId, payload, currentUser);
  };

  const handleRetryUploadJob = (jobId: string) => {
    if (!currentUser) return;
    const payload = uploadPayloadsRef.current[jobId];
    if (!payload) {
      handleDismissUploadJob(jobId);
      return;
    }
    updateUploadJob(jobId, { progress: 6, status: 'uploading', errorMessage: undefined });
    void runBackgroundUploadJob(jobId, payload, currentUser);
  };

  const handlePublishAiReel = async ({
    aiReel,
    caption,
  }: {
    aiReel: AiReelPayload;
    caption: string;
  }): Promise<string | null> => {
    if (!currentUser) return null;
    try {
      const now = Date.now();
      const postRef = push(ref(db, 'posts'));
      const postId = postRef.key || `ai_user_reel_${now}`;

      const allPostsSnap = await get(ref(db, 'posts'));
      const allReelsList = normalizePostsList(allPostsSnap.val()).filter(
        (p) =>
          p.type === 'reel' &&
          !p.repostOf &&
          !p.isAiCatalog &&
          !(p.id || '').startsWith('ai_reel_')
      );
      const totalReelsCount = allReelsList.length;

      let boostLikes: Record<string, boolean> = {};
      let boostBaseLikesCount = 0;
      let boostComments: Record<string, PostComment> = {};
      let boostShares = 0;
      let boostViews = 0;
      let autoBoosted = false;

      if (totalReelsCount < FIRST_REELS_BOOST_LIMIT) {
        const engagement = buildCreatorReelEngagement(totalReelsCount + 1, now);
        boostLikes = engagement.likes;
        boostBaseLikesCount = engagement.baseLikesCount;
        boostComments = engagement.comments;
        boostShares = engagement.sharesCount;
        boostViews = engagement.viewsCount;
        autoBoosted = true;
      }

      const todayKey = getTodayDayKey(now);
      const userTodayReelsBefore = allReelsList.filter(
        (p) => p.userId === currentUser.id && getTodayDayKey(p.createdAt) === todayKey
      ).length;

      if (userTodayReelsBefore + 1 >= DAILY_REELS_TARGET) {
        await runTransaction(ref(db, `users/${currentUser.id}`), (userObj) => {
          if (!userObj || typeof userObj !== 'object') return userObj;
          const u = userObj as FlostaUser;
          if (u.dailyReelTask?.dayKey === todayKey && u.dailyReelTask?.rewarded) {
            return u;
          }
          return {
            ...u,
            points: Number(u.points || 0) + DAILY_REELS_REWARD_POINTS,
            dailyReelTask: {
              dayKey: todayKey,
              rewarded: true,
              rewardedAt: Date.now(),
            },
          };
        });
      }

      await set(postRef, {
        id: postId,
        userId: currentUser.id,
        type: 'reel',
        mediaUrl: '',
        mediaType: 'ai_reel',
        caption,
        aiReel,
        likes: boostLikes,
        baseLikesCount: boostBaseLikesCount,
        ...(Object.keys(boostComments).length > 0 ? { comments: boostComments } : {}),
        sharesCount: boostShares,
        viewsCount: boostViews,
        ...(autoBoosted ? { autoBoosted: true } : {}),
        createdAt: now,
      });

      setFocusedReelPostId(postId);
      showToast(tr('تم إنشاء ونشر ريلز الذكاء الاصطناعي!', 'AI comedy reel published!'));
      return postId;
    } catch {
      showToast(tr('تعذر نشر ريلز الذكاء الاصطناعي الآن', 'Could not publish AI reel right now'));
      return null;
    }
  };

  const profileTargetUser =
    viewedProfileId && mergedUsersMap[viewedProfileId]
      ? mergedUsersMap[viewedProfileId]
      : currentUser;

  const commentsPost = commentsPostId
    ? allVisiblePostsAndAiReels.find((p) => p.id === commentsPostId) ||
      postsById[commentsPostId] ||
      null
    : null;
  const detailPost = detailPostId
    ? allVisiblePostsAndAiReels.find((p) => p.id === detailPostId) ||
      postsById[detailPostId] ||
      null
    : null;

  // Build unique friend story authors list (unviewed first, then viewed)
  const ownStories = storiesByUser[currentUser.id] || [];
  const ownStoriesAllViewed =
    ownStories.length > 0 && ownStories.every((s) => Boolean(s.viewers?.[currentUser.id]));

  const storyAuthorIds = Array.from(new Set(stories.map((s) => s.userId)))
    .filter(
      (uid) =>
        uid !== currentUser.id &&
        !usersMap[uid]?.isBanned &&
        !currentUser.blockedIds?.[uid] &&
        !usersMap[uid]?.blockedIds?.[currentUser.id] &&
        canViewUserContent(currentUser, usersMap[uid])
    )
    .sort((a, b) => {
      const aViewed = (storiesByUser[a] || []).every((s) => Boolean(s.viewers?.[currentUser.id]));
      const bViewed = (storiesByUser[b] || []).every((s) => Boolean(s.viewers?.[currentUser.id]));
      if (aViewed === bViewed) return 0;
      return aViewed ? 1 : -1;
    });

  const visibleLiveStreams = liveStreams.filter(
    (live) =>
      live.hostId === currentUser.id ||
      (!usersMap[live.hostId]?.isBanned &&
        !currentUser.blockedIds?.[live.hostId] &&
        !usersMap[live.hostId]?.blockedIds?.[currentUser.id] &&
        canViewUserContent(currentUser, usersMap[live.hostId]))
  );

  return (
    <div className="h-[100dvh] w-screen overflow-hidden bg-white dark:bg-black text-zinc-900 dark:text-zinc-100 flex flex-col lg:flex-row overscroll-none">
      {/* Direct Native Gallery Picker for Story "+" */}
      <input
        id="flosta-story-quick-picker"
        ref={storyQuickInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setInitialStoryFile(file);
          setInitialSoundDraft(null);
          setSharedQaDraft(null);
          setCreateInitialKind('story');
          setCreateOpen(true);
        }}
        className="sr-only"
      />

      {/* Direct Native Gallery Picker for Publish / Reel "+" */}
      <input
        id="flosta-create-quick-picker"
        ref={createQuickInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const targetKind =
            createQuickKindRef.current || (activeTab === 'reels' ? 'reel' : 'post');
          createQuickKindRef.current = null;
          setInitialStoryFile(file);
          setInitialSoundDraft(null);
          setSharedQaDraft(null);
          setCreateInitialKind(targetKind);
          setCreateOpen(true);
        }}
        className="sr-only"
      />

      {/* Desktop Side Navigation Rail */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 border-e border-zinc-200 dark:border-zinc-900 bg-white dark:bg-black h-full overflow-y-auto px-4 py-6 justify-between z-30">
        <div className="space-y-6">
          <button
            type="button"
            onClick={() => {
              navigateToScreen('home', null);
            }}
            className="flex items-center gap-2.5 px-3 py-2 text-zinc-900 dark:text-white"
          >
            <FlostaBrandMark className="w-7 h-7" />
            <span className="text-xl font-display font-bold tracking-tight">
              {tr('فلوستا', 'Flosta')}
            </span>
          </button>

          <nav className="space-y-1.5">
            {[
              { id: 'home', label: tr('الرئيسية', 'Home'), icon: <HomeIcon filled={activeTab === 'home'} className="w-6 h-6" /> },
              { id: 'search', label: tr('البحث', 'Search'), icon: <SearchIcon filled={activeTab === 'search'} className="w-6 h-6" /> },
              { id: 'reels', label: tr('الريلز', 'Reels'), icon: <ReelsIcon filled={activeTab === 'reels'} className="w-6 h-6" /> },
              {
                id: 'profile',
                label: tr('الملف الشخصي', 'Profile'),
                icon: <Avatar src={currentUser.avatar} name={currentUser.fullName} size="xs" />,
              },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'home') {
                    handleHomeNavClick();
                    return;
                  }
                  if (activeTab === item.id && (item.id !== 'profile' || !viewedProfileId)) {
                    if (item.id === 'reels') {
                      window.dispatchEvent(new CustomEvent('flosta:reels-refresh'));
                    } else {
                      mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                    return;
                  }
                  if (item.id === 'reels') {
                    void refreshFeedAndAccountData('reels');
                  }
                  navigateToScreen(item.id as NavTab, null);
                }}
                className={`w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm transition-colors ${
                  activeTab === item.id && (item.id !== 'profile' || !viewedProfileId)
                    ? 'bg-zinc-100 dark:bg-zinc-900 font-bold text-zinc-900 dark:text-white'
                    : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900/60 font-medium'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}

            <label
              htmlFor="flosta-create-quick-picker"
              role="button"
              tabIndex={0}
              onClick={() => {
                createQuickKindRef.current = activeTab === 'reels' ? 'reel' : 'post';
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  createQuickKindRef.current = activeTab === 'reels' ? 'reel' : 'post';
                  createQuickInputRef.current?.click();
                }
              }}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900/60 transition-colors cursor-pointer"
            >
              <CreateIcon className="w-6 h-6" />
              <span>{tr('إنشاء محتوى', 'Create')}</span>
            </label>

            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="w-full flex items-center justify-between px-3 py-3 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900/60 transition-colors"
            >
              <span className="flex items-center gap-3.5">
                <MessengerIcon className="w-6 h-6" />
                <span>{tr('المحادثات', 'Messages')}</span>
              </span>
              {unreadMessagesCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#0095F6] text-[11px] font-bold text-white font-mono-num">
                  {unreadMessagesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              className="w-full flex items-center justify-between px-3 py-3 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900/60 transition-colors"
            >
              <span className="flex items-center gap-3.5">
                <BellIcon className="w-6 h-6" />
                <span>{tr('الإشعارات', 'Notifications')}</span>
              </span>
              {unreadNotifsCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-[11px] font-bold text-white font-mono-num">
                  {unreadNotifsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setStartLiveModalOpen(true)}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900/60 transition-colors"
            >
              <LiveRadioIcon className="w-6 h-6 text-rose-500 dark:text-rose-400" />
              <span>{tr('بث مباشر', 'Go Live')}</span>
            </button>

            <button
              type="button"
              onClick={() => setWalletOpen(true)}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900/60 transition-colors"
            >
              <WalletIcon className="w-6 h-6 text-sky-500 dark:text-sky-400" />
              <span>{tr('المحفظة والأرباح', 'Wallet & Earnings')}</span>
            </button>

            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900/60 transition-colors"
            >
              <SparkIcon className="w-6 h-6 text-emerald-500 dark:text-emerald-400" />
              <span>{tr('فريق الدعم الفني', 'Support Team')}</span>
            </button>
          </nav>
        </div>

        <div className="space-y-2.5 pt-4">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="h-9 px-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 flex items-center justify-center gap-1.5 transition-colors"
            >
              {isDark ? <SunIcon className="w-4 h-4 text-amber-400" /> : <MoonIcon className="w-4 h-4 text-sky-500" />}
              <span>{isDark ? tr('فاتح', 'Light') : tr('داكن', 'Dark')}</span>
            </button>
            <button
              type="button"
              onClick={toggleLang}
              className="h-9 px-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 flex items-center justify-center gap-1.5 transition-colors"
            >
              <GlobeIcon className="w-4 h-4 text-[#0095F6]" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setChatPartnerId(OFFICIAL_IDS.AI);
              setChatOpen(true);
            }}
            className="w-full p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 flex items-center gap-2.5 text-start transition-colors"
          >
            <Avatar src={usersMap[OFFICIAL_IDS.AI]?.avatar} name="Flosta AI" size="sm" />
            <div className="min-w-0">
              <UserNameBadge name="Flosta AI" verified className="text-xs font-bold text-zinc-900 dark:text-white" />
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {tr('صمم صورتك أو اسألني', 'Design or ask anything')}
              </p>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content Area (Locked 100dvh Viewport with Pinned Header/Footer & Dedicated Scroll) */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden relative">
        {/* Mobile Top Bar (Instagram Style, Pinned Top) */}
        {activeTab === 'home' && (
          <header className="lg:hidden shrink-0 z-30 h-14 px-3.5 bg-white/95 dark:bg-black/95 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-900 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FlostaBrandMark className="w-6 h-6 text-zinc-900 dark:text-white" />
              <span className="text-lg font-display font-bold text-zinc-900 dark:text-white">
                {tr('فلوستا', 'Flosta')}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={tr('تبديل المظهر', 'Toggle theme')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-700 dark:text-zinc-200"
              >
                {isDark ? <SunIcon className="w-5 h-5 text-amber-400" /> : <MoonIcon className="w-5 h-5 text-sky-500" />}
              </button>

              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                aria-label={tr('فريق الدعم الفني', 'Support')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-sky-500 dark:text-sky-400"
              >
                <SparkIcon className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => setStartLiveModalOpen(true)}
                aria-label={tr('بث مباشر', 'Go Live')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-rose-500 dark:text-rose-400"
              >
                <LiveRadioIcon className="w-6 h-6" />
              </button>

              <button
                type="button"
                onClick={() => setNotificationsOpen(true)}
                aria-label={tr('الإشعارات', 'Notifications')}
                className="relative min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-900 dark:text-white"
              >
                <BellIcon className="w-6 h-6" />
                {unreadNotifsCount > 0 && (
                  <span className="absolute top-1.5 right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 ring-2 ring-white dark:ring-black text-[10px] font-bold text-white font-mono-num flex items-center justify-center">
                    {unreadNotifsCount > 99 ? '99+' : unreadNotifsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setChatPartnerId(null);
                  setChatOpen(true);
                }}
                aria-label={tr('المحادثات', 'Messages')}
                className="relative min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-900 dark:text-white"
              >
                <MessengerIcon className="w-6 h-6" />
                {unreadMessagesCount > 0 && (
                  <span className="absolute top-1.5 right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#0095F6] ring-2 ring-white dark:ring-black text-[10px] font-bold text-white font-mono-num flex items-center justify-center">
                    {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                  </span>
                )}
              </button>
            </div>
          </header>
        )}

        {/* Instagram-Style Background Upload Progress Bar (Non-blocking while browsing) */}
        {uploadJobs.length > 0 && (
          <div
            className={`fixed ${
              activeTab === 'home' ? 'top-[60px] lg:top-3' : 'top-3'
            } inset-x-3 sm:inset-x-auto sm:left-4 sm:w-[340px] z-40 space-y-1.5 pointer-events-none`}
          >
            {uploadJobs.map((job) => (
              <div
                key={job.id}
                className="pointer-events-auto rounded-2xl bg-white/95 dark:bg-zinc-950/95 backdrop-blur-xl border border-zinc-200 dark:border-zinc-800 shadow-2xl px-3 py-2 flex items-center gap-2.5"
              >
                <div className="w-9 h-9 rounded-lg overflow-hidden bg-zinc-100 dark:bg-zinc-900 shrink-0 flex items-center justify-center border border-zinc-200 dark:border-zinc-800">
                  {job.previewUrl && job.mediaType === 'image' ? (
                    <img src={job.previewUrl} alt="" className="w-full h-full object-cover" />
                  ) : job.previewUrl && job.mediaType === 'video' ? (
                    <video src={job.previewUrl} muted playsInline className="w-full h-full object-cover" />
                  ) : (
                    <SparkIcon className="w-4 h-4 text-[#0095F6]" />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold text-zinc-900 dark:text-white truncate">
                      {job.status === 'error'
                        ? job.errorMessage || tr('فشل النشر', 'Upload failed')
                        : job.status === 'done'
                        ? tr('✓ تم النشر بنجاح', '✓ Posted!')
                        : job.status === 'publishing'
                        ? tr('جاري إنهاء النشر...', 'Finishing up...')
                        : job.kind === 'story'
                        ? tr('جاري تنزيل القصة...', 'Posting story...')
                        : job.kind === 'reel'
                        ? tr('جاري تنزيل الريلز...', 'Posting reel...')
                        : tr('جاري تنزيل المنشور...', 'Posting photo...')}
                    </p>
                    <span className="text-[10px] font-mono-num font-bold text-zinc-500 dark:text-zinc-400 shrink-0">
                      {job.status === 'error' ? '!' : `${job.progress}%`}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        job.status === 'error'
                          ? 'bg-rose-500'
                          : job.status === 'done'
                          ? 'bg-emerald-500'
                          : 'bg-gradient-to-r from-[#0095F6] via-fuchsia-500 to-amber-400'
                      }`}
                      style={{ width: `${Math.max(8, job.progress)}%` }}
                    />
                  </div>
                </div>

                {job.status === 'error' && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRetryUploadJob(job.id)}
                      className="px-2 py-1 rounded-lg bg-[#0095F6] hover:bg-[#1877F2] text-[10px] font-bold text-white"
                    >
                      {tr('إعادة', 'Retry')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDismissUploadJob(job.id)}
                      aria-label={tr('إغلاق', 'Dismiss')}
                      className="w-6 h-6 rounded-lg bg-zinc-100 dark:bg-zinc-900 text-zinc-500 hover:text-zinc-900 dark:hover:text-white flex items-center justify-center text-xs"
                    >
                      ✕
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Tab Views */}
        <AppPullToRefreshMain
          scrollRef={mainScrollRef}
          enabled={Boolean(
            currentUser &&
              !chatOpen &&
              !storyViewerState &&
              !activeLive &&
              !activeCall &&
              !createOpen &&
              !walletOpen &&
              !adminRoomOpen &&
              !supportOpen &&
              !notificationsOpen &&
              !commentsPostId &&
              !detailPostId &&
              !reportTarget &&
              !startLiveModalOpen &&
              !sharePostTarget &&
              !addAccountOpen &&
              !reportDecisionModal &&
              !incomingBattleInvite &&
              (activeTab === 'profile' || activeTab === 'search')
          )}
          activeTab={activeTab}
          onRefresh={() =>
            refreshFeedAndAccountData(
              activeTab === 'profile' ? 'profile' : activeTab === 'search' ? 'search' : 'home'
            )
          }
        >
          {activeTab === 'home' && (
            <div className="max-w-[540px] mx-auto w-full">
              {homeRefreshing && (
                <div className="py-2 flex items-center justify-center">
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 shadow-sm">
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-[#0095F6] border-t-transparent animate-spin" />
                    <span>{tr('جاري تحديث الرئيسية...', 'Refreshing Home...')}</span>
                  </div>
                </div>
              )}
              {/* Stories & Live Streams Horizontal Bar */}
              <div className="px-3 py-3 border-b border-zinc-200 dark:border-zinc-900 flex items-center gap-3.5 overflow-x-auto no-scrollbar">
                {/* Active Live Streams First */}
                {visibleLiveStreams.map((live) => {
                  const host = usersMap[live.hostId];
                  return (
                    <button
                      key={live.id}
                      type="button"
                      onClick={() => setActiveLive(live)}
                      className="flex flex-col items-center gap-1.5 shrink-0"
                    >
                      <div className="p-[2.5px] rounded-full bg-gradient-to-tr from-rose-600 via-pink-500 to-amber-500">
                        <div className="p-[2px] rounded-full bg-white dark:bg-black relative">
                          <Avatar src={host?.avatar} name={host?.fullName || tr('مباشر', 'Live')} size="lg" />
                          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-[1px] rounded bg-rose-600 text-[9px] font-bold text-white border border-white dark:border-black">
                            {tr('مباشر', 'LIVE')}
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] text-zinc-700 dark:text-zinc-200 max-w-[68px] truncate">
                        {host?.fullName || tr('بث', 'Live')}
                      </span>
                    </button>
                  );
                })}

                {/* Your Story Slot (tap avatar to view own story if active, or + to open gallery directly) */}
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <div className="relative">
                    <Avatar
                      src={currentUser.avatar}
                      name={currentUser.fullName}
                      size="lg"
                      hasStory={ownStories.length > 0}
                      storyViewed={ownStoriesAllViewed}
                      onClick={() => {
                        if (ownStories.length > 0) {
                          handleOpenUserStory(currentUser.id);
                        } else {
                          storyQuickInputRef.current?.click();
                        }
                      }}
                    />
                    <label
                      htmlFor="flosta-story-quick-picker"
                      onClick={(e) => e.stopPropagation()}
                      aria-label={tr('إضافة قصة', 'Add story')}
                      className="absolute -bottom-0.5 -left-0.5 w-6 h-6 rounded-full bg-[#0095F6] border-2 border-white dark:border-black flex items-center justify-center text-white text-sm font-bold hover:bg-[#1877F2] cursor-pointer active:scale-95 transition-transform shadow-md"
                    >
                      +
                    </label>
                  </div>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 max-w-[68px] truncate">
                    {tr('قصتك', 'Your story')}
                  </span>
                </div>

                {/* Friends Stories (unviewed colorful ring vs viewed subtle ring) */}
                {storyAuthorIds.map((uid) => {
                  const author = usersMap[uid];
                  if (!author) return null;
                  const authorStories = storiesByUser[uid] || [];
                  const allViewed =
                    authorStories.length > 0 &&
                    authorStories.every((s) => Boolean(s.viewers?.[currentUser.id]));
                  return (
                    <button
                      key={uid}
                      type="button"
                      onClick={() => handleOpenUserStory(uid)}
                      className="flex flex-col items-center gap-1.5 shrink-0"
                    >
                      <Avatar
                        src={author.avatar}
                        name={author.fullName}
                        size="lg"
                        hasStory
                        storyViewed={allViewed}
                      />
                      <span
                        className={`text-[11px] max-w-[68px] truncate ${
                          allViewed ? 'text-zinc-400 dark:text-zinc-500' : 'text-zinc-800 dark:text-zinc-200'
                        }`}
                      >
                        {author.fullName}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Feed Posts */}
              <div className="pt-2">
                {feedPosts.length === 0 ? (
                  <div className="py-16 text-center px-4">
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                      {tr('لا توجد منشورات بعد', 'No posts yet')}
                    </p>
                    <p className="text-xs text-zinc-500 mt-1">
                      {tr('كن أول من ينشر صورة في فلوستا', 'Be the first to share a moment on Flosta')}
                    </p>
                  </div>
                ) : (
                  <>
                    {displayedFeedPosts.map((post) => {
                      const effectiveAuthorId = post.repostOf?.authorId || post.userId;
                      return (
                        <PostCard
                          key={post.id}
                          post={post}
                          author={usersMap[post.userId]}
                          originalPost={post.repostOf?.postId ? postsById[post.repostOf.postId] : undefined}
                          originalAuthor={
                            post.repostOf?.authorId ? mergedUsersMap[post.repostOf.authorId] : undefined
                          }
                          users={usersList}
                          currentUser={currentUser}
                          hasStory={(storiesByUser[effectiveAuthorId] || []).length > 0}
                          isSaved={Boolean(currentUser.savedPostIds?.[post.id])}
                          onToggleLike={handleToggleLike}
                          onOpenComments={(p) => setCommentsPostId(p.id)}
                          onSharePost={(p) => {
                            const author = mergedUsersMap[p.userId];
                            openShareModal({
                              postId: p.id,
                              authorId: p.userId,
                              authorName: author?.fullName || 'فلوستا',
                              authorUsername: author?.username || 'flosta',
                              type: 'post',
                              mediaType: p.mediaType,
                              mediaUrl: p.mediaUrl,
                              title: `منشور من ${author?.fullName || 'فلوستا'}`,
                              text: p.caption || '',
                            });
                          }}
                          onToggleSave={handleToggleSave}
                          onReportPost={handleReportPost}
                          onDeletePost={handleDeletePost}
                          onRecordView={handleRecordVideoView}
                          onRepostPost={setRepostTargetPost}
                          onBlockUser={handleToggleBlockUser}
                          onOpenStory={handleOpenUserStory}
                          onOpenReels={openPostInReels}
                          onOpenProfile={openUserProfile}
                        />
                      );
                    })}
                    {feedRenderLimit < feedPosts.length && (
                      <div ref={feedSentinelRef} className="h-12 flex items-center justify-center">
                        <span className="w-5 h-5 rounded-full border-2 border-zinc-700 border-t-zinc-300 animate-spin" />
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {activeTab === 'search' && (
            <SearchView
              users={usersList}
              currentUser={currentUser}
              onToggleFollow={handleToggleFollow}
              onOpenProfile={openUserProfile}
              onOpenChat={(uid) => {
                setChatPartnerId(uid);
                setChatOpen(true);
              }}
            />
          )}

          {activeTab === 'reels' && (
            <ReelsView
              reels={reelsForView}
              postsById={postsById}
              initialReelId={focusedReelPostId}
              usersMap={mergedUsersMap}
              currentUser={currentUser}
              onToggleLike={handleToggleLike}
              onOpenComments={(p) => setCommentsPostId(p.id)}
              onSharePost={(p) => {
                const author = mergedUsersMap[p.userId];
                openShareModal({
                  postId: p.id,
                  authorId: p.userId,
                  authorName: author?.fullName || tr('فلوستا', 'Flosta'),
                  authorUsername: author?.username || 'flosta',
                  type: 'reel',
                  mediaType: p.mediaType,
                  mediaUrl: p.mediaUrl,
                  title: `ريلز من ${author?.fullName || 'فلوستا'}`,
                  text: p.caption || '',
                });
              }}
              onToggleSave={handleToggleSave}
              onToggleFollow={handleToggleFollow}
              onBlockUser={handleToggleBlockUser}
              onOpenReport={setReportTarget}
              onDeleteReel={handleDeletePost}
              onRecordView={handleRecordVideoView}
              onRepostReel={setRepostTargetPost}
              onRefresh={() => refreshFeedAndAccountData('reels')}
              onUseSound={(sound, targetKind) => {
                setInitialSoundDraft(sound);
                setInitialStoryFile(null);
                setSharedQaDraft(null);
                setCreateInitialKind(targetKind);
                setCreateOpen(true);
              }}
              onOpenProfile={openUserProfile}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              profileUser={profileTargetUser}
              currentUser={currentUser}
              usersMap={mergedUsersMap}
              posts={allVisiblePostsAndAiReels}
              savedPosts={savedPosts}
              savedAccounts={savedAccounts}
              onToggleFollow={handleToggleFollow}
              onRespondFollowRequest={handleRespondFollowRequest}
              onTogglePrivacy={handleToggleAccountPrivacy}
              onToggleBlockUser={handleToggleBlockUser}
              onOpenReport={setReportTarget}
              onOpenChat={(uid) => {
                setChatPartnerId(uid);
                setChatOpen(true);
              }}
              onOpenWallet={() => setWalletOpen(true)}
              onOpenAdminRoom={() => setAdminRoomOpen(true)}
              onOpenSupport={() => setSupportOpen(true)}
              onStartLive={() => setStartLiveModalOpen(true)}
              onSwitchAccount={handleSwitchAccount}
              onOpenAddAccount={() => {
                setSwitchPrefillIdentifier('');
                setAddAccountOpen(true);
              }}
              onLogout={handleLogout}
              onOpenPostDetail={(p) => openPostInReels(p)}
              onOpenProfile={openUserProfile}
            />
          )}
        </AppPullToRefreshMain>

      {/* Mobile Fixed Bottom Navigation Bar (5 Instagram Tabs, Locked Bottom inside 100dvh) */}
      <nav className="lg:hidden shrink-0 z-30 h-14 bg-white/95 dark:bg-black/95 backdrop-blur-xl border-t border-zinc-200 dark:border-zinc-900 grid grid-cols-5 items-center">
        <button
          type="button"
          onClick={handleHomeNavClick}
          aria-label={tr('الرئيسية', 'Home')}
          className={`relative h-full flex items-center justify-center transition-colors ${
            activeTab === 'home' ? 'text-zinc-900 dark:text-white' : 'text-zinc-400 dark:text-zinc-500'
          }`}
        >
          {activeTab === 'home' && (
            <span className="absolute top-0 inset-x-6 h-0.5 rounded-full bg-zinc-900 dark:bg-white" />
          )}
          <HomeIcon filled={activeTab === 'home'} className="w-6 h-6" />
        </button>

        <button
          type="button"
          onClick={() => navigateToScreen('search', null)}
          aria-label={tr('البحث', 'Search')}
          className={`relative h-full flex items-center justify-center transition-colors ${
            activeTab === 'search' ? 'text-zinc-900 dark:text-white' : 'text-zinc-400 dark:text-zinc-500'
          }`}
        >
          {activeTab === 'search' && (
            <span className="absolute top-0 inset-x-6 h-0.5 rounded-full bg-zinc-900 dark:bg-white" />
          )}
          <SearchIcon filled={activeTab === 'search'} className="w-6 h-6" />
        </button>

        <label
          htmlFor="flosta-create-quick-picker"
          role="button"
          tabIndex={0}
          onClick={() => {
            createQuickKindRef.current = activeTab === 'reels' ? 'reel' : 'post';
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              createQuickKindRef.current = activeTab === 'reels' ? 'reel' : 'post';
              createQuickInputRef.current?.click();
            }
          }}
          aria-label={tr('نشر', 'Create')}
          className="h-full flex items-center justify-center text-zinc-900 dark:text-white active:scale-90 transition-transform cursor-pointer"
        >
          <CreateIcon className="w-6 h-6" />
        </label>

        <button
          type="button"
          onClick={() => {
            if (activeTab === 'reels') {
              window.dispatchEvent(new CustomEvent('flosta:reels-refresh'));
              return;
            }
            void refreshFeedAndAccountData('reels');
            navigateToScreen('reels', null);
          }}
          aria-label={tr('الريلز', 'Reels')}
          className={`relative h-full flex items-center justify-center transition-colors ${
            activeTab === 'reels' ? 'text-zinc-900 dark:text-white' : 'text-zinc-400 dark:text-zinc-500'
          }`}
        >
          {activeTab === 'reels' && (
            <span className="absolute top-0 inset-x-6 h-0.5 rounded-full bg-zinc-900 dark:bg-white" />
          )}
          <ReelsIcon filled={activeTab === 'reels'} className="w-6 h-6" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (activeTab === 'profile' && !viewedProfileId) {
              mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
              return;
            }
            navigateToScreen('profile', null);
          }}
          aria-label={tr('الملف الشخصي', 'Profile')}
          className="relative h-full flex items-center justify-center"
        >
          {activeTab === 'profile' && !viewedProfileId && (
            <span className="absolute top-0 inset-x-6 h-0.5 rounded-full bg-zinc-900 dark:bg-white" />
          )}
          <div className={`p-[1.5px] rounded-full ${activeTab === 'profile' ? 'ring-2 ring-zinc-900 dark:ring-white' : ''}`}>
            <Avatar src={currentUser.avatar} name={currentUser.fullName} size="xs" />
          </div>
        </button>
      </nav>
      </div>

      {/* Modals & Sheets */}
      {createOpen && (
        <CreateModal
          currentUser={currentUser}
          users={usersList}
          reels={reelPosts}
          initialKind={createInitialKind}
          initialSharedQa={sharedQaDraft}
          initialSoundTrack={initialSoundDraft}
          initialMediaFile={initialStoryFile}
          onClose={() => {
            setCreateOpen(false);
            setCreateInitialKind('post');
            setSharedQaDraft(null);
            setInitialSoundDraft(null);
            setInitialStoryFile(null);
          }}
          onStartBackgroundUpload={handleStartBackgroundUpload}
        />
      )}

      {commentsPost && (
        <CommentsSheet
          post={commentsPost}
          currentUser={currentUser}
          usersMap={mergedUsersMap}
          storiesByUser={storiesByUser}
          onClose={() => setCommentsPostId(null)}
          onAddComment={handleAddComment}
          onToggleCommentLike={handleToggleCommentLike}
          onReactComment={handleReactComment}
          onOpenUserStory={handleOpenUserStory}
          onOpenReport={setReportTarget}
          onBlockUser={handleToggleBlockUser}
          onOpenProfile={(uid) => {
            setCommentsPostId(null);
            openUserProfile(uid);
          }}
        />
      )}

      {storyViewerState && (
        <StoryViewer
          storyGroups={storyViewerState.groups}
          initialGroupIndex={storyViewerState.initialGroupIndex}
          initialStoryId={storyViewerState.initialStoryId}
          currentUser={currentUser}
          usersMap={usersMap}
          users={usersList}
          onClose={() => setStoryViewerState(null)}
          onViewed={(storyId) => {
            update(ref(db, `stories/${storyId}/viewers`), {
              [currentUser.id]: true,
            }).catch(() => undefined);
          }}
          onShareQaToStory={(draft) => {
            setSharedQaDraft(draft);
            setCreateInitialKind('story');
            setCreateOpen(true);
          }}
          onUseSound={(sound, targetKind) => {
            setStoryViewerState(null);
            setInitialSoundDraft(sound);
            setInitialStoryFile(null);
            setSharedQaDraft(null);
            setCreateInitialKind(targetKind);
            setCreateOpen(true);
          }}
          onBlockUser={handleToggleBlockUser}
          onOpenReport={setReportTarget}
          onOpenProfile={(uid) => {
            setStoryViewerState(null);
            openUserProfile(uid);
          }}
        />
      )}

      {chatOpen && (
        <ChatView
          currentUser={currentUser}
          users={usersList}
          usersMap={mergedUsersMap}
          reels={allVisiblePostsAndAiReels.filter(
            (p) => p.type === 'reel' || p.mediaType === 'video' || p.mediaType === 'ai_reel'
          )}
          callLogs={callLogs}
          initialPartnerId={chatPartnerId}
          initialChatsMap={chatsSummaryMap as unknown as Record<string, RawChatThread>}
          initialGroupsMap={groupsSummaryMap}
          onClose={() => setChatOpen(false)}
          onStartCall={handleStartCall}
          onOpenProfile={(uid) => {
            setChatOpen(false);
            openUserProfile(uid);
          }}
          onOpenStory={(ownerId, storyId) => {
            setChatOpen(false);
            handleOpenUserStory(ownerId, storyId);
          }}
          onOpenPost={(postId, type) => {
            setChatOpen(false);
            if (type === 'live') {
              const found = liveStreams.find((l) => l.id === postId);
              if (found) setActiveLive(found);
              else showToast(tr('انتهى هذا البث المباشر', 'This live stream has ended'));
            } else {
              const foundPost = allVisiblePostsAndAiReels.find((p) => p.id === postId);
              if (foundPost) {
                openPostInReels(foundPost);
              } else {
                showToast(tr('لم يعد هذا المحتوى متاحاً', 'This content is no longer available'));
              }
            }
          }}
          onToggleBlockUser={handleToggleBlockUser}
          onOpenReport={setReportTarget}
          onRefreshGlobal={() => refreshFeedAndAccountData('all')}
        />
      )}

      {reportTarget && (
        <ReportModal
          target={reportTarget}
          currentUser={currentUser}
          canBlockTarget={!usersMap[reportTarget.targetUserId]?.isOfficial}
          isAlreadyBlocked={Boolean(currentUser.blockedIds?.[reportTarget.targetUserId])}
          onClose={() => setReportTarget(null)}
          onSubmitted={(msg) => showToast(msg)}
          onBlockUser={handleToggleBlockUser}
        />
      )}

      {walletOpen && (
        <WalletModal
          currentUser={currentUser}
          posts={posts}
          onClose={() => setWalletOpen(false)}
        />
      )}

      {supportOpen && (
        <SupportModal
          currentUser={currentUser}
          usersMap={usersMap}
          onClose={() => setSupportOpen(false)}
          onToast={showToast}
        />
      )}

      {adminRoomOpen && isPrimaryAdminUser(currentUser) && (
        <AdminRoomModal
          currentUser={currentUser}
          usersMap={usersMap}
          onClose={() => setAdminRoomOpen(false)}
          onOpenProfile={(uid) => {
            setAdminRoomOpen(false);
            openUserProfile(uid);
          }}
        />
      )}

      {reportDecisionModal && (
        <div
          className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setReportDecisionModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 space-y-4 text-center shadow-2xl"
          >
            <div
              className={`w-12 h-12 mx-auto rounded-full flex items-center justify-center text-xl font-bold ${
                reportDecisionModal.decision === 'accepted'
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-500 dark:text-emerald-400'
                  : 'bg-sky-500/15 border border-sky-500/40 text-sky-500 dark:text-sky-400'
              }`}
            >
              {reportDecisionModal.decision === 'accepted' ? '✓' : 'i'}
            </div>
            <h3 className="text-base font-display font-bold text-zinc-900 dark:text-white">
              {reportDecisionModal.title}
            </h3>
            <p className="text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed bg-zinc-100 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4">
              {reportDecisionModal.message}
            </p>
            <button
              type="button"
              onClick={() => setReportDecisionModal(null)}
              className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-sm font-bold transition-colors"
            >
              {tr('حسناً', 'OK')}
            </button>
          </div>
        </div>
      )}

      {notificationsOpen && (
        <NotificationsModal
          notifications={notifications}
          pushPermission={pushPermission}
          onEnablePush={handleEnablePush}
          onMarkAllRead={async () => {
            const updates: Record<string, unknown> = {};
            notifications.forEach((n) => {
              if (!n.read) updates[`notifications/${currentUser.id}/${n.id}/read`] = true;
            });
            if (Object.keys(updates).length > 0) {
              await update(ref(db), updates);
            }
          }}
          onSelectNotification={handleSelectNotification}
          onRefresh={() => refreshFeedAndAccountData('all')}
          onClose={() => setNotificationsOpen(false)}
        />
      )}

      {activeLive && (
        <LiveStreamModal
          stream={activeLive}
          currentUser={currentUser}
          users={usersList}
          usersMap={usersMap}
          initialStream={preacquiredLiveStream}
          onClose={() => {
            preacquiredLiveStream?.getTracks().forEach((t) => t.stop());
            setPreacquiredLiveStream(null);
            setActiveLive(null);
          }}
          onShareLive={(st) => {
            const host = usersMap[st.hostId];
            openShareModal({
              postId: st.id,
              authorId: st.hostId,
              authorName: host?.fullName || tr('فلوستا', 'Flosta'),
              authorUsername: host?.username || 'flosta',
              type: 'live',
              title: tr(`بث مباشر الآن: ${st.title}`, `Live now: ${st.title}`),
              text: st.title,
            });
          }}
        />
      )}

      {activeCall && (
        <CallModal
          call={activeCall}
          currentUser={currentUser}
          users={usersList}
          usersMap={usersMap}
          onClose={() => setActiveCall(null)}
        />
      )}

      {/* Incoming Call Ringing Overlay */}
      {incomingCall && !activeCall && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 text-center space-y-5 shadow-2xl">
            <Avatar
              src={usersMap[incomingCall.callerId]?.avatar}
              name={usersMap[incomingCall.callerId]?.fullName || tr('متصل', 'Caller')}
              size="xl"
              className="mx-auto"
            />
            <div>
              <p className="text-xs text-sky-500 dark:text-sky-400">
                {incomingCall.mode === 'video'
                  ? tr('مكالمة فيديو واردة', 'Incoming Video Call')
                  : tr('مكالمة صوتية واردة', 'Incoming Audio Call')}
              </p>
              <h3 className="text-lg font-display font-bold text-zinc-900 dark:text-white mt-1">
                {usersMap[incomingCall.callerId]?.fullName || tr('مستخدم فلوستا', 'Flosta User')}
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={async () => {
                  await update(ref(db, `calls/${incomingCall.id}`), { status: 'ended' });
                  setIncomingCall(null);
                }}
                className="h-11 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold"
              >
                {tr('رفض', 'Decline')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await update(ref(db, `calls/${incomingCall.id}`), { status: 'connected' });
                  setActiveCall({ ...incomingCall, status: 'connected' });
                  setIncomingCall(null);
                }}
                className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
              >
                {tr('رد', 'Answer')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Incoming TikTok-Style Live PK Battle Invite */}
      {incomingBattleInvite && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 text-center space-y-5 shadow-2xl">
            <Avatar
              src={incomingBattleInvite.hostAvatar}
              name={incomingBattleInvite.hostName}
              size="xl"
              className="mx-auto"
            />
            <div>
              <p className="text-xs font-semibold text-amber-500 dark:text-amber-400">
                {tr('دعوة جولة لايف (PK Battle)', 'Live PK Battle Invite')}
              </p>
              <h3 className="text-lg font-display font-bold text-zinc-900 dark:text-white mt-1">
                {incomingBattleInvite.hostName}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1" dir="ltr">
                @{incomingBattleInvite.hostUsername} · {Math.round(incomingBattleInvite.durationSec / 60)}m
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={async () => {
                  await update(
                    ref(db, `battleInvites/${currentUser.id}/${incomingBattleInvite.id}`),
                    { status: 'declined' }
                  );
                  setIncomingBattleInvite(null);
                }}
                className="h-11 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-900 dark:text-white text-sm font-semibold"
              >
                {tr('رفض', 'Decline')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const now = Date.now();
                  const endsAt = now + incomingBattleInvite.durationSec * 1000;
                  await update(
                    ref(db, `battleInvites/${currentUser.id}/${incomingBattleInvite.id}`),
                    { status: 'accepted' }
                  );
                  await update(ref(db, `liveStreams/${incomingBattleInvite.streamId}`), {
                    battle: {
                      id: incomingBattleInvite.id,
                      status: 'active',
                      hostId: incomingBattleInvite.hostId,
                      opponentId: currentUser.id,
                      opponentName: currentUser.fullName,
                      opponentUsername: currentUser.username,
                      opponentAvatar: currentUser.avatar || '',
                      durationSec: incomingBattleInvite.durationSec,
                      startedAt: now,
                      endsAt,
                      hostScore: 0,
                      opponentScore: 0,
                    },
                  });
                  const targetStream = liveStreams.find(
                    (l) => l.id === incomingBattleInvite.streamId
                  );
                  setActiveLive(
                    targetStream || {
                      id: incomingBattleInvite.streamId,
                      hostId: incomingBattleInvite.hostId,
                      title: `جولة لايف مع ${incomingBattleInvite.hostName}`,
                      active: true,
                      viewersCount: 1,
                      likesCount: 0,
                      startedAt: now,
                    }
                  );
                  setIncomingBattleInvite(null);
                }}
                className="h-11 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold"
              >
                {tr('قبول الجولة', 'Accept Battle')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Start Live Prompt Modal */}
      {startLiveModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-zinc-900 dark:text-white">
                {tr('بدء بث مباشر', 'Start Live Video')}
              </h3>
              <button
                type="button"
                onClick={() => setStartLiveModalOpen(false)}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleStartLive} className="space-y-3.5">
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                  {tr('عنوان البث المباشر', 'Live Stream Title')}
                </label>
                <input
                  type="text"
                  value={liveTitle}
                  onChange={(e) => setLiveTitle(e.target.value)}
                  placeholder={tr('مثال: دردشة مسائية مع المتابعين', 'e.g. Evening hangout with followers')}
                  className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {tr('سيتم إرسال إشعار فوري لجميع متابعيك فور بدء البث.', 'Your followers will be notified as soon as you go live.')}
              </p>
              <button
                type="submit"
                className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors"
              >
                {tr('انطلق للبث المباشر الآن', 'Go Live Now')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Share Sheet */}
      {sharePostTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={closeShareModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-900">
              <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
                {tr('مشاركة وتنزيل', 'Share & Download')}
              </h3>
              <button
                type="button"
                onClick={closeShareModal}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2.5 p-2 rounded-xl bg-zinc-100 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800/80">
              {sharePostTarget.mediaType === 'ai_reel' ? (
                <div className="w-10 h-10 rounded-lg bg-gradient-to-tr from-sky-500 via-fuchsia-500 to-amber-500 flex items-center justify-center text-[10px] font-extrabold text-white shrink-0">
                  AI
                </div>
              ) : sanitizeMediaUrl(sharePostTarget.mediaUrl) && sharePostTarget.mediaType !== 'video' ? (
                <img
                  src={sanitizeMediaUrl(sharePostTarget.mediaUrl)}
                  alt=""
                  className="w-10 h-10 rounded-lg object-cover shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-lg bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center text-[10px] font-bold text-zinc-700 dark:text-zinc-300 shrink-0">
                  {sharePostTarget.type === 'reel'
                    ? tr('ريلز', 'Reel')
                    : sharePostTarget.type === 'live'
                    ? tr('مباشر', 'Live')
                    : tr('منشور', 'Post')}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-zinc-900 dark:text-white truncate">{sharePostTarget.title}</p>
                {sharePostTarget.text && (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate emoji-native">
                    {sharePostTarget.text}
                  </p>
                )}
              </div>
            </div>

            {/* Download Reel with Flosta Watermark (Instagram / TikTok Style) */}
            {sharePostTarget.type === 'reel' &&
              sharePostTarget.mediaType !== 'ai_reel' &&
              sharePostTarget.mediaUrl && (
              <div className="p-2.5 rounded-2xl bg-gradient-to-l from-[#0095F6]/15 via-fuchsia-500/10 to-zinc-100 dark:to-zinc-900 border border-[#0095F6]/30 space-y-2">
                {reelDownloadState.active ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-sky-600 dark:text-sky-300 truncate">
                        {reelDownloadState.label}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num text-[11px] font-bold text-zinc-900 dark:text-white">
                          {reelDownloadState.progress}%
                        </span>
                        <button
                          type="button"
                          onClick={() => reelDownloadAbortRef.current?.abort()}
                          className="px-2 py-0.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-[11px] text-zinc-800 dark:text-zinc-200"
                        >
                          {tr('إلغاء', 'Cancel')}
                        </button>
                      </div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#0095F6] via-fuchsia-500 to-amber-400 transition-all duration-150"
                        style={{ width: `${Math.max(4, reelDownloadState.progress)}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleDownloadSharedReel}
                    className="w-full flex items-center justify-between gap-3 px-2 py-1 text-start group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#0095F6] via-fuchsia-500 to-amber-500 flex items-center justify-center text-white shadow-md shrink-0">
                        <DownloadIcon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-zinc-900 dark:text-white group-hover:text-sky-500 dark:group-hover:text-sky-300 transition-colors">
                          {tr('تنزيل الريلز على جهازك', 'Save Reel to Device')}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {tr('يُحفظ الفيديو مع شعار فلوستا و', 'Saved with Flosta watermark &')}{' '}
                          <span dir="ltr" className="text-sky-500 dark:text-sky-300">
                            @{sharePostTarget.authorUsername || 'flosta'}
                          </span>
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[#0095F6] group-hover:bg-[#1877F2] text-[11px] font-bold text-white shrink-0 transition-colors">
                      {tr('تنزيل', 'Save')}
                    </span>
                  </button>
                )}
              </div>
            )}

            <input
              type="text"
              value={shareNote}
              onChange={(e) => setShareNote(e.target.value)}
              placeholder={tr('اكتب رسالة تحت المشاركة (مثال: ضحك 😂)...', 'Add a message...')}
              className="w-full h-10 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-sky-500"
            />

            <input
              type="text"
              value={shareSearch}
              onChange={(e) => setShareSearch(e.target.value)}
              placeholder={tr('ابحث عن صديق...', 'Search friends...')}
              className="w-full h-9 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-700"
            />

            <div className="max-h-60 overflow-y-auto space-y-2">
              {usersList
                .filter(
                  (u) =>
                    u.id !== currentUser.id &&
                    !u.isBanned &&
                    !currentUser.blockedIds?.[u.id] &&
                    !u.blockedIds?.[currentUser.id]
                )
                .filter((u) => {
                  const q = shareSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    u.fullName.toLowerCase().includes(q) ||
                    u.username.toLowerCase().includes(q)
                  );
                })
                .map((u) => {
                  const sent = Boolean(sentShareIds[u.id]);
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-100/80 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-900"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={u.avatar} name={u.fullName} size="sm" />
                        <div className="min-w-0">
                          <UserNameBadge
                            name={u.fullName}
                            verified={u.verified}
                            className="text-xs font-bold text-zinc-900 dark:text-white"
                          />
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate" dir="ltr">
                            @{u.username}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={sent}
                        onClick={() => handleShareToFriend(u.id)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                          sent
                            ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
                            : 'bg-[#0095F6] hover:bg-[#1877F2] text-white'
                        }`}
                      >
                        {sent ? tr('تم الإرسال', 'Sent') : tr('إرسال', 'Send')}
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Post Detail Modal (from Profile Grid or Notification) */}
      {detailPost && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setDetailPostId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white dark:bg-black border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-900 flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-900 dark:text-white">
                {tr('المنشور', 'Post')}
              </span>
              <button
                type="button"
                onClick={() => setDetailPostId(null)}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>
            <PostCard
              post={detailPost}
              author={usersMap[detailPost.userId]}
              originalPost={
                detailPost.repostOf?.postId ? postsById[detailPost.repostOf.postId] : undefined
              }
              originalAuthor={
                detailPost.repostOf?.authorId
                  ? mergedUsersMap[detailPost.repostOf.authorId]
                  : undefined
              }
              users={usersList}
              currentUser={currentUser}
              hasStory={
                (storiesByUser[detailPost.repostOf?.authorId || detailPost.userId] || []).length > 0
              }
              isSaved={Boolean(currentUser.savedPostIds?.[detailPost.id])}
              onToggleLike={handleToggleLike}
              onOpenComments={(p) => setCommentsPostId(p.id)}
              onSharePost={(p) => {
                const author = mergedUsersMap[p.userId];
                openShareModal({
                  postId: p.id,
                  authorId: p.userId,
                  authorName: author?.fullName || tr('فلوستا', 'Flosta'),
                  authorUsername: author?.username || 'flosta',
                  type: p.type,
                  mediaType: p.mediaType,
                  mediaUrl: p.mediaUrl,
                  title: `${p.type === 'reel' ? tr('ريلز', 'Reel') : tr('منشور', 'Post')} · ${author?.fullName || 'Flosta'}`,
                  text: p.caption || '',
                });
              }}
              onToggleSave={handleToggleSave}
              onReportPost={handleReportPost}
              onDeletePost={handleDeletePost}
              onRecordView={handleRecordVideoView}
              onRepostPost={setRepostTargetPost}
              onBlockUser={handleToggleBlockUser}
              onOpenStory={handleOpenUserStory}
              onOpenReels={openPostInReels}
              onOpenProfile={(uid) => {
                setDetailPostId(null);
                openUserProfile(uid);
              }}
            />
          </div>
        </div>
      )}

      {/* Repost Modal (with note & friend @mentions) */}
      {repostTargetPost && currentUser && (
        <RepostModal
          post={repostTargetPost}
          originalAuthor={mergedUsersMap[repostTargetPost.userId]}
          currentUser={currentUser}
          users={usersList}
          onConfirmRepost={handleConfirmRepost}
          onClose={() => setRepostTargetPost(null)}
        />
      )}

      {/* Add Account Modal */}
      {addAccountOpen && (
        <AuthScreen
          isModal
          initialIdentifier={switchPrefillIdentifier}
          onClose={() => {
            setAddAccountOpen(false);
            setSwitchPrefillIdentifier('');
          }}
          onSuccess={handleAuthSuccess}
          onQuickSwitch={handleSwitchAccount}
          savedAccounts={savedAccounts}
        />
      )}

      {/* Real-time Push Notification Floating Banner */}
      {pushBanner && (
        <button
          type="button"
          onClick={() => handleSelectNotification(pushBanner)}
          className="fixed top-4 inset-x-4 sm:inset-x-auto sm:left-4 sm:w-96 z-50 p-3.5 rounded-2xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-zinc-200 dark:border-zinc-700 shadow-2xl flex items-center gap-3 text-start"
        >
          <Avatar src={pushBanner.senderAvatar} name={pushBanner.senderName} size="sm" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-zinc-900 dark:text-white truncate">{pushBanner.title}</p>
            <p className="text-xs text-zinc-600 dark:text-zinc-300 truncate mt-0.5">{pushBanner.body}</p>
          </div>
        </button>
      )}

      {/* Subtle Action Toast */}
      {toastMessage && (
        <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-zinc-900 dark:bg-zinc-800 border border-zinc-700 text-xs font-medium text-white shadow-xl whitespace-nowrap">
          {toastMessage}
        </div>
      )}

      {introSplashOverlay}
    </div>
  );
}

interface AppPullToRefreshMainProps {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  enabled: boolean;
  activeTab: NavTab;
  onRefresh: () => Promise<void> | void;
  children: React.ReactNode;
}

const AppPullToRefreshMain: React.FC<AppPullToRefreshMainProps> = ({
  scrollRef,
  enabled,
  activeTab,
  onRefresh,
  children,
}) => {
  const { pullDistance, refreshing, isPulling } = usePullToRefresh({
    containerRef: scrollRef,
    enabled,
    threshold: 80,
    attachKey: activeTab,
    onRefresh,
  });

  const shiftY = refreshing ? 34 : Math.min(44, Math.round(pullDistance * 0.36));
  const isReelsTab = activeTab === 'reels';

  return (
    <main
      ref={scrollRef}
      className={`flex-1 min-h-0 h-full flex flex-col relative ${
        isReelsTab
          ? 'overflow-hidden'
          : 'overflow-y-auto overflow-x-hidden overscroll-y-contain pb-4 lg:pb-6'
      }`}
    >
      {enabled && isPulling && (pullDistance > 15 || refreshing) && (
        <PullToRefreshIndicator
          pullDistance={pullDistance}
          refreshing={refreshing}
          threshold={80}
          positioning="fixed"
          topOffsetClass={activeTab === 'home' ? 'top-16' : 'top-14'}
        />
      )}
      <div
        className={isReelsTab ? 'flex-1 min-h-0 h-full w-full' : 'w-full'}
        style={{
          transform: shiftY > 0 && enabled ? `translateY(${shiftY}px)` : undefined,
          transition: pullDistance === 0 ? 'transform 180ms ease-out' : undefined,
        }}
      >
        {children}
      </div>
    </main>
  );
};

