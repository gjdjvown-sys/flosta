import React from 'react';

interface IconProps {
  className?: string;
  filled?: boolean;
}

export const FlostaBrandMark: React.FC<{ className?: string }> = ({ className = 'w-7 h-7' }) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <rect x="2" y="2" width="28" height="28" rx="8" stroke="currentColor" strokeWidth="1.8" />
    <path
      d="M11 23V9.5H21.5M11 16H19"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="22" cy="21" r="1.75" fill="#0095F6" />
  </svg>
);

export const FlostaAppIcon: React.FC<{ className?: string }> = ({ className = 'w-16 h-16' }) => (
  <svg viewBox="0 0 512 512" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="flostaIconGrad" x1="48" y1="464" x2="464" y2="48" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#4C1D95" />
        <stop offset="52%" stopColor="#D91F88" />
        <stop offset="100%" stopColor="#FF6B1A" />
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="512" height="512" rx="116" fill="url(#flostaIconGrad)" />
    <rect x="102" y="102" width="308" height="308" rx="76" stroke="#FFFFFF" strokeWidth="26" />
    <line x1="108" y1="186" x2="404" y2="186" stroke="#FFFFFF" strokeWidth="22" strokeLinecap="round" />
    <line x1="184" y1="106" x2="218" y2="184" stroke="#FFFFFF" strokeWidth="22" strokeLinecap="round" />
    <line x1="292" y1="106" x2="326" y2="184" stroke="#FFFFFF" strokeWidth="22" strokeLinecap="round" />
    <path
      d="M206 356V230C206 222.268 212.268 216 220 216H326C334.837 216 342 223.163 342 232C342 240.837 334.837 248 326 248H240V278H304C312.837 278 320 285.163 320 294C320 302.837 312.837 310 304 310H240V356C240 365.941 231.941 374 222 374C212.059 374 206 365.941 206 356Z"
      fill="#FFFFFF"
    />
    <circle cx="348" cy="346" r="14" fill="#FFFFFF" fillOpacity="0.92" />
  </svg>
);

export const VerifiedBadge: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-label="موثق">
    <path
      fill="#0095F6"
      d="M12 2l2.39 2.15 3.19-.41.93 3.09 2.75 1.66-.79 3.12 1.38 2.91-2.29 2.26-.19 3.22-3.17.56-2.06 2.5L12 22l-2.14 1.06-2.06-2.5-3.17-.56-.19-3.22-2.29-2.26 1.38-2.91-.79-3.12 2.75-1.66.93-3.09 3.19.41L12 2z"
    />
    <path
      d="M8.8 12.3l2.1 2.1 4.5-4.6"
      stroke="#FFFFFF"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  </svg>
);

export const HomeIcon: React.FC<IconProps> = ({ className = 'w-6 h-6', filled }) => (
  <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" className={className}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 10.5L12 3l9 7.5V20a1.5 1.5 0 01-1.5 1.5H14.5V15a1.5 1.5 0 00-1.5-1.5h-2A1.5 1.5 0 009.5 15v6.5H4.5A1.5 1.5 0 013 20v-9.5z"
    />
  </svg>
);

export const SearchIcon: React.FC<IconProps> = ({ className = 'w-6 h-6', filled }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={filled ? '2.4' : '1.8'} className={className}>
    <circle cx="11" cy="11" r="7.2" />
    <path strokeLinecap="round" d="M20.5 20.5l-4.3-4.3" />
  </svg>
);

export const CreateIcon: React.FC<IconProps> = ({ className = 'w-6 h-6', filled }) => (
  <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" className={className}>
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <path strokeLinecap="round" stroke={filled ? '#000' : 'currentColor'} strokeWidth="1.9" d="M12 7.8v8.4M7.8 12h8.4" />
  </svg>
);

export const ReelsIcon: React.FC<IconProps> = ({ className = 'w-6 h-6', filled }) => (
  <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" className={className}>
    <rect x="3" y="3" width="18" height="18" rx="4.5" />
    <path strokeLinecap="round" stroke={filled ? '#000' : 'currentColor'} d="M3 8.5h18M8.5 3l2 5.5M14.5 3l2 5.5" />
    <path
      d="M10.2 12.2l5 2.8-5 2.8v-5.6z"
      fill={filled ? '#000' : 'currentColor'}
      stroke="none"
    />
  </svg>
);

export const HeartIcon: React.FC<IconProps> = ({ className = 'w-6 h-6', filled }) => (
  <svg viewBox="0 0 24 24" fill={filled ? '#FF3040' : 'none'} stroke={filled ? '#FF3040' : 'currentColor'} strokeWidth="1.8" className={className}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 20.4s-7.5-4.7-9.2-9.4C1.4 7.3 4.2 4 7.7 4c1.9 0 3.4 1 4.3 2.3C12.9 5 14.4 4 16.3 4 19.8 4 22.6 7.3 21.2 11c-1.7 4.7-9.2 9.4-9.2 9.4z"
    />
  </svg>
);

export const CommentIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20.5 11.8c0 4.6-3.8 8.2-8.5 8.2-1.5 0-2.9-.4-4.2-1l-4.3 1.2 1.1-4.1A8 8 0 013.5 11.8C3.5 7.2 7.3 3.6 12 3.6s8.5 3.6 8.5 8.2z"
    />
  </svg>
);

export const ShareIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M21 4L3 10.5l6.8 3.2L13.5 21 21 4z" />
    <path strokeLinecap="round" d="M9.8 13.7L21 4" />
  </svg>
);

export const RepostIcon: React.FC<IconProps> = ({ className = 'w-6 h-6', filled }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={filled ? '2.2' : '1.85'}
    className={className}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M17 2l4 4-4 4"
    />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 11V9a4 4 0 014-4h14"
    />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M7 22l-4-4 4-4"
    />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 13v2a4 4 0 01-4 4H3"
    />
  </svg>
);

export const MessengerIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 3C6.8 3 2.7 6.8 2.7 11.6c0 2.7 1.3 5.1 3.4 6.7V21l3.1-1.7c.9.2 1.8.4 2.8.4 5.2 0 9.3-3.8 9.3-8.5S17.2 3 12 3z"
    />
    <path strokeLinecap="round" strokeLinejoin="round" d="M7.8 13.2l2.9-3.1 2.4 2.1 3.1-3.1-2.9 3.1-2.4-2.1-3.1 3.1z" />
  </svg>
);

export const BookmarkIcon: React.FC<IconProps> = ({ className = 'w-6 h-6', filled }) => (
  <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" className={className}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M5.5 3.5h13a1 1 0 011 1v16.4l-7.5-4.7-7.5 4.7V4.5a1 1 0 011-1z" />
  </svg>
);

export const MoreDotsIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <circle cx="5" cy="12" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="19" cy="12" r="1.7" />
  </svg>
);

export const MenuLinesIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className}>
    <path strokeLinecap="round" d="M4 6.5h16M4 12h16M4 17.5h16" />
  </svg>
);

export const MicIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path strokeLinecap="round" d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3m-3 0h6" />
  </svg>
);

export const SendArrowIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className={className}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m0 0l-6 6m6-6l6 6" />
  </svg>
);

export const ImageIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <circle cx="8.5" cy="9.5" r="1.4" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 17l5-5 4 4 3-3 4 4" />
  </svg>
);

export const DownloadIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0l-4-4m4 4l4-4M4 19h16" />
  </svg>
);

export const PhoneIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M5.2 4.5h3.2l1.6 3.8-2 1.6a13 13 0 006.1 6.1l1.6-2 3.8 1.6v3.2a1.7 1.7 0 01-1.8 1.7A15.5 15.5 0 013.5 6.3a1.7 1.7 0 011.7-1.8z"
    />
  </svg>
);

export const VideoCallIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <rect x="3" y="6" width="13" height="12" rx="2.5" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M16 10l5-3v10l-5-3v-4z" />
  </svg>
);

export const LiveRadioIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    <path strokeLinecap="round" d="M8.5 8.5a5 5 0 000 7M15.5 8.5a5 5 0 010 7M5.5 5.5a9.2 9.2 0 000 13M18.5 5.5a9.2 9.2 0 010 13" />
  </svg>
);

export const WalletIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <rect x="3" y="5.5" width="18" height="13" rx="3" />
    <path strokeLinecap="round" d="M15.5 12h5.5M17.5 12h.5" />
    <path strokeLinecap="round" d="M6 5.5l9-2.2a1.5 1.5 0 011.8 1.1l.2 1.1" />
  </svg>
);

export const GiftBoxIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <rect x="3.5" y="9" width="17" height="4" rx="1" />
    <path strokeLinecap="round" d="M5 13v7a1 1 0 001 1h12a1 1 0 001-1v-7M12 9v12" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9c-1.5 0-4.2-.8-4.2-2.7a2.1 2.1 0 014.2-.3c0-1.4 2.7-1.6 4.2.3C16.2 8.2 13.5 9 12 9z" />
  </svg>
);

export const CoinIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="5" strokeOpacity="0.6" />
    <path strokeLinecap="round" d="M12 9v6m-1.8-4.2h3.6" />
  </svg>
);

export const BellIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6.5 16.5h11l-1.3-2.4V10a4.2 4.2 0 10-8.4 0v4.1l-1.3 2.4z" />
    <path strokeLinecap="round" d="M10 19.2a2.2 2.2 0 004 0" />
  </svg>
);

export const CloseIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className}>
    <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export const BackArrowIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={`${className} ltr:rotate-180`}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
  </svg>
);

export const SparkIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4L12 3z" />
  </svg>
);

export const EyeIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"
    />
    <circle cx="12" cy="12" r="2.75" />
  </svg>
);

export const LockIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M8 10.5V7.5a4 4 0 118 0v3" />
  </svg>
);

export const SunIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <circle cx="12" cy="12" r="4" />
    <path strokeLinecap="round" d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
  </svg>
);

export const MoonIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20.4 14.8A8.5 8.5 0 019.2 3.6a8.5 8.5 0 1011.2 11.2z"
    />
  </svg>
);

export const GlobeIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
    <circle cx="12" cy="12" r="9" />
    <path strokeLinecap="round" d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
  </svg>
);
