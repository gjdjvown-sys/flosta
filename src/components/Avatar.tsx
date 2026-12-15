import React, { useState } from 'react';
import { sanitizeMediaUrl } from '../lib/urlSafety';
import { VerifiedBadge } from './Icons';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  hasStory?: boolean;
  storyViewed?: boolean;
  onClick?: () => void;
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-7 h-7 text-xs',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-lg',
  xl: 'w-22 h-22 text-2xl',
};

const FALLBACK_GRADIENTS = [
  'bg-gradient-to-tr from-sky-600 to-cyan-500',
  'bg-gradient-to-tr from-fuchsia-600 to-pink-500',
  'bg-gradient-to-tr from-emerald-600 to-teal-500',
  'bg-gradient-to-tr from-amber-600 to-orange-500',
  'bg-gradient-to-tr from-violet-600 to-purple-500',
  'bg-gradient-to-tr from-rose-600 to-pink-500',
  'bg-gradient-to-tr from-indigo-600 to-sky-500',
  'bg-gradient-to-tr from-teal-600 to-emerald-500',
];

function getAvatarGradient(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_GRADIENTS[hash % FALLBACK_GRADIENTS.length];
}

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  hasStory = false,
  storyViewed = false,
  onClick,
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);
  const initial = (name || 'ف').trim().charAt(0).toUpperCase();
  const sizeClasses = SIZE_MAP[size];

  const safeSrc = sanitizeMediaUrl(src);
  const hasImage = Boolean(safeSrc && !imgError);

  const inner = (
    <div
      className={`${sizeClasses} rounded-full overflow-hidden ${
        hasImage
          ? 'bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800'
          : `${getAvatarGradient(name || 'ف')} border border-white/15`
      } flex items-center justify-center shrink-0 select-none ${
        !hasStory ? className : ''
      }`}
    >
      {hasImage ? (
        <img
          src={safeSrc}
          alt={name}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className="font-display font-bold text-white drop-shadow-sm">{initial}</span>
      )}
    </div>
  );

  const wrapped = hasStory ? (
    <div
      className={`p-[2.5px] rounded-full shrink-0 ${
        storyViewed
          ? 'bg-zinc-300 dark:bg-zinc-700'
          : 'bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600'
      } ${className}`}
    >
      <div className="p-[2px] rounded-full bg-white dark:bg-black">{inner}</div>
    </div>
  ) : (
    inner
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 transition-transform active:scale-95"
      >
        {wrapped}
      </button>
    );
  }

  return wrapped;
};

export const UserNameBadge: React.FC<{
  name: string;
  verified?: boolean;
  className?: string;
}> = ({ name, verified, className = '' }) => (
  <span className={`inline-flex items-center gap-1 min-w-0 max-w-full ${className}`}>
    <span className="truncate leading-relaxed py-0.5">{name}</span>
    {verified && <VerifiedBadge className="w-3.5 h-3.5 shrink-0" />}
  </span>
);
