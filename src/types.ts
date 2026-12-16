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
  bannerUrl?: string;
  bannerType?: 'image' | 'video';
  bannerPositionY?: number;
  passwordHash: string;
  verified: boolean;
  verifiedAt?: number;
  identityLocked?: boolean;
  isBanned?: boolean;
  bannedAt?: number;
  bannedReason?: string;
  isOfficial?: boolean;
  isVirtualFan?: boolean;
  officialRole?: OfficialRole;
  followersCount: number;
  initialFollowersBoosted?: boolean;
  isPrivate?: boolean;
  followRequestIds?: Record<string, boolean>;
  followingIds: Record<string, boolean>;
  followerIds: Record<string, boolean>;
  blockedIds?: Record<string, boolean>;
  savedPostIds?: Record<string, boolean>;
  points: number;
  coins: number;
  usdBalance: number;
  claimedViewMilestones?: number;
  dailyReelTask?: {
    dayKey: string;
    rewarded?: boolean;
    clawedBack?: boolean;
    rewardedAt?: number;
  };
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
  sessionToken?: string;
}

export interface SupportMessage {
  id: string;
  senderRole: 'user' | 'ai' | 'admin';
  senderName: string;
  text: string;
  createdAt: number;
}

export interface SupportTicket {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  avatar: string;
  subject: string;
  category: string;
  priority: 'low' | 'normal' | 'high';
  status: 'open' | 'ai_answered' | 'needs_admin' | 'resolved';
  aiSummary: string;
  adminNote?: string;
  messages: Record<string, SupportMessage>;
  createdAt: number;
  updatedAt: number;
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
  shadowEnabled?: boolean;
  shadowColor?: string;
  align?: 'right' | 'center' | 'left';
}

export interface StoryMentionSticker {
  username: string;
  x: number;
  y: number;
  scale: number;
  style?: 'dark' | 'gradient' | 'light';
}

export interface ReelSoundTrack {
  sourceReelId: string;
  sourceAudioUrl: string;
  title: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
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
  soundTrack?: ReelSoundTrack;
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

export type AiReelCategory = 'abu_sarhan' | 'couples' | 'comedy' | 'witty';
export type AiReelMood = 'upbeat' | 'chill' | 'dramatic' | 'sarcastic';

export interface AiReelPayload {
  category: AiReelCategory;
  categoryAr: string;
  categoryEn: string;
  speakerA?: string;
  lineA: string;
  speakerB?: string;
  lineB?: string;
  punchline: string;
  emoji: string;
  gradient: string;
  audioMood: AiReelMood;
  isAiGenerated: true;
}

export interface BackgroundUploadJob {
  id: string;
  kind: 'post' | 'reel' | 'story';
  mediaType: 'image' | 'video' | 'text';
  previewUrl: string;
  progress: number;
  status: 'uploading' | 'publishing' | 'done' | 'error';
  errorMessage?: string;
  caption?: string;
}

export interface RepostMeta {
  postId: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  originalCaption?: string;
  originalType: 'post' | 'reel';
  originalCreatedAt?: number;
}

export interface PostItem {
  id: string;
  userId: string;
  type: 'post' | 'reel';
  mediaUrl: string;
  mediaType: 'image' | 'video' | 'ai_reel';
  caption: string;
  aiReel?: AiReelPayload;
  isAiCatalog?: boolean;
  trimStart?: number;
  trimEnd?: number;
  soundTrack?: ReelSoundTrack;
  repostOf?: RepostMeta;
  repostNote?: string;
  repostedBy?: Record<string, boolean>;
  repostsCount?: number;
  likes: Record<string, boolean>;
  baseLikesCount?: number;
  comments?: Record<string, PostComment>;
  sharesCount: number;
  viewsCount?: number;
  viewedBy?: Record<string, boolean>;
  autoBoosted?: boolean;
  createdAt: number;
}

export type ChatThemeId =
  | 'default'
  | 'love'
  | 'lollipop'
  | 'ocean'
  | 'lavender'
  | 'sunset'
  | 'midnight'
  | 'emerald'
  | 'crimson'
  | 'amber'
  | 'monochrome';

export interface ChatMessage {
  id: string;
  senderId: string;
  text?: string;
  imageUrl?: string;
  videoUrl?: string;
  mediaType?: 'image' | 'video';
  viewOnce?: boolean;
  viewOnceConsumed?: boolean;
  viewedBy?: Record<string, boolean>;
  isSystemAlert?: boolean;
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
    mediaType?: 'image' | 'video' | 'ai_reel';
    mediaUrl?: string;
    caption?: string;
  };
  withdrawalRequest?: {
    method: string;
    amountUsd: number;
    accountInfo: string;
    status: 'pending' | 'approved';
  };
  seen?: boolean;
  seenAt?: number;
  readBy?: Record<string, boolean>;
  localStatus?: 'sending' | 'sent' | 'failed';
  createdAt: number;
}

export interface ChatNote {
  userId: string;
  username: string;
  fullName: string;
  avatar: string;
  verified?: boolean;
  text: string;
  soundTrack?: ReelSoundTrack;
  likes?: Record<string, boolean>;
  createdAt: number;
  expiresAt: number;
}

export interface GroupMemberInfo {
  role: 'creator' | 'member';
  status: 'active' | 'requested';
  addedBy?: string;
  joinedAt: number;
}

export interface GroupChat {
  id: string;
  name: string;
  avatar: string;
  creatorId: string;
  members: Record<string, GroupMemberInfo>;
  messages?: Record<string, ChatMessage>;
  lastReadAt?: Record<string, number>;
  theme?: ChatThemeId;
  wallpapers?: Record<string, string>;
  createdAt: number;
  adminIds?: string[];
  lastMessageText?: string;
  lastMessageAt?: number;
}

export interface ReportItem {
  id: string;
  targetType: 'post' | 'reel' | 'story' | 'user' | 'comment' | 'chat';
  targetId: string;
  targetUserId: string;
  targetUsername?: string;
  targetUserName?: string;
  reporterId: string;
  reporterUsername?: string;
  reporterName?: string;
  reason: string;
  details?: string;
  previewText?: string;
  evidenceUrl?: string;
  status?: 'pending' | 'accepted' | 'rejected';
  resolvedAt?: number;
  createdAt: number;
}

export interface WithdrawalRequest {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  avatar: string;
  method: string;
  walletNumber: string;
  amountUsd: number;
  status: 'pending' | 'paid';
  paidAt?: number;
  createdAt: number;
}

export interface CallSession {
  id: string;
  callerId: string;
  calleeId: string;
  mode: 'audio' | 'video';
  status: 'ringing' | 'connected' | 'ended';
  participants: Record<
    string,
    { name: string; muted?: boolean; cameraOff?: boolean; screenSharing?: boolean }
  >;
  webrtc?: {
    offer?: string;
    answer?: string;
    callerCandidates?: Record<string, string>;
    calleeCandidates?: Record<string, string>;
    renegotiate?: {
      id: string;
      from: string;
      offer: string;
      answer?: string;
    };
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

export interface LiveGuestRequest {
  userId: string;
  username: string;
  fullName: string;
  avatar: string;
  wantsVideo: boolean;
  createdAt: number;
}

export interface LiveActiveGuest {
  userId: string;
  username: string;
  fullName: string;
  avatar: string;
  coverImage?: string;
  muted: boolean;
  cameraOff: boolean;
  screenSharing?: boolean;
  joinedAt: number;
}

export interface LiveBattleState {
  id: string;
  status: 'active' | 'finished';
  hostId: string;
  opponentId: string;
  opponentName: string;
  opponentUsername: string;
  opponentAvatar: string;
  opponentCoverImage?: string;
  durationSec: number;
  startedAt: number;
  endsAt: number;
  hostScore: number;
  opponentScore: number;
  winnerId?: string;
}

export interface LiveBattleInvite {
  id: string;
  streamId: string;
  hostId: string;
  hostName: string;
  hostUsername: string;
  hostAvatar: string;
  targetUserId: string;
  durationSec: number;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
}

export interface LiveStream {
  id: string;
  hostId: string;
  title: string;
  active: boolean;
  viewersCount: number;
  likesCount: number;
  hostCameraOff?: boolean;
  hostMuted?: boolean;
  hostScreenSharing?: boolean;
  hostCoverImage?: string;
  viewerIds?: Record<string, boolean>;
  comments?: Record<string, LiveComment>;
  guestRequests?: Record<string, LiveGuestRequest>;
  activeGuests?: Record<string, LiveActiveGuest>;
  battle?: LiveBattleState | null;
  startedAt: number;
}

export type NotificationType =
  | 'message'
  | 'comment'
  | 'like'
  | 'live'
  | 'follow'
  | 'follow_request'
  | 'call'
  | 'mention'
  | 'repost'
  | 'story_reaction'
  | 'story_question'
  | 'report_result'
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
  officialDecision?: 'accepted' | 'rejected';
  offendingUsername?: string;
  officialMessage?: string;
  read: boolean;
  createdAt: number;
}
