import React, { useEffect, useRef, useState } from 'react';
import { AD_DIRECT_URL, REELS_AD_INTERVAL } from '../lib/constants';
import { db, formatCompactNumber, isPrimaryAdminUser, OFFICIAL_IDS, ref, runTransaction } from '../lib/firebase';
import { sanitizeExternalHref, sanitizeMediaUrl } from '../lib/urlSafety';
import { FlostaUser, PostItem } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { BookmarkIcon, CommentIcon, EyeIcon, HeartIcon, MoreDotsIcon, ShareIcon } from './Icons';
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
}) => {
  const [muted, setMuted] = useState(false);
  const [heartPopId, setHeartPopId] = useState<string | null>(null);
  const [optionsReel, setOptionsReel] = useState<PostItem | null>(null);
  const [confirmDeleteReelId, setConfirmDeleteReelId] = useState<string | null>(null);
  const lastTapRef = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = containerRef.current;
    if (!root || !onRecordView || reels.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.55) {
            const rid = (entry.target as HTMLElement).dataset.reelId;
            if (!rid) continue;
            const target = reels.find((r) => r.id === rid);
            if (target) onRecordView(target);
          }
        }
      },
      { root, threshold: 0.6 }
    );

    const nodes = root.querySelectorAll('[data-reel-id]');
    nodes.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, [reels, onRecordView]);

  const handleTap = (reel: PostItem) => {
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      if (!reel.likes?.[currentUser.id]) {
        onToggleLike(reel);
      }
      setHeartPopId(reel.id);
      window.setTimeout(() => setHeartPopId(null), 820);
    }
    lastTapRef.current = now;
  };

  const creditAdminAdRevenue = () => {
    // All in-feed Reels ad earnings go exclusively to @flosta (0 points for viewer)
    runTransaction(
      ref(db, `users/${OFFICIAL_IDS.TREASURY}/points`),
      (count) => (count || 0) + 1
    ).catch(() => undefined);
  };

  if (reels.length === 0) {
    return (
      <div className="h-[calc(100vh-120px)] flex flex-col items-center justify-center text-center px-6">
        <p className="text-base font-display font-bold text-white">لا توجد مقاطع ريلز بعد</p>
        <p className="text-xs text-zinc-400 mt-1.5">اضغط على زر الإنشاء لنشر أول مقطع ريلز بالصوت والصورة</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="h-[calc(100vh-116px)] sm:h-[calc(100vh-32px)] overflow-y-scroll snap-y snap-mandatory no-scrollbar sm:max-w-[440px] sm:mx-auto sm:rounded-2xl sm:border sm:border-zinc-800 bg-black"
    >
      {reels.map((reel, index) => {
        const author = usersMap[reel.userId];
        const isLiked = Boolean(reel.likes?.[currentUser.id]);
        const isSaved = Boolean(currentUser.savedPostIds?.[reel.id]);
        const isFollowing = Boolean(currentUser.followingIds?.[reel.userId]);
        const likesCount = Object.keys(reel.likes || {}).length;
        const commentsCount = Object.keys(reel.comments || {}).length;
        const viewsCount = Math.max(reel.viewsCount || 0, Object.keys(reel.viewedBy || {}).length);
        const shouldShowAdAfter = (index + 1) % REELS_AD_INTERVAL === 0;

        return (
          <React.Fragment key={reel.id}>
            <div
              data-reel-id={reel.id}
              onClick={() => handleTap(reel)}
              className="relative w-full h-full snap-start snap-always bg-black flex items-center justify-center overflow-hidden"
            >
              {reel.mediaType === 'video' ? (
                <video
                  src={sanitizeMediaUrl(reel.mediaUrl)}
                  autoPlay
                  loop
                  muted={muted}
                  playsInline
                  onPlay={() => onRecordView?.(reel)}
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
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  src={sanitizeMediaUrl(reel.mediaUrl)}
                  alt={reel.caption}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              )}

              {heartPopId === reel.id && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <HeartIcon filled className="w-28 h-28 animate-heart-pop" />
                </div>
              )}

              {/* Video Views Badge (Top Right RTL) */}
              <div className="absolute top-4 right-4 z-20 px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center gap-1.5 text-xs text-white pointer-events-none">
                <EyeIcon className="w-4 h-4 text-sky-400" />
                <span className="font-mono-num font-semibold">{formatCompactNumber(viewsCount)}</span>
                <span className="text-white/80">مشاهدة</span>
              </div>

              {reel.mediaType === 'video' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMuted((m) => !m);
                  }}
                  className="absolute top-4 left-4 z-20 px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs text-white"
                >
                  {muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                </button>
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
                  <span className="text-[11px] font-mono-num">{likesCount}</span>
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
                  <span className="text-[11px] font-mono-num">{commentsCount}</span>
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
                  <span className="text-[11px] font-mono-num">{reel.sharesCount || 0}</span>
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
              <div className="absolute inset-x-0 bottom-0 p-4 pl-16 pt-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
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
              <div className="relative w-full h-full snap-start snap-always bg-gradient-to-b from-slate-950 via-[#091b33] to-black flex flex-col justify-between overflow-hidden">
                {/* Ambient visual backdrop */}
                <div className="absolute inset-0 pointer-events-none">
                  <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#0095F6]/20 blur-3xl" />
                  <div className="absolute bottom-24 -left-20 w-72 h-72 rounded-full bg-fuchsia-600/20 blur-3xl" />
                </div>

                {/* Top Sponsored Badge */}
                <div className="relative z-10 p-4 flex items-center justify-between">
                  <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[11px] font-bold text-white">
                    مموّل
                  </span>
                  <span className="text-[11px] text-zinc-400">إعلان فلوستا المدمج</span>
                </div>

                {/* Center Branded Promo Card */}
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

                {/* Bottom Ad Scrim & Discover More CTA */}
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
