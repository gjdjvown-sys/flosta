import React, { useEffect, useRef, useState } from 'react';
import {
  db,
  onValue,
  push,
  ref,
  runTransaction,
  set,
  update,
} from '../lib/firebase';
import { FlostaUser, LiveComment, LiveStream } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import {
  CloseIcon,
  CoinIcon,
  GiftBoxIcon,
  HeartIcon,
  SendArrowIcon,
  ShareIcon,
} from './Icons';

interface LiveStreamModalProps {
  stream: LiveStream;
  currentUser: FlostaUser;
  usersMap: Record<string, FlostaUser>;
  onClose: () => void;
  onShareLive: (stream: LiveStream) => void;
}

const VIRTUAL_GIFTS = [
  { id: 'rose', name: 'وردة فلوستا', coins: 1 },
  { id: 'coffee', name: 'فنجان قهوة', coins: 15 },
  { id: 'crown', name: 'تاج ذهبي', coins: 75 },
  { id: 'star', name: 'نجمة السماء', coins: 199 },
  { id: 'car', name: 'سيارة فاخرة', coins: 349 },
  { id: 'palace', name: 'قصر فلوستا', coins: 499 },
];

interface FlyingHeart {
  id: number;
  offsetX: number;
}

export const LiveStreamModal: React.FC<LiveStreamModalProps> = ({
  stream,
  currentUser,
  usersMap,
  onClose,
  onShareLive,
}) => {
  const [liveData, setLiveData] = useState<LiveStream>(stream);
  const [commentText, setCommentText] = useState('');
  const [giftDrawerOpen, setGiftDrawerOpen] = useState(false);
  const [hearts, setHearts] = useState<FlyingHeart[]>([]);
  const [activeGiftBanner, setActiveGiftBanner] = useState<{
    senderName: string;
    giftName: string;
    coins: number;
  } | null>(null);
  const [giftError, setGiftError] = useState('');
  const [hostCameraReady, setHostCameraReady] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const isHost = stream.hostId === currentUser.id;
  const host = usersMap[stream.hostId];

  useEffect(() => {
    const streamRef = ref(db, `liveStreams/${stream.id}`);
    const unsub = onValue(streamRef, (snap) => {
      const val = snap.val() as LiveStream | null;
      if (!val || !val.active) {
        onClose();
        return;
      }
      setLiveData(val);
    });

    if (!isHost) {
      runTransaction(ref(db, `liveStreams/${stream.id}/viewersCount`), (c) => (c || 0) + 1);
    }

    return () => {
      unsub();
      if (!isHost) {
        runTransaction(ref(db, `liveStreams/${stream.id}/viewersCount`), (c) =>
          Math.max(1, (c || 1) - 1)
        );
      }
    };
  }, [stream.id, isHost]);

  useEffect(() => {
    if (!isHost) return;
    let active = true;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'user' }, audio: true })
      .then((media) => {
        if (!active) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = media;
        const activeSettings = media.getVideoTracks()[0]?.getSettings?.();
        if (activeSettings?.facingMode === 'environment') {
          setFacingMode('environment');
        }
        setHostCameraReady(true);
      })
      .catch(() => {
        if (active) setHostCameraReady(false);
      });

    return () => {
      active = false;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [isHost]);

  useEffect(() => {
    if (hostCameraReady && videoRef.current && localStreamRef.current) {
      videoRef.current.srcObject = localStreamRef.current;
      videoRef.current.play().catch(() => undefined);
    }
  }, [hostCameraReady, facingMode]);

  const handleFlipHostCamera = async () => {
    const nextMode: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextMedia = await navigator.mediaDevices?.getUserMedia({
        video: { facingMode: nextMode },
        audio: false,
      });
      const nextTrack = nextMedia?.getVideoTracks()[0];
      if (!nextTrack) return;

      const currentStream = localStreamRef.current;
      if (currentStream) {
        currentStream.getVideoTracks().forEach((t) => {
          t.stop();
          currentStream.removeTrack(t);
        });
        currentStream.addTrack(nextTrack);
      } else {
        localStreamRef.current = nextMedia;
      }

      setFacingMode(nextMode);
      if (videoRef.current && localStreamRef.current) {
        videoRef.current.srcObject = localStreamRef.current;
        videoRef.current.play().catch(() => undefined);
      }
    } catch {
      // Ignore if device has only a single camera
    }
  };

  const handleFastTapLike = async () => {
    const id = Date.now() + Math.random();
    const offsetX = Math.floor(Math.random() * 54) - 27;
    setHearts((prev) => [...prev.slice(-16), { id, offsetX }]);
    window.setTimeout(() => {
      setHearts((prev) => prev.filter((h) => h.id !== id));
    }, 2200);

    try {
      await runTransaction(ref(db, `liveStreams/${stream.id}/likesCount`), (c) => (c || 0) + 1);
    } catch {
      // Ignore transient network hiccup on like burst
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed) return;
    const cRef = push(ref(db, `liveStreams/${stream.id}/comments`));
    const item: LiveComment = {
      id: cRef.key || String(Date.now()),
      userId: currentUser.id,
      username: currentUser.username,
      fullName: currentUser.fullName,
      avatar: currentUser.avatar,
      text: trimmed,
      createdAt: Date.now(),
    };
    setCommentText('');
    try {
      await set(cRef, item);
    } catch {
      setCommentText(trimmed);
    }
  };

  const handleSendGift = async (gift: { id: string; name: string; coins: number }) => {
    setGiftError('');
    if ((currentUser.coins || 0) < gift.coins) {
      setGiftError('رصيد العملات الذهبية غير كافٍ. حول نقاطك من المحفظة إلى عملات ذهبية.');
      return;
    }

    try {
      await update(ref(db, `users/${currentUser.id}`), {
        coins: (currentUser.coins || 0) - gift.coins,
      });

      if (host && host.id !== currentUser.id) {
        await runTransaction(ref(db, `users/${host.id}/coins`), (c) => (c || 0) + gift.coins);
      }

      const cRef = push(ref(db, `liveStreams/${stream.id}/comments`));
      await set(cRef, {
        id: cRef.key || String(Date.now()),
        userId: currentUser.id,
        username: currentUser.username,
        fullName: currentUser.fullName,
        avatar: currentUser.avatar,
        text: `أرسل هدية ${gift.name} (${gift.coins} عملة ذهبية)`,
        isGift: true,
        giftName: gift.name,
        giftCoins: gift.coins,
        createdAt: Date.now(),
      });

      setActiveGiftBanner({
        senderName: currentUser.fullName,
        giftName: gift.name,
        coins: gift.coins,
      });
      window.setTimeout(() => setActiveGiftBanner(null), 3500);
      setGiftDrawerOpen(false);
    } catch {
      setGiftError('تعذر إرسال الهدية الآن، حاول مجدداً.');
    }
  };

  const handleEndOrLeave = async () => {
    if (isHost) {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      await update(ref(db, `liveStreams/${stream.id}`), { active: false }).catch(() => undefined);
    }
    onClose();
  };

  const commentsList = Object.values(liveData.comments || {})
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-18);

  return (
    <div className="fixed inset-0 z-50 bg-black flex items-center justify-center">
      <div className="relative w-full h-full sm:max-w-[440px] sm:h-[92vh] sm:rounded-3xl overflow-hidden bg-zinc-950 border border-zinc-800 select-none">
        {/* Video or Ambient Backdrop */}
        <div onClick={handleFastTapLike} className="absolute inset-0 cursor-pointer">
          {isHost && hostCameraReady ? (
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-b from-zinc-900 via-black to-zinc-950 flex flex-col items-center justify-center px-6 text-center">
              <Avatar src={host?.avatar} name={host?.fullName || 'المضيف'} size="xl" />
              <p className="text-sm font-bold text-white mt-3">{liveData.title}</p>
              <p className="text-xs text-zinc-400 mt-1">
                {isHost
                  ? 'البث الصوتي المباشر نشط الآن · اضغط للإعجاب'
                  : 'اضغط بسرعة على الشاشة لإرسال القلوب'}
              </p>
            </div>
          )}
        </div>

        {/* Top Bar */}
        <div className="relative z-20 p-3.5 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar src={host?.avatar} name={host?.fullName || 'فلوستا'} size="sm" />
            <div className="min-w-0">
              <UserNameBadge
                name={host?.fullName || 'بث مباشر'}
                verified={host?.verified}
                className="text-xs font-bold text-white"
              />
              <p className="text-[11px] text-zinc-300 font-mono-num">
                مباشر · {liveData.viewersCount || 1} مشاهد · {liveData.likesCount || 0} إعجاب
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isHost && hostCameraReady && (
              <button
                type="button"
                onClick={handleFlipHostCamera}
                aria-label="تبديل الكاميرا"
                className="w-8 h-8 rounded-full bg-black/50 hover:bg-black/70 border border-white/15 text-white flex items-center justify-center transition-colors"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-4 h-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h3l2-2h6l2 2h3a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V9a2 2 0 012-2z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 13a2.5 2.5 0 014.3-1.7M14.5 13a2.5 2.5 0 01-4.3 1.7" />
                </svg>
              </button>
            )}
            <button
              type="button"
              onClick={handleEndOrLeave}
              className="px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1"
            >
              {isHost ? 'إنهاء البث' : <CloseIcon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Celebratory Gift Banner */}
        {activeGiftBanner && (
          <div className="absolute top-20 inset-x-4 z-30 animate-gift-banner pointer-events-none">
            <div className="p-3.5 rounded-2xl bg-gradient-to-l from-amber-500/90 via-amber-600/90 to-rose-600/90 border border-amber-300/40 shadow-2xl flex items-center justify-between text-white">
              <div className="flex items-center gap-2.5">
                <GiftBoxIcon className="w-6 h-6" />
                <div>
                  <p className="text-xs font-bold">{activeGiftBanner.senderName}</p>
                  <p className="text-[11px]">أرسل {activeGiftBanner.giftName}</p>
                </div>
              </div>
              <span className="text-sm font-bold font-mono-num">+{activeGiftBanner.coins}</span>
            </div>
          </div>
        )}

        {/* Flying Hearts Layer */}
        <div className="absolute bottom-24 left-6 z-20 pointer-events-none w-16 h-80">
          {hearts.map((h) => (
            <div
              key={h.id}
              className="absolute bottom-0 animate-float-up"
              style={{ left: `${20 + h.offsetX}px` }}
            >
              <HeartIcon filled className="w-7 h-7" />
            </div>
          ))}
        </div>

        {/* Bottom Comments + Controls */}
        <div className="absolute inset-x-0 bottom-0 z-20 p-3.5 pt-16 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-2.5">
          <div className="max-h-44 overflow-y-auto space-y-1.5 no-scrollbar">
            {commentsList.map((c) => (
              <div
                key={c.id}
                className={`px-3 py-1.5 rounded-xl text-xs max-w-[85%] ${
                  c.isGift
                    ? 'bg-amber-500/20 border border-amber-400/35 text-amber-200 font-semibold'
                    : 'bg-black/45 text-zinc-100'
                }`}
              >
                <span className="font-bold text-white ml-1.5">{c.fullName}:</span>
                <span>{c.text}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <form onSubmit={handleSendComment} className="flex-1 flex items-center gap-1.5">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="اكتب تعليقاً في البث..."
                className="flex-1 h-10 px-3.5 rounded-full bg-white/10 border border-white/15 text-xs text-white placeholder:text-zinc-400 focus:outline-none focus:border-white/40"
              />
              {commentText.trim() && (
                <button
                  type="submit"
                  className="w-10 h-10 rounded-full bg-[#0095F6] text-white flex items-center justify-center shrink-0"
                >
                  <SendArrowIcon className="w-4 h-4" />
                </button>
              )}
            </form>

            <button
              type="button"
              onClick={handleFastTapLike}
              aria-label="إعجاب سريع"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-rose-400 flex items-center justify-center shrink-0"
            >
              <HeartIcon filled className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setGiftDrawerOpen(true)}
              aria-label="صندوق الهدايا"
              className="w-10 h-10 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0"
            >
              <GiftBoxIcon className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => onShareLive(liveData)}
              aria-label="مشاركة البث"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
            >
              <ShareIcon className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Gifts Drawer */}
        {giftDrawerOpen && (
          <div
            className="absolute inset-0 z-30 bg-black/70 flex items-end"
            onClick={() => setGiftDrawerOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-display font-bold text-white">صندوق الهدايا الافتراضية</h3>
                <div className="flex items-center gap-1 text-xs font-mono-num text-amber-400">
                  <CoinIcon className="w-4 h-4" />
                  <span>{currentUser.coins || 0}</span>
                </div>
              </div>

              {giftError && <p className="text-xs text-rose-400">{giftError}</p>}

              <div className="grid grid-cols-3 gap-2.5">
                {VIRTUAL_GIFTS.map((gift) => (
                  <button
                    key={gift.id}
                    type="button"
                    onClick={() => handleSendGift(gift)}
                    className="p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 transition-colors"
                  >
                    <GiftBoxIcon className="w-6 h-6 text-amber-400" />
                    <span className="text-xs font-semibold text-white">{gift.name}</span>
                    <span className="text-[11px] font-mono-num text-amber-300">
                      {gift.coins} عملة
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
