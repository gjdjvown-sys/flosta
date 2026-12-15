import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AD_DIRECT_URL,
  DAILY_REELS_REWARD_POINTS,
  DAILY_REELS_TARGET,
  FORBIDDEN_VERIFICATION_WORDS,
  HALF_DOLLAR_USD,
  MIN_WITHDRAW_USD,
  POINTS_PER_HALF_DOLLAR,
  REEL_VIEWS_MILESTONE,
  REEL_VIEWS_REWARD_POINTS,
  REFERRAL_REWARD_POINTS,
  SHAMCASH_METHOD_NAME,
  VERIFICATION_COST_POINTS,
  WATCH_AD_REWARD_POINTS,
  WATCH_AD_SECONDS,
} from '../lib/constants';
import {
  ASSET_IMAGES,
  db,
  getTodayDayKey,
  OFFICIAL_IDS,
  onValue,
  push,
  ref,
  runTransaction,
  set,
  update,
} from '../lib/firebase';
import { sanitizeExternalHref } from '../lib/urlSafety';
import { sendPushNotification } from '../services/notifications';
import { FlostaUser, PostItem, WithdrawalRequest } from '../types';
import { CloseIcon, CoinIcon, VerifiedBadge, WalletIcon } from './Icons';

interface WalletModalProps {
  currentUser: FlostaUser;
  posts?: PostItem[];
  onClose: () => void;
}

const WITHDRAWAL_METHODS = [
  SHAMCASH_METHOD_NAME,
  'سيريتل كاش (Syriatel Cash)',
  'MTN كاش (MTN Cash)',
  'الهرم / الفؤاد',
  'USDT (TRC20)',
];

function containsMisleadingVerificationWord(text: string): string | null {
  const normalized = text.toLowerCase();
  for (const word of FORBIDDEN_VERIFICATION_WORDS) {
    if (normalized.includes(word.toLowerCase())) {
      return word;
    }
  }
  return null;
}

export const WalletModal: React.FC<WalletModalProps> = ({
  currentUser,
  posts = [],
  onClose,
}) => {
  const [tab, setTab] = useState<'overview' | 'earn' | 'verify' | 'withdraw'>('earn');
  const [withdrawMethod, setWithdrawMethod] = useState(WITHDRAWAL_METHODS[0]);
  const [withdrawAmount, setWithdrawAmount] = useState('0.5');
  const [accountInfo, setAccountInfo] = useState('');
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
  const [myWithdrawals, setMyWithdrawals] = useState<WithdrawalRequest[]>([]);

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // 5-second real ad timer (+20 user, +1 @flosta)
  const [adCountdown, setAdCountdown] = useState<number | null>(null);
  const [verifyingLoading, setVerifyingLoading] = useState(false);
  const [claimingDaily, setClaimingDaily] = useState(false);
  const [claimingViews, setClaimingViews] = useState(false);
  const claimingViewsLockRef = useRef(false);

  const todayKey = getTodayDayKey();

  // Compute user's active today reels & real unique reel views (excluding reposts and self-views)
  const myReels = useMemo(
    () => posts.filter((p) => p.userId === currentUser.id && p.type === 'reel' && !p.repostOf),
    [posts, currentUser.id]
  );

  const todayReels = useMemo(
    () => myReels.filter((r) => getTodayDayKey(r.createdAt) === todayKey),
    [myReels, todayKey]
  );

  const totalRealUniqueViews = useMemo(() => {
    return myReels.reduce((sum, reel) => {
      const uniqueViewers = Object.keys(reel.viewedBy || {}).filter(
        (viewerId) => viewerId && viewerId !== currentUser.id
      );
      return sum + uniqueViewers.length;
    }, 0);
  }, [myReels, currentUser.id]);

  const claimedViewMilestones = Number(currentUser.claimedViewMilestones || 0);
  const earnedMilestonesTotal = Math.floor(totalRealUniqueViews / REEL_VIEWS_MILESTONE);
  const availableViewMilestones = Math.max(0, earnedMilestonesTotal - claimedViewMilestones);
  const viewsIntoCurrentThousand =
    availableViewMilestones > 0
      ? REEL_VIEWS_MILESTONE
      : totalRealUniqueViews % REEL_VIEWS_MILESTONE;
  const viewsProgressPct = Math.min(
    100,
    Math.round((viewsIntoCurrentThousand / REEL_VIEWS_MILESTONE) * 100)
  );

  const dailyRewardedToday =
    currentUser.dailyReelTask?.dayKey === todayKey && Boolean(currentUser.dailyReelTask?.rewarded);
  const dailyClawedBackToday =
    currentUser.dailyReelTask?.dayKey === todayKey &&
    Boolean(currentUser.dailyReelTask?.clawedBack) &&
    !dailyRewardedToday;

  const referralLink = useMemo(() => {
    const code = currentUser.inviteCode || currentUser.id;
    if (typeof window === 'undefined') return `?ref=${encodeURIComponent(code)}`;
    return `${window.location.origin}/?ref=${encodeURIComponent(code)}`;
  }, [currentUser.inviteCode, currentUser.id]);

  // Listen to user's withdrawal requests in RTDB
  useEffect(() => {
    const unsub = onValue(ref(db, 'withdrawalRequests'), (snap) => {
      const val = (snap.val() || {}) as Record<string, WithdrawalRequest>;
      const mine = Object.values(val)
        .filter((r) => r.userId === currentUser.id)
        .sort((a, b) => b.createdAt - a.createdAt);
      setMyWithdrawals(mine);
    });
    return () => unsub();
  }, [currentUser.id]);

  // 5-second Ad countdown effect (+20 points)
  useEffect(() => {
    if (adCountdown === null) return;
    if (adCountdown <= 0) {
      setAdCountdown(null);
      Promise.all([
        runTransaction(
          ref(db, `users/${currentUser.id}/points`),
          (p) => (p || 0) + WATCH_AD_REWARD_POINTS
        ),
        runTransaction(ref(db, `users/${OFFICIAL_IDS.TREASURY}/points`), (p) => (p || 0) + 1),
      ])
        .then(() => {
          setStatusMsg(
            `تم إتمام مشاهدة الإعلان بنجاح! أضيفت +${WATCH_AD_REWARD_POINTS} نقطة لرصيدك.`
          );
        })
        .catch(() => {
          setErrorMsg('تعذر تحديث رصيد النقاط الآن.');
        });
      return;
    }
    const t = window.setTimeout(() => setAdCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => window.clearTimeout(t);
  }, [adCountdown, currentUser.id]);

  const handleConvertToCoins = async () => {
    setErrorMsg('');
    setStatusMsg('');
    let ptsUsed = 0;
    let coinsEarned = 0;
    const txRes = await runTransaction(ref(db, `users/${currentUser.id}`), (userObj) => {
      if (!userObj || typeof userObj !== 'object') return userObj;
      const curPts = Number((userObj as FlostaUser).points || 0);
      if (curPts < 100) return;
      coinsEarned = Math.floor(curPts / 10);
      ptsUsed = coinsEarned * 10;
      return {
        ...userObj,
        points: curPts - ptsUsed,
        coins: Number((userObj as FlostaUser).coins || 0) + coinsEarned,
      };
    });
    if (!txRes.committed || coinsEarned <= 0) {
      setErrorMsg('تحتاج إلى 100 نقطة على الأقل للتحويل إلى عملات ذهبية.');
      return;
    }
    setStatusMsg(`تم تحويل ${ptsUsed.toLocaleString('en-US')} نقطة إلى ${coinsEarned} عملة ذهبية بنجاح.`);
  };

  const handleConvertToUsd = async () => {
    setErrorMsg('');
    setStatusMsg('');
    let ptsUsed = 0;
    let usdAdded = 0;
    const txRes = await runTransaction(ref(db, `users/${currentUser.id}`), (userObj) => {
      if (!userObj || typeof userObj !== 'object') return userObj;
      const curPts = Number((userObj as FlostaUser).points || 0);
      if (curPts < POINTS_PER_HALF_DOLLAR) return;
      const blocks = Math.floor(curPts / POINTS_PER_HALF_DOLLAR);
      ptsUsed = blocks * POINTS_PER_HALF_DOLLAR;
      usdAdded = Number((blocks * HALF_DOLLAR_USD).toFixed(2));
      return {
        ...userObj,
        points: curPts - ptsUsed,
        usdBalance: Number((Number((userObj as FlostaUser).usdBalance || 0) + usdAdded).toFixed(2)),
      };
    });
    if (!txRes.committed || usdAdded <= 0) {
      setErrorMsg(
        `الحد الأدنى للتحويل هو ${POINTS_PER_HALF_DOLLAR.toLocaleString('en-US')} نقطة (${POINTS_PER_HALF_DOLLAR.toLocaleString('en-US')} نقطة = $${HALF_DOLLAR_USD.toFixed(2)}).`
      );
      return;
    }
    setStatusMsg(
      `تم تحويل ${ptsUsed.toLocaleString('en-US')} نقطة إلى $${usdAdded.toFixed(2)} في رصيد السحب.`
    );
  };

  const handleStartWatchAd = () => {
    setErrorMsg('');
    if (adCountdown !== null) return;
    setStatusMsg(
      `جاري احتساب الإعلان (${WATCH_AD_SECONDS} ثوانٍ) لإضافة +${WATCH_AD_REWARD_POINTS} نقطة لحسابك...`
    );
    setAdCountdown(WATCH_AD_SECONDS);
  };

  const handleClaimDailyReelsTask = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (todayReels.length < DAILY_REELS_TARGET) {
      setErrorMsg(
        `انشر ${DAILY_REELS_TARGET} مقاطع ريلز اليوم بدون حذفها أولاً (المنشور حالياً: ${todayReels.length}/${DAILY_REELS_TARGET}).`
      );
      return;
    }
    setClaimingDaily(true);
    try {
      const txRes = await runTransaction(ref(db, `users/${currentUser.id}`), (userObj) => {
        if (!userObj || typeof userObj !== 'object') return userObj;
        const u = userObj as FlostaUser;
        if (u.dailyReelTask?.dayKey === todayKey && u.dailyReelTask?.rewarded) {
          return;
        }
        return {
          ...u,
          points: Number(u.points || 0) + DAILY_REELS_REWARD_POINTS,
          dailyReelTask: {
            dayKey: todayKey,
            rewarded: true,
            clawedBack: false,
            rewardedAt: Date.now(),
          },
        };
      });
      if (!txRes.committed) {
        setStatusMsg('تم استلام مكافأة النشر اليومية (+20 نقطة) لهذا اليوم مسبقاً.');
      } else {
        setStatusMsg(
          `أحسنت! تم إضافة +${DAILY_REELS_REWARD_POINTS} نقطة لمهمة نشر ${DAILY_REELS_TARGET} مقاطع ريلز اليوم.`
        );
      }
    } catch {
      setErrorMsg('تعذر تفعيل المكافأة اليومية حالياً.');
    } finally {
      setClaimingDaily(false);
    }
  };

  const handleClaimViewMilestone = async () => {
    if (claimingViewsLockRef.current || availableViewMilestones <= 0) return;
    setErrorMsg('');
    setStatusMsg('');
    claimingViewsLockRef.current = true;
    setClaimingViews(true);
    try {
      const txRes = await runTransaction(ref(db, `users/${currentUser.id}`), (userObj) => {
        if (!userObj || typeof userObj !== 'object') return userObj;
        const u = userObj as FlostaUser;
        const currentClaimed = Number(u.claimedViewMilestones || 0);
        if (currentClaimed >= earnedMilestonesTotal) {
          return;
        }
        return {
          ...u,
          points: Number(u.points || 0) + REEL_VIEWS_REWARD_POINTS,
          claimedViewMilestones: currentClaimed + 1,
        };
      });
      if (txRes.committed) {
        setStatusMsg(
          `مبارك! تم استلام +${REEL_VIEWS_REWARD_POINTS.toLocaleString('en-US')} نقطة مقابل 1,000 مشاهدة حقيقية للريلز، وتجدّد العداد للألف التالية!`
        );
      } else {
        setErrorMsg('لم تصل إلى 1,000 مشاهدة حقيقية جديدة بعد.');
      }
    } catch {
      setErrorMsg('تعذر استلام مكافأة المشاهدات الآن.');
    } finally {
      setClaimingViews(false);
      claimingViewsLockRef.current = false;
    }
  };

  const handleCopyReferral = async (value: string, label: string) => {
    setErrorMsg('');
    try {
      await navigator.clipboard.writeText(value);
      setStatusMsg(`تم نسخ ${label} بنجاح! ستحصل على +${REFERRAL_REWARD_POINTS} نقطة لكل صديق يسجل عبره.`);
    } catch {
      setStatusMsg(`${label}: ${value}`);
    }
  };

  // Automated Verification Checks (Instagram Rules)
  const hasCustomAvatar =
    Boolean(currentUser.avatar) && currentUser.avatar !== ASSET_IMAGES.FLOSTA_LOGO;
  const trimmedFullName = (currentUser.fullName || '').trim();
  const hasRealFullName =
    trimmedFullName.length >= 3 && /[\u0600-\u06FFa-zA-Z]/.test(trimmedFullName);
  const badWordFound =
    containsMisleadingVerificationWord(trimmedFullName) ||
    containsMisleadingVerificationWord(currentUser.username || '');
  const hasEnoughVerificationPoints = (currentUser.points || 0) >= VERIFICATION_COST_POINTS;

  const handlePurchaseVerification = async () => {
    setErrorMsg('');
    setStatusMsg('');

    if (currentUser.verified) {
      setStatusMsg('حسابك موثق بالشارة الزرقاء بالفعل.');
      return;
    }
    if (!hasCustomAvatar) {
      setErrorMsg('شرط التوثيق: يجب رفع صورة شخصية حقيقية خاصة بك (عدّل ملفك الشخصي أولاً).');
      return;
    }
    if (!hasRealFullName) {
      setErrorMsg('شرط التوثيق: يجب كتابة اسمك الكامل الحقيقي بوضوح (3 أحرف على الأقل).');
      return;
    }
    if (badWordFound) {
      setErrorMsg(
        `يمنع وجود كلمات مضللة مثل "${badWordFound}" في الاسم الكامل أو اليوزر لمنع انتحال الشخصيات.`
      );
      return;
    }
    if (!hasEnoughVerificationPoints) {
      setErrorMsg(`تحتاج إلى ${VERIFICATION_COST_POINTS.toLocaleString('en-US')} نقطة لشراء التوثيق.`);
      return;
    }

    setVerifyingLoading(true);
    try {
      const deductResult = await runTransaction(
        ref(db, `users/${currentUser.id}/points`),
        (pts) => {
          const currentPts = pts || 0;
          if (currentPts < VERIFICATION_COST_POINTS) return;
          return currentPts - VERIFICATION_COST_POINTS;
        }
      );
      if (!deductResult.committed) {
        setErrorMsg('رصيد النقاط غير كافٍ لإتمام التوثيق.');
        setVerifyingLoading(false);
        return;
      }

      await runTransaction(
        ref(db, `users/${OFFICIAL_IDS.TREASURY}/points`),
        (pts) => (pts || 0) + VERIFICATION_COST_POINTS
      );

      await update(ref(db, `users/${currentUser.id}`), {
        verified: true,
        verifiedAt: Date.now(),
        identityLocked: true,
      });

      setStatusMsg(
        'مبارك! تم توثيق حسابك بالشارة الزرقاء تلقائياً وتم قفل تعديل الاسم واليوزر لحماية هويتك.'
      );
    } catch {
      setErrorMsg('تعذر إتمام التوثيق الآن، حاول مرة أخرى.');
    } finally {
      setVerifyingLoading(false);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const amount = parseFloat(withdrawAmount);
    if (isNaN(amount) || amount < MIN_WITHDRAW_USD) {
      setErrorMsg('الحد الأدنى للسحب عبر شام كاش هو $0.50 (50,000 نقطة).');
      return;
    }
    if ((currentUser.usdBalance || 0) < amount) {
      setErrorMsg(
        `رصيد الدولار غير كافٍ. حوّل نقاطك أولاً من تبويب التحويل (كل 50,000 نقطة = $0.50).`
      );
      return;
    }
    if (accountInfo.trim().length < 4) {
      setErrorMsg('يرجى إدخال رقم محفظة شام كاش أو بيانات المستلم بشكل صحيح.');
      return;
    }

    setSubmittingWithdraw(true);
    try {
      const txResult = await runTransaction(
        ref(db, `users/${currentUser.id}/usdBalance`),
        (bal) => {
          const cur = Number(bal || 0);
          if (cur < amount) return;
          return Number((cur - amount).toFixed(2));
        }
      );
      if (!txResult.committed) {
        setErrorMsg('رصيد الدولار غير كافٍ.');
        setSubmittingWithdraw(false);
        return;
      }

      const reqRef = push(ref(db, 'withdrawalRequests'));
      const reqId = reqRef.key || `wd_${Date.now()}`;
      const requestObj: WithdrawalRequest = {
        id: reqId,
        userId: currentUser.id,
        username: currentUser.username,
        fullName: currentUser.fullName,
        avatar: currentUser.avatar || '',
        method: withdrawMethod,
        walletNumber: accountInfo.trim(),
        amountUsd: Number(amount.toFixed(2)),
        status: 'pending',
        createdAt: Date.now(),
      };
      await set(reqRef, requestObj);

      sendPushNotification({
        recipientId: OFFICIAL_IDS.TREASURY,
        sender: currentUser,
        type: 'system',
        title: `طلب سحب جديد عبر ${withdrawMethod}`,
        body: `@${currentUser.username} طلب سحب $${amount.toFixed(2)} إلى ${accountInfo.trim()}`,
        targetId: reqId,
      }).catch(() => undefined);

      setAccountInfo('');
      setStatusMsg(
        `تم إرسال طلب السحب بمبلغ $${amount.toFixed(2)} عبر ${withdrawMethod} إلى غرفة الإدارة @flosta للمراجعة.`
      );
    } catch {
      setErrorMsg('تعذر إرسال طلب السحب الآن، يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmittingWithdraw(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden my-auto"
      >
        <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <WalletIcon className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-display font-bold text-white">محفظة فلوستا والأرباح</h2>
              <p className="text-[10px] text-emerald-400 font-semibold">
                بدون VPN · كل 50,000 نقطة = $0.50 شام كاش
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Balances Summary */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-center">
              <p className="text-[11px] text-zinc-400">النقاط</p>
              <p className="text-lg font-bold text-white font-mono-num mt-1">
                {(currentUser.points || 0).toLocaleString('en-US')}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-center">
              <p className="text-[11px] text-zinc-400 flex items-center justify-center gap-1">
                <CoinIcon className="w-3.5 h-3.5 text-amber-400" />
                <span>العملات الذهبية</span>
              </p>
              <p className="text-lg font-bold text-amber-400 font-mono-num mt-1">
                {(currentUser.coins || 0).toLocaleString('en-US')}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-center">
              <p className="text-[11px] text-zinc-400">رصيد السحب</p>
              <p className="text-lg font-bold text-emerald-400 font-mono-num mt-1">
                ${(currentUser.usdBalance || 0).toFixed(2)}
              </p>
            </div>
          </div>

          {/* Sub-Tabs */}
          <div className="grid grid-cols-4 gap-1 p-1 bg-zinc-900 rounded-xl border border-zinc-800">
            {[
              { id: 'earn', label: 'جني الأرباح' },
              { id: 'overview', label: 'التحويل' },
              { id: 'withdraw', label: 'شام كاش' },
              { id: 'verify', label: 'التوثيق' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id as 'overview' | 'earn' | 'verify' | 'withdraw');
                  setErrorMsg('');
                  setStatusMsg('');
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                  tab === t.id ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {statusMsg && (
            <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2 leading-relaxed">
              {statusMsg}
            </p>
          )}
          {errorMsg && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2 leading-relaxed">
              {errorMsg}
            </p>
          )}

          {tab === 'earn' && (
            <div className="space-y-3">
              {/* 1. Watch a Quick Ad (+20 points, 5 seconds) */}
              <div className="p-4 rounded-2xl bg-zinc-900/75 border border-zinc-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-white">شاهد إعلاناً سريعاً</p>
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-400 text-[11px] font-bold font-mono-num">
                      +{WATCH_AD_REWARD_POINTS} نقطة
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    افتح الإعلان بمؤقت {WATCH_AD_SECONDS} ثوانٍ فقط واكسب +{WATCH_AD_REWARD_POINTS} نقطة فورية
                  </p>
                </div>
                {adCountdown !== null ? (
                  <span className="px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-mono-num font-bold shrink-0">
                    {adCountdown} ث...
                  </span>
                ) : (
                  <a
                    href={sanitizeExternalHref(AD_DIRECT_URL) || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleStartWatchAd}
                    className="px-4 py-2.5 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-bold shrink-0 transition-colors"
                  >
                    مشاهدة الآن
                  </a>
                )}
              </div>

              {/* 2. Daily Publishing Task (+20 points for 3 reels without deletion in 24h) */}
              <div className="p-4 rounded-2xl bg-zinc-900/75 border border-zinc-800 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-white">مهمة النشر اليومية</p>
                      <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 text-sky-300 text-[11px] font-bold font-mono-num">
                        +{DAILY_REELS_REWARD_POINTS} نقطة
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                      انشر {DAILY_REELS_TARGET} مقاطع ريلز اليوم بدون حذفها لتحصل على +{DAILY_REELS_REWARD_POINTS} نقطة (حذف أي منها خلال 24 ساعة يخصم الـ {DAILY_REELS_REWARD_POINTS} نقطة تلقائياً).
                    </p>
                  </div>
                  <span className="text-xs font-mono-num font-bold text-white shrink-0 bg-zinc-800 px-2.5 py-1 rounded-lg">
                    {Math.min(todayReels.length, DAILY_REELS_TARGET)}/{DAILY_REELS_TARGET}
                  </span>
                </div>

                <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-l from-sky-400 to-[#0095F6] transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.round((todayReels.length / DAILY_REELS_TARGET) * 100))}%`,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] text-zinc-400">
                    {dailyRewardedToday
                      ? 'تمت إضافة +20 نقطة لمهمة اليوم ✓'
                      : dailyClawedBackToday
                      ? 'تم خصم 20 نقطة لحذف ريلز خلال 24 ساعة — أعد الإكمال بـ 3 ريلز'
                      : todayReels.length >= DAILY_REELS_TARGET
                      ? 'اكتمل الشرط! يمكنك استلام المكافأة الآن'
                      : `متبقي ${DAILY_REELS_TARGET - todayReels.length} ريلز لإتمام مهمة اليوم`}
                  </span>
                  {todayReels.length >= DAILY_REELS_TARGET && !dailyRewardedToday && (
                    <button
                      type="button"
                      disabled={claimingDaily}
                      onClick={handleClaimDailyReelsTask}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold shrink-0"
                    >
                      {claimingDaily ? 'جاري الإضافة...' : 'استلام +20 نقطة'}
                    </button>
                  )}
                </div>
              </div>

              {/* 3. Reels Unique Real Views Milestone (+1,000 points per 1,000 unique viewers) */}
              <div className="p-4 rounded-2xl bg-zinc-900/75 border border-zinc-800 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-white">مكافأة مشاهدات الريلز</p>
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 text-[11px] font-bold font-mono-num">
                        +{REEL_VIEWS_REWARD_POINTS.toLocaleString('en-US')} نقطة
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                      كل 1,000 مشاهدة حقيقية فريدة للريلز (مشاهدة واحدة لكل مستخدم، دون احتساب مشاهداتك لنفسك) تمنحك 1,000 نقطة ويتجدد العداد للألف التالية.
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-300 font-mono-num">
                    <span>
                      التقدم الحالي: {viewsIntoCurrentThousand.toLocaleString('en-US')} /{' '}
                      {REEL_VIEWS_MILESTONE.toLocaleString('en-US')} مشاهدة
                    </span>
                    <span className="text-zinc-400">
                      الإجمالي الفريد: {totalRealUniqueViews.toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-amber-400 via-orange-400 to-rose-500 transition-all duration-300"
                      style={{ width: `${viewsProgressPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400 font-mono-num">
                    مكافآت مستلمة سابقاً: {claimedViewMilestones} ({(claimedViewMilestones * REEL_VIEWS_REWARD_POINTS).toLocaleString('en-US')} نقطة)
                  </span>
                  <button
                    type="button"
                    disabled={availableViewMilestones <= 0 || claimingViews}
                    onClick={handleClaimViewMilestone}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold shrink-0 transition-colors ${
                      availableViewMilestones > 0
                        ? 'bg-amber-500 hover:bg-amber-400 text-black'
                        : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    {claimingViews
                      ? 'جاري الاستلام...'
                      : availableViewMilestones > 0
                      ? `استلام 1,000 نقطة${availableViewMilestones > 1 ? ` (×${availableViewMilestones})` : ''}`
                      : 'استلام 1,000 نقطة'}
                  </button>
                </div>
              </div>

              {/* 4. Invite Friends (+500 points) */}
              <div className="p-4 rounded-2xl bg-zinc-900/75 border border-zinc-800 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-white">دعوة الأصدقاء</p>
                      <span className="px-2 py-0.5 rounded-lg bg-fuchsia-500/15 text-fuchsia-300 text-[11px] font-bold font-mono-num">
                        +{REFERRAL_REWARD_POINTS} نقطة
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-1">
                      شارك رابط دعوتك الخاص لتحصل على +{REFERRAL_REWARD_POINTS} نقطة فور تسجيل أي صديق جديد عن طريقه.
                    </p>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-black/50 border border-zinc-800 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-300 truncate font-mono-num" dir="ltr">
                    {referralLink}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyReferral(referralLink, 'رابط الدعوة')}
                    className="px-3 py-1.5 rounded-lg bg-[#0095F6] hover:bg-[#1877F2] text-white text-[11px] font-bold shrink-0"
                  >
                    نسخ الرابط
                  </button>
                </div>

                {currentUser.inviteCode && (
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>
                      كود الدعوة الخاص بك:{' '}
                      <strong className="text-white font-mono-num" dir="ltr">
                        {currentUser.inviteCode}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyReferral(currentUser.inviteCode || '', 'كود الدعوة')}
                      className="text-sky-400 hover:underline font-semibold"
                    >
                      نسخ الكود
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'overview' && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">تحويل إلى عملات ذهبية</p>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    لإرسال الهدايا في البث المباشر · كل 10 نقاط = 1 عملة
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleConvertToCoins}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold shrink-0"
                >
                  تحويل لعملات
                </button>
              </div>

              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">تحويل النقاط إلى دولار (شام كاش)</p>
                  <p className="text-xs text-zinc-400 mt-0.5 font-mono-num">
                    كل 50,000 نقطة = $0.50 (50 سنت) جاهزة للسحب
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleConvertToUsd}
                  className="px-4 py-2 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-bold shrink-0"
                >
                  تحويل ($0.50)
                </button>
              </div>
            </div>
          )}

          {tab === 'verify' && (
            <div className="space-y-3.5">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-sky-500/15 via-zinc-900 to-zinc-950 border border-sky-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <VerifiedBadge className="w-5 h-5" />
                    <h3 className="text-sm font-display font-bold text-white">
                      التوثيق الآلي بالشارة الزرقاء
                    </h3>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-sky-500/20 text-sky-300 text-xs font-bold font-mono-num">
                    {VERIFICATION_COST_POINTS.toLocaleString('en-US')} نقطة
                  </span>
                </div>

                <p className="text-xs text-zinc-300 leading-relaxed">
                  احصل على شارة التوثيق الرسمية وفق قوانين إنستغرام. بعد التوثيق يتم قفل تعديل الاسم الكامل واسم المستخدم لمنع انتحال الشخصيات.
                </p>

                <div className="space-y-2 pt-1 text-xs">
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-black/40 border border-zinc-800">
                    <span className="text-zinc-300">صورة شخصية حقيقية مخصصة</span>
                    <span className={hasCustomAvatar ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      {hasCustomAvatar ? 'متحقق' : 'مطلوب'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-black/40 border border-zinc-800">
                    <span className="text-zinc-300">اسم حقيقي واضح</span>
                    <span className={hasRealFullName ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      {hasRealFullName ? 'متحقق' : 'مطلوب'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-black/40 border border-zinc-800">
                    <span className="text-zinc-300">خلو الاسم واليوزر من كلمات مضللة (رسمي/إدارة/وكيل/فلوستا)</span>
                    <span className={!badWordFound ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      {!badWordFound ? 'سليم' : `مرفوض (${badWordFound})`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-black/40 border border-zinc-800">
                    <span className="text-zinc-300">توفر 5,000 نقطة (تُحوّل إلى @flosta)</span>
                    <span className={hasEnoughVerificationPoints ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                      {(currentUser.points || 0).toLocaleString('en-US')} / 5,000
                    </span>
                  </div>
                </div>

                {currentUser.verified ? (
                  <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-center text-xs font-bold text-emerald-300">
                    حسابك موثق بالشارة الزرقاء وهويتك محمية
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={verifyingLoading}
                    onClick={handlePurchaseVerification}
                    className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-sm font-bold transition-colors"
                  >
                    {verifyingLoading ? 'جاري التوثيق...' : 'شراء التوثيق الآن (5,000 نقطة)'}
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'withdraw' && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs text-sky-200 leading-relaxed">
                الحد الأدنى للسحب هو <strong>50,000 نقطة = $0.50</strong> عبر محفظة <strong>شام كاش</strong>. يصل طلبك مباشرة إلى غرفة الإدارة <span dir="ltr">@flosta</span> للمراجعة والتنفيذ.
              </div>

              {(currentUser.points || 0) >= POINTS_PER_HALF_DOLLAR && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-2">
                  <span className="text-xs text-emerald-200">
                    لديك نقاط جاهزة للتحويل إلى رصيد السحب!
                  </span>
                  <button
                    type="button"
                    onClick={handleConvertToUsd}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold shrink-0"
                  >
                    تحويل النقاط الآن
                  </button>
                </div>
              )}

              <form onSubmit={handleWithdrawSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">وسيلة السحب</label>
                  <select
                    value={withdrawMethod}
                    onChange={(e) => setWithdrawMethod(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus:outline-none focus:border-sky-500"
                  >
                    {WITHDRAWAL_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">رقم محفظة شام كاش / بيانات الاستلام</label>
                  <input
                    type="text"
                    value={accountInfo}
                    onChange={(e) => setAccountInfo(e.target.value)}
                    placeholder="أدخل رقم محفظة شام كاش أو المعرّف"
                    required
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">
                    المبلغ المطلوب (الحد الأدنى $0.50 = 50,000 نقطة)
                  </label>
                  <input
                    type="number"
                    min={MIN_WITHDRAW_USD}
                    step="0.5"
                    dir="ltr"
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white text-left font-mono-num focus:outline-none focus:border-sky-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingWithdraw}
                  className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-sm font-semibold transition-colors"
                >
                  {submittingWithdraw ? 'جاري إرسال الطلب...' : 'تأكيد طلب السحب لغرفة @flosta'}
                </button>
              </form>

              {myWithdrawals.length > 0 && (
                <div className="pt-3 border-t border-zinc-900 space-y-2">
                  <p className="text-xs font-bold text-zinc-300">سجل طلبات السحب الخاصة بك</p>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {myWithdrawals.map((req) => (
                      <div
                        key={req.id}
                        className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">{req.method}</p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {req.walletNumber} · ${req.amountUsd.toFixed(2)}
                          </p>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${
                            req.status === 'paid'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {req.status === 'paid' ? 'تم الدفع' : 'قيد المراجعة'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
