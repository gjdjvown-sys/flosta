import React, { useEffect, useRef, useState } from 'react';
import { getCloudinaryVideoPosterUrl, optimizeCloudinaryVideoUrl } from '../lib/cloudinary';
import { formatCompactNumber, isPrimaryAdminUser } from '../lib/firebase';
import { useAppPreferences } from '../lib/preferences';
import { sanitizeMediaUrl } from '../lib/urlSafety';
import { FlostaUser, PostItem } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import {
  BookmarkIcon,
  CommentIcon,
  EyeIcon,
  HeartIcon,
  LockIcon,
  MoreDotsIcon,
  RepostIcon,
  ShareIcon,
} from './Icons';
import { RichMentionText } from './RichMentionText';

const FEED_VIDEO_PLAY_EVENT = 'flosta:post-video-play';
const PAUSE_FEED_VIDEOS_EVENT = 'flosta:pause-feed-videos';

interface PostCardProps {
  post: PostItem;
  author?: FlostaUser;
  originalPost?: PostItem;
  originalAuthor?: FlostaUser;
  users: FlostaUser[];
  currentUser: FlostaUser;
  hasStory: boolean;
  isSaved: boolean;
  onToggleLike: (post: PostItem) => void;
  onOpenComments: (post: PostItem) => void;
  onSharePost: (post: PostItem) => void;
  onToggleSave: (postId: string) => void;
  onReportPost: (post: PostItem) => void;
  onBlockUser: (targetUserId: string) => void;
  onOpenStory: (userId: string) => void;
  onOpenProfile: (userId: string) => void;
  onOpenReels?: (post: PostItem) => void;
  onDeletePost?: (post: PostItem) => void;
  onRecordView?: (post: PostItem) => void;
  onRepostPost?: (post: PostItem) => void;
}

export const PostCard: React.FC<PostCardProps> = React.memo(({
  post,
  author,
  originalPost,
  originalAuthor,
  users,
  currentUser,
  hasStory,
  isSaved,
  onToggleLike,
  onOpenComments,
  onSharePost,
  onToggleSave,
  onReportPost,
  onBlockUser,
  onOpenStory,
  onOpenProfile,
  onOpenReels,
  onDeletePost,
  onRecordView,
  onRepostPost,
}) => {
  const { tr } = useAppPreferences();
  const [showHeartAnim, setShowHeartAnim] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const userPausedRef = useRef(false);
  const isRepost = Boolean(post.repostOf);
  const displayAuthor: FlostaUser | undefined = isRepost
    ? originalAuthor ||
      (post.repostOf
        ? ({
            id: post.repostOf.authorId,
            username: post.repostOf.authorUsername,
            fullName: post.repostOf.authorName,
            avatar: post.repostOf.authorAvatar || '',
            verified: false,
            bio: '',
            passwordHash: '',
            followersCount: 0,
            followingIds: {},
            followerIds: {},
            points: 0,
            coins: 0,
            usdBalance: 0,
            createdAt: post.repostOf.originalCreatedAt || post.createdAt,
          } as FlostaUser)
        : undefined)
    : author;
  const engagementPost = isRepost && originalPost ? originalPost : post;
  const canDelete = Boolean(
    onDeletePost &&
      (post.userId === currentUser.id || isPrimaryAdminUser(currentUser))
  );

  const likesCount =
    (engagementPost.baseLikesCount || 0) + Object.keys(engagementPost.likes || {}).length;
  const commentsCount = Object.keys(engagementPost.comments || {}).length;
  const viewsCount = Math.max(
    engagementPost.viewsCount || 0,
    Object.keys(engagementPost.viewedBy || {}).length
  );
  const repostsCount = Math.max(
    engagementPost.repostsCount || 0,
    Object.keys(engagementPost.repostedBy || {}).length
  );
  const isLiked = Boolean(engagementPost.likes?.[currentUser.id]);
  const isRepostedByMe = Boolean(engagementPost.repostedBy?.[currentUser.id]);

  // Enforce strictly ONE playing video across the entire feed at any moment
  useEffect(() => {
    if (post.mediaType !== 'video') return;
    const vid = videoRef.current;
    if (!vid) return;

    const pauseSelf = () => {
      if (!vid.paused) vid.pause();
    };

    const handleOtherPlay = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string; el?: HTMLVideoElement | null }>).detail;
      if (detail?.id !== post.id || (detail?.el && detail.el !== vid)) {
        pauseSelf();
      }
    };

    const handlePauseAll = () => {
      pauseSelf();
    };

    window.addEventListener(FEED_VIDEO_PLAY_EVENT, handleOtherPlay);
    window.addEventListener(PAUSE_FEED_VIDEOS_EVENT, handlePauseAll);

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.45) {
            pauseSelf();
          } else if (entry.intersectionRatio >= 0.7 && !userPausedRef.current) {
            window.dispatchEvent(
              new CustomEvent(FEED_VIDEO_PLAY_EVENT, { detail: { id: post.id, el: vid } })
            );
            vid.muted = true;
            setIsMuted(true);
            vid.play().catch(() => undefined);
          }
        }
      },
      { threshold: [0.2, 0.45, 0.7] }
    );
    observer.observe(vid);

    return () => {
      observer.disconnect();
      window.removeEventListener(FEED_VIDEO_PLAY_EVENT, handleOtherPlay);
      window.removeEventListener(PAUSE_FEED_VIDEOS_EVENT, handlePauseAll);
      pauseSelf();
    };
  }, [post.id, post.mediaType]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  const startSingleVideoPlayback = (preferUnmuted = false) => {
    const vid = videoRef.current;
    if (!vid) return;
    userPausedRef.current = false;

    // Pause every other video element in the feed immediately before playing
    document.querySelectorAll('video[data-post-video="true"]').forEach((node) => {
      if (node !== vid && node instanceof HTMLVideoElement && !node.paused) {
        node.pause();
      }
    });
    window.dispatchEvent(
      new CustomEvent(FEED_VIDEO_PLAY_EVENT, { detail: { id: post.id, el: vid } })
    );

    if (preferUnmuted) {
      vid.muted = false;
      setIsMuted(false);
    }
    vid.play().catch(() => {
      vid.muted = true;
      setIsMuted(true);
      vid.play().catch(() => undefined);
    });
  };

  const handleTogglePlayButton = (e: React.MouseEvent) => {
    e.stopPropagation();
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      startSingleVideoPlayback(true);
    } else {
      userPausedRef.current = true;
      vid.pause();
    }
  };

  const handleToggleMuteButton = (e: React.MouseEvent) => {
    e.stopPropagation();
    const vid = videoRef.current;
    if (!vid) return;
    const nextMuted = !isMuted;
    vid.muted = nextMuted;
    setIsMuted(nextMuted);
    if (vid.paused) {
      startSingleVideoPlayback(!nextMuted);
    }
  };

  const handleMediaTap = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, a')) return;
    const now = Date.now();
    if (now - lastTapRef.current < 270) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (!isLiked) {
        onToggleLike(engagementPost);
      }
      setShowHeartAnim(true);
      window.setTimeout(() => setShowHeartAnim(false), 820);
      lastTapRef.current = 0;
      return;
    }

    lastTapRef.current = now;
    if (onOpenReels) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
        }
        onOpenReels(post);
      }, 270);
    }
  };

  const timeLabel = (() => {
    const mins = Math.max(1, Math.floor((Date.now() - post.createdAt) / 60000));
    if (mins < 60) return tr(`منذ ${mins} دقيقة`, `${mins}m ago`);
    const hours = Math.floor(mins / 60);
    if (hours < 24) return tr(`منذ ${hours} ساعة`, `${hours}h ago`);
    return tr(`منذ ${Math.floor(hours / 24)} يوم`, `${Math.floor(hours / 24)}d ago`);
  })();

  return (
    <article className="border-b border-zinc-200 dark:border-zinc-900 pb-5 mb-2 cv-auto-post">
      {post.repostOf && (
        <div className="px-3.5 pt-2.5 pb-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
          <RepostIcon className="w-3.5 h-3.5 shrink-0" filled />
          <button
            type="button"
            onClick={() => author && onOpenProfile(author.id)}
            className="hover:underline truncate"
          >
            {tr('أعاد النشر:', 'Reposted by')}{' '}
            <span dir="ltr">@{author?.username || 'user'}</span>
          </button>
        </div>
      )}

      {/* Header (always displays Original Author on reposts) */}
      <div className="flex items-center justify-between px-3 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar
            src={displayAuthor?.avatar}
            name={displayAuthor?.fullName || tr('فلوستا', 'Flosta')}
            size="sm"
            hasStory={hasStory}
            onClick={() =>
              hasStory && displayAuthor
                ? onOpenStory(displayAuthor.id)
                : displayAuthor && onOpenProfile(displayAuthor.id)
            }
          />
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => displayAuthor && onOpenProfile(displayAuthor.id)}
              className="text-sm font-semibold text-zinc-900 dark:text-white hover:opacity-80 flex items-center gap-1"
            >
              <UserNameBadge
                name={displayAuthor?.fullName || tr('مستخدم فلوستا', 'Flosta User')}
                verified={displayAuthor?.verified}
              />
              {displayAuthor?.isPrivate && (
                <LockIcon className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
              )}
            </button>
            <p className="text-[11px] text-zinc-500">
              <span dir="ltr">@{displayAuthor?.username || 'user'}</span>
              <span aria-hidden="true"> · </span>
              <span>{timeLabel}</span>
            </p>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setMenuOpen((v) => !v);
              setConfirmDelete(false);
            }}
            aria-label={tr('خيارات المنشور', 'Post options')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-full transition-colors"
          >
            <MoreDotsIcon className="w-5 h-5" />
          </button>

          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmDelete(false);
                }}
              />
              <div className="absolute left-0 top-10 z-30 w-52 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-2xl overflow-hidden py-1">
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!confirmDelete) {
                        setConfirmDelete(true);
                        return;
                      }
                      setMenuOpen(false);
                      setConfirmDelete(false);
                      onDeletePost?.(post);
                    }}
                    className={`w-full px-4 py-2.5 text-start text-xs font-semibold transition-colors ${
                      confirmDelete
                        ? 'bg-rose-600 text-white'
                        : 'text-rose-500 dark:text-rose-400 hover:bg-rose-500/10'
                    }`}
                  >
                    {confirmDelete ? tr('اضغط مجدداً لتأكيد الحذف', 'Tap again to confirm delete') : tr('حذف المنشور', 'Delete Post')}
                  </button>
                )}
                {post.userId !== currentUser.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(false);
                      onReportPost(post);
                    }}
                    className="w-full px-4 py-2.5 text-start text-xs font-medium text-amber-600 dark:text-amber-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
                  >
                    {tr('الإبلاغ عن المنشور', 'Report Post')}
                  </button>
                )}
                {author && author.id !== currentUser.id && !author.isOfficial && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(false);
                      onBlockUser(author.id);
                    }}
                    className="w-full px-4 py-2.5 text-start text-xs font-medium text-rose-500 dark:text-rose-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
                  >
                    {tr('حظر المستخدم', 'Block User')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirmDelete(false);
                  }}
                  className="w-full px-4 py-2.5 text-start text-xs text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
                >
                  {tr('إلغاء', 'Cancel')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {post.repostOf && post.repostNote && (
        <div className="px-3.5 pb-2.5 text-sm text-zinc-900 dark:text-zinc-100 leading-relaxed emoji-native">
          <RichMentionText
            text={post.repostNote}
            users={users}
            onMentionClick={onOpenProfile}
          />
        </div>
      )}

      {/* Media (Single tap opens Reels, Double tap likes) */}
      <div
        onClick={handleMediaTap}
        className="relative w-full bg-zinc-100 dark:bg-zinc-950 overflow-hidden cursor-pointer select-none sm:rounded-xl sm:border sm:border-zinc-200 dark:sm:border-zinc-900"
      >
        {post.mediaType === 'ai_reel' && post.aiReel ? (
          <div
            className="w-full aspect-[4/5] max-h-[520px] p-6 flex flex-col justify-between text-white text-start"
            style={{ background: post.aiReel.gradient }}
          >
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-1 rounded-lg bg-black/35 backdrop-blur-md text-[11px] font-bold">
                {tr(post.aiReel.categoryAr, post.aiReel.categoryEn)} · AI
              </span>
              <span className="text-3xl">{post.aiReel.emoji}</span>
            </div>
            <div className="space-y-3 my-auto">
              <div className="rounded-2xl bg-black/30 backdrop-blur-md border border-white/15 p-3.5">
                {post.aiReel.speakerA && (
                  <p className="text-[11px] font-bold text-amber-300 mb-1">{post.aiReel.speakerA}</p>
                )}
                <p className="text-base font-bold leading-relaxed">{post.aiReel.lineA}</p>
              </div>
              {post.aiReel.lineB && (
                <div className="rounded-2xl bg-black/30 backdrop-blur-md border border-white/15 p-3.5">
                  {post.aiReel.speakerB && (
                    <p className="text-[11px] font-bold text-sky-300 mb-1">{post.aiReel.speakerB}</p>
                  )}
                  <p className="text-base font-bold leading-relaxed">{post.aiReel.lineB}</p>
                </div>
              )}
            </div>
            <p className="text-sm font-extrabold text-amber-200 drop-shadow">
              {post.aiReel.punchline}
            </p>
          </div>
        ) : post.mediaType === 'video' ? (
          (() => {
            const rawVideoSrc = sanitizeMediaUrl(optimizeCloudinaryVideoUrl(post.mediaUrl));
            const posterSrc = sanitizeMediaUrl(getCloudinaryVideoPosterUrl(post.mediaUrl));
            const videoSrc =
              rawVideoSrc && !posterSrc && !rawVideoSrc.includes('#')
                ? `${rawVideoSrc}#t=0.001`
                : rawVideoSrc;
            return (
              <>
                <video
                  ref={videoRef}
                  data-post-video="true"
                  src={videoSrc}
                  poster={posterSrc || undefined}
                  loop
                  muted={isMuted}
                  playsInline
                  preload={isPlaying ? 'auto' : 'metadata'}
                  onPlay={() => {
                    setIsPlaying(true);
                    document.querySelectorAll('video[data-post-video="true"]').forEach((node) => {
                      if (node !== videoRef.current && node instanceof HTMLVideoElement && !node.paused) {
                        node.pause();
                      }
                    });
                    window.dispatchEvent(
                      new CustomEvent(FEED_VIDEO_PLAY_EVENT, {
                        detail: { id: post.id, el: videoRef.current },
                      })
                    );
                    onRecordView?.(engagementPost);
                  }}
                  onPause={() => setIsPlaying(false)}
                  className="w-full max-h-[560px] object-contain bg-black"
                />
            <div className="absolute top-3 right-3 z-10 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md border border-white/15 flex items-center gap-1.5 text-[11px] font-semibold text-white pointer-events-none">
              <EyeIcon className="w-3.5 h-3.5 text-sky-400" />
              <span className="font-mono-num">{formatCompactNumber(viewsCount)}</span>
              <span>مشاهدة</span>
            </div>

            {/* Single-video Play/Pause & Mute Controls */}
            <button
              type="button"
              onClick={handleTogglePlayButton}
              aria-label={isPlaying ? 'إيقاف الفيديو' : 'تشغيل الفيديو'}
              className="absolute bottom-3 left-3 z-20 w-9 h-9 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/15 flex items-center justify-center text-white transition-colors"
            >
              {isPlaying ? (
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                  <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 ml-0.5">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleMuteButton}
              aria-label={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
              className="absolute bottom-3 right-3 z-20 w-9 h-9 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/15 flex items-center justify-center text-white transition-colors"
            >
              {isMuted ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="w-4 h-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="w-4 h-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 010 7.07M19.07 4.93a10 10 0 010 14.14" />
                </svg>
              )}
            </button>
              </>
            );
          })()
        ) : (
          <img
            src={sanitizeMediaUrl(post.mediaUrl)}
            alt={post.caption || 'منشور فلوستا'}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full max-h-[560px] object-cover"
          />
        )}

        {showHeartAnim && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <HeartIcon filled className="w-24 h-24 animate-heart-pop drop-shadow-2xl" />
          </div>
        )}
      </div>

      {/* Action Bar */}
      <div className="px-3 pt-2.5 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleLike(engagementPost)}
            aria-label={tr('إعجاب', 'Like')}
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-zinc-900 dark:text-zinc-100 hover:opacity-75 transition-transform active:scale-90"
          >
            <HeartIcon filled={isLiked} className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={() => onOpenComments(engagementPost)}
            aria-label={tr('التعليقات', 'Comments')}
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-zinc-900 dark:text-zinc-100 hover:opacity-75 transition-transform active:scale-90"
          >
            <CommentIcon className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={() => onSharePost(engagementPost)}
            aria-label={tr('مشاركة', 'Share')}
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-zinc-900 dark:text-zinc-100 hover:opacity-75 transition-transform active:scale-90"
          >
            <ShareIcon className="w-6 h-6" />
          </button>
          {onRepostPost && (
            <button
              type="button"
              onClick={() => onRepostPost(engagementPost)}
              aria-label={tr('إعادة نشر', 'Repost')}
              className={`min-h-[42px] px-2 flex items-center justify-center gap-1 hover:opacity-80 transition-transform active:scale-90 ${
                isRepostedByMe
                  ? 'text-emerald-500'
                  : 'text-zinc-900 dark:text-zinc-100'
              }`}
            >
              <RepostIcon filled={isRepostedByMe} className="w-[22px] h-[22px]" />
              {repostsCount > 0 && (
                <span className="text-xs font-mono-num font-semibold">
                  {formatCompactNumber(repostsCount)}
                </span>
              )}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onToggleSave(post.id)}
          aria-label={tr('حفظ', 'Save')}
          className="min-h-[42px] min-w-[42px] flex items-center justify-center text-zinc-900 dark:text-zinc-100 hover:opacity-75 transition-transform active:scale-90"
        >
          <BookmarkIcon filled={isSaved} className="w-6 h-6" />
        </button>
      </div>

      {/* Likes & Views & Caption */}
      <div className="px-3.5 space-y-1.5">
        <div className="flex items-center gap-3 text-xs font-bold text-zinc-900 dark:text-white">
          <span className="font-mono-num">
            {likesCount.toLocaleString('en-US')} {tr('إعجاب', 'likes')}
          </span>
          {(post.mediaType === 'video' || post.mediaType === 'ai_reel' || post.type === 'reel') && (
            <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400 font-medium">
              <EyeIcon className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
              <span className="font-mono-num">{viewsCount.toLocaleString('en-US')}</span>
              <span>{tr('مشاهدة', 'views')}</span>
            </span>
          )}
        </div>

        {post.repostOf ? (
          (originalPost?.caption || post.repostOf.originalCaption) ? (
            <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
              <button
                type="button"
                onClick={() => displayAuthor && onOpenProfile(displayAuthor.id)}
                className="font-bold text-zinc-900 dark:text-white me-1.5 hover:underline"
              >
                {displayAuthor?.fullName || post.repostOf.authorName}
              </button>
              <RichMentionText
                text={originalPost?.caption || post.repostOf.originalCaption || ''}
                users={users}
                onMentionClick={onOpenProfile}
              />
            </p>
          ) : null
        ) : (
          post.caption && (
            <p className="text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed">
              <button
                type="button"
                onClick={() => author && onOpenProfile(author.id)}
                className="font-bold text-zinc-900 dark:text-white me-1.5 hover:underline"
              >
                {author?.fullName || tr('فلوستا', 'Flosta')}
              </button>
              <RichMentionText
                text={post.caption}
                users={users}
                onMentionClick={onOpenProfile}
              />
            </p>
          )
        )}

        {commentsCount > 0 && (
          <button
            type="button"
            onClick={() => onOpenComments(engagementPost)}
            className="text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 block pt-0.5"
          >
            {tr(`عرض جميع التعليقات (${commentsCount})`, `View all ${commentsCount} comments`)}
          </button>
        )}
      </div>
    </article>
  );
});
