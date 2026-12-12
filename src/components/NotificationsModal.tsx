import React from 'react';
import { PushNotificationItem } from '../types';
import { Avatar } from './Avatar';
import { BellIcon, CloseIcon } from './Icons';

interface NotificationsModalProps {
  notifications: PushNotificationItem[];
  pushPermission: NotificationPermission | 'unsupported';
  onEnablePush: () => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onSelectNotification: (notif: PushNotificationItem) => void;
  onClose: () => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  notifications,
  pushPermission,
  onEnablePush,
  onMarkAllRead,
  onSelectNotification,
  onClose,
}) => {
  const typeLabel: Record<string, string> = {
    message: 'رسالة مباشرة',
    comment: 'تعليق جديد',
    like: 'إعجاب',
    live: 'بث مباشر الآن',
    follow: 'متابعة جديدة',
    call: 'مكالمة واردة',
    mention: 'إشارة (@)',
    story_reaction: 'تفاعل مع قصتك',
    story_question: 'سؤال في قصتك',
    report_result: 'قرار إدارة فلوستا',
    system: 'تنبيه فلوستا',
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center">
      <div className="w-full sm:max-w-md h-[82vh] sm:h-[75vh] bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BellIcon className="w-5 h-5 text-white" />
            <h2 className="text-sm font-display font-bold text-white">الإشعارات الفورية</h2>
          </div>
          <div className="flex items-center gap-2">
            {notifications.some((n) => !n.read) && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-xs font-semibold text-[#0095F6] hover:underline"
              >
                تحديد الكل كمقروء
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* FCM Browser Push Banner */}
        <div className="px-4 py-3 border-b border-zinc-900 bg-zinc-900/50 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-white">إشعارات Firebase الفورية</p>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              {pushPermission === 'granted'
                ? 'مفعّلة للرسائل، التعليقات، الإعجابات، والبث المباشر'
                : 'فعّل الإشعارات لتلقي تنبيهات فورية حتى عند تصغير التطبيق'}
            </p>
          </div>
          {pushPermission !== 'granted' && pushPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={onEnablePush}
              className="px-3 py-1.5 rounded-lg bg-[#0095F6] hover:bg-[#1877F2] text-xs font-semibold text-white shrink-0"
            >
              تفعيل
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-900">
          {notifications.length === 0 ? (
            <div className="py-16 text-center px-6">
              <p className="text-sm font-medium text-zinc-300">لا توجد إشعارات حالياً</p>
              <p className="text-xs text-zinc-500 mt-1">
                ستصلك التنبيهات فور وصول رسائل أو إعجابات أو تعليقات أو بدء بث مباشر
              </p>
            </div>
          ) : (
            notifications.map((notif) => {
              const mins = Math.max(1, Math.floor((Date.now() - notif.createdAt) / 60000));
              const timeStr = mins < 60 ? `${mins} د` : `${Math.floor(mins / 60)} س`;

              return (
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => onSelectNotification(notif)}
                  className={`w-full flex items-start gap-3 p-3.5 text-right hover:bg-zinc-900/60 transition-colors ${
                    !notif.read ? 'bg-sky-500/5' : ''
                  }`}
                >
                  <Avatar src={notif.senderAvatar} name={notif.senderName} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">{notif.title}</span>
                      <span className="text-[11px] text-zinc-500 shrink-0">{timeStr}</span>
                    </div>
                    <p className="text-xs text-zinc-300 mt-0.5 line-clamp-2">{notif.body}</p>
                    <p className="text-[11px] text-zinc-500 mt-1">
                      {typeLabel[notif.type] || 'إشعار'}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
