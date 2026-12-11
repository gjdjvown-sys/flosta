import React, { useEffect, useRef, useState } from 'react';
import {
  db,
  getChatId,
  OFFICIAL_IDS,
  onValue,
  push,
  ref,
  remove,
  set,
  update,
} from '../lib/firebase';
import { sendPushNotification } from '../services/notifications';
import { CallLogItem, ChatMessage, ChatThemeId, FlostaUser } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import {
  BackArrowIcon,
  CloseIcon,
  DownloadIcon,
  ImageIcon,
  MicIcon,
  PhoneIcon,
  SendArrowIcon,
  SparkIcon,
  VideoCallIcon,
} from './Icons';
import { ReportTarget } from './ReportModal';
import {
  applyMentionReplacement,
  getActiveMentionQuery,
  MentionAutocomplete,
  RichMentionText,
} from './RichMentionText';

interface ChatViewProps {
  currentUser: FlostaUser;
  users: FlostaUser[];
  usersMap: Record<string, FlostaUser>;
  callLogs?: CallLogItem[];
  initialPartnerId?: string | null;
  onClose: () => void;
  onStartCall: (partnerId: string, mode: 'audio' | 'video') => void;
  onOpenProfile: (userId: string) => void;
  onOpenStory: (ownerId: string, storyId?: string) => void;
  onOpenPost?: (postId: string, type: 'post' | 'reel' | 'live') => void;
  onToggleBlockUser: (targetUserId: string) => Promise<void> | void;
  onOpenReport: (target: ReportTarget) => void;
}

const CHAT_THEMES: Record<
  ChatThemeId,
  {
    name: string;
    threadClass: string;
    myBubbleClass: string;
    swatchColor: string;
  }
> = {
  default: {
    name: 'فلوستا الكلاسيكي',
    threadClass: 'bg-black',
    myBubbleClass: 'bg-[#0095F6] text-white',
    swatchColor: '#0095F6',
  },
  midnight: {
    name: 'أزرق ليلي عميق',
    threadClass: 'bg-gradient-to-b from-slate-950 via-[#07152b] to-black',
    myBubbleClass: 'bg-gradient-to-l from-indigo-600 to-sky-600 text-white',
    swatchColor: '#4F46E5',
  },
  emerald: {
    name: 'زمردي هادئ',
    threadClass: 'bg-gradient-to-b from-zinc-950 via-[#041d15] to-black',
    myBubbleClass: 'bg-gradient-to-l from-emerald-600 to-teal-600 text-white',
    swatchColor: '#059669',
  },
  crimson: {
    name: 'قرمزي دافئ',
    threadClass: 'bg-gradient-to-b from-zinc-950 via-[#220912] to-black',
    myBubbleClass: 'bg-gradient-to-l from-rose-600 to-pink-600 text-white',
    swatchColor: '#E11D48',
  },
  amber: {
    name: 'ذهبي فخم',
    threadClass: 'bg-gradient-to-b from-zinc-950 via-[#1f1604] to-black',
    myBubbleClass: 'bg-gradient-to-l from-amber-600 to-orange-600 text-white',
    swatchColor: '#D97706',
  },
};

const QUICK_MESSAGE_EMOJIS = ['❤️', '😂', '😮', '😢', '🔥', '👏'];

async function svgToPngDataUrl(svgString: string): Promise<string> {
  return new Promise((resolve) => {
    try {
      const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 800;
        canvas.height = 800;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, 800, 800);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL('image/png'));
        } else {
          URL.revokeObjectURL(url);
          resolve(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`);
      };
      img.src = url;
    } catch {
      resolve(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`);
    }
  });
}

export const ChatView: React.FC<ChatViewProps> = ({
  currentUser,
  users,
  usersMap,
  callLogs = [],
  initialPartnerId = null,
  onClose,
  onStartCall,
  onOpenProfile,
  onOpenStory,
  onOpenPost,
  onToggleBlockUser,
  onOpenReport,
}) => {
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'calls'>('chats');
  const [contactSearch, setContactSearch] = useState('');
  const [partnerId, setPartnerId] = useState<string | null>(initialPartnerId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sendError, setSendError] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [aiThinking, setAiThinking] = useState(false);

  // Chat Details Page, Themes & Mute state
  const [chatInfoOpen, setChatInfoOpen] = useState(false);
  const [chatTheme, setChatTheme] = useState<ChatThemeId>('default');
  const [isMuted, setIsMuted] = useState(false);

  // Instagram-style message actions & batch multi-select
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [customMsgEmoji, setCustomMsgEmoji] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialPartnerId !== undefined && initialPartnerId !== null) {
      setPartnerId(initialPartnerId);
    }
  }, [initialPartnerId]);

  const partner = partnerId ? usersMap[partnerId] : undefined;
  const isAiPartner = partnerId === OFFICIAL_IDS.AI;
  const isPartnerBlocked = partner ? Boolean(currentUser.blockedIds?.[partner.id]) : false;

  const normalizedContactQuery = contactSearch.trim().toLowerCase().replace(/^@+/, '');
  const contactList = users
    .filter(
      (u) =>
        u.id !== currentUser.id &&
        (!currentUser.blockedIds?.[u.id] || u.id === partnerId) &&
        !u.blockedIds?.[currentUser.id]
    )
    .filter((u) => {
      if (!normalizedContactQuery) return true;
      return (
        u.fullName.toLowerCase().includes(normalizedContactQuery) ||
        u.username.toLowerCase().includes(normalizedContactQuery)
      );
    })
    .sort((a, b) => {
      if (a.isOfficial && !b.isOfficial) return -1;
      if (!a.isOfficial && b.isOfficial) return 1;
      return (b.followersCount || 0) - (a.followersCount || 0);
    });

  useEffect(() => {
    setActionMsg(null);
    setSelectMode(false);
    setSelectedIds({});
    setChatInfoOpen(false);
    setChatTheme('default');
    setIsMuted(false);

    if (!partnerId) {
      setMessages([]);
      return;
    }
    const chatId = getChatId(currentUser.id, partnerId);
    const messagesRef = ref(db, `chats/${chatId}/messages`);
    const unsubMsgs = onValue(messagesRef, (snap) => {
      const val = (snap.val() || {}) as Record<string, ChatMessage>;
      const sorted = Object.values(val)
        .filter((m) => !m.deletedFor?.[currentUser.id])
        .sort((a, b) => a.createdAt - b.createdAt);
      setMessages(sorted);
      window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    });

    const unsubTheme = onValue(ref(db, `chats/${chatId}/theme`), (snap) => {
      const themeVal = snap.val() as ChatThemeId | null;
      if (themeVal && CHAT_THEMES[themeVal]) {
        setChatTheme(themeVal);
      } else {
        setChatTheme('default');
      }
    });

    const unsubMuted = onValue(ref(db, `chats/${chatId}/mutedBy/${currentUser.id}`), (snap) => {
      setIsMuted(Boolean(snap.val()));
    });

    return () => {
      unsubMsgs();
      unsubTheme();
      unsubMuted();
    };
  }, [partnerId, currentUser.id]);

  const sendMessageToDb = async (payload: Partial<ChatMessage>): Promise<boolean> => {
    if (!partnerId || !partner || isPartnerBlocked) return false;
    setSendError('');
    try {
      const chatId = getChatId(currentUser.id, partnerId);
      const msgRef = push(ref(db, `chats/${chatId}/messages`));
      const msg: ChatMessage = {
        id: msgRef.key || String(Date.now()),
        senderId: currentUser.id,
        createdAt: Date.now(),
        ...payload,
      };
      await set(msgRef, msg);

      if (!partner.isOfficial) {
        sendPushNotification({
          recipientId: partner.id,
          sender: currentUser,
          type: 'message',
          title: `رسالة جديدة من ${currentUser.fullName}`,
          body: payload.text
            ? payload.text
            : payload.imageUrl
            ? 'أرسل لك صورة'
            : 'أرسل لك رسالة صوتية',
          targetId: currentUser.id,
        }).catch(() => undefined);
      }
      return true;
    } catch {
      setSendError('تعذر إرسال الرسالة الآن، تحقق من الاتصال.');
      return false;
    }
  };

  const handleSendText = async (e?: React.FormEvent, forceImage = false) => {
    e?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || isPartnerBlocked) return;
    setText('');

    const sent = await sendMessageToDb({ text: trimmed });
    if (!sent) {
      setText(trimmed);
      return;
    }

    if (isAiPartner && partner) {
      setAiThinking(true);
      try {
        const chatId = getChatId(currentUser.id, partner.id);
        const history = messages.slice(-6).map((m) => ({
          role: m.senderId === currentUser.id ? 'user' : 'model',
          text: m.text || '',
        }));

        const res = await fetch('/api/flosta-ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: trimmed,
            history,
            userName: currentUser.fullName,
            forceImage,
          }),
        });
        const rawText = await res.text();
        let data: { reply?: string; error?: string; imageSvg?: string } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          data = { error: 'تعذر قراءة رد الخادم، حاول مجدداً.' };
        }
        const aiMsgRef = push(ref(db, `chats/${chatId}/messages`));

        let imageUrl: string | undefined;
        if (data.imageSvg) {
          imageUrl = await svgToPngDataUrl(data.imageSvg);
        }

        const aiReply: ChatMessage = {
          id: aiMsgRef.key || String(Date.now()),
          senderId: partner.id,
          text: data.reply || data.error || 'حاول مرة أخرى لاحقاً.',
          ...(imageUrl ? { imageUrl } : {}),
          createdAt: Date.now(),
        };
        await set(aiMsgRef, aiReply);
      } catch {
        const chatId = getChatId(currentUser.id, partner.id);
        const aiMsgRef = push(ref(db, `chats/${chatId}/messages`));
        await set(aiMsgRef, {
          id: aiMsgRef.key || String(Date.now()),
          senderId: partner.id,
          text: 'تعذر الوصول إلى خادم Flosta AI حالياً.',
          createdAt: Date.now(),
        });
      } finally {
        setAiThinking(false);
      }
    }
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || isPartnerBlocked) return;
    if (file.size > 6 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await sendMessageToDb({ imageUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const startRecording = async () => {
    if (isRecording || isPartnerBlocked) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          if (typeof reader.result === 'string') {
            await sendMessageToDb({
              audioUrl: reader.result,
              audioDuration: Math.max(1, recordSeconds),
            });
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      // Mic permission unavailable
    }
  };

  const stopRecording = () => {
    if (!isRecording) return;
    setIsRecording(false);
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    mediaRecorderRef.current?.stop();
  };

  const downloadImageToStudio = (url: string, filename: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleUnsendMessage = async (msg: ChatMessage) => {
    if (!partnerId || msg.senderId !== currentUser.id) return;
    const chatId = getChatId(currentUser.id, partnerId);
    await remove(ref(db, `chats/${chatId}/messages/${msg.id}`));
    setActionMsg(null);
  };

  const handleDeleteForMe = async (msg: ChatMessage) => {
    if (!partnerId) return;
    const chatId = getChatId(currentUser.id, partnerId);
    await update(ref(db, `chats/${chatId}/messages/${msg.id}/deletedFor`), {
      [currentUser.id]: true,
    });
    setActionMsg(null);
  };

  const handleReactMessage = async (msg: ChatMessage, emojiChar: string) => {
    if (!partnerId || !emojiChar) return;
    const chatId = getChatId(currentUser.id, partnerId);
    const currentReaction = msg.reactions?.[currentUser.id];
    await update(ref(db, `chats/${chatId}/messages/${msg.id}/reactions`), {
      [currentUser.id]: currentReaction === emojiChar ? null : emojiChar,
    });
    setActionMsg(null);
    setCustomMsgEmoji('');
  };

  const handleChangeTheme = async (themeId: ChatThemeId) => {
    if (!partnerId) return;
    const chatId = getChatId(currentUser.id, partnerId);
    await set(ref(db, `chats/${chatId}/theme`), themeId);
    setChatTheme(themeId);
  };

  const handleToggleMute = async () => {
    if (!partnerId) return;
    const chatId = getChatId(currentUser.id, partnerId);
    await set(ref(db, `chats/${chatId}/mutedBy/${currentUser.id}`), !isMuted);
  };

  const handleClearChatForMe = async () => {
    if (!partnerId || messages.length === 0) return;
    const chatId = getChatId(currentUser.id, partnerId);
    const updates: Record<string, unknown> = {};
    messages.forEach((m) => {
      updates[`chats/${chatId}/messages/${m.id}/deletedFor/${currentUser.id}`] = true;
    });
    await update(ref(db), updates);
    setChatInfoOpen(false);
  };

  const toggleSelectMessage = (id: string) => {
    setSelectedIds((prev) => {
      const next = { ...prev };
      if (next[id]) {
        delete next[id];
      } else {
        next[id] = true;
      }
      return next;
    });
  };

  const selectedCount = Object.keys(selectedIds).length;
  const selectedMessages = messages.filter((m) => selectedIds[m.id]);
  const allSelectedAreMine =
    selectedMessages.length > 0 &&
    selectedMessages.every((m) => m.senderId === currentUser.id);

  const handleBatchDeleteForMe = async () => {
    if (!partnerId || selectedCount === 0) return;
    const chatId = getChatId(currentUser.id, partnerId);
    const updates: Record<string, unknown> = {};
    for (const id of Object.keys(selectedIds)) {
      updates[`chats/${chatId}/messages/${id}/deletedFor/${currentUser.id}`] = true;
    }
    await update(ref(db), updates);
    setSelectedIds({});
    setSelectMode(false);
  };

  const handleBatchUnsendForAll = async () => {
    if (!partnerId || !allSelectedAreMine) return;
    const chatId = getChatId(currentUser.id, partnerId);
    const updates: Record<string, unknown> = {};
    for (const id of Object.keys(selectedIds)) {
      updates[`chats/${chatId}/messages/${id}`] = null;
    }
    await update(ref(db), updates);
    setSelectedIds({});
    setSelectMode(false);
  };

  const hasTypedText = text.length > 0;
  const themeConfig = CHAT_THEMES[chatTheme] || CHAT_THEMES.default;
  const activeMentionQuery = getActiveMentionQuery(text);

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col sm:flex-row">
      {/* Contacts Sidebar */}
      <aside
        className={`${
          partnerId ? 'hidden sm:flex' : 'flex'
        } w-full sm:w-80 lg:w-96 flex-col border-l border-zinc-900 bg-zinc-950 h-full`}
      >
        <div className="px-4 py-3.5 border-b border-zinc-900 flex items-center justify-between">
          <h2 className="text-base font-display font-bold text-white">المحادثات والمكالمات</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق المحادثات"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>

        <div className="p-2.5 border-b border-zinc-900 space-y-2">
          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-900 rounded-xl border border-zinc-800">
            <button
              type="button"
              onClick={() => setSidebarTab('chats')}
              className={`py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                sidebarTab === 'chats' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              الدردشات
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('calls')}
              className={`py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                sidebarTab === 'calls' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              المكالمات ({callLogs.length})
            </button>
          </div>
          {sidebarTab === 'chats' && (
            <input
              type="text"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="ابحث عن مستخدم للدردشة..."
              className="w-full h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
            />
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-900/60">
          {sidebarTab === 'chats' ? (
            contactList.map((user) => {
              const active = user.id === partnerId;
              return (
                <button
                  key={user.id}
                  type="button"
                  onClick={() => setPartnerId(user.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-right transition-colors ${
                    active ? 'bg-zinc-900' : 'hover:bg-zinc-900/50'
                  }`}
                >
                  <Avatar src={user.avatar} name={user.fullName} size="md" />
                  <div className="flex-1 min-w-0">
                    <UserNameBadge
                      name={user.fullName}
                      verified={user.verified}
                      className="text-sm font-bold text-white"
                    />
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {user.officialRole === 'ai'
                        ? 'دردشة وتصميم صور بالذكاء الاصطناعي'
                        : user.officialRole === 'agent'
                        ? 'الوكيل المالي لطلبات السحب'
                        : user.officialRole === 'treasury'
                        ? 'الحساب الرسمي والبلاغات'
                        : `@${user.username}`}
                    </p>
                  </div>
                </button>
              );
            })
          ) : (
            <div className="divide-y divide-zinc-900/60">
              {callLogs.length > 0 && (
                <div className="py-1">
                  <p className="px-4 py-2 text-[11px] font-semibold text-zinc-500">سجل المكالمات الأخيرة</p>
                  {callLogs.map((log) => {
                    const isOutgoing = log.callerId === currentUser.id;
                    const otherId = isOutgoing ? log.calleeId : log.callerId;
                    const other = usersMap[otherId];
                    const mins = Math.floor((log.durationSec || 0) / 60);
                    const secs = (log.durationSec || 0) % 60;
                    return (
                      <div key={log.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar src={other?.avatar} name={other?.fullName || 'مستخدم'} size="sm" />
                          <div className="min-w-0">
                            <UserNameBadge
                              name={other?.fullName || 'مستخدم فلوستا'}
                              verified={other?.verified}
                              className="text-xs font-bold text-white"
                            />
                            <p className={`text-[11px] ${log.status === 'missed' && !isOutgoing ? 'text-rose-400' : 'text-zinc-400'}`}>
                              {isOutgoing ? 'صادرة' : log.status === 'missed' ? 'فائتة' : 'واردة'}
                              <span aria-hidden="true"> · </span>
                              <span>{log.mode === 'video' ? 'فيديو' : 'صوتية'}</span>
                              {log.durationSec > 0 && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className="font-mono-num">
                                    {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>
                        {other && (
                          <button
                            type="button"
                            onClick={() => onStartCall(other.id, log.mode)}
                            aria-label="إعادة الاتصال"
                            className="min-h-[36px] min-w-[36px] rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-white shrink-0"
                          >
                            {log.mode === 'video' ? <VideoCallIcon className="w-4 h-4" /> : <PhoneIcon className="w-4 h-4" />}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div>
                <p className="px-4 py-2 text-[11px] font-semibold text-zinc-500">بدء مكالمة صوتية أو فيديو</p>
                {contactList.map((user) => (
                  <div key={user.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={user.avatar} name={user.fullName} size="sm" />
                      <div className="min-w-0">
                        <UserNameBadge name={user.fullName} verified={user.verified} className="text-xs font-bold text-white" />
                        <p className="text-[11px] text-zinc-400 truncate" dir="ltr">@{user.username}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStartCall(user.id, 'audio')}
                        aria-label="مكالمة صوتية"
                        className="min-h-[36px] min-w-[36px] rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-white"
                      >
                        <PhoneIcon className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onStartCall(user.id, 'video')}
                        aria-label="مكالمة فيديو"
                        className="min-h-[36px] min-w-[36px] rounded-full bg-[#0095F6] hover:bg-[#1877F2] flex items-center justify-center text-white"
                      >
                        <VideoCallIcon className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Active Conversation Pane */}
      <main className={`${partnerId ? 'flex' : 'hidden sm:flex'} flex-1 flex-col h-full relative ${themeConfig.threadClass}`}>
        {partner ? (
          chatInfoOpen ? (
            /* Instagram-style Chat Details / Settings Page */
            <div className="flex-1 flex flex-col bg-black overflow-y-auto">
              <header className="px-4 py-3.5 border-b border-zinc-900 flex items-center justify-between bg-zinc-950 sticky top-0 z-10">
                <button
                  type="button"
                  onClick={() => setChatInfoOpen(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-300 hover:text-white"
                  aria-label="رجوع للمحادثة"
                >
                  <BackArrowIcon className="w-5 h-5" />
                </button>
                <h3 className="text-sm font-display font-bold text-white">تفاصيل المحادثة</h3>
                <span className="w-10" />
              </header>

              <div className="p-5 max-w-md w-full mx-auto space-y-6">
                {/* Partner Hero Card */}
                <div className="flex flex-col items-center text-center gap-2 pt-2">
                  <Avatar src={partner.avatar} name={partner.fullName} size="xl" />
                  <UserNameBadge
                    name={partner.fullName}
                    verified={partner.verified}
                    className="text-base font-display font-bold text-white"
                  />
                  <p className="text-xs text-zinc-400" dir="ltr">@{partner.username}</p>
                  {partner.bio && (
                    <p className="text-xs text-zinc-300 max-w-xs leading-relaxed">{partner.bio}</p>
                  )}
                </div>

                {/* Primary Actions: Profile + Audio + Video Call */}
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenProfile(partner.id);
                    }}
                    className="p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 text-white transition-colors"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-5 h-5">
                      <circle cx="12" cy="8" r="4" />
                      <path strokeLinecap="round" d="M4 20c1.8-3.8 5-5.5 8-5.5s6.2 1.7 8 5.5" />
                    </svg>
                    <span className="text-xs font-semibold">الملف الشخصي</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartCall(partner.id, 'audio')}
                    className="p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 text-white transition-colors"
                  >
                    <PhoneIcon className="w-5 h-5" />
                    <span className="text-xs font-semibold">مكالمة صوتية</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartCall(partner.id, 'video')}
                    className="p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 text-white transition-colors"
                  >
                    <VideoCallIcon className="w-5 h-5" />
                    <span className="text-xs font-semibold">مكالمة فيديو</span>
                  </button>
                </div>

                {/* Chat Themes Picker */}
                <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 space-y-3">
                  <h4 className="text-xs font-bold text-white">ثيمات المحادثة</h4>
                  <div className="space-y-2">
                    {(Object.entries(CHAT_THEMES) as [ChatThemeId, (typeof CHAT_THEMES)[ChatThemeId]][]).map(
                      ([id, cfg]) => {
                        const selected = chatTheme === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => handleChangeTheme(id)}
                            className={`w-full flex items-center justify-between p-3 rounded-xl border transition-colors ${
                              selected
                                ? 'bg-zinc-900 border-sky-500'
                                : 'bg-zinc-950 border-zinc-800/80 hover:bg-zinc-900/60'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <span
                                className="w-6 h-6 rounded-full border border-white/20"
                                style={{ backgroundColor: cfg.swatchColor }}
                              />
                              <span className="text-xs font-semibold text-white">{cfg.name}</span>
                            </div>
                            <span className={`text-[11px] font-semibold ${selected ? 'text-sky-400' : 'text-zinc-500'}`}>
                              {selected ? 'مفعّل' : 'اختيار'}
                            </span>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                {/* Privacy & Conversation Controls */}
                <div className="bg-zinc-950 border border-zinc-800 rounded-2xl divide-y divide-zinc-900 overflow-hidden">
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className="w-full px-4 py-3.5 flex items-center justify-between text-right hover:bg-zinc-900/70 transition-colors"
                  >
                    <span className="text-xs font-semibold text-white">كتم إشعارات المحادثة</span>
                    <span className={`text-xs font-semibold ${isMuted ? 'text-amber-400' : 'text-zinc-400'}`}>
                      {isMuted ? 'مكتومة' : 'مفعّلة'}
                    </span>
                  </button>

                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearChatForMe}
                      className="w-full px-4 py-3.5 text-right text-xs font-semibold text-zinc-300 hover:bg-zinc-900/70 transition-colors"
                    >
                      مسح المحادثة من عندي
                    </button>
                  )}

                  {!partner.isOfficial && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenReport({
                          targetType: 'chat',
                          targetId: getChatId(currentUser.id, partner.id),
                          targetUserId: partner.id,
                          targetUserName: partner.fullName,
                          targetUsername: partner.username,
                        })
                      }
                      className="w-full px-4 py-3.5 text-right text-xs font-semibold text-amber-400 hover:bg-amber-500/10 transition-colors"
                    >
                      الإبلاغ عن المحادثة أو الحساب
                    </button>
                  )}

                  {!partner.isOfficial && (
                    <button
                      type="button"
                      onClick={() => onToggleBlockUser(partner.id)}
                      className={`w-full px-4 py-3.5 text-right text-xs font-bold transition-colors ${
                        isPartnerBlocked
                          ? 'text-emerald-400 hover:bg-emerald-500/10'
                          : 'text-rose-400 hover:bg-rose-500/10'
                      }`}
                    >
                      {isPartnerBlocked ? 'إلغاء حظر هذا المستخدم' : 'حظر هذا المستخدم'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              {selectMode ? (
                <header className="px-4 py-3 border-b border-zinc-900 flex items-center justify-between bg-zinc-950">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode(false);
                        setSelectedIds({});
                      }}
                      className="text-xs font-semibold text-zinc-400 hover:text-white"
                    >
                      إلغاء
                    </button>
                    <span className="text-sm font-bold text-white font-mono-num">
                      تم تحديد {selectedCount}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const all: Record<string, boolean> = {};
                      messages.forEach((m) => {
                        all[m.id] = true;
                      });
                      setSelectedIds(all);
                    }}
                    className="text-xs font-semibold text-[#0095F6]"
                  >
                    تحديد الكل
                  </button>
                </header>
              ) : (
                <header className="px-3 sm:px-5 py-3 border-b border-zinc-900/80 flex items-center justify-between bg-zinc-950/80 backdrop-blur-md">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setPartnerId(null)}
                      className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-300"
                      aria-label="رجوع"
                    >
                      <BackArrowIcon className="w-5 h-5" />
                    </button>

                    {/* Clickable Partner Identity -> opens Chat Details / Themes / Block / View Profile */}
                    <button
                      type="button"
                      onClick={() => setChatInfoOpen(true)}
                      className="flex items-center gap-2.5 min-w-0 text-right hover:opacity-85 transition-opacity"
                    >
                      <Avatar src={partner.avatar} name={partner.fullName} size="sm" />
                      <div className="min-w-0">
                        <UserNameBadge
                          name={partner.fullName}
                          verified={partner.verified}
                          className="text-sm font-bold text-white"
                        />
                        <p className="text-[11px] text-zinc-400 truncate" dir="ltr">
                          @{partner.username}
                        </p>
                      </div>
                    </button>
                  </div>

                  {/* Audio & Video Call Buttons in EVERY chat conversation */}
                  <div className="flex items-center gap-1">
                    {messages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectMode(true)}
                        className="px-2.5 h-9 rounded-lg text-xs font-semibold text-zinc-300 hover:bg-zinc-900"
                      >
                        تحديد
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onStartCall(partner.id, 'audio')}
                      aria-label="مكالمة صوتية"
                      className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-zinc-100 hover:bg-zinc-900"
                    >
                      <PhoneIcon className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(partner.id, 'video')}
                      aria-label="مكالمة فيديو"
                      className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-zinc-100 hover:bg-zinc-900"
                    >
                      <VideoCallIcon className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="إغلاق"
                      className="hidden sm:flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900"
                    >
                      <CloseIcon className="w-5 h-5" />
                    </button>
                  </div>
                </header>
              )}

              {/* Messages Thread */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.length === 0 && (
                  <div className="py-16 text-center max-w-xs mx-auto space-y-2">
                    <Avatar src={partner.avatar} name={partner.fullName} size="lg" className="mx-auto" />
                    <p className="text-sm font-bold text-white">{partner.fullName}</p>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {isAiPartner
                        ? 'مرحباً! اسألني أي شيء أو اطلب مني تصميم صورة إبداعية وسأصممها لك فوراً.'
                        : 'ابدأ المحادثة الآن، أو اضغط على الاسم بالأعلى لتغيير ثيم المحادثة أو عرض الملف الشخصي.'}
                    </p>
                  </div>
                )}

                {messages.map((msg) => {
                  const isMine = msg.senderId === currentUser.id;
                  const isSelected = Boolean(selectedIds[msg.id]);
                  const msgReactions = Object.values(msg.reactions || {});

                  return (
                    <div
                      key={msg.id}
                      onClick={() => {
                        if (selectMode) {
                          toggleSelectMessage(msg.id);
                        } else {
                          setActionMsg(msg);
                        }
                      }}
                      className={`flex items-center gap-2.5 cursor-pointer ${
                        isMine ? 'justify-start' : 'justify-end'
                      }`}
                    >
                      {selectMode && (
                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-[#0095F6] border-[#0095F6] text-white'
                              : 'border-zinc-600 bg-transparent'
                          }`}
                        >
                          {isSelected && (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="w-3 h-3">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          )}
                        </div>
                      )}

                      <div className="relative max-w-[78%] sm:max-w-md">
                        <div
                          className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed space-y-2 transition-opacity ${
                            isMine
                              ? `${themeConfig.myBubbleClass} rounded-br-sm`
                              : 'bg-zinc-900/95 text-zinc-100 border border-zinc-800 rounded-bl-sm'
                          } ${isSelected ? 'ring-2 ring-white/70' : ''}`}
                        >
                          {msg.storyReply && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenStory(msg.storyReply!.storyOwnerId, msg.storyReply!.storyId);
                              }}
                              className="w-full flex items-center gap-2.5 p-2 rounded-xl bg-black/30 hover:bg-black/45 border border-white/15 text-right transition-colors"
                            >
                              <div
                                className="w-12 h-[68px] rounded-lg overflow-hidden bg-zinc-900 border border-white/15 shrink-0 flex items-center justify-center relative"
                                style={
                                  msg.storyReply.mediaType === 'text'
                                    ? {
                                        background:
                                          msg.storyReply.bgGradient ||
                                          'linear-gradient(155deg, #f97316, #e11d48, #581c87)',
                                      }
                                    : undefined
                                }
                              >
                                {msg.storyReply.mediaType === 'image' && msg.storyReply.mediaUrl ? (
                                  <img
                                    src={msg.storyReply.mediaUrl}
                                    alt="قصة"
                                    className="w-full h-full object-cover"
                                  />
                                ) : msg.storyReply.mediaType === 'video' ? (
                                  <div className="text-[10px] font-bold text-white/85 px-1 text-center">
                                    فيديو
                                  </div>
                                ) : (
                                  <span className="text-[9px] text-white font-semibold px-1 text-center line-clamp-3 emoji-native">
                                    {msg.storyReply.overlayText || 'قصة'}
                                  </span>
                                )}
                              </div>

                              <div className="min-w-0 flex-1 space-y-0.5">
                                <p className="text-[11px] font-bold text-white/95">
                                  {msg.storyReply.kind === 'reaction'
                                    ? 'تفاعل مع قصتك'
                                    : msg.storyReply.kind === 'reply'
                                    ? 'رد على قصتك'
                                    : `قصة من @${msg.storyReply.storyOwnerUsername}`}
                                </p>
                                {msg.storyReply.emoji && (
                                  <p className="text-xl leading-none emoji-native pt-0.5">
                                    {msg.storyReply.emoji}
                                  </p>
                                )}
                                <p className="text-[10px] text-white/70">اضغط لفتح القصة</p>
                              </div>
                            </button>
                          )}

                          {msg.sharedPost && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPost?.(msg.sharedPost!.postId, msg.sharedPost!.type);
                              }}
                              className="w-full flex items-center gap-2.5 p-2 rounded-xl bg-black/30 hover:bg-black/45 border border-white/15 text-right transition-colors"
                            >
                              <div className="w-14 h-16 rounded-lg overflow-hidden bg-zinc-900 border border-white/15 shrink-0 flex items-center justify-center">
                                {msg.sharedPost.mediaUrl && msg.sharedPost.mediaType !== 'video' ? (
                                  <img
                                    src={msg.sharedPost.mediaUrl}
                                    alt="مشاركة"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <span className="text-[10px] font-bold text-white/85 px-1 text-center">
                                    {msg.sharedPost.type === 'live'
                                      ? 'بث مباشر'
                                      : msg.sharedPost.type === 'reel'
                                      ? 'ريلز'
                                      : 'فيديو'}
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <p className="text-[11px] font-bold text-white/95 truncate">
                                  {msg.sharedPost.type === 'live'
                                    ? `بث مباشر · @${msg.sharedPost.authorUsername}`
                                    : msg.sharedPost.type === 'reel'
                                    ? `ريلز من @${msg.sharedPost.authorUsername}`
                                    : `منشور من @${msg.sharedPost.authorUsername}`}
                                </p>
                                {msg.sharedPost.caption && (
                                  <p className="text-[11px] text-white/80 line-clamp-1 emoji-native">
                                    {msg.sharedPost.caption}
                                  </p>
                                )}
                                <p className="text-[10px] text-white/65">اضغط للعرض</p>
                              </div>
                            </button>
                          )}

                          {msg.withdrawalRequest && (
                            <div className="p-2.5 rounded-xl bg-black/30 border border-white/15 space-y-1 text-xs">
                              <p className="font-bold text-amber-300">طلب سحب أرباح رسمي</p>
                              <p>الوسيلة: {msg.withdrawalRequest.method}</p>
                              <p className="font-mono-num">المبلغ: ${msg.withdrawalRequest.amountUsd.toFixed(2)}</p>
                              <p>بيانات الاستلام: {msg.withdrawalRequest.accountInfo}</p>
                            </div>
                          )}

                          {msg.imageUrl && (
                            <div className="space-y-2">
                              <img
                                src={msg.imageUrl}
                                alt="صورة مرسلة"
                                className="w-full max-w-[280px] rounded-xl object-cover"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  downloadImageToStudio(msg.imageUrl!, `flosta_${msg.id}.png`);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/45 hover:bg-black/65 text-xs font-medium text-white transition-colors"
                              >
                                <DownloadIcon className="w-3.5 h-3.5" />
                                <span>تحميل في الاستوديو</span>
                              </button>
                            </div>
                          )}

                          {msg.audioUrl && (
                            <div className="flex items-center gap-2 min-w-[200px]" onClick={(e) => e.stopPropagation()}>
                              <audio controls src={msg.audioUrl} className="h-8 max-w-[220px]" />
                            </div>
                          )}

                          {msg.text && (
                            <p className="whitespace-pre-wrap break-words emoji-native">
                              <RichMentionText
                                text={msg.text}
                                users={users}
                                onMentionClick={(uid) => {
                                  onClose();
                                  onOpenProfile(uid);
                                }}
                              />
                            </p>
                          )}
                        </div>

                        {msgReactions.length > 0 && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-xs emoji-native mt-1 shadow">
                            {Array.from(new Set(msgReactions)).map((em) => (
                              <span key={em}>{em}</span>
                            ))}
                            {msgReactions.length > 1 && (
                              <span className="text-[10px] font-mono-num text-zinc-400">
                                {msgReactions.length}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {aiThinking && (
                  <div className="flex justify-end">
                    <div className="px-4 py-2.5 rounded-2xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-300">
                      Flosta AI يكتب ويجهز ردك...
                    </div>
                  </div>
                )}

                <div ref={bottomRef} />
              </div>

              {/* Batch Multi-Select Bottom Bar OR Blocked Notice OR Normal Composer */}
              {selectMode ? (
                <div className="p-3 border-t border-zinc-900 bg-zinc-950 flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={selectedCount === 0}
                    onClick={handleBatchDeleteForMe}
                    className="flex-1 h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-800 text-xs font-semibold text-white transition-colors"
                  >
                    حذف المحدد من عندي ({selectedCount})
                  </button>
                  {allSelectedAreMine && (
                    <button
                      type="button"
                      onClick={handleBatchUnsendForAll}
                      className="flex-1 h-11 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition-colors"
                    >
                      إلغاء الإرسال للجميع ({selectedCount})
                    </button>
                  )}
                </div>
              ) : isPartnerBlocked ? (
                <div className="p-4 border-t border-zinc-900 bg-zinc-950 text-center space-y-2">
                  <p className="text-xs text-zinc-400">لقد قمت بحظر هذا المستخدم.</p>
                  <button
                    type="button"
                    onClick={() => onToggleBlockUser(partner.id)}
                    className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-emerald-400"
                  >
                    إلغاء الحظر لمتابعة المراسلة
                  </button>
                </div>
              ) : (
                <>
                  {isAiPartner && (
                    <div className="px-4 pb-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setText('صمم لي لوحة غروب صحراوي فاخرة')}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-200"
                      >
                        <SparkIcon className="w-3.5 h-3.5 text-sky-400" />
                        <span>تصميم صورة بالذكاء الاصطناعي</span>
                      </button>
                    </div>
                  )}

                  {activeMentionQuery !== null && (
                    <div className="px-3 pb-1.5">
                      <MentionAutocomplete
                        query={activeMentionQuery}
                        users={users}
                        excludeUserId={currentUser.id}
                        onSelect={(u) => setText((prev) => applyMentionReplacement(prev, u.username))}
                      />
                    </div>
                  )}

                  {sendError && (
                    <div className="px-4 py-1.5 bg-rose-500/15 border-t border-rose-500/30 text-[11px] text-rose-300 text-center">
                      {sendError}
                    </div>
                  )}

                  <form
                    onSubmit={(e) => handleSendText(e, false)}
                    className="p-3 border-t border-zinc-900 bg-zinc-950/90 backdrop-blur-md flex items-center gap-2"
                  >
                    <label
                      className="min-h-[42px] min-w-[42px] rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer shrink-0"
                      aria-label="إرسال صورة"
                    >
                      <ImageIcon className="w-5 h-5" />
                      <input type="file" accept="image/*" onChange={handleImagePick} className="hidden" />
                    </label>

                    {isRecording ? (
                      <div className="flex-1 h-11 px-4 rounded-full bg-rose-500/15 border border-rose-500/40 flex items-center justify-between text-xs text-rose-300">
                        <span>جاري التسجيل الصوتي... {recordSeconds} ث</span>
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="font-bold text-white bg-rose-600 px-3 py-1 rounded-full"
                        >
                          إرسال الصوت
                        </button>
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder={isAiPartner ? 'تحدث مع Flosta AI أو اطلب تصميماً...' : 'اكتب رسالة أو @منشن...'}
                        className="flex-1 h-11 px-4 rounded-full bg-zinc-900 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 emoji-native focus:outline-none focus:border-zinc-700"
                      />
                    )}

                    {hasTypedText ? (
                      <button
                        type="submit"
                        aria-label="إرسال"
                        className="min-h-[42px] min-w-[42px] rounded-full bg-[#0095F6] hover:bg-[#1877F2] text-white flex items-center justify-center shrink-0 transition-all"
                      >
                        <SendArrowIcon className="w-5 h-5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={isRecording ? stopRecording : startRecording}
                        aria-label="تسجيل صوتي"
                        className={`min-h-[42px] min-w-[42px] rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          isRecording
                            ? 'bg-rose-600 border-rose-500 text-white'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                        }`}
                      >
                        <MicIcon className="w-5 h-5" />
                      </button>
                    )}
                  </form>
                </>
              )}
            </>
          )
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
            <h3 className="text-lg font-display font-bold text-white">رسائل ومكالمات فلوستا</h3>
            <p className="text-xs text-zinc-400 mt-1.5 max-w-xs">
              اختر محادثة من القائمة الجانبية للدردشة الفورية أو إجراء مكالمة صوتية أو فيديو، أو تواصل مع Flosta AI.
            </p>
          </div>
        )}
      </main>

      {/* Instagram-style Message Action Sheet + Native Device Emoji Reactions */}
      {actionMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          onClick={() => setActionMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-zinc-950 border border-zinc-800 rounded-2xl p-3 space-y-2"
          >
            {/* Quick Native Emoji Reaction Bar */}
            <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 bg-zinc-900 rounded-xl border border-zinc-800">
              {QUICK_MESSAGE_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => handleReactMessage(actionMsg, em)}
                  className="w-9 h-9 rounded-lg hover:bg-zinc-800 flex items-center justify-center text-lg emoji-native transition-transform active:scale-90"
                >
                  {em}
                </button>
              ))}
              <input
                type="text"
                maxLength={8}
                value={customMsgEmoji}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  setCustomMsgEmoji(val);
                  if (val) handleReactMessage(actionMsg, val);
                }}
                placeholder="+"
                aria-label="سمايل من لوحة جهازك"
                className="w-9 h-9 rounded-lg bg-zinc-950 border border-zinc-700 text-center text-sm text-white emoji-native focus:outline-none focus:border-sky-500"
              />
            </div>

            <p className="px-3 py-1 text-xs text-zinc-400 truncate emoji-native">
              {actionMsg.storyReply
                ? actionMsg.storyReply.kind === 'reaction'
                  ? `تفاعل مع القصة ${actionMsg.storyReply.emoji || ''}`
                  : actionMsg.storyReply.kind === 'reply'
                  ? `رد على القصة: ${actionMsg.text || ''}`
                  : `قصة مشتركة من @${actionMsg.storyReply.storyOwnerUsername}`
                : actionMsg.sharedPost
                ? `${
                    actionMsg.sharedPost.type === 'reel'
                      ? 'ريلز'
                      : actionMsg.sharedPost.type === 'live'
                      ? 'بث مباشر'
                      : 'منشور'
                  } من @${actionMsg.sharedPost.authorUsername}${
                    actionMsg.text ? `: ${actionMsg.text}` : ''
                  }`
                : actionMsg.text || (actionMsg.imageUrl ? 'صورة مرسلة' : 'رسالة صوتية')}
            </p>

            {actionMsg.senderId === currentUser.id && (
              <button
                type="button"
                onClick={() => handleUnsendMessage(actionMsg)}
                className="w-full px-4 py-3 rounded-xl hover:bg-rose-500/10 text-right text-sm font-semibold text-rose-400 transition-colors"
              >
                إلغاء الإرسال (حذف من عند الجميع)
              </button>
            )}

            <button
              type="button"
              onClick={() => handleDeleteForMe(actionMsg)}
              className="w-full px-4 py-3 rounded-xl hover:bg-zinc-900 text-right text-sm font-medium text-white transition-colors"
            >
              حذف من عندي فقط
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectMode(true);
                setSelectedIds({ [actionMsg.id]: true });
                setActionMsg(null);
              }}
              className="w-full px-4 py-3 rounded-xl hover:bg-zinc-900 text-right text-sm font-medium text-sky-400 transition-colors"
            >
              تحديد عدة رسائل للحذف معاً
            </button>

            <button
              type="button"
              onClick={() => setActionMsg(null)}
              className="w-full px-4 py-3 rounded-xl hover:bg-zinc-900 text-right text-sm text-zinc-400 transition-colors"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
