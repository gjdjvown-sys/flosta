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

  const inner = (
    <div
      className={`${sizeClasses} rounded-full overflow-hidden bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0 select-none ${
        !hasStory ? className : ''
      }`}
    >
      {safeSrc && !imgError ? (
        <img
          src={safeSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className="font-display font-bold text-zinc-200">{initial}</span>
      )}
    </div>
  );

  const wrapped = hasStory ? (
    <div
      className={`p-[2.5px] rounded-full shrink-0 ${
        storyViewed
          ? 'bg-zinc-700'
          : 'bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600'
      } ${className}`}
    >
      <div className="p-[2px] rounded-full bg-black">{inner}</div>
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
  <span className={`inline-flex items-center gap-1 min-w-0 ${className}`}>
    <span className="truncate">{name}</span>
    {verified && <VerifiedBadge className="w-3.5 h-3.5 shrink-0" />}
  </span>
);
