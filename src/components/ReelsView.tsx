import React, { useRef, useState } from 'react';
import { FlostaUser, PostItem } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { BookmarkIcon, CommentIcon, HeartIcon, MoreDotsIcon, ShareIcon } from './Icons';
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
}) => {
  const [muted, setMuted] = useState(false);
  const [heartPopId, setHeartPopId] = useState<string | null>(null);
  const [optionsReel, setOptionsReel] = useState<PostItem | null>(null);
  const lastTapRef = useRef<number>(0);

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

  if (reels.length === 0) {
    return (
      <div className="h-[calc(100vh-120px)] flex flex-col items-center justify-center text-center px-6">
        <p className="text-base font-display font-bold text-white">لا توجد مقاطع ريلز بعد</p>
        <p className="text-xs text-zinc-400 mt-1.5">اضغط على زر الإنشاء لنشر أول مقطع ريلز بالصوت والصورة</p>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-116px)] sm:h-[calc(100vh-32px)] overflow-y-scroll snap-y snap-mandatory no-scrollbar sm:max-w-[440px] sm:mx-auto sm:rounded-2xl sm:border sm:border-zinc-800 bg-black">
      {reels.map((reel) => {
        const author = usersMap[reel.userId];
        const isLiked = Boolean(reel.likes?.[currentUser.id]);
        const isSaved = Boolean(currentUser.savedPostIds?.[reel.id]);
        const isFollowing = Boolean(currentUser.followingIds?.[reel.userId]);
        const likesCount = Object.keys(reel.likes || {}).length;
        const commentsCount = Object.keys(reel.comments || {}).length;

        return (
          <div
            key={reel.id}
            onClick={() => handleTap(reel)}
            className="relative w-full h-full snap-start snap-always bg-black flex items-center justify-center overflow-hidden"
          >
            {reel.mediaType === 'video' ? (
              <video
                src={reel.mediaUrl}
                autoPlay
                loop
                muted={muted}
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={reel.mediaUrl}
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
        );
      })}

      {optionsReel && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setOptionsReel(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-1.5"
          >
            <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto mb-2 sm:hidden" />

            <button
              type="button"
              onClick={() => {
                const author = usersMap[optionsReel.userId];
                const targetReel = optionsReel;
                setOptionsReel(null);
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

            {usersMap[optionsReel.userId] &&
              optionsReel.userId !== currentUser.id &&
              !usersMap[optionsReel.userId].isOfficial && (
                <button
                  type="button"
                  onClick={() => {
                    const targetUid = optionsReel.userId;
                    setOptionsReel(null);
                    onBlockUser(targetUid);
                  }}
                  className="w-full px-4 py-3.5 rounded-xl hover:bg-rose-500/10 text-right text-sm font-semibold text-rose-400 transition-colors"
                >
                  حظر المستخدم
                </button>
              )}

            <button
              type="button"
              onClick={() => setOptionsReel(null)}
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
