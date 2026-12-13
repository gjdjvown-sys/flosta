import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getAuthHeaders } from '../lib/authSession';
import { db, OFFICIAL_IDS, onValue, push, ref, set, update } from '../lib/firebase';
import { generateBuiltInSupportReply } from '../lib/smartFlostaResponder';
import { sendPushNotification } from '../services/notifications';
import { FlostaUser, SupportMessage, SupportTicket } from '../types';
import { Avatar } from './Avatar';
import { CloseIcon, SendArrowIcon, SparkIcon } from './Icons';

interface SupportModalProps {
  currentUser: FlostaUser;
  usersMap: Record<string, FlostaUser>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  wallet: 'المحفظة والأرباح',
  account: 'الحساب والأمان',
  reels: 'الريلز والفيديو',
  chat_live: 'المحادثات والبث',
  bug: 'عطل تقني',
  report: 'بلاغ أو مراجعة',
  general: 'استفسار عام',
};

const QUICK_TOPICS = [
  'كيف أسحب أرباحي عبر شام كاش؟',
  'كيف أجمع النقاط وأتوثق بالشارة الزرقاء؟',
  'مشكلة في تشغيل الصوت أو الفيديو',
  'أحتاج مراجعة حسابي من الإدارة @flosta',
];

export const SupportModal: React.FC<SupportModalProps> = ({
  currentUser,
  usersMap,
  onClose,
  onToast,
}) => {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsub = onValue(ref(db, 'supportTickets'), (snap) => {
      const val = (snap.val() || {}) as Record<string, SupportTicket>;
      const mine = Object.values(val)
        .filter((t) => t.userId === currentUser.id)
        .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
      setTickets(mine);
      setActiveTicketId((prev) => {
        if (creatingNew) return prev;
        if (prev && mine.some((t) => t.id === prev)) return prev;
        return mine[0]?.id || null;
      });
    });
    return () => unsub();
  }, [currentUser.id, creatingNew]);

  const activeTicket = useMemo(
    () => (activeTicketId ? tickets.find((t) => t.id === activeTicketId) || null : null),
    [tickets, activeTicketId]
  );

  const threadMessages = useMemo(() => {
    if (!activeTicket?.messages) return [] as SupportMessage[];
    return Object.values(activeTicket.messages).sort((a, b) => a.createdAt - b.createdAt);
  }, [activeTicket]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threadMessages.length, activeTicketId]);

  const sendMessageToSupport = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setInputText('');

    const now = Date.now();
    try {
      let ticketId = activeTicket?.id || '';
      let existingHistory: Array<{ role: 'user' | 'model'; text: string }> = [];

      if (!ticketId || creatingNew) {
        const ticketRef = push(ref(db, 'supportTickets'));
        ticketId = ticketRef.key || `sup_${now}`;
        const firstMsgId = `msg_${now}_u`;
        const newTicket: SupportTicket = {
          id: ticketId,
          userId: currentUser.id,
          username: currentUser.username,
          fullName: currentUser.fullName,
          avatar: currentUser.avatar,
          subject: trimmed.slice(0, 70),
          category: 'general',
          priority: 'normal',
          status: 'open',
          aiSummary: 'بانتظار تحليل فريق الدعم الذكي...',
          messages: {
            [firstMsgId]: {
              id: firstMsgId,
              senderRole: 'user',
              senderName: currentUser.fullName,
              text: trimmed,
              createdAt: now,
            },
          },
          createdAt: now,
          updatedAt: now,
        };
        await set(ticketRef, newTicket);
        setCreatingNew(false);
        setActiveTicketId(ticketId);
      } else {
        existingHistory = threadMessages.map((m) => ({
          role: m.senderRole === 'user' ? ('user' as const) : ('model' as const),
          text: m.text,
        }));
        const msgRef = push(ref(db, `supportTickets/${ticketId}/messages`));
        await set(msgRef, {
          id: msgRef.key || String(now),
          senderRole: 'user',
          senderName: currentUser.fullName,
          text: trimmed,
          createdAt: now,
        });
        await update(ref(db, `supportTickets/${ticketId}`), {
          updatedAt: now,
          status: activeTicket?.status === 'resolved' ? 'open' : activeTicket?.status || 'open',
        });
      }

      const builtInFallback = generateBuiltInSupportReply({
        message: trimmed,
        userName: currentUser.fullName,
        username: currentUser.username,
      });

      let aiJson: {
        reply?: string;
        category?: SupportTicket['category'];
        priority?: 'low' | 'normal' | 'high';
        summaryForAdmin?: string;
        needsAdminReview?: boolean;
      } = {};

      try {
        const aiRes = await fetch('/api/support/chat', {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            userId: currentUser.id,
            message: trimmed,
            history: existingHistory,
            userName: currentUser.fullName,
            username: currentUser.username,
          }),
        });
        if (aiRes.ok) {
          aiJson = (await aiRes.json()) as typeof aiJson;
        }
      } catch {
        // Fallback to built-in responder below
      }

      const aiReplyText = aiJson.reply?.trim() || builtInFallback.reply;
      const effectiveCategory = aiJson.category || builtInFallback.category;
      const effectivePriority = aiJson.priority || builtInFallback.priority;
      const effectiveSummary = aiJson.summaryForAdmin?.trim() || builtInFallback.summaryForAdmin;
      const effectiveNeedsAdmin =
        typeof aiJson.needsAdminReview === 'boolean'
          ? aiJson.needsAdminReview
          : builtInFallback.needsAdminReview;

      const aiMsgRef = push(ref(db, `supportTickets/${ticketId}/messages`));
      await set(aiMsgRef, {
        id: aiMsgRef.key || String(Date.now()),
        senderRole: 'ai',
        senderName: 'فريق الدعم الفني الذكي',
        text: aiReplyText,
        createdAt: Date.now(),
      });

      const nextStatus: SupportTicket['status'] = effectiveNeedsAdmin
        ? 'needs_admin'
        : 'ai_answered';

      await update(ref(db, `supportTickets/${ticketId}`), {
        category: effectiveCategory,
        priority: effectivePriority,
        aiSummary: effectiveSummary,
        status: nextStatus,
        updatedAt: Date.now(),
      });

      const adminUser = usersMap[OFFICIAL_IDS.TREASURY];
      if (effectiveNeedsAdmin && adminUser && adminUser.id !== currentUser.id) {
        sendPushNotification({
          recipientId: adminUser.id,
          sender: currentUser,
          type: 'system',
          title: `تذكرة دعم فني تحتاج مراجعة (@${currentUser.username})`,
          body: effectiveSummary.slice(0, 90),
          targetId: ticketId,
        }).catch(() => undefined);
      }
    } catch {
      onToast('حدث خطأ أثناء حفظ التذكرة، حاول مجدداً.');
    } finally {
      setSending(false);
    }
  };

  const handleEscalateToAdmin = async () => {
    if (!activeTicket) return;
    await update(ref(db, `supportTickets/${activeTicket.id}`), {
      status: 'needs_admin',
      priority: 'high',
      updatedAt: Date.now(),
    });
    const sysRef = push(ref(db, `supportTickets/${activeTicket.id}/messages`));
    await set(sysRef, {
      id: sysRef.key || String(Date.now()),
      senderRole: 'ai',
      senderName: 'النظام',
      text: 'تم رفع هذه المحادثة للأولوية القصوى لمراجعة غرفة الإدارة الرسمية @flosta.',
      createdAt: Date.now(),
    });
    const adminUser = usersMap[OFFICIAL_IDS.TREASURY];
    if (adminUser && adminUser.id !== currentUser.id) {
      sendPushNotification({
        recipientId: adminUser.id,
        sender: currentUser,
        type: 'system',
        title: `طلب تدخل بشري من @${currentUser.username}`,
        body: activeTicket.aiSummary || activeTicket.subject,
        targetId: activeTicket.id,
      }).catch(() => undefined);
    }
    onToast('تم رفع المحادثة لمراجعة الإدارة @flosta');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-2xl bg-zinc-950 sm:border border-zinc-800 sm:rounded-3xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-zinc-900 flex items-center justify-between bg-zinc-950 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
              <SparkIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-display font-bold text-white truncate">
                فريق الدعم الفني الذكي
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                مساعدة فورية بالذكاء الاصطناعي مع مراجعة كاملة من غرفة @flosta
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCreatingNew(true);
                setActiveTicketId(null);
              }}
              className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-white"
            >
              + تذكرة جديدة
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Ticket switcher bar */}
        {tickets.length > 0 && (
          <div className="px-4 py-2 border-b border-zinc-900 bg-zinc-950/70 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
            {tickets.map((t) => {
              const isSelected = !creatingNew && activeTicket?.id === t.id;
              const statusDot =
                t.status === 'resolved'
                  ? 'bg-emerald-500'
                  : t.status === 'needs_admin'
                  ? 'bg-amber-400'
                  : 'bg-sky-400';
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setCreatingNew(false);
                    setActiveTicketId(t.id);
                  }}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'bg-white text-black border-white font-bold'
                      : 'bg-zinc-900/80 text-zinc-300 border-zinc-800 hover:bg-zinc-900'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${statusDot}`} />
                  <span className="max-w-[140px] truncate">{t.subject}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Conversation Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[300px]">
          {!activeTicket || creatingNew ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-3xl bg-gradient-to-tr from-[#0095F6]/25 to-emerald-500/20 border border-sky-500/30 flex items-center justify-center text-sky-400">
                <SparkIcon className="w-7 h-7" />
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h3 className="text-base font-bold text-white">أهلاً {currentUser.fullName}، كيف نساعدك؟</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  اكتب سؤالك أو المشكلة التي تواجهك. سيجيبك فريق الدعم الذكي فوراً، وتبقى المحادثة مسجلة لتمكين حساب الإدارة <span className="text-sky-400" dir="ltr">@flosta</span> من مراجعتها والرد عليك عند الحاجة.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-2 max-w-lg mx-auto pt-2">
                {QUICK_TOPICS.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => sendMessageToSupport(topic)}
                    className="p-3 rounded-2xl bg-zinc-900/90 hover:bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 text-right transition-colors"
                  >
                    {topic}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Ticket Meta Bar */}
              <div className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded-lg bg-zinc-800 text-zinc-300">
                    {CATEGORY_LABELS[activeTicket.category] || 'دعم فني'}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-lg font-semibold ${
                      activeTicket.status === 'resolved'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : activeTicket.status === 'needs_admin'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-sky-500/15 text-sky-300'
                    }`}
                  >
                    {activeTicket.status === 'resolved'
                      ? 'تم الحل'
                      : activeTicket.status === 'needs_admin'
                      ? 'بانتظار مراجعة @flosta'
                      : 'رد الدعم الذكي'}
                  </span>
                </div>
                {activeTicket.status !== 'needs_admin' && activeTicket.status !== 'resolved' && (
                  <button
                    type="button"
                    onClick={handleEscalateToAdmin}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-[11px] font-semibold text-amber-300"
                  >
                    تحويل التذكرة للإدارة (@flosta)
                  </button>
                )}
              </div>

              {threadMessages.map((msg) => {
                const isUser = msg.senderRole === 'user';
                const isAdmin = msg.senderRole === 'admin';
                return (
                  <div
                    key={msg.id}
                    className={`flex items-end gap-2 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <Avatar
                        src={
                          isAdmin
                            ? usersMap[OFFICIAL_IDS.TREASURY]?.avatar || ''
                            : usersMap[OFFICIAL_IDS.AI]?.avatar || ''
                        }
                        name={msg.senderName}
                        size="xs"
                      />
                    )}
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        isUser
                          ? 'bg-[#0095F6] text-white'
                          : isAdmin
                          ? 'bg-emerald-950/80 border border-emerald-500/40 text-emerald-50'
                          : 'bg-zinc-900 border border-zinc-800 text-zinc-100'
                      }`}
                    >
                      {!isUser && (
                        <p
                          className={`text-[10px] font-bold mb-1 ${
                            isAdmin ? 'text-emerald-300' : 'text-sky-400'
                          }`}
                        >
                          {msg.senderName}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap break-words emoji-native">{msg.text}</p>
                    </div>
                  </div>
                );
              })}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-zinc-400 px-2">
                  <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
                  <span>فريق الدعم الذكي يحلل مشكلتك ويكتب الرد...</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </>
          )}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessageToSupport(inputText);
          }}
          className="p-3 border-t border-zinc-900 bg-zinc-950 flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="اشرح مشكلتك أو سؤالك لفريق الدعم الفني..."
            disabled={sending}
            className="flex-1 h-11 px-4 rounded-2xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
          />
          <button
            type="submit"
            disabled={sending || !inputText.trim()}
            className="w-11 h-11 rounded-2xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-50 text-white flex items-center justify-center shrink-0 transition-colors"
            title="إرسال"
          >
            <SendArrowIcon className="w-5 h-5" />
          </button>
        </form>
      </div>
    </div>
  );
};
