import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AI_CATEGORY_META,
  AI_REEL_GRADIENTS,
  aiReelAudioEngine,
} from '../lib/aiReelsCatalog';
import {
  getCloudinaryAudioUrl,
  getCloudinaryVideoPosterUrl,
  optimizeCloudinaryVideoUrl,
} from '../lib/cloudinary';
import { AD_DIRECT_URL, REELS_AD_INTERVAL } from '../lib/constants';
import {
  db,
  formatCompactNumber,
  isPrimaryAdminUser,
  OFFICIAL_IDS,
  ref,
  runTransaction,
} from '../lib/firebase';
import { useAppPreferences } from '../lib/preferences';
import { sanitizeExternalHref, sanitizeMediaUrl } from '../lib/urlSafety';
import { useBackHandler } from '../lib/backStack';
import { getAuthHeaders } from '../services/authSession';
import { AiReelCategory, AiReelPayload, FlostaUser, PostItem, ReelSoundTrack } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import {
  BookmarkIcon,
  CloseIcon,
  CommentIcon,
  HeartIcon,
  LockIcon,
  MoreDotsIcon,
  ShareIcon,
  SparkIcon,
} from './Icons';
import { PullToRefreshIndicator } from './PullToRefresh';
import { ReportTarget } from './ReportModal';
import { RichMentionText } from './RichMentionText';

interface ReelsViewProps {
  reels: PostItem[];
  initialReelId?: string | null;
  usersMap: Record<string, FlostaUser>;
  currentUser: FlostaUser;
  onToggleLike: (post: PostItem) => void;
  onOpenComments: (post: PostItem) => void;
  onSharePost: (post: PostItem) => void;
  onToggleSave: (postId: string) => void;
  onToggleFollow: (targetId: string) => void;
  onBlockUser: (targetUserId: string) => void;
  onOpenReport: (target: ReportTarget) => void;
  onOpenProfile: (userId: string) => void;
  onDeleteReel?: (reel: PostItem) => void;
  onRecordView?: (reel: PostItem) => void;
  onUseSound?: (sound: ReelSoundTrack, targetKind: 'reel' | 'story') => void;
  onPublishAiReel?: (payload: { aiReel: AiReelPayload; caption: string }) => Promise<string | null>;
  onRefresh?: () => Promise<void> | void;
}

type TimelineSlide =
  | { kind: 'reel'; id: string; reel: PostItem }
  | { kind: 'ad'; id: string };

type CategoryFilter = 'all' | AiReelCategory;

export const ReelsView: React.FC<ReelsViewProps> = ({
  reels,
  initialReelId = null,
  usersMap,
  currentUser,
  onToggleLike,
  onOpenComments,
  onSharePost,
  onToggleSave,
  onToggleFollow,
  onBlockUser,
  onOpenReport,
  onOpenProfile,
  onDeleteReel,
  onRecordView,
  onUseSound,
  onPublishAiReel,
  onRefresh,
}) => {
  const { tr } = useAppPreferences();
  const [muted, setMuted] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [holdPausedReelId, setHoldPausedReelId] = useState<string | null>(null);
  const [soundBadge, setSoundBadge] = useState<{ reelId: string; muted: boolean; key: number } | null>(
    null
  );
  const [pullUiDistance, setPullUiDistance] = useState(0);
  const [ptrRefreshing, setPtrRefreshing] = useState(false);
  const [posterHiddenMap, setPosterHiddenMap] = useState<Record<string, boolean>>({});
  const [heartPopId, setHeartPopId] = useState<string | null>(null);
  const [optionsReel, setOptionsReel] = useState<PostItem | null>(null);
  const [confirmDeleteReelId, setConfirmDeleteReelId] = useState<string | null>(null);
  const [soundSheetReel, setSoundSheetReel] = useState<PostItem | null>(null);

  // Quick AI Reel Studio Drawer state
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiCategory, setAiCategory] = useState<AiReelCategory>('abu_sarhan');
  const [aiTopic, setAiTopic] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState('');

  const filteredReels = useMemo(() => {
    if (categoryFilter === 'all') return reels;
    return reels.filter(
      (r) =>
        r.id === initialReelId ||
        r.aiReel?.category === categoryFilter ||
        (categoryFilter === 'abu_sarhan' &&
          (r.caption.includes('سرحان') || r.aiReel?.category === 'abu_sarhan')) ||
        (categoryFilter === 'couples' &&
          (r.caption.includes('زوج') || r.aiReel?.category === 'couples'))
    );
  }, [reels, categoryFilter, initialReelId]);

  // Build unified virtualized timeline (reels + sponsored ads every REELS_AD_INTERVAL)
  const timelineSlides = useMemo<TimelineSlide[]>(() => {
    const out: TimelineSlide[] = [];
    filteredReels.forEach((reel, index) => {
      out.push({ kind: 'reel', id: reel.id, reel });
      if ((index + 1) % REELS_AD_INTERVAL === 0) {
        out.push({ kind: 'ad', id: `ad_after_${reel.id}_${index}` });
      }
    });
    return out;
  }, [filteredReels]);

  const [activeSlideIndex, setActiveSlideIndex] = useState(() => {
    if (!initialReelId) return 0;
    const idx = timelineSlides.findIndex((s) => s.kind === 'reel' && s.reel.id === initialReelId);
    return idx >= 0 ? idx : 0;
  });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const viewportHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 720
  );
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const soundAudioRef = useRef<HTMLAudioElement | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const soundBadgeTimerRef = useRef<number | null>(null);
  const wheelLockUntilRef = useRef(0);
  const suppressNextTapRef = useRef(false);
  const lastTapIdRef = useRef<string | null>(null);
  const recordedViewsRef = useRef<Set<string>>(new Set());

  const swipeStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lastY: number;
    startTime: number;
    isVerticalDrag: boolean;
    isHorizontalIgnore: boolean;
    isPullRefresh: boolean;
    startIndex: number;
  } | null>(null);

  const pointerGestureRef = useRef<{
    reelId: string;
    startX: number;
    startY: number;
    moved: boolean;
    longPressed: boolean;
  } | null>(null);

  const onRecordViewRef = useRef(onRecordView);
  onRecordViewRef.current = onRecordView;
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useBackHandler(Boolean(optionsReel), () => {
    setOptionsReel(null);
    setConfirmDeleteReelId(null);
  });
  useBackHandler(Boolean(soundSheetReel), () => {
    setSoundSheetReel(null);
  });
  useBackHandler(aiDrawerOpen, () => {
    setAiDrawerOpen(false);
  });

  // Measure viewport height accurately for pixel-locked GPU translate3d snaps
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateHeight = () => {
      const h = el.clientHeight;
      if (h > 0) {
        viewportHeightRef.current = h;
        if (trackRef.current && !swipeStateRef.current?.isVerticalDrag) {
          trackRef.current.style.transition = 'none';
          trackRef.current.style.transform = `translate3d(0, -${activeSlideIndex * h}px, 0)`;
        }
      }
    };
    updateHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [activeSlideIndex]);

  const applyTrackOffset = useCallback((idx: number, animate: boolean) => {
    const track = trackRef.current;
    if (!track) return;
    const vh = viewportRef.current?.clientHeight || viewportHeightRef.current || 720;
    viewportHeightRef.current = vh;
    track.style.transition = animate
      ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
      : 'none';
    track.style.transform = `translate3d(0, -${idx * vh}px, 0)`;
  }, []);

  const goToSlide = useCallback(
    (nextIdx: number, animate = true) => {
      if (timelineSlides.length === 0) return;
      const clamped = Math.max(0, Math.min(timelineSlides.length - 1, nextIdx));
      setActiveSlideIndex(clamped);
      applyTrackOffset(clamped, animate);
    },
    [timelineSlides.length, applyTrackOffset]
  );

  // Sync track position whenever activeSlideIndex commits
  useLayoutEffect(() => {
    if (!swipeStateRef.current?.isVerticalDrag) {
      applyTrackOffset(activeSlideIndex, true);
    }
  }, [activeSlideIndex, applyTrackOffset]);

  // Keep activeSlideIndex clamped if list shrinks (e.g. filter or delete)
  useEffect(() => {
    if (timelineSlides.length === 0) {
      setActiveSlideIndex(0);
      return;
    }
    if (activeSlideIndex >= timelineSlides.length) {
      setActiveSlideIndex(timelineSlides.length - 1);
    }
  }, [timelineSlides.length, activeSlideIndex]);

  const activeSlide = timelineSlides[activeSlideIndex] || null;
  const activeReelObj = activeSlide?.kind === 'reel' ? activeSlide.reel : null;
  const activeReelId = activeReelObj?.id || null;

  // Record view immediately when active reel settles
  useEffect(() => {
    if (!activeReelObj) return;
    if (!recordedViewsRef.current.has(activeReelObj.id)) {
      recordedViewsRef.current.add(activeReelObj.id);
      onRecordViewRef.current?.(activeReelObj);
    }
  }, [activeReelObj]);

  // Listen for Reels scroll-to-top and single-back refresh events
  const triggerRefresh = useCallback(() => {
    if (!onRefreshRef.current || ptrRefreshing) return;
    setPtrRefreshing(true);
    Promise.resolve(onRefreshRef.current())
      .catch(() => undefined)
      .finally(() => {
        setPtrRefreshing(false);
        setPullUiDistance(0);
      });
  }, [ptrRefreshing]);

  useEffect(() => {
    const handleScrollTopEvent = () => {
      goToSlide(0, true);
    };
    const handleRefreshEvent = () => {
      goToSlide(0, true);
      triggerRefresh();
    };
    window.addEventListener('flosta:reels-scroll-top', handleScrollTopEvent);
    window.addEventListener('flosta:reels-refresh', handleRefreshEvent);
    return () => {
      window.removeEventListener('flosta:reels-scroll-top', handleScrollTopEvent);
      window.removeEventListener('flosta:reels-refresh', handleRefreshEvent);
    };
  }, [goToSlide, triggerRefresh]);

  // Keyboard ArrowUp / ArrowDown navigation for desktop & accessibility
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (optionsReel || confirmDeleteReelId || soundSheetReel || aiDrawerOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        goToSlide(activeSlideIndex - 1, true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        goToSlide(activeSlideIndex + 1, true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeSlideIndex, confirmDeleteReelId, optionsReel, soundSheetReel, aiDrawerOpen, goToSlide]);

  // Pause home feed videos on entry
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('flosta:pause-feed-videos'));
  }, []);

  // Jump immediately to initialReelId when arriving from a Post click
  const lastHandledInitialIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialReelId) {
      lastHandledInitialIdRef.current = null;
      return;
    }
    if (lastHandledInitialIdRef.current === initialReelId) return;
    const idx = timelineSlides.findIndex(
      (s) => s.kind === 'reel' && s.reel.id === initialReelId
    );
    if (idx < 0) return;
    lastHandledInitialIdRef.current = initialReelId;
    setActiveSlideIndex(idx);
    applyTrackOffset(idx, false);
  }, [initialReelId, timelineSlides, applyTrackOffset]);

  // Single-active media controller (Video + External Sound + Lightweight AI Reel Groove)
  const activeExternalAudioUrl = activeReelObj?.soundTrack?.sourceAudioUrl
    ? sanitizeMediaUrl(getCloudinaryAudioUrl(activeReelObj.soundTrack.sourceAudioUrl))
    : '';

  useEffect(() => {
    const modalBlocking = Boolean(optionsReel || soundSheetReel || aiDrawerOpen);
    const refsMap = videoRefs.current;

    Object.entries(refsMap).forEach(([rid, videoEl]) => {
      if (!videoEl) return;
      const reelItem = filteredReels.find((r) => r.id === rid);
      const hasExternalSound = Boolean(reelItem?.soundTrack?.sourceAudioUrl);

      if (rid !== activeReelId || modalBlocking) {
        videoEl.pause();
        videoEl.muted = true;
        return;
      }

      videoEl.muted = muted || hasExternalSound;
      if (holdPausedReelId === rid) {
        videoEl.pause();
      } else {
        const playPromise = videoEl.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            if (!videoEl.muted) {
              videoEl.muted = true;
              setMuted(true);
              videoEl.play().catch(() => undefined);
            }
          });
        }
      }
    });

    const audioEl = soundAudioRef.current;
    if (audioEl) {
      if (
        !activeExternalAudioUrl ||
        modalBlocking ||
        (activeReelId && holdPausedReelId === activeReelId)
      ) {
        audioEl.pause();
      } else {
        audioEl.muted = muted;
        const p = audioEl.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => undefined);
        }
      }
    }

    // AI Reel subtle Web Audio groove when active & unmuted
    if (
      activeReelObj?.mediaType === 'ai_reel' &&
      activeReelObj.aiReel &&
      !muted &&
      !modalBlocking &&
      holdPausedReelId !== activeReelObj.id &&
      !activeExternalAudioUrl
    ) {
      aiReelAudioEngine.start(activeReelObj.aiReel.audioMood);
    } else {
      aiReelAudioEngine.stop();
    }
  }, [
    activeReelId,
    activeReelObj,
    activeExternalAudioUrl,
    muted,
    holdPausedReelId,
    filteredReels,
    optionsReel,
    soundSheetReel,
    aiDrawerOpen,
  ]);

  useEffect(() => {
    return () => {
      aiReelAudioEngine.stop();
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      if (soundBadgeTimerRef.current !== null) window.clearTimeout(soundBadgeTimerRef.current);
      if (soundAudioRef.current) {
        soundAudioRef.current.pause();
        soundAudioRef.current.muted = true;
      }
      Object.values(videoRefs.current).forEach((v) => {
        if (v) {
          v.pause();
          v.muted = true;
        }
      });
    };
  }, []);

  const toggleMuteWithIndicator = useCallback(
    (reel: PostItem) => {
      const nextMuted = !muted;
      setMuted(nextMuted);

      const hasExternal = Boolean(reel.soundTrack?.sourceAudioUrl);
      const videoEl = videoRefs.current[reel.id];
      if (videoEl) {
        videoEl.muted = nextMuted || hasExternal;
        if (holdPausedReelId !== reel.id && videoEl.paused) {
          videoEl.play().catch(() => undefined);
        }
      }
      const audioEl = soundAudioRef.current;
      if (audioEl && activeReelId === reel.id) {
        audioEl.muted = nextMuted;
        if (holdPausedReelId !== reel.id && audioEl.paused) {
          audioEl.play().catch(() => undefined);
        }
      }
      if (reel.mediaType === 'ai_reel' && reel.aiReel) {
        if (!nextMuted && holdPausedReelId !== reel.id) {
          aiReelAudioEngine.start(reel.aiReel.audioMood);
        } else {
          aiReelAudioEngine.stop();
        }
      }

      if (soundBadgeTimerRef.current !== null) {
        window.clearTimeout(soundBadgeTimerRef.current);
      }
      setSoundBadge({ reelId: reel.id, muted: nextMuted, key: Date.now() });
      soundBadgeTimerRef.current = window.setTimeout(() => {
        soundBadgeTimerRef.current = null;
        setSoundBadge(null);
      }, 950);
    },
    [muted, activeReelId, holdPausedReelId]
  );

  const releaseHoldPause = useCallback(
    (resumePlayback: boolean) => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      const gesture = pointerGestureRef.current;
      pointerGestureRef.current = null;
      if (!gesture?.longPressed) return;

      const rid = gesture.reelId;
      setHoldPausedReelId((cur) => (cur === rid ? null : cur));
      if (resumePlayback) {
        const videoEl = videoRefs.current[rid];
        if (videoEl && activeReelId === rid) {
          videoEl.play().catch(() => undefined);
        }
        const audioEl = soundAudioRef.current;
        if (audioEl && activeReelId === rid) {
          audioEl.play().catch(() => undefined);
        }
      }
      window.setTimeout(() => {
        suppressNextTapRef.current = false;
      }, 110);
    },
    [activeReelId]
  );

  const handleTap = (reel: PostItem) => {
    if (suppressNextTapRef.current) {
      suppressNextTapRef.current = false;
      return;
    }
    if (tapTimerRef.current !== null && lastTapIdRef.current === reel.id) {
      window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
      lastTapIdRef.current = null;
      if (!reel.likes?.[currentUser.id]) {
        onToggleLike(reel);
      }
      setHeartPopId(reel.id);
      window.setTimeout(() => setHeartPopId(null), 820);
      return;
    }

    lastTapIdRef.current = reel.id;
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      lastTapIdRef.current = null;
      toggleMuteWithIndicator(reel);
    }, 200);
  };

  const creditAdminAdRevenue = () => {
    runTransaction(
      ref(db, `users/${OFFICIAL_IDS.TREASURY}/points`),
      (count) => (count || 0) + 1
    ).catch(() => undefined);
  };

  const getReelSoundInfo = (reel: PostItem): ReelSoundTrack | null => {
    if (reel.soundTrack?.sourceAudioUrl) return reel.soundTrack;
    if (reel.mediaType === 'video' && reel.mediaUrl) {
      const author = usersMap[reel.userId];
      return {
        sourceReelId: reel.id,
        sourceAudioUrl: reel.mediaUrl,
        title: `${tr('الصوت الأصلي', 'Original sound')} - ${author?.fullName || tr('فلوستا', 'Flosta')}`,
        authorId: reel.userId,
        authorName: author?.fullName || tr('مبدع فلوستا', 'Flosta Creator'),
        authorUsername: author?.username || 'flosta',
        authorAvatar: author?.avatar || '',
      };
    }
    return null;
  };

  // GPU Touch Drag Engine (Zero React state re-renders during drag -> 60-120fps)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || optionsReel || soundSheetReel || aiDrawerOpen) return;
    if ((e.target as HTMLElement).closest('button, a, input, textarea, [data-reels-topbar="true"]')) {
      return;
    }
    const t = e.touches[0];
    if (trackRef.current) {
      trackRef.current.style.transition = 'none';
    }
    swipeStateRef.current = {
      active: true,
      startX: t.clientX,
      startY: t.clientY,
      lastY: t.clientY,
      startTime: performance.now(),
      isVerticalDrag: false,
      isHorizontalIgnore: false,
      isPullRefresh: false,
      startIndex: activeSlideIndex,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = swipeStateRef.current;
    if (!st || !st.active || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;
    st.lastY = t.clientY;

    if (!st.isVerticalDrag && !st.isHorizontalIgnore) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        st.isHorizontalIgnore = true;
        return;
      }
      if (Math.abs(dy) > 7) {
        st.isVerticalDrag = true;
        suppressNextTapRef.current = true;
        if (holdTimerRef.current !== null) {
          window.clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        if (pointerGestureRef.current) {
          pointerGestureRef.current.moved = true;
        }
      }
    }

    if (!st.isVerticalDrag || !trackRef.current) return;

    const vh = viewportRef.current?.clientHeight || viewportHeightRef.current || 720;
    const baseOffset = -st.startIndex * vh;

    // Pull-to-Refresh at slide 0 pulling down
    if (st.startIndex === 0 && dy > 0) {
      st.isPullRefresh = true;
      const dampened = Math.min(110, dy * 0.42);
      trackRef.current.style.transform = `translate3d(0, ${dampened * 0.45}px, 0)`;
      if (onRefreshRef.current) {
        setPullUiDistance(dampened);
      }
      return;
    }

    st.isPullRefresh = false;
    let effectiveDy = dy;
    if (st.startIndex === timelineSlides.length - 1 && dy < 0) {
      effectiveDy = dy * 0.25;
    }
    trackRef.current.style.transform = `translate3d(0, ${baseOffset + effectiveDy}px, 0)`;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = swipeStateRef.current;
    swipeStateRef.current = null;
    if (!st || !st.active) return;

    const t = e.changedTouches[0];
    const endY = t ? t.clientY : st.lastY;
    const dy = endY - st.startY;
    const dt = Math.max(12, performance.now() - st.startTime);
    const velocity = dy / dt; // px per ms

    if (st.isPullRefresh) {
      applyTrackOffset(0, true);
      if (dy >= 72 && onRefreshRef.current) {
        triggerRefresh();
      } else {
        setPullUiDistance(0);
      }
      window.setTimeout(() => {
        suppressNextTapRef.current = false;
      }, 80);
      return;
    }

    if (!st.isVerticalDrag) return;

    if (
      (dy <= -32 || (dy <= -14 && velocity <= -0.24)) &&
      st.startIndex < timelineSlides.length - 1
    ) {
      goToSlide(st.startIndex + 1, true);
    } else if (
      (dy >= 32 || (dy >= 14 && velocity >= 0.24)) &&
      st.startIndex > 0
    ) {
      goToSlide(st.startIndex - 1, true);
    } else {
      applyTrackOffset(st.startIndex, true);
    }

    window.setTimeout(() => {
      suppressNextTapRef.current = false;
    }, 80);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (optionsReel || soundSheetReel || aiDrawerOpen) return;
    if (Math.abs(e.deltaY) < 24) return;
    const now = performance.now();
    if (now < wheelLockUntilRef.current) return;
    wheelLockUntilRef.current = now + 220;

    if (e.deltaY > 0 && activeSlideIndex < timelineSlides.length - 1) {
      goToSlide(activeSlideIndex + 1, true);
    } else if (e.deltaY < 0 && activeSlideIndex > 0) {
      goToSlide(activeSlideIndex - 1, true);
    }
  };

  const handleGenerateAiReelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (aiGenerating) return;
    setAiGenerating(true);
    setAiError('');
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/flosta-ai/reel', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          category: aiCategory,
          topic: aiTopic.trim(),
        }),
      });
      const data = (await res.json()) as {
        speakerA?: string;
        lineA?: string;
        speakerB?: string;
        lineB?: string;
        punchline?: string;
        emoji?: string;
        caption?: string;
      };
      if (!data.lineA || !data.punchline) {
        throw new Error('empty');
      }
      const meta = AI_CATEGORY_META[aiCategory];
      const grads = AI_REEL_GRADIENTS[aiCategory];
      const payload: AiReelPayload = {
        category: aiCategory,
        categoryAr: meta.ar,
        categoryEn: meta.en,
        speakerA: data.speakerA || '',
        lineA: data.lineA,
        speakerB: data.speakerB || '',
        lineB: data.lineB || '',
        punchline: data.punchline,
        emoji: data.emoji || '😂',
        gradient: grads[Math.floor(Math.random() * grads.length)],
        audioMood: meta.mood,
        isAiGenerated: true,
      };
      const caption = data.caption || `${data.punchline} #فلوستا`;
      if (onPublishAiReel) {
        const createdId = await onPublishAiReel({ aiReel: payload, caption });
        setCategoryFilter('all');
        setAiDrawerOpen(false);
        setAiTopic('');
        window.setTimeout(() => {
          if (createdId) {
            goToSlide(0, false);
          }
        }, 60);
      } else {
        setAiDrawerOpen(false);
      }
    } catch {
      setAiError(
        tr('تعذر توليد الريلز الآن، حاول مرة أخرى', 'Could not generate AI Reel right now')
      );
    } finally {
      setAiGenerating(false);
    }
  };

  // Virtual window: mount only [activeSlideIndex - 2 .. activeSlideIndex + 2]
  const windowStart = Math.max(0, activeSlideIndex - 2);
  const windowEnd = Math.min(timelineSlides.length - 1, activeSlideIndex + 2);
  const visibleWindowIndices: number[] = [];
  for (let idx = windowStart; idx <= windowEnd; idx += 1) {
    visibleWindowIndices.push(idx);
  }

  return (
    <div className="relative w-full h-full sm:max-w-[440px] sm:mx-auto sm:py-4">
      {activeExternalAudioUrl && (
        <audio
          ref={soundAudioRef}
          key={activeExternalAudioUrl}
          src={activeExternalAudioUrl}
          loop
          muted={muted}
          playsInline
        />
      )}

      <PullToRefreshIndicator
        pullDistance={pullUiDistance}
        refreshing={ptrRefreshing}
        positioning="fixed"
        topOffsetClass="top-4"
      />

      {/* Sleek Top Category Filter & AI Reel Generator Bar */}
      <div
        data-reels-topbar="true"
        className="absolute top-3 inset-x-3 sm:top-7 sm:inset-x-3 z-30 flex items-center justify-between gap-2 pointer-events-none"
      >
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pointer-events-auto max-w-[calc(100%-115px)]">
          {(
            [
              { id: 'all', label: tr('الكل', 'All') },
              { id: 'abu_sarhan', label: tr('أبو سرحان', 'Abu Sarhan') },
              { id: 'couples', label: tr('زوجين', 'Couples') },
              { id: 'comedy', label: tr('مضحك', 'Comedy') },
              { id: 'witty', label: tr('طرائف', 'Witty') },
            ] as { id: CategoryFilter; label: string }[]
          ).map((f) => {
            const active = categoryFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCategoryFilter(f.id);
                  goToSlide(0, false);
                }}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold backdrop-blur-md border transition-colors ${
                  active
                    ? 'bg-white text-black border-white shadow-md'
                    : 'bg-black/45 text-white/90 border-white/15 hover:bg-black/65'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setAiError('');
            setAiDrawerOpen(true);
          }}
          className="pointer-events-auto shrink-0 px-2.5 py-1 rounded-full bg-gradient-to-l from-[#0095F6] to-fuchsia-600 hover:brightness-110 text-white text-[11px] font-bold flex items-center gap-1 shadow-lg border border-white/25 transition-all active:scale-95"
        >
          <SparkIcon className="w-3.5 h-3.5" />
          <span>{tr('إنشاء AI', 'AI Reel')}</span>
        </button>
      </div>

      {timelineSlides.length === 0 ? (
        <div className="h-full w-full flex flex-col items-center justify-center text-center px-6 bg-black sm:rounded-2xl sm:border sm:border-zinc-800">
          <p className="text-base font-display font-bold text-white">
            {tr('لا توجد مقاطع ريلز في هذا القسم', 'No reels in this category yet')}
          </p>
          <p className="text-xs text-zinc-400 mt-1.5">
            {tr(
              'جرّب التبديل إلى "الكل" أو أنشئ ريلز جديد بالذكاء الاصطناعي',
              'Switch to All or generate a new AI comedy reel'
            )}
          </p>
        </div>
      ) : (
        <div
          ref={viewportRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onWheel={handleWheel}
          className="relative w-full h-full overflow-hidden sm:rounded-2xl sm:border sm:border-zinc-800 bg-black touch-none select-none"
        >
          <div
            ref={trackRef}
            className="relative w-full h-full will-change-transform"
          >
            {visibleWindowIndices.map((slideIdx) => {
              const slide = timelineSlides[slideIdx];
              if (!slide) return null;

              if (slide.kind === 'ad') {
                return (
                  <div
                    key={slide.id}
                    style={{ transform: `translate3d(0, ${slideIdx * 100}%, 0)` }}
                    className="absolute inset-0 w-full h-full bg-gradient-to-b from-slate-950 via-[#091b33] to-black flex flex-col justify-between overflow-hidden"
                  >
                    <div className="absolute inset-0 pointer-events-none">
                      <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#0095F6]/20 blur-3xl" />
                      <div className="absolute bottom-24 -left-20 w-72 h-72 rounded-full bg-fuchsia-600/20 blur-3xl" />
                    </div>

                    <div className="relative z-10 p-4 pt-14 flex items-center justify-between">
                      <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[11px] font-bold text-white">
                        {tr('مموّل', 'Sponsored')}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {tr('إعلان فلوستا المدمج', 'Flosta Partner Ad')}
                      </span>
                    </div>

                    <div className="relative z-10 px-6 text-center space-y-4">
                      <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-tr from-[#0095F6] via-fuchsia-500 to-amber-500 flex items-center justify-center shadow-2xl">
                        <span className="text-2xl font-display font-extrabold text-white">F</span>
                      </div>
                      <h3 className="text-xl font-display font-extrabold text-white leading-snug">
                        {tr(
                          'اكتشف عروض وخدمات شركاء فلوستا الحصرية',
                          'Discover Exclusive Flosta Partner Offers'
                        )}
                      </h3>
                      <p className="text-xs text-zinc-300 leading-relaxed max-w-xs mx-auto">
                        {tr(
                          'محتوى إعلاني برعاية شركاء المنصة — تصفح العروض المباشرة الآن واستمر في مشاهدة الريلز.',
                          'Sponsored content from Flosta partners — check live offers and swipe up to continue watching Reels.'
                        )}
                      </p>
                    </div>

                    <div className="relative z-10 p-5 pt-16 bg-gradient-to-t from-black via-black/80 to-transparent space-y-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-full bg-zinc-900 border border-white/20 flex items-center justify-center text-xs font-bold text-sky-400">
                          Ad
                        </div>
                        <div>
                          <p className="text-xs font-bold text-white">{tr('شركاء فلوستا', 'Flosta Partners')}</p>
                          <p className="text-[11px] text-zinc-400">{tr('مموّل', 'Sponsored')}</p>
                        </div>
                      </div>

                      <a
                        href={sanitizeExternalHref(AD_DIRECT_URL) || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={creditAdminAdRevenue}
                        className="w-full h-12 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-xl transition-colors"
                      >
                        <span>{tr('اكتشف المزيد', 'Learn More')}</span>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="w-4 h-4">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M7 17L17 7M7 7h10v10" />
                        </svg>
                      </a>

                      <p className="text-[10px] text-center text-zinc-500">
                        {tr('اسحب للأعلى لمتابعة مقاطع الريلز التالية', 'Swipe up to continue Reels')}
                      </p>
                    </div>
                  </div>
                );
              }

              const reel = slide.reel;
              const isCurrentSlide = slideIdx === activeSlideIndex;
              const author = usersMap[reel.userId];
              const isLiked = Boolean(reel.likes?.[currentUser.id]);
              const isSaved = Boolean(currentUser.savedPostIds?.[reel.id]);
              const isFollowing = Boolean(currentUser.followingIds?.[reel.userId]);
              const isFollowRequested = Boolean(author?.followRequestIds?.[currentUser.id]);
              const likesCount =
                (reel.baseLikesCount || 0) + Object.keys(reel.likes || {}).length;
              const commentsCount = Object.keys(reel.comments || {}).length;
              const isHeldPaused = holdPausedReelId === reel.id;
              const shouldPreloadVideo = Math.abs(slideIdx - activeSlideIndex) <= 1;
              const reelSound = getReelSoundInfo(reel);
              const hasExternalSound = Boolean(reel.soundTrack?.sourceAudioUrl);
              const rawVideoSrc = sanitizeMediaUrl(optimizeCloudinaryVideoUrl(reel.mediaUrl));
              const posterSrc = sanitizeMediaUrl(getCloudinaryVideoPosterUrl(reel.mediaUrl));
              const videoSrc =
                rawVideoSrc && !posterSrc && !rawVideoSrc.includes('#')
                  ? `${rawVideoSrc}#t=0.001`
                  : rawVideoSrc;

              return (
                <div
                  key={reel.id}
                  style={{ transform: `translate3d(0, ${slideIdx * 100}%, 0)` }}
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === 'mouse') return;
                    if (
                      (e.target as HTMLElement).closest(
                        'button, a, input, textarea, [data-reels-topbar="true"]'
                      )
                    ) {
                      return;
                    }
                    if (holdTimerRef.current !== null) {
                      window.clearTimeout(holdTimerRef.current);
                    }
                    pointerGestureRef.current = {
                      reelId: reel.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      moved: false,
                      longPressed: false,
                    };
                    holdTimerRef.current = window.setTimeout(() => {
                      holdTimerRef.current = null;
                      const g = pointerGestureRef.current;
                      if (!g || g.reelId !== reel.id || g.moved || swipeStateRef.current?.isVerticalDrag) {
                        return;
                      }
                      g.longPressed = true;
                      suppressNextTapRef.current = true;
                      if (tapTimerRef.current !== null) {
                        window.clearTimeout(tapTimerRef.current);
                        tapTimerRef.current = null;
                        lastTapIdRef.current = null;
                      }
                      setHoldPausedReelId(reel.id);
                      const videoEl = videoRefs.current[reel.id];
                      if (videoEl) videoEl.pause();
                      if (soundAudioRef.current && activeReelId === reel.id) {
                        soundAudioRef.current.pause();
                      }
                    }, 220);
                  }}
                  onPointerMove={(e) => {
                    const g = pointerGestureRef.current;
                    if (!g || g.reelId !== reel.id) return;
                    const dx = Math.abs(e.clientX - g.startX);
                    const dy = Math.abs(e.clientY - g.startY);
                    if (dx > 8 || dy > 8) {
                      g.moved = true;
                      if (holdTimerRef.current !== null) {
                        window.clearTimeout(holdTimerRef.current);
                        holdTimerRef.current = null;
                      }
                      if (g.longPressed) {
                        releaseHoldPause(true);
                      }
                    }
                  }}
                  onPointerUp={() => releaseHoldPause(true)}
                  onPointerCancel={() => releaseHoldPause(true)}
                  onClick={() => handleTap(reel)}
                  className="absolute inset-0 w-full h-full bg-black flex items-center justify-center overflow-hidden select-none cursor-pointer"
                >
                  {reel.mediaType === 'ai_reel' && reel.aiReel ? (
                    /* Lightweight Animated AI Comedy Stage (0 KB video payload, 60fps GPU) */
                    <div
                      style={{ background: reel.aiReel.gradient }}
                      className="relative w-full h-full flex flex-col items-center justify-center px-5 pb-28 pt-16 overflow-hidden"
                    >
                      {/* Ambient Animated Glow Orbs */}
                      <div
                        className="absolute -top-16 -start-16 w-64 h-64 rounded-full bg-white/10 blur-3xl animate-pulse pointer-events-none"
                        style={{ animationPlayState: isHeldPaused ? 'paused' : 'running' }}
                      />
                      <div
                        className="absolute bottom-20 -end-16 w-72 h-72 rounded-full bg-black/30 blur-3xl pointer-events-none"
                      />

                      {/* Floating Hero Emoji Backdrop */}
                      <div className="mb-3 flex flex-col items-center gap-2">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/40 backdrop-blur-md border border-white/20 text-[11px] font-bold text-white shadow">
                          <SparkIcon className="w-3.5 h-3.5 text-amber-300" />
                          <span>{tr('إنشاء الذكاء الاصطناعي', 'AI Comedy Reel')}</span>
                          <span className="text-white/50">·</span>
                          <span className="text-sky-300">
                            {tr(reel.aiReel.categoryAr, reel.aiReel.categoryEn)}
                          </span>
                        </div>

                        <div
                          className={`text-5xl sm:text-6xl emoji-native drop-shadow-[0_8px_20px_rgba(0,0,0,0.45)] transition-transform duration-300 ${
                            isCurrentSlide && !isHeldPaused ? 'scale-105' : 'scale-100'
                          }`}
                        >
                          {reel.aiReel.emoji}
                        </div>
                      </div>

                      {/* Dialogue Cards */}
                      <div className="w-full max-w-[340px] space-y-2.5 z-10">
                        <div className="rounded-2xl bg-black/45 backdrop-blur-md border border-white/15 p-3.5 shadow-xl">
                          {reel.aiReel.speakerA && (
                            <p className="text-[11px] font-bold text-amber-300 mb-1">
                              {reel.aiReel.speakerA}
                            </p>
                          )}
                          <p className="text-sm sm:text-[15px] font-bold text-white leading-relaxed emoji-native">
                            {reel.aiReel.lineA}
                          </p>
                        </div>

                        {reel.aiReel.lineB && (
                          <div className="rounded-2xl bg-white/12 backdrop-blur-md border border-white/20 p-3.5 shadow-xl">
                            {reel.aiReel.speakerB && (
                              <p className="text-[11px] font-bold text-sky-300 mb-1">
                                {reel.aiReel.speakerB}
                              </p>
                            )}
                            <p className="text-sm sm:text-[15px] font-bold text-white leading-relaxed emoji-native">
                              {reel.aiReel.lineB}
                            </p>
                          </div>
                        )}

                        {/* Punchline Highlight */}
                        <div className="rounded-2xl bg-gradient-to-l from-amber-400/25 via-rose-500/25 to-sky-500/25 backdrop-blur-md border border-amber-300/40 px-4 py-3 shadow-2xl text-center">
                          <p className="text-sm font-extrabold text-white leading-snug emoji-native drop-shadow">
                            {reel.aiReel.punchline}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : reel.mediaType === 'video' ? (
                    <>
                      {posterSrc && !posterHiddenMap[reel.id] && (
                        <img
                          src={posterSrc}
                          alt=""
                          aria-hidden="true"
                          loading="eager"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                        />
                      )}
                      <video
                        ref={(el) => {
                          videoRefs.current[reel.id] = el;
                        }}
                        src={videoSrc}
                        poster={posterSrc || undefined}
                        loop
                        muted={!isCurrentSlide || muted || hasExternalSound}
                        playsInline
                        preload={isCurrentSlide || shouldPreloadVideo ? 'auto' : 'metadata'}
                        onPlaying={() => {
                          setPosterHiddenMap((prev) =>
                            prev[reel.id] ? prev : { ...prev, [reel.id]: true }
                          );
                        }}
                        onLoadedMetadata={(e) => {
                          if (typeof reel.trimStart === 'number' && reel.trimStart > 0) {
                            e.currentTarget.currentTime = reel.trimStart;
                          }
                        }}
                        onTimeUpdate={(e) => {
                          if (
                            typeof reel.trimStart === 'number' &&
                            typeof reel.trimEnd === 'number' &&
                            reel.trimEnd > reel.trimStart
                          ) {
                            if (
                              e.currentTarget.currentTime < reel.trimStart ||
                              e.currentTarget.currentTime >= reel.trimEnd
                            ) {
                              e.currentTarget.currentTime = reel.trimStart;
                            }
                          }
                        }}
                        className="relative z-10 w-full h-full object-cover"
                      />
                    </>
                  ) : (
                    <img
                      src={sanitizeMediaUrl(reel.mediaUrl)}
                      alt={reel.caption}
                      referrerPolicy="no-referrer"
                      loading="eager"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  )}

                  {/* Center Sound Toggle Badge */}
                  {soundBadge && soundBadge.reelId === reel.id && (
                    <div
                      key={soundBadge.key}
                      className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none"
                    >
                      <div className="w-12 h-12 rounded-full bg-black/60 backdrop-blur-md border border-white/15 flex items-center justify-center text-white shadow-2xl">
                        {soundBadge.muted ? (
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="w-5 h-5 text-white">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" />
                          </svg>
                        ) : (
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="w-5 h-5 text-white">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 010 7.07M19.07 4.93a10 10 0 010 14.14" />
                          </svg>
                        )}
                      </div>
                    </div>
                  )}

                  {heartPopId === reel.id && (
                    <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
                      <HeartIcon filled className="w-28 h-28 animate-heart-pop" />
                    </div>
                  )}

                  {/* Unboxed Interaction Rail (No dark circle backdrop) */}
                  <div className="absolute left-3 bottom-20 z-20 flex flex-col items-center gap-3.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLike(reel);
                      }}
                      className="flex flex-col items-center gap-0.5 text-white active:scale-90 transition-transform drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
                    >
                      <div className="w-10 h-10 flex items-center justify-center">
                        <HeartIcon filled={isLiked} className="w-7 h-7" />
                      </div>
                      <span className="text-[11px] font-mono-num font-semibold">
                        {formatCompactNumber(likesCount)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenComments(reel);
                      }}
                      className="flex flex-col items-center gap-0.5 text-white active:scale-90 transition-transform drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
                    >
                      <div className="w-10 h-10 flex items-center justify-center">
                        <CommentIcon className="w-7 h-7" />
                      </div>
                      <span className="text-[11px] font-mono-num font-semibold">
                        {formatCompactNumber(commentsCount)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSharePost(reel);
                      }}
                      className="flex flex-col items-center gap-0.5 text-white active:scale-90 transition-transform drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
                    >
                      <div className="w-10 h-10 flex items-center justify-center">
                        <ShareIcon className="w-7 h-7" />
                      </div>
                      <span className="text-[11px] font-mono-num font-semibold">
                        {formatCompactNumber(reel.sharesCount || 0)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSave(reel.id);
                      }}
                      className="flex flex-col items-center gap-0.5 text-white active:scale-90 transition-transform drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
                    >
                      <div className="w-10 h-10 flex items-center justify-center">
                        <BookmarkIcon filled={isSaved} className="w-7 h-7" />
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOptionsReel(reel);
                      }}
                      aria-label={tr('خيارات الريلز', 'Reel options')}
                      className="flex flex-col items-center gap-0.5 text-white active:scale-90 transition-transform drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
                    >
                      <div className="w-10 h-10 flex items-center justify-center">
                        <MoreDotsIcon className="w-6 h-6" />
                      </div>
                    </button>

                    {reelSound && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSoundSheetReel(reel);
                        }}
                        aria-label={tr('استخدام موسيقى هذا الريلز', 'Use sound')}
                        title={tr('استخدام موسيقى هذا الريلز', 'Use sound')}
                        className="mt-1 flex flex-col items-center gap-1"
                      >
                        <div
                          className={`w-10 h-10 rounded-full p-[5px] bg-gradient-to-tr from-zinc-900 via-zinc-700 to-zinc-900 border-2 border-zinc-400/50 shadow-xl flex items-center justify-center ${
                            isCurrentSlide && !isHeldPaused ? 'animate-[spin_6s_linear_infinite]' : ''
                          }`}
                        >
                          <div className="w-full h-full rounded-full overflow-hidden bg-black flex items-center justify-center">
                            <Avatar
                              src={reelSound.authorAvatar || author?.avatar}
                              name={reelSound.authorName}
                              size="xs"
                            />
                          </div>
                        </div>
                      </button>
                    )}
                  </div>

                  {/* Bottom Author, Caption & Sound Ticker */}
                  <div className="absolute inset-x-0 bottom-0 z-20 p-4 ps-4 pe-16 pt-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
                    <div className="flex items-center gap-2.5 mb-2 flex-wrap">
                      <Avatar
                        src={author?.avatar}
                        name={author?.fullName || tr('فلوستا', 'Flosta')}
                        size="sm"
                        onClick={() => author && onOpenProfile(author.id)}
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (author) onOpenProfile(author.id);
                        }}
                        className="text-sm font-bold text-white flex items-center gap-1"
                      >
                        {author?.isPrivate && <LockIcon className="w-3.5 h-3.5 text-zinc-300 shrink-0" />}
                        <UserNameBadge
                          name={author?.fullName || tr('مبدع فلوستا', 'Flosta Creator')}
                          verified={author?.verified}
                        />
                      </button>
                      {author && author.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFollow(author.id);
                          }}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                            isFollowing || isFollowRequested
                              ? 'border-white/30 bg-white/10 text-white'
                              : 'border-white bg-white text-black'
                          }`}
                        >
                          {isFollowing
                            ? tr('تتابعه', 'Following')
                            : isFollowRequested
                            ? tr('تم الطلب', 'Requested')
                            : tr('متابعة', 'Follow')}
                        </button>
                      )}
                    </div>
                    {reel.caption && (
                      <p className="text-xs sm:text-sm text-zinc-100 leading-relaxed line-clamp-2 mb-2 emoji-native">
                        <RichMentionText
                          text={reel.caption}
                          users={Object.values(usersMap)}
                          onMentionClick={onOpenProfile}
                        />
                      </p>
                    )}
                    {reelSound && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSoundSheetReel(reel);
                        }}
                        className="inline-flex items-center gap-2 max-w-full px-2.5 py-1 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-[11px] text-white transition-colors"
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 text-sky-400 shrink-0">
                          <path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z" />
                        </svg>
                        <span className="truncate font-medium">{reelSound.title}</span>
                        <span className="text-sky-300 font-bold shrink-0">
                          · {tr('استخدام الصوت', 'Use audio')}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* AI Reel Quick Generator Modal */}
      {aiDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setAiDrawerOpen(false)}
        >
          <form
            onSubmit={handleGenerateAiReelSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#0095F6] to-fuchsia-600 text-white flex items-center justify-center">
                  <SparkIcon className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
                    {tr('إنشاء ريلز كوميدي بالذكاء الاصطناعي', 'Create AI Comedy Reel')}
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {tr('خفيف وسريع ومضحك يُنشر فوراً باسمك', 'Lightweight, instant & funny reel posted as you')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAiDrawerOpen(false)}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'abu_sarhan', emoji: '🧔', label: tr('سوالف أبو سرحان', 'Abu Sarhan') },
                  { id: 'couples', emoji: '💑', label: tr('مواقف زوجية', 'Couples') },
                  { id: 'comedy', emoji: '🤣', label: tr('مواقف مضحكة', 'Daily Comedy') },
                  { id: 'witty', emoji: '✨', label: tr('طرائف وحكم', 'Witty Humor') },
                ] as { id: AiReelCategory; emoji: string; label: string }[]
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setAiCategory(cat.id)}
                  className={`p-3 rounded-xl border text-start flex items-center gap-2.5 transition-colors ${
                    aiCategory === cat.id
                      ? 'bg-[#0095F6]/15 border-[#0095F6] text-zinc-900 dark:text-white'
                      : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  <span className="text-lg emoji-native">{cat.emoji}</span>
                  <span className="text-xs font-bold">{cat.label}</span>
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                {tr('فكرة أو موضوع السالفة (اختياري)', 'Topic or idea (optional)')}
              </label>
              <input
                type="text"
                maxLength={120}
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder={tr(
                  'مثال: القهوة، التسوق، العزيمة، السفر...',
                  'e.g. Coffee, Shopping, Travel...'
                )}
                className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#0095F6]"
              />
            </div>

            {aiError && <p className="text-xs text-rose-500">{aiError}</p>}

            <button
              type="submit"
              disabled={aiGenerating}
              className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <SparkIcon className="w-4 h-4" />
              <span>
                {aiGenerating
                  ? tr('جاري تأليف الريلز بالذكاء الاصطناعي...', 'Generating AI Reel...')
                  : tr('توليد ونشر الريلز الآن', 'Generate & Publish Reel')}
              </span>
            </button>
          </form>
        </div>
      )}

      {/* Reel Options Sheet */}
      {optionsReel && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => {
            setOptionsReel(null);
            setConfirmDeleteReelId(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-1.5 shadow-2xl"
          >
            <div className="w-10 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mb-2 sm:hidden" />

            {onDeleteReel &&
              !optionsReel.isAiCatalog &&
              (optionsReel.userId === currentUser.id ||
                isPrimaryAdminUser(currentUser)) && (
                <button
                  type="button"
                  onClick={() => {
                    if (confirmDeleteReelId !== optionsReel.id) {
                      setConfirmDeleteReelId(optionsReel.id);
                      return;
                    }
                    const targetReel = optionsReel;
                    setOptionsReel(null);
                    setConfirmDeleteReelId(null);
                    onDeleteReel(targetReel);
                  }}
                  className={`w-full px-4 py-3.5 rounded-xl text-start text-sm font-semibold transition-colors ${
                    confirmDeleteReelId === optionsReel.id
                      ? 'bg-rose-600 text-white'
                      : 'hover:bg-rose-500/10 text-rose-500 dark:text-rose-400'
                  }`}
                >
                  {confirmDeleteReelId === optionsReel.id
                    ? tr('اضغط مرة أخرى لتأكيد حذف الريلز نهائياً', 'Tap again to permanently delete')
                    : tr('حذف الريلز', 'Delete Reel')}
                </button>
              )}

            {optionsReel.userId !== currentUser.id && !optionsReel.isAiCatalog && (
              <button
                type="button"
                onClick={() => {
                  const author = usersMap[optionsReel.userId];
                  const targetReel = optionsReel;
                  setOptionsReel(null);
                  setConfirmDeleteReelId(null);
                  onOpenReport({
                    targetType: 'reel',
                    targetId: targetReel.id,
                    targetUserId: targetReel.userId,
                    targetUserName: author?.fullName,
                    targetUsername: author?.username,
                    previewText: targetReel.caption,
                  });
                }}
                className="w-full px-4 py-3.5 rounded-xl hover:bg-amber-500/10 text-start text-sm font-semibold text-amber-600 dark:text-amber-400 transition-colors"
              >
                {tr('الإبلاغ عن الريلز', 'Report Reel')}
              </button>
            )}

            {usersMap[optionsReel.userId] &&
              optionsReel.userId !== currentUser.id &&
              !usersMap[optionsReel.userId].isOfficial &&
              !usersMap[optionsReel.userId].isVirtualFan && (
                <button
                  type="button"
                  onClick={() => {
                    const targetUid = optionsReel.userId;
                    setOptionsReel(null);
                    setConfirmDeleteReelId(null);
                    onBlockUser(targetUid);
                  }}
                  className="w-full px-4 py-3.5 rounded-xl hover:bg-rose-500/10 text-start text-sm font-semibold text-rose-500 dark:text-rose-400 transition-colors"
                >
                  {tr('حظر المستخدم', 'Block User')}
                </button>
              )}

            <button
              type="button"
              onClick={() => {
                setOptionsReel(null);
                setConfirmDeleteReelId(null);
              }}
              className="w-full px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-start text-sm text-zinc-500 dark:text-zinc-400 transition-colors"
            >
              {tr('إلغاء', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Sound Sheet */}
      {soundSheetReel && (() => {
        const sheetSound = getReelSoundInfo(soundSheetReel);
        if (!sheetSound) return null;
        const usedCount = reels.filter(
          (r) =>
            r.id === sheetSound.sourceReelId ||
            r.soundTrack?.sourceReelId === sheetSound.sourceReelId
        ).length;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
            onClick={() => setSoundSheetReel(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
            >
              <div className="w-10 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto sm:hidden" />

              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#0095F6] via-fuchsia-500 to-rose-500 p-0.5 shrink-0">
                  <div className="w-full h-full rounded-[14px] bg-white dark:bg-zinc-950 flex items-center justify-center overflow-hidden">
                    <Avatar
                      src={sheetSound.authorAvatar}
                      name={sheetSound.authorName}
                      size="md"
                    />
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-display font-bold text-zinc-900 dark:text-white truncate">
                    {sheetSound.title}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                    {tr('بواسطة', 'By')} <span dir="ltr">@{sheetSound.authorUsername}</span> ·{' '}
                    {tr(`مستخدم في ${usedCount} ريلز`, `Used in ${usedCount} reels`)}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setSoundSheetReel(null);
                    onUseSound?.(sheetSound, 'reel');
                  }}
                  className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                    <path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z" />
                  </svg>
                  <span>{tr('استخدام هذه الموسيقى في ريلز', 'Use audio in Reel')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSoundSheetReel(null);
                    onUseSound?.(sheetSound, 'story');
                  }}
                  className="w-full h-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{tr('إضافة هذه الموسيقى إلى قصتي (ستوري)', 'Add audio to Story')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSoundSheetReel(null)}
                  className="w-full h-10 rounded-xl text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors"
                >
                  {tr('إغلاق', 'Close')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
