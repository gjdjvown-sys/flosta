import React, { useEffect, useState } from 'react';
import {
  AD_DIRECT_URL,
  FORBIDDEN_VERIFICATION_WORDS,
  VERIFICATION_COST_POINTS,
} from '../lib/constants';
import {
  ASSET_IMAGES,
  db,
  OFFICIAL_IDS,
  onValue,
  push,
  ref,
  runTransaction,
  set,
  update,
} from '../lib/firebase';
import { sanitizeExternalHref } from '../lib/urlSafety';
import { FlostaUser, WithdrawalRequest } from '../types';
import { CloseIcon, CoinIcon, VerifiedBadge, WalletIcon } from './Icons';

interface WalletModalProps {
  currentUser: FlostaUser;
  onClose: () => void;
}

const WITHDRAWAL_METHODS = [
  'شام كاش (Sham Cash)',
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
  onClose,
}) => {
  const [tab, setTab] = useState<'overview' | 'earn' | 'verify' | 'withdraw'>('overview');
  const [withdrawMethod, setWithdrawMethod] = useState(WITHDRAWAL_METHODS[0]);
  const [withdrawAmount, setWithdrawAmount] = useState('5');
  const [accountInfo, setAccountInfo] = useState('');
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
  const [myWithdrawals, setMyWithdrawals] = useState<WithdrawalRequest[]>([]);

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Quick interactive mini-game task
  const [gameActive, setGameActive] = useState(false);
  const [gameScore, setGameScore] = useState(0);
  const [gameSeconds, setGameSeconds] = useState(8);

  // 15-second real ad timer (+1 user, +1 @flosta)
  const [adCountdown, setAdCountdown] = useState<number | null>(null);
  const [verifyingLoading, setVerifyingLoading] = useState(false);

  // Listen to user's weekly withdrawal requests in RTDB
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

  useEffect(() => {
    if (!gameActive) return;
    if (gameSeconds <= 0) {
      setGameActive(false);
      const earned = Math.max(10, Math.min(50, gameScore * 2));
      runTransaction(ref(db, `users/${currentUser.id}/points`), (p) => (p || 0) + earned).catch(
        () => undefined
      );
      setStatusMsg(`أحسنت! ربحت ${earned} نقطة من تحدي السرعة.`);
      return;
    }
    const timer = window.setTimeout(() => setGameSeconds((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [gameActive, gameSeconds, gameScore, currentUser.id]);

  // 15-second Ad countdown effect
  useEffect(() => {
    if (adCountdown === null) return;
    if (adCountdown <= 0) {
      setAdCountdown(null);
      Promise.all([
        runTransaction(ref(db, `users/${currentUser.id}/points`), (p) => (p || 0) + 1),
        runTransaction(ref(db, `users/${OFFICIAL_IDS.TREASURY}/points`), (p) => (p || 0) + 1),
      ])
        .then(() => {
          setStatusMsg('تم إتمام مشاهدة الإعلان بنجاح! أضيفت +1 نقطة لرصيدك و +1 نقطة لدعم المنصة.');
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
    setStatusMsg(`تم تحويل ${ptsUsed} نقطة إلى ${coinsEarned} عملة ذهبية بنجاح.`);
  };

  const handleConvertToUsd = async () => {
    setErrorMsg('');
    setStatusMsg('');
    let ptsUsed = 0;
    let blocks = 0;
    const txRes = await runTransaction(ref(db, `users/${currentUser.id}`), (userObj) => {
      if (!userObj || typeof userObj !== 'object') return userObj;
      const curPts = Number((userObj as FlostaUser).points || 0);
      if (curPts < 1000) return;
      blocks = Math.floor(curPts / 1000);
      ptsUsed = blocks * 1000;
      return {
        ...userObj,
        points: curPts - ptsUsed,
        usdBalance: Number((Number((userObj as FlostaUser).usdBalance || 0) + blocks).toFixed(2)),
      };
    });
    if (!txRes.committed || blocks <= 0) {
      setErrorMsg('الحد الأدنى للتحويل إلى دولار هو 1,000 نقطة (1,000 نقطة = 1.00$).');
      return;
    }
    setStatusMsg(`تم تحويل ${ptsUsed.toLocaleString('en-US')} نقطة إلى $${blocks.toFixed(2)}.`);
  };

  const handleStartWatchAd = () => {
    setErrorMsg('');
    if (adCountdown !== null) return;
    setStatusMsg('تم فتح الإعلان! انتظر انتهاء العداد (15 ثانية) لإضافة +1 نقطة لحسابك.');
    setAdCountdown(15);
  };

  const handleOfferClick = async (offerName: string, rewardPoints: number) => {
    setErrorMsg('');
    await Promise.all([
      runTransaction(ref(db, `users/${currentUser.id}/points`), (p) => (p || 0) + rewardPoints),
      runTransaction(ref(db, `users/${OFFICIAL_IDS.TREASURY}/points`), (p) => (p || 0) + 1),
    ]);
    setStatusMsg(`تم فتح "${offerName}" وإضافة +${rewardPoints} نقطة لرصيدك.`);
  };

  // Automated Verification Checks (Instagram Rules)
  const hasCustomAvatar =
    Boolean(currentUser.avatar) && currentUser.avatar !== ASSET_IMAGES.FLOSTA_LOGO;
  const trimmedFullName = (currentUser.fullName || '').trim();
  const hasRealFullName =
    trimmedFullName.length >= 3 &&
    /[\u0600-\u06FFa-zA-Z]/.test(trimmedFullName);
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
    if (isNaN(amount) || amount < 1) {
      setErrorMsg('الحد الأدنى للسحب هو 1.00 دولار.');
      return;
    }
    if ((currentUser.usdBalance || 0) < amount) {
      setErrorMsg('رصيد الدولار غير كافٍ. حول نقاطك إلى دولار أولاً (كل 1,000 نقطة = 1.00$).');
      return;
    }
    if (accountInfo.trim().length < 4) {
      setErrorMsg('يرجى إدخال رقم المحفظة أو بيانات المستلم بشكل صحيح.');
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

      setAccountInfo('');
      setStatusMsg(
        `تم تسجيل طلب السحب الأسبوعي بمبلغ $${amount.toFixed(2)} عبر ${withdrawMethod} وإرساله إلى غرفة الإدارة.`
      );
    } catch {
      setErrorMsg('تعذر إرسال طلب السحب الآن، يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmittingWithdraw(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden my-auto">
        <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <WalletIcon className="w-5 h-5 text-sky-400" />
            <h2 className="text-sm font-display font-bold text-white">محفظة فلوستا والأرباح</h2>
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
              <p className="text-[11px] text-zinc-400">الرصيد المتاح</p>
              <p className="text-lg font-bold text-emerald-400 font-mono-num mt-1">
                ${(currentUser.usdBalance || 0).toFixed(2)}
              </p>
            </div>
          </div>

          {/* Sub-Tabs */}
          <div className="grid grid-cols-4 gap-1 p-1 bg-zinc-900 rounded-xl border border-zinc-800">
            {[
              { id: 'overview', label: 'التحويل' },
              { id: 'earn', label: 'الإعلانات' },
              { id: 'verify', label: 'التوثيق' },
              { id: 'withdraw', label: 'السحب' },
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
                  <p className="text-sm font-bold text-white">تحويل إلى رصيد دولار</p>
                  <p className="text-xs text-zinc-400 mt-0.5 font-mono-num">
                    كل 1,000 نقطة = 1.00$ جاهزة للسحب
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleConvertToUsd}
                  className="px-4 py-2 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-bold shrink-0"
                >
                  تحويل لدولار
                </button>
              </div>
            </div>
          )}

          {tab === 'earn' && (
            <div className="space-y-3">
              {/* Watch Ad (+1 point after 15 seconds) */}
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">شاهد إعلاناً</p>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    انتظر 15 ثانية بعد فتح الإعلان لكسب +1 نقطة فورية
                  </p>
                </div>
                {adCountdown !== null ? (
                  <span className="px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-mono-num font-bold shrink-0">
                    {adCountdown} ثانية...
                  </span>
                ) : (
                  <a
                    href={sanitizeExternalHref(AD_DIRECT_URL) || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleStartWatchAd}
                    className="px-4 py-2 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-xs font-bold shrink-0"
                  >
                    شاهد إعلاناً
                  </a>
                )}
              </div>

              {/* Tasks & Offers connected to Direct Ad URL */}
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">مهام التطبيقات السريعة</p>
                  <p className="text-xs text-zinc-400 mt-0.5">عرض الشركاء المباشر · +2 نقطة</p>
                </div>
                <a
                  href={AD_DIRECT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleOfferClick('مهام التطبيقات السريعة', 2)}
                  className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold shrink-0"
                >
                  فتح المهمة
                </a>
              </div>

              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">عروض فلوستا اليومية</p>
                  <p className="text-xs text-zinc-400 mt-0.5">تصفح العروض الممولة · +2 نقطة</p>
                </div>
                <a
                  href={AD_DIRECT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleOfferClick('عروض فلوستا اليومية', 2)}
                  className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold shrink-0"
                >
                  عرض المكافأة
                </a>
              </div>

              {/* Speed mini-game */}
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold text-white">تحدي السرعة المصغر</p>
                    <p className="text-xs text-zinc-400 mt-0.5">انقر بأسرع ما يمكن خلال 8 ثوانٍ</p>
                  </div>
                  {!gameActive && (
                    <button
                      type="button"
                      onClick={() => {
                        setGameScore(0);
                        setGameSeconds(8);
                        setGameActive(true);
                      }}
                      className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold"
                    >
                      بدء اللعبة
                    </button>
                  )}
                </div>

                {gameActive && (
                  <button
                    type="button"
                    onClick={() => setGameScore((s) => s + 1)}
                    className="w-full py-4 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-300 font-bold text-sm font-mono-num"
                  >
                    اضغط هنا! ({gameScore} نقرة · {gameSeconds} ث)
                  </button>
                )}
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
              <form onSubmit={handleWithdrawSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">وسيلة السحب الأسبوعي</label>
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
                  <label className="block text-xs text-zinc-400 mb-1.5">رقم المحفظة / بيانات الاستلام</label>
                  <input
                    type="text"
                    value={accountInfo}
                    onChange={(e) => setAccountInfo(e.target.value)}
                    placeholder="أدخل رقم محفظة شام كاش أو بيانات المستلم"
                    required
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">المبلغ المطلوب (بالدولار)</label>
                  <input
                    type="number"
                    min="1"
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
                  {submittingWithdraw ? 'جاري تأكيد الطلب...' : 'تأكيد طلب السحب الأسبوعي'}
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
