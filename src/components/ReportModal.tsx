import React, { useState } from 'react';
import { uploadToCloudinary } from '../lib/cloudinary';
import { db, getChatId, OFFICIAL_IDS, push, ref, set } from '../lib/firebase';
import { useAppPreferences } from '../lib/preferences';
import { isSafeUploadFile } from '../lib/urlSafety';
import { FlostaUser } from '../types';
import { CloseIcon, ImageIcon } from './Icons';

export interface ReportTarget {
  targetType: 'post' | 'reel' | 'story' | 'user' | 'comment' | 'chat';
  targetId: string;
  targetUserId: string;
  targetUserName?: string;
  targetUsername?: string;
  previewText?: string;
}

interface ReportModalProps {
  target: ReportTarget;
  currentUser: FlostaUser;
  onClose: () => void;
  onSubmitted: (msg: string) => void;
  onBlockUser: (targetUserId: string) => Promise<void> | void;
  canBlockTarget?: boolean;
  isAlreadyBlocked?: boolean;
}

const REPORT_REASONS = [
  'محتوى غير مرغوب فيه أو مزعج (سبام)',
  'كلام يحض على الكراهية أو التنمر والمضايقة',
  'انتحال شخصية أو حساب وهمي',
  'عنف أو محتوى خطير',
  'محتوى غير لائق أو خادش للحياء',
  'احتيال أو معلومات مضللة',
  'سبب آخر',
];

const TYPE_TITLE_MAP: Record<ReportTarget['targetType'], string> = {
  post: 'الإبلاغ عن المنشور',
  reel: 'الإبلاغ عن الريلز',
  story: 'الإبلاغ عن القصة',
  user: 'الإبلاغ عن الحساب',
  comment: 'الإبلاغ عن التعليق',
  chat: 'الإبلاغ عن المحادثة',
};

export const ReportModal: React.FC<ReportModalProps> = ({
  target,
  currentUser,
  onClose,
  onSubmitted,
  onBlockUser,
  canBlockTarget = true,
  isAlreadyBlocked = false,
}) => {
  const { tr } = useAppPreferences();
  const [selectedReason, setSelectedReason] = useState<string>('');
  const [details, setDetails] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [evidencePreview, setEvidencePreview] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedDone, setSubmittedDone] = useState(false);
  const [blockedNow, setBlockedNow] = useState(isAlreadyBlocked);
  const [errorMsg, setErrorMsg] = useState('');

  const handleEvidencePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSafeUploadFile(file, 'image') || file.size > 15 * 1024 * 1024) {
      setErrorMsg('يرجى اختيار صورة صالحة (JPG/PNG/WebP/GIF) بحجم أقل من 15 ميجابايت.');
      return;
    }
    setErrorMsg('');
    if (evidencePreview.startsWith('blob:')) URL.revokeObjectURL(evidencePreview);
    setEvidenceFile(file);
    setEvidencePreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (reasonOverride?: string) => {
    const reason = (reasonOverride || selectedReason).trim();
    if (!reason || submitting) return;
    setSubmitting(true);
    try {
      let evidenceUrl = '';
      if (evidenceFile) {
        evidenceUrl = await uploadToCloudinary(evidenceFile, 'image').catch(() => '');
      }

      const reportRef = push(ref(db, 'reports'));
      const now = Date.now();
      await set(reportRef, {
        id: reportRef.key || String(now),
        targetType: target.targetType,
        targetId: target.targetId,
        targetUserId: target.targetUserId,
        targetUsername: target.targetUsername || '',
        targetUserName: target.targetUserName || '',
        reporterId: currentUser.id,
        reporterUsername: currentUser.username,
        reporterName: currentUser.fullName,
        reason,
        status: 'pending',
        ...(details.trim() ? { details: details.trim() } : {}),
        ...(target.previewText ? { previewText: target.previewText.slice(0, 180) } : {}),
        ...(evidenceUrl ? { evidenceUrl } : {}),
        createdAt: now,
      });

      const chatId = getChatId(currentUser.id, OFFICIAL_IDS.TREASURY);
      const msgRef = push(ref(db, `chats/${chatId}/messages`));
      await set(msgRef, {
        id: msgRef.key || String(now),
        senderId: currentUser.id,
        text: `بلاغ رسمي (${TYPE_TITLE_MAP[target.targetType]}) ضد @${target.targetUsername || target.targetUserId}\nالسبب: ${reason}${details.trim() ? `\nالتفاصيل: ${details.trim()}` : ''}`,
        ...(evidenceUrl ? { imageUrl: evidenceUrl } : {}),
        createdAt: now,
      });

      setSubmittedDone(true);
      onSubmitted('تم إرسال البلاغ بنجاح لمراجعة إدارة فلوستا');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-zinc-950 border-t sm:border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl overflow-hidden max-h-[88vh] flex flex-col shadow-2xl"
      >
        <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-900 flex items-center justify-between">
          <span className="w-9" />
          <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white">
            {submittedDone ? tr('تم استلام البلاغ', 'Report Received') : TYPE_TITLE_MAP[target.targetType]}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('إغلاق', 'Close')}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>

        {submittedDone ? (
          <div className="p-5 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-500 dark:text-emerald-400">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="w-6 h-6">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div className="space-y-1">
              <h4 className="text-base font-display font-bold text-zinc-900 dark:text-white">
                {tr('شكراً لإبلاغنا', 'Thanks for reporting')}
              </h4>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {tr(
                  'وصل بلاغك مع الأدلة المرفقة إلى غرفة الإدارة الخاصة (@flosta) وسيتم الرد عليك بإشعار رسمي فور المراجعة.',
                  'Your report has been sent to Flosta moderation (@flosta) and you will receive an update once reviewed.'
                )}
              </p>
            </div>

            {canBlockTarget && target.targetUserId !== currentUser.id && !blockedNow && (
              <button
                type="button"
                onClick={async () => {
                  await onBlockUser(target.targetUserId);
                  setBlockedNow(true);
                }}
                className="w-full h-11 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/40 text-xs font-bold text-rose-500 dark:text-rose-400 transition-colors"
              >
                {tr(
                  `حظر ${target.targetUsername ? `@${target.targetUsername}` : 'هذا المستخدم'} أيضاً`,
                  `Also block ${target.targetUsername ? `@${target.targetUsername}` : 'this user'}`
                )}
              </button>
            )}

            {blockedNow && (
              <p className="text-xs font-semibold text-rose-500 dark:text-rose-400">
                {tr(
                  `تم حظر ${target.targetUsername ? `@${target.targetUsername}` : 'المستخدم'} ولن يظهر لك محتواه.`,
                  `Blocked ${target.targetUsername ? `@${target.targetUsername}` : 'user'}.`
                )}
              </p>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-sm font-semibold text-white transition-colors"
            >
              {tr('تم', 'Done')}
            </button>
          </div>
        ) : (
          <div className="p-4 space-y-3 overflow-y-auto">
            <div className="space-y-1">
              <p className="text-xs font-bold text-zinc-900 dark:text-white">
                {tr('لماذا تريد الإبلاغ عن هذا المحتوى؟', 'Why are you reporting this?')}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {tr('بلاغك سري تماماً ولن يظهر للمستخدم المبلّغ عنه.', 'Your report is anonymous.')}
              </p>
            </div>

            <div className="divide-y divide-zinc-200 dark:divide-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden bg-zinc-50 dark:bg-zinc-900/40">
              {REPORT_REASONS.map((reason) => {
                const selected = selectedReason === reason;
                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setSelectedReason(reason)}
                    className={`w-full px-4 py-3 flex items-center justify-between text-start text-xs transition-colors ${
                      selected
                        ? 'bg-sky-500/15 text-zinc-900 dark:text-white font-bold'
                        : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <span>{reason}</span>
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                        selected ? 'border-[#0095F6] bg-[#0095F6]' : 'border-zinc-400 dark:border-zinc-600'
                      }`}
                    >
                      {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedReason && (
              <div className="space-y-2.5 pt-1">
                <textarea
                  rows={2}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder={tr('تفاصيل إضافية (اختياري)...', 'Additional details (optional)...')}
                  className="w-full p-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-500 resize-none focus:outline-none focus:border-sky-500"
                />

                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
                    <ImageIcon className="w-4 h-4 text-sky-500 dark:text-sky-400" />
                    <span>
                      {evidenceFile
                        ? tr('تغيير صورة الدليل', 'Change screenshot')
                        : tr('إرفاق لقطة شاشة كدليل (اختياري)', 'Attach screenshot (optional)')}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={handleEvidencePick}
                      className="hidden"
                    />
                  </label>
                  {evidencePreview && (
                    <img
                      src={evidencePreview}
                      alt=""
                      className="w-10 h-10 rounded-lg object-cover border border-zinc-300 dark:border-zinc-700"
                    />
                  )}
                </div>

                {errorMsg && <p className="text-[11px] text-rose-500 dark:text-rose-400">{errorMsg}</p>}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmit()}
                  className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-bold text-white transition-colors"
                >
                  {submitting
                    ? tr('جاري رفع الدليل وإرسال البلاغ...', 'Submitting report...')
                    : tr('إرسال البلاغ الآن', 'Submit Report')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
