import React from 'react';
import { FlostaUser } from '../types';
import { Avatar, UserNameBadge } from './Avatar';

export function extractMentionedUsers(text: string, users: FlostaUser[]): FlostaUser[] {
  if (!text) return [];
  const matches = text.match(/@([a-zA-Z0-9._]+)/g) || [];
  const cleanHandles = new Set(matches.map((m) => m.slice(1).toLowerCase()));
  return users.filter((u) => cleanHandles.has(u.username.toLowerCase()));
}

export function getActiveMentionQuery(text: string): string | null {
  const match = text.match(/(?:^|\s)@([a-zA-Z0-9._]*)$/);
  return match ? match[1].toLowerCase() : null;
}

export function applyMentionReplacement(text: string, username: string): string {
  return text.replace(/(^|\s)@([a-zA-Z0-9._]*)$/, `$1@${username} `);
}

export const RichMentionText: React.FC<{
  text: string;
  users: FlostaUser[];
  onMentionClick: (userId: string) => void;
  className?: string;
}> = ({ text, users, onMentionClick, className = '' }) => {
  const parts = text.split(/(@[a-zA-Z0-9._]+)/g);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (part.startsWith('@') && part.length > 1) {
          const handle = part.slice(1).toLowerCase();
          const matchedUser = users.find((u) => u.username.toLowerCase() === handle);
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
    .filter((u) => u.id !== excludeUserId)
    .filter(
      (u) =>
        u.username.toLowerCase().includes(query) ||
        u.fullName.toLowerCase().includes(query)
    )
    .slice(0, 5);

  if (matches.length === 0) return null;

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden divide-y divide-zinc-800/70 shadow-2xl max-h-48 overflow-y-auto">
      {matches.map((u) => (
        <button
          key={u.id}
          type="button"
          onClick={() => onSelect(u)}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-right hover:bg-zinc-800 transition-colors"
        >
          <Avatar src={u.avatar} name={u.fullName} size="xs" />
          <div className="min-w-0 flex-1">
            <UserNameBadge name={u.fullName} verified={u.verified} className="text-xs font-bold text-white" />
            <p className="text-[11px] text-zinc-400 truncate" dir="ltr">
              @{u.username}
            </p>
          </div>
        </button>
      ))}
    </div>
  );
};
