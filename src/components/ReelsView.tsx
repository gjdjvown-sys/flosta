import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { FlostaUser, LiveStream, PostItem, ReelSoundTrack } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import {
  BookmarkIcon,
  CommentIcon,
  HeartIcon,
  LiveRadioIcon,
  LockIcon,
  MoreDotsIcon,
  RepostIcon,
  ShareIcon,
} from './Icons';
import { PullToRefreshIndicator } from './PullToRefresh';
import { ReportTarget } from './ReportModal';
import { RichMentionText } from './RichMentionText';

interface ReelsViewProps {
  reels: PostItem[];
  postsById?: Record<string, PostItem>;
  liveStreams?: LiveStream[];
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
  onOpenLive?: (stream: LiveStream) => void;
  onStartLive?: () => void;
  onDeleteReel?: (reel: PostItem) => void;
  onRecordView?: (reel: PostItem) => void;
  onRepostReel?: (reel: PostItem) => void;
  onUseSound?: (sound: ReelSoundTrack, targetKind: 'reel' | 'story') => void;
  onRefresh?: () => Promise<void> | void;
}

type TimelineSlide =
  | { kind: 'reel'; id: string; slideKey: string; reel: PostItem }
  | { kind: 'ad'; id: string; slideKey: string };

const getCanonicalReelId = (r: PostItem) => r.repostOf?.postId || r.id;

const getNormalizedMediaKey = (url?: string) => {
  if (!url) return '';
  return url.split('?')[0].split('#')[0].trim().toLowerCase();
};

// Permutes real videos per cycle and strictly prevents consecutive or near-consecutive repeats
function getNonRepeatingCycleReels(
  baseList: PostItem[],
  cycleSeed: number,
  previousTailCanonicalIds: string[]
): PostItem[] {
  if (baseList.length <= 1) return baseList;
  const candidate = [...baseList];
  let seed = (cycleSeed * 9301 + 49297) % 233280;
  for (let i = candidate.length - 1; i > 0; i--) {
    seed = (seed * 9301 + 49297) % 233280;
    const j = Math.floor((seed / 233280) * (i + 1));
    [candidate[i], candidate[j]] = [candidate[j], candidate[i]];
  }

  // Enforce a minimum spacing gap at the start of the cycle so the last items
  // from the previous cycle never repeat back-to-back or within 1-2 slides.
  const minGap = Math.min(candidate.length - 1, 3);
  for (let pos = 0; pos < minGap; pos++) {
    const neededTailCount = minGap - pos;
    const recentPrev = previousTailCanonicalIds.slice(-neededTailCount);
    const placedSoFar = candidate.slice(0, pos).map(getCanonicalReelId);
    const forbidden = new Set([...recentPrev, ...placedSoFar]);

    if (forbidden.has(getCanonicalReelId(candidate[pos]))) {
      const swapIdx = candidate.findIndex(
        (item, idx) => idx > pos && !forbidden.has(getCanonicalReelId(item))
      );
      if (swapIdx > pos) {
        [candidate[pos], candidate[swapIdx]] = [candidate[swapIdx], candidate[pos]];
      }
    }
  }
  return candidate;
}

// Session-wide watched reel tracker so unseen reels always show first even across tab switches
const sessionSeenReelIds = new Set<string>();

function orderIncomingUnseenFirst(incomingIds: string[], focusCanonicalId?: string | null): string[] {
  if (incomingIds.length <= 1) return incomingIds;
  const unseen = incomingIds.filter((id) => !sessionSeenReelIds.has(id));
  let combined: string[];
  if (unseen.length === 0) {
    sessionSeenReelIds.clear();
    combined = incomingIds;
  } else {
    const seen = incomingIds.filter((id) => sessionSeenReelIds.has(id));
    combined = [...unseen, ...seen];
  }
  if (focusCanonicalId && combined.includes(focusCanonicalId)) {
    return [focusCanonicalId, ...combined.filter((id) => id !== focusCanonicalId)];
  }
  return combined;
}

export const ReelsView: React.FC<ReelsViewProps> = ({
  reels,
  postsById,
  liveStreams = [],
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
  onOpenLive,
  onStartLive,
  onDeleteReel,
  onRecordView,
  onRepostReel,
  onUseSound,
  onRefresh,
}) => {
  const { tr } = useAppPreferences();
  const [showLivesTab, setShowLivesTab] = useState(false);
  const [muted, setMuted] = useState(false);
  const [holdPausedSlideKey, setHoldPausedSlideKey] = useState<string | null>(null);
  const [soundBadge, setSoundBadge] = useState<{ slideKey: string; muted: boolean; key: number } | null>(
    null
  );
  const [ptrRefreshing, setPtrRefreshing] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [posterHiddenMap, setPosterHiddenMap] = useState<Record<string, boolean>>({});
  const [heartPopKey, setHeartPopKey] = useState<string | null>(null);
  const [optionsReel, setOptionsReel] = useState<PostItem | null>(null);
  const [confirmDeleteReelId, setConfirmDeleteReelId] = useState<string | null>(null);
  const [soundSheetReel, setSoundSheetReel] = useState<PostItem | null>(null);

  useBackHandler(showLivesTab, () => setShowLivesTab(false));

  // Number of cyclic rounds loaded lazily ONLY after reaching the end (starts at 1 = zero duplicates)
  const [cyclesLoaded, setCyclesLoaded] = useState(1);

  // Filter strictly for real video posts with valid media URLs, deduplicated by canonical post ID & media URL
  const baseUniqueVideoReels = useMemo(() => {
    const orderedCandidates = [...reels].sort((a, b) => {
      const aIsRepost = Boolean(a?.repostOf);
      const bIsRepost = Boolean(b?.repostOf);
      if (aIsRepost !== bIsRepost) return aIsRepost ? 1 : -1;
      return 0;
    });

    const seenCanonicalIds = new Set<string>();
    const seenMediaKeys = new Set<string>();
    const keptIds = new Set<string>();

    for (const r of orderedCandidates) {
      if (!r || !r.id) continue;
      const isVideo =
        r.mediaType === 'video' ||
        (r.mediaUrl &&
          (r.mediaUrl.endsWith('.mp4') ||
            r.mediaUrl.endsWith('.webm') ||
            r.mediaUrl.includes('/video/')));
      if (!isVideo) continue;

      const canonicalId = getCanonicalReelId(r);
      const mediaKey = getNormalizedMediaKey(r.mediaUrl);
      if (seenCanonicalIds.has(canonicalId)) continue;
      if (mediaKey && seenMediaKeys.has(mediaKey)) continue;

      seenCanonicalIds.add(canonicalId);
      if (mediaKey) seenMediaKeys.add(mediaKey);
      keptIds.add(r.id);
    }

    const orderedOut: PostItem[] = [];
    for (const r of reels) {
      if (r && keptIds.has(r.id)) {
        orderedOut.push(r);
        keptIds.delete(r.id);
      }
    }
    return orderedOut;
  }, [reels]);

  const initialCanonicalId = useMemo(() => {
    if (!initialReelId) return null;
    const match = reels.find((r) => r.id === initialReelId);
    return match ? getCanonicalReelId(match) : initialReelId;
  }, [initialReelId, reels]);

  const seenReelIdsRef = useRef<Set<string>>(new Set());
  const lastRefreshNonceRef = useRef(refreshNonce);
  const [orderedCanonicalIds, setOrderedCanonicalIds] = useState<string[]>(() =>
    orderIncomingUnseenFirst(baseUniqueVideoReels.map(getCanonicalReelId), initialCanonicalId)
  );

  // Keep latest post objects by canonical ID so likes/views update live without changing slide order
  const latestByCanonicalId = useMemo(() => {
    const map = new Map<string, PostItem>();
    for (const r of baseUniqueVideoReels) {
      map.set(getCanonicalReelId(r), r);
    }
    return map;
  }, [baseUniqueVideoReels]);

  // Lock initial reel order in state; never reshuffle existing slides when likes/views/batches update
  useEffect(() => {
    const incomingIds = baseUniqueVideoReels.map(getCanonicalReelId);
    const incomingSet = new Set(incomingIds);

    if (lastRefreshNonceRef.current !== refreshNonce) {
      lastRefreshNonceRef.current = refreshNonce;
      seenReelIdsRef.current.clear();
      setOrderedCanonicalIds(orderIncomingUnseenFirst(incomingIds, null));
      return;
    }

    setOrderedCanonicalIds((prev) => {
      if (prev.length === 0) {
        return orderIncomingUnseenFirst(incomingIds, initialCanonicalId);
      }
      const retained = prev.filter((id) => incomingSet.has(id));
      const retainedSet = new Set(retained);
      const appended = incomingIds.filter((id) => !retainedSet.has(id));
      if (appended.length === 0 && retained.length === prev.length) {
        return prev;
      }
      return [...retained, ...appended];
    });
  }, [baseUniqueVideoReels, refreshNonce, initialCanonicalId]);

  const orderedReels = useMemo(() => {
    const out: PostItem[] = [];
    for (const cid of orderedCanonicalIds) {
      const item = latestByCanonicalId.get(cid);
      if (item) out.push(item);
    }
    return out;
  }, [orderedCanonicalIds, latestByCanonicalId]);

  // Unified virtualized timeline: Cycle 0 shows every unique reel once; subsequent cycles only load
  // when unique reels >= 2 and after exhausting all unseen reels, with strict anti-adjacency spacing.
  const timelineSlides = useMemo<TimelineSlide[]>(() => {
    if (orderedReels.length === 0) return [];
    const effectiveCycles = orderedReels.length <= 1 ? 1 : cyclesLoaded;
    const out: TimelineSlide[] = [];
    const emittedCanonicalOrder: string[] = [];
    let reelCounter = 0;

    for (let c = 0; c < effectiveCycles; c++) {
      const cycleReels =
        c === 0
          ? orderedReels
          : getNonRepeatingCycleReels(
              orderedReels,
              c + refreshNonce,
              emittedCanonicalOrder.slice(-3)
            );
      cycleReels.forEach((reel, idxInCycle) => {
        reelCounter++;
        const cid = getCanonicalReelId(reel);
        emittedCanonicalOrder.push(cid);
        out.push({
          kind: 'reel',
          id: reel.id,
          slideKey: `${cid}__c${c}__r${refreshNonce}__${idxInCycle}`,
          reel,
        });
        if (reelCounter % REELS_AD_INTERVAL === 0) {
          out.push({
            kind: 'ad',
            id: `ad_c${c}_${idxInCycle}`,
            slideKey: `ad_c${c}_r${refreshNonce}_${idxInCycle}`,
          });
        }
      });
    }
    return out;
  }, [orderedReels, cyclesLoaded, refreshNonce]);

  const [activeSlideIndex, setActiveSlideIndex] = useState(() => {
    if (!initialCanonicalId) return 0;
    const idx = timelineSlides.findIndex(
      (s) => s.kind === 'reel' && getCanonicalReelId(s.reel) === initialCanonicalId
    );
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
  const lastTapKeyRef = useRef<string | null>(null);
  const recordedViewsRef = useRef<Set<string>>(new Set());

  const activeSlideIndexRef = useRef(activeSlideIndex);
  activeSlideIndexRef.current = activeSlideIndex;

  const swipeStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lastY: number;
    startTime: number;
    isVerticalDrag: boolean;
    isHorizontalIgnore: boolean;
    startIndex: number;
  } | null>(null);

  const pointerGestureRef = useRef<{
    slideKey: string;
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

  // Measure viewport height accurately for GPU translate3d snaps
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
      if (orderedReels.length >= 2 && nextIdx >= timelineSlides.length - 1) {
        setCyclesLoaded((c) => c + 1);
      }
      const clamped = Math.max(0, Math.min(timelineSlides.length - 1, nextIdx));
      activeSlideIndexRef.current = clamped;
      setActiveSlideIndex(clamped);
      applyTrackOffset(clamped, animate);
    },
    [timelineSlides.length, orderedReels.length, applyTrackOffset]
  );

  // Append next cycle ONLY when user reaches the last slide (and only if >= 2 unique reels exist)
  useEffect(() => {
    if (orderedReels.length < 2 || timelineSlides.length === 0) return;
    if (activeSlideIndex >= timelineSlides.length - 1) {
      setCyclesLoaded((c) => c + 1);
    }
  }, [activeSlideIndex, timelineSlides.length, orderedReels.length]);

  // Sync track position whenever activeSlideIndex commits
  useLayoutEffect(() => {
    if (!swipeStateRef.current?.isVerticalDrag) {
      applyTrackOffset(activeSlideIndex, true);
    }
  }, [activeSlideIndex, applyTrackOffset]);

  // Keep activeSlideIndex clamped if list shrinks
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
  const activeSlideKey = activeSlide?.slideKey || null;
  const activeReelObj = activeSlide?.kind === 'reel' ? activeSlide.reel : null;
  const activeReelId = activeReelObj?.id || null;

  // Record view & mark canonical ID as seen when active reel settles
  useEffect(() => {
    if (!activeReelObj) return;
    const cid = getCanonicalReelId(activeReelObj);
    seenReelIdsRef.current.add(cid);
    sessionSeenReelIds.add(cid);
    if (!recordedViewsRef.current.has(activeReelObj.id)) {
      recordedViewsRef.current.add(activeReelObj.id);
      onRecordViewRef.current?.(activeReelObj);
    }
  }, [activeReelObj]);

  // Listen for Reels scroll-to-top and tab-triggered refresh events
  const triggerRefresh = useCallback(() => {
    if (ptrRefreshing) return;
    setPtrRefreshing(true);
    setCyclesLoaded(1);
    setRefreshNonce((n) => n + 1);
    const refreshTask = onRefreshRef.current
      ? Promise.resolve(onRefreshRef.current())
      : Promise.resolve();
    Promise.all([
      refreshTask.catch(() => undefined),
      new Promise((resolve) => window.setTimeout(resolve, 420)),
    ]).finally(() => {
      setPtrRefreshing(false);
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

  // Keyboard ArrowUp / ArrowDown navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (optionsReel || confirmDeleteReelId || soundSheetReel) return;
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
        if (orderedReels.length >= 2 && activeSlideIndex >= timelineSlides.length - 1) {
          setCyclesLoaded((c) => c + 1);
        }
        goToSlide(activeSlideIndex + 1, true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeSlideIndex,
    confirmDeleteReelId,
    optionsReel,
    soundSheetReel,
    timelineSlides.length,
    orderedReels.length,
    goToSlide,
  ]);

  // Pause home feed videos on entry
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('flosta:pause-feed-videos'));
  }, []);

  // Jump immediately to initialReelId when arriving from a Post click
  const lastHandledInitialIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialCanonicalId) {
      lastHandledInitialIdRef.current = null;
      return;
    }
    if (lastHandledInitialIdRef.current === initialCanonicalId) return;
    const idx = timelineSlides.findIndex(
      (s) => s.kind === 'reel' && getCanonicalReelId(s.reel) === initialCanonicalId
    );
    if (idx < 0) return;
    lastHandledInitialIdRef.current = initialCanonicalId;
    setActiveSlideIndex(idx);
    applyTrackOffset(idx, false);
  }, [initialCanonicalId, timelineSlides, applyTrackOffset]);

  // Single-active video media controller with 150ms delayed play to eliminate jank during scrolling
  const activeExternalAudioUrl = activeReelObj?.soundTrack?.sourceAudioUrl
    ? sanitizeMediaUrl(getCloudinaryAudioUrl(activeReelObj.soundTrack.sourceAudioUrl))
    : '';

  useEffect(() => {
    const modalBlocking = Boolean(optionsReel || soundSheetReel || showLivesTab);
    const refsMap = videoRefs.current;
    let playTimer: number | null = null;

    Object.entries(refsMap).forEach(([key, videoEl]) => {
      if (!videoEl) return;
      if (key !== activeSlideKey || modalBlocking) {
        videoEl.pause();
        videoEl.muted = true;
        return;
      }

      const hasExternalSound = Boolean(activeReelObj?.soundTrack?.sourceAudioUrl);
      videoEl.muted = muted || hasExternalSound;
      if (holdPausedSlideKey === key) {
        videoEl.pause();
      } else {
        playTimer = window.setTimeout(() => {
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
        }, 150);
      }
    });

    const audioEl = soundAudioRef.current;
    if (audioEl) {
      if (
        !activeExternalAudioUrl ||
        modalBlocking ||
        (activeSlideKey && holdPausedSlideKey === activeSlideKey)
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

    return () => {
      if (playTimer !== null) {
        window.clearTimeout(playTimer);
      }
    };
  }, [
    activeSlideKey,
    activeReelObj,
    activeExternalAudioUrl,
    muted,
    holdPausedSlideKey,
    optionsReel,
    soundSheetReel,
    showLivesTab,
  ]);

  const toggleMuteWithIndicator = useCallback(
    (slideKey: string) => {
      const nextMuted = !muted;
      setMuted(nextMuted);

      const videoEl = videoRefs.current[slideKey];
      if (videoEl) {
        videoEl.muted = nextMuted;
        if (holdPausedSlideKey !== slideKey && videoEl.paused) {
          videoEl.play().catch(() => undefined);
        }
      }

      const audioEl = soundAudioRef.current;
      if (audioEl && activeSlideKey === slideKey) {
        audioEl.muted = nextMuted;
        if (holdPausedSlideKey !== slideKey && audioEl.paused) {
          audioEl.play().catch(() => undefined);
        }
      }

      if (soundBadgeTimerRef.current !== null) {
        window.clearTimeout(soundBadgeTimerRef.current);
      }
      setSoundBadge({ slideKey, muted: nextMuted, key: Date.now() });
      soundBadgeTimerRef.current = window.setTimeout(() => {
        soundBadgeTimerRef.current = null;
        setSoundBadge(null);
      }, 950);
    },
    [muted, activeSlideKey, holdPausedSlideKey]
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

      const key = gesture.slideKey;
      setHoldPausedSlideKey((cur) => (cur === key ? null : cur));
      if (resumePlayback) {
        const videoEl = videoRefs.current[key];
        if (videoEl && activeSlideKey === key) {
          videoEl.play().catch(() => undefined);
        }
        const audioEl = soundAudioRef.current;
        if (audioEl && activeSlideKey === key) {
          audioEl.play().catch(() => undefined);
        }
      }
      window.setTimeout(() => {
        suppressNextTapRef.current = false;
      }, 110);
    },
    [activeSlideKey]
  );

  const handleTap = (reel: PostItem, slideKey: string) => {
    if (suppressNextTapRef.current) {
      suppressNextTapRef.current = false;
      return;
    }
    if (tapTimerRef.current !== null && lastTapKeyRef.current === slideKey) {
      window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
      lastTapKeyRef.current = null;
      const targetReel =
        reel.repostOf?.postId && postsById?.[reel.repostOf.postId]
          ? postsById[reel.repostOf.postId]
          : reel;
      if (!targetReel.likes?.[currentUser.id]) {
        onToggleLike(targetReel);
      }
      setHeartPopKey(slideKey);
      window.setTimeout(() => setHeartPopKey(null), 820);
      return;
    }

    lastTapKeyRef.current = slideKey;
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      lastTapKeyRef.current = null;
      toggleMuteWithIndicator(slideKey);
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
    if (e.touches.length !== 1 || optionsReel || soundSheetReel) return;
    if ((e.target as HTMLElement).closest('button, a, input, textarea')) {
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
      startIndex: activeSlideIndexRef.current,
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

    // At the very first reel pulling down: gentle rubber-band bounce only (NO pull-to-refresh)
    if (st.startIndex === 0 && dy > 0) {
      const rubberDy = Math.min(48, dy * 0.22);
      trackRef.current.style.transform = `translate3d(0, ${rubberDy}px, 0)`;
      return;
    }

    const clampedDy = Math.max(-vh, Math.min(vh, dy));
    trackRef.current.style.transform = `translate3d(0, ${baseOffset + clampedDy}px, 0)`;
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

    if (!st.isVerticalDrag) return;

    // Swipe up to next video (infinite continuous scrolling when multiple reels exist)
    if (dy <= -32 || (dy <= -14 && velocity <= -0.24)) {
      if (orderedReels.length >= 2 && st.startIndex >= timelineSlides.length - 1) {
        setCyclesLoaded((c) => c + 1);
      }
      goToSlide(st.startIndex + 1, true);
    } else if (dy >= 32 || (dy >= 14 && velocity >= 0.24)) {
      // Swipe down to return smoothly to previous video (like TikTok & Instagram)
      if (st.startIndex > 0) {
        goToSlide(st.startIndex - 1, true);
      } else {
        applyTrackOffset(0, true);
      }
    } else {
      applyTrackOffset(st.startIndex, true);
    }

    window.setTimeout(() => {
      suppressNextTapRef.current = false;
    }, 80);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (optionsReel || soundSheetReel) return;
    if (Math.abs(e.deltaY) < 24) return;
    const now = performance.now();
    if (now < wheelLockUntilRef.current) return;
    wheelLockUntilRef.current = now + 220;

    if (e.deltaY > 0) {
      if (orderedReels.length >= 2 && activeSlideIndex >= timelineSlides.length - 1) {
        setCyclesLoaded((c) => c + 1);
      }
      goToSlide(activeSlideIndex + 1, true);
    } else if (e.deltaY < 0 && activeSlideIndex > 0) {
      goToSlide(activeSlideIndex - 1, true);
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

      {ptrRefreshing && (
        <PullToRefreshIndicator
          pullDistance={0}
          refreshing={ptrRefreshing}
          positioning="fixed"
          topOffsetClass="top-14"
        />
      )}

      {/* TikTok-style Top Navigation Bar + Live Streams Strip */}
      <div
        onTouchStart={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-0 sm:top-4 inset-x-0 z-30 pointer-events-none"
      >
        <div className="bg-gradient-to-b from-black/80 via-black/45 to-transparent px-3 pt-3 pb-2.5 flex items-center justify-between gap-2 pointer-events-auto">
          {/* LIVE TV Pill Badge (left/start like TikTok) */}
          <button
            type="button"
            onClick={() => setShowLivesTab((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors active:scale-95 ${
              showLivesTab
                ? 'bg-rose-600 border-rose-500 text-white shadow-lg shadow-rose-600/30'
                : 'bg-black/60 border-white/20 text-white hover:bg-black/80'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
            <LiveRadioIcon className="w-3.5 h-3.5 shrink-0" />
            <span>LIVE</span>
            {liveStreams.length > 0 && (
              <span className="px-1.5 py-[1px] rounded-full bg-rose-500 text-white text-[10px] font-mono-num leading-tight">
                {liveStreams.length}
              </span>
            )}
          </button>

          {/* Center TikTok Tabs: LIVE | For You */}
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setShowLivesTab(true)}
              className={`relative py-1 text-sm font-display font-bold transition-colors ${
                showLivesTab ? 'text-white' : 'text-white/65 hover:text-white'
              }`}
            >
              {tr('البثوث المباشرة', 'LIVE')}
              {showLivesTab && (
                <span className="absolute -bottom-0.5 inset-x-1 h-0.5 rounded-full bg-white" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowLivesTab(false)}
              className={`relative py-1 text-sm font-display font-bold transition-colors ${
                !showLivesTab ? 'text-white' : 'text-white/65 hover:text-white'
              }`}
            >
              {tr('لك', 'For You')}
              {!showLivesTab && (
                <span className="absolute -bottom-0.5 inset-x-1 h-0.5 rounded-full bg-white" />
              )}
            </button>
          </div>

          {/* Go Live Action Button */}
          {onStartLive ? (
            <button
              type="button"
              onClick={onStartLive}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600/90 hover:bg-rose-600 text-white text-[11px] font-bold active:scale-95 transition-transform shadow-md"
            >
              <span>+ {tr('بث', 'Go Live')}</span>
            </button>
          ) : (
            <span className="w-12" />
          )}
        </div>

        {/* Horizontal Active Live Streams Strip right below top bar (like TikTok Live bar) */}
        {!showLivesTab && liveStreams.length > 0 && (
          <div className="px-3 pb-2 flex items-center gap-2.5 overflow-x-auto no-scrollbar pointer-events-auto">
            {liveStreams.map((live) => {
              const host = usersMap[live.hostId];
              return (
                <button
                  key={live.id}
                  type="button"
                  onClick={() => onOpenLive?.(live)}
                  className="shrink-0 flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-full bg-black/70 border border-rose-500/45 hover:border-rose-400 active:scale-95 transition-transform"
                >
                  <div className="relative p-[1.5px] rounded-full bg-gradient-to-tr from-rose-600 via-pink-500 to-amber-500">
                    <Avatar
                      src={host?.avatar}
                      name={host?.fullName || tr('مباشر', 'Live')}
                      size="xs"
                    />
                  </div>
                  <div className="text-right max-w-[92px]">
                    <p className="text-[11px] font-bold text-white truncate leading-tight">
                      {host?.fullName || tr('بث مباشر', 'Live')}
                    </p>
                    <p className="text-[9.5px] text-rose-300 font-semibold flex items-center gap-1 leading-tight">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                      <span>{formatCompactNumber(live.viewersCount || 1)} {tr('مشاهد', 'watching')}</span>
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* TikTok-style Full LIVE Discovery View when LIVE tab is selected */}
      {showLivesTab && (
        <div
          onTouchStart={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 sm:inset-y-4 z-20 bg-zinc-950 sm:rounded-2xl sm:border sm:border-zinc-800 pt-16 pb-4 px-3.5 flex flex-col overflow-y-auto overscroll-y-contain"
        >
          <div className="flex items-center justify-between mb-3 px-0.5">
            <div>
              <h3 className="text-sm font-display font-bold text-white flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                <span>{tr('البثوث المباشرة الآن', 'LIVE Now')}</span>
                <span className="text-xs font-mono-num text-zinc-400">({liveStreams.length})</span>
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                {tr('انقر على أي بث مباشر للمشاهدة والتفاعل فوراً', 'Tap any broadcast to watch & interact live')}
              </p>
            </div>
            {onStartLive && (
              <button
                type="button"
                onClick={onStartLive}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-l from-rose-600 to-pink-600 text-white text-xs font-bold shadow-lg active:scale-95 transition-transform"
              >
                {tr('ابدأ بثاً مباشراً', 'Go LIVE')}
              </button>
            )}
          </div>

          {liveStreams.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12">
              <div className="w-16 h-16 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 mb-3">
                <LiveRadioIcon className="w-8 h-8" />
              </div>
              <p className="text-sm font-display font-bold text-white">
                {tr('لا توجد بثوث مباشرة حالياً', 'No live streams right now')}
              </p>
              <p className="text-xs text-zinc-400 mt-1 max-w-xs leading-relaxed">
                {tr(
                  'كن أول من يفتح بثاً مباشراً الآن وتفاعل مع أصدقائك ومتابعيك!',
                  'Be the first to go LIVE and connect with your followers right now!'
                )}
              </p>
              {onStartLive && (
                <button
                  type="button"
                  onClick={onStartLive}
                  className="mt-4 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg active:scale-95 transition-all"
                >
                  {tr('بدء بث مباشر الآن', 'Start LIVE Now')}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 pb-6">
              {liveStreams.map((live) => {
                const host = usersMap[live.hostId];
                const coverImg = sanitizeMediaUrl(live.hostCoverImage || host?.avatar || '');
                return (
                  <button
                    key={live.id}
                    type="button"
                    onClick={() => onOpenLive?.(live)}
                    className="relative aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-rose-500/60 text-right group active:scale-[0.98] transition-transform"
                  >
                    {coverImg ? (
                      <img
                        src={coverImg}
                        alt={live.title}
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="absolute inset-0 bg-gradient-to-br from-rose-950 via-zinc-900 to-black" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/45" />

                    {/* Top LIVE + Viewers */}
                    <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-[10px] font-bold text-white shadow">
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                        LIVE
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-black/65 text-[10px] font-mono-num font-semibold text-white">
                        👁 {formatCompactNumber(live.viewersCount || 1)}
                      </span>
                    </div>

                    {/* Bottom Host & Title */}
                    <div className="absolute bottom-2.5 inset-x-2.5 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Avatar
                          src={host?.avatar}
                          name={host?.fullName || tr('مباشر', 'Live')}
                          size="xs"
                        />
                        <UserNameBadge
                          name={host?.fullName || tr('مبدع فلوستا', 'Creator')}
                          verified={host?.verified}
                          className="text-[11px] font-bold text-white truncate"
                        />
                      </div>
                      <p className="text-[11px] text-zinc-200 line-clamp-2 leading-snug">
                        {live.title || tr('بث مباشر الآن', 'Live Broadcast')}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {timelineSlides.length === 0 ? (
        <div className="h-full w-full flex flex-col items-center justify-center text-center px-6 bg-black sm:rounded-2xl sm:border sm:border-zinc-800">
          <p className="text-base font-display font-bold text-white">
            {tr('لا توجد مقاطع ريلز حالياً', 'No video reels yet')}
          </p>
          <p className="text-xs text-zinc-400 mt-1.5">
            {tr('انشر أول مقطع فيديو عبر زر الإضافة (+)', 'Post the first video reel via the (+) button')}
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
          className="relative w-full h-full overflow-hidden overscroll-none sm:rounded-2xl sm:border sm:border-zinc-800 bg-black touch-none select-none"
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
                    key={slide.slideKey}
                    style={{ transform: `translate3d(0, ${slideIdx * 100}%, 0)` }}
                    className="absolute inset-0 w-full h-full bg-gradient-to-b from-zinc-950 via-zinc-900 to-black flex flex-col justify-between overflow-hidden"
                  >
                    <div className="p-6 pt-16 flex items-center justify-between">
                      <span className="text-xs font-mono font-bold uppercase tracking-widest px-2.5 py-1 rounded-full bg-white/10 text-white/90 border border-white/20">
                        {tr('إعلان تجاري', 'Sponsored Ad')}
                      </span>
                      <span className="text-xs text-zinc-400">#FlostaAds</span>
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
              const slideKey = slide.slideKey;
              const isCurrentSlide = slideIdx === activeSlideIndex;
              const reposterAuthor = usersMap[reel.userId];
              const originalReel =
                reel.repostOf?.postId && postsById?.[reel.repostOf.postId]
                  ? postsById[reel.repostOf.postId]
                  : undefined;
              const engagementReel = originalReel || reel;
              const author = reel.repostOf
                ? usersMap[reel.repostOf.authorId] ||
                  ({
                    id: reel.repostOf.authorId,
                    username: reel.repostOf.authorUsername,
                    fullName: reel.repostOf.authorName,
                    avatar: reel.repostOf.authorAvatar || '',
                    verified: false,
                    bio: '',
                    passwordHash: '',
                    followersCount: 0,
                    followingIds: {},
                    followerIds: {},
                    points: 0,
                    coins: 0,
                    usdBalance: 0,
                    createdAt: reel.repostOf.originalCreatedAt || reel.createdAt,
                  } as FlostaUser)
                : reposterAuthor;
              const isLiked = Boolean(engagementReel.likes?.[currentUser.id]);
              const isSaved = Boolean(currentUser.savedPostIds?.[reel.id]);
              const isFollowing = Boolean(author && currentUser.followingIds?.[author.id]);
              const isFollowRequested = Boolean(author?.followRequestIds?.[currentUser.id]);
              const likesCount =
                (engagementReel.baseLikesCount || 0) +
                Object.keys(engagementReel.likes || {}).length;
              const commentsCount = Object.keys(engagementReel.comments || {}).length;
              const repostsCount = Math.max(
                engagementReel.repostsCount || 0,
                Object.keys(engagementReel.repostedBy || {}).length
              );
              const isRepostedByMe = Boolean(engagementReel.repostedBy?.[currentUser.id]);
              const shouldPreloadVideo = Math.abs(slideIdx - activeSlideIndex) <= 1;
              const reelSound = getReelSoundInfo(engagementReel);
              const hasExternalSound = Boolean(reel.soundTrack?.sourceAudioUrl);
              const rawVideoSrc = sanitizeMediaUrl(optimizeCloudinaryVideoUrl(reel.mediaUrl));
              const posterSrc = sanitizeMediaUrl(getCloudinaryVideoPosterUrl(reel.mediaUrl));
              const videoSrc =
                rawVideoSrc && !posterSrc && !rawVideoSrc.includes('#')
                  ? `${rawVideoSrc}#t=0.001`
                  : rawVideoSrc;

              return (
                <div
                  key={slideKey}
                  style={{
                    transform: `translate3d(0, ${slideIdx * 100}%, 0) translateZ(0)`,
                    willChange: 'transform',
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === 'mouse') return;
                    if (
                      (e.target as HTMLElement).closest('button, a, input, textarea')
                    ) {
                      return;
                    }
                    if (holdTimerRef.current !== null) {
                      window.clearTimeout(holdTimerRef.current);
                    }
                    pointerGestureRef.current = {
                      slideKey,
                      startX: e.clientX,
                      startY: e.clientY,
                      moved: false,
                      longPressed: false,
                    };
                    holdTimerRef.current = window.setTimeout(() => {
                      holdTimerRef.current = null;
                      const g = pointerGestureRef.current;
                      if (!g || g.slideKey !== slideKey || g.moved || swipeStateRef.current?.isVerticalDrag) {
                        return;
                      }
                      g.longPressed = true;
                      suppressNextTapRef.current = true;
                      if (tapTimerRef.current !== null) {
                        window.clearTimeout(tapTimerRef.current);
                        tapTimerRef.current = null;
                        lastTapKeyRef.current = null;
                      }
                      setHoldPausedSlideKey(slideKey);
                      const videoEl = videoRefs.current[slideKey];
                      if (videoEl) videoEl.pause();
                      if (soundAudioRef.current && activeSlideKey === slideKey) {
                        soundAudioRef.current.pause();
                      }
                    }, 220);
                  }}
                  onPointerMove={(e) => {
                    const g = pointerGestureRef.current;
                    if (!g || g.slideKey !== slideKey) return;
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
                  onClick={() => handleTap(reel, slideKey)}
                  className="absolute inset-0 w-full h-full bg-black flex items-center justify-center overflow-hidden select-none cursor-pointer"
                >
                  {/* Real Video Player rendered ONLY for active slide and immediate neighbors (Math.abs <= 1) */}
                  {posterSrc && !posterHiddenMap[slideKey] && (
                    <img
                      src={posterSrc}
                      alt=""
                      aria-hidden="true"
                      loading="eager"
                      decoding="async"
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                    />
                  )}
                  {shouldPreloadVideo ? (
                    <video
                      ref={(el) => {
                        if (el) {
                          videoRefs.current[slideKey] = el;
                        } else {
                          delete videoRefs.current[slideKey];
                        }
                      }}
                      src={videoSrc}
                      poster={posterSrc || undefined}
                      loop
                      muted={!isCurrentSlide || muted || hasExternalSound}
                      playsInline
                      preload={isCurrentSlide ? 'auto' : 'metadata'}
                      onPlaying={() => {
                        setPosterHiddenMap((prev) =>
                          prev[slideKey] ? prev : { ...prev, [slideKey]: true }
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
                      className="relative z-10 w-full h-full object-contain"
                    />
                  ) : null}

                  {/* Center Sound Toggle Badge */}
                  {soundBadge && soundBadge.slideKey === slideKey && (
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

                  {/* Pop Heart Animation on Double Tap */}
                  {heartPopKey === slideKey && (
                    <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
                      <HeartIcon filled className="w-28 h-28 animate-heart-pop" />
                    </div>
                  )}

                  {/* Side Interaction Rail (Clean, no dark circle background) */}
                  <div className="absolute left-3 bottom-20 z-20 flex flex-col items-center gap-3.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLike(engagementReel);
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
                        onOpenComments(engagementReel);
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
                        onSharePost(engagementReel);
                      }}
                      className="flex flex-col items-center gap-0.5 text-white active:scale-90 transition-transform drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
                    >
                      <div className="w-10 h-10 flex items-center justify-center">
                        <ShareIcon className="w-7 h-7" />
                      </div>
                      <span className="text-[11px] font-mono-num font-semibold">
                        {formatCompactNumber(engagementReel.sharesCount || 0)}
                      </span>
                    </button>

                    {onRepostReel && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRepostReel(engagementReel);
                        }}
                        aria-label={tr('إعادة نشر الريلز', 'Repost reel')}
                        className={`flex flex-col items-center gap-0.5 active:scale-90 transition-transform drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)] ${
                          isRepostedByMe ? 'text-emerald-400' : 'text-white'
                        }`}
                      >
                        <div className="w-10 h-10 flex items-center justify-center">
                          <RepostIcon filled={isRepostedByMe} className="w-7 h-7" />
                        </div>
                        {repostsCount > 0 && (
                          <span className="text-[11px] font-mono-num font-semibold">
                            {formatCompactNumber(repostsCount)}
                          </span>
                        )}
                      </button>
                    )}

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
                            isCurrentSlide && holdPausedSlideKey !== slideKey ? 'animate-[spin_6s_linear_infinite]' : ''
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
                    {reel.repostOf && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenProfile(reel.userId);
                        }}
                        className="mb-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30 transition-colors"
                      >
                        <RepostIcon className="w-3.5 h-3.5 shrink-0" filled />
                        <span>
                          {tr('أعاد النشر:', 'Reposted by')}{' '}
                          <span dir="ltr">@{reposterAuthor?.username || 'user'}</span>
                        </span>
                      </button>
                    )}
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
                    {reel.repostOf && reel.repostNote && (
                      <p className="text-xs sm:text-sm text-white font-medium leading-relaxed line-clamp-2 mb-1.5 emoji-native">
                        <RichMentionText
                          text={reel.repostNote}
                          users={Object.values(usersMap)}
                          onMentionClick={onOpenProfile}
                        />
                      </p>
                    )}
                    {(reel.repostOf ? reel.repostOf.originalCaption : reel.caption) && (
                      <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed line-clamp-2 mb-2 emoji-native">
                        <RichMentionText
                          text={(reel.repostOf ? reel.repostOf.originalCaption : reel.caption) || ''}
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
                  className="w-full px-4 py-3.5 rounded-xl hover:bg-rose-500/10 text-start text-sm font-bold text-rose-500 transition-colors"
                >
                  {confirmDeleteReelId === optionsReel.id
                    ? tr('تأكيد حذف الريلز نهائياً؟', 'Confirm delete reel?')
                    : tr('حذف الريلز', 'Delete Reel')}
                </button>
              )}

            {optionsReel.userId !== currentUser.id && (
              <button
                type="button"
                onClick={() => {
                  const targetReel = optionsReel;
                  setOptionsReel(null);
                  setConfirmDeleteReelId(null);
                  onOpenReport({
                    targetType: 'reel',
                    targetId: targetReel.id,
                    targetUserId: targetReel.userId,
                    previewText: targetReel.caption || tr('ريلز فلوستا', 'Flosta reel'),
                  });
                }}
                className="w-full px-4 py-3.5 rounded-xl hover:bg-rose-500/10 text-start text-sm font-semibold text-rose-500 dark:text-rose-400 transition-colors"
              >
                {tr('إبلاغ عن هذا المقطع', 'Report Reel')}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const targetReel = optionsReel;
                setOptionsReel(null);
                setConfirmDeleteReelId(null);
                onSharePost(targetReel);
              }}
              className="w-full px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-start text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              {tr('مشاركة الرابط', 'Share Link')}
            </button>

            {optionsReel.userId !== currentUser.id &&
              usersMap[optionsReel.userId] &&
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
        const usedCount = baseUniqueVideoReels.filter(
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
