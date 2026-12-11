import React, { useEffect, useState } from 'react';
import { db, OFFICIAL_IDS, push, ref, set, update } from '../lib/firebase';
import { FlostaUser } from '../types';
import { CloseIcon, CoinIcon, WalletIcon } from './Icons';

interface WalletModalProps {
  currentUser: FlostaUser;
  onClose: () => void;
  onOpenAgentChat: () => void;
}

const WITHDRAWAL_METHODS = [
  'شام كاش (Sham Cash)',
  'سيريتل كاش (Syriatel Cash)',
  'MTN كاش (MTN Cash)',
  'الهرم / الفؤاد',
  'USDT (TRC20)',
];

export const WalletModal: React.FC<WalletModalProps> = ({
  currentUser,
  onClose,
  onOpenAgentChat,
}) => {
  const [tab, setTab] = useState<'overview' | 'earn' | 'withdraw'>('overview');
  const [withdrawMethod, setWithdrawMethod] = useState(WITHDRAWAL_METHODS[0]);
  const [withdrawAmount, setWithdrawAmount] = useState('5');
  const [accountInfo, setAccountInfo] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Quick interactive mini-game task
  const [gameActive, setGameActive] = useState(false);
  const [gameScore, setGameScore] = useState(0);
  const [gameSeconds, setGameSeconds] = useState(8);
  const [adWatching, setAdWatching] = useState(false);

  useEffect(() => {
    if (!gameActive) return;
    if (gameSeconds <= 0) {
      setGameActive(false);
      const earned = Math.max(100, gameScore * 15);
      update(ref(db, `users/${currentUser.id}`), {
        points: (currentUser.points || 0) + earned,
      });
      setStatusMsg(`أحسنت! ربحت ${earned} نقطة من تحدي السرعة.`);
      return;
    }
    const timer = window.setTimeout(() => setGameSeconds((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [gameActive, gameSeconds]);

  const handleConvertToCoins = async () => {
    setErrorMsg('');
    setStatusMsg('');
    const pts = currentUser.points || 0;
    if (pts < 100) {
      setErrorMsg('تحتاج إلى 100 نقطة على الأقل للتحويل إلى عملات ذهبية.');
      return;
    }
    const coinsEarned = Math.floor(pts / 10);
    const ptsUsed = coinsEarned * 10;
    await update(ref(db, `users/${currentUser.id}`), {
      points: pts - ptsUsed,
      coins: (currentUser.coins || 0) + coinsEarned,
    });
    setStatusMsg(`تم تحويل ${ptsUsed} نقطة إلى ${coinsEarned} عملة ذهبية بنجاح.`);
  };

  const handleConvertToUsd = async () => {
    setErrorMsg('');
    setStatusMsg('');
    const pts = currentUser.points || 0;
    if (pts < 1000) {
      setErrorMsg('الحد الأدنى للتحويل إلى دولار هو 1,000 نقطة (1,000 نقطة = 1.00$).');
      return;
    }
    const blocks = Math.floor(pts / 1000);
    const ptsUsed = blocks * 1000;
    await update(ref(db, `users/${currentUser.id}`), {
      points: pts - ptsUsed,
      usdBalance: Number(((currentUser.usdBalance || 0) + blocks).toFixed(2)),
    });
    setStatusMsg(`تم تحويل ${ptsUsed.toLocaleString('en-US')} نقطة إلى $${blocks.toFixed(2)}.`);
  };

  const handleWatchAd = () => {
    if (adWatching) return;
    setAdWatching(true);
    setStatusMsg('');
    window.setTimeout(async () => {
      await update(ref(db, `users/${currentUser.id}`), {
        points: (currentUser.points || 0) + 150,
      });
      setAdWatching(false);
      setStatusMsg('تمت إضافة 150 نقطة بعد إتمام مشاهدة الإعلان.');
    }, 2500);
  };

  const handleQuickAppTask = async () => {
    await update(ref(db, `users/${currentUser.id}`), {
      points: (currentUser.points || 0) + 300,
    });
    setStatusMsg('تم إتمام مهمة التطبيقات السريعة وإضافة 300 نقطة إلى رصيدك.');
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

    // Deduct USD balance & send automated withdrawal request directly to @flosta_agent chat
    await update(ref(db, `users/${currentUser.id}`), {
      usdBalance: Number(((currentUser.usdBalance || 0) - amount).toFixed(2)),
    });

    const chatId = [currentUser.id, OFFICIAL_IDS.AGENT].sort().join('__');
    const reqRef = push(ref(db, `chats/${chatId}/messages`));
    await set(reqRef, {
      id: reqRef.key || String(Date.now()),
      senderId: currentUser.id,
      text: `طلب سحب أرباح جديد بمبلغ $${amount.toFixed(2)} عبر ${withdrawMethod}`,
      withdrawalRequest: {
        method: withdrawMethod,
        amountUsd: amount,
        accountInfo: accountInfo.trim(),
        status: 'pending',
      },
      createdAt: Date.now(),
    });

    const replyRef = push(ref(db, `chats/${chatId}/messages`));
    await set(replyRef, {
      id: replyRef.key || String(Date.now() + 1),
      senderId: OFFICIAL_IDS.AGENT,
      text: `تم استلام طلب السحب الخاص بك (${withdrawMethod}) بمبلغ $${amount.toFixed(2)}. فريق وكيل فلوستا المالي يراجع الطلب الآن.`,
      createdAt: Date.now() + 50,
    });

    onClose();
    onOpenAgentChat();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden">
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

        <div className="p-4 space-y-4">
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
          <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-900 rounded-xl border border-zinc-800">
            {[
              { id: 'overview', label: 'التحويل الفوري' },
              { id: 'earn', label: 'كسب النقاط' },
              { id: 'withdraw', label: 'سحب الأرباح' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id as 'overview' | 'earn' | 'withdraw');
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
            <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
              {statusMsg}
            </p>
          )}
          {errorMsg && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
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
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">مشاهدة إعلان تفاعلي</p>
                  <p className="text-xs text-zinc-400 mt-0.5">اربح +150 نقطة فورية</p>
                </div>
                <button
                  type="button"
                  disabled={adWatching}
                  onClick={handleWatchAd}
                  className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold shrink-0"
                >
                  {adWatching ? 'جاري المشاهدة...' : 'مشاهدة الآن'}
                </button>
              </div>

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
                      className="px-4 py-2 rounded-xl bg-[#0095F6] text-white text-xs font-semibold"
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

              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">مهام التطبيقات السريعة</p>
                  <p className="text-xs text-zinc-400 mt-0.5">تجربة سريعة · +300 نقطة</p>
                </div>
                <button
                  type="button"
                  onClick={handleQuickAppTask}
                  className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold shrink-0"
                >
                  إتمام المهمة
                </button>
              </div>
            </div>
          )}

          {tab === 'withdraw' && (
            <form onSubmit={handleWithdrawSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">وسيلة الدفع</label>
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

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">رقم المحفظة / الاسم الكامل / عنوان USDT</label>
                <input
                  type="text"
                  value={accountInfo}
                  onChange={(e) => setAccountInfo(e.target.value)}
                  placeholder="أدخل بيانات الاستلام بدقة"
                  required
                  className="w-full h-11 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                />
              </div>

              <button
                type="submit"
                className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-white text-sm font-semibold transition-colors"
              >
                إرسال طلب السحب إلى وكيل فلوستا (@flosta_agent)
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
