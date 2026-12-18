import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useBackHandler } from '../lib/backStack';
import {
  getCloudinaryVideoPosterUrl,
  optimizeCloudinaryBannerVideoUrl,
  optimizeCloudinaryVideoUrl,
  uploadToCloudinary,
} from '../lib/cloudinary';
import {
  db,
  encodeUsernameKey,
  formatCompactNumber,
  get,
  isOfficialReservedHandle,
  isPrimaryAdminUser,
  normalizeUsername,
  ref,
  remove,
  set,
  update,
} from '../lib/firebase';
import { useAppPreferences } from '../lib/preferences';
import { isSafeUploadFile, sanitizeMediaUrl } from '../lib/urlSafety';
import { FlostaUser, PostItem, SavedSession } from '../types';
import { encodeContactKey, normalizePhone } from './AuthScreen';
import { Avatar, UserNameBadge } from './Avatar';
import {
  BookmarkIcon,
  CloseIcon,
  CreateIcon,
  EyeIcon,
  GlobeIcon,
  LiveRadioIcon,
  LockIcon,
  MenuLinesIcon,
  MoonIcon,
  MoreDotsIcon,
  SparkIcon,
  SunIcon,
  VerifiedBadge,
  WalletIcon,
} from './Icons';
import { ReportTarget } from './ReportModal';
import {
  applyMentionReplacement,
  extractMentionedUsers,
  getActiveMentionQuery,
  MentionAutocomplete,
  RichMentionText,
} from './RichMentionText';
import { sendPushNotification } from '../services/notifications';

interface ProfileViewProps {
  profileUser: FlostaUser;
  currentUser: FlostaUser;
  usersMap: Record<string, FlostaUser>;
  posts: PostItem[];
  savedPosts: PostItem[];
  savedAccounts: SavedSession[];
  onToggleFollow: (targetId: string) => void;
  onRespondFollowRequest?: (requesterId: string, accept: boolean) => Promise<void> | void;
  onTogglePrivacy?: (nextPrivate: boolean) => Promise<void> | void;
  onToggleBlockUser: (targetUserId: string) => Promise<void> | void;
  onOpenReport: (target: ReportTarget) => void;
  onOpenChat: (userId: string) => void;
  onOpenWallet: () => void;
  onOpenAdminRoom?: () => void;
  onOpenSupport?: () => void;
  onStartLive: () => void;
  onOpenCreate?: () => void;
  onSwitchAccount: (userId: string) => Promise<void>;
  onOpenAddAccount: () => void;
  onLogout: () => void;
  onOpenPostDetail: (post: PostItem) => void;
  onOpenProfile: (userId: string) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profileUser,
  currentUser,
  usersMap,
  posts,
  savedPosts,
  savedAccounts,
  onToggleFollow,
  onRespondFollowRequest,
  onTogglePrivacy,
  onToggleBlockUser,
  onOpenReport,
  onOpenChat,
  onOpenWallet,
  onOpenAdminRoom,
  onOpenSupport,
  onStartLive,
  onOpenCreate,
  onSwitchAccount,
  onOpenAddAccount,
  onLogout,
  onOpenPostDetail,
  onOpenProfile,
}) => {
  const { isDark, toggleTheme, lang, toggleLang, tr } = useAppPreferences();
  const isOwnProfile = profileUser.id === currentUser.id;
  const isFlostaAdmin = isOwnProfile && isPrimaryAdminUser(currentUser);
  const isIdentityLocked = Boolean(
    currentUser.verified || currentUser.identityLocked || currentUser.isOfficial
  );
  const isFollowing = Boolean(currentUser.followingIds?.[profileUser.id]);
  const isFollowRequested = Boolean(profileUser.followRequestIds?.[currentUser.id]);
  const isPrivateAccount = Boolean(profileUser.isPrivate);
  const canViewContent =
    isOwnProfile ||
    !isPrivateAccount ||
    isFollowing ||
    Boolean(profileUser.followerIds?.[currentUser.id]);
  const isBlocked = Boolean(currentUser.blockedIds?.[profileUser.id]);
  const blockedUserIds = Object.keys(currentUser.blockedIds || {}).filter(
    (uid) => Boolean(currentUser.blockedIds?.[uid])
  );

  const [tab, setTab] = useState<'posts' | 'reels' | 'reposts' | 'saved'>('posts');
  const [menuOpen, setMenuOpen] = useState(false);
  const [otherOptionsOpen, setOtherOptionsOpen] = useState(false);
  const [blockedListOpen, setBlockedListOpen] = useState(false);
  const [followRequestsOpen, setFollowRequestsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [followListKind, setFollowListKind] = useState<'followers' | 'following' | null>(null);
  const [followSearch, setFollowSearch] = useState('');
  const [privacySaving, setPrivacySaving] = useState(false);

  useEffect(() => {
    setTab('posts');
  }, [profileUser.id]);

  useBackHandler(tab !== 'posts', () => setTab('posts'));
  useBackHandler(switcherOpen, () => setSwitcherOpen(false));
  useBackHandler(menuOpen, () => setMenuOpen(false));
  useBackHandler(editOpen, () => setEditOpen(false));
  useBackHandler(blockedListOpen, () => setBlockedListOpen(false));
  useBackHandler(followRequestsOpen, () => setFollowRequestsOpen(false));
  useBackHandler(otherOptionsOpen, () => setOtherOptionsOpen(false));
  useBackHandler(Boolean(followListKind), () => setFollowListKind(null));

  useEffect(() => {
    const handleOpenRequests = () => {
      if (isOwnProfile) {
        setFollowRequestsOpen(true);
      }
    };
    window.addEventListener('flosta:open-follow-requests', handleOpenRequests);
    return () => window.removeEventListener('flosta:open-follow-requests', handleOpenRequests);
  }, [isOwnProfile]);

  // Edit Profile form
  const [fullName, setFullName] = useState(currentUser.fullName);
  const [username, setUsername] = useState(currentUser.username);
  const [email, setEmail] = useState(currentUser.email || '');
  const [phone, setPhone] = useState(currentUser.phone || '');
  const [bio, setBio] = useState(currentUser.bio || '');
  const [avatar, setAvatar] = useState(currentUser.avatar);
  const [bannerUrl, setBannerUrl] = useState(currentUser.bannerUrl || '');
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState('');
  const [bannerType, setBannerType] = useState<'image' | 'video'>(
    currentUser.bannerType === 'video' ? 'video' : 'image'
  );
  const [bannerPositionY, setBannerPositionY] = useState<number>(
    typeof currentUser.bannerPositionY === 'number' ? currentUser.bannerPositionY : 50
  );
  const [editIsPrivate, setEditIsPrivate] = useState(Boolean(currentUser.isPrivate));
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);
  const bannerDragRef = useRef<{ startY: number; startPos: number; moved: boolean } | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const bannerUploadSeqRef = useRef(0);
  const bannerBlobUrlRef = useRef<string | null>(null);

  const revokeBannerBlobPreview = () => {
    if (bannerBlobUrlRef.current) {
      URL.revokeObjectURL(bannerBlobUrlRef.current);
      bannerBlobUrlRef.current = null;
    }
    setBannerPreviewUrl('');
  };

  useEffect(() => {
    return () => {
      if (bannerBlobUrlRef.current) {
        URL.revokeObjectURL(bannerBlobUrlRef.current);
        bannerBlobUrlRef.current = null;
      }
    };
  }, []);

  const allUsersList = useMemo(
    () => Object.values(usersMap).filter((u) => !u.isBanned),
    [usersMap]
  );

  const mentionableUsers = useMemo(
    () =>
      allUsersList.filter(
        (u) =>
          !u.isVirtualFan &&
          !currentUser.blockedIds?.[u.id] &&
          !u.blockedIds?.[currentUser.id]
      ),
    [allUsersList, currentUser.blockedIds, currentUser.id]
  );

  const activeBioMentionQuery = editOpen ? getActiveMentionQuery(bio) : null;

  const userPosts = posts.filter((p) => p.userId === profileUser.id && p.type === 'post' && !p.repostOf);
  const userReels = posts.filter((p) => p.userId === profileUser.id && p.type === 'reel' && !p.repostOf);
  const userReposts = posts.filter((p) => p.userId === profileUser.id && Boolean(p.repostOf));

  const displayedItems =
    tab === 'posts'
      ? userPosts
      : tab === 'reels'
      ? userReels
      : tab === 'reposts'
      ? userReposts
      : isOwnProfile
      ? savedPosts
      : [];

  const followerUsers = useMemo(() => {
    const ids = Object.keys(profileUser.followerIds || {}).filter(
      (uid) => Boolean(profileUser.followerIds?.[uid])
    );
    return ids
      .map((uid) => usersMap[uid])
      .filter((u): u is FlostaUser => Boolean(u) && !u.isBanned);
  }, [profileUser.followerIds, usersMap]);

  const followingUsers = useMemo(() => {
    const ids = Object.keys(profileUser.followingIds || {}).filter(
      (uid) => Boolean(profileUser.followingIds?.[uid])
    );
    return ids
      .map((uid) => usersMap[uid])
      .filter((u): u is FlostaUser => Boolean(u) && !u.isBanned);
  }, [profileUser.followingIds, usersMap]);

  const pendingFollowRequestUsers = useMemo(() => {
    const ids = Object.keys(currentUser.followRequestIds || {}).filter(
      (uid) => Boolean(currentUser.followRequestIds?.[uid])
    );
    return ids
      .map((uid) => usersMap[uid])
      .filter(
        (u): u is FlostaUser =>
          Boolean(u) && !u.isBanned && !currentUser.blockedIds?.[u.id]
      );
  }, [currentUser.followRequestIds, currentUser.blockedIds, usersMap]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSafeUploadFile(file, 'image')) {
      setEditError('يرجى اختيار صورة صالحة بصيغة JPG أو PNG أو WebP أو GIF.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setEditError('حجم الصورة كبير جداً (الحد 15 ميجابايت).');
      return;
    }
    setEditError('');
    setUploadingAvatar(true);
    try {
      const cloudUrl = await uploadToCloudinary(file, 'image');
      setAvatar(cloudUrl);
    } catch {
      setEditError('تعذر رفع الصورة الشخصية إلى التخزين السحابي.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const getVideoDurationSec = (file: File): Promise<number> =>
    new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      const cleanup = () => {
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(objectUrl);
      };
      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) ? video.duration : 0;
        cleanup();
        resolve(dur);
      };
      video.onerror = () => {
        cleanup();
        reject(new Error('invalid-video'));
      };
      video.src = objectUrl;
    });

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const mime = (file.type || '').toLowerCase();
    const isVideoFile =
      isSafeUploadFile(file, 'video') ||
      mime.startsWith('video/') ||
      /\.(mp4|webm|mov|m4v|3gp)$/i.test(file.name);
    const isImageFile =
      isSafeUploadFile(file, 'image') ||
      (mime.startsWith('image/') && mime !== 'image/svg+xml') ||
      (/\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name) && mime !== 'image/svg+xml');

    if (!isVideoFile && !isImageFile) {
      setEditError(
        tr(
          'يرجى اختيار صورة أو فيديو صالح للبانر.',
          'Please select a valid image or video file for the banner.'
        )
      );
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setEditError(
        tr(
          'حجم ملف البانر كبير جداً (الحد الأقصى 25 ميجابايت).',
          'Banner file is too large (max 25MB).'
        )
      );
      return;
    }

    setEditError('');

    if (isVideoFile) {
      try {
        const duration = await getVideoDurationSec(file);
        if (duration > 10) {
          setEditError(
            tr(
              'مدة فيديو البانر يجب أن لا تتجاوز 10 ثوانٍ.',
              'Banner video duration must not exceed 10 seconds.'
            )
          );
          return;
        }
      } catch {
        setEditError(
          tr(
            'تعذر قراءة مدة الفيديو، يرجى اختيار ملف فيديو آخر.',
            'Could not read video duration, please choose another video.'
          )
        );
        return;
      }
    }

    // Show immediate local preview right inside Edit Profile before upload completes
    revokeBannerBlobPreview();
    const instantObjectUrl = URL.createObjectURL(file);
    bannerBlobUrlRef.current = instantObjectUrl;
    setBannerPreviewUrl(instantObjectUrl);
    setBannerType(isVideoFile ? 'video' : 'image');
    setBannerPositionY(50);

    const uploadSeq = ++bannerUploadSeqRef.current;
    setUploadingBanner(true);
    try {
      const cloudUrl = await uploadToCloudinary(file, isVideoFile ? 'video' : 'image');
      if (bannerUploadSeqRef.current !== uploadSeq) return;
      setBannerUrl(cloudUrl);
    } catch {
      if (bannerUploadSeqRef.current !== uploadSeq) return;
      revokeBannerBlobPreview();
      setEditError(
        tr(
          'تعذر رفع البانر إلى التخزين السحابي.',
          'Could not upload banner to cloud storage.'
        )
      );
    } finally {
      if (bannerUploadSeqRef.current === uploadSeq) {
        setUploadingBanner(false);
      }
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError('');
    const effectiveUsername = isIdentityLocked
      ? currentUser.username
      : normalizeUsername(username);
    const effectiveFullName = isIdentityLocked ? currentUser.fullName : fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = normalizePhone(phone);

    if (effectiveUsername.length < 3) {
      setEditError('اسم المستخدم يجب أن يكون 3 أحرف إنجليزية على الأقل.');
      return;
    }
    if (!currentUser.isOfficial && isOfficialReservedHandle(effectiveUsername)) {
      setEditError('هذا اليوزر محجوز ومثبت للحسابات الرسمية في فلوستا ولا يمكن استخدامه.');
      return;
    }
    if (isIdentityLocked && (normalizeUsername(username) !== currentUser.username || fullName.trim() !== currentUser.fullName)) {
      setEditError('تم قفل تعديل الاسم الكامل واسم المستخدم بعد التوثيق لمنع انتحال الشخصيات.');
      return;
    }
    if (effectiveFullName.length < 2) {
      setEditError('يرجى كتابة الاسم الكامل.');
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setEditError('صيغة البريد الإلكتروني غير صحيحة.');
      return;
    }
    if (cleanPhone && !/^\+?\d{7,15}$/.test(cleanPhone)) {
      setEditError('صيغة رقم الجوال غير صحيحة.');
      return;
    }

    setSaving(true);
    try {
      if (effectiveUsername !== currentUser.username) {
        const encodedNewUsername = encodeUsernameKey(effectiveUsername);
        const snap = await get(ref(db, `usernames/${encodedNewUsername}`));
        if (snap.exists() && snap.val() !== currentUser.id) {
          setEditError('اسم المستخدم محجوز لحساب آخر، اختر اسماً فريداً.');
          setSaving(false);
          return;
        }
        const allNamesSnap = await get(ref(db, 'usernames'));
        const allNames = (allNamesSnap.val() || {}) as Record<string, string>;
        const canonicalNew = effectiveUsername.replace(/[._,]/g, '');
        const hasLookalike = Object.entries(allNames).some(
          ([existingName, ownerId]) =>
            ownerId !== currentUser.id &&
            existingName.toLowerCase().replace(/[._,]/g, '') === canonicalNew
        );
        if (hasLookalike) {
          setEditError('اسم المستخدم مشابه جداً لحساب آخر، يرجى اختيار اسم مختلف تماماً.');
          setSaving(false);
          return;
        }
        await remove(ref(db, `usernames/${encodeUsernameKey(currentUser.username)}`));
        await set(ref(db, `usernames/${encodedNewUsername}`), currentUser.id);
      }

      if (cleanEmail && cleanEmail !== (currentUser.email || '')) {
        const emailSnap = await get(ref(db, `recoveryContacts/${encodeContactKey(cleanEmail)}`));
        if (emailSnap.exists() && emailSnap.val() !== currentUser.id) {
          setEditError('هذا البريد الإلكتروني مستخدم في حساب آخر.');
          setSaving(false);
          return;
        }
      }

      if (cleanPhone && cleanPhone !== (currentUser.phone || '')) {
        const phoneSnap = await get(ref(db, `recoveryContacts/${encodeContactKey(cleanPhone)}`));
        if (phoneSnap.exists() && phoneSnap.val() !== currentUser.id) {
          setEditError('رقم الجوال هذا مستخدم في حساب آخر.');
          setSaving(false);
          return;
        }
      }

      const clampedBannerY = Math.max(0, Math.min(100, Math.round(bannerPositionY)));
      const updates: Record<string, unknown> = {
        [`users/${currentUser.id}/fullName`]: effectiveFullName,
        [`users/${currentUser.id}/username`]: effectiveUsername,
        [`users/${currentUser.id}/bio`]: bio.trim(),
        [`users/${currentUser.id}/avatar`]: avatar,
        [`users/${currentUser.id}/bannerUrl`]: bannerUrl || null,
        [`users/${currentUser.id}/bannerType`]: bannerUrl ? bannerType : null,
        [`users/${currentUser.id}/bannerPositionY`]: bannerUrl ? clampedBannerY : null,
        [`users/${currentUser.id}/email`]: cleanEmail || null,
        [`users/${currentUser.id}/phone`]: cleanPhone || null,
      };

      if (currentUser.email && currentUser.email !== cleanEmail) {
        updates[`recoveryContacts/${encodeContactKey(currentUser.email)}`] = null;
      }
      if (cleanEmail) {
        updates[`recoveryContacts/${encodeContactKey(cleanEmail)}`] = currentUser.id;
      }
      if (currentUser.phone && currentUser.phone !== cleanPhone) {
        updates[`recoveryContacts/${encodeContactKey(currentUser.phone)}`] = null;
      }
      if (cleanPhone) {
        updates[`recoveryContacts/${encodeContactKey(cleanPhone)}`] = currentUser.id;
      }

      await update(ref(db), updates);

      if (editIsPrivate !== Boolean(currentUser.isPrivate)) {
        if (onTogglePrivacy) {
          await onTogglePrivacy(editIsPrivate);
        } else {
          await update(ref(db, `users/${currentUser.id}`), { isPrivate: editIsPrivate });
        }
      }

      const prevMentionIds = new Set(
        extractMentionedUsers(currentUser.bio || '', allUsersList).map((u) => u.id)
      );
      const newBioMentions = extractMentionedUsers(bio.trim(), allUsersList).filter(
        (u) =>
          u.id !== currentUser.id &&
          !u.isOfficial &&
          !u.isVirtualFan &&
          !prevMentionIds.has(u.id)
      );
      for (const target of newBioMentions) {
        sendPushNotification({
          recipientId: target.id,
          sender: {
            id: currentUser.id,
            fullName: effectiveFullName,
            username: effectiveUsername,
            avatar,
          },
          type: 'mention',
          title: `أشار إليك ${effectiveFullName} (@${effectiveUsername})`,
          body: 'ذكرك في سيرته الذاتية',
          targetId: `bio:${currentUser.id}`,
        }).catch(() => undefined);
      }

      revokeBannerBlobPreview();
      setEditOpen(false);
    } catch (err) {
      console.error(err);
      setEditError(tr('تعذر حفظ التعديلات الآن.', 'Could not save changes right now.'));
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = () => {
    bannerUploadSeqRef.current += 1;
    revokeBannerBlobPreview();
    setUploadingBanner(false);
    setFullName(currentUser.fullName);
    setUsername(currentUser.username);
    setEmail(currentUser.email || '');
    setPhone(currentUser.phone || '');
    setBio(currentUser.bio || '');
    setAvatar(currentUser.avatar);
    setBannerUrl(currentUser.bannerUrl || '');
    setBannerType(currentUser.bannerType === 'video' ? 'video' : 'image');
    setBannerPositionY(
      typeof currentUser.bannerPositionY === 'number' ? currentUser.bannerPositionY : 50
    );
    setEditIsPrivate(Boolean(currentUser.isPrivate));
    setEditError('');
    setEditOpen(true);
  };

  const handleQuickTogglePrivacy = async () => {
    if (privacySaving) return;
    const nextPrivate = !currentUser.isPrivate;
    setPrivacySaving(true);
    try {
      if (onTogglePrivacy) {
        await onTogglePrivacy(nextPrivate);
      } else {
        await update(ref(db, `users/${currentUser.id}`), { isPrivate: nextPrivate });
      }
    } finally {
      setPrivacySaving(false);
    }
  };

  const safeBannerUrl = sanitizeMediaUrl(profileUser.bannerUrl);
  const resolvedBannerPosY =
    typeof profileUser.bannerPositionY === 'number' ? profileUser.bannerPositionY : 50;

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 pb-4 sm:pt-3">
      {/* Full-width 140px Profile Banner with Fixed Top Bar Layered Above */}
      <div className="relative -mx-3 sm:mx-0 w-[calc(100%+1.5rem)] sm:w-full h-[140px] sm:rounded-2xl overflow-hidden bg-zinc-900">
        {/* Banner Layer (z-0, pinned absolute so it never pushes the top bar out) */}
        <div className="absolute inset-0 z-0">
          {safeBannerUrl ? (
            profileUser.bannerType === 'video' ? (
              <video
                src={sanitizeMediaUrl(optimizeCloudinaryBannerVideoUrl(safeBannerUrl))}
                poster={sanitizeMediaUrl(getCloudinaryVideoPosterUrl(safeBannerUrl)) || undefined}
                muted
                autoPlay
                loop
                playsInline
                preload="metadata"
                style={{ objectPosition: `50% ${resolvedBannerPosY}%` }}
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={safeBannerUrl}
                alt={profileUser.fullName}
                referrerPolicy="no-referrer"
                style={{ objectPosition: `50% ${resolvedBannerPosY}%` }}
                className="w-full h-full object-cover"
              />
            )
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#0095F6] via-sky-600 to-indigo-700" />
          )}

          {/* Subtle dark gradient at bottom for avatar/name clarity */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent pointer-events-none" />
        </div>

        {/* Fixed Top Bar Always Visible Over Banner (relative z-20) */}
        <header className="relative z-20 w-full bg-gradient-to-b from-black/70 via-black/35 to-transparent flex items-center justify-between px-3 sm:px-4 pt-2.5 pb-4">
          <div className="flex items-center gap-2 min-w-0">
            {isOwnProfile ? (
              <button
                type="button"
                onClick={() => setSwitcherOpen(true)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-black/25 hover:bg-black/45 text-white backdrop-blur-xs transition-colors cursor-pointer min-w-0"
                title={tr('التبديل السريع بين الحسابات', 'Switch accounts')}
              >
                {isPrivateAccount && <LockIcon className="w-3.5 h-3.5 text-white/95 shrink-0" />}
                <UserNameBadge
                  name={`@${profileUser.username}`}
                  verified={profileUser.verified}
                  className="text-sm sm:text-base font-display font-bold text-white drop-shadow-sm truncate"
                />
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  className="w-4 h-4 text-white/90 shrink-0"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
                </svg>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0 px-2.5 py-1.5 rounded-xl bg-black/25 backdrop-blur-xs">
                {isPrivateAccount && <LockIcon className="w-3.5 h-3.5 text-white/95 shrink-0" />}
                <UserNameBadge
                  name={`@${profileUser.username}`}
                  verified={profileUser.verified}
                  className="text-sm sm:text-base font-display font-bold text-white drop-shadow-sm truncate"
                />
              </div>
            )}
          </div>

          {isOwnProfile ? (
            <div className="flex items-center gap-1.5 shrink-0">
              {pendingFollowRequestUsers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFollowRequestsOpen(true)}
                  className="px-2.5 py-1.5 rounded-xl bg-black/45 hover:bg-black/65 text-[11px] font-bold text-white transition-colors flex items-center gap-1.5 backdrop-blur-xs"
                >
                  <span>{tr('الطلبات', 'Requests')}</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-[#0095F6] text-white text-[10px] font-mono-num">
                    {pendingFollowRequestUsers.length}
                  </span>
                </button>
              )}
              {onOpenCreate && (
                <button
                  type="button"
                  onClick={onOpenCreate}
                  aria-label={tr('إنشاء محتوى جديد', 'Create new post')}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-black/25 hover:bg-black/45 text-white backdrop-blur-xs transition-colors"
                >
                  <CreateIcon className="w-5 h-5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label={tr('الإعدادات والنشاط', 'Settings and activity')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-black/25 hover:bg-black/45 text-white backdrop-blur-xs transition-colors"
              >
                <MenuLinesIcon className="w-5 h-5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setOtherOptionsOpen(true)}
              aria-label={tr('خيارات الحساب', 'Account options')}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-black/25 hover:bg-black/45 text-white backdrop-blur-xs transition-colors shrink-0"
            >
              <MoreDotsIcon className="w-5 h-5" />
            </button>
          )}
        </header>
      </div>

      {/* Header Stats with Overlapping Profile Avatar */}
      <div className="flex items-end sm:items-center gap-4 sm:gap-8 mb-4 -mt-10 relative z-10 px-1">
        <div className="rounded-full p-1 bg-white dark:bg-black shrink-0 shadow-md">
          <Avatar src={profileUser.avatar} name={profileUser.fullName} size="xl" />
        </div>

        <div className="flex-1 grid grid-cols-3 text-center gap-2 pt-11">
          <div>
            <p className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white font-mono-num">
              {canViewContent ? userPosts.length + userReels.length : 0}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{tr('منشور', 'Posts')}</p>
          </div>
          <button
            type="button"
            disabled={!canViewContent}
            onClick={() => {
              if (!canViewContent) return;
              setFollowSearch('');
              setFollowListKind('followers');
            }}
            className={`rounded-xl py-1 transition-colors ${
              canViewContent ? 'hover:bg-zinc-100 dark:hover:bg-zinc-900/70 cursor-pointer' : 'cursor-default'
            }`}
          >
            <p className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white font-mono-num">
              {formatCompactNumber(
                Math.max(profileUser.followersCount || 0, followerUsers.length)
              )}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{tr('متابع', 'Followers')}</p>
          </button>
          <button
            type="button"
            disabled={!canViewContent}
            onClick={() => {
              if (!canViewContent) return;
              setFollowSearch('');
              setFollowListKind('following');
            }}
            className={`rounded-xl py-1 transition-colors ${
              canViewContent ? 'hover:bg-zinc-100 dark:hover:bg-zinc-900/70 cursor-pointer' : 'cursor-default'
            }`}
          >
            <p className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white font-mono-num">
              {followingUsers.length}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{tr('يتابع', 'Following')}</p>
          </button>
        </div>
      </div>

      {/* Bio */}
      <div className="space-y-1 mb-4">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-white">{profileUser.fullName}</h2>
          {isOwnProfile && (
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
              {isPrivateAccount && <LockIcon className="w-3 h-3" />}
              <span>{isPrivateAccount ? tr('حساب خاص', 'Private') : tr('حساب عام', 'Public')}</span>
            </span>
          )}
        </div>
        {profileUser.bio && (
          <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-line emoji-native">
            <RichMentionText
              text={profileUser.bio}
              users={allUsersList}
              onMentionClick={onOpenProfile}
            />
          </p>
        )}
        {isOwnProfile && profileUser.inviteCode && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400 pt-1">
            {tr('كود الدعوة الخاص بك:', 'Your invite code:')}{' '}
            <span className="font-mono-num text-sky-600 dark:text-sky-400">{profileUser.inviteCode}</span>
          </p>
        )}
      </div>

      {/* Action Buttons */}
      <div className="space-y-2 mb-6">
        <div className="flex items-center gap-2">
          {isOwnProfile ? (
            <>
              <button
                type="button"
                onClick={openEditModal}
                className="flex-1 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-900 dark:text-white transition-colors"
              >
                {tr('تعديل الملف الشخصي', 'Edit Profile')}
              </button>
              <button
                type="button"
                onClick={onOpenWallet}
                className="flex-1 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-900 dark:text-white transition-colors"
              >
                {tr('محفظة فلوستا', 'Flosta Wallet')}
              </button>
            </>
          ) : isBlocked ? (
            <div className="w-full p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                {tr('لقد قمت بحظر هذا الحساب', 'You blocked this account')}
              </p>
              <button
                type="button"
                onClick={() => onToggleBlockUser(profileUser.id)}
                className="px-4 h-9 rounded-xl bg-zinc-200 dark:bg-zinc-900 hover:bg-zinc-300 dark:hover:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-xs font-semibold text-emerald-600 dark:text-emerald-400 transition-colors shrink-0"
              >
                {tr('إلغاء الحظر', 'Unblock')}
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onToggleFollow(profileUser.id)}
                className={`flex-1 h-10 rounded-xl text-xs font-semibold transition-colors ${
                  isFollowing || isFollowRequested
                    ? 'bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white hover:bg-zinc-200 dark:hover:bg-zinc-800'
                    : 'bg-[#0095F6] hover:bg-[#1877F2] text-white'
                }`}
              >
                {isFollowing
                  ? tr('تتابعه', 'Following')
                  : isFollowRequested
                  ? tr('تم إرسال الطلب', 'Requested')
                  : tr('متابعة', 'Follow')}
              </button>
              {!profileUser.isVirtualFan && (
                <button
                  type="button"
                  onClick={() => onOpenChat(profileUser.id)}
                  className="flex-1 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-900 dark:text-white transition-colors"
                >
                  {tr('مراسلة', 'Message')}
                </button>
              )}
            </>
          )}
        </div>

        {/* Pending Follow Requests Banner on Own Profile */}
        {isOwnProfile && pendingFollowRequestUsers.length > 0 && (
          <button
            type="button"
            onClick={() => setFollowRequestsOpen(true)}
            className="w-full p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900/70 flex items-center justify-between gap-3 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar
                src={pendingFollowRequestUsers[0]?.avatar}
                name={pendingFollowRequestUsers[0]?.fullName || 'User'}
                size="sm"
              />
              <div className="text-start min-w-0">
                <p className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                  {tr('طلبات المتابعة المعلّقة', 'Pending Follow Requests')}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {pendingFollowRequestUsers.length === 1
                    ? tr(
                        `طلب متابعة من ${pendingFollowRequestUsers[0].fullName}`,
                        `Follow request from ${pendingFollowRequestUsers[0].fullName}`
                      )
                    : tr(
                        `${pendingFollowRequestUsers[0].fullName} و${pendingFollowRequestUsers.length - 1} آخرين`,
                        `${pendingFollowRequestUsers[0].fullName} and ${pendingFollowRequestUsers.length - 1} others`
                      )}
                </p>
              </div>
            </div>
            <span className="px-3 py-1 rounded-xl bg-[#0095F6] text-white text-xs font-bold shrink-0">
              {tr('مراجعة', 'Review')}
            </span>
          </button>
        )}

        {/* Exclusive Admin Room Button for @flosta ONLY */}
        {isFlostaAdmin && onOpenAdminRoom && (
          <button
            type="button"
            onClick={onOpenAdminRoom}
            className="w-full h-11 rounded-xl bg-gradient-to-l from-[#0095F6] to-sky-600 hover:from-[#1877F2] hover:to-sky-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg transition-all"
          >
            <VerifiedBadge className="w-4 h-4" />
            <span>{tr('غرفة الإدارة الخاصة', 'Admin Console')}</span>
          </button>
        )}
      </div>

      {!canViewContent ? (
        <div className="border-t border-zinc-200 dark:border-zinc-900 py-14 px-4 text-center space-y-3">
          <div className="w-16 h-16 mx-auto rounded-full border-2 border-zinc-800 dark:border-zinc-200 flex items-center justify-center text-zinc-900 dark:text-white">
            <LockIcon className="w-7 h-7" />
          </div>
          <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
            {tr('هذا الحساب خاص', 'This account is private')}
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto leading-relaxed">
            {tr(
              'تابع هذا الحساب لمشاهدة صوره ومقاطع الريلز الخاصة به.',
              'Follow this account to see their photos and reels.'
            )}
          </p>
        </div>
      ) : (
        <>
          {/* Profile Tabs */}
          <div className={`grid ${isOwnProfile ? 'grid-cols-4' : 'grid-cols-3'} border-t border-zinc-200 dark:border-zinc-900 mb-1`}>
            <button
              type="button"
              onClick={() => setTab('posts')}
              className={`py-3 text-xs font-semibold border-t-2 transition-colors ${
                tab === 'posts'
                  ? 'border-zinc-900 dark:border-white text-zinc-900 dark:text-white'
                  : 'border-transparent text-zinc-500'
              }`}
            >
              {tr('المنشورات', 'Posts')}
            </button>
            <button
              type="button"
              onClick={() => setTab('reels')}
              className={`py-3 text-xs font-semibold border-t-2 transition-colors ${
                tab === 'reels'
                  ? 'border-zinc-900 dark:border-white text-zinc-900 dark:text-white'
                  : 'border-transparent text-zinc-500'
              }`}
            >
              {tr('الريلز', 'Reels')}
            </button>
            <button
              type="button"
              onClick={() => setTab('reposts')}
              className={`py-3 text-xs font-semibold border-t-2 transition-colors ${
                tab === 'reposts'
                  ? 'border-zinc-900 dark:border-white text-zinc-900 dark:text-white'
                  : 'border-transparent text-zinc-500'
              }`}
            >
              {tr('إعادات النشر', 'Reposts')}
            </button>
            {isOwnProfile && (
              <button
                type="button"
                onClick={() => setTab('saved')}
                className={`py-3 text-xs font-semibold border-t-2 transition-colors ${
                  tab === 'saved'
                    ? 'border-zinc-900 dark:border-white text-zinc-900 dark:text-white'
                    : 'border-transparent text-zinc-500'
                }`}
              >
                {tr('المحفوظات', 'Saved')}
              </button>
            )}
          </div>

          {/* Grid */}
          {displayedItems.length === 0 ? (
            <div className="py-16 text-center text-zinc-500 text-xs">
              {tab === 'saved'
                ? tr('لا توجد عناصر محفوظة بعد', 'No saved items yet')
                : tab === 'reposts'
                ? tr('لا توجد إعادات نشر بعد', 'No reposts yet')
                : tab === 'reels'
                ? tr('لا توجد مقاطع ريلز منشورة', 'No reels published yet')
                : tr('لا توجد منشورات بعد', 'No posts yet')}
            </div>
          ) : (
            <div className={`grid grid-cols-3 ${tab === 'reels' ? 'gap-1.5' : 'gap-1'}`}>
              {displayedItems.map((item) => {
                const itemViewsCount = Math.max(
                  item.viewsCount || 0,
                  Object.keys(item.viewedBy || {}).length
                );
                const isReelCard = tab === 'reels' || item.type === 'reel';
                const showViewOverlay = item.mediaType === 'video' || item.type === 'reel';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenPostDetail(item)}
                    className={
                      tab === 'reels'
                        ? 'bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-900 rounded-lg overflow-hidden flex flex-col group'
                        : 'aspect-square bg-zinc-100 dark:bg-zinc-950 overflow-hidden relative group'
                    }
                  >
                    <div
                      className={
                        tab === 'reels'
                          ? 'relative w-full aspect-[9/14] bg-zinc-100 dark:bg-zinc-950 overflow-hidden'
                          : 'relative w-full h-full overflow-hidden'
                      }
                    >
                      {item.mediaType === 'ai_reel' && item.aiReel ? (
                        <div
                          className="w-full h-full p-2.5 flex flex-col justify-between text-white text-start relative overflow-hidden"
                          style={{ background: item.aiReel.gradient }}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="px-1.5 py-0.5 rounded bg-black/35 text-[9px] font-bold">
                              AI
                            </span>
                            <span className="text-base leading-none">{item.aiReel.emoji}</span>
                          </div>
                          <p className="text-[10px] sm:text-[11px] font-bold leading-snug line-clamp-3 drop-shadow">
                            {item.aiReel.punchline || item.aiReel.lineA}
                          </p>
                        </div>
                      ) : item.mediaType === 'video' ? (
                        <>
                          <video
                            src={sanitizeMediaUrl(optimizeCloudinaryVideoUrl(item.mediaUrl))}
                            poster={sanitizeMediaUrl(getCloudinaryVideoPosterUrl(item.mediaUrl)) || undefined}
                            preload="metadata"
                            muted
                            playsInline
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-2 left-2 w-6 h-6 rounded-full bg-black/60 backdrop-blur-sm border border-white/20 flex items-center justify-center text-white">
                            <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3">
                              <path d="M8 5v14l11-7z" />
                            </svg>
                          </span>
                        </>
                      ) : (
                        <img
                          src={sanitizeMediaUrl(item.mediaUrl)}
                          alt={item.caption}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      )}

                      {tab !== 'reels' && showViewOverlay && (
                        <div className="absolute inset-x-0 bottom-0 px-2 py-1.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center gap-1 text-[11px] font-bold text-white">
                          <EyeIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span className="font-mono-num">{formatCompactNumber(itemViewsCount)}</span>
                          <span className="text-[10px] font-medium text-zinc-200">{tr('مشاهدة', 'views')}</span>
                        </div>
                      )}
                    </div>

                    {tab === 'reels' && isReelCard && (
                      <div className="w-full px-1.5 py-1.5 bg-zinc-100 dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-900 flex items-center justify-center gap-1 text-[11px]">
                        <EyeIcon className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
                        <span className="font-mono-num font-bold text-zinc-900 dark:text-white">
                          {formatCompactNumber(itemViewsCount)}
                        </span>
                        <span className="text-zinc-500 dark:text-zinc-400 font-medium">
                          {tr('مشاهدة', 'views')}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* 3-Lines Hamburger Menu Drawer */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm max-h-[86vh] overflow-y-auto bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-1.5 shadow-2xl"
          >
            <div className="w-10 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mb-2 sm:hidden" />
            <div className="flex items-center justify-between px-2 pb-2 border-b border-zinc-200 dark:border-zinc-900">
              <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
                {tr('الإعدادات والنشاط', 'Settings and activity')}
              </h3>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label={tr('إغلاق', 'Close')}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            {isFlostaAdmin && onOpenAdminRoom && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenAdminRoom();
                }}
                className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-sm font-bold text-sky-600 dark:text-sky-300 transition-colors"
              >
                <span>{tr('غرفة الإدارة الخاصة', 'Admin Console')}</span>
                <VerifiedBadge className="w-5 h-5" />
              </button>
            )}

            {/* Account Privacy Quick Toggle */}
            <button
              type="button"
              disabled={privacySaving}
              onClick={handleQuickTogglePrivacy}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <LockIcon className="w-5 h-5 text-zinc-500 dark:text-zinc-400" />
                <span>{tr('خصوصية الحساب', 'Account Privacy')}</span>
              </span>
              <span
                className={`text-xs font-bold ${
                  currentUser.isPrivate ? 'text-[#0095F6]' : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {currentUser.isPrivate ? tr('خاص', 'Private') : tr('عام', 'Public')}
              </span>
            </button>

            {/* Follow Requests Drawer Trigger */}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setFollowRequestsOpen(true);
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span>{tr('طلبات المتابعة', 'Follow Requests')}</span>
              <span
                className={`text-xs font-mono-num font-bold ${
                  pendingFollowRequestUsers.length > 0
                    ? 'px-2 py-0.5 rounded-full bg-[#0095F6] text-white'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {pendingFollowRequestUsers.length}
              </span>
            </button>

            {/* Theme Quick Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span className="flex items-center gap-2.5">
                {isDark ? (
                  <SunIcon className="w-5 h-5 text-amber-400" />
                ) : (
                  <MoonIcon className="w-5 h-5 text-sky-500" />
                )}
                <span>{tr('المظهر', 'Appearance')}</span>
              </span>
              <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                {isDark ? tr('داكن', 'Dark') : tr('فاتح', 'Light')}
              </span>
            </button>

            {/* Language Quick Toggle */}
            <button
              type="button"
              onClick={toggleLang}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <GlobeIcon className="w-5 h-5 text-[#0095F6]" />
                <span>{tr('اللغة', 'Language')}</span>
              </span>
              <span className="text-xs font-semibold text-[#0095F6]">
                {lang === 'ar' ? 'العربية' : 'English'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setSwitcherOpen(true);
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span>{tr('تبديل الحسابات', 'Switch Accounts')}</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono-num">{savedAccounts.length}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenWallet();
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span>{tr('المحفظة والأرباح', 'Wallet & Earnings')}</span>
              <WalletIcon className="w-5 h-5 text-zinc-500 dark:text-zinc-400" />
            </button>

            {onOpenSupport && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSupport();
                }}
                className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
              >
                <span>{tr('فريق الدعم الفني الذكي', 'AI Support Team')}</span>
                <SparkIcon className="w-5 h-5 text-sky-500 dark:text-sky-400" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onStartLive();
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span>{tr('بدء بث مباشر', 'Go Live')}</span>
              <LiveRadioIcon className="w-5 h-5 text-rose-500 dark:text-rose-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setTab('saved');
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span>{tr('العناصر المحفوظة', 'Saved Items')}</span>
              <BookmarkIcon className="w-5 h-5 text-zinc-500 dark:text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                openEditModal();
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span>{tr('تعديل الحساب', 'Edit Account')}</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400" dir="ltr">@{currentUser.username}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setBlockedListOpen(true);
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-sm font-medium text-zinc-900 dark:text-white transition-colors"
            >
              <span>{tr('الحسابات المحظورة', 'Blocked Accounts')}</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono-num">{blockedUserIds.length}</span>
            </button>

            <div className="pt-2 border-t border-zinc-200 dark:border-zinc-900">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
                className="w-full px-4 py-3.5 rounded-xl hover:bg-rose-500/10 text-start text-sm font-semibold text-rose-500 dark:text-rose-400 transition-colors"
              >
                {tr('تسجيل الخروج', 'Log Out')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Follow Requests Inbox Sheet */}
      {followRequestsOpen && isOwnProfile && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setFollowRequestsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[78vh] bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 flex flex-col gap-3 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-900">
              <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
                {tr('طلبات المتابعة', 'Follow Requests')} ({pendingFollowRequestUsers.length})
              </h3>
              <button
                type="button"
                onClick={() => setFollowRequestsOpen(false)}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2">
              {pendingFollowRequestUsers.length === 0 ? (
                <p className="text-center text-xs text-zinc-500 py-10">
                  {tr('لا توجد طلبات متابعة معلّقة حالياً', 'No pending follow requests')}
                </p>
              ) : (
                pendingFollowRequestUsers.map((reqUser) => (
                  <div
                    key={reqUser.id}
                    className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setFollowRequestsOpen(false);
                        onOpenProfile(reqUser.id);
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-start"
                    >
                      <Avatar src={reqUser.avatar} name={reqUser.fullName} size="sm" />
                      <div className="min-w-0">
                        <UserNameBadge
                          name={reqUser.fullName}
                          verified={reqUser.verified}
                          className="text-xs font-bold text-zinc-900 dark:text-white"
                        />
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate" dir="ltr">
                          @{reqUser.username}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onRespondFollowRequest?.(reqUser.id, true)}
                        className="px-3 py-1.5 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-semibold transition-colors"
                      >
                        {tr('قبول', 'Confirm')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRespondFollowRequest?.(reqUser.id, false)}
                        className="px-3 py-1.5 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-semibold transition-colors"
                      >
                        {tr('حذف', 'Delete')}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
              <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
                {tr('تعديل الملف الشخصي', 'Edit Profile')}
              </h3>
              <span className="w-9" />
            </div>

            <form onSubmit={handleSaveProfile} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="flex flex-col items-center gap-2.5">
                <Avatar src={avatar} name={fullName} size="xl" />
                <label className="text-xs font-semibold text-[#0095F6] cursor-pointer hover:underline">
                  {uploadingAvatar
                    ? tr('جاري رفع الصورة السحابية...', 'Uploading avatar...')
                    : tr('تغيير الصورة الشخصية', 'Change Profile Photo')}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    disabled={uploadingAvatar}
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {/* Profile Banner (Direct One-Tap Picker + Instant Inline Preview + Crop Slider) */}
              {(() => {
                const activeEditBannerSrc = bannerPreviewUrl || sanitizeMediaUrl(bannerUrl);
                return (
                  <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                    <input
                      ref={bannerInputRef}
                      type="file"
                      accept="image/*,video/*"
                      onChange={handleBannerUpload}
                      className="hidden"
                    />

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={uploadingBanner}
                        onClick={() => bannerInputRef.current?.click()}
                        className="text-xs font-semibold text-[#0095F6] hover:underline disabled:opacity-60"
                      >
                        {uploadingBanner
                          ? tr('جاري رفع البانر...', 'Uploading banner...')
                          : tr('تغيير البانر', 'Change Banner')}
                      </button>

                      {activeEditBannerSrc && (
                        <button
                          type="button"
                          onClick={() => {
                            bannerUploadSeqRef.current += 1;
                            revokeBannerBlobPreview();
                            setUploadingBanner(false);
                            setBannerUrl('');
                            setBannerPositionY(50);
                          }}
                          className="text-xs font-semibold text-rose-500 dark:text-rose-400 hover:underline"
                        >
                          {tr('إزالة البانر', 'Remove Banner')}
                        </button>
                      )}
                    </div>

                    {activeEditBannerSrc ? (
                      <>
                        <div
                          onPointerDown={(e) => {
                            e.currentTarget.setPointerCapture(e.pointerId);
                            bannerDragRef.current = {
                              startY: e.clientY,
                              startPos: bannerPositionY,
                              moved: false,
                            };
                          }}
                          onPointerMove={(e) => {
                            if (!bannerDragRef.current) return;
                            const deltaY = e.clientY - bannerDragRef.current.startY;
                            if (Math.abs(deltaY) > 3) {
                              bannerDragRef.current.moved = true;
                            }
                            const nextPos = Math.max(
                              0,
                              Math.min(100, Math.round(bannerDragRef.current.startPos - deltaY * 0.55))
                            );
                            setBannerPositionY(nextPos);
                          }}
                          onPointerUp={() => {
                            const wasMoved = Boolean(bannerDragRef.current?.moved);
                            bannerDragRef.current = null;
                            if (!wasMoved && !uploadingBanner) {
                              bannerInputRef.current?.click();
                            }
                          }}
                          onPointerCancel={() => {
                            bannerDragRef.current = null;
                          }}
                          className="relative w-full h-[140px] rounded-xl overflow-hidden bg-zinc-900 border border-zinc-200 dark:border-zinc-700 touch-none cursor-ns-resize select-none"
                        >
                          {bannerType === 'video' ? (
                            <video
                              src={
                                bannerPreviewUrl
                                  ? bannerPreviewUrl
                                  : sanitizeMediaUrl(optimizeCloudinaryBannerVideoUrl(activeEditBannerSrc))
                              }
                              poster={
                                bannerPreviewUrl
                                  ? undefined
                                  : sanitizeMediaUrl(getCloudinaryVideoPosterUrl(activeEditBannerSrc)) || undefined
                              }
                              muted
                              autoPlay
                              loop
                              playsInline
                              preload="metadata"
                              style={{ objectPosition: `50% ${bannerPositionY}%` }}
                              className="w-full h-full object-cover pointer-events-none"
                            />
                          ) : (
                            <img
                              src={activeEditBannerSrc}
                              alt={fullName}
                              referrerPolicy="no-referrer"
                              style={{ objectPosition: `50% ${bannerPositionY}%` }}
                              className="w-full h-full object-cover pointer-events-none"
                            />
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/25 pointer-events-none" />
                          <div className="absolute bottom-2 inset-x-2 flex items-center justify-between text-[10px] font-semibold text-white/90 pointer-events-none">
                            <span className="px-2 py-0.5 rounded-md bg-black/50">
                              {uploadingBanner
                                ? tr('جاري الرفع السحابي...', 'Uploading...')
                                : tr('اسحب للأعلى/الأسفل لضبط القص', 'Drag up/down to adjust crop')}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-black/50 font-mono-num">
                              {bannerPositionY}%
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 shrink-0">
                            {tr('الموضع العمودي', 'Vertical Crop')}
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={bannerPositionY}
                            onChange={(e) => setBannerPositionY(Number(e.target.value))}
                            className="w-full accent-[#0095F6] cursor-pointer"
                          />
                        </div>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={uploadingBanner}
                        onClick={() => bannerInputRef.current?.click()}
                        className="relative w-full h-[140px] rounded-xl overflow-hidden bg-gradient-to-br from-[#0095F6]/20 via-sky-500/15 to-indigo-600/20 border border-dashed border-sky-500/45 flex flex-col items-center justify-center gap-1.5 text-center hover:border-sky-400 transition-colors cursor-pointer"
                      >
                        <span className="text-xs font-bold text-[#0095F6]">
                          {tr('+ اضغط لإضافة بانر (صورة أو فيديو)', '+ Tap to add Banner (Photo or Video)')}
                        </span>
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {tr('يفتح المعرض مباشرةً بلمسة واحدة', 'Opens gallery in one tap')}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })()}

              {isIdentityLocked && (
                <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-[11px] text-sky-600 dark:text-sky-300 leading-relaxed">
                  {tr(
                    'تم قفل تعديل الاسم الكامل واسم المستخدم بعد التوثيق لحماية هويتك ومنع انتحال الشخصيات.',
                    'Full name and username are locked after verification to protect your identity.'
                  )}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400">
                    {tr('الاسم الكامل', 'Full Name')}
                  </label>
                  {isIdentityLocked && (
                    <span className="text-[11px] text-sky-500 dark:text-sky-400 font-semibold">
                      {tr('مقفل بالتوثيق', 'Verified Lock')}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={fullName}
                  readOnly={isIdentityLocked}
                  onChange={(e) => {
                    if (!isIdentityLocked) setFullName(e.target.value);
                  }}
                  required
                  className={`w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-sky-500 ${
                    isIdentityLocked ? 'opacity-65 cursor-not-allowed' : ''
                  }`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400">
                    {tr('اسم المستخدم', 'Username')}
                  </label>
                  {isIdentityLocked && (
                    <span className="text-[11px] text-sky-500 dark:text-sky-400 font-semibold">
                      {tr('مقفل بالتوثيق', 'Verified Lock')}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    dir="ltr"
                    value={username}
                    readOnly={isIdentityLocked}
                    onChange={(e) => {
                      if (!isIdentityLocked) setUsername(e.target.value);
                    }}
                    required
                    className={`w-full h-11 pl-3.5 pr-8 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white text-left focus:outline-none focus:border-sky-500 ${
                      isIdentityLocked ? 'opacity-65 cursor-not-allowed' : ''
                    }`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 text-sm">@</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                    {tr('البريد الإلكتروني (Gmail)', 'Email (Gmail)')}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white text-left focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                    {tr('رقم الجوال', 'Phone Number')}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+963..."
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white text-left focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                  {tr('السيرة الذاتية (اكتب @ للمنشن)', 'Bio (type @ to mention)')}
                </label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder={tr('اكتب نبذة عنك أو اذكر حسابات بـ @username...', 'Write a bio or mention @username...')}
                  className="w-full p-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 emoji-native resize-none focus:outline-none focus:border-sky-500"
                />
                {activeBioMentionQuery !== null && (
                  <div className="mt-2">
                    <MentionAutocomplete
                      query={activeBioMentionQuery}
                      users={mentionableUsers}
                      excludeUserId={currentUser.id}
                      onSelect={(u) => setBio((prev) => applyMentionReplacement(prev, u.username))}
                    />
                  </div>
                )}
              </div>

              {/* Account Privacy Setting Inside Edit Profile */}
              <button
                type="button"
                onClick={() => setEditIsPrivate((prev) => !prev)}
                className="w-full p-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 text-start transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <LockIcon className="w-5 h-5 text-zinc-600 dark:text-zinc-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-zinc-900 dark:text-white">
                      {tr('حساب خاص', 'Private Account')}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {editIsPrivate
                        ? tr('المتابعون الموافق عليهم فقط يشاهدون محتواك', 'Only approved followers can see your content')
                        : tr('يمكن للجميع مشاهدة منشوراتك وقصصك', 'Anyone can see your posts and stories')}
                    </p>
                  </div>
                </div>
                <span
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                    editIsPrivate ? 'bg-[#0095F6] justify-end' : 'bg-zinc-300 dark:bg-zinc-700 justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow" />
                </span>
              </button>

              {editError && <p className="text-xs text-rose-500 dark:text-rose-400">{editError}</p>}

              <button
                type="submit"
                disabled={saving || uploadingAvatar || uploadingBanner}
                className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-sm font-semibold transition-colors"
              >
                {saving
                  ? tr('جاري الحفظ...', 'Saving...')
                  : uploadingAvatar || uploadingBanner
                  ? tr('جاري الرفع...', 'Uploading...')
                  : tr('حفظ التعديلات', 'Save Changes')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Multi-Account Switcher Modal */}
      {switcherOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setSwitcherOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-900">
              <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
                {tr('التبديل السريع بين الحسابات', 'Switch Accounts')}
              </h3>
              <button
                type="button"
                onClick={() => setSwitcherOpen(false)}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {savedAccounts.map((acc) => {
                const isCurrent = acc.id === currentUser.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={async () => {
                      if (!isCurrent) {
                        await onSwitchAccount(acc.id);
                      }
                      setSwitcherOpen(false);
                    }}
                    className={`w-full flex items-center justify-between p-3 rounded-xl border transition-colors ${
                      isCurrent
                        ? 'bg-zinc-100 dark:bg-zinc-900 border-sky-500/60'
                        : 'bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={acc.avatar} name={acc.fullName} size="sm" />
                      <div className="text-start min-w-0">
                        <UserNameBadge name={acc.fullName} verified={acc.verified} className="text-xs font-bold text-zinc-900 dark:text-white" />
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate" dir="ltr">@{acc.username}</p>
                      </div>
                    </div>
                    <span className={`text-xs font-semibold ${isCurrent ? 'text-sky-500 dark:text-sky-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
                      {isCurrent ? tr('نشط الآن', 'Active') : tr('تبديل', 'Switch')}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                onOpenAddAccount();
              }}
              className="w-full h-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-[#0095F6] transition-colors"
            >
              {tr('+ إضافة حساب جديد', '+ Add New Account')}
            </button>
          </div>
        </div>
      )}

      {/* Other User Profile Options Sheet (Block & Report like Instagram) */}
      {otherOptionsOpen && !isOwnProfile && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setOtherOptionsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-1.5 shadow-2xl"
          >
            <div className="w-10 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mb-2 sm:hidden" />

            <button
              type="button"
              onClick={() => {
                setOtherOptionsOpen(false);
                onOpenReport({
                  targetType: 'user',
                  targetId: profileUser.id,
                  targetUserId: profileUser.id,
                  targetUserName: profileUser.fullName,
                  targetUsername: profileUser.username,
                });
              }}
              className="w-full px-4 py-3.5 rounded-xl hover:bg-amber-500/10 text-start text-sm font-semibold text-amber-500 dark:text-amber-400 transition-colors"
            >
              {tr('الإبلاغ عن الحساب', 'Report Account')}
            </button>

            {!profileUser.isOfficial && (
              <button
                type="button"
                onClick={async () => {
                  setOtherOptionsOpen(false);
                  await onToggleBlockUser(profileUser.id);
                }}
                className={`w-full px-4 py-3.5 rounded-xl text-start text-sm font-semibold transition-colors ${
                  isBlocked
                    ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                    : 'text-rose-500 dark:text-rose-400 hover:bg-rose-500/10'
                }`}
              >
                {isBlocked ? tr('إلغاء حظر المستخدم', 'Unblock User') : tr('حظر المستخدم', 'Block User')}
              </button>
            )}

            <button
              type="button"
              onClick={() => setOtherOptionsOpen(false)}
              className="w-full px-4 py-3.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 text-start text-sm text-zinc-500 dark:text-zinc-400 transition-colors"
            >
              {tr('إلغاء', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Blocked Accounts Management Sheet */}
      {blockedListOpen && isOwnProfile && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setBlockedListOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[75vh] bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 flex flex-col gap-3 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-900">
              <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
                {tr('الحسابات المحظورة', 'Blocked Accounts')} ({blockedUserIds.length})
              </h3>
              <button
                type="button"
                onClick={() => setBlockedListOpen(false)}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2">
              {blockedUserIds.length === 0 ? (
                <p className="text-center text-xs text-zinc-500 py-10">
                  {tr('لا توجد أي حسابات محظورة حالياً', 'No blocked accounts')}
                </p>
              ) : (
                blockedUserIds.map((uid) => {
                  const target = usersMap[uid];
                  if (!target) return null;
                  return (
                    <div
                      key={uid}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={target.avatar} name={target.fullName} size="sm" />
                        <div className="min-w-0">
                          <UserNameBadge
                            name={target.fullName}
                            verified={target.verified}
                            className="text-xs font-bold text-zinc-900 dark:text-white"
                          />
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate" dir="ltr">
                            @{target.username}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleBlockUser(uid)}
                        className="px-3.5 py-1.5 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0 transition-colors"
                      >
                        {tr('إلغاء الحظر', 'Unblock')}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Followers / Following Interactive Modal */}
      {followListKind && canViewContent && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setFollowListKind(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md h-[76vh] bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 flex flex-col gap-3 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-900">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFollowListKind('followers')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    followListKind === 'followers'
                      ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-white'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {tr('المتابِعون', 'Followers')} ({followerUsers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFollowListKind('following')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    followListKind === 'following'
                      ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-white'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {tr('يتابع', 'Following')} ({followingUsers.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setFollowListKind(null)}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <input
              type="text"
              value={followSearch}
              onChange={(e) => setFollowSearch(e.target.value)}
              placeholder={tr('ابحث في القائمة...', 'Search list...')}
              className="w-full h-9 px-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-700"
            />

            <div className="flex-1 overflow-y-auto space-y-2">
              {(() => {
                const rawList =
                  followListKind === 'followers' ? followerUsers : followingUsers;
                const q = followSearch.trim().toLowerCase().replace(/^@+/, '');
                const visibleList = q
                  ? rawList.filter(
                      (u) =>
                        u.fullName.toLowerCase().includes(q) ||
                        u.username.toLowerCase().includes(q)
                    )
                  : rawList;

                if (visibleList.length === 0) {
                  return (
                    <p className="text-center text-xs text-zinc-500 py-12">
                      {followListKind === 'followers'
                        ? tr('لا يوجد متابعون في القائمة حالياً', 'No followers yet')
                        : tr('لا يتابع أي حساب حالياً', 'Not following anyone yet')}
                    </p>
                  );
                }

                return visibleList.map((u) => {
                  const amFollowing = Boolean(currentUser.followingIds?.[u.id]);
                  const amRequested = Boolean(u.followRequestIds?.[currentUser.id]);
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800/80"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFollowListKind(null);
                          onOpenProfile(u.id);
                        }}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-start"
                      >
                        <Avatar src={u.avatar} name={u.fullName} size="sm" />
                        <div className="min-w-0">
                          <UserNameBadge
                            name={u.fullName}
                            verified={u.verified}
                            className="text-xs font-bold text-zinc-900 dark:text-white"
                          />
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate" dir="ltr">
                            @{u.username}
                          </p>
                        </div>
                      </button>

                      {u.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => onToggleFollow(u.id)}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                            amFollowing || amRequested
                              ? 'bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700'
                              : 'bg-[#0095F6] hover:bg-[#1877F2] text-white'
                          }`}
                        >
                          {amFollowing
                            ? tr('تتابعه', 'Following')
                            : amRequested
                            ? tr('تم الطلب', 'Requested')
                            : tr('متابعة', 'Follow')}
                        </button>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
