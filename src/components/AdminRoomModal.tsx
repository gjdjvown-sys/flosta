import React, { useEffect, useMemo, useState } from 'react';
import { db, isPrimaryAdminUser, OFFICIAL_IDS, onValue, push, ref, update } from '../lib/firebase';
import { sanitizeMediaUrl } from '../lib/urlSafety';
import { sendPushNotification } from '../services/notifications';
import { FlostaUser, ReportItem, WithdrawalRequest } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { CloseIcon, VerifiedBadge } from './Icons';

interface AdminRoomModalProps {
  currentUser: FlostaUser;
  usersMap: Record<string, FlostaUser>;
  onClose: () => void;
  onOpenProfile: (userId: string) => void;
}

export const AdminRoomModal: React.FC<AdminRoomModalProps> = ({
  currentUser,
  usersMap,
  onClose,
  onOpenProfile,
}) => {
  const [tab, setTab] = useState<'users' | 'reports' | 'withdrawals' | 'broadcast'>('reports');
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [previewEvidenceUrl, setPreviewEvidenceUrl] = useState<string | null>(null);
  const [broadcastTitle, setBroadcastTitle] = useState('إعلان رسمي من إدارة فلوستا');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const isAuthorizedAdmin = isPrimaryAdminUser(currentUser);

  useEffect(() => {
    if (!isAuthorizedAdmin) return;
    const unsubReports = onValue(ref(db, 'reports'), (snap) => {
      const val = (snap.val() || {}) as Record<string, ReportItem>;
      const list = Object.values(val).sort((a, b) => {
        const aPending = (a.status || 'pending') === 'pending' ? 0 : 1;
        const bPending = (b.status || 'pending') === 'pending' ? 0 : 1;
        if (aPending !== bPending) return aPending - bPending;
        return b.createdAt - a.createdAt;
      });
      setReports(list);
    });

    const unsubWithdrawals = onValue(ref(db, 'withdrawalRequests'), (snap) => {
      const val = (snap.val() || {}) as Record<string, WithdrawalRequest>;
      const list = Object.values(val).sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        return b.createdAt - a.createdAt;
      });
      setWithdrawals(list);
    });

    return () => {
      unsubReports();
      unsubWithdrawals();
    };
  }, [isAuthorizedAdmin]);

  const usersList = useMemo(() => {
    const q = userSearch.trim().toLowerCase().replace(/^@+/, '');
    return Object.values(usersMap)
      .filter((u) => {
        if (!q) return true;
        return (
          u.fullName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [usersMap, userSearch]);

  const pendingReportsCount = reports.filter((r) => (r.status || 'pending') === 'pending').length;
  const pendingWithdrawalsCount = withdrawals.filter((w) => w.status === 'pending').length;

  if (!isAuthorizedAdmin) {
    return null;
  }

  const handleToggleBanUser = async (target: FlostaUser) => {
    if (target.id === OFFICIAL_IDS.TREASURY || target.username.toLowerCase() === 'flosta') {
      return;
    }
    const nextBanned = !Boolean(target.isBanned);
    await update(ref(db, `users/${target.id}`), {
      isBanned: nextBanned,
      bannedAt: nextBanned ? Date.now() : null,
      bannedReason: nextBanned ? 'مخالفة قواعد وشروط فلوستا' : null,
    });
    setFeedback(
      nextBanned
        ? `تم حظر حساب @${target.username} بنجاح.`
        : `تم فك الحظر عن حساب @${target.username}.`
    );
  };

  const handleToggleVerifyUser = async (target: FlostaUser) => {
    const nextVerified = !Boolean(target.verified);
    await update(ref(db, `users/${target.id}`), {
      verified: nextVerified,
      verifiedAt: nextVerified ? Date.now() : null,
      identityLocked: nextVerified,
    });
    setFeedback(
      nextVerified
        ? `تم منح الشارة الزرقاء لحساب @${target.username}.`
        : `تم إلغاء الشارة الزرقاء عن حساب @${target.username}.`
    );
  };

  const handleAcceptAndBanReport = async (report: ReportItem) => {
    setBusyId(report.id);
    setFeedback('');
    try {
      const targetUser = usersMap[report.targetUserId];
      const offenderUsername =
        report.targetUsername || targetUser?.username || 'user';

      if (
        report.targetUserId &&
        report.targetUserId !== OFFICIAL_IDS.TREASURY &&
        offenderUsername.toLowerCase() !== 'flosta'
      ) {
        await update(ref(db, `users/${report.targetUserId}`), {
          isBanned: true,
          bannedAt: Date.now(),
          bannedReason: report.reason || 'مخالفة قواعد المجتمع',
        });
      }

      await update(ref(db, `reports/${report.id}`), {
        status: 'accepted',
        reviewedAt: Date.now(),
        reviewedBy: currentUser.id,
      });

      const officialMessage = `تم إزالة الحساب: @${offenderUsername} — شكراً لك على حرصك في حماية تطبيقنا واتباع القواعد.`;

      if (report.reporterId) {
        await sendPushNotification({
          recipientId: report.reporterId,
          sender: currentUser,
          type: 'report_result',
          title: 'تم رد شركة فلوستا على تقديم بلاغك بنجاح',
          body: 'تمت مراجعة البلاغ واتخاذ الإجراء الرسمي — اضغط لعرض القرار.',
          targetId: report.id,
          officialDecision: 'accepted',
          offendingUsername: offenderUsername,
          officialMessage,
        });
      }

      setFeedback(`تم قبول البلاغ، حظر @${offenderUsername}، وإرسال الرد الرسمي للمُبلِّغ.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectReport = async (report: ReportItem) => {
    setBusyId(report.id);
    setFeedback('');
    try {
      await update(ref(db, `reports/${report.id}`), {
        status: 'rejected',
        reviewedAt: Date.now(),
        reviewedBy: currentUser.id,
      });

      const officialMessage =
        'تمت مراجعة بلاغك من قبل فريق الأمان في فلوستا ولم يُثبت وجود مخالفة لقواعد المجتمع.';

      if (report.reporterId) {
        await sendPushNotification({
          recipientId: report.reporterId,
          sender: currentUser,
          type: 'report_result',
          title: 'رد شركة فلوستا على بلاغك',
          body: 'تمت المراجعة ولم يُثبت وجود مخالفة للقواعد.',
          targetId: report.id,
          officialDecision: 'rejected',
          officialMessage,
        });
      }

      setFeedback('تم إغلاق البلاغ وإرسال إشعار النتيجة للمُبلِّغ.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkWithdrawalPaid = async (req: WithdrawalRequest) => {
    setBusyId(req.id);
    setFeedback('');
    try {
      await update(ref(db, `withdrawalRequests/${req.id}`), {
        status: 'paid',
        paidAt: Date.now(),
      });

      await sendPushNotification({
        recipientId: req.userId,
        sender: currentUser,
        type: 'system',
        title: 'تم تحويل أرباحك بنجاح',
        body: `تم دفع مبلغ $${req.amountUsd.toFixed(2)} عبر ${req.method} إلى ${req.walletNumber}.`,
      });

      setFeedback(`تم تأكيد دفع طلب السحب لـ @${req.username} بمبلغ $${req.amountUsd.toFixed(2)}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = broadcastTitle.trim();
    const body = broadcastBody.trim();
    if (!title || !body) return;

    setBusyId('broadcast');
    setFeedback('');
    try {
      const updates: Record<string, unknown> = {};
      const now = Date.now();
      let sentCount = 0;

      for (const u of Object.values(usersMap)) {
        if (u.id === currentUser.id || u.isBanned) continue;
        const notifRef = push(ref(db, `notifications/${u.id}`));
        const notifId = notifRef.key || `bc_${now}_${sentCount}`;
        updates[`notifications/${u.id}/${notifId}`] = {
          id: notifId,
          recipientId: u.id,
          senderId: currentUser.id,
          senderName: currentUser.fullName,
          senderAvatar: currentUser.avatar,
          type: 'system',
          title,
          body,
          read: false,
          createdAt: now,
        };
        sentCount += 1;
      }

      if (Object.keys(updates).length > 0) {
        await update(ref(db), updates);
      }
      setBroadcastBody('');
      setFeedback(`تم إرسال الإشعار العام بنجاح إلى ${sentCount} مستخدم.`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-2xl h-[90vh] bg-zinc-950 border border-zinc-800 rounded-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between bg-zinc-950">
          <div className="flex items-center gap-2.5">
            <VerifiedBadge className="w-5 h-5" />
            <div>
              <h2 className="text-sm font-display font-bold text-white">غرفة الإدارة الخاصة (@flosta)</h2>
              <p className="text-[11px] text-zinc-400">
                صندوق البلاغات، إدارة المستخدمين، طلبات السحب، والإشعارات العامة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق غرفة الإدارة"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="p-2.5 border-b border-zinc-900 grid grid-cols-4 gap-1 bg-zinc-950">
          {[
            { id: 'reports', label: `البلاغات (${pendingReportsCount})` },
            { id: 'users', label: `المستخدمون (${usersList.length})` },
            { id: 'withdrawals', label: `السحب (${pendingWithdrawalsCount})` },
            { id: 'broadcast', label: 'إشعار عام' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id as 'users' | 'reports' | 'withdrawals' | 'broadcast');
                setFeedback('');
              }}
              className={`py-2 px-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-colors ${
                tab === t.id
                  ? 'bg-[#0095F6] text-white'
                  : 'bg-zinc-900 text-zinc-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {feedback && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">
            {feedback}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {tab === 'reports' && (
            <>
              {reports.length === 0 ? (
                <p className="text-center text-xs text-zinc-500 py-14">لا توجد بلاغات واردة حالياً</p>
              ) : (
                reports.map((rep) => {
                  const status = rep.status || 'pending';
                  const target = usersMap[rep.targetUserId];
                  const reporter = usersMap[rep.reporterId];
                  const offenderUsername = rep.targetUsername || target?.username || 'user';
                  const reporterUsername = rep.reporterUsername || reporter?.username || 'user';

                  return (
                    <div
                      key={rep.id}
                      className="p-4 rounded-2xl bg-zinc-900/75 border border-zinc-800 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-white">
                              المُبلَّغ ضده: @{offenderUsername}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                status === 'accepted'
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : status === 'rejected'
                                  ? 'bg-zinc-800 text-zinc-400'
                                  : 'bg-amber-500/15 text-amber-300'
                              }`}
                            >
                              {status === 'accepted'
                                ? 'مقبول (تم الحظر)'
                                : status === 'rejected'
                                ? 'مرفوض'
                                : 'قيد المراجعة'}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400">
                            المُبلِّغ: @{reporterUsername} · نوع البلاغ: {rep.reason}
                          </p>
                        </div>
                        <span className="text-[10px] text-zinc-500 font-mono-num shrink-0">
                          {new Date(rep.createdAt).toLocaleDateString('ar-EG')}
                        </span>
                      </div>

                      {rep.details && (
                        <p className="text-xs text-zinc-200 bg-black/40 border border-zinc-800 rounded-xl p-2.5 leading-relaxed">
                          {rep.details}
                        </p>
                      )}

                      {rep.previewText && (
                        <p className="text-[11px] text-zinc-400 truncate">
                          المحتوى المُبلَّغ عنه: {rep.previewText}
                        </p>
                      )}

                      {sanitizeMediaUrl(rep.evidenceUrl) && (
                        <div className="space-y-1">
                          <p className="text-[11px] text-sky-400 font-semibold">الدليل المرفق:</p>
                          <button
                            type="button"
                            onClick={() => setPreviewEvidenceUrl(sanitizeMediaUrl(rep.evidenceUrl))}
                            className="block rounded-xl overflow-hidden border border-zinc-700 hover:border-sky-500 transition-colors"
                          >
                            <img
                              src={sanitizeMediaUrl(rep.evidenceUrl)}
                              alt="دليل البلاغ"
                              className="max-h-44 object-cover"
                            />
                          </button>
                        </div>
                      )}

                      {status === 'pending' && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => handleAcceptAndBanReport(rep)}
                            className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                          >
                            ✅ قبول وحظر الحساب
                          </button>
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => handleRejectReport(rep)}
                            className="h-10 rounded-xl bg-rose-600/90 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                          >
                            ❌ رفض البلاغ
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}

          {tab === 'users' && (
            <div className="space-y-3">
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="ابحث عن مستخدم بالاسم أو اليوزر..."
                className="w-full h-10 px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
              />

              <div className="space-y-2">
                {usersList.map((u) => {
                  const isSelfAdmin = u.id === currentUser.id || u.username.toLowerCase() === 'flosta';
                  return (
                    <div
                      key={u.id}
                      className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800 flex flex-wrap items-center justify-between gap-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenProfile(u.id);
                        }}
                        className="flex items-center gap-2.5 min-w-0 text-right"
                      >
                        <Avatar src={u.avatar} name={u.fullName} size="sm" />
                        <div className="min-w-0">
                          <UserNameBadge
                            name={u.fullName}
                            verified={u.verified}
                            className="text-xs font-bold text-white"
                          />
                          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                            <span dir="ltr">@{u.username}</span>
                            {u.isBanned && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 text-[10px] font-bold">
                                محظور
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleVerifyUser(u)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                            u.verified
                              ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                              : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white'
                          }`}
                        >
                          {u.verified ? 'إلغاء التوثيق' : 'منح الشارة الزرقاء'}
                        </button>

                        {!isSelfAdmin && (
                          <button
                            type="button"
                            onClick={() => handleToggleBanUser(u)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                              u.isBanned
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                            }`}
                          >
                            {u.isBanned ? 'فك الحظر' : 'حظر الحساب'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'withdrawals' && (
            <div className="space-y-2.5">
              {withdrawals.length === 0 ? (
                <p className="text-center text-xs text-zinc-500 py-14">لا توجد طلبات سحب أسبوعية حالياً</p>
              ) : (
                withdrawals.map((req) => (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-2xl bg-zinc-900/75 border border-zinc-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{req.fullName}</span>
                        <span className="text-[11px] text-sky-400" dir="ltr">
                          @{req.username}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300 font-semibold">{req.method}</p>
                      <p className="text-xs text-zinc-400">
                        المحفظة: <span className="text-white font-mono-num">{req.walletNumber}</span> · المبلغ:{' '}
                        <span className="text-emerald-400 font-mono-num font-bold">
                          ${req.amountUsd.toFixed(2)}
                        </span>
                      </p>
                    </div>

                    {req.status === 'paid' ? (
                      <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-bold shrink-0">
                        مدفوع ✓
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleMarkWithdrawalPaid(req)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold shrink-0 transition-colors"
                      >
                        تم الدفع
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'broadcast' && (
            <form onSubmit={handleSendBroadcast} className="space-y-3.5 p-4 rounded-2xl bg-zinc-900/70 border border-zinc-800">
              <h3 className="text-sm font-display font-bold text-white">إرسال إشعار عام لجميع المستخدمين</h3>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">عنوان الإشعار</label>
                <input
                  type="text"
                  value={broadcastTitle}
                  onChange={(e) => setBroadcastTitle(e.target.value)}
                  required
                  className="w-full h-11 px-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">نص الرسالة</label>
                <textarea
                  rows={4}
                  value={broadcastBody}
                  onChange={(e) => setBroadcastBody(e.target.value)}
                  placeholder="اكتب الإشعار الرسمي الذي سيظهر لجميع أعضاء فلوستا..."
                  required
                  className="w-full p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 resize-none focus:outline-none focus:border-sky-500"
                />
              </div>
              <button
                type="submit"
                disabled={busyId === 'broadcast'}
                className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white text-sm font-bold transition-colors"
              >
                {busyId === 'broadcast' ? 'جاري الإرسال...' : 'إرسال الإشعار العام للجميع'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Full Evidence Viewer */}
      {sanitizeMediaUrl(previewEvidenceUrl) && (
        <div
          className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setPreviewEvidenceUrl(null)}
        >
          <img
            src={sanitizeMediaUrl(previewEvidenceUrl)}
            alt="دليل البلاغ"
            className="max-w-full max-h-[88vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
