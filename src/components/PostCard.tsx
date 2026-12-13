import React, { useRef, useState } from 'react';
import { getCloudinaryVideoPosterUrl, optimizeCloudinaryVideoUrl } from '../lib/cloudinary';
import { formatCompactNumber, isPrimaryAdminUser } from '../lib/firebase';
import { sanitizeMediaUrl } from '../lib/urlSafety';
import { FlostaUser, PostItem } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import {
  BookmarkIcon,
  CommentIcon,
  EyeIcon,
  HeartIcon,
  MoreDotsIcon,
  ShareIcon,
} from './Icons';
import { RichMentionText } from './RichMentionText';

interface PostCardProps {
  post: PostItem;
  author?: FlostaUser;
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
  onDeletePost?: (post: PostItem) => void;
  onRecordView?: (post: PostItem) => void;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  author,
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
  onDeletePost,
  onRecordView,
}) => {
  const [showHeartAnim, setShowHeartAnim] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const lastTapRef = useRef<number>(0);
  const canDelete = Boolean(
    onDeletePost &&
      (post.userId === currentUser.id || isPrimaryAdminUser(currentUser))
  );

  const likesCount = (post.baseLikesCount || 0) + Object.keys(post.likes || {}).length;
  const commentsCount = Object.keys(post.comments || {}).length;
  const viewsCount = Math.max(post.viewsCount || 0, Object.keys(post.viewedBy || {}).length);
  const isLiked = Boolean(post.likes?.[currentUser.id]);

  const handleMediaTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      if (!isLiked) {
        onToggleLike(post);
      }
      setShowHeartAnim(true);
      window.setTimeout(() => setShowHeartAnim(false), 820);
    }
    lastTapRef.current = now;
  };

  const timeLabel = (() => {
    const mins = Math.max(1, Math.floor((Date.now() - post.createdAt) / 60000));
    if (mins < 60) return `منذ ${mins} دقيقة`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `منذ ${hours} ساعة`;
    return `منذ ${Math.floor(hours / 24)} يوم`;
  })();

  return (
    <article className="border-b border-zinc-900 pb-5 mb-2">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar
            src={author?.avatar}
            name={author?.fullName || 'فلوستا'}
            size="sm"
            hasStory={hasStory}
            onClick={() => (hasStory && author ? onOpenStory(author.id) : author && onOpenProfile(author.id))}
          />
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => author && onOpenProfile(author.id)}
              className="text-sm font-semibold text-white hover:opacity-80 flex items-center gap-1"
            >
              <UserNameBadge name={author?.fullName || 'مستخدم فلوستا'} verified={author?.verified} />
            </button>
            <p className="text-[11px] text-zinc-500">
              <span dir="ltr">@{author?.username || 'user'}</span>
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
            aria-label="خيارات المنشور"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white rounded-full transition-colors"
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
              <div className="absolute left-0 top-10 z-30 w-52 bg-zinc-900/95 backdrop-blur-xl border border-zinc-800 rounded-xl shadow-2xl overflow-hidden py-1">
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
                    className={`w-full px-4 py-2.5 text-right text-xs font-semibold transition-colors ${
                      confirmDelete
                        ? 'bg-rose-600 text-white'
                        : 'text-rose-400 hover:bg-rose-500/10'
                    }`}
                  >
                    {confirmDelete ? 'اضغط مجدداً لتأكيد الحذف' : 'حذف المنشور'}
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
                    className="w-full px-4 py-2.5 text-right text-xs font-medium text-amber-400 hover:bg-zinc-800/80 transition-colors"
                  >
                    الإبلاغ عن المنشور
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
                    className="w-full px-4 py-2.5 text-right text-xs font-medium text-rose-400 hover:bg-zinc-800/80 transition-colors"
                  >
                    حظر المستخدم
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirmDelete(false);
                  }}
                  className="w-full px-4 py-2.5 text-right text-xs text-zinc-400 hover:bg-zinc-800/80 transition-colors"
                >
                  إلغاء
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Media */}
      <div
        onClick={handleMediaTap}
        className="relative w-full bg-zinc-950 overflow-hidden cursor-pointer select-none sm:rounded-xl sm:border sm:border-zinc-900"
      >
        {post.mediaType === 'video' ? (
          <>
            <video
              src={sanitizeMediaUrl(optimizeCloudinaryVideoUrl(post.mediaUrl))}
              poster={sanitizeMediaUrl(getCloudinaryVideoPosterUrl(post.mediaUrl)) || undefined}
              controls
              playsInline
              preload="metadata"
              onPlay={() => onRecordView?.(post)}
              className="w-full max-h-[560px] object-cover bg-black"
            />
            <div className="absolute top-3 right-3 z-10 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md border border-white/15 flex items-center gap-1.5 text-[11px] font-semibold text-white pointer-events-none">
              <EyeIcon className="w-3.5 h-3.5 text-sky-400" />
              <span className="font-mono-num">{formatCompactNumber(viewsCount)}</span>
              <span>مشاهدة</span>
            </div>
          </>
        ) : (
          <img
            src={sanitizeMediaUrl(post.mediaUrl)}
            alt={post.caption || 'منشور فلوستا'}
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
            onClick={() => onToggleLike(post)}
            aria-label="إعجاب"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-zinc-100 hover:opacity-75 transition-transform active:scale-90"
          >
            <HeartIcon filled={isLiked} className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={() => onOpenComments(post)}
            aria-label="التعليقات"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-zinc-100 hover:opacity-75 transition-transform active:scale-90"
          >
            <CommentIcon className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={() => onSharePost(post)}
            aria-label="مشاركة"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-zinc-100 hover:opacity-75 transition-transform active:scale-90"
          >
            <ShareIcon className="w-6 h-6" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onToggleSave(post.id)}
          aria-label="حفظ"
          className="min-h-[42px] min-w-[42px] flex items-center justify-center text-zinc-100 hover:opacity-75 transition-transform active:scale-90"
        >
          <BookmarkIcon filled={isSaved} className="w-6 h-6" />
        </button>
      </div>

      {/* Likes & Views & Caption */}
      <div className="px-3.5 space-y-1.5">
        <div className="flex items-center gap-3 text-xs font-bold text-white">
          <span className="font-mono-num">{likesCount.toLocaleString('en-US')} إعجاب</span>
          {(post.mediaType === 'video' || post.type === 'reel') && (
            <span className="inline-flex items-center gap-1 text-zinc-400 font-medium">
              <EyeIcon className="w-3.5 h-3.5 text-zinc-400" />
              <span className="font-mono-num">{viewsCount.toLocaleString('en-US')}</span>
              <span>مشاهدة</span>
            </span>
          )}
        </div>

        {post.caption && (
          <p className="text-sm text-zinc-200 leading-relaxed">
            <button
              type="button"
              onClick={() => author && onOpenProfile(author.id)}
              className="font-bold text-white ml-1.5 hover:underline"
            >
              {author?.fullName || 'فلوستا'}
            </button>
            <RichMentionText
              text={post.caption}
              users={users}
              onMentionClick={onOpenProfile}
            />
          </p>
        )}

        {commentsCount > 0 && (
          <button
            type="button"
            onClick={() => onOpenComments(post)}
            className="text-xs text-zinc-400 hover:text-zinc-200 block pt-0.5"
          >
            عرض جميع التعليقات ({commentsCount})
          </button>
        )}
      </div>
    </article>
  );
};
