import React, { useEffect, useRef, useState } from 'react';
import { getCloudinaryAudioUrl } from '../lib/cloudinary';
import { db, getChatId, push, ref, remove, set, update } from '../lib/firebase';
import { getStoryFontClass, getStoryTextVisuals } from '../lib/storyStyles';
import { sanitizeMediaUrl } from '../lib/urlSafety';
import { sendPushNotification } from '../services/notifications';
import { FlostaUser, ReelSoundTrack, StoryItem, StoryQuestionAnswer } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { SharedQaDraft } from './CreateModal';
import { CloseIcon, HeartIcon, MoreDotsIcon, SendArrowIcon, ShareIcon } from './Icons';
import { ReportTarget } from './ReportModal';
import { RichMentionText } from './RichMentionText';

interface StoryViewerProps {
  storyGroups: StoryItem[][];
  initialGroupIndex?: number;
  initialStoryId?: string;
  currentUser: FlostaUser;
  usersMap: Record<string, FlostaUser>;
  users: FlostaUser[];
  onClose: () => void;
  onOpenProfile: (userId: string) => void;
  onShareQaToStory: (draft: SharedQaDraft) => void;
  onUseSound?: (sound: ReelSoundTrack, targetKind: 'reel' | 'story') => void;
  onBlockUser: (targetUserId: string) => Promise<void> | void;
  onOpenReport: (target: ReportTarget) => void;
  onViewed?: (storyId: string) => void;
}

const STORY_QUICK_EMOJIS = ['❤️', '😂', '😮', '🔥', '👏', '😍'];

export const StoryViewer: React.FC<StoryViewerProps> = ({
  storyGroups,
  initialGroupIndex = 0,
  initialStoryId,
  currentUser,
  usersMap,
  users,
  onClose,
  onOpenProfile,
  onShareQaToStory,
  onUseSound,
  onBlockUser,
  onOpenReport,
  onViewed,
}) => {
  const [groupIndex, setGroupIndex] = useState(initialGroupIndex);
  const [storyIndex, setStoryIndex] = useState(() => {
    if (!initialStoryId) return 0;
    const grp = storyGroups[initialGroupIndex] || [];
    const idx = grp.findIndex((s) => s.id === initialStoryId);
    return idx >= 0 ? idx : 0;
  });
  const [progress, setProgress] = useState(0);

  const [isHolding, setIsHolding] = useState(false);
  const [replyFocused, setReplyFocused] = useState(false);
  const [qaFocused, setQaFocused] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [qaAnswersOpen, setQaAnswersOpen] = useState(false);
  const [storyMenuOpen, setStoryMenuOpen] = useState(false);
  const [soundSheetOpen, setSoundSheetOpen] = useState(false);
  const [muted, setMuted] = useState(false);

  const [replyText, setReplyText] = useState('');
  const [qaInput, setQaInput] = useState('');
  const [shareSearch, setShareSearch] = useState('');
  const [shareMessage, setShareMessage] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [sendingQa, setSendingQa] = useState(false);
  const [sentToFriendIds, setSentToFriendIds] = useState<Record<string, boolean>>({});
  const [floatingFeedback, setFloatingFeedback] = useState<string | null>(null);
  const [burstEmojis, setBurstEmojis] = useState<{ id: number; char: string; left: number }[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const pointerDownAtRef = useRef<number>(0);

  const currentGroup = storyGroups[groupIndex] || [];
  const currentStory = currentGroup[storyIndex];
  const author = currentStory ? usersMap[currentStory.userId] : undefined;
  const isOwnStory = currentStory?.userId === currentUser.id;
  const storyMusicUrl = currentStory?.soundTrack?.sourceAudioUrl
    ? sanitizeMediaUrl(getCloudinaryAudioUrl(currentStory.soundTrack.sourceAudioUrl))
    : '';
  const isPaused =
    isHolding ||
    replyFocused ||
    qaFocused ||
    viewersOpen ||
    shareOpen ||
    qaAnswersOpen ||
    storyMenuOpen ||
    soundSheetOpen;

  const goNext = () => {
    if (storyIndex < currentGroup.length - 1) {
      setStoryIndex(storyIndex + 1);
      setProgress(0);
    } else if (groupIndex < storyGroups.length - 1) {
      setGroupIndex(groupIndex + 1);
      setStoryIndex(0);
      setProgress(0);
    } else {
      onClose();
    }
  };

  const goPrev = () => {
    if (storyIndex > 0) {
      setStoryIndex(storyIndex - 1);
      setProgress(0);
    } else if (groupIndex > 0) {
      const prevGroup = storyGroups[groupIndex - 1] || [];
      setGroupIndex(groupIndex - 1);
      setStoryIndex(Math.max(0, prevGroup.length - 1));
      setProgress(0);
    } else {
      setProgress(0);
    }
  };

  useEffect(() => {
    if (!currentStory) {
      onClose();
      return;
    }
    onViewed?.(currentStory.id);
    setProgress(0);
    setSentToFriendIds({});
    setShareMessage('');
  }, [groupIndex, storyIndex, currentStory?.id]);

  useEffect(() => {
    const vid = videoRef.current;
    if (vid) {
      if (isPaused) {
        vid.pause();
      } else {
        vid.play().catch(() => undefined);
      }
    }
    const audioEl = musicAudioRef.current;
    if (audioEl) {
      if (isPaused || !storyMusicUrl) {
        audioEl.pause();
      } else {
        audioEl.muted = muted;
        audioEl.play().catch(() => undefined);
      }
    }
  }, [isPaused, currentStory?.id, storyMusicUrl, muted]);

  useEffect(() => {
    if (!currentStory || isPaused) return;

    const hasTrimRange =
      currentStory.mediaType === 'video' &&
      typeof currentStory.trimStart === 'number' &&
      typeof currentStory.trimEnd === 'number' &&
      currentStory.trimEnd > currentStory.trimStart;

    const duration = hasTrimRange
      ? Math.max(2000, (currentStory.trimEnd! - currentStory.trimStart!) * 1000)
      : currentStory.mediaType === 'video'
      ? 12000
      : 6000;

    const stepMs = 50;
    const increment = (stepMs / duration) * 100;

    const timer = window.setInterval(() => {
      setProgress((prev) => Math.min(100, prev + increment));
    }, stepMs);

    return () => window.clearInterval(timer);
  }, [groupIndex, storyIndex, currentStory?.id, isPaused, storyGroups.length]);

  useEffect(() => {
    if (progress >= 100 && !isPaused) {
      goNext();
    }
  }, [progress, isPaused]);

  if (!currentStory) return null;

  const timeAgo = (() => {
    const mins = Math.max(1, Math.floor((Date.now() - currentStory.createdAt) / 60000));
    if (mins < 60) return `منذ ${mins} د`;
    return `منذ ${Math.floor(mins / 60)} س`;
  })();

  const handleVideoLoaded = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (typeof currentStory.trimStart === 'number' && currentStory.trimStart > 0) {
      vid.currentTime = currentStory.trimStart;
    }
  };

  const handleVideoTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const start = currentStory.trimStart ?? 0;
    const end = currentStory.trimEnd;
    if (typeof end === 'number' && end > start && vid.currentTime >= end) {
      vid.currentTime = start;
    }
  };

  const handleMentionOpen = (userId: string) => {
    onClose();
    onOpenProfile(userId);
  };

  const showQuickFeedback = (msg: string) => {
    setFloatingFeedback(msg);
    window.setTimeout(() => {
      setFloatingFeedback((cur) => (cur === msg ? null : cur));
    }, 2200);
  };

  const triggerBurstEmoji = (emojiChar: string) => {
    const nowId = Date.now() + Math.random();
    const items = [0, 1, 2].map((i) => ({
      id: nowId + i,
      char: emojiChar,
      left: 35 + Math.floor(Math.random() * 30),
    }));
    setBurstEmojis((prev) => [...prev, ...items]);
    window.setTimeout(() => {
      setBurstEmojis((prev) => prev.filter((item) => item.id < nowId));
    }, 2200);
  };

  const buildStoryCardMeta = (kind: 'reaction' | 'reply' | 'share', emoji?: string) => ({
    storyId: currentStory.id,
    storyOwnerId: currentStory.userId,
    storyOwnerName: author?.fullName || 'مستخدم فلوستا',
    storyOwnerUsername: author?.username || 'user',
    mediaType: currentStory.mediaType,
    ...(currentStory.mediaUrl && currentStory.mediaType === 'image'
      ? { mediaUrl: currentStory.mediaUrl }
      : {}),
    ...(currentStory.bgGradient ? { bgGradient: currentStory.bgGradient } : {}),
    ...(currentStory.overlayText ? { overlayText: currentStory.overlayText } : {}),
    kind,
    ...(emoji ? { emoji } : {}),
  });

  const handleToggleLike = async () => {
    const isLiked = Boolean(currentStory.likes?.[currentUser.id]);
    await update(ref(db, `stories/${currentStory.id}/likes`), {
      [currentUser.id]: isLiked ? null : true,
    });
    if (!isLiked) {
      triggerBurstEmoji('❤️');
      if (author && author.id !== currentUser.id && !author.isOfficial) {
        await sendPushNotification({
          recipientId: author.id,
          sender: currentUser,
          type: 'story_reaction',
          title: `تفاعل ${currentUser.fullName} مع قصتك`,
          body: 'أرسل ❤️ على قصتك',
          targetId: author.id,
          storyId: currentStory.id,
        });
      }
    }
  };

  const handleSendStoryReactionOrReply = async (opts: {
    kind: 'reaction' | 'reply';
    text: string;
    emoji?: string;
  }) => {
    if (!author) return;
    const chatId = getChatId(currentUser.id, author.id);
    const msgRef = push(ref(db, `chats/${chatId}/messages`));
    const now = Date.now();
    await set(msgRef, {
      id: msgRef.key || String(now),
      senderId: currentUser.id,
      text: opts.text,
      storyReply: buildStoryCardMeta(opts.kind, opts.emoji),
      createdAt: now,
      seen: false,
      readBy: { [currentUser.id]: true },
    });
    await update(ref(db, `chats/${chatId}`), {
      conversationId: chatId,
      [`participants/${currentUser.id}`]: true,
      [`participants/${author.id}`]: true,
      [`acceptedBy/${currentUser.id}`]: true,
      [`lastReadAt/${currentUser.id}`]: now,
      lastMessageText: opts.text,
      lastMessageAt: now,
      lastSenderId: currentUser.id,
    }).catch(() => undefined);

    if (!author.isOfficial) {
      await sendPushNotification({
        recipientId: author.id,
        sender: currentUser,
        type: 'story_reaction',
        title:
          opts.kind === 'reaction'
            ? `تفاعل ${currentUser.fullName} مع قصتك`
            : `رد جديد على قصتك من ${currentUser.fullName}`,
        body: opts.kind === 'reaction' ? opts.emoji || opts.text : opts.text,
        targetId: author.id,
        storyId: currentStory.id,
      });
    }
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      await handleSendStoryReactionOrReply({
        kind: 'reply',
        text: replyText.trim(),
      });
      setReplyText('');
      setReplyFocused(false);
      showQuickFeedback('تم إرسال ردك على القصة');
    } finally {
      setSendingReply(false);
    }
  };

  const handleQuickEmojiReaction = async (emojiChar: string) => {
    triggerBurstEmoji(emojiChar);
    await handleSendStoryReactionOrReply({
      kind: 'reaction',
      text: `تفاعل مع قصتك ${emojiChar}`,
      emoji: emojiChar,
    });
    showQuickFeedback(`تم إرسال التفاعل ${emojiChar}`);
  };

  const handleShareStoryToFriend = async (friend: FlostaUser) => {
    const note = shareMessage.trim();
    const chatId = getChatId(currentUser.id, friend.id);
    const msgRef = push(ref(db, `chats/${chatId}/messages`));
    const now = Date.now();
    await set(msgRef, {
      id: msgRef.key || String(now),
      senderId: currentUser.id,
      ...(note ? { text: note } : {}),
      storyReply: buildStoryCardMeta('share'),
      createdAt: now,
      seen: false,
      readBy: { [currentUser.id]: true },
    });
    await update(ref(db, `chats/${chatId}`), {
      conversationId: chatId,
      [`participants/${currentUser.id}`]: true,
      [`participants/${friend.id}`]: true,
      [`acceptedBy/${currentUser.id}`]: true,
      [`lastReadAt/${currentUser.id}`]: now,
      lastMessageText: note || 'شارك معك قصة',
      lastMessageAt: now,
      lastSenderId: currentUser.id,
    }).catch(() => undefined);

    setSentToFriendIds((prev) => ({ ...prev, [friend.id]: true }));
    showQuickFeedback('تمت مشاركة القصة');

    if (!friend.isOfficial) {
      await sendPushNotification({
        recipientId: friend.id,
        sender: currentUser,
        type: 'message',
        title: `شارك ${currentUser.fullName} قصة معك`,
        body: note || `قصة من @${author?.username || 'flosta'}`,
        targetId: currentUser.id,
      });
    }
  };

  const handleQuestionAnswerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qaInput.trim() || sendingQa) return;
    setSendingQa(true);
    try {
      const ansRef = push(ref(db, `stories/${currentStory.id}/questionAnswers`));
      const answerObj: StoryQuestionAnswer = {
        id: ansRef.key || String(Date.now()),
        userId: currentUser.id,
        username: currentUser.username,
        fullName: currentUser.fullName,
        avatar: currentUser.avatar,
        answer: qaInput.trim(),
        createdAt: Date.now(),
      };
      await set(ansRef, answerObj);

      if (author && author.id !== currentUser.id && !author.isOfficial) {
        await sendPushNotification({
          recipientId: author.id,
          sender: currentUser,
          type: 'story_question',
          title: `رد على "${currentStory.questionSticker?.prompt || 'اسألني سؤالاً'}"`,
          body: `${currentUser.fullName}: ${qaInput.trim()}`,
          targetId: author.id,
          storyId: currentStory.id,
        });
      }

      setQaInput('');
      setQaFocused(false);
      showQuickFeedback('تم إرسال سؤالك بنجاح');
    } finally {
      setSendingQa(false);
    }
  };

  const handleDeleteOwnStory = async () => {
    if (!isOwnStory) return;
    await remove(ref(db, `stories/${currentStory.id}`));
    showQuickFeedback('تم حذف القصة');
    goNext();
  };

  const handleZonePointerDown = () => {
    pointerDownAtRef.current = Date.now();
    setIsHolding(true);
  };

  const handleZonePointerUp = (direction: 'prev' | 'next') => {
    const heldMs = Date.now() - pointerDownAtRef.current;
    setIsHolding(false);
    if (heldMs < 240) {
      if (direction === 'prev') goPrev();
      else goNext();
    }
  };

  const viewerIds = Object.keys(currentStory.viewers || {}).filter(
    (uid) => uid !== currentStory.userId && Boolean(usersMap[uid])
  );
  const likesCount = Object.keys(currentStory.likes || {}).length;
  const isStoryLiked = Boolean(currentStory.likes?.[currentUser.id]);

  const qaAnswersList: StoryQuestionAnswer[] = Object.values(
    currentStory.questionAnswers || {}
  ).sort((a, b) => b.createdAt - a.createdAt);

  const shareFriends = users
    .filter((u) => u.id !== currentUser.id && !currentUser.blockedIds?.[u.id])
    .filter((u) => {
      const q = shareSearch.trim().toLowerCase();
      if (!q) return true;
      return u.fullName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q);
    });

  const overlaySizeClass =
    currentStory.overlaySize === 'sm'
      ? 'text-xs'
      : currentStory.overlaySize === 'lg'
      ? 'text-xl'
      : 'text-base';

  const overlayBoxClass =
    currentStory.overlayStyle === 'clean'
      ? 'drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]'
      : currentStory.overlayStyle === 'solid'
      ? 'px-4 py-2 rounded-2xl shadow-xl'
      : 'px-4 py-2 rounded-2xl bg-black/60 backdrop-blur-md shadow-lg';

  const questionColor = currentStory.questionSticker?.color || '#FFFFFF';
  const isLightQuestionBg = questionColor.toUpperCase() === '#FFFFFF';

  return (
    <div className="fixed inset-0 z-50 bg-black flex items-center justify-center select-none">
      <div
        className="relative w-full h-full sm:max-w-[430px] sm:h-[92vh] sm:rounded-3xl overflow-hidden bg-zinc-950 border border-zinc-800/70"
        style={
          currentStory.mediaType === 'text'
            ? { background: currentStory.bgGradient || 'linear-gradient(155deg, #f97316, #e11d48, #581c87)' }
            : undefined
        }
      >
        {/* Top Progress Bars */}
        <div
          className={`absolute top-3 inset-x-3 z-30 flex items-center gap-1 transition-opacity duration-150 ${
            isHolding ? 'opacity-0' : 'opacity-100'
          }`}
        >
          {currentGroup.map((s, idx) => (
            <div key={s.id} className="flex-1 h-[2.5px] bg-white/30 rounded-full overflow-hidden">
              <div
                className="h-full bg-white transition-all duration-75"
                style={{
                  width: idx < storyIndex ? '100%' : idx === storyIndex ? `${progress}%` : '0%',
                }}
              />
            </div>
          ))}
        </div>

        {/* Top Header */}
        <div
          className={`absolute top-6 inset-x-3 z-30 flex items-center justify-between pt-1 transition-opacity duration-150 ${
            isHolding ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <button
            type="button"
            onClick={() => author && handleMentionOpen(author.id)}
            className="flex items-center gap-2.5 min-w-0 text-right"
          >
            <Avatar src={author?.avatar} name={author?.fullName || 'مستخدم'} size="sm" />
            <div className="min-w-0">
              <UserNameBadge
                name={author?.fullName || 'مستخدم فلوستا'}
                verified={author?.verified}
                className="text-sm font-semibold text-white drop-shadow"
              />
              <p className="text-[11px] text-zinc-200/90 drop-shadow">{timeAgo}</p>
            </div>
          </button>

          <div className="flex items-center gap-1">
            {(currentStory.mediaType === 'video' || Boolean(storyMusicUrl)) && (
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
              >
                {muted ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-4 h-4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-4 h-4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 010 7.07M19.07 4.93a10 10 0 010 14.14" />
                  </svg>
                )}
              </button>
            )}

            {isOwnStory ? (
              <button
                type="button"
                onClick={handleDeleteOwnStory}
                aria-label="حذف القصة"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-black/40 text-rose-300 hover:bg-rose-600/80 hover:text-white"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-4 h-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStoryMenuOpen(true)}
                aria-label="خيارات القصة"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
              >
                <MoreDotsIcon className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق القصة"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Attached Reel Music Pill & Synced Audio Element */}
        {storyMusicUrl && currentStory.soundTrack && (
          <>
            <audio
              ref={musicAudioRef}
              key={storyMusicUrl}
              src={storyMusicUrl}
              autoPlay
              loop
              muted={muted}
              playsInline
            />
            <div
              className={`absolute top-[74px] right-3 z-30 transition-opacity duration-150 ${
                isHolding ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSoundSheetOpen(true);
                }}
                className="inline-flex items-center gap-2 max-w-[260px] px-3 py-1 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md border border-white/20 text-[11px] text-white shadow-lg"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 text-sky-400 shrink-0">
                  <path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z" />
                </svg>
                <span className="truncate font-semibold">{currentStory.soundTrack.title}</span>
              </button>
            </div>
          </>
        )}

        {/* Media Layer */}
        <div className="w-full h-full flex items-center justify-center relative">
          {currentStory.mediaType === 'text' ? null : currentStory.mediaType === 'video' ? (
            <video
              ref={videoRef}
              src={sanitizeMediaUrl(currentStory.mediaUrl)}
              autoPlay
              muted={muted || Boolean(storyMusicUrl)}
              playsInline
              onLoadedMetadata={handleVideoLoaded}
              onTimeUpdate={handleVideoTimeUpdate}
              style={currentStory.filterCss ? { filter: currentStory.filterCss } : undefined}
              className="w-full h-full object-cover"
            />
          ) : (
            <>
              <img
                src={sanitizeMediaUrl(currentStory.mediaUrl)}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-45"
              />
              <img
                src={sanitizeMediaUrl(currentStory.mediaUrl)}
                alt={currentStory.caption || 'قصة'}
                referrerPolicy="no-referrer"
                style={currentStory.filterCss ? { filter: currentStory.filterCss } : undefined}
                className="relative w-full h-full object-cover"
              />
            </>
          )}

          <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/70 to-transparent pointer-events-none" />

          {sanitizeMediaUrl(currentStory.drawingUrl) && (
            <img
              src={sanitizeMediaUrl(currentStory.drawingUrl)}
              alt=""
              className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            />
          )}
        </div>

        {/* Shared Q&A Card (when owner shared a follower's question) */}
        {currentStory.sharedQaCard && (
          <div
            style={{
              left: `${currentStory.sharedQaCard.x ?? 50}%`,
              top: `${currentStory.sharedQaCard.y ?? 34}%`,
              transform: `translate(-50%, -50%) scale(${currentStory.sharedQaCard.scale ?? 1})`,
            }}
            className="absolute w-[78%] max-w-[300px] z-30 pointer-events-auto"
          >
            <div className="rounded-2xl overflow-hidden bg-white text-zinc-900 shadow-2xl border border-black/10">
              <div className="bg-zinc-900 text-white px-4 py-2.5 text-xs font-bold text-center">
                {currentStory.sharedQaCard.prompt}
              </div>
              <div className="p-4 text-center space-y-2">
                <p className="text-sm font-semibold text-zinc-900 leading-relaxed emoji-native">
                  {currentStory.sharedQaCard.question}
                </p>
                <p className="text-[11px] text-zinc-500" dir="ltr">
                  @{currentStory.sharedQaCard.responderUsername}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Interactive "اسألني سؤال" Sticker */}
        {currentStory.questionSticker && (
          <div
            style={{
              left: `${currentStory.questionSticker.x ?? 50}%`,
              top: `${currentStory.questionSticker.y ?? 50}%`,
              transform: `translate(-50%, -50%) scale(${currentStory.questionSticker.scale ?? 1})`,
            }}
            className="absolute w-[78%] max-w-[300px] z-30 pointer-events-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{ backgroundColor: questionColor }}
              className={`rounded-3xl p-4 pt-7 relative shadow-2xl border ${
                isLightQuestionBg
                  ? 'border-zinc-200 text-zinc-900'
                  : 'border-white/20 text-white'
              }`}
            >
              <div className="absolute -top-5 left-1/2 -translate-x-1/2">
                <Avatar
                  src={author?.avatar}
                  name={author?.fullName || 'م'}
                  size="sm"
                  className="ring-2 ring-white"
                />
              </div>

              <p className="text-sm font-bold text-center mb-3 emoji-native">
                {currentStory.questionSticker.prompt}
              </p>

              {isOwnStory ? (
                <button
                  type="button"
                  onClick={() => setQaAnswersOpen(true)}
                  className={`w-full h-10 rounded-2xl px-3 flex items-center justify-center text-xs font-bold transition-colors ${
                    isLightQuestionBg
                      ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-900'
                      : 'bg-black/25 hover:bg-black/35 text-white'
                  }`}
                >
                  عرض الردود ({qaAnswersList.length}) ومشاركتها
                </button>
              ) : (
                <form onSubmit={handleQuestionAnswerSubmit} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={qaInput}
                    onFocus={() => setQaFocused(true)}
                    onBlur={() => setQaFocused(false)}
                    onChange={(e) => setQaInput(e.target.value)}
                    placeholder="اكتب شيئاً..."
                    className={`flex-1 h-10 px-3 rounded-xl text-xs focus:outline-none emoji-native ${
                      isLightQuestionBg
                        ? 'bg-zinc-100 text-zinc-900 placeholder:text-zinc-500'
                        : 'bg-black/25 text-white placeholder:text-white/75'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={!qaInput.trim() || sendingQa}
                    aria-label="إرسال السؤال"
                    className="h-10 px-3 rounded-xl bg-[#0095F6] disabled:opacity-40 text-white text-xs font-bold shrink-0"
                  >
                    إرسال
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* Positioned Draggable & Scaled Mention Stickers */}
        {currentStory.mentionStickers &&
          currentStory.mentionStickers.map((sticker) => {
            const mentioned = users.find(
              (u) => u.username.toLowerCase() === sticker.username.toLowerCase()
            );
            const styleMode = sticker.style || 'gradient';
            const pillStyle =
              styleMode === 'light'
                ? 'bg-white text-zinc-950 border-white/80'
                : styleMode === 'dark'
                ? 'bg-black/75 text-white border-white/25 backdrop-blur-md'
                : 'bg-gradient-to-l from-amber-500 via-rose-500 to-fuchsia-600 text-white border-white/25';

            return (
              <button
                key={sticker.username}
                type="button"
                dir="ltr"
                onClick={(e) => {
                  e.stopPropagation();
                  if (mentioned) handleMentionOpen(mentioned.id);
                }}
                style={{
                  left: `${sticker.x}%`,
                  top: `${sticker.y}%`,
                  transform: `translate(-50%, -50%) scale(${sticker.scale ?? 1})`,
                }}
                className="absolute z-30 pointer-events-auto"
              >
                <span
                  className={`inline-block px-3.5 py-1.5 rounded-xl border text-sm font-extrabold tracking-wide shadow-xl ${pillStyle}`}
                >
                  @{sticker.username}
                </span>
              </button>
            );
          })}

        {/* Story Text Layers (Instagram-style positioned, scaled, rotated, font-styled) */}
        {currentStory.textLayers && currentStory.textLayers.length > 0 ? (
          currentStory.textLayers.map((layer) => {
            const visuals = getStoryTextVisuals(layer.bgStyle, layer.color, {
              shadowEnabled: layer.shadowEnabled,
              shadowColor: layer.shadowColor,
            });
            const fontCls = getStoryFontClass(layer.fontId);
            const alignCls =
              layer.align === 'right'
                ? 'text-right'
                : layer.align === 'left'
                ? 'text-left'
                : 'text-center';

            return (
              <div
                key={layer.id}
                style={{
                  left: `${layer.x}%`,
                  top: `${layer.y}%`,
                  transform: `translate(-50%, -50%) scale(${layer.scale}) rotate(${layer.rotation || 0}deg)`,
                  maxWidth: '88%',
                }}
                className="absolute z-30 pointer-events-auto"
              >
                <div
                  style={visuals.inlineStyle}
                  className={`${visuals.boxClass} ${fontCls} ${alignCls} text-xl leading-snug whitespace-pre-wrap break-words emoji-native`}
                >
                  <RichMentionText
                    text={layer.text}
                    users={users}
                    onMentionClick={handleMentionOpen}
                  />
                </div>
              </div>
            );
          })
        ) : (
          currentStory.overlayText && (
            <div
              className={`absolute inset-x-5 z-30 flex justify-center pointer-events-none ${
                currentStory.overlayPosition === 'top'
                  ? 'top-24'
                  : currentStory.overlayPosition === 'bottom'
                  ? 'bottom-32'
                  : currentStory.questionSticker
                  ? 'bottom-36'
                  : 'top-1/2 -translate-y-1/2'
              }`}
            >
              <div
                style={
                  currentStory.overlayStyle === 'solid'
                    ? {
                        backgroundColor: currentStory.overlayColor || '#FFFFFF',
                        color:
                          (currentStory.overlayColor || '#FFFFFF').toUpperCase() === '#FFFFFF'
                            ? '#000000'
                            : '#FFFFFF',
                      }
                    : { color: currentStory.overlayColor || '#FFFFFF' }
                }
                className={`${overlayBoxClass} ${overlaySizeClass} font-bold text-center max-w-full pointer-events-auto emoji-native`}
              >
                <RichMentionText
                  text={currentStory.overlayText}
                  users={users}
                  onMentionClick={handleMentionOpen}
                />
              </div>
            </div>
          )
        )}

        {/* Tap & Hold-to-Pause Zones */}
        <div className="absolute inset-0 z-20 flex">
          <button
            type="button"
            aria-label="القصة السابقة"
            onPointerDown={handleZonePointerDown}
            onPointerUp={() => handleZonePointerUp('prev')}
            onPointerCancel={() => setIsHolding(false)}
            className="w-1/3 h-full cursor-pointer bg-transparent"
          />
          <button
            type="button"
            aria-label="القصة التالية"
            onPointerDown={handleZonePointerDown}
            onPointerUp={() => handleZonePointerUp('next')}
            onPointerCancel={() => setIsHolding(false)}
            className="w-2/3 h-full cursor-pointer bg-transparent"
          />
        </div>

        {/* Floating Emoji Reaction Burst */}
        <div className="absolute inset-x-0 bottom-24 h-72 z-30 pointer-events-none overflow-hidden">
          {burstEmojis.map((item) => (
            <span
              key={item.id}
              style={{ left: `${item.left}%` }}
              className="absolute bottom-0 text-3xl emoji-native animate-float-up"
            >
              {item.char}
            </span>
          ))}
        </div>

        {/* Floating Toast Confirmation */}
        {floatingFeedback && (
          <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 rounded-full bg-black/80 border border-white/20 text-xs font-semibold text-white whitespace-nowrap shadow-xl">
            {floatingFeedback}
          </div>
        )}

        {/* Bottom Scrim, Mentions, Caption & Interaction Footer */}
        <div
          className={`absolute inset-x-0 bottom-0 z-30 p-3.5 pt-14 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-2.5 transition-opacity duration-150 ${
            isHolding ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {(!currentStory.mentionStickers || currentStory.mentionStickers.length === 0) &&
            currentStory.mentions &&
            currentStory.mentions.length > 0 && (
              <div className="flex flex-wrap justify-center gap-1.5">
                {currentStory.mentions.map((handle) => {
                  const mentioned = users.find(
                    (u) => u.username.toLowerCase() === handle.toLowerCase()
                  );
                  return (
                    <button
                      key={handle}
                      type="button"
                      dir="ltr"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (mentioned) handleMentionOpen(mentioned.id);
                      }}
                      className="px-2.5 py-1 rounded-full bg-black/65 border border-white/20 text-xs font-semibold text-sky-400 hover:bg-black"
                    >
                      @{handle}
                    </button>
                  );
                })}
              </div>
            )}

          {currentStory.caption && (
            <p className="text-sm text-white text-center leading-relaxed emoji-native">
              <RichMentionText
                text={currentStory.caption}
                users={users}
                onMentionClick={handleMentionOpen}
              />
            </p>
          )}

          {!isOwnStory && replyFocused && (
            <div className="flex items-center justify-center gap-2 py-1">
              {STORY_QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleQuickEmojiReaction(em)}
                  className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md flex items-center justify-center text-xl emoji-native transition-transform active:scale-90"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {isOwnStory ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewersOpen(true)}
                  className="flex items-center gap-2 px-3 py-2 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/15 text-xs font-semibold text-white"
                >
                  {viewerIds.length > 0 && (
                    <div className="flex -space-x-2 space-x-reverse">
                      {viewerIds.slice(0, 3).map((vid) => (
                        <Avatar
                          key={vid}
                          src={usersMap[vid]?.avatar}
                          name={usersMap[vid]?.fullName || 'م'}
                          size="xs"
                          className="ring-2 ring-black"
                        />
                      ))}
                    </div>
                  )}
                  <span>المشاهدات ({viewerIds.length})</span>
                  {likesCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-rose-400 font-mono-num">
                      <HeartIcon filled className="w-3.5 h-3.5" />
                      {likesCount}
                    </span>
                  )}
                </button>

                {currentStory.questionSticker && (
                  <button
                    type="button"
                    onClick={() => setQaAnswersOpen(true)}
                    className="px-3 py-2 rounded-full bg-[#0095F6]/90 hover:bg-[#0095F6] text-xs font-bold text-white"
                  >
                    الأسئلة ({qaAnswersList.length})
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShareOpen(true)}
                aria-label="مشاركة القصة مع أصدقائك"
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
              >
                <ShareIcon className="w-5 h-5" />
              </button>
            </div>
          ) : (
            <form onSubmit={handleReplySubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={replyText}
                onFocus={() => setReplyFocused(true)}
                onBlur={() => window.setTimeout(() => setReplyFocused(false), 180)}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={`إرسال رسالة لـ ${author?.fullName || 'المستخدم'}...`}
                className="flex-1 h-10 px-4 rounded-full bg-white/10 border border-white/25 text-xs text-white placeholder:text-zinc-300 emoji-native focus:outline-none focus:border-white"
              />

              {replyText.trim() ? (
                <button
                  type="submit"
                  disabled={sendingReply}
                  aria-label="إرسال رد"
                  className="w-10 h-10 rounded-full bg-[#0095F6] text-white flex items-center justify-center shrink-0"
                >
                  <SendArrowIcon className="w-4 h-4" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleToggleLike}
                    aria-label="إعجاب بالقصة"
                    className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
                  >
                    <HeartIcon filled={isStoryLiked} className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareOpen(true)}
                    aria-label="مشاركة القصة مع أصدقائك"
                    className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
                  >
                    <ShareIcon className="w-5 h-5" />
                  </button>
                </>
              )}
            </form>
          )}
        </div>

        {/* Share Story to Flosta Friends Sheet */}
        {shareOpen && (
          <div
            className="absolute inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-end"
            onClick={() => setShareOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[68%] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-display font-bold text-white">مشاركة القصة مع أصدقائك</h3>
                <button
                  type="button"
                  onClick={() => {
                    setShareOpen(false);
                    setShareMessage('');
                  }}
                  className="text-zinc-400 hover:text-white"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              </div>

              <input
                type="text"
                value={shareMessage}
                onChange={(e) => setShareMessage(e.target.value)}
                placeholder="اكتب رسالة تحت المشاركة (مثال: ضحك 😂)..."
                className="w-full h-10 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-sky-500"
              />

              <input
                type="text"
                value={shareSearch}
                onChange={(e) => setShareSearch(e.target.value)}
                placeholder="ابحث عن صديق في فلوستا..."
                className="w-full h-10 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
              />

              <div className="flex-1 overflow-y-auto space-y-2">
                {shareFriends.map((friend) => {
                  const alreadySent = Boolean(sentToFriendIds[friend.id]);
                  return (
                    <div
                      key={friend.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl bg-zinc-900/60 border border-zinc-900"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={friend.avatar} name={friend.fullName} size="sm" />
                        <div className="min-w-0">
                          <UserNameBadge
                            name={friend.fullName}
                            verified={friend.verified}
                            className="text-xs font-bold text-white"
                          />
                          <p className="text-[11px] text-zinc-400 truncate" dir="ltr">
                            @{friend.username}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={alreadySent}
                        onClick={() => handleShareStoryToFriend(friend)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                          alreadySent
                            ? 'bg-zinc-800 text-zinc-400'
                            : 'bg-[#0095F6] hover:bg-[#1877F2] text-white'
                        }`}
                      >
                        {alreadySent ? 'تم الإرسال' : 'إرسال'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Question Sticker Responses Sheet (for Story Owner) */}
        {qaAnswersOpen && isOwnStory && (
          <div
            className="absolute inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-end"
            onClick={() => setQaAnswersOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[70%] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-900">
                <div>
                  <h3 className="text-sm font-display font-bold text-white">
                    {currentStory.questionSticker?.prompt || 'اسألني سؤالاً'}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    إجابات المتابعين ({qaAnswersList.length})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setQaAnswersOpen(false)}
                  className="text-zinc-400 hover:text-white"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2.5">
                {qaAnswersList.length === 0 ? (
                  <p className="text-center text-xs text-zinc-500 py-10">
                    لم يصلك أي سؤال أو رد على هذا الملصق بعد
                  </p>
                ) : (
                  qaAnswersList.map((ans) => (
                    <div
                      key={ans.id}
                      className="p-3 rounded-2xl bg-zinc-900 border border-zinc-800 space-y-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar src={ans.avatar} name={ans.fullName} size="xs" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{ans.fullName}</p>
                          <p className="text-[10px] text-zinc-400 truncate" dir="ltr">
                            @{ans.username}
                          </p>
                        </div>
                      </div>
                      <p className="text-sm text-zinc-100 leading-relaxed emoji-native">
                        {ans.answer}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setQaAnswersOpen(false);
                          onClose();
                          onShareQaToStory({
                            prompt: currentStory.questionSticker?.prompt || 'اسألني سؤالاً',
                            question: ans.answer,
                            responderName: ans.fullName,
                            responderUsername: ans.username,
                          });
                        }}
                        className="w-full h-9 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-xs font-bold text-white transition-colors"
                      >
                        مشاركة الرد في قصتي
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Viewers Bottom Sheet */}
        {viewersOpen && isOwnStory && (
          <div
            className="absolute inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-end"
            onClick={() => setViewersOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[60%] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-4 flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 border-b border-zinc-900">
                <h3 className="text-sm font-display font-bold text-white">
                  المشاهدون ({viewerIds.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setViewersOpen(false)}
                  className="text-zinc-400 hover:text-white"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto pt-3 space-y-2.5">
                {viewerIds.length === 0 ? (
                  <p className="text-center text-xs text-zinc-500 py-8">
                    لا توجد مشاهدات لهذه القصة بعد
                  </p>
                ) : (
                  viewerIds.map((vid) => {
                    const viewer = usersMap[vid];
                    if (!viewer) return null;
                    const likedByViewer = Boolean(currentStory.likes?.[vid]);
                    return (
                      <button
                        key={vid}
                        type="button"
                        onClick={() => {
                          setViewersOpen(false);
                          handleMentionOpen(vid);
                        }}
                        className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-zinc-900 text-right"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar src={viewer.avatar} name={viewer.fullName} size="sm" />
                          <div className="min-w-0">
                            <UserNameBadge
                              name={viewer.fullName}
                              verified={viewer.verified}
                              className="text-xs font-bold text-white"
                            />
                            <p className="text-[11px] text-zinc-400 truncate" dir="ltr">
                              @{viewer.username}
                            </p>
                          </div>
                        </div>
                        {likedByViewer && <HeartIcon filled className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* Story Options Sheet (Report & Block) */}
        {storyMenuOpen && !isOwnStory && (
          <div
            className="absolute inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-end"
            onClick={() => setStoryMenuOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-4 space-y-1.5"
            >
              <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto mb-2" />

              <button
                type="button"
                onClick={() => {
                  setStoryMenuOpen(false);
                  onOpenReport({
                    targetType: 'story',
                    targetId: currentStory.id,
                    targetUserId: currentStory.userId,
                    targetUserName: author?.fullName,
                    targetUsername: author?.username,
                    previewText: currentStory.caption || currentStory.overlayText,
                  });
                }}
                className="w-full px-4 py-3.5 rounded-xl hover:bg-amber-500/10 text-right text-sm font-semibold text-amber-400 transition-colors"
              >
                الإبلاغ عن القصة
              </button>

              {author && !author.isOfficial && (
                <button
                  type="button"
                  onClick={async () => {
                    setStoryMenuOpen(false);
                    await onBlockUser(author.id);
                    onClose();
                  }}
                  className="w-full px-4 py-3.5 rounded-xl hover:bg-rose-500/10 text-right text-sm font-semibold text-rose-400 transition-colors"
                >
                  حظر {author.fullName} (@{author.username})
                </button>
              )}

              <button
                type="button"
                onClick={() => setStoryMenuOpen(false)}
                className="w-full px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-right text-sm text-zinc-400 transition-colors"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}

        {/* Story Sound Reuse Sheet */}
        {soundSheetOpen && currentStory.soundTrack && (
          <div
            className="absolute inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-end"
            onClick={() => setSoundSheetOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 space-y-3"
            >
              <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto mb-1" />
              <div className="flex items-center gap-3">
                <Avatar
                  src={currentStory.soundTrack.authorAvatar}
                  name={currentStory.soundTrack.authorName}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-white truncate">
                    {currentStory.soundTrack.title}
                  </p>
                  <p className="text-xs text-zinc-400 truncate" dir="ltr">
                    @{currentStory.soundTrack.authorUsername}
                  </p>
                </div>
              </div>
              {onUseSound && (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const snd = currentStory.soundTrack!;
                      setSoundSheetOpen(false);
                      onUseSound(snd, 'story');
                    }}
                    className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-bold"
                  >
                    استخدام هذه الموسيقى في قصتي
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const snd = currentStory.soundTrack!;
                      setSoundSheetOpen(false);
                      onUseSound(snd, 'reel');
                    }}
                    className="w-full h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white text-xs font-bold"
                  >
                    استخدام هذه الموسيقى في ريلز
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setSoundSheetOpen(false)}
                className="w-full h-10 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white"
              >
                إغلاق
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
