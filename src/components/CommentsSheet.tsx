import React, { useMemo, useState } from 'react';
import { useAppPreferences } from '../lib/preferences';
import { CommentReactionKey, FlostaUser, PostComment, PostItem, StoryItem } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { CloseIcon, HeartIcon, SendArrowIcon } from './Icons';
import { ReportTarget } from './ReportModal';
import {
  applyMentionReplacement,
  getActiveMentionQuery,
  MentionAutocomplete,
  RichMentionText,
} from './RichMentionText';

interface CommentsSheetProps {
  post: PostItem;
  currentUser: FlostaUser;
  usersMap: Record<string, FlostaUser>;
  storiesByUser: Record<string, StoryItem[]>;
  onClose: () => void;
  onAddComment: (
    post: PostItem,
    text: string,
    replyTarget?: { parentId: string; replyToUserId: string }
  ) => Promise<void>;
  onToggleCommentLike: (post: PostItem, comment: PostComment) => Promise<void>;
  onReactComment: (
    post: PostItem,
    comment: PostComment,
    reaction: CommentReactionKey
  ) => Promise<void>;
  onOpenUserStory: (userId: string) => void;
  onOpenProfile: (userId: string) => void;
  onOpenReport: (target: ReportTarget) => void;
  onBlockUser: (targetUserId: string) => void;
}

const NATIVE_EMOJI_OPTIONS = ['❤️', '😂', '🔥', '👏', '😍', '😮'];

const LEGACY_REACTION_TO_EMOJI: Record<string, string> = {
  heart: '❤️',
  star: '⭐',
  flame: '🔥',
  clap: '👏',
  smile: '😂',
};

function displayReactionEmoji(key: string): string {
  return LEGACY_REACTION_TO_EMOJI[key] || key;
}

export const CommentsSheet: React.FC<CommentsSheetProps> = ({
  post,
  currentUser,
  usersMap,
  storiesByUser,
  onClose,
  onAddComment,
  onToggleCommentLike,
  onReactComment,
  onOpenUserStory,
  onOpenProfile,
  onOpenReport,
  onBlockUser,
}) => {
  const { tr } = useAppPreferences();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<{
    parentId: string;
    replyToUserId: string;
    replyToName: string;
  } | null>(null);
  const [openReactionPickerId, setOpenReactionPickerId] = useState<string | null>(null);
  const [customEmojiInput, setCustomEmojiInput] = useState('');

  const allComments: PostComment[] = useMemo(
    () =>
      Object.values(post.comments || {})
        .filter((c) => !currentUser.blockedIds?.[c.userId])
        .sort((a, b) => a.createdAt - b.createdAt),
    [post.comments, currentUser.blockedIds]
  );

  const rootComments = useMemo(
    () => allComments.filter((c) => !c.parentId),
    [allComments]
  );

  const repliesByParent = useMemo(() => {
    const map: Record<string, PostComment[]> = {};
    for (const c of allComments) {
      if (c.parentId) {
        if (!map[c.parentId]) map[c.parentId] = [];
        map[c.parentId].push(c);
      }
    }
    return map;
  }, [allComments]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      await onAddComment(
        post,
        text.trim(),
        replyTo
          ? { parentId: replyTo.parentId, replyToUserId: replyTo.replyToUserId }
          : undefined
      );
      setText('');
      setReplyTo(null);
    } finally {
      setSending(false);
    }
  };

  const renderCommentRow = (comment: PostComment, isReply = false, rootId?: string) => {
    const author = usersMap[comment.userId];
    const userStories = storiesByUser[comment.userId] || [];
    const hasStory = userStories.length > 0;
    const mins = Math.max(1, Math.floor((Date.now() - comment.createdAt) / 60000));
    const timeLabel = mins < 60 ? tr(`${mins} د`, `${mins}m`) : tr(`${Math.floor(mins / 60)} س`, `${Math.floor(mins / 60)}h`);

    const isLiked = Boolean(comment.likes?.[currentUser.id]);
    const likesCount = Object.keys(comment.likes || {}).length;
    const myReaction = comment.reactions?.[currentUser.id];
    const reactionEntries = Object.values(comment.reactions || {});
    const reactionCounts: Record<string, number> = {};
    reactionEntries.forEach((r) => {
      const normalized = displayReactionEmoji(r);
      reactionCounts[normalized] = (reactionCounts[normalized] || 0) + 1;
    });

    const targetRootId = rootId || comment.id;
    const replyMentionUser = comment.replyToUserId ? usersMap[comment.replyToUserId] : undefined;

    return (
      <div key={comment.id} className={`flex items-start gap-2.5 ${isReply ? 'ps-9 pt-2' : ''}`}>
        <Avatar
          src={author?.avatar}
          name={author?.fullName || tr('مستخدم', 'User')}
          size={isReply ? 'xs' : 'sm'}
          hasStory={hasStory}
          onClick={() => {
            if (hasStory) {
              onOpenUserStory(comment.userId);
            } else {
              onOpenProfile(comment.userId);
            }
          }}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenProfile(comment.userId)}
              className="text-xs font-bold text-zinc-900 dark:text-white hover:underline text-start"
            >
              <UserNameBadge name={author?.fullName || tr('مستخدم فلوستا', 'Flosta User')} verified={author?.verified} />
            </button>
            <span className="text-[11px] text-zinc-500">{timeLabel}</span>
          </div>

          <p className="text-sm text-zinc-800 dark:text-zinc-200 mt-0.5 leading-relaxed break-words emoji-native">
            {replyMentionUser && (
              <button
                type="button"
                onClick={() => onOpenProfile(replyMentionUser.id)}
                className="text-[#0095F6] text-xs font-semibold me-1.5 hover:underline"
                dir="ltr"
              >
                @{replyMentionUser.username}
              </button>
            )}
            <RichMentionText
              text={comment.text}
              users={Object.values(usersMap)}
              onMentionClick={onOpenProfile}
            />
          </p>

          {/* Comment Interaction Controls: Reply + React + Reaction Summary */}
          <div className="flex flex-wrap items-center gap-3 mt-1.5 relative">
            <button
              type="button"
              onClick={() =>
                setReplyTo({
                  parentId: targetRootId,
                  replyToUserId: comment.userId,
                  replyToName: author?.fullName || tr('مستخدم', 'User'),
                })
              }
              className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors"
            >
              {tr('رد', 'Reply')}
            </button>

            <button
              type="button"
              onClick={() => {
                setCustomEmojiInput('');
                setOpenReactionPickerId((cur) => (cur === comment.id ? null : comment.id));
              }}
              className={`text-[11px] font-semibold transition-colors ${
                myReaction ? 'text-[#0095F6]' : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {myReaction ? (
                <span className="inline-flex items-center gap-1">
                  <span>{tr('تفاعلك:', 'Reacted:')}</span>
                  <span className="emoji-native text-xs">{displayReactionEmoji(myReaction)}</span>
                </span>
              ) : (
                tr('تفاعل', 'React')
              )}
            </button>

            {comment.userId !== currentUser.id && (
              <button
                type="button"
                onClick={() =>
                  onOpenReport({
                    targetType: 'comment',
                    targetId: comment.id,
                    targetUserId: comment.userId,
                    targetUserName: author?.fullName,
                    targetUsername: author?.username,
                    previewText: comment.text,
                  })
                }
                className="text-[11px] font-medium text-amber-600 dark:text-amber-400/90 hover:text-amber-500 dark:hover:text-amber-300 transition-colors"
              >
                {tr('إبلاغ', 'Report')}
              </button>
            )}

            {comment.userId !== currentUser.id && author && !author.isOfficial && (
              <button
                type="button"
                onClick={() => onBlockUser(comment.userId)}
                className="text-[11px] font-medium text-rose-500 dark:text-rose-400/90 hover:text-rose-600 dark:hover:text-rose-300 transition-colors"
              >
                {tr('حظر', 'Block')}
              </button>
            )}

            {Object.keys(reactionCounts).length > 0 && (
              <div className="inline-flex items-center gap-1.5 text-[11px] text-zinc-700 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 px-2 py-0.5 rounded-full">
                {Object.entries(reactionCounts).map(([emojiChar, count]) => (
                  <span key={emojiChar} className="inline-flex items-center gap-0.5">
                    <span className="emoji-native text-xs leading-none">{emojiChar}</span>
                    <span className="font-mono-num text-[10px] text-zinc-500 dark:text-zinc-400">{count}</span>
                  </span>
                ))}
              </div>
            )}

            {openReactionPickerId === comment.id && (
              <div className="absolute right-0 bottom-7 z-30 flex flex-wrap items-center gap-1.5 p-2 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 shadow-2xl max-w-[270px]">
                {NATIVE_EMOJI_OPTIONS.map((emojiChar) => {
                  const active = myReaction && displayReactionEmoji(myReaction) === emojiChar;
                  return (
                    <button
                      key={emojiChar}
                      type="button"
                      onClick={() => {
                        setOpenReactionPickerId(null);
                        onReactComment(post, comment, emojiChar);
                      }}
                      className={`w-8 h-8 rounded-xl flex items-center justify-center text-base emoji-native transition-transform active:scale-90 ${
                        active ? 'bg-sky-500/25 ring-1 ring-sky-400' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {emojiChar}
                    </button>
                  );
                })}
                <input
                  type="text"
                  maxLength={8}
                  value={customEmojiInput}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    setCustomEmojiInput(val);
                    if (val) {
                      setOpenReactionPickerId(null);
                      onReactComment(post, comment, val);
                    }
                  }}
                  placeholder={tr('أو من كيبوردك', 'Or type emoji')}
                  className="w-24 h-8 px-2 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-[11px] text-zinc-900 dark:text-white text-center placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-sky-500"
                />
              </div>
            )}
          </div>
        </div>

        {/* Heart Like on Comment */}
        <button
          type="button"
          onClick={() => onToggleCommentLike(post, comment)}
          aria-label={tr('إعجاب بالتعليق', 'Like comment')}
          className="flex flex-col items-center gap-0.5 min-w-[32px] pt-1 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
        >
          <HeartIcon filled={isLiked} className="w-4 h-4" />
          {likesCount > 0 && (
            <span className="text-[10px] font-mono-num text-zinc-500 dark:text-zinc-400">{likesCount}</span>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg h-[82vh] sm:h-[74vh] bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <span className="w-9" />
          <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
            {tr('التعليقات', 'Comments')} ({allComments.length})
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('إغلاق', 'Close')}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {rootComments.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-10">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {tr('لا توجد تعليقات بعد', 'No comments yet')}
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {tr('كن أول من يضيف تعليقاً على هذا المنشور', 'Be the first to comment on this post')}
              </p>
            </div>
          ) : (
            rootComments.map((comment) => {
              const replies = repliesByParent[comment.id] || [];
              return (
                <div key={comment.id} className="space-y-2">
                  {renderCommentRow(comment, false)}
                  {replies.map((rep) => renderCommentRow(rep, true, comment.id))}
                </div>
              );
            })
          )}
        </div>

        {replyTo && (
          <div className="px-4 py-2 bg-zinc-100 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300">
            <span>{tr(`الرد على ${replyTo.replyToName}`, `Replying to ${replyTo.replyToName}`)}</span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
            >
              {tr('إلغاء', 'Cancel')}
            </button>
          </div>
        )}

        {getActiveMentionQuery(text) !== null && (
          <div className="px-3 pb-1.5 border-t border-zinc-200 dark:border-zinc-900 bg-white dark:bg-zinc-950">
            <MentionAutocomplete
              query={getActiveMentionQuery(text)}
              users={Object.values(usersMap).filter((u) => !u.isVirtualFan)}
              excludeUserId={currentUser.id}
              onSelect={(u) => setText((prev) => applyMentionReplacement(prev, u.username))}
            />
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-3 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center gap-2.5">
          <Avatar src={currentUser.avatar} name={currentUser.fullName} size="sm" />
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              replyTo
                ? tr(`اكتب رداً لـ ${replyTo.replyToName} (أو @منشن)...`, `Reply to ${replyTo.replyToName}...`)
                : tr('أضف تعليقاً أو @منشن...', 'Add a comment or @mention...')
            }
            className="flex-1 h-10 px-3.5 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            className="min-h-[40px] min-w-[40px] rounded-full bg-[#0095F6] disabled:opacity-40 text-white flex items-center justify-center transition-opacity"
            aria-label={tr('إرسال التعليق', 'Send comment')}
          >
            <SendArrowIcon className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
