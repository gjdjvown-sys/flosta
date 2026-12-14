import { getAuthHeaders } from '../lib/authSession';
import { db, get, push, ref, set } from '../lib/firebase';
import { FlostaUser, NotificationType, PushNotificationItem } from '../types';

interface SendNotificationInput {
  recipientId: string;
  sender: Pick<FlostaUser, 'id' | 'fullName' | 'username' | 'avatar'>;
  type: NotificationType;
  title: string;
  body: string;
  targetId?: string;
  storyId?: string;
  officialDecision?: 'accepted' | 'rejected';
  offendingUsername?: string;
  officialMessage?: string;
}

export async function sendPushNotification(input: SendNotificationInput): Promise<void> {
  const senderId = input.sender?.id || '';
  if (!input.recipientId || !senderId || input.recipientId === senderId) return;

  try {
    const notifRef = push(ref(db, `notifications/${input.recipientId}`));
    const payload: Record<string, unknown> = {
      id: notifRef.key || String(Date.now()),
      recipientId: input.recipientId,
      senderId,
      senderName: input.sender?.fullName || input.sender?.username || 'مستخدم فلوستا',
      senderUsername: input.sender?.username || 'user',
      senderAvatar: input.sender?.avatar || '',
      type: input.type,
      title: input.title || '',
      body: input.body || '',
      targetId: input.targetId || '',
      read: false,
      createdAt: Date.now(),
    };

    if (input.storyId) payload.storyId = input.storyId;
    if (input.officialDecision) payload.officialDecision = input.officialDecision;
    if (input.offendingUsername) payload.offendingUsername = input.offendingUsername;
    if (input.officialMessage) payload.officialMessage = input.officialMessage;

    // Purge any undefined fields to guarantee Firebase RTDB set() never fails
    const cleanPayload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(payload)) {
      if (value !== undefined) {
        cleanPayload[key] = value;
      }
    }

    await set(notifRef, cleanPayload);

    // Also attempt FCM push dispatch if recipient registered an FCM device token
    const recipientSnap = await get(ref(db, `users/${input.recipientId}/fcmToken`));
    const token = recipientSnap.val();
    if (token) {
      fetch('/api/fcm/dispatch', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          token,
          title: input.title,
          body: input.body,
          data: {
            type: input.type,
            targetId: input.targetId || '',
            senderId,
          },
        }),
      }).catch(() => undefined);
    }
  } catch (err) {
    console.error('Failed to push notification:', err);
  }
}

export async function notifyFollowersOfLive(
  host: FlostaUser,
  streamId: string,
  streamTitle: string
): Promise<void> {
  const followerIds = Object.keys(host.followerIds || {});
  if (followerIds.length === 0) return;

  await Promise.all(
    followerIds.map((followerId) =>
      sendPushNotification({
        recipientId: followerId,
        sender: host,
        type: 'live',
        title: `${host.fullName} بدأ بثاً مباشراً الآن`,
        body: streamTitle || 'انضم للمشاهدة والتفاعل المباشر الآن',
        targetId: streamId,
      })
    )
  );
}

export function triggerSystemBrowserNotification(title: string, body: string, icon?: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const resolvedIcon = icon || '/pwa-192x192.png';
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            icon: resolvedIcon,
            badge: '/pwa-192x192.png',
            dir: 'rtl',
            lang: 'ar',
          })
        )
        .catch(() => {
          new Notification(title, { body, icon: resolvedIcon, dir: 'rtl', lang: 'ar' });
        });
    } else {
      new Notification(title, { body, icon: resolvedIcon, dir: 'rtl', lang: 'ar' });
    }
  } catch {
    // Ignore restricted iframe notification context errors safely
  }
}

export function playNotificationChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  } catch {
    // Audio playback blocked before user interaction
  }
}
