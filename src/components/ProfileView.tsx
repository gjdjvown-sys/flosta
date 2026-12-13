import React, { useMemo, useState } from 'react';
import { useBackHandler } from '../lib/backStack';
import {
  getCloudinaryVideoPosterUrl,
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
import { isSafeUploadFile, sanitizeMediaUrl } from '../lib/urlSafety';
import { FlostaUser, PostItem, SavedSession } from '../types';
import { encodeContactKey, normalizePhone } from './AuthScreen';
import { Avatar, UserNameBadge } from './Avatar';
import {
  BookmarkIcon,
  CloseIcon,
  EyeIcon,
  LiveRadioIcon,
  MenuLinesIcon,
  MoreDotsIcon,
  SparkIcon,
  VerifiedBadge,
  WalletIcon,
} from './Icons';
import { ReportTarget } from './ReportModal';

interface ProfileViewProps {
  profileUser: FlostaUser;
  currentUser: FlostaUser;
  usersMap: Record<string, FlostaUser>;
  posts: PostItem[];
  savedPosts: PostItem[];
  savedAccounts: SavedSession[];
  onToggleFollow: (targetId: string) => void;
  onToggleBlockUser: (targetUserId: string) => Promise<void> | void;
  onOpenReport: (target: ReportTarget) => void;
  onOpenChat: (userId: string) => void;
  onOpenWallet: () => void;
  onOpenAdminRoom?: () => void;
  onOpenSupport?: () => void;
  onStartLive: () => void;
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
  onToggleBlockUser,
  onOpenReport,
  onOpenChat,
  onOpenWallet,
  onOpenAdminRoom,
  onOpenSupport,
  onStartLive,
  onSwitchAccount,
  onOpenAddAccount,
  onLogout,
  onOpenPostDetail,
  onOpenProfile,
}) => {
  const isOwnProfile = profileUser.id === currentUser.id;
  const isFlostaAdmin = isOwnProfile && isPrimaryAdminUser(currentUser);
  const isIdentityLocked = Boolean(
    currentUser.verified || currentUser.identityLocked || currentUser.isOfficial
  );
  const isFollowing = Boolean(currentUser.followingIds?.[profileUser.id]);
  const isBlocked = Boolean(currentUser.blockedIds?.[profileUser.id]);
  const blockedUserIds = Object.keys(currentUser.blockedIds || {}).filter(
    (uid) => Boolean(currentUser.blockedIds?.[uid])
  );

  const [tab, setTab] = useState<'posts' | 'reels' | 'saved'>('posts');
  const [menuOpen, setMenuOpen] = useState(false);
  const [otherOptionsOpen, setOtherOptionsOpen] = useState(false);
  const [blockedListOpen, setBlockedListOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [followListKind, setFollowListKind] = useState<'followers' | 'following' | null>(null);
  const [followSearch, setFollowSearch] = useState('');

  useBackHandler(switcherOpen, () => setSwitcherOpen(false));
  useBackHandler(menuOpen, () => setMenuOpen(false));
  useBackHandler(editOpen, () => setEditOpen(false));
  useBackHandler(blockedListOpen, () => setBlockedListOpen(false));
  useBackHandler(otherOptionsOpen, () => setOtherOptionsOpen(false));
  useBackHandler(Boolean(followListKind), () => setFollowListKind(null));

  // Edit Profile form
  const [fullName, setFullName] = useState(currentUser.fullName);
  const [username, setUsername] = useState(currentUser.username);
  const [email, setEmail] = useState(currentUser.email || '');
  const [phone, setPhone] = useState(currentUser.phone || '');
  const [bio, setBio] = useState(currentUser.bio || '');
  const [avatar, setAvatar] = useState(currentUser.avatar);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);

  const userPosts = posts.filter((p) => p.userId === profileUser.id && p.type === 'post');
  const userReels = posts.filter((p) => p.userId === profileUser.id && p.type === 'reel');

  const displayedItems =
    tab === 'posts' ? userPosts : tab === 'reels' ? userReels : isOwnProfile ? savedPosts : [];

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

      const updates: Record<string, unknown> = {
        [`users/${currentUser.id}/fullName`]: effectiveFullName,
        [`users/${currentUser.id}/username`]: effectiveUsername,
        [`users/${currentUser.id}/bio`]: bio.trim(),
        [`users/${currentUser.id}/avatar`]: avatar,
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
      setEditOpen(false);
    } catch (err) {
      console.error(err);
      setEditError('تعذر حفظ التعديلات الآن.');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = () => {
    setFullName(currentUser.fullName);
    setUsername(currentUser.username);
    setEmail(currentUser.email || '');
    setPhone(currentUser.phone || '');
    setBio(currentUser.bio || '');
    setAvatar(currentUser.avatar);
    setEditError('');
    setEditOpen(true);
  };

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 py-4">
      {/* Top Bar of Profile */}
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2 min-w-0">
          {isOwnProfile ? (
            <button
              type="button"
              onClick={() => setSwitcherOpen(true)}
              className="flex items-center gap-1.5 px-2 py-1 -mr-2 rounded-xl hover:bg-zinc-900 transition-colors cursor-pointer"
              title="التبديل السريع بين الحسابات"
            >
              <UserNameBadge
                name={`@${profileUser.username}`}
                verified={profileUser.verified}
                className="text-base sm:text-lg font-display font-bold text-white"
              />
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                className="w-4 h-4 text-zinc-300 shrink-0"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
              </svg>
            </button>
          ) : (
            <UserNameBadge
              name={`@${profileUser.username}`}
              verified={profileUser.verified}
              className="text-base sm:text-lg font-display font-bold text-white"
            />
          )}
        </div>

        {isOwnProfile ? (
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="القائمة"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-white hover:bg-zinc-900 transition-colors"
          >
            <MenuLinesIcon className="w-6 h-6" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setOtherOptionsOpen(true)}
            aria-label="خيارات الحساب"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-300 hover:text-white hover:bg-zinc-900 transition-colors"
          >
            <MoreDotsIcon className="w-6 h-6" />
          </button>
        )}
      </div>

      {/* Header Stats */}
      <div className="flex items-center gap-5 sm:gap-8 mb-4">
        <Avatar src={profileUser.avatar} name={profileUser.fullName} size="xl" />

        <div className="flex-1 grid grid-cols-3 text-center gap-2">
          <div>
            <p className="text-base sm:text-lg font-bold text-white font-mono-num">
              {userPosts.length + userReels.length}
            </p>
            <p className="text-xs text-zinc-400">منشور</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setFollowSearch('');
              setFollowListKind('followers');
            }}
            className="rounded-xl py-1 hover:bg-zinc-900/70 transition-colors cursor-pointer"
          >
            <p className="text-base sm:text-lg font-bold text-white font-mono-num">
              {formatCompactNumber(
                Math.max(profileUser.followersCount || 0, followerUsers.length)
              )}
            </p>
            <p className="text-xs text-zinc-400">متابع</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setFollowSearch('');
              setFollowListKind('following');
            }}
            className="rounded-xl py-1 hover:bg-zinc-900/70 transition-colors cursor-pointer"
          >
            <p className="text-base sm:text-lg font-bold text-white font-mono-num">
              {followingUsers.length}
            </p>
            <p className="text-xs text-zinc-400">يتابع</p>
          </button>
        </div>
      </div>

      {/* Bio */}
      <div className="space-y-1 mb-4">
        <h2 className="text-sm font-bold text-white">{profileUser.fullName}</h2>
        {profileUser.bio && (
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed whitespace-pre-line">
            {profileUser.bio}
          </p>
        )}
        {isOwnProfile && profileUser.inviteCode && (
          <p className="text-xs text-zinc-400 pt-1">
            كود الدعوة الخاص بك: <span className="font-mono-num text-sky-400">{profileUser.inviteCode}</span>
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
                className="flex-1 h-10 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-white transition-colors"
              >
                تعديل الملف الشخصي
              </button>
              <button
                type="button"
                onClick={onOpenWallet}
                className="flex-1 h-10 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-white transition-colors"
              >
                محفظة فلوستا
              </button>
            </>
          ) : isBlocked ? (
            <div className="w-full p-3 rounded-2xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-400">لقد قمت بحظر هذا الحساب</p>
              <button
                type="button"
                onClick={() => onToggleBlockUser(profileUser.id)}
                className="px-4 h-9 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-emerald-400 transition-colors shrink-0"
              >
                إلغاء الحظر
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onToggleFollow(profileUser.id)}
                className={`flex-1 h-10 rounded-xl text-xs font-semibold transition-colors ${
                  isFollowing
                    ? 'bg-zinc-900 border border-zinc-800 text-white hover:bg-zinc-800'
                    : 'bg-[#0095F6] hover:bg-[#1877F2] text-white'
                }`}
              >
                {isFollowing ? 'تتابعه' : 'متابعة'}
              </button>
              {!profileUser.isVirtualFan && (
                <button
                  type="button"
                  onClick={() => onOpenChat(profileUser.id)}
                  className="flex-1 h-10 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-white transition-colors"
                >
                  مراسلة
                </button>
              )}
            </>
          )}
        </div>

        {/* Exclusive Admin Room Button for @flosta ONLY */}
        {isFlostaAdmin && onOpenAdminRoom && (
          <button
            type="button"
            onClick={onOpenAdminRoom}
            className="w-full h-11 rounded-xl bg-gradient-to-l from-[#0095F6] to-sky-600 hover:from-[#1877F2] hover:to-sky-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg transition-all"
          >
            <VerifiedBadge className="w-4 h-4" />
            <span>غرفة الإدارة الخاصة</span>
          </button>
        )}
      </div>

      {/* Profile Tabs */}
      <div className="grid grid-cols-3 border-t border-zinc-900 mb-1">
        <button
          type="button"
          onClick={() => setTab('posts')}
          className={`py-3 text-xs font-semibold border-t-2 transition-colors ${
            tab === 'posts' ? 'border-white text-white' : 'border-transparent text-zinc-500'
          }`}
        >
          المنشورات
        </button>
        <button
          type="button"
          onClick={() => setTab('reels')}
          className={`py-3 text-xs font-semibold border-t-2 transition-colors ${
            tab === 'reels' ? 'border-white text-white' : 'border-transparent text-zinc-500'
          }`}
        >
          الريلز
        </button>
        {isOwnProfile && (
          <button
            type="button"
            onClick={() => setTab('saved')}
            className={`py-3 text-xs font-semibold border-t-2 transition-colors ${
              tab === 'saved' ? 'border-white text-white' : 'border-transparent text-zinc-500'
            }`}
          >
            المحفوظات
          </button>
        )}
      </div>

      {/* Grid */}
      {displayedItems.length === 0 ? (
        <div className="py-16 text-center text-zinc-500 text-xs">
          {tab === 'saved'
            ? 'لا توجد عناصر محفوظة بعد'
            : tab === 'reels'
            ? 'لا توجد مقاطع ريلز منشورة'
            : 'لا توجد منشورات بعد'}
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
                    ? 'bg-zinc-950 border border-zinc-900 rounded-lg overflow-hidden flex flex-col group'
                    : 'aspect-square bg-zinc-950 overflow-hidden relative group'
                }
              >
                <div
                  className={
                    tab === 'reels'
                      ? 'relative w-full aspect-[9/14] bg-zinc-950 overflow-hidden'
                      : 'relative w-full h-full overflow-hidden'
                  }
                >
                  {item.mediaType === 'video' ? (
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
                      <span className="text-[10px] font-medium text-zinc-200">مشاهدة</span>
                    </div>
                  )}
                </div>

                {tab === 'reels' && isReelCard && (
                  <div className="w-full px-1.5 py-1.5 bg-zinc-950 border-t border-zinc-900 flex items-center justify-center gap-1 text-[11px]">
                    <EyeIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="font-mono-num font-bold text-white">
                      {formatCompactNumber(itemViewsCount)}
                    </span>
                    <span className="text-zinc-400 font-medium">مشاهدة</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* 3-Lines Hamburger Menu Drawer */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-1.5"
          >
            <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto mb-3 sm:hidden" />

            {isFlostaAdmin && onOpenAdminRoom && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenAdminRoom();
                }}
                className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-sm font-bold text-sky-300 transition-colors"
              >
                <span>غرفة الإدارة الخاصة</span>
                <VerifiedBadge className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setSwitcherOpen(true);
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-sm font-medium text-white transition-colors"
            >
              <span>تبديل الحسابات</span>
              <span className="text-xs text-zinc-400 font-mono-num">{savedAccounts.length}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenWallet();
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-sm font-medium text-white transition-colors"
            >
              <span>المحفظة والأرباح</span>
              <WalletIcon className="w-5 h-5 text-zinc-400" />
            </button>

            {onOpenSupport && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSupport();
                }}
                className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-sm font-medium text-white transition-colors"
              >
                <span>فريق الدعم الفني الذكي</span>
                <SparkIcon className="w-5 h-5 text-sky-400" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onStartLive();
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-sm font-medium text-white transition-colors"
            >
              <span>بدء بث مباشر</span>
              <LiveRadioIcon className="w-5 h-5 text-rose-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setTab('saved');
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-sm font-medium text-white transition-colors"
            >
              <span>العناصر المحفوظة</span>
              <BookmarkIcon className="w-5 h-5 text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                openEditModal();
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-sm font-medium text-white transition-colors"
            >
              <span>تعديل الحساب</span>
              <span className="text-xs text-zinc-400" dir="ltr">@{currentUser.username}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setBlockedListOpen(true);
              }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-sm font-medium text-white transition-colors"
            >
              <span>الحسابات المحظورة</span>
              <span className="text-xs text-zinc-400 font-mono-num">{blockedUserIds.length}</span>
            </button>

            <div className="pt-2 border-t border-zinc-900">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
                className="w-full px-4 py-3.5 rounded-xl hover:bg-rose-500/10 text-right text-sm font-semibold text-rose-400 transition-colors"
              >
                تسجيل الخروج
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
              <h3 className="text-sm font-display font-bold text-white">تعديل الملف الشخصي</h3>
              <span className="w-9" />
            </div>

            <form onSubmit={handleSaveProfile} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="flex flex-col items-center gap-2.5">
                <Avatar src={avatar} name={fullName} size="xl" />
                <label className="text-xs font-semibold text-[#0095F6] cursor-pointer hover:underline">
                  {uploadingAvatar ? 'جاري رفع الصورة السحابية...' : 'تغيير الصورة الشخصية'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    disabled={uploadingAvatar}
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {isIdentityLocked && (
                <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-[11px] text-sky-300 leading-relaxed">
                  تم قفل تعديل الاسم الكامل واسم المستخدم بعد التوثيق لحماية هويتك ومنع انتحال الشخصيات.
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs text-zinc-400">الاسم الكامل</label>
                  {isIdentityLocked && (
                    <span className="text-[11px] text-sky-400 font-semibold">مقفل بالتوثيق</span>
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
                  className={`w-full h-11 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus:outline-none focus:border-sky-500 ${
                    isIdentityLocked ? 'opacity-65 cursor-not-allowed' : ''
                  }`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs text-zinc-400">اسم المستخدم</label>
                  {isIdentityLocked && (
                    <span className="text-[11px] text-sky-400 font-semibold">مقفل بالتوثيق</span>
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
                    className={`w-full h-11 pl-3.5 pr-8 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white text-left focus:outline-none focus:border-sky-500 ${
                      isIdentityLocked ? 'opacity-65 cursor-not-allowed' : ''
                    }`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 text-sm">@</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">البريد الإلكتروني (Gmail)</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white text-left focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">رقم الجوال</label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+963..."
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white text-left focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">السيرة الذاتية</label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white resize-none focus:outline-none focus:border-sky-500"
                />
              </div>

              {editError && <p className="text-xs text-rose-400">{editError}</p>}

              <button
                type="submit"
                disabled={saving || uploadingAvatar}
                className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-sm font-semibold transition-colors"
              >
                {saving ? 'جاري الحفظ...' : uploadingAvatar ? 'جاري رفع الصورة...' : 'حفظ التعديلات'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Multi-Account Switcher Modal */}
      {switcherOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setSwitcherOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-900">
              <h3 className="text-sm font-display font-bold text-white">التبديل السريع بين الحسابات</h3>
              <button
                type="button"
                onClick={() => setSwitcherOpen(false)}
                className="text-zinc-400 hover:text-white"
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
                        ? 'bg-zinc-900 border-sky-500/60'
                        : 'bg-zinc-950 border-zinc-800 hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={acc.avatar} name={acc.fullName} size="sm" />
                      <div className="text-right min-w-0">
                        <UserNameBadge name={acc.fullName} verified={acc.verified} className="text-xs font-bold text-white" />
                        <p className="text-[11px] text-zinc-400 truncate" dir="ltr">@{acc.username}</p>
                      </div>
                    </div>
                    <span className={`text-xs font-semibold ${isCurrent ? 'text-sky-400' : 'text-zinc-400'}`}>
                      {isCurrent ? 'نشط الآن' : 'تبديل'}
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
              className="w-full h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-[#0095F6] transition-colors"
            >
              + إضافة حساب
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
            className="w-full sm:max-w-sm bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-1.5"
          >
            <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto mb-2 sm:hidden" />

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
              className="w-full px-4 py-3.5 rounded-xl hover:bg-amber-500/10 text-right text-sm font-semibold text-amber-400 transition-colors"
            >
              الإبلاغ عن الحساب
            </button>

            {!profileUser.isOfficial && (
              <button
                type="button"
                onClick={async () => {
                  setOtherOptionsOpen(false);
                  await onToggleBlockUser(profileUser.id);
                }}
                className={`w-full px-4 py-3.5 rounded-xl text-right text-sm font-semibold transition-colors ${
                  isBlocked
                    ? 'text-emerald-400 hover:bg-emerald-500/10'
                    : 'text-rose-400 hover:bg-rose-500/10'
                }`}
              >
                {isBlocked ? 'إلغاء حظر المستخدم' : 'حظر المستخدم'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setOtherOptionsOpen(false)}
              className="w-full px-4 py-3.5 rounded-xl hover:bg-zinc-900 text-right text-sm text-zinc-400 transition-colors"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Blocked Accounts Management Sheet */}
      {blockedListOpen && isOwnProfile && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setBlockedListOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[75vh] bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-900">
              <h3 className="text-sm font-display font-bold text-white">
                الحسابات المحظورة ({blockedUserIds.length})
              </h3>
              <button
                type="button"
                onClick={() => setBlockedListOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2">
              {blockedUserIds.length === 0 ? (
                <p className="text-center text-xs text-zinc-500 py-10">
                  لا توجد أي حسابات محظورة حالياً
                </p>
              ) : (
                blockedUserIds.map((uid) => {
                  const target = usersMap[uid];
                  if (!target) return null;
                  return (
                    <div
                      key={uid}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={target.avatar} name={target.fullName} size="sm" />
                        <div className="min-w-0">
                          <UserNameBadge
                            name={target.fullName}
                            verified={target.verified}
                            className="text-xs font-bold text-white"
                          />
                          <p className="text-[11px] text-zinc-400 truncate" dir="ltr">
                            @{target.username}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleBlockUser(uid)}
                        className="px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-emerald-400 shrink-0 transition-colors"
                      >
                        إلغاء الحظر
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
      {followListKind && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setFollowListKind(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md h-[76vh] bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-900">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFollowListKind('followers')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    followListKind === 'followers'
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  المتابِعون ({followerUsers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFollowListKind('following')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    followListKind === 'following'
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  يتابع ({followingUsers.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setFollowListKind(null)}
                className="text-zinc-400 hover:text-white"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <input
              type="text"
              value={followSearch}
              onChange={(e) => setFollowSearch(e.target.value)}
              placeholder="ابحث في القائمة..."
              className="w-full h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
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
                        ? 'لا يوجد متابعون في القائمة حالياً'
                        : 'لا يتابع أي حساب حالياً'}
                    </p>
                  );
                }

                return visibleList.map((u) => {
                  const amFollowing = Boolean(currentUser.followingIds?.[u.id]);
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFollowListKind(null);
                          onOpenProfile(u.id);
                        }}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-right"
                      >
                        <Avatar src={u.avatar} name={u.fullName} size="sm" />
                        <div className="min-w-0">
                          <UserNameBadge
                            name={u.fullName}
                            verified={u.verified}
                            className="text-xs font-bold text-white"
                          />
                          <p className="text-[11px] text-zinc-400 truncate" dir="ltr">
                            @{u.username}
                          </p>
                        </div>
                      </button>

                      {u.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => onToggleFollow(u.id)}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                            amFollowing
                              ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700'
                              : 'bg-[#0095F6] hover:bg-[#1877F2] text-white'
                          }`}
                        >
                          {amFollowing ? 'تتابعه' : 'متابعة'}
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
