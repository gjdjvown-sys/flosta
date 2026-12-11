export type NavTab = 'home' | 'search' | 'create' | 'reels' | 'profile';

export type OfficialRole = 'treasury' | 'agent' | 'ai';

export interface FlostaUser {
  id: string;
  username: string;
  fullName: string;
  email?: string;
  phone?: string;
  bio: string;
  avatar: string;
  passwordHash: string;
  verified: boolean;
  isOfficial?: boolean;
  officialRole?: OfficialRole;
  followersCount: number;
  followingIds: Record<string, boolean>;
  followerIds: Record<string, boolean>;
  blockedIds?: Record<string, boolean>;
  savedPostIds?: Record<string, boolean>;
  points: number;
  coins: number;
  usdBalance: number;
  inviteCode?: string;
  invitedBy?: string;
  fcmToken?: string;
  pushEnabled?: boolean;
  createdAt: number;
}

export interface SavedSession {
  id: string;
  username: string;
  fullName: string;
  avatar: string;
  verified: boolean;
}

export interface StoryQuestionAnswer {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  avatar: string;
  answer: string;
  createdAt: number;
}

export type StoryFontId = 'modern' | 'classic' | 'poster' | 'strong' | 'kufi' | 'typewriter';
export type StoryTextBgStyle = 'clean' | 'dark' | 'solid' | 'neon';

export interface StoryTextLayer {
  id: string;
  text: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  fontId: StoryFontId;
  color: string;
  bgStyle: StoryTextBgStyle;
  align?: 'right' | 'center' | 'left';
}

export interface StoryMentionSticker {
  username: string;
  x: number;
  y: number;
  scale: number;
  style?: 'dark' | 'gradient' | 'light';
}

export interface StoryItem {
  id: string;
  userId: string;
  mediaUrl: string;
  mediaType: 'image' | 'video' | 'text';
  caption?: string;
  bgGradient?: string;
  filterCss?: string;
  trimStart?: number;
  trimEnd?: number;
  textLayers?: StoryTextLayer[];
  overlayText?: string;
  overlayColor?: string;
  overlayPosition?: 'top' | 'center' | 'bottom';
  overlayStyle?: 'clean' | 'dark' | 'solid';
  overlaySize?: 'sm' | 'md' | 'lg';
  drawingUrl?: string;
  mentions?: string[];
  mentionStickers?: StoryMentionSticker[];
  questionSticker?: {
    prompt: string;
    color: string;
    x?: number;
    y?: number;
    scale?: number;
  };
  questionAnswers?: Record<string, StoryQuestionAnswer>;
  sharedQaCard?: {
    prompt: string;
    question: string;
    responderName: string;
    responderUsername: string;
    x?: number;
    y?: number;
    scale?: number;
  };
  likes?: Record<string, boolean>;
  createdAt: number;
  expiresAt: number;
  viewers?: Record<string, boolean>;
}

export type CommentReactionKey = string;

export interface PostComment {
  id: string;
  userId: string;
  text: string;
  parentId?: string;
  replyToUserId?: string;
  likes?: Record<string, boolean>;
  reactions?: Record<string, CommentReactionKey>;
  createdAt: number;
}

export interface PostItem {
  id: string;
  userId: string;
  type: 'post' | 'reel';
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string;
  likes: Record<string, boolean>;
  comments?: Record<string, PostComment>;
  sharesCount: number;
  createdAt: number;
}

export type ChatThemeId = 'default' | 'midnight' | 'emerald' | 'crimson' | 'amber';

export interface ChatMessage {
  id: string;
  senderId: string;
  text?: string;
  imageUrl?: string;
  audioUrl?: string;
  audioDuration?: number;
  deletedFor?: Record<string, boolean>;
  reactions?: Record<string, string>;
  storyReply?: {
    storyId: string;
    storyOwnerId: string;
    storyOwnerName: string;
    storyOwnerUsername: string;
    mediaType: 'image' | 'video' | 'text';
    mediaUrl?: string;
    bgGradient?: string;
    overlayText?: string;
    kind: 'reaction' | 'reply' | 'share';
    emoji?: string;
  };
  sharedPost?: {
    postId: string;
    authorId: string;
    authorName: string;
    authorUsername: string;
    type: 'post' | 'reel' | 'live';
    mediaType?: 'image' | 'video';
    mediaUrl?: string;
    caption?: string;
  };
  withdrawalRequest?: {
    method: string;
    amountUsd: number;
    accountInfo: string;
    status: 'pending' | 'approved';
  };
  createdAt: number;
}

export interface CallSession {
  id: string;
  callerId: string;
  calleeId: string;
  mode: 'audio' | 'video';
  status: 'ringing' | 'connected' | 'ended';
  participants: Record<string, { name: string; muted?: boolean; cameraOff?: boolean }>;
  webrtc?: {
    offer?: string;
    answer?: string;
    callerCandidates?: Record<string, string>;
    calleeCandidates?: Record<string, string>;
  };
  createdAt: number;
}

export interface CallLogItem {
  id: string;
  callerId: string;
  calleeId: string;
  mode: 'audio' | 'video';
  status: 'missed' | 'answered' | 'ended';
  durationSec: number;
  createdAt: number;
}

export interface LiveComment {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  avatar: string;
  text: string;
  isGift?: boolean;
  giftName?: string;
  giftCoins?: number;
  createdAt: number;
}

export interface LiveStream {
  id: string;
  hostId: string;
  title: string;
  active: boolean;
  viewersCount: number;
  likesCount: number;
  viewerIds?: Record<string, boolean>;
  comments?: Record<string, LiveComment>;
  startedAt: number;
}

export type NotificationType =
  | 'message'
  | 'comment'
  | 'like'
  | 'live'
  | 'follow'
  | 'call'
  | 'mention'
  | 'story_reaction'
  | 'story_question'
  | 'system';

export interface PushNotificationItem {
  id: string;
  recipientId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  senderAvatar: string;
  type: NotificationType;
  title: string;
  body: string;
  targetId?: string;
  storyId?: string;
  read: boolean;
  createdAt: number;
}
