import React, { useMemo, useRef, useState } from 'react';
import { getCloudinaryVideoPosterUrl } from '../lib/cloudinary';
import { useAppPreferences } from '../lib/preferences';
import { sanitizeMediaUrl } from '../lib/urlSafety';
import { FlostaUser, PostItem } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { CloseIcon, RepostIcon } from './Icons';
import {
  applyMentionReplacement,
  extractMentionedUsers,
  getActiveMentionQuery,
  MentionAutocomplete,
} from './RichMentionText';

interface RepostModalProps {
  post: PostItem;
  originalAuthor?: FlostaUser;
  currentUser: FlostaUser;
  users: FlostaUser[];
  onConfirmRepost: (post: PostItem, note: string) => Promise<void> | void;
  onClose: () => void;
}

export const RepostModal: React.FC<RepostModalProps> = ({
  post,
  originalAuthor,
  currentUser,
  users,
  onConfirmRepost,
  onClose,
}) => {
  const { tr } = useAppPreferences();
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const mentionQuery = getActiveMentionQuery(note);
  const mentionedUsers = useMemo(() => extractMentionedUsers(note, users), [note, users]);

  // Quick-pick friends list (prioritize users currentUser follows, then other real users)
  const quickFriends = useMemo(() => {
    const followingIds = currentUser.followingIds || {};
    return users
      .filter(
        (u) =>
          u &&
          u.id !== currentUser.id &&
          !u.isBanned &&
          !u.isOfficial &&
          !u.isVirtualFan &&
          typeof u.username === 'string' &&
          !currentUser.blockedIds?.[u.id]
      )
      .sort((a, b) => {
        const aFol = followingIds[a.id] ? 1 : 0;
        const bFol = followingIds[b.id] ? 1 : 0;
        if (aFol !== bFol) return bFol - aFol;
        return (b.followersCount || 0) - (a.followersCount || 0);
      })
      .slice(0, 12);
  }, [users, currentUser]);

  const rootAuthorName =
    post.repostOf?.authorName || originalAuthor?.fullName || tr('مبدع فلوستا', 'Flosta Creator');
  const rootAuthorUsername =
    post.repostOf?.authorUsername || originalAuthor?.username || 'flosta';
  const rootAuthorAvatar = post.repostOf?.authorAvatar || originalAuthor?.avatar || '';
  const rootCaption = post.repostOf?.originalCaption || post.caption || '';

  const previewImg =
    post.mediaType === 'video'
      ? sanitizeMediaUrl(getCloudinaryVideoPosterUrl(post.mediaUrl))
      : sanitizeMediaUrl(post.mediaUrl);

  const handleInsertQuickMention = (user: FlostaUser) => {
    const handle = `@${user.username}`;
    setNote((prev) => {
      if (prev.toLowerCase().includes(handle.toLowerCase())) return prev;
      const sep = prev.length > 0 && !/\s$/.test(prev) ? ' ' : '';
      return `${prev}${sep}${handle} `;
    });
    textareaRef.current?.focus();
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    void onConfirmRepost(post, note.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90dvh]"
      >
        <div className="w-10 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-2.5 sm:hidden" />

        {/* Header */}
        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-900 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <RepostIcon className="w-4 h-4" filled />
            </span>
            <div>
              <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
                {tr('إعادة النشر', 'Repost')}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {post.type === 'reel' || post.mediaType === 'video'
                  ? tr('شارك الريلز مع تعليقك ومنشن لأصدقائك', 'Share reel with your note & friend mentions')
                  : tr('شارك المنشور مع تعليقك ومنشن لأصدقائك', 'Share post with your note & friend mentions')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                if (submitting) return;
                setSubmitting(true);
                void onConfirmRepost(post, note.trim());
              }}
              className="px-3 h-8 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 transition-colors"
            >
              <RepostIcon className="w-3.5 h-3.5" filled />
              <span>{tr('نشر فوري', 'Instant')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('إغلاق', 'Close')}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* Reposter Input + @Mention Autocomplete */}
          <div className="flex items-start gap-2.5">
            <Avatar src={currentUser.avatar} name={currentUser.fullName} size="sm" />
            <div className="flex-1 min-w-0 space-y-2 relative">
              <textarea
                ref={textareaRef}
                rows={3}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder={tr(
                  'أضف تعليقك مع إعادة النشر... اكتب @ لمنشن صديق',
                  'Add a thought to your repost... type @ to mention friends'
                )}
                className="w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs sm:text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#0095F6] resize-none emoji-native"
              />

              {mentionQuery !== null && (
                <MentionAutocomplete
                  query={mentionQuery}
                  users={users}
                  excludeUserId={currentUser.id}
                  onSelect={(u) => {
                    setNote((prev) => applyMentionReplacement(prev, u.username));
                    textareaRef.current?.focus();
                  }}
                />
              )}
            </div>
          </div>

          {/* Mentioned summary badges */}
          {mentionedUsers.length > 0 && (
            <div className="flex items-center flex-wrap gap-1.5 px-1">
              <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                {tr('سيصل تنبيه منشن إلى:', 'Will notify:')}
              </span>
              {mentionedUsers.map((u) => (
                <span
                  key={u.id}
                  className="px-2 py-0.5 rounded-full bg-[#0095F6]/12 text-[#0095F6] text-[11px] font-semibold"
                  dir="ltr"
                >
                  @{u.username}
                </span>
              ))}
            </div>
          )}

          {/* Quick Friend Mention Strip */}
          {quickFriends.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                {tr('منشن سريع لأصدقائك:', 'Quick mention friends:')}
              </p>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {quickFriends.map((friend) => {
                  const isAdded = note.toLowerCase().includes(`@${friend.username.toLowerCase()}`);
                  return (
                    <button
                      key={friend.id}
                      type="button"
                      onClick={() => handleInsertQuickMention(friend)}
                      className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                        isAdded
                          ? 'bg-[#0095F6]/15 border-[#0095F6] text-[#0095F6]'
                          : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-700'
                      }`}
                    >
                      <Avatar src={friend.avatar} name={friend.fullName} size="xs" />
                      <span dir="ltr">@{friend.username}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Original Post / Reel Preview Card */}
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3 flex items-center gap-3">
            {previewImg ? (
              <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-black shrink-0 border border-zinc-200 dark:border-zinc-800">
                <img
                  src={previewImg}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                {(post.mediaType === 'video' || post.type === 'reel') && (
                  <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 text-[9px] font-bold text-white">
                    REEL
                  </span>
                )}
              </div>
            ) : (
              <div className="w-14 h-14 rounded-xl bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center shrink-0 text-zinc-500">
                <RepostIcon className="w-6 h-6" />
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5">
                <Avatar src={rootAuthorAvatar} name={rootAuthorName} size="xs" />
                <UserNameBadge
                  name={rootAuthorName}
                  verified={originalAuthor?.verified}
                  className="text-xs font-bold text-zinc-900 dark:text-white truncate"
                />
                <span className="text-[11px] text-zinc-500 truncate" dir="ltr">
                  @{rootAuthorUsername}
                </span>
              </div>
              {rootCaption && (
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 line-clamp-2 emoji-native">
                  {rootCaption}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 pt-2 border-t border-zinc-200 dark:border-zinc-900 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
          >
            {tr('إلغاء', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-lg"
          >
            <RepostIcon className="w-4 h-4" filled />
            <span>
              {submitting
                ? tr('جاري إعادة النشر...', 'Reposting...')
                : tr('إعادة النشر الآن', 'Repost Now')}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
