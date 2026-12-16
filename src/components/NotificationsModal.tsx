import React, { useRef } from 'react';
import { useAppPreferences } from '../lib/preferences';
import { PushNotificationItem } from '../types';
import { Avatar } from './Avatar';
import { BackArrowIcon, BellIcon } from './Icons';
import { PullToRefreshIndicator, usePullToRefresh } from './PullToRefresh';

interface NotificationsModalProps {
  notifications: PushNotificationItem[];
  pushPermission: NotificationPermission | 'unsupported';
  onEnablePush: () => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onSelectNotification: (notif: PushNotificationItem) => void;
  onRefresh?: () => Promise<void> | void;
  onClose: () => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  notifications,
  pushPermission,
  onEnablePush,
  onMarkAllRead,
  onSelectNotification,
  onRefresh,
  onClose,
}) => {
  const { tr } = useAppPreferences();
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  const { pullDistance, refreshing, isPulling } = usePullToRefresh({
    containerRef: listScrollRef,
    enabled: false,
    onRefresh,
  });

  const typeLabel: Record<string, string> = {
    message: tr('رسالة مباشرة', 'Direct message'),
    comment: tr('تعليق جديد', 'New comment'),
    like: tr('إعجاب', 'Like'),
    live: tr('بث مباشر الآن', 'Live now'),
    follow: tr('متابعة جديدة', 'New follower'),
    follow_request: tr('طلب متابعة لحسابك الخاص', 'Follow request'),
    call: tr('مكالمة واردة', 'Incoming call'),
    mention: tr('إشارة (@)', 'Mention (@)'),
    repost: tr('إعادة نشر', 'Repost'),
    story_reaction: tr('تفاعل مع قصتك', 'Story reaction'),
    story_question: tr('سؤال في قصتك', 'Story question'),
    report_result: tr('قرار إدارة فلوستا', 'Flosta moderation update'),
    system: tr('تنبيه فلوستا', 'Flosta notice'),
  };

  return (
    <div className="fixed inset-0 z-50 w-screen h-[100dvh] bg-white dark:bg-black flex flex-col overflow-hidden">
      <div className="w-full sm:max-w-lg sm:mx-auto sm:border-x sm:border-zinc-200 dark:sm:border-zinc-900 h-full bg-white dark:bg-black flex flex-col relative overflow-hidden">
        {/* Sticky Instagram-style Header */}
        <header className="px-3.5 py-3 border-b border-zinc-200 dark:border-zinc-900 bg-white/95 dark:bg-black/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('رجوع', 'Back')}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
            >
              <BackArrowIcon className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <BellIcon className="w-5 h-5 text-zinc-900 dark:text-white" />
              <h2 className="text-base font-display font-bold text-zinc-900 dark:text-white">
                {tr('الإشعارات', 'Notifications')}
              </h2>
            </div>
          </div>

          {notifications.some((n) => !n.read) && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#0095F6] hover:bg-[#0095F6]/10 transition-colors"
            >
              {tr('تحديد الكل كمقروء', 'Mark all read')}
            </button>
          )}
        </header>

        {/* Browser Push Banner */}
        {pushPermission !== 'granted' && pushPermission !== 'unsupported' && (
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-900 bg-zinc-50 dark:bg-zinc-950 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <p className="text-xs font-bold text-zinc-900 dark:text-white">
                {tr('تفعيل إشعارات الجهاز', 'Enable Device Notifications')}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                {tr(
                  'استقبل تنبيهات الرسائل والتفاعلات فوراً حتى عند تصغير التطبيق',
                  'Get instant alerts for messages and likes even in background'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={onEnablePush}
              className="px-3.5 py-1.5 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] text-xs font-bold text-white shrink-0 transition-colors"
            >
              {tr('تفعيل', 'Enable')}
            </button>
          </div>
        )}

        {isPulling && (pullDistance > 15 || refreshing) && (
          <PullToRefreshIndicator
            pullDistance={pullDistance}
            refreshing={refreshing}
            positioning="absolute"
            topOffsetClass="top-14"
          />
        )}

        {/* Scrollable Notifications Feed (Pull-to-Refresh triggers strictly at scrollTop === 0) */}
        <div
          ref={listScrollRef}
          className="flex-1 overflow-y-auto overscroll-y-contain divide-y divide-zinc-200/80 dark:divide-zinc-900/70"
        >
          {notifications.length === 0 ? (
            <div className="py-24 text-center px-6 space-y-2">
              <div className="w-14 h-14 mx-auto rounded-full bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-zinc-500 dark:text-zinc-400">
                <BellIcon className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                {tr('لا توجد إشعارات حالياً', 'No notifications yet')}
              </p>
              <p className="text-xs text-zinc-500 max-w-xs mx-auto leading-relaxed">
                {tr(
                  'عندما يعجب أصدقاؤك بمنشوراتك أو يعلقون أو يراسلونك ستظهر جميع التنبيهات هنا.',
                  'When friends like, comment, or message you, updates appear here.'
                )}
              </p>
            </div>
          ) : (
            notifications.map((notif) => {
              const mins = Math.max(1, Math.floor((Date.now() - notif.createdAt) / 60000));
              const timeStr =
                mins < 60
                  ? tr(`${mins} د`, `${mins}m`)
                  : mins < 1440
                  ? tr(`${Math.floor(mins / 60)} س`, `${Math.floor(mins / 60)}h`)
                  : tr(`${Math.floor(mins / 1440)} ي`, `${Math.floor(mins / 1440)}d`);

              return (
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => onSelectNotification(notif)}
                  className={`w-full flex items-start gap-3 px-4 py-3.5 text-start hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors ${
                    !notif.read ? 'bg-[#0095F6]/8' : ''
                  }`}
                >
                  <div className="relative shrink-0">
                    <Avatar src={notif.senderAvatar} name={notif.senderName} size="md" />
                    {!notif.read && (
                      <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#0095F6] ring-2 ring-white dark:ring-black" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-zinc-900 dark:text-white truncate">{notif.title}</span>
                      <span className="text-[11px] text-zinc-500 shrink-0 font-mono-num">{timeStr}</span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-0.5 line-clamp-2 emoji-native leading-relaxed">
                      {notif.body}
                    </p>
                    <p className="text-[11px] text-zinc-500 mt-1">
                      {typeLabel[notif.type] || tr('إشعار', 'Notification')}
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
