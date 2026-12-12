import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AdminRoomModal } from './components/AdminRoomModal';
import { AuthScreen } from './components/AuthScreen';
import { Avatar, UserNameBadge } from './components/Avatar';
import { CallModal } from './components/CallModal';
import { ChatView } from './components/ChatView';
import { CommentsSheet } from './components/CommentsSheet';
import { CreateModal, SharedQaDraft } from './components/CreateModal';
import {
  BellIcon,
  CloseIcon,
  CreateIcon,
  FlostaBrandMark,
  HomeIcon,
  LiveRadioIcon,
  MessengerIcon,
  ReelsIcon,
  SearchIcon,
  WalletIcon,
} from './components/Icons';
import { LiveStreamModal } from './components/LiveStreamModal';
import { NotificationsModal } from './components/NotificationsModal';
import { PostCard } from './components/PostCard';
import { ProfileView } from './components/ProfileView';
import { ReelsView } from './components/ReelsView';
import { ReportModal, ReportTarget } from './components/ReportModal';
import { extractMentionedUsers } from './components/RichMentionText';
import { SearchView } from './components/SearchView';
import { StoryViewer } from './components/StoryViewer';
import { WalletModal } from './components/WalletModal';
import { setAuthSessionToken } from './lib/authSession';
import {
  BOOSTED_CREATOR_HANDLE,
  buildCreatorReelEngagement,
  db,
  get,
  getChatId,
  isPrimaryAdminUser,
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
import { sanitizeMediaUrl } from './lib/urlSafety';
import {
  notifyFollowersOfLive,
  playNotificationChime,
  sendPushNotification,
  triggerSystemBrowserNotification,
} from './services/notifications';
import {
  CallLogItem,
  CallSession,
  CommentReactionKey,
  FlostaUser,
  LiveBattleInvite,
  LiveStream,
  NavTab,
  PostComment,
  PostItem,
  PushNotificationItem,
  SavedSession,
  StoryItem,
} from './types';

const SAVED_ACCOUNTS_KEY = 'flosta_saved_accounts_v1';

export default function App() {
  const [booting, setBooting] = useState(true);
  // Active session UID is held strictly in memory and established only after server-verified auth
  const [activeUid, setActiveUid] = useState<string | null>(null);
  const [switchPrefillIdentifier, setSwitchPrefillIdentifier] = useState('');
  const [savedAccounts, setSavedAccounts] = useState<SavedSession[]>(() => {
    try {
      localStorage.removeItem('flosta_active_uid_v1');
      const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
      return raw ? (JSON.parse(raw) as SavedSession[]) : [];
    } catch {
      return [];
    }
  });
  const [sessionUserFallback, setSessionUserFallback] = useState<FlostaUser | null>(null);

  // Cloud synchronized RTDB collections
  const [usersMap, setUsersMap] = useState<Record<string, FlostaUser>>({});
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [liveStreams, setLiveStreams] = useState<LiveStream[]>([]);
  const [notifications, setNotifications] = useState<PushNotificationItem[]>([]);
  const [callLogs, setCallLogs] = useState<CallLogItem[]>([]);

  // Navigation & overlays
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [viewedProfileId, setViewedProfileId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createInitialKind, setCreateInitialKind] = useState<'post' | 'reel' | 'story'>('post');
  const [sharedQaDraft, setSharedQaDraft] = useState<SharedQaDraft | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatPartnerId, setChatPartnerId] = useState<string | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [adminRoomOpen, setAdminRoomOpen] = useState(false);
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
    mediaType?: 'image' | 'video';
    mediaUrl?: string;
    title: string;
    text: string;
  } | null>(null);
  const [shareNote, setShareNote] = useState('');
  const [shareSearch, setShareSearch] = useState('');
  const [sentShareIds, setSentShareIds] = useState<Record<string, boolean>>({});
  const [detailPostId, setDetailPostId] = useState<string | null>(null);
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
  const viewedVideosSessionRef = useRef<Set<string>>(new Set());
  const boostedReelsCheckedRef = useRef<Set<string>>(new Set());

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  // Seed official accounts & subscribe to core RTDB streams
  useEffect(() => {
    seedOfficialAccountsAndContent().finally(() => setBooting(false));
    registerMessagingServiceWorker();

    const unsubUsers = onValue(ref(db, 'users'), (snap) => {
      setUsersMap((snap.val() || {}) as Record<string, FlostaUser>);
    });

    const unsubPosts = onValue(ref(db, 'posts'), (snap) => {
      const val = (snap.val() || {}) as Record<string, PostItem>;
      const sorted = Object.values(val).sort((a, b) => b.createdAt - a.createdAt);
      setPosts(sorted);
    });

    const unsubStories = onValue(ref(db, 'stories'), (snap) => {
      const now = Date.now();
      const val = (snap.val() || {}) as Record<string, StoryItem>;
      const valid = Object.values(val)
        .filter((s) => s.expiresAt > now)
        .sort((a, b) => b.createdAt - a.createdAt);
      setStories(valid);
    });

    const unsubLives = onValue(ref(db, 'liveStreams'), (snap) => {
      const val = (snap.val() || {}) as Record<string, LiveStream>;
      const active = Object.values(val)
        .filter((l) => l.active)
        .sort((a, b) => b.startedAt - a.startedAt);
      setLiveStreams(active);
    });

    return () => {
      unsubUsers();
      unsubPosts();
      unsubStories();
      unsubLives();
    };
  }, []);

  const currentUser = activeUid
    ? usersMap[activeUid] || (sessionUserFallback?.id === activeUid ? sessionUserFallback : undefined)
    : undefined;

  // Ensure first 30 reels published by @dbjshvs receive engagement, likes & views
  useEffect(() => {
    const creatorUser = Object.values(usersMap).find(
      (u) => u.username?.toLowerCase() === BOOSTED_CREATOR_HANDLE
    );
    if (!creatorUser || posts.length === 0) return;

    const creatorReelsAsc = posts
      .filter((p) => p.userId === creatorUser.id && p.type === 'reel')
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, 30);

    creatorReelsAsc.forEach((reel, idx) => {
      if (reel.autoBoosted || boostedReelsCheckedRef.current.has(reel.id)) return;
      boostedReelsCheckedRef.current.add(reel.id);

      const engagement = buildCreatorReelEngagement(idx + 1, reel.createdAt || Date.now());
      const mergedLikes = { ...engagement.likes, ...(reel.likes || {}) };
      const mergedComments = { ...engagement.comments, ...(reel.comments || {}) };
      update(ref(db, `posts/${reel.id}`), {
        likes: mergedLikes,
        comments: mergedComments,
        sharesCount: Math.max(reel.sharesCount || 0, engagement.sharesCount),
        viewsCount: Math.max(reel.viewsCount || 0, engagement.viewsCount),
        autoBoosted: true,
      }).catch(() => undefined);
    });
  }, [posts, usersMap]);

  // Keep savedAccounts list synchronized with currentUser edits
  useEffect(() => {
    if (!currentUser) return;
    setSavedAccounts((prev) => {
      const nextSession: SavedSession = {
        id: currentUser.id,
        username: currentUser.username,
        fullName: currentUser.fullName,
        avatar: currentUser.avatar,
        verified: currentUser.verified,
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
        playNotificationChime();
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
      unsubCalls();
      unsubCallLogs();
      unsubBattleInvites();
    };
  }, [activeUid]);

  // Set up FCM foreground handler when permission already granted
  useEffect(() => {
    if (!activeUid || pushPermission !== 'granted') return;
    requestPushNotificationsSetup(activeUid, (payload) => {
      showToast(`${payload.title}: ${payload.body}`);
    });
  }, [activeUid, pushPermission]);

  const usersList = useMemo(() => Object.values(usersMap), [usersMap]);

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
    return posts.filter(
      (p) =>
        !usersMap[p.userId]?.isBanned &&
        !currentUser.blockedIds?.[p.userId] &&
        !usersMap[p.userId]?.blockedIds?.[currentUser.id]
    );
  }, [posts, currentUser, usersMap]);

  const feedPosts = useMemo(
    () => visiblePosts.filter((p) => p.type === 'post'),
    [visiblePosts]
  );

  const reelPosts = useMemo(
    () => visiblePosts.filter((p) => p.type === 'reel'),
    [visiblePosts]
  );

  const savedPosts = useMemo(() => {
    if (!currentUser?.savedPostIds) return [];
    return visiblePosts.filter((p) => currentUser.savedPostIds?.[p.id]);
  }, [visiblePosts, currentUser?.savedPostIds]);

  const unreadNotifsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const unreadMessagesCount = useMemo(
    () => notifications.filter((n) => !n.read && n.type === 'message').length,
    [notifications]
  );

  const handleAuthSuccess = (user: FlostaUser, sessionToken?: string) => {
    if (sessionToken) {
      setAuthSessionToken(sessionToken);
    }
    setSessionUserFallback(user);
    setActiveUid(user.id);
    setAddAccountOpen(false);
    setSwitchPrefillIdentifier('');
    setActiveTab('home');
    setViewedProfileId(null);
  };

  const handleSwitchAccount = async (userId: string) => {
    const targetUser = usersMap[userId];
    const targetSaved = savedAccounts.find((a) => a.id === userId);
    const handle = targetUser?.username || targetSaved?.username || '';
    if (targetUser?.isBanned) {
      showToast('تم حظر هذا الحساب لمخالفة قواعد وشروط فلوستا.');
      return;
    }
    setSwitchPrefillIdentifier(handle ? `@${handle}` : '');
    setAddAccountOpen(true);
  };

  const handleLogout = () => {
    setAuthSessionToken(null);
    setSessionUserFallback(null);
    setActiveUid(null);
    setAdminRoomOpen(false);
    setWalletOpen(false);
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

  const handleToggleLike = async (post: PostItem) => {
    if (!currentUser) return;
    const isLiked = Boolean(post.likes?.[currentUser.id]);
    await update(ref(db, `posts/${post.id}/likes`), {
      [currentUser.id]: isLiked ? null : true,
    });

    if (!isLiked && post.userId !== currentUser.id) {
      await sendPushNotification({
        recipientId: post.userId,
        sender: currentUser,
        type: 'like',
        title: `إعجاب جديد من ${currentUser.fullName}`,
        body: post.caption ? `أعجب بمنشورك: "${post.caption.slice(0, 40)}"` : 'أعجب بمنشورك',
        targetId: post.id,
      });
    }
  };

  const handleRecordVideoView = (post: PostItem) => {
    if (!currentUser) return;
    if (post.mediaType !== 'video' && post.type !== 'reel') return;
    if (viewedVideosSessionRef.current.has(post.id)) return;
    viewedVideosSessionRef.current.add(post.id);

    runTransaction(ref(db, `posts/${post.id}/viewsCount`), (count) => (count || 0) + 1).catch(
      () => undefined
    );
    update(ref(db, `posts/${post.id}/viewedBy`), {
      [currentUser.id]: true,
    }).catch(() => undefined);
  };

  const handleAddComment = async (
    post: PostItem,
    commentText: string,
    replyTarget?: { parentId: string; replyToUserId: string }
  ) => {
    if (!currentUser) return;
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

    if (replyTarget && replyTarget.replyToUserId !== currentUser.id) {
      await sendPushNotification({
        recipientId: replyTarget.replyToUserId,
        sender: currentUser,
        type: 'comment',
        title: `رد جديد من ${currentUser.fullName} على تعليقك`,
        body: commentText,
        targetId: post.id,
      });
    } else if (post.userId !== currentUser.id) {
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
    const isLiked = Boolean(comment.likes?.[currentUser.id]);
    await update(ref(db, `posts/${post.id}/comments/${comment.id}/likes`), {
      [currentUser.id]: isLiked ? null : true,
    });

    if (!isLiked && comment.userId !== currentUser.id) {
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
    const existing = comment.reactions?.[currentUser.id];
    const removing = existing === reaction;
    await update(ref(db, `posts/${post.id}/comments/${comment.id}/reactions`), {
      [currentUser.id]: removing ? null : reaction,
    });

    if (!removing && comment.userId !== currentUser.id) {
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
    showToast(isSaved ? 'تمت الإزالة من العناصر المحفوظة' : 'تم الحفظ في العناصر المحفوظة');
  };

  const handleToggleFollow = async (targetId: string) => {
    if (!currentUser || targetId === currentUser.id) return;
    const isFollowing = Boolean(currentUser.followingIds?.[targetId]);

    await update(ref(db, `users/${currentUser.id}/followingIds`), {
      [targetId]: isFollowing ? null : true,
    });
    await update(ref(db, `users/${targetId}/followerIds`), {
      [currentUser.id]: isFollowing ? null : true,
    });
    await runTransaction(ref(db, `users/${targetId}/followersCount`), (count) => {
      const next = (count || 0) + (isFollowing ? -1 : 1);
      return Math.max(0, next);
    });

    if (!isFollowing) {
      await sendPushNotification({
        recipientId: targetId,
        sender: currentUser,
        type: 'follow',
        title: `${currentUser.fullName} بدأ بمتابعتك`,
        body: `@${currentUser.username}`,
        targetId: currentUser.id,
      });
    }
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

  const handleDeletePost = async (post: PostItem) => {
    if (!currentUser) return;
    const isAdmin = isPrimaryAdminUser(currentUser);
    if (post.userId !== currentUser.id && !isAdmin) return;
    try {
      await remove(ref(db, `posts/${post.id}`));
      if (detailPostId === post.id) setDetailPostId(null);
      if (commentsPostId === post.id) setCommentsPostId(null);
      showToast(post.type === 'reel' ? 'تم حذف الريلز بنجاح' : 'تم حذف المنشور بنجاح');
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
      showToast('انتهت صلاحية هذه القصة (24 ساعة)');
      return;
    }
    if (userStories.length === 0 || !currentUser) return;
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
    mediaType?: 'image' | 'video';
    mediaUrl?: string;
    title: string;
    text: string;
  }) => {
    setShareNote('');
    setShareSearch('');
    setSentShareIds({});
    setSharePostTarget(target);
  };

  const handleShareToFriend = async (friendId: string) => {
    if (!currentUser || !sharePostTarget) return;
    const note = shareNote.trim();
    const chatId = getChatId(currentUser.id, friendId);
    const msgRef = push(ref(db, `chats/${chatId}/messages`));

    await set(msgRef, {
      id: msgRef.key || String(Date.now()),
      senderId: currentUser.id,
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
      createdAt: Date.now(),
    });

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
    } else if ((notif.type === 'like' || notif.type === 'comment') && notif.targetId) {
      setDetailPostId(notif.targetId);
    } else if (notif.type === 'story_reaction' || notif.type === 'story_question') {
      handleOpenUserStory(notif.targetId || currentUser.id, notif.storyId);
    } else if (notif.type === 'mention') {
      if (notif.targetId && posts.some((p) => p.id === notif.targetId)) {
        setDetailPostId(notif.targetId);
      } else if (notif.targetId && storiesByUser[notif.targetId]?.length) {
        handleOpenUserStory(notif.targetId, notif.storyId);
      } else {
        setViewedProfileId(notif.senderId);
        setActiveTab('profile');
      }
    } else if (notif.type === 'follow') {
      setViewedProfileId(notif.senderId);
      setActiveTab('profile');
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center gap-3">
        <FlostaBrandMark className="w-10 h-10 text-white" />
        <p className="text-xs text-zinc-400">جاري تحميل فلوستا...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        onSuccess={handleAuthSuccess}
        savedAccounts={savedAccounts}
      />
    );
  }

  if (currentUser.isBanned) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-6 text-center">
        <div className="w-full max-w-sm bg-zinc-950 border border-rose-500/30 rounded-3xl p-6 space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 text-2xl font-bold">
            !
          </div>
          <h1 className="text-lg font-display font-bold text-white">تم حظر هذا الحساب</h1>
          <p className="text-xs text-zinc-300 leading-relaxed">
            تم إزالة وحظر حسابك (@{currentUser.username}) لمخالفة قواعد وشروط مجتمع فلوستا.
          </p>
          {currentUser.bannedReason && (
            <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl p-2.5">
              السبب: {currentUser.bannedReason}
            </p>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white transition-colors"
          >
            تسجيل الخروج
          </button>
        </div>
      </div>
    );
  }

  const profileTargetUser =
    viewedProfileId && usersMap[viewedProfileId] ? usersMap[viewedProfileId] : currentUser;

  const commentsPost = commentsPostId ? posts.find((p) => p.id === commentsPostId) || null : null;
  const detailPost = detailPostId ? posts.find((p) => p.id === detailPostId) || null : null;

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
        !usersMap[uid]?.blockedIds?.[currentUser.id]
    )
    .sort((a, b) => {
      const aViewed = (storiesByUser[a] || []).every((s) => Boolean(s.viewers?.[currentUser.id]));
      const bViewed = (storiesByUser[b] || []).every((s) => Boolean(s.viewers?.[currentUser.id]));
      if (aViewed === bViewed) return 0;
      return aViewed ? 1 : -1;
    });

  return (
    <div className="min-h-screen bg-black text-zinc-100 flex">
      {/* Desktop Right Navigation Rail (Instagram RTL) */}
      <aside className="hidden lg:flex flex-col w-64 border-l border-zinc-900 bg-black fixed inset-y-0 right-0 z-30 px-4 py-6 justify-between">
        <div className="space-y-6">
          <button
            type="button"
            onClick={() => {
              setActiveTab('home');
              setViewedProfileId(null);
            }}
            className="flex items-center gap-2.5 px-3 py-2 text-white"
          >
            <FlostaBrandMark className="w-7 h-7" />
            <span className="text-xl font-display font-bold tracking-tight">فلوستا</span>
          </button>

          <nav className="space-y-1.5">
            {[
              { id: 'home', label: 'الرئيسية', icon: <HomeIcon filled={activeTab === 'home'} className="w-6 h-6" /> },
              { id: 'search', label: 'البحث', icon: <SearchIcon filled={activeTab === 'search'} className="w-6 h-6" /> },
              { id: 'reels', label: 'الريلز', icon: <ReelsIcon filled={activeTab === 'reels'} className="w-6 h-6" /> },
              {
                id: 'profile',
                label: 'الملف الشخصي',
                icon: <Avatar src={currentUser.avatar} name={currentUser.fullName} size="xs" />,
              },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id as NavTab);
                  if (item.id === 'profile') setViewedProfileId(null);
                }}
                className={`w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm transition-colors ${
                  activeTab === item.id && (item.id !== 'profile' || !viewedProfileId)
                    ? 'bg-zinc-900 font-bold text-white'
                    : 'text-zinc-300 hover:bg-zinc-900/60 font-medium'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}

            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-zinc-300 hover:bg-zinc-900/60 transition-colors"
            >
              <CreateIcon className="w-6 h-6" />
              <span>إنشاء محتوى</span>
            </button>

            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="w-full flex items-center justify-between px-3 py-3 rounded-xl text-sm font-medium text-zinc-300 hover:bg-zinc-900/60 transition-colors"
            >
              <span className="flex items-center gap-3.5">
                <MessengerIcon className="w-6 h-6" />
                <span>المحادثات</span>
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
              className="w-full flex items-center justify-between px-3 py-3 rounded-xl text-sm font-medium text-zinc-300 hover:bg-zinc-900/60 transition-colors"
            >
              <span className="flex items-center gap-3.5">
                <BellIcon className="w-6 h-6" />
                <span>الإشعارات</span>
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
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-zinc-300 hover:bg-zinc-900/60 transition-colors"
            >
              <LiveRadioIcon className="w-6 h-6 text-rose-400" />
              <span>بث مباشر</span>
            </button>

            <button
              type="button"
              onClick={() => setWalletOpen(true)}
              className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl text-sm font-medium text-zinc-300 hover:bg-zinc-900/60 transition-colors"
            >
              <WalletIcon className="w-6 h-6 text-sky-400" />
              <span>المحفظة والأرباح</span>
            </button>
          </nav>
        </div>

        <button
          type="button"
          onClick={() => {
            setChatPartnerId(OFFICIAL_IDS.AI);
            setChatOpen(true);
          }}
          className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 flex items-center gap-2.5 text-right transition-colors"
        >
          <Avatar src={usersMap[OFFICIAL_IDS.AI]?.avatar} name="Flosta AI" size="sm" />
          <div className="min-w-0">
            <UserNameBadge name="Flosta AI" verified className="text-xs font-bold text-white" />
            <p className="text-[11px] text-zinc-400 truncate">صمم صورتك أو اسألني</p>
          </div>
        </button>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:mr-64 min-h-screen flex flex-col pb-16 lg:pb-6">
        {/* Mobile Top Bar (Instagram Style) */}
        {activeTab === 'home' && (
          <header className="lg:hidden sticky top-0 z-30 h-14 px-3.5 bg-black/90 backdrop-blur-md border-b border-zinc-900 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FlostaBrandMark className="w-6 h-6 text-white" />
              <span className="text-lg font-display font-bold text-white">فلوستا</span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setStartLiveModalOpen(true)}
                aria-label="بث مباشر"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-400"
              >
                <LiveRadioIcon className="w-6 h-6" />
              </button>

              <button
                type="button"
                onClick={() => setNotificationsOpen(true)}
                aria-label="الإشعارات"
                className="relative min-h-[44px] min-w-[44px] flex items-center justify-center text-white"
              >
                <BellIcon className="w-6 h-6" />
                {unreadNotifsCount > 0 && (
                  <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-black" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setChatPartnerId(null);
                  setChatOpen(true);
                }}
                aria-label="المحادثات"
                className="relative min-h-[44px] min-w-[44px] flex items-center justify-center text-white"
              >
                <MessengerIcon className="w-6 h-6" />
                {unreadMessagesCount > 0 && (
                  <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-[#0095F6] ring-2 ring-black" />
                )}
              </button>
            </div>
          </header>
        )}

        {/* Tab Views */}
        <main className="flex-1">
          {activeTab === 'home' && (
            <div className="max-w-[540px] mx-auto w-full">
              {/* Stories & Live Streams Horizontal Bar */}
              <div className="px-3 py-3 border-b border-zinc-900 flex items-center gap-3.5 overflow-x-auto no-scrollbar">
                {/* Active Live Streams First */}
                {liveStreams.map((live) => {
                  const host = usersMap[live.hostId];
                  return (
                    <button
                      key={live.id}
                      type="button"
                      onClick={() => setActiveLive(live)}
                      className="flex flex-col items-center gap-1.5 shrink-0"
                    >
                      <div className="p-[2.5px] rounded-full bg-gradient-to-tr from-rose-600 via-pink-500 to-amber-500">
                        <div className="p-[2px] rounded-full bg-black relative">
                          <Avatar src={host?.avatar} name={host?.fullName || 'مباشر'} size="lg" />
                          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-[1px] rounded bg-rose-600 text-[9px] font-bold text-white border border-black">
                            مباشر
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] text-zinc-200 max-w-[68px] truncate">
                        {host?.fullName || 'بث'}
                      </span>
                    </button>
                  );
                })}

                {/* Your Story Slot (tap avatar to view own story if active, or + to create story) */}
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
                          setCreateInitialKind('story');
                          setCreateOpen(true);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCreateInitialKind('story');
                        setCreateOpen(true);
                      }}
                      aria-label="إضافة قصة"
                      className="absolute bottom-0 left-0 w-5 h-5 rounded-full bg-[#0095F6] border-2 border-black flex items-center justify-center text-white text-xs font-bold hover:bg-[#1877F2]"
                    >
                      +
                    </button>
                  </div>
                  <span className="text-[11px] text-zinc-400 max-w-[68px] truncate">قصتك</span>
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
                          allViewed ? 'text-zinc-500' : 'text-zinc-200'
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
                    <p className="text-sm font-medium text-zinc-300">لا توجد منشورات بعد</p>
                    <p className="text-xs text-zinc-500 mt-1">كن أول من ينشر صورة في فلوستا</p>
                  </div>
                ) : (
                  feedPosts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      author={usersMap[post.userId]}
                      users={usersList}
                      currentUser={currentUser}
                      hasStory={(storiesByUser[post.userId] || []).length > 0}
                      isSaved={Boolean(currentUser.savedPostIds?.[post.id])}
                      onToggleLike={handleToggleLike}
                      onOpenComments={(p) => setCommentsPostId(p.id)}
                      onSharePost={(p) => {
                        const author = usersMap[p.userId];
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
                      onBlockUser={handleToggleBlockUser}
                      onOpenStory={handleOpenUserStory}
                      onOpenProfile={(uid) => {
                        setViewedProfileId(uid === currentUser.id ? null : uid);
                        setActiveTab('profile');
                      }}
                    />
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'search' && (
            <SearchView
              users={usersList}
              currentUser={currentUser}
              onToggleFollow={handleToggleFollow}
              onOpenProfile={(uid) => {
                setViewedProfileId(uid === currentUser.id ? null : uid);
                setActiveTab('profile');
              }}
              onOpenChat={(uid) => {
                setChatPartnerId(uid);
                setChatOpen(true);
              }}
            />
          )}

          {activeTab === 'reels' && (
            <ReelsView
              reels={reelPosts}
              usersMap={usersMap}
              currentUser={currentUser}
              onToggleLike={handleToggleLike}
              onOpenComments={(p) => setCommentsPostId(p.id)}
              onSharePost={(p) => {
                const author = usersMap[p.userId];
                openShareModal({
                  postId: p.id,
                  authorId: p.userId,
                  authorName: author?.fullName || 'فلوستا',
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
              onOpenProfile={(uid) => {
                setViewedProfileId(uid === currentUser.id ? null : uid);
                setActiveTab('profile');
              }}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              profileUser={profileTargetUser}
              currentUser={currentUser}
              usersMap={usersMap}
              posts={visiblePosts}
              savedPosts={savedPosts}
              savedAccounts={savedAccounts}
              onToggleFollow={handleToggleFollow}
              onToggleBlockUser={handleToggleBlockUser}
              onOpenReport={setReportTarget}
              onOpenChat={(uid) => {
                setChatPartnerId(uid);
                setChatOpen(true);
              }}
              onOpenWallet={() => setWalletOpen(true)}
              onOpenAdminRoom={() => setAdminRoomOpen(true)}
              onStartLive={() => setStartLiveModalOpen(true)}
              onSwitchAccount={handleSwitchAccount}
              onOpenAddAccount={() => {
                setSwitchPrefillIdentifier('');
                setAddAccountOpen(true);
              }}
              onLogout={handleLogout}
              onOpenPostDetail={(p) => setDetailPostId(p.id)}
              onOpenProfile={(uid) => {
                setViewedProfileId(uid === currentUser.id ? null : uid);
                setActiveTab('profile');
              }}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (5 Instagram Tabs) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-black/85 backdrop-blur-xl border-t border-zinc-900 grid grid-cols-5 items-center">
        <button
          type="button"
          onClick={() => {
            setActiveTab('home');
            setViewedProfileId(null);
          }}
          aria-label="الرئيسية"
          className={`relative h-full flex items-center justify-center transition-colors ${
            activeTab === 'home' ? 'text-white' : 'text-zinc-400'
          }`}
        >
          {activeTab === 'home' && (
            <span className="absolute top-0 inset-x-6 h-0.5 rounded-full bg-white" />
          )}
          <HomeIcon filled={activeTab === 'home'} className="w-6 h-6" />
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('search')}
          aria-label="البحث"
          className={`relative h-full flex items-center justify-center transition-colors ${
            activeTab === 'search' ? 'text-white' : 'text-zinc-400'
          }`}
        >
          {activeTab === 'search' && (
            <span className="absolute top-0 inset-x-6 h-0.5 rounded-full bg-white" />
          )}
          <SearchIcon filled={activeTab === 'search'} className="w-6 h-6" />
        </button>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          aria-label="نشر"
          className="h-full flex items-center justify-center text-white active:scale-90 transition-transform"
        >
          <CreateIcon className="w-6 h-6" />
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('reels')}
          aria-label="الريلز"
          className={`relative h-full flex items-center justify-center transition-colors ${
            activeTab === 'reels' ? 'text-white' : 'text-zinc-400'
          }`}
        >
          {activeTab === 'reels' && (
            <span className="absolute top-0 inset-x-6 h-0.5 rounded-full bg-white" />
          )}
          <ReelsIcon filled={activeTab === 'reels'} className="w-6 h-6" />
        </button>

        <button
          type="button"
          onClick={() => {
            setViewedProfileId(null);
            setActiveTab('profile');
          }}
          aria-label="الملف الشخصي"
          className="relative h-full flex items-center justify-center"
        >
          {activeTab === 'profile' && !viewedProfileId && (
            <span className="absolute top-0 inset-x-6 h-0.5 rounded-full bg-white" />
          )}
          <div className={`p-[1.5px] rounded-full ${activeTab === 'profile' ? 'ring-2 ring-white' : ''}`}>
            <Avatar src={currentUser.avatar} name={currentUser.fullName} size="xs" />
          </div>
        </button>
      </nav>

      {/* Modals & Sheets */}
      {createOpen && (
        <CreateModal
          currentUser={currentUser}
          users={usersList}
          initialKind={createInitialKind}
          initialSharedQa={sharedQaDraft}
          onClose={() => {
            setCreateOpen(false);
            setCreateInitialKind('post');
            setSharedQaDraft(null);
          }}
          onPublished={(kind) =>
            showToast(
              kind === 'story'
                ? 'تم نشر القصة لمدة 24 ساعة'
                : kind === 'reel'
                ? 'تم نشر مقطع الريلز بنجاح'
                : 'تم نشر المنشور بنجاح'
            )
          }
        />
      )}

      {commentsPost && (
        <CommentsSheet
          post={commentsPost}
          currentUser={currentUser}
          usersMap={usersMap}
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
            setViewedProfileId(uid === currentUser.id ? null : uid);
            setActiveTab('profile');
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
          onBlockUser={handleToggleBlockUser}
          onOpenReport={setReportTarget}
          onOpenProfile={(uid) => {
            setViewedProfileId(uid === currentUser.id ? null : uid);
            setActiveTab('profile');
          }}
        />
      )}

      {chatOpen && (
        <ChatView
          currentUser={currentUser}
          users={usersList}
          usersMap={usersMap}
          callLogs={callLogs}
          initialPartnerId={chatPartnerId}
          onClose={() => setChatOpen(false)}
          onStartCall={handleStartCall}
          onOpenProfile={(uid) => {
            setViewedProfileId(uid === currentUser.id ? null : uid);
            setActiveTab('profile');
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
              else showToast('انتهى هذا البث المباشر');
            } else if (posts.some((p) => p.id === postId)) {
              setDetailPostId(postId);
            } else {
              showToast('لم يعد هذا المحتوى متاحاً');
            }
          }}
          onToggleBlockUser={handleToggleBlockUser}
          onOpenReport={setReportTarget}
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
          onClose={() => setWalletOpen(false)}
        />
      )}

      {adminRoomOpen && isPrimaryAdminUser(currentUser) && (
        <AdminRoomModal
          currentUser={currentUser}
          usersMap={usersMap}
          onClose={() => setAdminRoomOpen(false)}
          onOpenProfile={(uid) => {
            setViewedProfileId(uid === currentUser.id ? null : uid);
            setActiveTab('profile');
          }}
        />
      )}

      {reportDecisionModal && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setReportDecisionModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-zinc-950 border border-zinc-800 rounded-3xl p-6 space-y-4 text-center"
          >
            <div
              className={`w-12 h-12 mx-auto rounded-full flex items-center justify-center text-xl font-bold ${
                reportDecisionModal.decision === 'accepted'
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                  : 'bg-sky-500/15 border border-sky-500/40 text-sky-400'
              }`}
            >
              {reportDecisionModal.decision === 'accepted' ? '✓' : 'i'}
            </div>
            <h3 className="text-base font-display font-bold text-white">
              {reportDecisionModal.title}
            </h3>
            <p className="text-sm text-zinc-200 leading-relaxed bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
              {reportDecisionModal.message}
            </p>
            <button
              type="button"
              onClick={() => setReportDecisionModal(null)}
              className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-sm font-bold transition-colors"
            >
              حسناً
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
              authorName: host?.fullName || 'فلوستا',
              authorUsername: host?.username || 'flosta',
              type: 'live',
              title: `بث مباشر الآن: ${st.title}`,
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
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-zinc-950 border border-zinc-800 rounded-3xl p-6 text-center space-y-5">
            <Avatar
              src={usersMap[incomingCall.callerId]?.avatar}
              name={usersMap[incomingCall.callerId]?.fullName || 'متصل'}
              size="xl"
              className="mx-auto"
            />
            <div>
              <p className="text-xs text-sky-400">
                {incomingCall.mode === 'video' ? 'مكالمة فيديو واردة' : 'مكالمة صوتية واردة'}
              </p>
              <h3 className="text-lg font-display font-bold text-white mt-1">
                {usersMap[incomingCall.callerId]?.fullName || 'مستخدم فلوستا'}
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
                رفض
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
                رد
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Incoming TikTok-Style Live PK Battle Invite */}
      {incomingBattleInvite && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-zinc-950 border border-zinc-800 rounded-3xl p-6 text-center space-y-5">
            <Avatar
              src={incomingBattleInvite.hostAvatar}
              name={incomingBattleInvite.hostName}
              size="xl"
              className="mx-auto"
            />
            <div>
              <p className="text-xs font-semibold text-amber-400">دعوة جولة لايف (PK Battle)</p>
              <h3 className="text-lg font-display font-bold text-white mt-1">
                {incomingBattleInvite.hostName}
              </h3>
              <p className="text-xs text-zinc-400 mt-1" dir="ltr">
                @{incomingBattleInvite.hostUsername} · {Math.round(incomingBattleInvite.durationSec / 60)} دقائق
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
                className="h-11 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-semibold"
              >
                رفض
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
                قبول الجولة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Start Live Prompt Modal */}
      {startLiveModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-zinc-950 border border-zinc-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-white">بدء بث مباشر</h3>
              <button
                type="button"
                onClick={() => setStartLiveModalOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleStartLive} className="space-y-3.5">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">عنوان البث المباشر</label>
                <input
                  type="text"
                  value={liveTitle}
                  onChange={(e) => setLiveTitle(e.target.value)}
                  placeholder="مثال: دردشة مسائية مع المتابعين"
                  className="w-full h-11 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <p className="text-[11px] text-zinc-400">
                سيتم إرسال إشعار فوري لجميع متابعيك فور بدء البث.
              </p>
              <button
                type="submit"
                className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors"
              >
                انطلق للبث المباشر الآن
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Share Sheet */}
      {sharePostTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSharePostTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-900">
              <h3 className="text-sm font-display font-bold text-white">مشاركة في المحادثات</h3>
              <button
                type="button"
                onClick={() => setSharePostTarget(null)}
                className="text-zinc-400 hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2.5 p-2 rounded-xl bg-zinc-900/70 border border-zinc-800/80">
              {sanitizeMediaUrl(sharePostTarget.mediaUrl) && sharePostTarget.mediaType !== 'video' ? (
                <img
                  src={sanitizeMediaUrl(sharePostTarget.mediaUrl)}
                  alt=""
                  className="w-10 h-10 rounded-lg object-cover shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] font-bold text-zinc-300 shrink-0">
                  {sharePostTarget.type === 'reel'
                    ? 'ريلز'
                    : sharePostTarget.type === 'live'
                    ? 'مباشر'
                    : 'منشور'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-white truncate">{sharePostTarget.title}</p>
                {sharePostTarget.text && (
                  <p className="text-[11px] text-zinc-400 truncate emoji-native">
                    {sharePostTarget.text}
                  </p>
                )}
              </div>
            </div>

            <input
              type="text"
              value={shareNote}
              onChange={(e) => setShareNote(e.target.value)}
              placeholder="اكتب رسالة تحت المشاركة (مثال: ضحك 😂)..."
              className="w-full h-10 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-sky-500"
            />

            <input
              type="text"
              value={shareSearch}
              onChange={(e) => setShareSearch(e.target.value)}
              placeholder="ابحث عن صديق..."
              className="w-full h-9 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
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
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-900/80 border border-zinc-900"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={u.avatar} name={u.fullName} size="sm" />
                        <div className="min-w-0">
                          <UserNameBadge
                            name={u.fullName}
                            verified={u.verified}
                            className="text-xs font-bold text-white"
                          />
                          <p className="text-[11px] text-zinc-400 truncate" dir="ltr">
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
                            ? 'bg-zinc-800 text-zinc-400'
                            : 'bg-[#0095F6] hover:bg-[#1877F2] text-white'
                        }`}
                      >
                        {sent ? 'تم الإرسال' : 'إرسال'}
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
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setDetailPostId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-black border border-zinc-800 rounded-2xl overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-zinc-900 flex items-center justify-between">
              <span className="text-xs font-bold text-white">المنشور</span>
              <button type="button" onClick={() => setDetailPostId(null)} className="text-zinc-400 hover:text-white">
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>
            <PostCard
              post={detailPost}
              author={usersMap[detailPost.userId]}
              users={usersList}
              currentUser={currentUser}
              hasStory={(storiesByUser[detailPost.userId] || []).length > 0}
              isSaved={Boolean(currentUser.savedPostIds?.[detailPost.id])}
              onToggleLike={handleToggleLike}
              onOpenComments={(p) => setCommentsPostId(p.id)}
              onSharePost={(p) => {
                const author = usersMap[p.userId];
                openShareModal({
                  postId: p.id,
                  authorId: p.userId,
                  authorName: author?.fullName || 'فلوستا',
                  authorUsername: author?.username || 'flosta',
                  type: p.type,
                  mediaType: p.mediaType,
                  mediaUrl: p.mediaUrl,
                  title: `${p.type === 'reel' ? 'ريلز' : 'منشور'} من ${author?.fullName || 'فلوستا'}`,
                  text: p.caption || '',
                });
              }}
              onToggleSave={handleToggleSave}
              onReportPost={handleReportPost}
              onDeletePost={handleDeletePost}
              onRecordView={handleRecordVideoView}
              onBlockUser={handleToggleBlockUser}
              onOpenStory={handleOpenUserStory}
              onOpenProfile={(uid) => {
                setDetailPostId(null);
                setViewedProfileId(uid === currentUser.id ? null : uid);
                setActiveTab('profile');
              }}
            />
          </div>
        </div>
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
          savedAccounts={savedAccounts}
        />
      )}

      {/* Real-time Push Notification Floating Banner */}
      {pushBanner && (
        <button
          type="button"
          onClick={() => handleSelectNotification(pushBanner)}
          className="fixed top-4 inset-x-4 sm:inset-x-auto sm:left-4 sm:w-96 z-50 p-3.5 rounded-2xl bg-zinc-900/95 backdrop-blur-md border border-zinc-700 shadow-2xl flex items-center gap-3 text-right"
        >
          <Avatar src={pushBanner.senderAvatar} name={pushBanner.senderName} size="sm" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white truncate">{pushBanner.title}</p>
            <p className="text-xs text-zinc-300 truncate mt-0.5">{pushBanner.body}</p>
          </div>
        </button>
      )}

      {/* Subtle Action Toast */}
      {toastMessage && (
        <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-zinc-900 border border-zinc-700 text-xs font-medium text-white shadow-xl whitespace-nowrap">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
