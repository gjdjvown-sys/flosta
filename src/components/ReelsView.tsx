import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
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
import { sanitizeExternalHref, sanitizeMediaUrl } from '../lib/urlSafety';
import { FlostaUser, PostItem } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { BookmarkIcon, CommentIcon, HeartIcon, MoreDotsIcon, ShareIcon } from './Icons';
import { PullToRefreshIndicator, usePullToRefresh } from './PullToRefresh';
import { ReportTarget } from './ReportModal';
import { RichMentionText } from './RichMentionText';

interface ReelsViewProps {
  reels: PostItem[];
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
  onRefresh?: () => Promise<void> | void;
}

export const ReelsView: React.FC<ReelsViewProps> = ({
  reels,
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
  onRefresh,
}) => {
  const [muted, setMuted] = useState(false);
  const [activeReelId, setActiveReelId] = useState<string | null>(() => reels[0]?.id || null);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [posterHiddenMap, setPosterHiddenMap] = useState<Record<string, boolean>>({});
  const [heartPopId, setHeartPopId] = useState<string | null>(null);
  const [optionsReel, setOptionsReel] = useState<PostItem | null>(null);
  const [confirmDeleteReelId, setConfirmDeleteReelId] = useState<string | null>(null);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const tapTimerRef = useRef<number | null>(null);
  const lastTapIdRef = useRef<string | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const touchDraggedRef = useRef(false);
  const swipeGestureRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    startScrollTop: number;
    startSlideIndex: number;
  } | null>(null);
  const onRecordViewRef = useRef(onRecordView);
  onRecordViewRef.current = onRecordView;

  const { pullDistance, refreshing, isPulling } = usePullToRefresh({
    containerRef,
    enabled: Boolean(onRefresh) && !optionsReel && !confirmDeleteReelId,
    attachKey: reels.length > 0 ? 'has-reels' : 'empty-reels',
    onRefresh,
  });

  const getSlides = useCallback((): HTMLElement[] => {
    const root = containerRef.current;
    if (!root) return [];
    return Array.from(root.querySelectorAll('[data-reel-slide="true"]')) as HTMLElement[];
  }, []);

  const findClosestSlideIndex = useCallback(
    (scrollTopVal: number): number => {
      const slides = getSlides();
      if (slides.length === 0) return 0;
      let closestIdx = 0;
      let minDist = Infinity;
      for (let i = 0; i < slides.length; i += 1) {
        const dist = Math.abs(slides[i].offsetTop - scrollTopVal);
        if (dist < minDist) {
          minDist = dist;
          closestIdx = i;
        }
      }
      return closestIdx;
    },
    [getSlides]
  );

  const scrollToSlide = useCallback(
    (targetIdx: number) => {
      const root = containerRef.current;
      const slides = getSlides();
      if (!root || slides.length === 0) return;
      const clamped = Math.max(0, Math.min(slides.length - 1, targetIdx));
      root.scrollTo({
        top: slides[clamped].offsetTop,
        behavior: 'smooth',
      });
    },
    [getSlides]
  );

  // Listen for double-tap / re-tap on Reels navigation icon to return smoothly to top Reel
  useEffect(() => {
    const handleScrollTopEvent = () => {
      scrollToSlide(0);
    };
    window.addEventListener('flosta:reels-scroll-top', handleScrollTopEvent);
    return () => {
      window.removeEventListener('flosta:reels-scroll-top', handleScrollTopEvent);
    };
  }, [scrollToSlide]);

  // Keyboard ArrowUp / ArrowDown navigation for desktop & accessibility
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (optionsReel || confirmDeleteReelId) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToSlide(activeSlideIndex - 1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToSlide(activeSlideIndex + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeSlideIndex, confirmDeleteReelId, optionsReel, scrollToSlide]);

  // Keep activeReelId valid if reels list changes (e.g., deletion)
  useEffect(() => {
    if (reels.length === 0) {
      setActiveReelId(null);
      return;
    }
    if (!activeReelId || !reels.some((r) => r.id === activeReelId)) {
      setActiveReelId(reels[0].id);
    }
  }, [reels, activeReelId]);

  // Single-active-video IntersectionObserver (prevents overlapping audio across Reels)
  useEffect(() => {
    const root = containerRef.current;
    if (!root || reels.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const rid = (entry.target as HTMLElement).dataset.reelId;
          if (!rid) continue;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            setActiveReelId(rid);
            const target = reels.find((r) => r.id === rid);
            if (target) onRecordViewRef.current?.(target);
          }
        }
      },
      { root, threshold: [0.25, 0.65] }
    );

    const nodes = root.querySelectorAll('[data-reel-id]');
    nodes.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, [reels]);

  // Strictly play ONLY the visible active reel and pause + mute every other video element
  useEffect(() => {
    const refsMap = videoRefs.current;
    Object.entries(refsMap).forEach(([rid, videoEl]) => {
      if (!videoEl) return;
      if (rid !== activeReelId) {
        videoEl.pause();
        videoEl.muted = true;
        return;
      }

      videoEl.muted = muted;
      const isPausedByUser = Boolean(pausedMap[rid]);
      if (isPausedByUser) {
        videoEl.pause();
      } else {
        const playPromise = videoEl.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // Android WebView / browser autoplay policy: retry muted if unmuted autoplay was blocked
            if (!videoEl.muted) {
              videoEl.muted = true;
              setMuted(true);
              videoEl.play().catch(() => undefined);
            }
          });
        }
      }
    });
  }, [activeReelId, muted, pausedMap, reels]);

  // Pause & mute all videos on unmount or tab switch
  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
      }
      Object.values(videoRefs.current).forEach((v) => {
        if (v) {
          v.pause();
          v.muted = true;
        }
      });
    };
  }, []);

  const togglePlayPause = useCallback((reelId: string) => {
    const videoEl = videoRefs.current[reelId];
    setPausedMap((prev) => {
      const nextPaused = !Boolean(prev[reelId]);
      if (videoEl) {
        if (nextPaused) {
          videoEl.pause();
        } else {
          videoEl.play().catch(() => undefined);
        }
      }
      return { ...prev, [reelId]: nextPaused };
    });
  }, []);

  const handleTap = (reel: PostItem) => {
    if (isPulling || touchDraggedRef.current) {
      touchDraggedRef.current = false;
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
      if (reel.mediaType === 'video') {
        togglePlayPause(reel.id);
      }
    }, 230);
  };

  const creditAdminAdRevenue = () => {
    runTransaction(
      ref(db, `users/${OFFICIAL_IDS.TREASURY}/points`),
      (count) => (count || 0) + 1
    ).catch(() => undefined);
  };

  if (reels.length === 0) {
    return (
      <div
        ref={containerRef}
        className="relative h-[calc(100vh-120px)] overflow-y-auto flex flex-col items-center justify-center text-center px-6"
      >
        <PullToRefreshIndicator
          pullDistance={pullDistance}
          refreshing={refreshing}
          positioning="fixed"
          topOffsetClass="top-4"
        />
        <p className="text-base font-display font-bold text-white">لا توجد مقاطع ريلز بعد</p>
        <p className="text-xs text-zinc-400 mt-1.5">اضغط على زر الإنشاء لنشر أول مقطع ريلز بالصوت والصورة</p>
      </div>
    );
  }

  return (
    <div className="relative sm:max-w-[440px] sm:mx-auto">
      <PullToRefreshIndicator
        pullDistance={pullDistance}
        refreshing={refreshing}
        positioning="fixed"
        topOffsetClass="top-4"
      />

      {/* Smart Floating Return-Up Controls when user is below the top Reel */}
      {activeSlideIndex > 0 && (
        <div className="absolute top-4 right-4 z-30 flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              scrollToSlide(activeSlideIndex - 1);
            }}
            aria-label="الرجوع للريلز السابق"
            className="px-2.5 py-1.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-[11px] font-bold text-white flex items-center gap-1 shadow-lg transition-all active:scale-95"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="w-3.5 h-3.5 text-sky-400">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
            </svg>
            <span>السابق</span>
          </button>

          {activeSlideIndex >= 2 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                scrollToSlide(0);
              }}
              aria-label="العودة لأول ريلز في الأعلى"
              className="px-2.5 py-1.5 rounded-full bg-[#0095F6]/85 hover:bg-[#0095F6] backdrop-blur-md border border-sky-300/30 text-[11px] font-bold text-white flex items-center gap-1 shadow-lg transition-all active:scale-95"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="w-3.5 h-3.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 18l7-7 7 7M5 11l7-7 7 7" />
              </svg>
              <span>الأعلى</span>
            </button>
          )}
        </div>
      )}

      <div
        ref={containerRef}
        onScroll={(e) => {
          const idx = findClosestSlideIndex(e.currentTarget.scrollTop);
          setActiveSlideIndex((prev) => (prev === idx ? prev : idx));
        }}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          const t = e.touches[0];
          const root = containerRef.current;
          if (!root) return;
          swipeGestureRef.current = {
            startX: t.clientX,
            startY: t.clientY,
            startTime: performance.now(),
            startScrollTop: root.scrollTop,
            startSlideIndex: findClosestSlideIndex(root.scrollTop),
          };
        }}
        onTouchEnd={(e) => {
          const gesture = swipeGestureRef.current;
          swipeGestureRef.current = null;
          if (!gesture || e.changedTouches.length === 0) return;

          const t = e.changedTouches[0];
          const dx = t.clientX - gesture.startX;
          const dy = t.clientY - gesture.startY;
          if (Math.abs(dx) > Math.abs(dy)) return;

          // At top Reel pulling downward -> Pull-to-Refresh handles it
          if (gesture.startScrollTop <= 2 && dy > 0) return;

          const dt = Math.max(16, performance.now() - gesture.startTime);
          const velocity = Math.abs(dy) / dt;
          const slides = getSlides();
          if (slides.length === 0) return;

          if ((dy >= 28 || (dy >= 16 && velocity >= 0.22)) && gesture.startSlideIndex > 0) {
            window.requestAnimationFrame(() => {
              scrollToSlide(gesture.startSlideIndex - 1);
            });
          } else if (
            (dy <= -28 || (dy <= -16 && velocity >= 0.22)) &&
            gesture.startSlideIndex < slides.length - 1
          ) {
            window.requestAnimationFrame(() => {
              scrollToSlide(gesture.startSlideIndex + 1);
            });
          }
        }}
        className="h-[calc(100vh-116px)] sm:h-[calc(100vh-32px)] overflow-y-scroll snap-y snap-mandatory no-scrollbar sm:rounded-2xl sm:border sm:border-zinc-800 bg-black"
      >
      {reels.map((reel, index) => {
        const author = usersMap[reel.userId];
        const isLiked = Boolean(reel.likes?.[currentUser.id]);
        const isSaved = Boolean(currentUser.savedPostIds?.[reel.id]);
        const isFollowing = Boolean(currentUser.followingIds?.[reel.userId]);
        const likesCount = (reel.baseLikesCount || 0) + Object.keys(reel.likes || {}).length;
        const commentsCount = Object.keys(reel.comments || {}).length;
        const shouldShowAdAfter = (index + 1) % REELS_AD_INTERVAL === 0;
        const isPaused = Boolean(pausedMap[reel.id]);
        const videoSrc = sanitizeMediaUrl(optimizeCloudinaryVideoUrl(reel.mediaUrl));
        const posterSrc = sanitizeMediaUrl(getCloudinaryVideoPosterUrl(reel.mediaUrl));

        return (
          <React.Fragment key={reel.id}>
            <div
              key={reel.id}
              data-reel-id={reel.id}
              data-reel-slide="true"
              onTouchStart={(e) => {
                if (e.touches.length === 1) {
                  touchStartPosRef.current = {
                    x: e.touches[0].clientX,
                    y: e.touches[0].clientY,
                  };
                  touchDraggedRef.current = false;
                }
              }}
              onTouchMove={(e) => {
                if (!touchStartPosRef.current || e.touches.length !== 1) return;
                const dx = Math.abs(e.touches[0].clientX - touchStartPosRef.current.x);
                const dy = Math.abs(e.touches[0].clientY - touchStartPosRef.current.y);
                if (dx > 8 || dy > 8) {
                  touchDraggedRef.current = true;
                }
              }}
              onClick={() => handleTap(reel)}
              className="relative w-full h-full snap-start snap-always bg-black flex items-center justify-center overflow-hidden select-none cursor-pointer"
            >
              {reel.mediaType === 'video' ? (
                <>
                  {/* Thumbnail backdrop while buffering (hides Android WebView gray play placeholder) */}
                  {posterSrc && !posterHiddenMap[reel.id] && (
                    <img
                      src={posterSrc}
                      alt=""
                      aria-hidden="true"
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
                    muted={reel.id !== activeReelId || muted}
                    playsInline
                    preload="metadata"
                    onPlaying={() => {
                      setPosterHiddenMap((prev) =>
                        prev[reel.id] ? prev : { ...prev, [reel.id]: true }
                      );
                      if (reel.id === activeReelId) {
                        onRecordViewRef.current?.(reel);
                      }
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
                  className="w-full h-full object-cover"
                />
              )}

              {/* Subtle center Play icon when user paused the video */}
              {reel.mediaType === 'video' && isPaused && (
                <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                  <div className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-md border border-white/20 flex items-center justify-center shadow-2xl">
                    <svg viewBox="0 0 24 24" fill="currentColor" className="w-8 h-8 text-white translate-x-0.5">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </div>
                </div>
              )}

              {heartPopId === reel.id && (
                <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
                  <HeartIcon filled className="w-28 h-28 animate-heart-pop" />
                </div>
              )}

              {/* Independent Top-Left Controls: Pause/Play + Mute/Unmute */}
              {reel.mediaType === 'video' && (
                <div className="absolute top-4 left-4 z-20 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePlayPause(reel.id);
                    }}
                    aria-label={isPaused ? 'تشغيل الفيديو' : 'إيقاف الفيديو مؤقتاً'}
                    className="w-9 h-9 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white flex items-center justify-center"
                  >
                    {isPaused ? (
                      <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 translate-x-0.5">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                        <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
                      </svg>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMuted((m) => !m);
                    }}
                    className="px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs text-white flex items-center gap-1.5"
                  >
                    {muted ? (
                      <>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5 text-rose-400">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" />
                        </svg>
                        <span>تشغيل الصوت</span>
                      </>
                    ) : (
                      <>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5 text-emerald-400">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 010 7.07M19.07 4.93a10 10 0 010 14.14" />
                        </svg>
                        <span>كتم الصوت</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Right-side interaction rail (RTL left side) */}
              <div className="absolute left-3 bottom-20 z-20 flex flex-col items-center gap-4">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleLike(reel);
                  }}
                  className="flex flex-col items-center gap-1 text-white"
                >
                  <div className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center">
                    <HeartIcon filled={isLiked} className="w-6 h-6" />
                  </div>
                  <span className="text-[11px] font-mono-num">{formatCompactNumber(likesCount)}</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenComments(reel);
                  }}
                  className="flex flex-col items-center gap-1 text-white"
                >
                  <div className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center">
                    <CommentIcon className="w-6 h-6" />
                  </div>
                  <span className="text-[11px] font-mono-num">{formatCompactNumber(commentsCount)}</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSharePost(reel);
                  }}
                  className="flex flex-col items-center gap-1 text-white"
                >
                  <div className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center">
                    <ShareIcon className="w-6 h-6" />
                  </div>
                  <span className="text-[11px] font-mono-num">{formatCompactNumber(reel.sharesCount || 0)}</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSave(reel.id);
                  }}
                  className="flex flex-col items-center gap-1 text-white"
                >
                  <div className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center">
                    <BookmarkIcon filled={isSaved} className="w-6 h-6" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOptionsReel(reel);
                  }}
                  aria-label="خيارات الريلز"
                  className="flex flex-col items-center gap-1 text-white"
                >
                  <div className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center">
                    <MoreDotsIcon className="w-5 h-5" />
                  </div>
                </button>
              </div>

              {/* Bottom Author & Caption Scrim */}
              <div className="absolute inset-x-0 bottom-0 z-20 p-4 pl-16 pt-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
                <div className="flex items-center gap-2.5 mb-2">
                  <Avatar
                    src={author?.avatar}
                    name={author?.fullName || 'فلوستا'}
                    size="sm"
                    onClick={() => author && onOpenProfile(author.id)}
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (author) onOpenProfile(author.id);
                    }}
                    className="text-sm font-bold text-white"
                  >
                    <UserNameBadge name={author?.fullName || 'مبدع فلوستا'} verified={author?.verified} />
                  </button>
                  {author && author.id !== currentUser.id && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFollow(author.id);
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                        isFollowing
                          ? 'border-white/30 bg-white/10 text-white'
                          : 'border-white bg-white text-black'
                      }`}
                    >
                      {isFollowing ? 'تتابعه' : 'متابعة'}
                    </button>
                  )}
                </div>
                {reel.caption && (
                  <p className="text-xs sm:text-sm text-zinc-100 leading-relaxed line-clamp-2">
                    <RichMentionText
                      text={reel.caption}
                      users={Object.values(usersMap)}
                      onMentionClick={onOpenProfile}
                    />
                  </p>
                )}
              </div>
            </div>

            {/* Full-Screen Sponsored In-Feed Reel Ad after every 3 Reels */}
            {shouldShowAdAfter && (
              <div
                data-reel-slide="true"
                className="relative w-full h-full snap-start snap-always bg-gradient-to-b from-slate-950 via-[#091b33] to-black flex flex-col justify-between overflow-hidden"
              >
                <div className="absolute inset-0 pointer-events-none">
                  <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#0095F6]/20 blur-3xl" />
                  <div className="absolute bottom-24 -left-20 w-72 h-72 rounded-full bg-fuchsia-600/20 blur-3xl" />
                </div>

                <div className="relative z-10 p-4 flex items-center justify-between">
                  <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[11px] font-bold text-white">
                    مموّل
                  </span>
                  <span className="text-[11px] text-zinc-400">إعلان فلوستا المدمج</span>
                </div>

                <div className="relative z-10 px-6 text-center space-y-4">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-tr from-[#0095F6] via-fuchsia-500 to-amber-500 flex items-center justify-center shadow-2xl">
                    <span className="text-2xl font-display font-extrabold text-white">F</span>
                  </div>
                  <h3 className="text-xl font-display font-extrabold text-white leading-snug">
                    اكتشف عروض وخدمات شركاء فلوستا الحصرية
                  </h3>
                  <p className="text-xs text-zinc-300 leading-relaxed max-w-xs mx-auto">
                    محتوى إعلاني برعاية شركاء المنصة — تصفح العروض المباشرة الآن واستمر في مشاهدة الريلز.
                  </p>
                </div>

                <div className="relative z-10 p-5 pt-16 bg-gradient-to-t from-black via-black/80 to-transparent space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-zinc-900 border border-white/20 flex items-center justify-center text-xs font-bold text-sky-400">
                      Ad
                    </div>
                    <div>
                      <p className="text-xs font-bold text-white">شركاء فلوستا</p>
                      <p className="text-[11px] text-zinc-400">مموّل</p>
                    </div>
                  </div>

                  <a
                    href={sanitizeExternalHref(AD_DIRECT_URL) || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={creditAdminAdRevenue}
                    className="w-full h-12 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-xl transition-colors"
                  >
                    <span>اكتشف المزيد</span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="w-4 h-4">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7 17L17 7M7 7h10v10" />
                    </svg>
                  </a>

                  <p className="text-[10px] text-center text-zinc-500">
                    اسحب للأعلى لمتابعة مقاطع الريلز التالية
                  </p>
                </div>
              </div>
            )}
          </React.Fragment>
        );
      })}
      </div>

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
            className="w-full sm:max-w-sm bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-1.5"
          >
            <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto mb-2 sm:hidden" />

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
                  className={`w-full px-4 py-3.5 rounded-xl text-right text-sm font-semibold transition-colors ${
                    confirmDeleteReelId === optionsReel.id
                      ? 'bg-rose-600 text-white'
                      : 'hover:bg-rose-500/10 text-rose-400'
                  }`}
                >
                  {confirmDeleteReelId === optionsReel.id
                    ? 'اضغط مرة أخرى لتأكيد حذف الريلز نهائياً'
                    : 'حذف الريلز'}
                </button>
              )}

            {optionsReel.userId !== currentUser.id && (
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
                className="w-full px-4 py-3.5 rounded-xl hover:bg-amber-500/10 text-right text-sm font-semibold text-amber-400 transition-colors"
              >
                الإبلاغ عن الريلز
              </button>
            )}

            {usersMap[optionsReel.userId] &&
              optionsReel.userId !== currentUser.id &&
              !usersMap[optionsReel.userId].isOfficial && (
                <button
                  type="button"
                  onClick={() => {
                    const targetUid = optionsReel.userId;
                    setOptionsReel(null);
                    setConfirmDeleteReelId(null);
                    onBlockUser(targetUid);
                  }}
                  className="w-full px-4 py-3.5 rounded-xl hover:bg-rose-500/10 text-right text-sm font-semibold text-rose-400 transition-colors"
                >
                  حظر المستخدم
                </button>
              )}

            <button
              type="button"
              onClick={() => {
                setOptionsReel(null);
                setConfirmDeleteReelId(null);
              }}
              className="w-full px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-right text-sm text-zinc-400 transition-colors"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
