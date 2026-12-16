import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackHandler } from '../lib/backStack';
import { getAuthHeaders } from '../lib/authSession';
import { getCloudinaryAudioUrl, uploadDataUrlToCloudinary, uploadToCloudinary } from '../lib/cloudinary';
import {
  db,
  get,
  getChatId,
  OFFICIAL_IDS,
  onValue,
  push,
  ref,
  remove,
  set,
  update,
} from '../lib/firebase';
import { generateBuiltInFlostaAiReply } from '../lib/smartFlostaResponder';
import { isSafeUploadFile, sanitizeMediaUrl } from '../lib/urlSafety';
import { sendPushNotification } from '../services/notifications';
import {
  CallLogItem,
  ChatMessage,
  ChatNote,
  ChatThemeId,
  FlostaUser,
  GroupChat,
  PostItem,
  ReelSoundTrack,
} from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import {
  BackArrowIcon,
  CloseIcon,
  DownloadIcon,
  HeartIcon,
  ImageIcon,
  MicIcon,
  PhoneIcon,
  SendArrowIcon,
  SparkIcon,
  VideoCallIcon,
} from './Icons';
import { PullToRefreshIndicator, usePullToRefresh } from './PullToRefresh';
import { ReportTarget } from './ReportModal';
import {
  applyMentionReplacement,
  getActiveMentionQuery,
  MentionAutocomplete,
  RichMentionText,
} from './RichMentionText';

export interface RawChatThread {
  messages?: Record<string, ChatMessage>;
  theme?: ChatThemeId;
  wallpapers?: Record<string, string>;
  mutedBy?: Record<string, boolean>;
  acceptedBy?: Record<string, boolean>;
  lastReadAt?: Record<string, number>;
}

export interface ChatViewProps {
  currentUser: FlostaUser;
  users: FlostaUser[];
  usersMap: Record<string, FlostaUser>;
  reels?: PostItem[];
  callLogs?: CallLogItem[];
  initialPartnerId?: string | null;
  initialChatsMap?: Record<string, RawChatThread>;
  initialGroupsMap?: Record<string, GroupChat>;
  onClose: () => void;
  onStartCall: (partnerId: string, mode: 'audio' | 'video') => void;
  onOpenProfile: (userId: string) => void;
  onOpenStory: (ownerId: string, storyId?: string) => void;
  onOpenPost?: (postId: string, type: 'post' | 'reel' | 'live') => void;
  onToggleBlockUser: (targetUserId: string) => Promise<void> | void;
  onOpenReport: (target: ReportTarget) => void;
  onRefreshGlobal?: () => Promise<void> | void;
}

const CHAT_THEMES: Record<
  ChatThemeId,
  {
    name: string;
    subtitle: string;
    threadClass: string;
    myBubbleClass: string;
    partnerBubbleClass: string;
    swatchClass: string;
  }
> = {
  default: {
    name: 'فلوستا الكلاسيكي',
    subtitle: 'أسود نقي وأزرق فلوستا',
    threadClass: 'bg-black',
    myBubbleClass: 'bg-[#0095F6] text-white',
    partnerBubbleClass: 'bg-zinc-900/95 text-zinc-100 border border-zinc-800',
    swatchClass: 'bg-gradient-to-tr from-[#0095F6] to-sky-400',
  },
  love: {
    name: 'حب وقلوب',
    subtitle: 'تدرج وردي وأحمر رومانسي',
    threadClass: 'bg-gradient-to-b from-[#2b081d] via-[#170515] to-black',
    myBubbleClass: 'bg-gradient-to-l from-pink-500 via-rose-500 to-fuchsia-600 text-white',
    partnerBubbleClass: 'bg-rose-950/75 text-rose-50 border border-rose-500/25',
    swatchClass: 'bg-gradient-to-tr from-pink-500 via-rose-500 to-fuchsia-500',
  },
  lollipop: {
    name: 'حلوى إنستغرام',
    subtitle: 'نيون بنفسجي وسماوي مبهج',
    threadClass: 'bg-gradient-to-b from-[#1a0b2e] via-[#0d182b] to-black',
    myBubbleClass: 'bg-gradient-to-l from-fuchsia-500 via-purple-500 to-cyan-500 text-white',
    partnerBubbleClass: 'bg-indigo-950/75 text-zinc-100 border border-purple-500/25',
    swatchClass: 'bg-gradient-to-tr from-fuchsia-500 via-purple-500 to-cyan-400',
  },
  ocean: {
    name: 'أعماق المحيط',
    subtitle: 'تركواز وأزرق بحري منعش',
    threadClass: 'bg-gradient-to-b from-[#041f2c] via-[#031320] to-black',
    myBubbleClass: 'bg-gradient-to-l from-cyan-500 to-blue-600 text-white',
    partnerBubbleClass: 'bg-cyan-950/75 text-cyan-50 border border-cyan-500/25',
    swatchClass: 'bg-gradient-to-tr from-blue-600 to-cyan-400',
  },
  lavender: {
    name: 'لافندر ناعم',
    subtitle: 'أرجواني حالم وهادئ',
    threadClass: 'bg-gradient-to-b from-[#1e1233] via-[#130c22] to-black',
    myBubbleClass: 'bg-gradient-to-l from-violet-500 to-purple-600 text-white',
    partnerBubbleClass: 'bg-violet-950/75 text-violet-50 border border-violet-500/25',
    swatchClass: 'bg-gradient-to-tr from-purple-600 to-violet-400',
  },
  sunset: {
    name: 'غروب الشمس',
    subtitle: 'برتقالي دافئ مع وردي',
    threadClass: 'bg-gradient-to-b from-[#2b1008] via-[#210917] to-black',
    myBubbleClass: 'bg-gradient-to-l from-orange-500 via-rose-500 to-pink-600 text-white',
    partnerBubbleClass: 'bg-stone-900/90 text-orange-50 border border-orange-500/25',
    swatchClass: 'bg-gradient-to-tr from-orange-500 via-rose-500 to-pink-500',
  },
  midnight: {
    name: 'أزرق ليلي عميق',
    subtitle: 'سماء الليل والنجوم',
    threadClass: 'bg-gradient-to-b from-slate-950 via-[#07152b] to-black',
    myBubbleClass: 'bg-gradient-to-l from-indigo-600 to-sky-600 text-white',
    partnerBubbleClass: 'bg-slate-900/90 text-slate-100 border border-slate-700/60',
    swatchClass: 'bg-gradient-to-tr from-indigo-700 to-sky-500',
  },
  emerald: {
    name: 'زمردي هادئ',
    subtitle: 'أخضر زمردي مريح للعين',
    threadClass: 'bg-gradient-to-b from-zinc-950 via-[#041d15] to-black',
    myBubbleClass: 'bg-gradient-to-l from-emerald-600 to-teal-600 text-white',
    partnerBubbleClass: 'bg-emerald-950/75 text-emerald-50 border border-emerald-500/25',
    swatchClass: 'bg-gradient-to-tr from-emerald-600 to-teal-400',
  },
  crimson: {
    name: 'قرمزي دافئ',
    subtitle: 'أحمر ياقوتي جريء',
    threadClass: 'bg-gradient-to-b from-zinc-950 via-[#220912] to-black',
    myBubbleClass: 'bg-gradient-to-l from-rose-600 to-pink-600 text-white',
    partnerBubbleClass: 'bg-zinc-900/90 text-rose-50 border border-rose-500/25',
    swatchClass: 'bg-gradient-to-tr from-rose-600 to-pink-500',
  },
  amber: {
    name: 'ذهبي فخم',
    subtitle: 'تدرج كهرماني أنيق',
    threadClass: 'bg-gradient-to-b from-zinc-950 via-[#1f1604] to-black',
    myBubbleClass: 'bg-gradient-to-l from-amber-600 to-orange-600 text-white',
    partnerBubbleClass: 'bg-zinc-900/90 text-amber-50 border border-amber-500/25',
    swatchClass: 'bg-gradient-to-tr from-amber-600 to-yellow-400',
  },
  monochrome: {
    name: 'أحادي فخم',
    subtitle: 'تباين أبيض وأسود سينمائي',
    threadClass: 'bg-gradient-to-b from-zinc-900 via-zinc-950 to-black',
    myBubbleClass: 'bg-zinc-100 text-zinc-950 font-medium',
    partnerBubbleClass: 'bg-zinc-900/95 text-zinc-100 border border-zinc-700',
    swatchClass: 'bg-gradient-to-tr from-zinc-700 to-zinc-200',
  },
};

const QUICK_MESSAGE_EMOJIS = ['❤️', '😂', '😮', '😢', '🔥', '👏'];

async function svgToPngDataUrl(svgString: string): Promise<string> {
  return new Promise((resolve) => {
    try {
      const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 800;
        canvas.height = 800;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, 800, 800);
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

const ViewOnceRingIcon: React.FC<{
  opened?: boolean;
  className?: string;
}> = ({ opened = false, className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle
      cx="12"
      cy="12"
      r="9.25"
      stroke="currentColor"
      strokeWidth="2"
      strokeDasharray="3.2 2.6"
      strokeLinecap="round"
    />
    {!opened && (
      <path
        d="M12.35 16V8.4L10.3 9.75"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    )}
  </svg>
);

// In-memory module cache for instantaneous 0ms chat loading across modal opens and transitions
const moduleChatCache: Record<string, ChatMessage[]> = {};
let moduleChatsMapCache: Record<string, RawChatThread> = {};
let moduleGroupsMapCache: Record<string, GroupChat> = {};
const moduleThreadMetaCache: Record<
  string,
  { theme?: ChatThemeId; wallpaper?: string; isMuted?: boolean }
> = {};

function getLocalThreadCache(threadPath: string): ChatMessage[] {
  if (moduleChatCache[threadPath]?.length) {
    return moduleChatCache[threadPath];
  }
  try {
    const raw = localStorage.getItem(`flosta_thread_msgs_${threadPath}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        moduleChatCache[threadPath] = parsed;
        return parsed;
      }
    }
  } catch {
    // Ignore storage parse error
  }
  return [];
}

function saveLocalThreadCache(threadPath: string, msgs: ChatMessage[]) {
  if (!threadPath) return;
  moduleChatCache[threadPath] = msgs;
  try {
    const slice = msgs.slice(-100);
    localStorage.setItem(`flosta_thread_msgs_${threadPath}`, JSON.stringify(slice));
  } catch {
    // Ignore storage quota error
  }
}

function extractThreadMessages(
  target: { kind: 'dm' | 'group'; id: string } | null,
  currentUserId: string,
  cMap: Record<string, RawChatThread>,
  gMap: Record<string, GroupChat>
): ChatMessage[] {
  if (!target) return [];
  const threadPath =
    target.kind === 'dm'
      ? `chats/${getChatId(currentUserId, target.id)}`
      : `groups/${target.id}`;

  // 1. Try to extract from in-memory thread maps
  if (target.kind === 'dm') {
    const chatId = getChatId(currentUserId, target.id);
    const thread = cMap[chatId] || moduleChatsMapCache[chatId];
    if (thread?.messages) {
      const sorted = Object.entries(thread.messages)
        .map(([key, m]) => ({ ...m, id: m?.id || key, createdAt: m?.createdAt || 0 }))
        .filter((m) => !m.deletedFor?.[currentUserId])
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      if (sorted.length > 0) {
        saveLocalThreadCache(threadPath, sorted);
        return sorted;
      }
    }
  } else {
    const grp = gMap[target.id] || moduleGroupsMapCache[target.id];
    if (grp?.messages) {
      const sorted = Object.entries(grp.messages)
        .map(([key, m]) => ({ ...m, id: m?.id || key, createdAt: m?.createdAt || 0 }))
        .filter((m) => !m.deletedFor?.[currentUserId])
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      if (sorted.length > 0) {
        saveLocalThreadCache(threadPath, sorted);
        return sorted;
      }
    }
  }

  // 2. Fall back to module cache / localStorage
  return getLocalThreadCache(threadPath);
}

export const ChatView: React.FC<ChatViewProps> = ({
  currentUser,
  users,
  usersMap,
  reels = [],
  callLogs: _callLogs = [],
  initialPartnerId = null,
  initialChatsMap,
  initialGroupsMap,
  onClose,
  onStartCall,
  onOpenProfile,
  onOpenStory,
  onOpenPost,
  onToggleBlockUser,
  onOpenReport,
  onRefreshGlobal,
}) => {
  // Sync module cache if passed
  if (initialChatsMap && Object.keys(initialChatsMap).length > 0) {
    moduleChatsMapCache = { ...moduleChatsMapCache, ...initialChatsMap };
  }
  if (initialGroupsMap && Object.keys(initialGroupsMap).length > 0) {
    moduleGroupsMapCache = { ...moduleGroupsMapCache, ...initialGroupsMap };
  }

  const [sidebarTab, setSidebarTab] = useState<'chats' | 'requests'>('chats');
  const [contactSearch, setContactSearch] = useState('');

  // Active conversation: either a 1:1 userId OR a private groupId
  const [activeTarget, setActiveTarget] = useState<{
    kind: 'dm' | 'group';
    id: string;
  } | null>(() => (initialPartnerId ? { kind: 'dm', id: initialPartnerId } : null));

  const [chatsMap, setChatsMap] = useState<Record<string, RawChatThread>>(
    () => initialChatsMap || moduleChatsMapCache || {}
  );
  const [groupsMap, setGroupsMap] = useState<Record<string, GroupChat>>(
    () => initialGroupsMap || moduleGroupsMapCache || {}
  );
  const [chatNotesMap, setChatNotesMap] = useState<Record<string, ChatNote>>({});

  // Instagram-style 24h Chat Notes Composer, Music & Quick Reply state
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteDraftText, setNoteDraftText] = useState('');
  const [noteSelectedSound, setNoteSelectedSound] = useState<ReelSoundTrack | null>(null);
  const [noteSoundPickerOpen, setNoteSoundPickerOpen] = useState(false);
  const [noteSoundSearch, setNoteSoundSearch] = useState('');
  const [previewingNoteSoundId, setPreviewingNoteSoundId] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [activeFriendNote, setActiveFriendNote] = useState<ChatNote | null>(null);
  const [friendNoteAudioMuted, setFriendNoteAudioMuted] = useState(false);
  const [noteReplyDraft, setNoteReplyDraft] = useState('');
  const [sendingNoteReply, setSendingNoteReply] = useState(false);
  const noteAudioRef = useRef<HTMLAudioElement | null>(null);

  // Instantly extract messages synchronously from cache on mount if initialPartnerId is present
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (!initialPartnerId) return [];
    const target = { kind: 'dm' as const, id: initialPartnerId };
    return extractThreadMessages(
      target,
      currentUser.id,
      initialChatsMap || moduleChatsMapCache || {},
      initialGroupsMap || moduleGroupsMapCache || {}
    );
  });
  const [optimisticMsgs, setOptimisticMsgs] = useState<Array<{ path: string; msg: ChatMessage }>>([]);
  const [sendingMsgIds, setSendingMsgIds] = useState<Record<string, boolean>>({});
  const [failedMsgIds, setFailedMsgIds] = useState<Record<string, boolean>>({});
  const [text, setText] = useState('');
  const [sendError, setSendError] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [aiThinking, setAiThinking] = useState(false);

  // Instagram-style View-Once Media Preview, Viewer & Screenshot Protection
  const [viewOnceMode, setViewOnceMode] = useState(false);
  const [pendingMediaDraft, setPendingMediaDraft] = useState<{
    file: File;
    previewUrl: string;
    mediaType: 'image' | 'video';
    mode: 'once' | 'keep';
    caption: string;
  } | null>(null);
  const [activeViewOnceMsg, setActiveViewOnceMsg] = useState<ChatMessage | null>(null);
  const [viewOnceHoldPaused, setViewOnceHoldPaused] = useState(false);
  const [screenshotBlurActive, setScreenshotBlurActive] = useState(false);
  const screenshotAlertSentRef = useRef(false);
  const viewOnceRemainingMsRef = useRef<number>(10000);

  // Chat / Group Details Page, Themes, Wallpapers & Mute state
  const [chatInfoOpen, setChatInfoOpen] = useState(false);
  const [appearanceSheetOpen, setAppearanceSheetOpen] = useState(false);
  const [chatTheme, setChatTheme] = useState<ChatThemeId>(() => {
    if (!initialPartnerId) return 'default';
    const threadPath = `chats/${getChatId(currentUser.id, initialPartnerId)}`;
    const meta = moduleThreadMetaCache[threadPath];
    if (meta?.theme) return meta.theme;
    const t = (initialChatsMap || moduleChatsMapCache)?.[getChatId(currentUser.id, initialPartnerId)];
    return t?.theme && CHAT_THEMES[t.theme] ? t.theme : 'default';
  });
  const [chatWallpaper, setChatWallpaper] = useState<string>(() => {
    if (!initialPartnerId) return '';
    const threadPath = `chats/${getChatId(currentUser.id, initialPartnerId)}`;
    const meta = moduleThreadMetaCache[threadPath];
    if (meta?.wallpaper) return meta.wallpaper;
    const t = (initialChatsMap || moduleChatsMapCache)?.[getChatId(currentUser.id, initialPartnerId)];
    return t?.wallpapers?.[currentUser.id] || '';
  });
  const [uploadingWallpaper, setUploadingWallpaper] = useState(false);
  const [wallpaperError, setWallpaperError] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  // Create & Manage Private Groups state
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [groupAvatarDraft, setGroupAvatarDraft] = useState('');
  const [uploadingGroupAvatar, setUploadingGroupAvatar] = useState(false);
  const [selectedGroupMemberIds, setSelectedGroupMemberIds] = useState<Record<string, boolean>>({});
  const [groupFriendSearch, setGroupFriendSearch] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [renameGroupDraft, setRenameGroupDraft] = useState('');
  const [addMemberSearch, setAddMemberSearch] = useState('');
  const [openGroupAdminMenuMemberId, setOpenGroupAdminMenuMemberId] = useState<string | null>(null);

  // Instagram-style message actions & batch multi-select
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [customMsgEmoji, setCustomMsgEmoji] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const sidebarScrollRef = useRef<HTMLDivElement | null>(null);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const [chatClosing, setChatClosing] = useState(false);
  const [threadClosing, setThreadClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const threadCloseTimerRef = useRef<number | null>(null);
  const threadOpenedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      if (threadCloseTimerRef.current !== null) window.clearTimeout(threadCloseTimerRef.current);
    };
  }, []);

  const handleAnimatedClose = useCallback(() => {
    if (chatClosing) return;
    setChatClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 240);
  }, [chatClosing, onClose]);

  const handleAnimatedBackToList = useCallback(() => {
    if (!activeTarget || threadClosing) return;
    setThreadClosing(true);
    threadCloseTimerRef.current = window.setTimeout(() => {
      threadCloseTimerRef.current = null;
      setThreadClosing(false);
      setActiveTarget(null);
    }, 240);
  }, [activeTarget, threadClosing]);

  const handleSidebarRefresh = useCallback(async () => {
    try {
      const [chatsSnap, groupsSnap, notesSnap] = await Promise.all([
        get(ref(db, 'chats')),
        get(ref(db, 'groups')),
        get(ref(db, 'chatNotes')),
      ]);
      if (chatsSnap.exists()) {
        setChatsMap((chatsSnap.val() || {}) as Record<string, RawChatThread>);
      }
      if (groupsSnap.exists()) {
        setGroupsMap((groupsSnap.val() || {}) as Record<string, GroupChat>);
      }
      if (notesSnap.exists()) {
        setChatNotesMap((notesSnap.val() || {}) as Record<string, ChatNote>);
      }
      await Promise.resolve(onRefreshGlobal?.());
    } catch {
      // Ignore refresh error
    }
  }, [onRefreshGlobal]);

  const sidebarPtr = usePullToRefresh({
    containerRef: sidebarScrollRef,
    enabled:
      !createGroupOpen &&
      !activeViewOnceMsg &&
      !pendingMediaDraft &&
      !noteModalOpen &&
      !activeFriendNote,
    threshold: 75,
    attachKey: sidebarTab,
    onRefresh: handleSidebarRefresh,
  });

  const handleSelectTarget = useCallback(
    (target: { kind: 'dm' | 'group'; id: string }) => {
      const threadPath =
        target.kind === 'dm'
          ? `chats/${getChatId(currentUser.id, target.id)}`
          : `groups/${target.id}`;

      // 1. Instantly pre-hydrate messages synchronously before rendering new target
      const instant = extractThreadMessages(target, currentUser.id, chatsMap, groupsMap);
      if (instant.length > 0) {
        setMessages(instant);
      } else {
        setMessages([]);
      }

      // 2. Pre-hydrate theme & wallpaper
      const meta = moduleThreadMetaCache[threadPath];
      if (meta?.theme) {
        setChatTheme(meta.theme);
      } else if (target.kind === 'dm') {
        const t = chatsMap[getChatId(currentUser.id, target.id)];
        setChatTheme(t?.theme && CHAT_THEMES[t.theme] ? t.theme : 'default');
      } else {
        const g = groupsMap[target.id];
        setChatTheme(g?.theme && CHAT_THEMES[g.theme] ? g.theme : 'default');
      }

      if (meta?.wallpaper) {
        setChatWallpaper(meta.wallpaper);
      } else if (target.kind === 'dm') {
        const t = chatsMap[getChatId(currentUser.id, target.id)];
        setChatWallpaper(t?.wallpapers?.[currentUser.id] || '');
      } else {
        const g = groupsMap[target.id];
        setChatWallpaper(g?.wallpapers?.[currentUser.id] || '');
      }

      if (meta?.isMuted !== undefined) {
        setIsMuted(meta.isMuted);
      }

      setThreadClosing(false);
      setActiveTarget(target);
    },
    [currentUser.id, chatsMap, groupsMap]
  );

  // Instantly position scroll at the latest message on frame 0 when entering
  useLayoutEffect(() => {
    if (activeTarget && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'auto' });
    }
  }, [activeTarget]);

  useEffect(() => {
    if (initialPartnerId !== undefined && initialPartnerId !== null) {
      handleSelectTarget({ kind: 'dm', id: initialPartnerId });
    }
  }, [initialPartnerId, handleSelectTarget]);

  // Keep module cache in sync if parent passed fresh summary maps
  useEffect(() => {
    if (initialChatsMap && Object.keys(initialChatsMap).length > 0) {
      moduleChatsMapCache = { ...moduleChatsMapCache, ...initialChatsMap };
      setChatsMap((prev) => (Object.keys(prev).length === 0 ? initialChatsMap : prev));
    }
  }, [initialChatsMap]);

  useEffect(() => {
    if (initialGroupsMap && Object.keys(initialGroupsMap).length > 0) {
      moduleGroupsMapCache = { ...moduleGroupsMapCache, ...initialGroupsMap };
      setGroupsMap((prev) => (Object.keys(prev).length === 0 ? initialGroupsMap : prev));
    }
  }, [initialGroupsMap]);

  useBackHandler(Boolean(activeTarget), handleAnimatedBackToList);
  useBackHandler(chatInfoOpen, () => setChatInfoOpen(false));
  useBackHandler(appearanceSheetOpen, () => setAppearanceSheetOpen(false));
  useBackHandler(createGroupOpen, () => setCreateGroupOpen(false));
  useBackHandler(Boolean(activeViewOnceMsg), () => setActiveViewOnceMsg(null));
  useBackHandler(Boolean(pendingMediaDraft), () => setPendingMediaDraft(null));
  useBackHandler(Boolean(actionMsg), () => setActionMsg(null));
  useBackHandler(sidebarTab === 'requests' && !activeTarget, () => setSidebarTab('chats'));
  useBackHandler(noteModalOpen, () => {
    setNoteSoundPickerOpen(false);
    setNoteModalOpen(false);
  });
  useBackHandler(Boolean(activeFriendNote), () => setActiveFriendNote(null));

  // Listen to global chats, groups & 24h chatNotes metadata in RTDB
  useEffect(() => {
    const unsubChats = onValue(ref(db, 'chats'), (snap) => {
      const val = (snap.val() || {}) as Record<string, RawChatThread>;
      moduleChatsMapCache = { ...moduleChatsMapCache, ...val };
      setChatsMap(val);
    });
    const unsubGroups = onValue(ref(db, 'groups'), (snap) => {
      const val = (snap.val() || {}) as Record<string, GroupChat>;
      moduleGroupsMapCache = { ...moduleGroupsMapCache, ...val };
      setGroupsMap(val);
    });
    const unsubNotes = onValue(ref(db, 'chatNotes'), (snap) => {
      setChatNotesMap((snap.val() || {}) as Record<string, ChatNote>);
    });
    return () => {
      unsubChats();
      unsubGroups();
      unsubNotes();
    };
  }, []);

  const partnerId = activeTarget?.kind === 'dm' ? activeTarget.id : null;
  const activeGroupId = activeTarget?.kind === 'group' ? activeTarget.id : null;
  const partner = partnerId ? usersMap[partnerId] : undefined;
  const activeGroup = activeGroupId ? groupsMap[activeGroupId] : undefined;
  const isAiPartner = partnerId === OFFICIAL_IDS.AI;
  const isPartnerBlocked = partner ? Boolean(currentUser.blockedIds?.[partner.id]) : false;

  // Friendship check ("أصدقاء" = mutual following)
  const areUsersFriends = (other: FlostaUser | undefined): boolean => {
    if (!other) return false;
    return Boolean(
      currentUser.followingIds?.[other.id] && other.followingIds?.[currentUser.id]
    );
  };

  // Determine whether a DM user belongs in "طلبات المراسلة" (Message Requests)
  const getDmRequestStatus = (
    other: FlostaUser
  ): { isRequest: boolean; lastAt: number; lastPreview: string } => {
    const chatId = getChatId(currentUser.id, other.id);
    const thread = chatsMap[chatId];
    const msgs = thread?.messages
      ? Object.entries(thread.messages).map(([key, m]) => ({
          ...m,
          id: m?.id || key,
          createdAt: m?.createdAt || 0,
        }))
      : [];
    const visibleMsgs = msgs
      .filter((m) => !m.deletedFor?.[currentUser.id])
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const lastMsg = visibleMsgs[visibleMsgs.length - 1];
    const lastAt = lastMsg?.createdAt || 0;
    const lastPreview = lastMsg
      ? lastMsg.text?.trim() ||
        (lastMsg.sharedPost
          ? 'شارك معك منشوراً أو ريلز'
          : lastMsg.videoUrl
          ? 'أرسل لك مقطع فيديو'
          : lastMsg.imageUrl
          ? 'أرسل لك صورة'
          : lastMsg.audioUrl
          ? 'أرسل لك رسالة صوتية'
          : 'رسالة جديدة')
      : '';

    if (other.isOfficial) return { isRequest: false, lastAt, lastPreview };
    if (areUsersFriends(other)) return { isRequest: false, lastAt, lastPreview };
    if (thread?.acceptedBy?.[currentUser.id]) return { isRequest: false, lastAt, lastPreview };

    const iSentAny = visibleMsgs.some((m) => m.senderId === currentUser.id);
    if (iSentAny) return { isRequest: false, lastAt, lastPreview };

    const theySentAny = visibleMsgs.some((m) => m.senderId === other.id);
    return { isRequest: theySentAny, lastAt, lastPreview };
  };

  const normalizedContactQuery = contactSearch.trim().toLowerCase().replace(/^@+/, '');

  const eligibleUsers = useMemo(
    () =>
      users.filter(
        (u) =>
          u.id !== currentUser.id &&
          !u.isBanned &&
          !u.isVirtualFan &&
          (!currentUser.blockedIds?.[u.id] || u.id === partnerId) &&
          !u.blockedIds?.[currentUser.id]
      ),
    [users, currentUser.id, currentUser.blockedIds, partnerId]
  );

  const dmRequests = useMemo(() => {
    return eligibleUsers
      .filter((u) => getDmRequestStatus(u).isRequest)
      .filter((u) => {
        if (!normalizedContactQuery) return true;
        return (
          u.fullName.toLowerCase().includes(normalizedContactQuery) ||
          u.username.toLowerCase().includes(normalizedContactQuery)
        );
      })
      .sort((a, b) => getDmRequestStatus(b).lastAt - getDmRequestStatus(a).lastAt);
  }, [eligibleUsers, chatsMap, currentUser.followingIds, normalizedContactQuery]);

  const primaryContacts = useMemo(() => {
    return eligibleUsers
      .filter((u) => !getDmRequestStatus(u).isRequest)
      .filter((u) => {
        if (!normalizedContactQuery) return true;
        return (
          u.fullName.toLowerCase().includes(normalizedContactQuery) ||
          u.username.toLowerCase().includes(normalizedContactQuery)
        );
      })
      .sort((a, b) => {
        if (a.isOfficial && !b.isOfficial) return -1;
        if (!a.isOfficial && b.isOfficial) return 1;
        const aLast = getDmRequestStatus(a).lastAt;
        const bLast = getDmRequestStatus(b).lastAt;
        if (aLast !== bLast) return bLast - aLast;
        return (b.followersCount || 0) - (a.followersCount || 0);
      });
  }, [eligibleUsers, chatsMap, currentUser.followingIds, normalizedContactQuery]);

  const myActiveGroups = useMemo(() => {
    return Object.values(groupsMap)
      .filter((g) => g.members?.[currentUser.id]?.status === 'active')
      .filter((g) => {
        if (!normalizedContactQuery) return true;
        return g.name.toLowerCase().includes(normalizedContactQuery);
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [groupsMap, currentUser.id, normalizedContactQuery]);

  const myRequestedGroups = useMemo(() => {
    return Object.values(groupsMap)
      .filter((g) => g.members?.[currentUser.id]?.status === 'requested')
      .filter((g) => {
        const inviterId = g.members?.[currentUser.id]?.addedBy || g.creatorId;
        const inviter = usersMap[inviterId];
        if (currentUser.blockedIds?.[inviterId] || inviter?.isBanned) return false;
        if (!normalizedContactQuery) return true;
        return (
          g.name.toLowerCase().includes(normalizedContactQuery) ||
          (inviter?.fullName || '').toLowerCase().includes(normalizedContactQuery) ||
          (inviter?.username || '').toLowerCase().includes(normalizedContactQuery)
        );
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [groupsMap, currentUser.id, currentUser.blockedIds, usersMap, normalizedContactQuery]);

  const totalRequestsCount = dmRequests.length + myRequestedGroups.length;
  const isViewingDmRequest = Boolean(partner && getDmRequestStatus(partner).isRequest);
  const isViewingGroupRequest = Boolean(
    activeGroup && activeGroup.members?.[currentUser.id]?.status === 'requested'
  );

  // Accurate per-thread unread incoming message counter
  const countThreadUnread = (
    msgsRecord?: Record<string, ChatMessage>,
    lastReadAtMap?: Record<string, number>
  ): number => {
    if (!msgsRecord) return 0;
    const myLastRead = lastReadAtMap?.[currentUser.id] || 0;
    let count = 0;
    for (const m of Object.values(msgsRecord)) {
      if (
        m &&
        !m.deletedFor?.[currentUser.id] &&
        !m.isSystemAlert &&
        m.senderId !== currentUser.id &&
        !m.viewedBy?.[currentUser.id] &&
        (m.createdAt || 0) > myLastRead
      ) {
        count += 1;
      }
    }
    return count;
  };

  // Active 24h Instagram Chat Notes (Own note + followed users)
  const myActiveNote = useMemo(() => {
    const note = chatNotesMap[currentUser.id];
    if (!note || note.expiresAt <= Date.now()) return null;
    return note;
  }, [chatNotesMap, currentUser.id]);

  const followedActiveNotes = useMemo(() => {
    const now = Date.now();
    return Object.values(chatNotesMap)
      .filter(
        (n) =>
          n &&
          n.userId !== currentUser.id &&
          n.expiresAt > now &&
          Boolean(currentUser.followingIds?.[n.userId]) &&
          !currentUser.blockedIds?.[n.userId] &&
          !usersMap[n.userId]?.isBanned &&
          !usersMap[n.userId]?.blockedIds?.[currentUser.id]
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [chatNotesMap, currentUser.id, currentUser.followingIds, currentUser.blockedIds, usersMap]);

  const primaryUnreadTotal = useMemo(() => {
    let total = 0;
    primaryContacts.forEach((u) => {
      const thread = chatsMap[getChatId(currentUser.id, u.id)];
      total += countThreadUnread(thread?.messages, thread?.lastReadAt);
    });
    myActiveGroups.forEach((grp) => {
      total += countThreadUnread(grp.messages, grp.lastReadAt);
    });
    return total;
  }, [primaryContacts, myActiveGroups, chatsMap, currentUser.id]);

  // Active thread base path
  const threadBasePath = useMemo(() => {
    if (!activeTarget) return null;
    if (activeTarget.kind === 'dm') {
      return `chats/${getChatId(currentUser.id, activeTarget.id)}`;
    }
    return `groups/${activeTarget.id}`;
  }, [activeTarget, currentUser.id]);

  // Subscribe to messages, theme, and mute status for active thread
  useEffect(() => {
    threadOpenedAtRef.current = Date.now();
    setThreadClosing(false);
    setActionMsg(null);
    setSelectMode(false);
    setSelectedIds({});
    setChatInfoOpen(false);
    setAppearanceSheetOpen(false);
    setWallpaperError(null);

    if (!threadBasePath) {
      setMessages([]);
      return;
    }

    // Instantly hydrate from cache if messages state is empty
    const instant = extractThreadMessages(activeTarget, currentUser.id, chatsMap, groupsMap);
    if (instant.length > 0) {
      setMessages((prev) => (prev.length > 0 ? prev : instant));
      window.requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'auto' });
      });
    }

    // Pre-hydrate theme & wallpaper from cache
    const cachedMeta = moduleThreadMetaCache[threadBasePath];
    if (cachedMeta?.theme) {
      setChatTheme(cachedMeta.theme);
    } else if (activeTarget?.kind === 'dm') {
      const t = chatsMap[getChatId(currentUser.id, activeTarget.id)];
      if (t?.theme && CHAT_THEMES[t.theme]) setChatTheme(t.theme);
    } else if (activeTarget?.kind === 'group') {
      const g = groupsMap[activeTarget.id];
      if (g?.theme && CHAT_THEMES[g.theme]) setChatTheme(g.theme);
    }

    if (cachedMeta?.wallpaper) {
      setChatWallpaper(cachedMeta.wallpaper);
    } else if (activeTarget?.kind === 'dm') {
      const t = chatsMap[getChatId(currentUser.id, activeTarget.id)];
      if (t?.wallpapers?.[currentUser.id]) setChatWallpaper(t.wallpapers[currentUser.id]);
    } else if (activeTarget?.kind === 'group') {
      const g = groupsMap[activeTarget.id];
      if (g?.wallpapers?.[currentUser.id]) setChatWallpaper(g.wallpapers[currentUser.id]);
    }

    if (cachedMeta?.isMuted !== undefined) {
      setIsMuted(cachedMeta.isMuted);
    }

    let isInitialLoad = true;
    let prevMsgCount = instant.length;

    const unsubMsgs = onValue(ref(db, `${threadBasePath}/messages`), (snap) => {
      const val = (snap.val() || {}) as Record<string, ChatMessage>;
      const sorted = Object.entries(val)
        .map(([key, m]) => ({ ...m, id: m?.id || key, createdAt: m?.createdAt || 0 }))
        .filter((m) => !m.deletedFor?.[currentUser.id])
        .sort((a, b) => a.createdAt - b.createdAt);

      saveLocalThreadCache(threadBasePath, sorted);
      setMessages(sorted);
      const confirmedIds = new Set(sorted.map((m) => m.id));
      setOptimisticMsgs((prev) =>
        prev.filter((item) => item.path !== threadBasePath || !confirmedIds.has(item.msg.id))
      );

      const hasNewMessages = sorted.length > prevMsgCount;
      const latestMsg = sorted[sorted.length - 1];
      const scroller = threadScrollRef.current;
      const isNearBottom = scroller
        ? scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140
        : true;

      const shouldInstantScroll = isInitialLoad;
      if (
        shouldInstantScroll ||
        (hasNewMessages && (isNearBottom || latestMsg?.senderId === currentUser.id))
      ) {
        window.setTimeout(() => {
          bottomRef.current?.scrollIntoView({ behavior: shouldInstantScroll ? 'auto' : 'smooth' });
        }, 40);
      }
      isInitialLoad = false;
      prevMsgCount = sorted.length;
    });

    const unsubTheme = onValue(ref(db, `${threadBasePath}/theme`), (snap) => {
      const themeVal = snap.val() as ChatThemeId | null;
      const appliedTheme = themeVal && CHAT_THEMES[themeVal] ? themeVal : 'default';
      setChatTheme(appliedTheme);
      if (!moduleThreadMetaCache[threadBasePath]) moduleThreadMetaCache[threadBasePath] = {};
      moduleThreadMetaCache[threadBasePath].theme = appliedTheme;
    });

    const unsubWallpaper = onValue(ref(db, `${threadBasePath}/wallpapers/${currentUser.id}`), (snap) => {
      const urlVal = snap.val();
      const appliedWp = typeof urlVal === 'string' ? urlVal : '';
      setChatWallpaper(appliedWp);
      if (!moduleThreadMetaCache[threadBasePath]) moduleThreadMetaCache[threadBasePath] = {};
      moduleThreadMetaCache[threadBasePath].wallpaper = appliedWp;
    });

    const unsubMuted = onValue(ref(db, `${threadBasePath}/mutedBy/${currentUser.id}`), (snap) => {
      const muted = Boolean(snap.val());
      setIsMuted(muted);
      if (!moduleThreadMetaCache[threadBasePath]) moduleThreadMetaCache[threadBasePath] = {};
      moduleThreadMetaCache[threadBasePath].isMuted = muted;
    });

    return () => {
      unsubMsgs();
      unsubTheme();
      unsubWallpaper();
      unsubMuted();
    };
  }, [threadBasePath, currentUser.id, activeTarget, chatsMap, groupsMap]);

  const displayedMessages = useMemo(() => {
    if (!threadBasePath) return messages;
    const existingIds = new Set(messages.map((m) => m.id));
    const pendingForThread = optimisticMsgs
      .filter((item) => item.path === threadBasePath && !existingIds.has(item.msg.id))
      .map((item) => item.msg);
    if (pendingForThread.length === 0) return messages;
    return [...messages, ...pendingForThread].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }, [messages, optimisticMsgs, threadBasePath]);

  // Mark active conversation as read immediately on open / incoming message,
  // EXCEPT for pending Message Requests (do NOT send read receipt until accepted!)
  useEffect(() => {
    if (!threadBasePath || isViewingDmRequest || isViewingGroupRequest) return;

    const markVisibleMessagesAsRead = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      const incoming = messages.filter((m) => m.senderId !== currentUser.id && !m.isSystemAlert);
      const latestIncoming = incoming.reduce((max, m) => Math.max(max, m.createdAt || 0), 0);

      const existingLastRead =
        activeTarget?.kind === 'dm'
          ? chatsMap[getChatId(currentUser.id, activeTarget.id)]?.lastReadAt?.[currentUser.id] || 0
          : activeGroup?.lastReadAt?.[currentUser.id] || 0;

      const unreadIncoming = incoming.filter(
        (m) => m.seen !== true || !m.readBy?.[currentUser.id] || !m.viewedBy?.[currentUser.id]
      );

      if (unreadIncoming.length > 0 || latestIncoming > existingLastRead || existingLastRead === 0) {
        const now = Date.now();
        const updates: Record<string, unknown> = {
          [`lastReadAt/${currentUser.id}`]: Math.max(now, latestIncoming),
        };
        unreadIncoming.forEach((m) => {
          updates[`messages/${m.id}/seen`] = true;
          updates[`messages/${m.id}/seenAt`] = m.seenAt || now;
          updates[`messages/${m.id}/readBy/${currentUser.id}`] = true;
          updates[`messages/${m.id}/viewedBy/${currentUser.id}`] = true;
        });
        update(ref(db, threadBasePath), updates).catch(() => undefined);
      }
    };

    markVisibleMessagesAsRead();
    const handleVisibilityOrFocus = () => markVisibleMessagesAsRead();
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [
    threadBasePath,
    activeTarget?.kind,
    activeTarget?.id,
    messages,
    isViewingDmRequest,
    isViewingGroupRequest,
    currentUser.id,
  ]);

  useEffect(() => {
    if (activeGroup) {
      setRenameGroupDraft(activeGroup.name);
    }
  }, [activeGroup?.id, activeGroup?.name]);

  // Screenshot Protection Layer when viewing View-Once 1️⃣ media
  useEffect(() => {
    if (!activeViewOnceMsg || !threadBasePath) {
      screenshotAlertSentRef.current = false;
      setScreenshotBlurActive(false);
      return;
    }

    const triggerScreenshotProtection = async () => {
      setScreenshotBlurActive(true);
      if (screenshotAlertSentRef.current) return;
      screenshotAlertSentRef.current = true;
      try {
        const alertRef = push(ref(db, `${threadBasePath}/messages`));
        await set(alertRef, {
          id: alertRef.key || String(Date.now()),
          senderId: currentUser.id,
          isSystemAlert: true,
          text: `⚠️ تنبيه أمان: حاول @${currentUser.username} أخذ لقطة شاشة أثناء عرض الوسائط المحمية (العرض لمرة واحدة).`,
          createdAt: Date.now(),
        });
      } catch {
        // Ignore alert push error
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const isPrintScreen = e.key === 'PrintScreen';
      const isMacShot = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(key);
      const isWinSnip = (e.ctrlKey || e.metaKey) && e.shiftKey && key === 's';
      if (isPrintScreen || isMacShot || isWinSnip) {
        e.preventDefault();
        triggerScreenshotProtection();
      }
    };

    const handleBlur = () => {
      triggerScreenshotProtection();
    };

    const handleVisibility = () => {
      if (document.hidden) {
        triggerScreenshotProtection();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [activeViewOnceMsg, threadBasePath, currentUser.id, currentUser.username]);

  const sendMessageToDb = async (
    payload: Partial<ChatMessage>,
    retryMsgId?: string
  ): Promise<boolean> => {
    if (!threadBasePath || !activeTarget) return false;
    if (activeTarget.kind === 'dm' && (!partner || isPartnerBlocked)) return false;

    const targetPath = threadBasePath;
    setSendError('');

    const msgRef = retryMsgId
      ? ref(db, `${targetPath}/messages/${retryMsgId}`)
      : push(ref(db, `${targetPath}/messages`));
    const msgId = retryMsgId || msgRef.key || `${currentUser.id}_${Date.now()}`;
    const now = Date.now();

    const cleanPayloadEntries = Object.entries(payload).filter(
      ([key, value]) => key !== 'localStatus' && value !== undefined
    );
    const cleanPayload = Object.fromEntries(cleanPayloadEntries) as Partial<ChatMessage>;

    const dbMessage: ChatMessage = {
      id: msgId,
      senderId: currentUser.id,
      createdAt: now,
      seen: false,
      readBy: { [currentUser.id]: true },
      ...cleanPayload,
    };

    const optimisticMessage: ChatMessage = {
      ...dbMessage,
      localStatus: 'sending',
    };

    setFailedMsgIds((prev) => {
      if (!prev[msgId]) return prev;
      const next = { ...prev };
      delete next[msgId];
      return next;
    });
    setSendingMsgIds((prev) => ({ ...prev, [msgId]: true }));
    setOptimisticMsgs((prev) => {
      const filtered = prev.filter((item) => item.msg.id !== msgId);
      return [...filtered, { path: targetPath, msg: optimisticMessage }];
    });
    window.requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));

    const previewText = payload.viewOnce
      ? payload.mediaType === 'video'
        ? 'فيديو للعرض لمرة واحدة'
        : 'صورة للعرض لمرة واحدة'
      : payload.text?.trim()
      ? payload.text.trim()
      : payload.videoUrl
      ? 'أرسل لك مقطع فيديو'
      : payload.imageUrl
      ? 'أرسل لك صورة'
      : payload.audioUrl
      ? 'أرسل لك رسالة صوتية'
      : 'رسالة جديدة';

    try {
      await set(msgRef, dbMessage);

      // Immediately transition status from "جاري الإرسال" to "تم الإرسال" once saved in DB
      setSendingMsgIds((prev) => {
        if (!prev[msgId]) return prev;
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
      setOptimisticMsgs((prev) =>
        prev.map((item) =>
          item.msg.id === msgId ? { ...item, msg: { ...item.msg, localStatus: 'sent' } } : item
        )
      );

      if (activeTarget.kind === 'dm' && partner) {
        const conversationId = getChatId(currentUser.id, partner.id);
        await update(ref(db, `chats/${conversationId}`), {
          conversationId,
          [`participants/${currentUser.id}`]: true,
          [`participants/${partner.id}`]: true,
          [`acceptedBy/${currentUser.id}`]: true,
          [`lastReadAt/${currentUser.id}`]: now,
          lastMessageText: previewText,
          lastMessageAt: now,
          lastSenderId: currentUser.id,
        }).catch(() => undefined);

        if (!partner.isOfficial) {
          sendPushNotification({
            recipientId: partner.id,
            sender: currentUser,
            type: 'message',
            title: `رسالة جديدة من ${currentUser.fullName}`,
            body: previewText,
            targetId: currentUser.id,
          }).catch(() => undefined);
        }
      } else if (activeTarget.kind === 'group' && activeGroup) {
        await update(ref(db, `groups/${activeGroup.id}`), {
          [`lastReadAt/${currentUser.id}`]: now,
          lastMessageText: previewText,
          lastMessageAt: now,
          lastSenderId: currentUser.id,
        }).catch(() => undefined);

        const activeMembers = Object.keys(activeGroup.members || {}).filter(
          (uid) => uid !== currentUser.id && activeGroup.members[uid]?.status === 'active'
        );
        for (const uid of activeMembers) {
          sendPushNotification({
            recipientId: uid,
            sender: currentUser,
            type: 'message',
            title: `${activeGroup.name} · ${currentUser.fullName}`,
            body: payload.viewOnce
              ? payload.mediaType === 'video'
                ? 'فيديو للعرض لمرة واحدة'
                : 'صورة للعرض لمرة واحدة'
              : payload.text || 'رسالة جديدة في المجموعة',
            targetId: activeGroup.id,
          }).catch(() => undefined);
        }
      }

      return true;
    } catch {
      setSendingMsgIds((prev) => {
        if (!prev[msgId]) return prev;
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
      setFailedMsgIds((prev) => ({ ...prev, [msgId]: true }));
      setOptimisticMsgs((prev) =>
        prev.map((item) =>
          item.msg.id === msgId ? { ...item, msg: { ...item.msg, localStatus: 'failed' } } : item
        )
      );
      setSendError('تعذر إرسال الرسالة الآن، تحقق من الاتصال.');
      return false;
    }
  };

  const handleRetryMessage = async (msg: ChatMessage) => {
    if (!msg) return;
    await sendMessageToDb(
      {
        ...(msg.text ? { text: msg.text } : {}),
        ...(msg.imageUrl ? { imageUrl: msg.imageUrl } : {}),
        ...(msg.videoUrl ? { videoUrl: msg.videoUrl } : {}),
        ...(msg.audioUrl ? { audioUrl: msg.audioUrl } : {}),
        ...(msg.audioDuration ? { audioDuration: msg.audioDuration } : {}),
        ...(msg.mediaType ? { mediaType: msg.mediaType } : {}),
        ...(msg.viewOnce ? { viewOnce: true, viewOnceConsumed: Boolean(msg.viewOnceConsumed) } : {}),
        ...(msg.sharedPost ? { sharedPost: msg.sharedPost } : {}),
        ...(msg.storyReply ? { storyReply: msg.storyReply } : {}),
      },
      msg.id
    );
  };

  const handleSendText = async (e?: React.FormEvent, forceImage = false) => {
    e?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || isPartnerBlocked) return;
    setText('');

    const sent = await sendMessageToDb({ text: trimmed });
    if (!sent) {
      return;
    }

    if (isAiPartner && partner) {
      setAiThinking(true);
      const chatId = getChatId(currentUser.id, partner.id);
      const builtInFallback = generateBuiltInFlostaAiReply({
        message: trimmed,
        userName: currentUser.fullName,
      });

      try {
        const history = messages.slice(-6).map((m) => ({
          role: m.senderId === currentUser.id ? 'user' : 'model',
          text: m.text || '',
        }));

        const res = await fetch('/api/flosta-ai/chat', {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            userId: currentUser.id,
            message: trimmed,
            history,
            userName: currentUser.fullName,
            forceImage,
          }),
        });
        const rawText = await res.text();
        let data: { reply?: string; imageSvg?: string } = {};
        if (res.ok) {
          try {
            data = JSON.parse(rawText);
          } catch {
            data = {};
          }
        }
        const aiMsgRef = push(ref(db, `chats/${chatId}/messages`));

        let imageUrl: string | undefined;
        if (data.imageSvg) {
          const pngDataUrl = await svgToPngDataUrl(data.imageSvg);
          if (pngDataUrl) {
            try {
              imageUrl = await uploadDataUrlToCloudinary(pngDataUrl, 'image');
            } catch {
              imageUrl = sanitizeMediaUrl(pngDataUrl, { allowDataImage: true }) || undefined;
            }
          }
        }

        const aiReply: ChatMessage = {
          id: aiMsgRef.key || String(Date.now()),
          senderId: partner.id,
          text: data.reply?.trim() || builtInFallback.reply,
          ...(imageUrl ? { imageUrl } : {}),
          createdAt: Date.now(),
        };
        await set(aiMsgRef, aiReply);
      } catch {
        const aiMsgRef = push(ref(db, `chats/${chatId}/messages`));
        await set(aiMsgRef, {
          id: aiMsgRef.key || String(Date.now()),
          senderId: partner.id,
          text: builtInFallback.reply,
          createdAt: Date.now(),
        });
      } finally {
        setAiThinking(false);
      }
    }
  };

  const handleMediaPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isPartnerBlocked || uploadingMedia) return;
    if (!isSafeUploadFile(file, 'image-or-video')) {
      setSendError('نوع الملف غير مدعوم. اختر صورة (JPG/PNG/WebP/GIF) أو فيديو (MP4/WebM/MOV).');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setSendError('حجم الملف كبير جداً (الحد الأقصى 50 ميجابايت).');
      return;
    }

    setSendError('');
    const isVideo = file.type.startsWith('video/');
    const previewUrl = URL.createObjectURL(file);
    setPendingMediaDraft((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return {
        file,
        previewUrl,
        mediaType: isVideo ? 'video' : 'image',
        mode: viewOnceMode ? 'once' : 'keep',
        caption: '',
      };
    });
  };

  const handleCancelPendingMedia = () => {
    setPendingMediaDraft((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const handleSendPendingMedia = async () => {
    if (!pendingMediaDraft || isPartnerBlocked || uploadingMedia) return;
    const draft = pendingMediaDraft;
    setUploadingMedia(true);
    setSendError('');
    try {
      const cloudUrl = await uploadToCloudinary(draft.file, draft.mediaType);
      const ok = await sendMessageToDb({
        ...(draft.mediaType === 'video'
          ? { videoUrl: cloudUrl, mediaType: 'video' }
          : { imageUrl: cloudUrl, mediaType: 'image' }),
        ...(draft.caption.trim() ? { text: draft.caption.trim() } : {}),
        ...(draft.mode === 'once' ? { viewOnce: true, viewOnceConsumed: false } : {}),
      });
      if (ok) {
        URL.revokeObjectURL(draft.previewUrl);
        setPendingMediaDraft(null);
        setViewOnceMode(false);
      }
    } catch {
      setSendError('تعذر رفع الوسائط إلى التخزين السحابي، حاول مجدداً.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const startRecording = async () => {
    if (isRecording || isPartnerBlocked) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        if (blob.size < 200) return;
        setUploadingMedia(true);
        try {
          const cloudAudioUrl = await uploadToCloudinary(blob, 'auto');
          await sendMessageToDb({
            audioUrl: cloudAudioUrl,
            audioDuration: Math.max(1, recordSeconds),
          });
        } catch {
          setSendError('تعذر رفع الرسالة الصوتية إلى التخزين السحابي.');
        } finally {
          setUploadingMedia(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setSendError('يرجى السماح بالوصول إلى الميكروفون لتسجيل رسالة صوتية.');
    }
  };

  const stopRecording = () => {
    if (!isRecording) return;
    setIsRecording(false);
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    mediaRecorderRef.current?.stop();
  };

  const handleCloseViewOnce = async () => {
    const msg = activeViewOnceMsg;
    setActiveViewOnceMsg(null);
    setViewOnceHoldPaused(false);
    setScreenshotBlurActive(false);
    viewOnceRemainingMsRef.current = 10000;
    if (!msg || !threadBasePath) return;

    // Permanently delete URL and mark consumed in Firebase RTDB
    await update(ref(db, `${threadBasePath}/messages/${msg.id}`), {
      viewOnceConsumed: true,
      imageUrl: null,
      videoUrl: null,
      [`viewedBy/${currentUser.id}`]: true,
    }).catch(() => undefined);
  };

  useEffect(() => {
    if (!activeViewOnceMsg) {
      viewOnceRemainingMsRef.current = 10000;
      return;
    }
    if (activeViewOnceMsg.videoUrl || viewOnceHoldPaused || screenshotBlurActive) return;

    const startedAt = Date.now();
    const timer = window.setTimeout(() => {
      handleCloseViewOnce();
    }, Math.max(250, viewOnceRemainingMsRef.current));

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAt;
      viewOnceRemainingMsRef.current = Math.max(0, viewOnceRemainingMsRef.current - elapsed);
    };
  }, [activeViewOnceMsg?.id, viewOnceHoldPaused, screenshotBlurActive]);

  // Message Request Actions (DM & Group)
  const handleAcceptDmRequest = async () => {
    if (!partnerId) return;
    const chatId = getChatId(currentUser.id, partnerId);
    await update(ref(db, `chats/${chatId}`), {
      [`acceptedBy/${currentUser.id}`]: true,
      [`lastReadAt/${currentUser.id}`]: Date.now(),
    });
    setSidebarTab('chats');
  };

  const handleDeleteDmRequest = async () => {
    if (!partnerId) return;
    const chatId = getChatId(currentUser.id, partnerId);
    const updates: Record<string, unknown> = {};
    messages.forEach((m) => {
      updates[`chats/${chatId}/messages/${m.id}/deletedFor/${currentUser.id}`] = true;
    });
    if (Object.keys(updates).length > 0) {
      await update(ref(db), updates);
    }
    setActiveTarget(null);
  };

  const handleAcceptGroupInvite = async () => {
    if (!activeGroup) return;
    await update(ref(db, `groups/${activeGroup.id}`), {
      [`members/${currentUser.id}/status`]: 'active',
      [`lastReadAt/${currentUser.id}`]: Date.now(),
    });
    setSidebarTab('chats');
  };

  const handleDeclineGroupInvite = async () => {
    if (!activeGroup) return;
    await remove(ref(db, `groups/${activeGroup.id}/members/${currentUser.id}`));
    setActiveTarget(null);
  };

  // Instagram-style 24h Chat Notes helpers & handlers
  const formatNoteTimeAgo = (ts: number): string => {
    const diffMs = Math.max(0, Date.now() - ts);
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'الآن';
    if (mins < 60) return `منذ ${mins} د`;
    const hrs = Math.floor(mins / 60);
    return `منذ ${hrs} س`;
  };

  const resolveNoteSoundFromReel = (reel: PostItem): ReelSoundTrack => {
    const author = usersMap[reel.userId];
    if (reel.soundTrack?.sourceAudioUrl) {
      return {
        ...reel.soundTrack,
        sourceReelId: reel.soundTrack.sourceReelId || reel.id,
      };
    }
    const audioUrl = getCloudinaryAudioUrl(reel.mediaUrl);
    const shortCaption = reel.caption?.trim().slice(0, 40);
    return {
      sourceReelId: reel.id,
      sourceAudioUrl: audioUrl,
      title: shortCaption || `الصوت الأصلي - ${author?.fullName || 'فلوستا'}`,
      authorId: author?.id || reel.userId,
      authorName: author?.fullName || 'مبدع فلوستا',
      authorUsername: author?.username || 'flosta',
      authorAvatar: author?.avatar || '',
    };
  };

  const availableNoteSoundReels = useMemo(() => {
    const q = noteSoundSearch.trim().toLowerCase().replace(/^@+/, '');
    return reels
      .filter((r) => r.mediaType === 'video' && Boolean(r.mediaUrl))
      .filter((r) => {
        if (!q) return true;
        const author = usersMap[r.userId];
        return (
          (r.caption || '').toLowerCase().includes(q) ||
          (r.soundTrack?.title || '').toLowerCase().includes(q) ||
          (author?.fullName || '').toLowerCase().includes(q) ||
          (author?.username || '').toLowerCase().includes(q)
        );
      });
  }, [reels, usersMap, noteSoundSearch]);

  const stopNoteAudio = () => {
    const audioEl = noteAudioRef.current;
    if (audioEl) {
      audioEl.pause();
      audioEl.currentTime = 0;
    }
    setPreviewingNoteSoundId(null);
  };

  const toggleComposerSoundPreview = (sound: ReelSoundTrack, id: string) => {
    const audioEl = noteAudioRef.current;
    if (!audioEl) return;
    if (previewingNoteSoundId === id) {
      audioEl.pause();
      setPreviewingNoteSoundId(null);
      return;
    }
    const safeAudio = sanitizeMediaUrl(getCloudinaryAudioUrl(sound.sourceAudioUrl));
    if (!safeAudio) return;
    audioEl.src = safeAudio;
    audioEl.muted = false;
    audioEl.loop = true;
    audioEl.currentTime = 0;
    audioEl
      .play()
      .then(() => setPreviewingNoteSoundId(id))
      .catch(() => setPreviewingNoteSoundId(null));
  };

  useEffect(() => {
    if (!noteModalOpen && !activeFriendNote) {
      stopNoteAudio();
    }
  }, [noteModalOpen, activeFriendNote]);

  const liveActiveFriendNote = useMemo(() => {
    if (!activeFriendNote) return null;
    return chatNotesMap[activeFriendNote.userId] || activeFriendNote;
  }, [activeFriendNote, chatNotesMap]);

  useEffect(() => {
    const audioEl = noteAudioRef.current;
    if (!audioEl) return;
    if (!liveActiveFriendNote?.soundTrack?.sourceAudioUrl || noteModalOpen) {
      if (!noteModalOpen) {
        audioEl.pause();
      }
      return;
    }
    if (friendNoteAudioMuted) {
      audioEl.pause();
      return;
    }
    const safeAudio = sanitizeMediaUrl(
      getCloudinaryAudioUrl(liveActiveFriendNote.soundTrack.sourceAudioUrl)
    );
    if (!safeAudio) return;
    if (audioEl.src !== safeAudio) {
      audioEl.src = safeAudio;
      audioEl.currentTime = 0;
    }
    audioEl.muted = false;
    audioEl.loop = true;
    audioEl.play().catch(() => undefined);
  }, [
    liveActiveFriendNote?.userId,
    liveActiveFriendNote?.soundTrack?.sourceAudioUrl,
    friendNoteAudioMuted,
    noteModalOpen,
  ]);

  const handleSaveMyNote = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = noteDraftText.trim().slice(0, 60);
    if ((!cleaned && !noteSelectedSound) || savingNote) return;
    setSavingNote(true);
    try {
      const now = Date.now();
      const noteObj: ChatNote = {
        userId: currentUser.id,
        username: currentUser.username,
        fullName: currentUser.fullName,
        avatar: currentUser.avatar,
        verified: Boolean(currentUser.verified),
        text: cleaned,
        ...(noteSelectedSound ? { soundTrack: noteSelectedSound } : {}),
        createdAt: now,
        expiresAt: now + 24 * 60 * 60 * 1000,
      };
      await set(ref(db, `chatNotes/${currentUser.id}`), noteObj);
      stopNoteAudio();
      setNoteSoundPickerOpen(false);
      setNoteModalOpen(false);
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteMyNote = async () => {
    setSavingNote(true);
    try {
      await remove(ref(db, `chatNotes/${currentUser.id}`));
      stopNoteAudio();
      setNoteDraftText('');
      setNoteSelectedSound(null);
      setNoteSoundPickerOpen(false);
      setNoteModalOpen(false);
    } finally {
      setSavingNote(false);
    }
  };

  const handleToggleNoteLike = async (note: ChatNote) => {
    if (note.userId === currentUser.id) return;
    const isLiked = Boolean(note.likes?.[currentUser.id]);
    const likeRef = ref(db, `chatNotes/${note.userId}/likes/${currentUser.id}`);
    if (isLiked) {
      await remove(likeRef);
    } else {
      await set(likeRef, true);
      const targetUser = usersMap[note.userId];
      if (targetUser && !targetUser.isOfficial) {
        sendPushNotification({
          recipientId: targetUser.id,
          sender: currentUser,
          type: 'like',
          title: `أعجب ${currentUser.fullName} بملاحظتك`,
          body: note.text || note.soundTrack?.title || 'ملاحظة الدردشة',
          targetId: `note:${note.userId}`,
        }).catch(() => undefined);
      }
    }
  };

  const sendNoteReplyText = async (replyClean: string) => {
    const targetNote = liveActiveFriendNote;
    if (!targetNote || !replyClean.trim() || sendingNoteReply) return;
    const targetUser = usersMap[targetNote.userId];
    setSendingNoteReply(true);
    try {
      const chatId = getChatId(currentUser.id, targetNote.userId);
      const msgRef = push(ref(db, `chats/${chatId}/messages`));
      const now = Date.now();
      const noteSnippet = targetNote.text || (targetNote.soundTrack ? `🎵 ${targetNote.soundTrack.title}` : 'ملاحظتك');
      const replyBody = `رداً على ملاحظتك («${noteSnippet}»): ${replyClean.trim()}`;
      await set(msgRef, {
        id: msgRef.key || String(now),
        senderId: currentUser.id,
        text: replyBody,
        createdAt: now,
        seen: false,
        readBy: { [currentUser.id]: true },
      });
      await update(ref(db, `chats/${chatId}`), {
        conversationId: chatId,
        [`participants/${currentUser.id}`]: true,
        [`participants/${targetNote.userId}`]: true,
        [`acceptedBy/${currentUser.id}`]: true,
        [`lastReadAt/${currentUser.id}`]: now,
        lastMessageText: replyBody,
        lastMessageAt: now,
        lastSenderId: currentUser.id,
      });
      if (targetUser && !targetUser.isOfficial) {
        sendPushNotification({
          recipientId: targetUser.id,
          sender: currentUser,
          type: 'message',
          title: `رد من ${currentUser.fullName} على ملاحظتك`,
          body: replyClean.trim(),
          targetId: currentUser.id,
        }).catch(() => undefined);
      }
      const partnerUid = targetNote.userId;
      stopNoteAudio();
      setActiveFriendNote(null);
      setNoteReplyDraft('');
      handleSelectTarget({ kind: 'dm', id: partnerUid });
    } finally {
      setSendingNoteReply(false);
    }
  };

  const handleSendNoteQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteReplyDraft.trim()) return;
    await sendNoteReplyText(noteReplyDraft);
  };

  // Private Group Creation & Management
  const handleGroupAvatarPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSafeUploadFile(file, 'image')) {
      setSendError('نوع الصورة غير مدعوم. اختر JPG أو PNG أو WebP.');
      return;
    }
    setUploadingGroupAvatar(true);
    try {
      const url = await uploadToCloudinary(file, 'image');
      setGroupAvatarDraft(url);
    } catch {
      setSendError('تعذر رفع صورة المجموعة.');
    } finally {
      setUploadingGroupAvatar(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = groupNameDraft.trim();
    const pickedIds = Object.keys(selectedGroupMemberIds).filter((id) => selectedGroupMemberIds[id]);
    if (cleanedName.length < 2 || pickedIds.length === 0) return;

    setCreatingGroup(true);
    try {
      const grpRef = push(ref(db, 'groups'));
      const grpId = grpRef.key || `grp_${Date.now()}`;
      const members: GroupChat['members'] = {
        [currentUser.id]: {
          status: 'active',
          role: 'creator',
          joinedAt: Date.now(),
        },
      };

      for (const uid of pickedIds) {
        const u = usersMap[uid];
        const isMutualFriend = Boolean(
          currentUser.followingIds?.[uid] && u?.followingIds?.[currentUser.id]
        );
        members[uid] = {
          status: isMutualFriend ? 'active' : 'requested',
          role: 'member',
          addedBy: currentUser.id,
          joinedAt: Date.now(),
        };
      }

      const newGroup: GroupChat = {
        id: grpId,
        name: cleanedName,
        avatar: groupAvatarDraft || '',
        creatorId: currentUser.id,
        adminIds: [currentUser.id],
        members,
        createdAt: Date.now(),
      };

      await set(grpRef, newGroup);

      // Post welcome message inside group
      const initMsgRef = push(ref(db, `groups/${grpId}/messages`));
      await set(initMsgRef, {
        id: initMsgRef.key || String(Date.now()),
        senderId: currentUser.id,
        isSystemAlert: true,
        text: `أنشأ @${currentUser.username} مجموعة "${cleanedName}"`,
        createdAt: Date.now(),
      });

      // Notify invited members
      for (const uid of pickedIds) {
        sendPushNotification({
          recipientId: uid,
          sender: currentUser,
          type: 'message',
          title: `دعوة لمجموعة خاصة: ${cleanedName}`,
          body: members[uid].status === 'requested'
            ? `أضافك @${currentUser.username} — تحقق من طلبات المراسلة`
            : `أضافك @${currentUser.username} إلى المجموعة`,
          targetId: currentUser.id,
        }).catch(() => undefined);
      }

      setCreateGroupOpen(false);
      setGroupNameDraft('');
      setGroupAvatarDraft('');
      setSelectedGroupMemberIds({});
      setGroupFriendSearch('');
      setSidebarTab('chats');
      handleSelectTarget({ kind: 'group', id: grpId });
    } finally {
      setCreatingGroup(false);
    }
  };

  const isUserGroupAdminOrCreator = (group: GroupChat, userId: string): boolean => {
    if (!group) return false;
    if (group.creatorId === userId) return true;
    return Boolean(group.adminIds?.includes(userId));
  };

  const handleRenameGroup = async () => {
    if (!activeGroup || !isUserGroupAdminOrCreator(activeGroup, currentUser.id)) return;
    const cleaned = renameGroupDraft.trim();
    if (cleaned.length < 2) return;
    await update(ref(db, `groups/${activeGroup.id}`), { name: cleaned });
  };

  const handleChangeActiveGroupAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeGroup || !isUserGroupAdminOrCreator(activeGroup, currentUser.id)) return;
    if (!isSafeUploadFile(file, 'image')) {
      setSendError('نوع الصورة غير مدعوم.');
      return;
    }
    setUploadingGroupAvatar(true);
    try {
      const url = await uploadToCloudinary(file, 'image');
      await update(ref(db, `groups/${activeGroup.id}`), { avatar: url });
    } finally {
      setUploadingGroupAvatar(false);
    }
  };

  const handleAddGroupMember = async (targetUser: FlostaUser) => {
    if (!activeGroup || !isUserGroupAdminOrCreator(activeGroup, currentUser.id)) return;
    const isMutualFriend = Boolean(
      currentUser.followingIds?.[targetUser.id] && targetUser.followingIds?.[currentUser.id]
    );
    await set(ref(db, `groups/${activeGroup.id}/members/${targetUser.id}`), {
      status: isMutualFriend ? 'active' : 'requested',
      role: 'member',
      addedBy: currentUser.id,
      joinedAt: Date.now(),
    });
    sendPushNotification({
      recipientId: targetUser.id,
      sender: currentUser,
      type: 'message',
      title: `دعوة لمجموعة: ${activeGroup.name}`,
      body: isMutualFriend
        ? `أضافك @${currentUser.username} إلى مجموعة "${activeGroup.name}"`
        : `أضافك @${currentUser.username} إلى مجموعة — تحقق من طلبات المراسلة`,
      targetId: currentUser.id,
    }).catch(() => undefined);
  };

  const handleRemoveGroupMember = async (targetUserId: string) => {
    if (!activeGroup || !isUserGroupAdminOrCreator(activeGroup, currentUser.id)) return;
    if (targetUserId === activeGroup.creatorId) return;
    // Admins cannot remove other admins unless they are creator
    const targetIsAdmin = Boolean(activeGroup.adminIds?.includes(targetUserId));
    if (targetIsAdmin && activeGroup.creatorId !== currentUser.id) return;

    await remove(ref(db, `groups/${activeGroup.id}/members/${targetUserId}`));
    if (activeGroup.adminIds?.includes(targetUserId)) {
      const nextAdmins = activeGroup.adminIds.filter((id) => id !== targetUserId);
      await update(ref(db, `groups/${activeGroup.id}`), { adminIds: nextAdmins });
    }
  };

  const handleToggleGroupAdmin = async (targetUserId: string, makeAdmin: boolean) => {
    if (!activeGroup || targetUserId === activeGroup.creatorId) return;
    // Only creator can remove admin status of another admin, or promote
    if (!makeAdmin && activeGroup.creatorId !== currentUser.id) return;
    if (makeAdmin && !isUserGroupAdminOrCreator(activeGroup, currentUser.id)) return;

    const currentAdmins = activeGroup.adminIds || [activeGroup.creatorId];
    let nextAdmins = [...currentAdmins];
    if (makeAdmin) {
      if (!nextAdmins.includes(targetUserId)) {
        nextAdmins.push(targetUserId);
      }
    } else {
      nextAdmins = nextAdmins.filter((id) => id !== targetUserId);
    }
    if (!nextAdmins.includes(activeGroup.creatorId)) {
      nextAdmins.unshift(activeGroup.creatorId);
    }
    await update(ref(db, `groups/${activeGroup.id}`), { adminIds: nextAdmins });
    setOpenGroupAdminMenuMemberId(null);
  };

  const handleLeaveGroup = async () => {
    if (!activeGroup) return;
    await remove(ref(db, `groups/${activeGroup.id}/members/${currentUser.id}`));
    setChatInfoOpen(false);
    setActiveTarget(null);
  };

  const downloadImageToStudio = (url: string, filename: string) => {
    const safeUrl = sanitizeMediaUrl(url, { allowDataImage: true });
    if (!safeUrl) return;
    const link = document.createElement('a');
    link.href = safeUrl;
    link.download = filename;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleUnsendMessage = async (msg: ChatMessage) => {
    if (!threadBasePath || msg.senderId !== currentUser.id) return;
    await remove(ref(db, `${threadBasePath}/messages/${msg.id}`));
    setActionMsg(null);
  };

  const handleDeleteForMe = async (msg: ChatMessage) => {
    if (!threadBasePath) return;
    await update(ref(db, `${threadBasePath}/messages/${msg.id}/deletedFor`), {
      [currentUser.id]: true,
    });
    setActionMsg(null);
  };

  const handleReactMessage = async (msg: ChatMessage, emojiChar: string) => {
    if (!threadBasePath || !emojiChar) return;
    const currentReaction = msg.reactions?.[currentUser.id];
    await update(ref(db, `${threadBasePath}/messages/${msg.id}/reactions`), {
      [currentUser.id]: currentReaction === emojiChar ? null : emojiChar,
    });
    setActionMsg(null);
    setCustomMsgEmoji('');
  };

  const handleChangeTheme = async (themeId: ChatThemeId) => {
    if (!threadBasePath) return;
    await set(ref(db, `${threadBasePath}/theme`), themeId);
    setChatTheme(themeId);
  };

  const handleUploadChatWallpaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !threadBasePath) return;
    if (!isSafeUploadFile(file, 'image')) {
      setWallpaperError('يرجى اختيار صورة صالحة (JPG/PNG/WebP/GIF) من الاستديو.');
      return;
    }
    setUploadingWallpaper(true);
    setWallpaperError(null);
    try {
      const url = await uploadToCloudinary(file, 'image');
      await set(ref(db, `${threadBasePath}/wallpapers/${currentUser.id}`), url);
      setChatWallpaper(url);
    } catch {
      setWallpaperError('تعذر رفع خلفية الشات، تأكد من الاتصال وحاول مجدداً.');
    } finally {
      setUploadingWallpaper(false);
    }
  };

  const handleRemoveChatWallpaper = async () => {
    if (!threadBasePath) return;
    setWallpaperError(null);
    await remove(ref(db, `${threadBasePath}/wallpapers/${currentUser.id}`));
    setChatWallpaper('');
  };

  const handleToggleMute = async () => {
    if (!threadBasePath) return;
    await set(ref(db, `${threadBasePath}/mutedBy/${currentUser.id}`), !isMuted);
  };

  const handleClearChatForMe = async () => {
    if (!threadBasePath || messages.length === 0) return;
    const updates: Record<string, unknown> = {};
    messages.forEach((m) => {
      updates[`${threadBasePath}/messages/${m.id}/deletedFor/${currentUser.id}`] = true;
    });
    await update(ref(db), updates);
    setChatInfoOpen(false);
  };

  const toggleSelectMessage = (id: string) => {
    setSelectedIds((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = true;
      return next;
    });
  };

  const selectedCount = Object.keys(selectedIds).length;
  const selectedMessages = messages.filter((m) => selectedIds[m.id]);
  const allSelectedAreMine =
    selectedMessages.length > 0 &&
    selectedMessages.every((m) => m.senderId === currentUser.id);

  const handleBatchDeleteForMe = async () => {
    if (!threadBasePath || selectedCount === 0) return;
    const updates: Record<string, unknown> = {};
    for (const id of Object.keys(selectedIds)) {
      updates[`${threadBasePath}/messages/${id}/deletedFor/${currentUser.id}`] = true;
    }
    await update(ref(db), updates);
    setSelectedIds({});
    setSelectMode(false);
  };

  const handleBatchUnsendForAll = async () => {
    if (!threadBasePath || !allSelectedAreMine) return;
    const updates: Record<string, unknown> = {};
    for (const id of Object.keys(selectedIds)) {
      updates[`${threadBasePath}/messages/${id}`] = null;
    }
    await update(ref(db), updates);
    setSelectedIds({});
    setSelectMode(false);
  };

  const hasTypedText = text.length > 0;
  const themeConfig = CHAT_THEMES[chatTheme] || CHAT_THEMES.default;
  const activeMentionQuery = getActiveMentionQuery(text);
  const hasActiveConversation = Boolean(partner || activeGroup);

  return (
    <div
      className={`fixed inset-0 z-50 bg-black flex flex-col sm:flex-row overscroll-y-none ${
        chatClosing ? 'flosta-chat-exit' : 'flosta-chat-enter'
      }`}
    >
      {/* Contacts & Groups Sidebar */}
      <aside
        className={`${
          hasActiveConversation ? 'hidden sm:flex' : 'flex'
        } relative w-full sm:w-80 lg:w-96 flex-col border-l border-zinc-900 bg-zinc-950 h-full`}
      >
        <div className="px-4 py-3.5 border-b border-zinc-900 flex items-center justify-between gap-2 shrink-0">
          <h2 className="text-base font-display font-bold text-white">المحادثات</h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCreateGroupOpen(true)}
              className="px-3 h-8 rounded-full bg-[#0095F6]/15 hover:bg-[#0095F6]/25 border border-[#0095F6]/40 text-sky-300 text-xs font-bold transition-colors"
            >
              + مجموعة
            </button>
            <button
              type="button"
              onClick={handleAnimatedClose}
              aria-label="إغلاق المحادثات"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-2.5 border-b border-zinc-900 space-y-2 shrink-0">
          {sidebarTab === 'requests' && (
            <div className="flex items-center justify-between px-1 py-1">
              <button
                type="button"
                onClick={() => setSidebarTab('chats')}
                className="flex items-center gap-1.5 text-xs font-semibold text-[#0095F6] hover:text-sky-400 min-h-[36px] px-1"
              >
                <BackArrowIcon className="w-4 h-4" />
                <span>الرسائل</span>
              </button>
              <span className="text-xs font-display font-bold text-white">
                طلبات المراسلة{totalRequestsCount > 0 ? ` (${totalRequestsCount})` : ''}
              </span>
              <span className="w-14" aria-hidden="true" />
            </div>
          )}

          <input
            type="text"
            value={contactSearch}
            onChange={(e) => setContactSearch(e.target.value)}
            placeholder={sidebarTab === 'requests' ? 'ابحث في الطلبات...' : 'ابحث عن مستخدم أو مجموعة...'}
            className="w-full h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
          />
        </div>

        {/* Instagram-style 24h Chat Notes Strip */}
        {sidebarTab === 'chats' && (
          <div className="px-3 pt-4 pb-3 border-b border-zinc-900/70 flex items-end gap-3.5 overflow-x-auto no-scrollbar shrink-0">
            {/* My Note (+ ملاحظتك) */}
            {(() => {
              const myLikesCount = Object.keys(myActiveNote?.likes || {}).length;
              return (
                <button
                  type="button"
                  onClick={() => {
                    setNoteDraftText(myActiveNote?.text || '');
                    setNoteSelectedSound(myActiveNote?.soundTrack || null);
                    setNoteSoundPickerOpen(false);
                    setNoteSoundSearch('');
                    setNoteModalOpen(true);
                  }}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-[78px] relative pt-7 group"
                >
                  {/* Floating Thought Bubble + Stepped Tail Dots */}
                  <div className="absolute top-0 inset-x-0 flex flex-col items-center z-10 pointer-events-none">
                    <div className="max-w-[82px] px-2.5 py-1.5 rounded-[18px] bg-[#262626] border border-white/10 shadow-[0_6px_18px_rgba(0,0,0,0.65)] text-[10.5px] leading-[1.3] text-center">
                      {myActiveNote?.soundTrack && (
                        <div className="flex items-center justify-center gap-1 text-sky-400 font-semibold mb-0.5">
                          <svg viewBox="0 0 24 24" fill="currentColor" className="w-2.5 h-2.5 shrink-0">
                            <path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z" />
                          </svg>
                          <span className="truncate max-w-[54px]">{myActiveNote.soundTrack.title}</span>
                        </div>
                      )}
                      {myActiveNote ? (
                        myActiveNote.text ? (
                          <p className="text-white font-medium line-clamp-2 emoji-native">
                            {myActiveNote.text}
                          </p>
                        ) : null
                      ) : (
                        <p className="text-zinc-400 font-medium">ملاحظة...</p>
                      )}
                    </div>
                    <div className="flex flex-col items-end w-10 -mt-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#262626] border border-white/10" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#262626] border border-white/10 mt-0.5 ml-1" />
                    </div>
                  </div>

                  <div className="relative mt-1.5 transition-transform group-active:scale-95">
                    <Avatar src={currentUser.avatar} name={currentUser.fullName} size="lg" />
                    {!myActiveNote ? (
                      <span className="absolute -bottom-0.5 -left-0.5 w-5 h-5 rounded-full bg-[#0095F6] border-2 border-black text-white text-xs font-bold flex items-center justify-center shadow">
                        +
                      </span>
                    ) : myLikesCount > 0 ? (
                      <span className="absolute -bottom-1 -left-1 px-1.5 h-5 rounded-full bg-rose-600 border-2 border-black text-white text-[10px] font-bold flex items-center gap-0.5 shadow">
                        <HeartIcon filled className="w-2.5 h-2.5" />
                        <span>{myLikesCount}</span>
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[11px] text-zinc-400 truncate w-full text-center font-medium">
                    ملاحظتك
                  </span>
                </button>
              );
            })()}

            {/* Followed Friends' Active Notes */}
            {followedActiveNotes.map((note) => {
              const author = usersMap[note.userId];
              const noteAvatar = author?.avatar || note.avatar;
              const noteName = author?.fullName || note.fullName;
              const likedByMe = Boolean(note.likes?.[currentUser.id]);
              return (
                <button
                  key={note.userId}
                  type="button"
                  onClick={() => {
                    setNoteReplyDraft('');
                    setFriendNoteAudioMuted(false);
                    setActiveFriendNote(note);
                  }}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-[78px] relative pt-7 group"
                >
                  <div className="absolute top-0 inset-x-0 flex flex-col items-center z-10 pointer-events-none">
                    <div className="max-w-[82px] px-2.5 py-1.5 rounded-[18px] bg-[#262626] border border-white/10 shadow-[0_6px_18px_rgba(0,0,0,0.65)] text-[10.5px] leading-[1.3] text-center">
                      {note.soundTrack && (
                        <div className="flex items-center justify-center gap-1 text-sky-400 font-semibold mb-0.5">
                          <svg viewBox="0 0 24 24" fill="currentColor" className="w-2.5 h-2.5 shrink-0">
                            <path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z" />
                          </svg>
                          <span className="truncate max-w-[54px]">{note.soundTrack.title}</span>
                        </div>
                      )}
                      {note.text && (
                        <p className="text-white font-medium line-clamp-2 emoji-native">
                          {note.text}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col items-end w-10 -mt-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#262626] border border-white/10" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#262626] border border-white/10 mt-0.5 ml-1" />
                    </div>
                  </div>

                  <div className="relative mt-1.5 transition-transform group-active:scale-95">
                    <Avatar src={noteAvatar} name={noteName} size="lg" />
                    {likedByMe && (
                      <span className="absolute -bottom-0.5 -left-0.5 w-5 h-5 rounded-full bg-zinc-900 border-2 border-black text-rose-500 flex items-center justify-center shadow">
                        <HeartIcon filled className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center">
                    {noteName}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Instagram-style Messages Title + Compact Blue Requests Link */}
        {sidebarTab === 'chats' && (
          <div className="px-4 pt-2.5 pb-1 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-display font-bold text-white">الرسائل</h3>
              {primaryUnreadTotal > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#0095F6] text-[10px] font-bold text-white font-mono-num">
                  {primaryUnreadTotal > 99 ? '99+' : primaryUnreadTotal}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSidebarTab('requests')}
              className="text-xs font-semibold text-[#0095F6] hover:text-sky-400 active:opacity-75 transition-colors py-1 px-1"
            >
              {totalRequestsCount > 0 ? `الطلبات (${totalRequestsCount})` : 'الطلبات'}
            </button>
          </div>
        )}

        <div className="relative flex-1 overflow-hidden flex flex-col mt-1">
          {sidebarPtr.isPulling && (sidebarPtr.pullDistance > 15 || sidebarPtr.refreshing) && (
            <PullToRefreshIndicator
              pullDistance={sidebarPtr.pullDistance}
              refreshing={sidebarPtr.refreshing}
              threshold={75}
              positioning="absolute"
              topOffsetClass="top-2"
            />
          )}
          <div
            ref={sidebarScrollRef}
            className="flex-1 overflow-y-auto overscroll-y-contain divide-y divide-zinc-900/60"
          >
          {sidebarTab === 'chats' && (
            <>
              {/* Active Private Groups */}
              {myActiveGroups.length > 0 && (
                <div className="py-1">
                  <p className="px-4 py-1.5 text-[11px] font-semibold text-zinc-500">
                    المجموعات الخاصة ({myActiveGroups.length})
                  </p>
                  {myActiveGroups.map((grp) => {
                    const active = activeTarget?.kind === 'group' && activeTarget.id === grp.id;
                    const activeCount = Object.values(grp.members || {}).filter(
                      (m) => m.status === 'active'
                    ).length;
                    const grpUnread = countThreadUnread(grp.messages, grp.lastReadAt);
                    return (
                      <button
                        key={grp.id}
                        type="button"
                        onClick={() => handleSelectTarget({ kind: 'group', id: grp.id })}
                        className={`w-full flex items-center justify-between gap-2.5 px-4 py-3 text-right transition-colors ${
                          active ? 'bg-zinc-900' : 'hover:bg-zinc-900/50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <Avatar src={grp.avatar} name={grp.name} size="md" />
                          <div className="flex-1 min-w-0 flex flex-col gap-1">
                            <p className="text-sm font-bold text-white leading-relaxed py-1 truncate">{grp.name}</p>
                            <p className="text-xs text-sky-400 truncate">
                              {grpUnread > 0
                                ? `${grpUnread === 1 ? 'رسالة جديدة' : `${grpUnread} رسائل جديدة`}`
                                : `مجموعة خاصة · ${activeCount} أعضاء`}
                            </p>
                          </div>
                        </div>
                        {grpUnread > 0 && (
                          <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#0095F6] text-[11px] font-bold text-white font-mono-num flex items-center justify-center shrink-0">
                            {grpUnread > 99 ? '99+' : grpUnread}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Primary 1:1 Contacts */}
              {primaryContacts.map((user) => {
                const active = activeTarget?.kind === 'dm' && activeTarget.id === user.id;
                const chatId = getChatId(currentUser.id, user.id);
                const thread = chatsMap[chatId];
                const unreadCount = countThreadUnread(thread?.messages, thread?.lastReadAt);
                const dmMeta = getDmRequestStatus(user);
                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => handleSelectTarget({ kind: 'dm', id: user.id })}
                    className={`w-full flex items-center justify-between gap-2.5 px-4 py-3 text-right transition-colors ${
                      active ? 'bg-zinc-900' : 'hover:bg-zinc-900/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <Avatar src={user.avatar} name={user.fullName} size="md" />
                      <div className="flex-1 min-w-0 flex flex-col gap-1">
                        <UserNameBadge
                          name={user.fullName}
                          verified={user.verified}
                          className="text-sm font-bold text-white leading-relaxed py-1 truncate"
                        />
                        <p
                          className={`text-xs truncate emoji-native ${
                            unreadCount > 0 ? 'font-bold text-white' : 'text-zinc-400'
                          }`}
                        >
                          {unreadCount > 0
                            ? dmMeta.lastPreview ||
                              (unreadCount === 1
                                ? 'رسالة جديدة'
                                : unreadCount === 2
                                ? 'رسالتان جديدتان'
                                : `${unreadCount} رسائل جديدة`)
                            : dmMeta.lastPreview ||
                              (user.officialRole === 'ai'
                                ? 'دردشة وتصميم صور بالذكاء الاصطناعي'
                                : user.officialRole === 'agent'
                                ? 'الدعم الفني السريع'
                                : user.officialRole === 'treasury'
                                ? 'الحساب الرسمي والبلاغات'
                                : `@${user.username}`)}
                        </p>
                      </div>
                    </div>
                    {unreadCount > 0 && (
                      <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#0095F6] text-[11px] font-bold text-white font-mono-num flex items-center justify-center shrink-0">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </>
          )}

          {sidebarTab === 'requests' && (
            <>
              <div className="px-4 py-2.5 bg-zinc-950/90 border-b border-zinc-900 flex items-center justify-between gap-2">
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  طلبات المراسلة وإضافات المجموعات من أشخاص لست صديقهم
                </p>
                <button
                  type="button"
                  onClick={() => setSidebarTab('chats')}
                  className="text-[11px] font-bold text-[#0095F6] shrink-0"
                >
                  رجوع للدردشات
                </button>
              </div>
              {totalRequestsCount === 0 ? (
                <div className="py-16 text-center px-6">
                  <p className="text-sm font-semibold text-zinc-300">لا توجد طلبات مراسلة حالياً</p>
                  <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
                    عندما يراسلك شخص لست صديقه أو يضيفك شخص لمجموعة وأنتما لستما صديقين ستظهر هنا للقبول أو الحذف أو الحظر.
                  </p>
                </div>
              ) : (
                <>
                  {myRequestedGroups.map((grp) => {
                    const inviterId = grp.members?.[currentUser.id]?.addedBy || grp.creatorId;
                    const inviter = usersMap[inviterId];
                    const active = activeTarget?.kind === 'group' && activeTarget.id === grp.id;
                    return (
                      <button
                        key={grp.id}
                        type="button"
                        onClick={() => handleSelectTarget({ kind: 'group', id: grp.id })}
                        className={`w-full flex items-center gap-3 px-4 py-3 text-right transition-colors ${
                          active ? 'bg-zinc-900' : 'hover:bg-zinc-900/50'
                        }`}
                      >
                        <Avatar src={grp.avatar} name={grp.name} size="md" />
                        <div className="flex-1 min-w-0 flex flex-col gap-1">
                          <p className="text-sm font-bold text-white leading-relaxed py-1 truncate">{grp.name}</p>
                          <p className="text-xs text-amber-300 truncate">
                            أضافك @{inviter?.username || 'user'} لمجموعة (لستما صديقين)
                          </p>
                        </div>
                      </button>
                    );
                  })}

                  {dmRequests.map((user) => {
                    const active = activeTarget?.kind === 'dm' && activeTarget.id === user.id;
                    const reqMeta = getDmRequestStatus(user);
                    return (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => handleSelectTarget({ kind: 'dm', id: user.id })}
                        className={`w-full flex items-center gap-3 px-4 py-3 text-right transition-colors ${
                          active ? 'bg-zinc-900' : 'hover:bg-zinc-900/50'
                        }`}
                      >
                        <Avatar src={user.avatar} name={user.fullName} size="md" />
                        <div className="flex-1 min-w-0 flex flex-col gap-1">
                          <UserNameBadge
                            name={user.fullName}
                            verified={user.verified}
                            className="text-sm font-bold text-white leading-relaxed py-1 truncate"
                          />
                          <p className="text-xs text-sky-400 truncate">
                            {reqMeta.lastPreview || `طلب مراسلة جديد · @${user.username}`}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </>
              )}
            </>
          )}
        </div>
      </div>
      </aside>

      {/* Active Conversation Pane */}
      <main
        key={activeTarget ? `${activeTarget.kind}:${activeTarget.id}` : 'empty'}
        data-no-ptr="true"
        className={`${hasActiveConversation ? 'flex' : 'hidden sm:flex'} ${
          threadClosing ? 'flosta-chat-exit' : hasActiveConversation ? 'flosta-chat-enter' : ''
        } flex-1 flex-col h-full relative overflow-hidden ${
          chatWallpaper ? 'bg-black' : themeConfig.threadClass
        }`}
      >
        {hasActiveConversation && !chatInfoOpen && sanitizeMediaUrl(chatWallpaper) && (
          <>
            <img
              src={sanitizeMediaUrl(chatWallpaper)}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
            />
            <div className="absolute inset-0 bg-black/45 pointer-events-none" />
          </>
        )}

        <input
          ref={wallpaperInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={handleUploadChatWallpaper}
          className="hidden"
        />

        {hasActiveConversation ? (
          chatInfoOpen ? (
            /* Chat OR Group Details / Settings Page */
            <div className="flex-1 flex flex-col bg-black overflow-y-auto relative z-10">
              <header className="px-4 py-3.5 border-b border-zinc-900 flex items-center justify-between bg-zinc-950 sticky top-0 z-10">
                <button
                  type="button"
                  onClick={() => setChatInfoOpen(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-300 hover:text-white"
                  aria-label="رجوع للمحادثة"
                >
                  <BackArrowIcon className="w-5 h-5" />
                </button>
                <h3 className="text-sm font-display font-bold text-white">
                  {activeGroup ? 'إعدادات المجموعة الخاصة' : 'تفاصيل المحادثة'}
                </h3>
                <span className="w-10" />
              </header>

              {activeGroup ? (
                <div className="p-5 max-w-md w-full mx-auto space-y-5">
                  <div className="flex flex-col items-center text-center gap-2.5">
                    <Avatar src={activeGroup.avatar} name={activeGroup.name} size="xl" />
                    <h4 className="text-base font-display font-bold text-white">{activeGroup.name}</h4>
                    <p className="text-xs text-zinc-400">
                      منشئ المجموعة: @{usersMap[activeGroup.creatorId]?.username || 'user'}
                    </p>

                    {isUserGroupAdminOrCreator(activeGroup, currentUser.id) && (
                      <div className="flex flex-col items-center gap-2">
                        <label className="text-xs font-semibold text-[#0095F6] cursor-pointer hover:underline">
                          {uploadingGroupAvatar ? 'جاري رفع الصورة...' : 'تغيير صورة المجموعة'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            disabled={uploadingGroupAvatar}
                            onChange={handleChangeActiveGroupAvatar}
                            className="hidden"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {isUserGroupAdminOrCreator(activeGroup, currentUser.id) && (
                    <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-3">
                      <p className="text-xs font-bold text-white">تغيير اسم المجموعة</p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={renameGroupDraft}
                          onChange={(e) => setRenameGroupDraft(e.target.value)}
                          className="flex-1 h-10 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-sky-500"
                        />
                        <button
                          type="button"
                          onClick={handleRenameGroup}
                          className="px-4 h-10 rounded-xl bg-[#0095F6] text-white text-xs font-bold"
                        >
                          حفظ
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Group Members */}
                  <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-3">
                    <p className="text-xs font-bold text-white">
                      الأعضاء ({Object.keys(activeGroup.members || {}).length})
                    </p>
                    <div className="space-y-2 max-h-56 overflow-y-auto relative">
                      {Object.entries(activeGroup.members || {}).map(([uid, info]) => {
                        const memberUser = usersMap[uid];
                        if (!memberUser) return null;
                        const isAdminOrCreator = uid === activeGroup.creatorId || Boolean(activeGroup.adminIds?.includes(uid));
                        const isCreator = uid === activeGroup.creatorId;
                        const canManageThisMember =
                          isUserGroupAdminOrCreator(activeGroup, currentUser.id) &&
                          uid !== currentUser.id &&
                          !isCreator &&
                          (activeGroup.creatorId === currentUser.id || !Boolean(activeGroup.adminIds?.includes(uid)));

                        return (
                          <div
                            key={uid}
                            className="flex items-center justify-between gap-2 p-2 rounded-xl bg-zinc-900/70 border border-zinc-800 relative"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenProfile(uid);
                              }}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-right"
                            >
                              <Avatar src={memberUser.avatar} name={memberUser.fullName} size="sm" />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <UserNameBadge
                                    name={memberUser.fullName}
                                    verified={memberUser.verified}
                                    className="text-xs font-bold text-white"
                                  />
                                  {isAdminOrCreator && (
                                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[9px] font-bold">
                                      مشرف
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] text-zinc-400 truncate">
                                  @{memberUser.username}
                                  {isCreator
                                    ? ' · المنشئ'
                                    : info.status === 'requested'
                                    ? ' · بانتظار قبول الطلب'
                                    : ''}
                                </p>
                              </div>
                            </button>

                            {canManageThisMember && (
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenGroupAdminMenuMemberId(
                                      openGroupAdminMenuMemberId === uid ? null : uid
                                    )
                                  }
                                  className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 flex items-center justify-center font-bold"
                                  aria-label="خيارات العضو"
                                >
                                  ⋮
                                </button>

                                {openGroupAdminMenuMemberId === uid && (
                                  <div className="absolute left-0 bottom-full mb-1.5 w-44 rounded-xl bg-zinc-900 border border-zinc-800 shadow-2xl py-1 z-30">
                                    {activeGroup.creatorId === currentUser.id && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleToggleGroupAdmin(
                                            uid,
                                            !activeGroup.adminIds?.includes(uid)
                                          )
                                        }
                                        className="w-full px-3 py-2 text-right text-xs text-white hover:bg-zinc-800 transition-colors"
                                      >
                                        {activeGroup.adminIds?.includes(uid)
                                          ? 'إزالة الإشراف'
                                          : 'تعيين كمشرف'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenGroupAdminMenuMemberId(null);
                                        handleRemoveGroupMember(uid);
                                      }}
                                      className="w-full px-3 py-2 text-right text-xs text-rose-400 hover:bg-zinc-800 transition-colors"
                                    >
                                      إزالة من المجموعة
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {isUserGroupAdminOrCreator(activeGroup, currentUser.id) && (
                      <div className="pt-2 border-t border-zinc-900 space-y-2">
                        <p className="text-xs font-bold text-zinc-300">إضافة أعضاء جدد</p>
                        <input
                          type="text"
                          value={addMemberSearch}
                          onChange={(e) => setAddMemberSearch(e.target.value)}
                          placeholder="ابحث لإضافة صديق..."
                          className="w-full h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none"
                        />
                        <div className="max-h-36 overflow-y-auto space-y-1.5">
                          {eligibleUsers
                            .filter((u) => !u.isOfficial && !activeGroup.members?.[u.id])
                            .filter((u) => {
                              const q = addMemberSearch.trim().toLowerCase();
                              if (!q) return true;
                              return (
                                u.fullName.toLowerCase().includes(q) ||
                                u.username.toLowerCase().includes(q)
                              );
                            })
                            .slice(0, 8)
                            .map((u) => (
                              <div
                                key={u.id}
                                className="flex items-center justify-between p-2 rounded-xl bg-zinc-900 border border-zinc-800"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <Avatar src={u.avatar} name={u.fullName} size="xs" />
                                  <span className="text-xs text-white truncate">{u.fullName}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleAddGroupMember(u)}
                                  className="px-2.5 py-1 rounded-lg bg-[#0095F6] text-white text-[11px] font-bold"
                                >
                                  إضافة
                                </button>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* WhatsApp Gallery Wallpaper & Instagram Themes */}
                  <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 space-y-4">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold text-white">خلفية الشات من الاستديو (واتساب)</h4>
                        {chatWallpaper && (
                          <button
                            type="button"
                            onClick={handleRemoveChatWallpaper}
                            className="text-[11px] font-bold text-rose-400 hover:underline"
                          >
                            إزالة الخلفية
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="w-14 h-20 rounded-xl bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                          {sanitizeMediaUrl(chatWallpaper) ? (
                            <img src={sanitizeMediaUrl(chatWallpaper)} alt="خلفية الشات" className="w-full h-full object-cover" />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-zinc-600" />
                          )}
                        </div>
                        <div className="flex-1 space-y-2">
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            ضع صورة مخصصة من معرض جهازك كخلفية لهذه المجموعة (تظهر لك فقط).
                          </p>
                          <button
                            type="button"
                            disabled={uploadingWallpaper}
                            onClick={() => wallpaperInputRef.current?.click()}
                            className="w-full h-9 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white transition-colors disabled:opacity-50"
                          >
                            {uploadingWallpaper
                              ? 'جاري رفع الخلفية...'
                              : chatWallpaper
                              ? 'تغيير صورة الخلفية'
                              : 'اختيار خلفية من الاستديو'}
                          </button>
                        </div>
                      </div>
                      {wallpaperError && <p className="text-[11px] text-rose-400">{wallpaperError}</p>}
                    </div>

                    <div className="pt-3 border-t border-zinc-900 space-y-2.5">
                      <h4 className="text-xs font-bold text-white">ثيمات المحادثة (إنستغرام)</h4>
                      <div className="grid grid-cols-2 gap-2">
                        {(Object.entries(CHAT_THEMES) as [ChatThemeId, (typeof CHAT_THEMES)[ChatThemeId]][]).map(
                          ([id, cfg]) => {
                            const selected = chatTheme === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() => handleChangeTheme(id)}
                                className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-right transition-colors ${
                                  selected
                                    ? 'bg-zinc-900 border-sky-500 ring-1 ring-sky-500/40'
                                    : 'bg-zinc-900/50 border-zinc-800 hover:bg-zinc-900'
                                }`}
                              >
                                <span className={`w-7 h-7 rounded-full shrink-0 border border-white/20 ${cfg.swatchClass}`} />
                                <span className="text-[11px] font-bold text-white truncate">{cfg.name}</span>
                              </button>
                            );
                          }
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleLeaveGroup}
                    className="w-full h-11 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/30 text-rose-400 text-xs font-bold"
                  >
                    مغادرة المجموعة
                  </button>
                </div>
              ) : partner ? (
                <div className="p-5 max-w-md w-full mx-auto space-y-6">
                  {/* Partner Hero Card */}
                  <div className="flex flex-col items-center text-center gap-2 pt-2">
                    <Avatar src={partner.avatar} name={partner.fullName} size="xl" />
                    <UserNameBadge
                      name={partner.fullName}
                      verified={partner.verified}
                      className="text-base font-display font-bold text-white"
                    />
                    <p className="text-xs text-zinc-400" dir="ltr">@{partner.username}</p>
                    {partner.bio && (
                      <p className="text-xs text-zinc-300 max-w-xs leading-relaxed">{partner.bio}</p>
                    )}
                  </div>

                  {/* Primary Actions: Profile + Audio + Video Call */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenProfile(partner.id);
                      }}
                      className="p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 text-white transition-colors"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-5 h-5">
                        <circle cx="12" cy="8" r="4" />
                        <path strokeLinecap="round" d="M4 20c1.8-3.8 5-5.5 8-5.5s6.2 1.7 8 5.5" />
                      </svg>
                      <span className="text-xs font-semibold">الملف الشخصي</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onStartCall(partner.id, 'audio')}
                      className="p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 text-white transition-colors"
                    >
                      <PhoneIcon className="w-5 h-5" />
                      <span className="text-xs font-semibold">مكالمة صوتية</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onStartCall(partner.id, 'video')}
                      className="p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 text-white transition-colors"
                    >
                      <VideoCallIcon className="w-5 h-5" />
                      <span className="text-xs font-semibold">مكالمة فيديو</span>
                    </button>
                  </div>

                  {/* WhatsApp Gallery Wallpaper Picker */}
                  <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-white">خلفية الشات من الاستديو (واتساب)</h4>
                      {chatWallpaper && (
                        <button
                          type="button"
                          onClick={handleRemoveChatWallpaper}
                          className="text-[11px] font-bold text-rose-400 hover:underline"
                        >
                          إزالة الخلفية
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="w-16 h-24 rounded-xl bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                        {sanitizeMediaUrl(chatWallpaper) ? (
                          <img src={sanitizeMediaUrl(chatWallpaper)} alt="خلفية المحادثة" className="w-full h-full object-cover" />
                        ) : (
                          <ImageIcon className="w-6 h-6 text-zinc-600" />
                        )}
                      </div>
                      <div className="flex-1 space-y-2">
                        <p className="text-[11px] text-zinc-400 leading-relaxed">
                          اختر صورة من جهازك كخلفية لهذه الدردشة مثل واتساب، مع الحفاظ على وضوح الرسائل.
                        </p>
                        <button
                          type="button"
                          disabled={uploadingWallpaper}
                          onClick={() => wallpaperInputRef.current?.click()}
                          className="w-full h-10 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-xs font-bold transition-colors"
                        >
                          {uploadingWallpaper
                            ? 'جاري رفع الخلفية...'
                            : chatWallpaper
                            ? 'تغيير صورة الخلفية'
                            : 'اختيار خلفية من الاستديو'}
                        </button>
                      </div>
                    </div>
                    {wallpaperError && <p className="text-[11px] text-rose-400">{wallpaperError}</p>}
                  </div>

                  {/* Instagram Chat Themes Picker */}
                  <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 space-y-3">
                    <h4 className="text-xs font-bold text-white">ثيمات المحادثة (إنستغرام)</h4>
                    <div className="space-y-2 max-h-72 overflow-y-auto pl-1">
                      {(Object.entries(CHAT_THEMES) as [ChatThemeId, (typeof CHAT_THEMES)[ChatThemeId]][]).map(
                        ([id, cfg]) => {
                          const selected = chatTheme === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => handleChangeTheme(id)}
                              className={`w-full flex items-center justify-between p-3 rounded-xl border transition-colors ${
                                selected
                                  ? 'bg-zinc-900 border-sky-500'
                                  : 'bg-zinc-950 border-zinc-800/80 hover:bg-zinc-900/60'
                              }`}
                            >
                              <div className="flex items-center gap-3 text-right">
                                <span
                                  className={`w-7 h-7 rounded-full border border-white/25 shrink-0 ${cfg.swatchClass}`}
                                />
                                <div>
                                  <p className="text-xs font-semibold text-white">{cfg.name}</p>
                                  <p className="text-[10px] text-zinc-400">{cfg.subtitle}</p>
                                </div>
                              </div>
                              <span className={`text-[11px] font-semibold ${selected ? 'text-sky-400' : 'text-zinc-500'}`}>
                                {selected ? 'مفعّل' : 'اختيار'}
                              </span>
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>

                  {/* Privacy & Conversation Controls */}
                  <div className="bg-zinc-950 border border-zinc-800 rounded-2xl divide-y divide-zinc-900 overflow-hidden">
                    <button
                      type="button"
                      onClick={handleToggleMute}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-right hover:bg-zinc-900/70 transition-colors"
                    >
                      <span className="text-xs font-semibold text-white">كتم إشعارات المحادثة</span>
                      <span className={`text-xs font-semibold ${isMuted ? 'text-amber-400' : 'text-zinc-400'}`}>
                        {isMuted ? 'مكتومة' : 'مفعّلة'}
                      </span>
                    </button>

                    {messages.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearChatForMe}
                        className="w-full px-4 py-3.5 text-right text-xs font-semibold text-zinc-300 hover:bg-zinc-900/70 transition-colors"
                      >
                        مسح المحادثة من عندي
                      </button>
                    )}

                    {!partner.isOfficial && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenReport({
                            targetType: 'chat',
                            targetId: getChatId(currentUser.id, partner.id),
                            targetUserId: partner.id,
                            targetUserName: partner.fullName,
                            targetUsername: partner.username,
                          })
                        }
                        className="w-full px-4 py-3.5 text-right text-xs font-semibold text-amber-400 hover:bg-amber-500/10 transition-colors"
                      >
                        الإبلاغ عن المحادثة أو الحساب
                      </button>
                    )}

                    {!partner.isOfficial && (
                      <button
                        type="button"
                        onClick={() => onToggleBlockUser(partner.id)}
                        className={`w-full px-4 py-3.5 text-right text-xs font-bold transition-colors ${
                          isPartnerBlocked
                            ? 'text-emerald-400 hover:bg-emerald-500/10'
                            : 'text-rose-400 hover:bg-rose-500/10'
                        }`}
                      >
                        {isPartnerBlocked ? 'إلغاء حظر هذا المستخدم' : 'حظر هذا المستخدم'}
                      </button>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              {/* Chat / Group Header */}
              {selectMode ? (
                <header className="relative z-10 px-4 py-3 border-b border-zinc-900 flex items-center justify-between bg-zinc-950/90 backdrop-blur-md">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode(false);
                        setSelectedIds({});
                      }}
                      className="text-xs font-semibold text-zinc-400 hover:text-white"
                    >
                      إلغاء
                    </button>
                    <span className="text-sm font-bold text-white font-mono-num">
                      تم تحديد {selectedCount}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const all: Record<string, boolean> = {};
                      messages.forEach((m) => {
                        all[m.id] = true;
                      });
                      setSelectedIds(all);
                    }}
                    className="text-xs font-semibold text-[#0095F6]"
                  >
                    تحديد الكل
                  </button>
                </header>
              ) : (
                <header className="relative z-10 px-3 sm:px-5 py-3 border-b border-zinc-900/80 flex items-center justify-between bg-zinc-950/80 backdrop-blur-md">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={handleAnimatedBackToList}
                      className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-300"
                      aria-label="رجوع"
                    >
                      <BackArrowIcon className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setChatInfoOpen(true)}
                      className="flex items-center gap-2.5 min-w-0 text-right hover:opacity-85 transition-opacity"
                    >
                      {activeGroup ? (
                        <>
                          <Avatar src={activeGroup.avatar} name={activeGroup.name} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">{activeGroup.name}</p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              مجموعة خاصة · اضغط للإعدادات
                            </p>
                          </div>
                        </>
                      ) : partner ? (
                        <>
                          <Avatar src={partner.avatar} name={partner.fullName} size="sm" />
                          <div className="min-w-0">
                            <UserNameBadge
                              name={partner.fullName}
                              verified={partner.verified}
                              className="text-sm font-bold text-white"
                            />
                            <p className="text-[11px] text-zinc-400 truncate" dir="ltr">
                              @{partner.username}
                            </p>
                          </div>
                        </>
                      ) : null}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setAppearanceSheetOpen(true)}
                      aria-label="ثيمات وخلفية المحادثة"
                      title="ثيمات وخلفية المحادثة"
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-zinc-200 hover:bg-zinc-900 transition-colors"
                    >
                      <span className={`w-5 h-5 rounded-full border border-white/40 ${themeConfig.swatchClass}`} />
                    </button>

                    {messages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectMode(true)}
                        className="px-2.5 h-9 rounded-lg text-xs font-semibold text-zinc-300 hover:bg-zinc-900"
                      >
                        تحديد
                      </button>
                    )}
                    {partner && (
                      <>
                        <button
                          type="button"
                          onClick={() => onStartCall(partner.id, 'audio')}
                          aria-label="مكالمة صوتية"
                          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-zinc-100 hover:bg-zinc-900"
                        >
                          <PhoneIcon className="w-5 h-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onStartCall(partner.id, 'video')}
                          aria-label="مكالمة فيديو"
                          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-zinc-100 hover:bg-zinc-900"
                        >
                          <VideoCallIcon className="w-5 h-5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={handleAnimatedClose}
                      aria-label="إغلاق"
                      className="hidden sm:flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900"
                    >
                      <CloseIcon className="w-5 h-5" />
                    </button>
                  </div>
                </header>
              )}

              {/* Messages Thread */}
              <div
                ref={threadScrollRef}
                className="relative z-10 flex-1 overflow-y-auto overscroll-y-none p-4 space-y-3"
              >
                {displayedMessages.length === 0 && (
                  <div className="py-16 text-center max-w-xs mx-auto space-y-2">
                    <Avatar
                      src={activeGroup ? activeGroup.avatar : partner?.avatar}
                      name={activeGroup ? activeGroup.name : partner?.fullName || 'فلوستا'}
                      size="lg"
                      className="mx-auto"
                    />
                    <p className="text-sm font-bold text-white">
                      {activeGroup ? activeGroup.name : partner?.fullName}
                    </p>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {isAiPartner
                        ? 'مرحباً! اسألني أي شيء أو اطلب مني تصميم صورة إبداعية وسأرد عليك فوراً.'
                        : activeGroup
                        ? 'مجموعة خاصة بين الأصدقاء — ابدأ المحادثة الآن!'
                        : 'ابدأ المحادثة الآن، أو أرسل صوراً وفيديوهات للعرض لمرة واحدة بأسلوب إنستغرام.'}
                    </p>
                  </div>
                )}

                {displayedMessages.map((msg) => {
                  if (msg.isSystemAlert) {
                    return (
                      <div key={msg.id} className="flex justify-center">
                        <div className="px-3.5 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-amber-200 text-center max-w-sm">
                          {msg.text}
                        </div>
                      </div>
                    );
                  }

                  const isMine = msg.senderId === currentUser.id;
                  const isSelected = Boolean(selectedIds[msg.id]);
                  const msgReactions = Object.values(msg.reactions || {});
                  const senderObj = usersMap[msg.senderId];
                  const isFailed = Boolean(failedMsgIds[msg.id] || msg.localStatus === 'failed');
                  const isSending = !isFailed && Boolean(sendingMsgIds[msg.id] || msg.localStatus === 'sending');
                  const partnerLastReadAt =
                    activeTarget?.kind === 'dm' && partnerId
                      ? chatsMap[getChatId(currentUser.id, partnerId)]?.lastReadAt?.[partnerId] || 0
                      : 0;
                  const isSeen =
                    isMine &&
                    !isSending &&
                    !isFailed &&
                    (msg.seen === true ||
                      (activeTarget?.kind === 'dm' && partnerId
                        ? Boolean(
                            msg.readBy?.[partnerId] ||
                              msg.viewedBy?.[partnerId] ||
                              (msg.seen !== false &&
                                partnerLastReadAt > 0 &&
                                partnerLastReadAt >= (msg.createdAt || 0))
                          )
                        : Object.entries(msg.readBy || {}).some(([uid, val]) => uid !== currentUser.id && Boolean(val)) ||
                          Object.entries(msg.viewedBy || {}).some(([uid, val]) => uid !== currentUser.id && Boolean(val))));

                  const isFreshMsg =
                    Boolean(msg.localStatus) ||
                    (msg.createdAt || 0) >= threadOpenedAtRef.current - 400;

                  return (
                    <div
                      key={msg.id}
                      onClick={() => {
                        if (selectMode) {
                          toggleSelectMessage(msg.id);
                        } else {
                          setActionMsg(msg);
                        }
                      }}
                      className={`flex items-center gap-2.5 cursor-pointer ${
                        isMine ? 'justify-start' : 'justify-end'
                      } ${isFreshMsg ? 'flosta-msg-enter' : ''}`}
                    >
                      {selectMode && (
                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-[#0095F6] border-[#0095F6] text-white'
                              : 'border-zinc-600 bg-transparent'
                          }`}
                        >
                          {isSelected && (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="w-3 h-3">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          )}
                        </div>
                      )}

                      <div className="relative max-w-[78%] sm:max-w-md">
                        {activeGroup && !isMine && senderObj && (
                          <p className="text-[10px] text-zinc-400 mb-1 px-1">
                            {senderObj.fullName}
                          </p>
                        )}
                        <div
                          className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed space-y-2 transition-opacity ${
                            isMine
                              ? `${themeConfig.myBubbleClass} rounded-br-sm shadow-sm`
                              : chatWallpaper
                              ? 'bg-zinc-900/90 backdrop-blur-md text-zinc-100 border border-white/15 rounded-bl-sm shadow-sm'
                              : `${themeConfig.partnerBubbleClass} rounded-bl-sm`
                          } ${isSelected ? 'ring-2 ring-white/70' : ''}`}
                        >
                          {msg.storyReply && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenStory(msg.storyReply!.storyOwnerId, msg.storyReply!.storyId);
                              }}
                              className="w-full flex items-center gap-2.5 p-2 rounded-xl bg-black/30 hover:bg-black/45 border border-white/15 text-right transition-colors"
                            >
                              <div
                                className="w-12 h-[68px] rounded-lg overflow-hidden bg-zinc-900 border border-white/15 shrink-0 flex items-center justify-center relative"
                                style={
                                  msg.storyReply.mediaType === 'text'
                                    ? {
                                        background:
                                          msg.storyReply.bgGradient ||
                                          'linear-gradient(155deg, #f97316, #e11d48, #581c87)',
                                      }
                                    : undefined
                                }
                              >
                                {msg.storyReply.mediaType === 'image' && sanitizeMediaUrl(msg.storyReply.mediaUrl) ? (
                                  <img
                                    src={sanitizeMediaUrl(msg.storyReply.mediaUrl)}
                                    alt="قصة"
                                    className="w-full h-full object-cover"
                                  />
                                ) : msg.storyReply.mediaType === 'video' ? (
                                  <div className="text-[10px] font-bold text-white/85 px-1 text-center">
                                    فيديو
                                  </div>
                                ) : (
                                  <span className="text-[9px] text-white font-semibold px-1 text-center line-clamp-3 emoji-native">
                                    {msg.storyReply.overlayText || 'قصة'}
                                  </span>
                                )}
                              </div>

                              <div className="min-w-0 flex-1 space-y-0.5">
                                <p className="text-[11px] font-bold text-white/95">
                                  {msg.storyReply.kind === 'reaction'
                                    ? 'تفاعل مع قصتك'
                                    : msg.storyReply.kind === 'reply'
                                    ? 'رد على قصتك'
                                    : `قصة من @${msg.storyReply.storyOwnerUsername}`}
                                </p>
                                {msg.storyReply.emoji && (
                                  <p className="text-xl leading-none emoji-native pt-0.5">
                                    {msg.storyReply.emoji}
                                  </p>
                                )}
                                <p className="text-[10px] text-white/70">اضغط لفتح القصة</p>
                              </div>
                            </button>
                          )}

                          {msg.sharedPost && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPost?.(msg.sharedPost!.postId, msg.sharedPost!.type);
                              }}
                              className="w-full flex items-center gap-2.5 p-2 rounded-xl bg-black/30 hover:bg-black/45 border border-white/15 text-right transition-colors"
                            >
                              <div className="w-14 h-16 rounded-lg overflow-hidden bg-zinc-900 border border-white/15 shrink-0 flex items-center justify-center">
                                {sanitizeMediaUrl(msg.sharedPost.mediaUrl) && msg.sharedPost.mediaType !== 'video' ? (
                                  <img
                                    src={sanitizeMediaUrl(msg.sharedPost.mediaUrl)}
                                    alt="مشاركة"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <span className="text-[10px] font-bold text-white/85 px-1 text-center">
                                    {msg.sharedPost.type === 'live'
                                      ? 'بث مباشر'
                                      : msg.sharedPost.type === 'reel'
                                      ? 'ريلز'
                                      : 'فيديو'}
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <p className="text-[11px] font-bold text-white/95 truncate">
                                  {msg.sharedPost.type === 'live'
                                    ? `بث مباشر · @${msg.sharedPost.authorUsername}`
                                    : msg.sharedPost.type === 'reel'
                                    ? `ريلز من @${msg.sharedPost.authorUsername}`
                                    : `منشور من @${msg.sharedPost.authorUsername}`}
                                </p>
                                {msg.sharedPost.caption && (
                                  <p className="text-[11px] text-white/80 line-clamp-1 emoji-native">
                                    {msg.sharedPost.caption}
                                  </p>
                                )}
                                <p className="text-[10px] text-white/65">اضغط للعرض</p>
                              </div>
                            </button>
                          )}

                          {msg.withdrawalRequest && (
                            <div className="p-2.5 rounded-xl bg-black/30 border border-white/15 space-y-1 text-xs">
                              <p className="font-bold text-amber-300">طلب سحب أرباح رسمي</p>
                              <p>الوسيلة: {msg.withdrawalRequest.method}</p>
                              <p className="font-mono-num">المبلغ: ${msg.withdrawalRequest.amountUsd.toFixed(2)}</p>
                              <p>بيانات الاستلام: {msg.withdrawalRequest.accountInfo}</p>
                            </div>
                          )}

                          {/* Instagram-Style View-Once Media Card OR Regular Media */}
                          {msg.viewOnce ? (
                            msg.viewOnceConsumed ? (
                              <div className="flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-black/25 border border-white/10 text-xs text-white/60">
                                <ViewOnceRingIcon opened className="w-4 h-4 shrink-0 text-white/50" />
                                <span className="font-medium">تمت المشاهدة</span>
                              </div>
                            ) : isMine ? (
                              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-black/25 border border-white/20 text-white">
                                <ViewOnceRingIcon className="w-5 h-5 shrink-0 text-white" />
                                <div className="text-right">
                                  <p className="text-xs font-bold leading-tight">
                                    {msg.mediaType === 'video' ? 'فيديو' : 'صورة'} · عرض لمرة واحدة
                                  </p>
                                  <p className="text-[10px] text-white/75 mt-0.5">تم الإرسال · بانتظار الفتح</p>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  viewOnceRemainingMsRef.current = 10000;
                                  setViewOnceHoldPaused(false);
                                  setActiveViewOnceMsg(msg);
                                }}
                                className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-gradient-to-l from-fuchsia-600/35 via-rose-500/30 to-amber-500/25 hover:from-fuchsia-600/50 hover:to-amber-500/40 border border-white/25 text-white transition-all active:scale-[0.98]"
                              >
                                <span className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 p-[2px] flex items-center justify-center shrink-0 shadow-lg">
                                  <span className="w-full h-full rounded-full bg-zinc-950/90 flex items-center justify-center text-white">
                                    <ViewOnceRingIcon className="w-4 h-4" />
                                  </span>
                                </span>
                                <div className="text-right">
                                  <p className="text-xs font-bold leading-tight">
                                    {msg.mediaType === 'video' ? 'عرض الفيديو' : 'عرض الصورة'}
                                  </p>
                                  <p className="text-[10px] text-white/75 mt-0.5">عرض لمرة واحدة</p>
                                </div>
                              </button>
                            )
                          ) : (
                            <>
                              {sanitizeMediaUrl(msg.imageUrl) && (
                                <div className="space-y-2">
                                  <img
                                    src={sanitizeMediaUrl(msg.imageUrl)}
                                    alt="صورة مرسلة"
                                    className="w-full max-w-[280px] rounded-xl object-cover"
                                  />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      downloadImageToStudio(msg.imageUrl!, `flosta_${msg.id}.png`);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/45 hover:bg-black/65 text-xs font-medium text-white transition-colors"
                                  >
                                    <DownloadIcon className="w-3.5 h-3.5" />
                                    <span>تحميل في الاستوديو</span>
                                  </button>
                                </div>
                              )}

                              {sanitizeMediaUrl(msg.videoUrl) && (
                                <video
                                  src={sanitizeMediaUrl(msg.videoUrl)}
                                  controls
                                  playsInline
                                  onClick={(e) => e.stopPropagation()}
                                  className="w-full max-w-[280px] rounded-xl max-h-72 bg-black"
                                />
                              )}
                            </>
                          )}

                          {sanitizeMediaUrl(msg.audioUrl) && (
                            <div className="flex items-center gap-2 min-w-[200px]" onClick={(e) => e.stopPropagation()}>
                              <audio controls src={sanitizeMediaUrl(msg.audioUrl)} className="h-8 max-w-[220px]" />
                            </div>
                          )}

                          {msg.text && (
                            <p className="whitespace-pre-wrap break-words emoji-native">
                              <RichMentionText
                                text={msg.text}
                                users={users}
                                onMentionClick={(uid) => {
                                  onClose();
                                  onOpenProfile(uid);
                                }}
                              />
                            </p>
                          )}
                        </div>

                        {msgReactions.length > 0 && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-xs emoji-native mt-1 shadow">
                            {Array.from(new Set(msgReactions)).map((em) => (
                              <span key={em}>{em}</span>
                            ))}
                            {msgReactions.length > 1 && (
                              <span className="text-[10px] font-mono-num text-zinc-400">
                                {msgReactions.length}
                              </span>
                            )}
                          </div>
                        )}

                        {isMine && (
                          <div className="mt-1 px-1 flex items-center justify-start gap-1 text-[10px] font-medium">
                            {isFailed ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleRetryMessage(msg);
                                }}
                                className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300"
                              >
                                <span>تعذر الإرسال · اضغط لإعادة المحاولة</span>
                              </button>
                            ) : isSending ? (
                              <span className="inline-flex items-center gap-1 text-zinc-400">
                                <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-pulse" />
                                <span>جاري الإرسال</span>
                              </span>
                            ) : isSeen ? (
                              <span className="inline-flex items-center gap-1 text-sky-400">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="w-3 h-3">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M2 13l4 4L15 7" />
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 13l4 4L22 7" />
                                </svg>
                                <span>تمت المشاهدة</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-zinc-400">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="w-3 h-3">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                                <span>تم الإرسال</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {aiThinking && (
                  <div className="flex justify-end">
                    <div className="px-4 py-2.5 rounded-2xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-300">
                      Flosta AI يكتب ردك الآن...
                    </div>
                  </div>
                )}

                <div ref={bottomRef} />
              </div>

              {/* Message Request / Group Request Acceptance Bar OR Multi-Select OR Blocked OR Normal Composer */}
              {selectMode ? (
                <div className="relative z-10 p-3 border-t border-zinc-900 bg-zinc-950/90 backdrop-blur-md flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={selectedCount === 0}
                    onClick={handleBatchDeleteForMe}
                    className="flex-1 h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-800 text-xs font-semibold text-white transition-colors"
                  >
                    حذف المحدد من عندي ({selectedCount})
                  </button>
                  {allSelectedAreMine && (
                    <button
                      type="button"
                      onClick={handleBatchUnsendForAll}
                      className="flex-1 h-11 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition-colors"
                    >
                      إلغاء الإرسال للجميع ({selectedCount})
                    </button>
                  )}
                </div>
              ) : isViewingDmRequest && partner ? (
                <div className="relative z-10 p-4 border-t border-zinc-900 bg-zinc-950/95 backdrop-blur-md space-y-3 text-center">
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    يريد <span className="font-bold text-white">{partner.fullName}</span> (@{partner.username}) مراسلتك. لن يعلم أنك قرأت الرسالة حتى تقبل الطلب.
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={handleAcceptDmRequest}
                      className="h-10 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-bold"
                    >
                      قبول
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteDmRequest}
                      className="h-10 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-bold"
                    >
                      حذف
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onToggleBlockUser(partner.id);
                        setActiveTarget(null);
                      }}
                      className="h-10 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/30 text-rose-400 text-xs font-bold"
                    >
                      حظر
                    </button>
                  </div>
                </div>
              ) : isViewingGroupRequest && activeGroup ? (
                <div className="relative z-10 p-4 border-t border-zinc-900 bg-zinc-950/95 backdrop-blur-md space-y-3 text-center">
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    تمت دعوتك للانضمام إلى مجموعة "{activeGroup.name}" من قِبل @{usersMap[activeGroup.creatorId]?.username || 'user'}.
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={handleAcceptGroupInvite}
                      className="h-10 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-bold"
                    >
                      قبول الدعوة
                    </button>
                    <button
                      type="button"
                      onClick={handleDeclineGroupInvite}
                      className="h-10 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-bold"
                    >
                      حذف
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onToggleBlockUser(activeGroup.creatorId);
                        await handleDeclineGroupInvite();
                      }}
                      className="h-10 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/30 text-rose-400 text-xs font-bold"
                    >
                      حظر المنشئ
                    </button>
                  </div>
                </div>
              ) : isPartnerBlocked && partner ? (
                <div className="relative z-10 p-4 border-t border-zinc-900 bg-zinc-950/95 backdrop-blur-md text-center space-y-2">
                  <p className="text-xs text-zinc-400">لقد قمت بحظر هذا المستخدم.</p>
                  <button
                    type="button"
                    onClick={() => onToggleBlockUser(partner.id)}
                    className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-emerald-400"
                  >
                    إلغاء الحظر لمتابعة المراسلة
                  </button>
                </div>
              ) : (
                <>
                  {isAiPartner && (
                    <div className="relative z-10 px-4 pb-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setText('صمم لي لوحة غروب صحراوي فاخرة')}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-200"
                      >
                        <SparkIcon className="w-3.5 h-3.5 text-sky-400" />
                        <span>تصميم صورة بالذكاء الاصطناعي</span>
                      </button>
                    </div>
                  )}

                  {activeMentionQuery !== null && (
                    <div className="relative z-10 px-3 pb-1.5">
                      <MentionAutocomplete
                        query={activeMentionQuery}
                        users={users}
                        excludeUserId={currentUser.id}
                        onSelect={(u) => setText((prev) => applyMentionReplacement(prev, u.username))}
                      />
                    </div>
                  )}

                  {sendError && (
                    <div className="relative z-10 px-4 py-1.5 bg-rose-500/15 border-t border-rose-500/30 text-[11px] text-rose-300 text-center">
                      {sendError}
                    </div>
                  )}

                  {viewOnceMode && (
                    <div className="relative z-10 px-4 py-1.5 bg-gradient-to-l from-fuchsia-600/20 via-rose-500/15 to-amber-500/15 border-t border-white/15 text-[11px] text-zinc-100 flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <ViewOnceRingIcon className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>وضع العرض لمرة واحدة مفعّل — اختر صورة أو فيديو من المعرض</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setViewOnceMode(false)}
                        className="text-xs font-bold text-white hover:underline"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => handleSendText(e, false)}
                    className={`relative z-10 p-3 border-t border-zinc-900 flex items-center gap-2 ${
                      chatWallpaper ? 'bg-zinc-950/80 backdrop-blur-md' : 'bg-zinc-950/90 backdrop-blur-md'
                    }`}
                  >
                    <label
                      className={`min-h-[42px] min-w-[42px] rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer shrink-0 ${
                        uploadingMedia ? 'opacity-50 pointer-events-none' : ''
                      }`}
                      aria-label="إرسال صورة أو فيديو"
                    >
                      <ImageIcon className="w-5 h-5" />
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                        disabled={uploadingMedia}
                        onChange={handleMediaPick}
                        className="hidden"
                      />
                    </label>

                    {!isAiPartner && (
                      <button
                        type="button"
                        onClick={() => setViewOnceMode((v) => !v)}
                        title="عرض لمرة واحدة"
                        aria-label="تفعيل العرض لمرة واحدة"
                        className={`min-h-[40px] min-w-[40px] rounded-full border flex items-center justify-center shrink-0 transition-all ${
                          viewOnceMode
                            ? 'bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 border-white/50 text-white shadow-lg'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                        }`}
                      >
                        <ViewOnceRingIcon className="w-5 h-5" />
                      </button>
                    )}

                    {isRecording ? (
                      <div className="flex-1 h-11 px-4 rounded-full bg-rose-500/15 border border-rose-500/40 flex items-center justify-between text-xs text-rose-300">
                        <span>جاري التسجيل... {recordSeconds} ث</span>
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="font-bold text-white bg-rose-600 px-3 py-1 rounded-full"
                        >
                          إرسال الصوت
                        </button>
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder={
                          uploadingMedia
                            ? 'جاري رفع الملف السحابي...'
                            : isAiPartner
                            ? 'تحدث مع Flosta AI أو اطلب تصميماً...'
                            : 'اكتب رسالة أو @منشن...'
                        }
                        className="flex-1 h-11 px-4 rounded-full bg-zinc-900 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-zinc-700"
                      />
                    )}

                    {hasTypedText ? (
                      <button
                        type="submit"
                        aria-label="إرسال"
                        className="min-h-[42px] min-w-[42px] rounded-full bg-[#0095F6] hover:bg-[#1877F2] text-white flex items-center justify-center shrink-0 transition-all"
                      >
                        <SendArrowIcon className="w-5 h-5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={isRecording ? stopRecording : startRecording}
                        aria-label="تسجيل صوتي"
                        className={`min-h-[42px] min-w-[42px] rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          isRecording
                            ? 'bg-rose-600 border-rose-500 text-white'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                        }`}
                      >
                        <MicIcon className="w-5 h-5" />
                      </button>
                    )}
                  </form>
                </>
              )}
            </>
          )
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
            <h3 className="text-lg font-display font-bold text-white">رسائل ومجموعات فلوستا</h3>
            <p className="text-xs text-zinc-400 mt-1.5 max-w-xs">
              اختر محادثة أو مجموعة من القائمة الجانبية، تفقد قسم الطلبات، أو تواصل مع Flosta AI.
            </p>
          </div>
        )}
      </main>

      {/* Instagram-Style Media Send Preview with View-Once Switcher */}
      {pendingMediaDraft && (
        <div className="fixed inset-0 z-[72] bg-black flex flex-col justify-between select-none">
          {/* Top Scrim & Close */}
          <div className="relative z-10 px-4 py-3.5 flex items-center justify-between bg-gradient-to-b from-black/85 via-black/45 to-transparent">
            <button
              type="button"
              disabled={uploadingMedia}
              onClick={handleCancelPendingMedia}
              aria-label="إلغاء المعاينة"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md text-white flex items-center justify-center disabled:opacity-50"
            >
              <CloseIcon className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/15">
              <ViewOnceRingIcon
                opened={pendingMediaDraft.mode === 'keep'}
                className={`w-4 h-4 ${
                  pendingMediaDraft.mode === 'once' ? 'text-rose-400' : 'text-sky-400'
                }`}
              />
              <span className="text-xs font-bold text-white">
                {pendingMediaDraft.mode === 'once' ? 'عرض لمرة واحدة' : 'الاحتفاظ في الدردشة'}
              </span>
            </div>

            <span className="w-10" />
          </div>

          {/* Full Media Stage */}
          <div className="flex-1 relative flex items-center justify-center px-3 overflow-hidden">
            {pendingMediaDraft.mediaType === 'video' ? (
              <video
                src={pendingMediaDraft.previewUrl}
                autoPlay
                loop
                playsInline
                controls
                className="max-w-full max-h-[68vh] rounded-2xl object-contain bg-black"
              />
            ) : (
              <img
                src={pendingMediaDraft.previewUrl}
                alt="معاينة قبل الإرسال"
                className="max-w-full max-h-[68vh] rounded-2xl object-contain"
              />
            )}
          </div>

          {/* Bottom Instagram Direct Controls: View Mode Selector + Caption + Send */}
          <div className="relative z-10 p-4 space-y-3 bg-gradient-to-t from-black via-black/90 to-transparent">
            {!isAiPartner && (
              <div className="grid grid-cols-2 gap-2 max-w-md mx-auto">
                <button
                  type="button"
                  onClick={() =>
                    setPendingMediaDraft((prev) => (prev ? { ...prev, mode: 'once' } : prev))
                  }
                  className={`h-11 px-3 rounded-xl border flex items-center justify-center gap-2 text-xs font-bold transition-all ${
                    pendingMediaDraft.mode === 'once'
                      ? 'bg-gradient-to-l from-fuchsia-600/35 via-rose-500/30 to-amber-500/25 border-rose-400/70 text-white shadow-lg'
                      : 'bg-zinc-900/90 border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  <ViewOnceRingIcon className="w-4 h-4 shrink-0" />
                  <span>عرض لمرة واحدة</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setPendingMediaDraft((prev) => (prev ? { ...prev, mode: 'keep' } : prev))
                  }
                  className={`h-11 px-3 rounded-xl border flex items-center justify-center gap-2 text-xs font-bold transition-all ${
                    pendingMediaDraft.mode === 'keep'
                      ? 'bg-[#0095F6]/20 border-[#0095F6] text-white'
                      : 'bg-zinc-900/90 border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  <ImageIcon className="w-4 h-4 shrink-0" />
                  <span>الاحتفاظ في الدردشة</span>
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 max-w-md mx-auto">
              <input
                type="text"
                value={pendingMediaDraft.caption}
                onChange={(e) =>
                  setPendingMediaDraft((prev) =>
                    prev ? { ...prev, caption: e.target.value } : prev
                  )
                }
                placeholder="أضف تعليقاً (اختياري)..."
                className="flex-1 h-11 px-4 rounded-xl bg-zinc-900/95 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-zinc-600"
              />
              <button
                type="button"
                disabled={uploadingMedia}
                onClick={handleSendPendingMedia}
                className="h-11 px-5 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition-colors"
              >
                <SendArrowIcon className="w-4 h-4" />
                <span>{uploadingMedia ? 'جاري الرفع...' : 'إرسال'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Instagram-Style Fullscreen View-Once Viewer (Hold to pause, auto-vanishes on close/finish) */}
      {activeViewOnceMsg && (() => {
        const sender = usersMap[activeViewOnceMsg.senderId];
        return (
          <div
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={() => setViewOnceHoldPaused(true)}
            onPointerUp={() => setViewOnceHoldPaused(false)}
            onPointerCancel={() => setViewOnceHoldPaused(false)}
            className="fixed inset-0 z-[75] bg-black flex flex-col justify-between select-none"
          >
            {/* Full-bleed Media Layer */}
            <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
              {sanitizeMediaUrl(activeViewOnceMsg.videoUrl) ? (
                <video
                  src={sanitizeMediaUrl(activeViewOnceMsg.videoUrl)}
                  autoPlay
                  playsInline
                  onEnded={handleCloseViewOnce}
                  className="w-full h-full object-contain bg-black"
                />
              ) : sanitizeMediaUrl(activeViewOnceMsg.imageUrl) ? (
                <img
                  src={sanitizeMediaUrl(activeViewOnceMsg.imageUrl)}
                  alt="عرض لمرة واحدة"
                  draggable={false}
                  className="w-full h-full object-contain pointer-events-none"
                />
              ) : null}
            </div>

            {/* Top Instagram Story Progress & Sender Scrim */}
            <div className="relative z-10 px-4 pt-3 pb-8 bg-gradient-to-b from-black/85 via-black/45 to-transparent space-y-3">
              {!activeViewOnceMsg.videoUrl && (
                <div className="w-full h-[3px] rounded-full bg-white/25 overflow-hidden">
                  <div
                    key={activeViewOnceMsg.id}
                    className={`w-full h-full bg-white rounded-full animate-view-once-bar ${
                      viewOnceHoldPaused || screenshotBlurActive ? 'animate-view-once-paused' : ''
                    }`}
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar
                    src={sender?.avatar}
                    name={sender?.fullName || 'فلوستا'}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-white truncate">
                        {sender?.fullName || 'مستخدم فلوستا'}
                      </span>
                      <ViewOnceRingIcon className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    </div>
                    <p className="text-[10px] text-white/75">
                      عرض لمرة واحدة · {viewOnceHoldPaused ? 'متوقف مؤقتاً' : 'اضغط مطولاً للتثبيت'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseViewOnce();
                  }}
                  aria-label="إغلاق وحذف نهائي"
                  className="w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 border border-white/20 text-white flex items-center justify-center shrink-0"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Bottom Optional Caption & Privacy Notice */}
            <div className="relative z-10 px-4 pb-6 pt-10 bg-gradient-to-t from-black/85 via-black/40 to-transparent text-center space-y-1.5 pointer-events-none">
              {activeViewOnceMsg.text && (
                <p className="text-sm font-medium text-white emoji-native max-w-md mx-auto">
                  {activeViewOnceMsg.text}
                </p>
              )}
              <p className="text-[11px] text-white/65">
                محمي من لقطة الشاشة · يختفي فور الإغلاق
              </p>
            </div>

            {/* Active Blur Shield Overlay on Screenshot Attempt */}
            {screenshotBlurActive && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute inset-0 z-30 bg-black/90 backdrop-blur-3xl flex flex-col items-center justify-center p-6 text-center space-y-3"
              >
                <div className="w-14 h-14 rounded-full bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
                  <ViewOnceRingIcon className="w-7 h-7" />
                </div>
                <p className="text-base font-display font-bold text-white">
                  تم تفعيل حماية لقطة الشاشة
                </p>
                <p className="text-xs text-zinc-300 max-w-xs leading-relaxed">
                  تم تشويش المحتوى تلقائياً وإرسال تنبيه في المحادثة لحماية خصوصية العرض لمرة واحدة.
                </p>
                <button
                  type="button"
                  onClick={handleCloseViewOnce}
                  className="px-5 py-2.5 rounded-xl bg-white text-black text-xs font-bold"
                >
                  إغلاق العرض
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* Create Private Group Modal */}
      {createGroupOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setCreateGroupOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden"
          >
            <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setCreateGroupOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
              <h3 className="text-sm font-display font-bold text-white">إنشاء مجموعة خاصة جديدة</h3>
              <span className="w-5" />
            </div>

            <form onSubmit={handleCreateGroup} className="p-4 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="flex flex-col items-center gap-2">
                <Avatar src={groupAvatarDraft} name={groupNameDraft || 'مجموعة'} size="lg" />
                <label className="text-xs font-semibold text-[#0095F6] cursor-pointer">
                  {uploadingGroupAvatar ? 'جاري الرفع...' : 'اختيار صورة المجموعة'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    disabled={uploadingGroupAvatar}
                    onChange={handleGroupAvatarPick}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">اسم المجموعة</label>
                <input
                  type="text"
                  value={groupNameDraft}
                  onChange={(e) => setGroupNameDraft(e.target.value)}
                  placeholder="مثال: أصدقاء الجامعة"
                  required
                  className="w-full h-11 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus:outline-none focus:border-sky-500"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs text-zinc-400">
                  إضافة الأصدقاء (دعوات غير المتابعين لك تصل لقائمة الطلبات)
                </label>
                <input
                  type="text"
                  value={groupFriendSearch}
                  onChange={(e) => setGroupFriendSearch(e.target.value)}
                  placeholder="ابحث عن أصدقاء..."
                  className="w-full h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none"
                />
                <div className="max-h-48 overflow-y-auto space-y-1.5">
                  {eligibleUsers
                    .filter((u) => !u.isOfficial)
                    .filter((u) => {
                      const q = groupFriendSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        u.fullName.toLowerCase().includes(q) ||
                        u.username.toLowerCase().includes(q)
                      );
                    })
                    .map((u) => {
                      const checked = Boolean(selectedGroupMemberIds[u.id]);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() =>
                            setSelectedGroupMemberIds((prev) => ({
                              ...prev,
                              [u.id]: !prev[u.id],
                            }))
                          }
                          className={`w-full flex items-center justify-between p-2.5 rounded-xl border transition-colors ${
                            checked
                              ? 'bg-sky-500/15 border-sky-500/50'
                              : 'bg-zinc-900 border-zinc-800'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={u.avatar} name={u.fullName} size="xs" />
                            <div className="text-right min-w-0">
                              <p className="text-xs font-bold text-white truncate">{u.fullName}</p>
                              <p className="text-[10px] text-zinc-400 truncate" dir="ltr">
                                @{u.username}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-bold text-sky-400">
                            {checked ? 'محدد ✓' : 'إضافة'}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  creatingGroup ||
                  groupNameDraft.trim().length < 2 ||
                  Object.values(selectedGroupMemberIds).filter(Boolean).length === 0
                }
                className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-sm font-bold"
              >
                {creatingGroup ? 'جاري الإنشاء...' : 'إنشاء المجموعة الخاصة'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Instagram-style Message Action Sheet */}
      {actionMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          onClick={() => setActionMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-zinc-950 border border-zinc-800 rounded-2xl p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 bg-zinc-900 rounded-xl border border-zinc-800">
              {QUICK_MESSAGE_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => handleReactMessage(actionMsg, em)}
                  className="w-9 h-9 rounded-lg hover:bg-zinc-800 flex items-center justify-center text-lg emoji-native transition-transform active:scale-90"
                >
                  {em}
                </button>
              ))}
              <input
                type="text"
                maxLength={8}
                value={customMsgEmoji}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  setCustomMsgEmoji(val);
                  if (val) handleReactMessage(actionMsg, val);
                }}
                placeholder="+"
                aria-label="سمايل من لوحة جهازك"
                className="w-9 h-9 rounded-lg bg-zinc-950 border border-zinc-700 text-center text-sm text-white emoji-native focus:outline-none focus:border-sky-500"
              />
            </div>

            {actionMsg.senderId === currentUser.id && (
              <button
                type="button"
                onClick={() => handleUnsendMessage(actionMsg)}
                className="w-full px-4 py-3 rounded-xl hover:bg-rose-500/10 text-right text-sm font-semibold text-rose-400 transition-colors"
              >
                إلغاء الإرسال (حذف من عند الجميع)
              </button>
            )}

            <button
              type="button"
              onClick={() => handleDeleteForMe(actionMsg)}
              className="w-full px-4 py-3 rounded-xl hover:bg-zinc-900 text-right text-sm font-medium text-white transition-colors"
            >
              حذف من عندي فقط
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectMode(true);
                setSelectedIds({ [actionMsg.id]: true });
                setActionMsg(null);
              }}
              className="w-full px-4 py-3 rounded-xl hover:bg-zinc-900 text-right text-sm font-medium text-sky-400 transition-colors"
            >
              تحديد عدة رسائل للحذف معاً
            </button>

            <button
              type="button"
              onClick={() => setActionMsg(null)}
              className="w-full px-4 py-3 rounded-xl hover:bg-zinc-900 text-right text-sm text-zinc-400 transition-colors"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}
      {/* Quick Instagram Themes & WhatsApp Gallery Wallpaper Sheet */}
      {appearanceSheetOpen && hasActiveConversation && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-4"
          onClick={() => setAppearanceSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden flex flex-col max-h-[85vh]"
          >
            <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setAppearanceSheetOpen(false)}
                className="text-zinc-400 hover:text-white"
                aria-label="إغلاق"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
              <h3 className="text-sm font-display font-bold text-white">مظهر المحادثة والخلفيات</h3>
              <span className="w-5" />
            </div>

            <div className="p-4 space-y-5 overflow-y-auto">
              {/* WhatsApp Studio Wallpaper Section */}
              <div className="p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">خلفية الشات من الاستديو (واتساب)</span>
                  {chatWallpaper && (
                    <button
                      type="button"
                      onClick={handleRemoveChatWallpaper}
                      className="text-[11px] font-bold text-rose-400 hover:underline"
                    >
                      إزالة الخلفية
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-14 h-20 rounded-xl bg-zinc-950 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                    {sanitizeMediaUrl(chatWallpaper) ? (
                      <img src={sanitizeMediaUrl(chatWallpaper)} alt="خلفية المحادثة" className="w-full h-full object-cover" />
                    ) : (
                      <ImageIcon className="w-5 h-5 text-zinc-600" />
                    )}
                  </div>
                  <div className="flex-1 space-y-2">
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      اختر أي صورة من الاستديو لتظهر كخلفية خاصة لهذه المحادثة.
                    </p>
                    <button
                      type="button"
                      disabled={uploadingWallpaper}
                      onClick={() => wallpaperInputRef.current?.click()}
                      className="w-full h-9 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-xs font-bold transition-colors"
                    >
                      {uploadingWallpaper
                        ? 'جاري الرفع...'
                        : chatWallpaper
                        ? 'تغيير الخلفية من الاستديو'
                        : 'اختيار صورة من الاستديو'}
                    </button>
                  </div>
                </div>
                {wallpaperError && <p className="text-[11px] text-rose-400">{wallpaperError}</p>}
              </div>

              {/* Instagram Themes Section */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold text-white">ثيمات المحادثة (ستايل إنستغرام)</h4>
                <div className="grid grid-cols-1 gap-2">
                  {(Object.entries(CHAT_THEMES) as [ChatThemeId, (typeof CHAT_THEMES)[ChatThemeId]][]).map(
                    ([id, cfg]) => {
                      const selected = chatTheme === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => handleChangeTheme(id)}
                          className={`w-full flex items-center justify-between p-3 rounded-xl border transition-colors ${
                            selected
                              ? 'bg-zinc-900 border-sky-500'
                              : 'bg-zinc-900/40 border-zinc-800/80 hover:bg-zinc-900'
                          }`}
                        >
                          <div className="flex items-center gap-3 text-right">
                            <span
                              className={`w-8 h-8 rounded-full border border-white/25 shrink-0 ${cfg.swatchClass}`}
                            />
                            <div>
                              <p className="text-xs font-bold text-white">{cfg.name}</p>
                              <p className="text-[10px] text-zinc-400">{cfg.subtitle}</p>
                            </div>
                          </div>
                          <span className={`text-[11px] font-bold ${selected ? 'text-sky-400' : 'text-zinc-500'}`}>
                            {selected ? 'مفعّل' : 'تطبيق'}
                          </span>
                        </button>
                      );
                    }
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Hidden Audio Player for Instagram Notes Music Preview & Playback */}
      <audio ref={noteAudioRef} preload="none" className="hidden" />

      {/* Instagram-style Note Composer Modal (+ ملاحظتك) */}
      {noteModalOpen && (
        <div
          onClick={() => {
            stopNoteAudio();
            setNoteSoundPickerOpen(false);
            setNoteModalOpen(false);
          }}
          className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4"
        >
          <form
            onSubmit={handleSaveMyNote}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl max-h-[92dvh] overflow-y-auto"
          >
            {/* Instagram Notes Header */}
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  stopNoteAudio();
                  setNoteSoundPickerOpen(false);
                  setNoteModalOpen(false);
                }}
                aria-label="إغلاق"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-400 hover:text-white rounded-full"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
              <h3 className="text-sm font-display font-bold text-white">ملاحظة جديدة</h3>
              <button
                type="submit"
                disabled={savingNote || (!noteDraftText.trim() && !noteSelectedSound)}
                className="min-h-[44px] px-3 text-sm font-bold text-[#0095F6] hover:text-sky-400 disabled:opacity-40 transition-colors"
              >
                {savingNote ? 'نشر...' : 'مشاركة'}
              </button>
            </div>

            {/* Live Instagram Thought-Bubble + Avatar Preview */}
            <div className="flex flex-col items-center pt-2 pb-1">
              <div className="flex flex-col items-center">
                <div className="max-w-[240px] min-w-[140px] px-4 py-2.5 rounded-3xl bg-[#262626] border border-white/10 shadow-[0_8px_24px_rgba(0,0,0,0.65)] text-center space-y-1">
                  {noteSelectedSound && (
                    <div className="flex items-center justify-center gap-1.5 text-sky-400 text-[11px] font-semibold">
                      <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 shrink-0">
                        <path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z" />
                      </svg>
                      <span className="truncate max-w-[165px]">{noteSelectedSound.title}</span>
                      <button
                        type="button"
                        onClick={() => {
                          stopNoteAudio();
                          setNoteSelectedSound(null);
                        }}
                        aria-label="إزالة الموسيقى"
                        className="text-zinc-400 hover:text-white px-1"
                      >
                        ×
                      </button>
                    </div>
                  )}
                  <p
                    className={`text-xs leading-relaxed emoji-native ${
                      noteDraftText.trim() ? 'text-white font-medium' : 'text-zinc-400'
                    }`}
                  >
                    {noteDraftText.trim() || (noteSelectedSound ? '' : 'شارك ما يدور في بالك...')}
                  </p>
                </div>
                <div className="flex flex-col items-end w-20 -mt-1 mb-1">
                  <span className="w-3 h-3 rounded-full bg-[#262626] border border-white/10" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#262626] border border-white/10 mt-0.5 ml-2" />
                </div>
              </div>
              <Avatar src={currentUser.avatar} name={currentUser.fullName} size="xl" />
            </div>

            {/* Composer Text Input + Quick Moods */}
            <div className="space-y-2.5">
              <div className="relative">
                <input
                  type="text"
                  maxLength={60}
                  value={noteDraftText}
                  onChange={(e) => setNoteDraftText(e.target.value.slice(0, 60))}
                  placeholder="اكتب ملاحظة قصيرة يراها متابعوك..."
                  className="w-full h-11 px-4 pl-14 rounded-2xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-[#0095F6]"
                />
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-zinc-500 font-mono-num">
                  {noteDraftText.length}/60
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {['😊', '🔥', '❤️', '😂', '🎧', '☕', '🌙', '✨'].map((emo) => (
                    <button
                      key={emo}
                      type="button"
                      onClick={() =>
                        setNoteDraftText((prev) => `${prev}${emo}`.slice(0, 60))
                      }
                      className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-sm emoji-native shrink-0 transition-transform active:scale-90"
                    >
                      {emo}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setNoteSoundPickerOpen((v) => !v)}
                  className={`h-8 px-3 rounded-full border text-[11px] font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
                    noteSoundPickerOpen || noteSelectedSound
                      ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5">
                    <path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z" />
                  </svg>
                  <span>{noteSelectedSound ? 'تغيير الصوت' : 'موسيقى'}</span>
                </button>
              </div>
            </div>

            {/* Reels Music Picker Drawer inside Composer */}
            {noteSoundPickerOpen && (
              <div className="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-3 space-y-2.5">
                <input
                  type="text"
                  value={noteSoundSearch}
                  onChange={(e) => setNoteSoundSearch(e.target.value)}
                  placeholder="ابحث عن موسيقى أو صوت من الريلز..."
                  className="w-full h-9 px-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                />
                <div className="max-h-44 overflow-y-auto space-y-1.5">
                  {availableNoteSoundReels.length === 0 ? (
                    <p className="text-[11px] text-zinc-500 text-center py-4">
                      لا توجد مقاطع صوتية مطابقة في الريلز حالياً
                    </p>
                  ) : (
                    availableNoteSoundReels.slice(0, 20).map((reel) => {
                      const snd = resolveNoteSoundFromReel(reel);
                      const isPicked = noteSelectedSound?.sourceReelId === snd.sourceReelId;
                      const isPreviewing = previewingNoteSoundId === reel.id;
                      return (
                        <div
                          key={reel.id}
                          className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition-colors ${
                            isPicked
                              ? 'bg-sky-500/15 border-sky-500/40'
                              : 'bg-zinc-950/70 border-zinc-800/80 hover:bg-zinc-950'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleComposerSoundPreview(snd, reel.id)}
                            aria-label={isPreviewing ? 'إيقاف المعاينة' : 'استماع'}
                            className="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 text-white flex items-center justify-center shrink-0 text-xs"
                          >
                            {isPreviewing ? '❚❚' : '▶'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNoteSelectedSound(snd);
                              setNoteSoundPickerOpen(false);
                              stopNoteAudio();
                            }}
                            className="flex-1 min-w-0 text-right"
                          >
                            <p className="text-xs font-semibold text-white truncate">{snd.title}</p>
                            <p className="text-[10px] text-zinc-400 truncate">
                              {snd.authorName} · @{snd.authorUsername}
                            </p>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Existing Likes on My Note */}
            {myActiveNote && Object.keys(myActiveNote.likes || {}).length > 0 && (
              <div className="pt-2 border-t border-zinc-900 space-y-2">
                <p className="text-[11px] font-semibold text-zinc-400 flex items-center gap-1.5">
                  <HeartIcon filled className="w-3.5 h-3.5 text-rose-500" />
                  <span>أعجب بملاحظتك ({Object.keys(myActiveNote.likes || {}).length})</span>
                </p>
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {Object.keys(myActiveNote.likes || {}).map((likerUid) => {
                    const u = usersMap[likerUid];
                    if (!u) return null;
                    return (
                      <button
                        key={likerUid}
                        type="button"
                        onClick={() => {
                          stopNoteAudio();
                          setNoteModalOpen(false);
                          onOpenProfile(u.id);
                        }}
                        className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-zinc-900 border border-zinc-800 shrink-0"
                      >
                        <Avatar src={u.avatar} name={u.fullName} size="xs" />
                        <span className="text-[11px] text-zinc-200">{u.fullName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-zinc-500">
              <span>تتم مشاركتها مع من تتابعهم · تختفي بعد 24 ساعة</span>
              {myActiveNote && (
                <button
                  type="button"
                  disabled={savingNote}
                  onClick={handleDeleteMyNote}
                  className="text-rose-400 hover:text-rose-300 font-bold shrink-0"
                >
                  حذف الملاحظة
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Instagram-style Friend Note Viewer & Quick Reply Sheet */}
      {liveActiveFriendNote && (
        <div
          onClick={() => {
            stopNoteAudio();
            setActiveFriendNote(null);
          }}
          className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4"
        >
          <form
            onSubmit={handleSendNoteQuickReply}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="w-10 h-1 bg-zinc-800 rounded-full mx-auto sm:hidden" />

            {/* Top Author Row */}
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  stopNoteAudio();
                  const uid = liveActiveFriendNote.userId;
                  setActiveFriendNote(null);
                  onOpenProfile(uid);
                }}
                className="flex items-center gap-2.5 min-w-0 text-right"
              >
                <Avatar
                  src={usersMap[liveActiveFriendNote.userId]?.avatar || liveActiveFriendNote.avatar}
                  name={usersMap[liveActiveFriendNote.userId]?.fullName || liveActiveFriendNote.fullName}
                  size="sm"
                />
                <div className="min-w-0">
                  <UserNameBadge
                    name={usersMap[liveActiveFriendNote.userId]?.fullName || liveActiveFriendNote.fullName}
                    verified={Boolean(
                      usersMap[liveActiveFriendNote.userId]?.verified ?? liveActiveFriendNote.verified
                    )}
                    className="text-xs font-bold text-white"
                  />
                  <p className="text-[11px] text-zinc-400 truncate">
                    <span dir="ltr">@{liveActiveFriendNote.username}</span> ·{' '}
                    {formatNoteTimeAgo(liveActiveFriendNote.createdAt)}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleToggleNoteLike(liveActiveFriendNote)}
                  aria-label="إعجاب بالملاحظة"
                  className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-white hover:bg-zinc-900 transition-transform active:scale-90"
                >
                  <HeartIcon
                    filled={Boolean(liveActiveFriendNote.likes?.[currentUser.id])}
                    className="w-5 h-5"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopNoteAudio();
                    setActiveFriendNote(null);
                  }}
                  aria-label="إغلاق"
                  className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-zinc-400 hover:text-white"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Large Thought Bubble Preview */}
            <div className="flex flex-col items-center py-1">
              <div className="flex flex-col items-center">
                <div className="max-w-[260px] px-4 py-3 rounded-3xl bg-[#262626] border border-white/10 shadow-[0_8px_24px_rgba(0,0,0,0.6)] text-center space-y-1.5">
                  {liveActiveFriendNote.soundTrack && (
                    <button
                      type="button"
                      onClick={() => setFriendNoteAudioMuted((m) => !m)}
                      className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-2xl bg-black/40 border border-white/10 text-xs text-sky-300 font-semibold"
                    >
                      <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 shrink-0">
                        <path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z" />
                      </svg>
                      <span className="truncate">{liveActiveFriendNote.soundTrack.title}</span>
                      <span className="text-[10px] text-zinc-400 shrink-0">
                        {friendNoteAudioMuted ? '🔇' : '🔊'}
                      </span>
                    </button>
                  )}
                  {liveActiveFriendNote.text && (
                    <p className="text-sm text-white font-medium emoji-native leading-relaxed">
                      {liveActiveFriendNote.text}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-end w-20 -mt-1 mb-1">
                  <span className="w-3 h-3 rounded-full bg-[#262626] border border-white/10" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#262626] border border-white/10 mt-0.5 ml-2" />
                </div>
              </div>
              <Avatar
                src={usersMap[liveActiveFriendNote.userId]?.avatar || liveActiveFriendNote.avatar}
                name={usersMap[liveActiveFriendNote.userId]?.fullName || liveActiveFriendNote.fullName}
                size="xl"
              />
            </div>

            {/* Quick Emoji Reactions */}
            <div className="flex items-center justify-center gap-2.5">
              {['❤️', '😂', '😮', '🔥', '👏'].map((emo) => (
                <button
                  key={emo}
                  type="button"
                  disabled={sendingNoteReply}
                  onClick={() => sendNoteReplyText(emo)}
                  className="w-11 h-11 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-xl emoji-native transition-transform active:scale-90"
                >
                  {emo}
                </button>
              ))}
            </div>

            {/* Reply Input */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={noteReplyDraft}
                onChange={(e) => setNoteReplyDraft(e.target.value)}
                placeholder={`إرسال رسالة لـ ${liveActiveFriendNote.fullName}...`}
                className="flex-1 h-11 px-4 rounded-2xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-[#0095F6]"
              />
              <button
                type="submit"
                disabled={sendingNoteReply || !noteReplyDraft.trim()}
                aria-label="إرسال الرد"
                className="w-11 h-11 rounded-2xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-45 text-white flex items-center justify-center shrink-0"
              >
                <SendArrowIcon className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
