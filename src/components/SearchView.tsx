import React, { useMemo, useState } from 'react';
import { formatCompactNumber } from '../lib/firebase';
import { useAppPreferences } from '../lib/preferences';
import { FlostaUser } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { CloseIcon, LockIcon, SearchIcon } from './Icons';

interface SearchViewProps {
  users: FlostaUser[];
  currentUser: FlostaUser;
  onToggleFollow: (targetId: string) => void;
  onOpenProfile: (userId: string) => void;
  onOpenChat: (userId: string) => void;
}

export const SearchView: React.FC<SearchViewProps> = ({
  users,
  currentUser,
  onToggleFollow,
  onOpenProfile,
  onOpenChat,
}) => {
  const { tr } = useAppPreferences();
  const [queryText, setQueryText] = useState('');

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase().replace(/^@+/, '');
    const list = users.filter(
      (u) =>
        u.id !== currentUser.id &&
        !u.isBanned &&
        !u.isVirtualFan &&
        !currentUser.blockedIds?.[u.id] &&
        !u.blockedIds?.[currentUser.id]
    );
    if (!q) {
      return [...list].sort((a, b) => (b.followersCount || 0) - (a.followersCount || 0));
    }
    return list.filter(
      (u) =>
        (u.fullName || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.bio || '').toLowerCase().includes(q)
    );
  }, [users, queryText, currentUser.id, currentUser.blockedIds]);

  return (
    <div className="max-w-2xl mx-auto px-3 sm:px-4 py-4 space-y-4">
      <div className="relative">
        <SearchIcon className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder={tr('ابحث بالاسم الكامل أو @username...', 'Search by name or @username...')}
          className="w-full h-11 pr-10 pl-10 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
        />
        {queryText && (
          <button
            type="button"
            onClick={() => setQueryText('')}
            aria-label={tr('مسح البحث', 'Clear search')}
            className="w-7 h-7 rounded-full bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 flex items-center justify-center absolute left-2.5 top-1/2 -translate-y-1/2 transition-colors"
          >
            <CloseIcon className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex items-center justify-between px-1">
        <h2 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
          {queryText.trim()
            ? tr('نتائج البحث', 'Search Results')
            : tr('الحسابات المقترحة والموثقة', 'Suggested & Verified Accounts')}
        </h2>
      </div>

      {filtered.length === 0 ? (
        <div className="py-16 text-center bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-900 rounded-2xl">
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {tr('لم يتم العثور على مستخدمين مطابقين', 'No matching users found')}
          </p>
          <p className="text-xs text-zinc-500 mt-1">
            {tr('تأكد من كتابة الاسم أو اليوزر بشكل صحيح', 'Check the spelling of the name or username')}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 dark:divide-zinc-900 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-900 rounded-2xl overflow-hidden">
          {filtered.map((user) => {
            const isFollowing = Boolean(currentUser.followingIds?.[user.id]);
            const isFollowRequested = Boolean(user.followRequestIds?.[currentUser.id]);
            return (
              <div
                key={user.id}
                className="flex items-center justify-between gap-3 p-3.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onOpenProfile(user.id)}
                  className="flex items-center gap-3 min-w-0 text-start flex-1"
                >
                  <Avatar src={user.avatar} name={user.fullName} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <UserNameBadge
                        name={user.fullName}
                        verified={user.verified}
                        className="text-sm font-bold text-zinc-900 dark:text-white"
                      />
                      {user.isPrivate && (
                        <LockIcon className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      <span dir="ltr">@{user.username}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-num">
                        {formatCompactNumber(user.followersCount || 0)} {tr('متابع', 'followers')}
                      </span>
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenChat(user.id)}
                    className="h-9 px-3 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-colors whitespace-nowrap"
                  >
                    {tr('مراسلة', 'Message')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFollow(user.id)}
                    className={`h-9 px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      isFollowing || isFollowRequested
                        ? 'bg-zinc-100 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800'
                        : 'bg-[#0095F6] hover:bg-[#1877F2] text-white'
                    }`}
                  >
                    {isFollowing
                      ? tr('تتابعه', 'Following')
                      : isFollowRequested
                      ? tr('تم الطلب', 'Requested')
                      : tr('متابعة', 'Follow')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
