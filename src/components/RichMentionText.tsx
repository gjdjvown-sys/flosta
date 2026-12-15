import React from 'react';
import { FlostaUser } from '../types';
import { Avatar, UserNameBadge } from './Avatar';

export function extractMentionedUsers(text: string, users: FlostaUser[]): FlostaUser[] {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/@([a-zA-Z0-9._]+)/g) || [];
  const cleanHandles = new Set(matches.map((m) => m.slice(1).toLowerCase()));
  return users.filter(
    (u) => typeof u?.username === 'string' && cleanHandles.has(u.username.toLowerCase())
  );
}

export function getActiveMentionQuery(text: string): string | null {
  if (typeof text !== 'string') return null;
  const match = text.match(/(?:^|\s)@([a-zA-Z0-9._]*)$/);
  return match ? match[1].toLowerCase() : null;
}

export function applyMentionReplacement(text: string, username: string): string {
  if (typeof text !== 'string') return `@${username} `;
  return text.replace(/(^|\s)@([a-zA-Z0-9._]*)$/, `$1@${username} `);
}

export const RichMentionText: React.FC<{
  text: string;
  users: FlostaUser[];
  onMentionClick: (userId: string) => void;
  className?: string;
}> = ({ text, users, onMentionClick, className = '' }) => {
  const safeText = typeof text === 'string' ? text : '';
  const parts = safeText.split(/(@[a-zA-Z0-9._]+)/g);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (typeof part === 'string' && part.startsWith('@') && part.length > 1) {
          const handle = part.slice(1).toLowerCase();
          const matchedUser = users.find(
            (u) => typeof u?.username === 'string' && u.username.toLowerCase() === handle
          );
          if (matchedUser) {
            return (
              <button
                key={idx}
                type="button"
                dir="ltr"
                onClick={(e) => {
                  e.stopPropagation();
                  onMentionClick(matchedUser.id);
                }}
                className="text-[#0095F6] hover:underline font-semibold inline"
              >
                {part}
              </button>
            );
          }
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
};

export const MentionAutocomplete: React.FC<{
  query: string | null;
  users: FlostaUser[];
  excludeUserId?: string;
  onSelect: (user: FlostaUser) => void;
}> = ({ query, users, excludeUserId, onSelect }) => {
  if (query === null) return null;

  const matches = users
    .filter((u) => u && u.id !== excludeUserId && typeof u.username === 'string')
    .filter(
      (u) =>
        u.username.toLowerCase().includes(query) ||
        (typeof u.fullName === 'string' && u.fullName.toLowerCase().includes(query))
    )
    .slice(0, 5);

  if (matches.length === 0) return null;

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/70 shadow-2xl max-h-48 overflow-y-auto">
      {matches.map((u) => (
        <button
          key={u.id}
          type="button"
          onClick={() => onSelect(u)}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-start hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <Avatar src={u.avatar} name={u.fullName || u.username} size="xs" />
          <div className="min-w-0 flex-1">
            <UserNameBadge
              name={u.fullName || u.username}
              verified={u.verified}
              className="text-xs font-bold text-zinc-900 dark:text-white"
            />
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate" dir="ltr">
              @{u.username}
            </p>
          </div>
        </button>
      ))}
    </div>
  );
};
