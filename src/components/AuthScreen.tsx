import React, { useEffect, useState } from 'react';
import { setAuthSessionToken } from '../lib/authSession';
import { REFERRAL_REWARD_POINTS } from '../lib/constants';
import {
  ASSET_IMAGES,
  db,
  encodeUsernameKey,
  get,
  isOfficialReservedHandle,
  normalizeUsername,
  OFFICIAL_IDS,
  ref,
  runTransaction,
  update,
} from '../lib/firebase';
import { useAppPreferences } from '../lib/preferences';
import { FlostaUser, SavedSession } from '../types';
import { Avatar, UserNameBadge } from './Avatar';
import { CloseIcon, FlostaBrandMark, GlobeIcon, MoonIcon, SunIcon } from './Icons';

interface AuthScreenProps {
  onSuccess: (user: FlostaUser, sessionToken?: string) => void;
  onQuickSwitch?: (userId: string) => void;
  savedAccounts: SavedSession[];
  initialIdentifier?: string;
  isModal?: boolean;
  onClose?: () => void;
}

export function encodeContactKey(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.includes('@')) {
    // Firebase RTDB keys forbid '.', '#', '$', '[', ']'
    return `email_${trimmed.replace(/\./g, '_dot_').replace(/[^a-z0-9_@+-]/g, '_')}`;
  }
  const digits = trimmed.replace(/[^\d+]/g, '');
  return `phone_${digits}`;
}

export function normalizePhone(raw: string): string {
  return raw.trim().replace(/[\s\-()]/g, '');
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSuccess,
  onQuickSwitch,
  savedAccounts,
  initialIdentifier = '',
  isModal = false,
  onClose,
}) => {
  const { isDark, toggleTheme, lang, toggleLang, tr } = useAppPreferences();
  const [mode, setMode] = useState<'login' | 'signup' | 'recover'>('login');
  const [loginIdentifier, setLoginIdentifier] = useState(initialIdentifier);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [usernameAvailable, setUsernameAvailable] = useState<boolean | null>(null);

  // First-run official setup state (when OFFICIAL_ACCOUNTS_PASSWORD env is not set)
  const [pendingOfficialUser, setPendingOfficialUser] = useState<FlostaUser | null>(null);
  const [officialClaimPassword, setOfficialClaimPassword] = useState('');
  const [officialClaimConfirm, setOfficialClaimConfirm] = useState('');

  // Recovery flow state
  const [recoveryInput, setRecoveryInput] = useState('');
  const [recoveredUser, setRecoveredUser] = useState<FlostaUser | null>(null);
  const [recoveryFullNameCheck, setRecoveryFullNameCheck] = useState('');
  const [newRecoveryPassword, setNewRecoveryPassword] = useState('');

  useEffect(() => {
    if (initialIdentifier) {
      setLoginIdentifier(initialIdentifier);
      setMode('login');
      setError('');
    }
  }, [initialIdentifier]);

  useEffect(() => {
    if (typeof window === 'undefined' || initialIdentifier) return;
    const params = new URLSearchParams(window.location.search);
    const refParam = (params.get('ref') || '').trim();
    if (refParam) {
      setInviteCode(refParam.toUpperCase());
      setMode('signup');
    }
  }, [initialIdentifier]);

  const isUsernameTakenOrSimilar = async (clean: string): Promise<boolean> => {
    if (isOfficialReservedHandle(clean)) return true;
    const exactSnap = await get(ref(db, `usernames/${encodeUsernameKey(clean)}`));
    if (exactSnap.exists()) return true;
    const allSnap = await get(ref(db, 'usernames'));
    const allKeys = Object.keys((allSnap.val() || {}) as Record<string, string>);
    const canonical = clean.replace(/[._,]/g, '');
    return allKeys.some((k) => k.toLowerCase().replace(/[._,]/g, '') === canonical);
  };

  const checkUsernameAvailability = async (raw: string) => {
    const clean = normalizeUsername(raw);
    if (clean.length < 3) {
      setUsernameAvailable(null);
      return;
    }
    try {
      const taken = await isUsernameTakenOrSimilar(clean);
      setUsernameAvailable(!taken);
    } catch {
      setUsernameAvailable(null);
    }
  };

  const resolveUserIdByIdentifier = async (raw: string): Promise<string | null> => {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    if (trimmed.includes('@') && trimmed.includes('.')) {
      const snap = await get(ref(db, `recoveryContacts/${encodeContactKey(trimmed)}`));
      if (snap.exists()) return snap.val() as string;
    }

    const digitsOnly = normalizePhone(trimmed);
    if (/^\+?\d{7,15}$/.test(digitsOnly)) {
      const snap = await get(ref(db, `recoveryContacts/${encodeContactKey(digitsOnly)}`));
      if (snap.exists()) return snap.val() as string;
    }

    const cleanUser = normalizeUsername(trimmed);
    if (cleanUser.length >= 3) {
      const snap = await get(ref(db, `usernames/${encodeUsernameKey(cleanUser)}`));
      if (snap.exists()) return snap.val() as string;
    }

    return null;
  };

  // Recovery strictly accepts private registered email or phone — never public @username
  const resolveUserIdByPrivateContact = async (raw: string): Promise<string | null> => {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    if (trimmed.includes('@') && trimmed.includes('.')) {
      const snap = await get(ref(db, `recoveryContacts/${encodeContactKey(trimmed)}`));
      if (snap.exists()) return snap.val() as string;
    }

    const digitsOnly = normalizePhone(trimmed);
    if (/^\+?\d{7,15}$/.test(digitsOnly)) {
      const snap = await get(ref(db, `recoveryContacts/${encodeContactKey(digitsOnly)}`));
      if (snap.exists()) return snap.val() as string;
    }

    return null;
  };

  const issueSessionForUser = async (userObj: FlostaUser, rawPassword: string): Promise<string | undefined> => {
    const verifyRes = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        password: rawPassword,
        storedHash: userObj.passwordHash,
        userId: userObj.id,
        isOfficial: Boolean(userObj.isOfficial),
      }),
    });
    const verifyJson = (await verifyRes.json()) as {
      valid?: boolean;
      sessionToken?: string;
    };
    if (verifyJson.valid && verifyJson.sessionToken) {
      setAuthSessionToken(verifyJson.sessionToken);
      return verifyJson.sessionToken;
    }
    return undefined;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (mode === 'login') {
      if (!loginIdentifier.trim() || password.length < 6) {
        setError('يرجى إدخال بيانات الدخول وكلمة مرور لا تقل عن 6 أحرف.');
        return;
      }
      setLoading(true);
      try {
        const uid = await resolveUserIdByIdentifier(loginIdentifier);
        if (!uid) {
          setError('لم يتم العثور على حساب مطابق لاسم المستخدم أو الجيميل أو رقم الجوال.');
          setLoading(false);
          return;
        }
        const userSnap = await get(ref(db, `users/${uid}`));
        if (!userSnap.exists()) {
          setError('تعذر العثور على بيانات الحساب.');
          setLoading(false);
          return;
        }
        const userData = userSnap.val() as FlostaUser;
        if (userData.isBanned) {
          setError('تم حظر هذا الحساب لمخالفة قواعد وشروط فلوستا.');
          setLoading(false);
          return;
        }
        const verifyRes = await fetch('/api/auth/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            password,
            storedHash: userData.passwordHash,
            userId: userData.id,
            isOfficial: userData.isOfficial,
          }),
        });
        const verifyJson = (await verifyRes.json()) as {
          valid?: boolean;
          needsInitialSetup?: boolean;
          sessionToken?: string;
        };
        if (verifyJson.needsInitialSetup && userData.isOfficial) {
          setPendingOfficialUser(userData);
          setLoading(false);
          return;
        }
        if (!verifyJson.valid) {
          setError(
            userData.isOfficial
              ? 'كلمة المرور غير صحيحة لهذا الحساب الرسمي المحمي.'
              : 'كلمة المرور غير صحيحة. يمكنك استخدام استرجاع الحساب إذا نسيتها.'
          );
          setLoading(false);
          return;
        }
        if (verifyJson.sessionToken) {
          setAuthSessionToken(verifyJson.sessionToken);
        }
        onSuccess(userData, verifyJson.sessionToken);
      } catch (err) {
        console.error(err);
        setError('حدث خطأ في الاتصال بقاعدة البيانات السحابية.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'signup') {
      const cleanUsername = normalizeUsername(username);
      const cleanEmail = email.trim().toLowerCase();
      const cleanPhone = normalizePhone(phone);

      if (fullName.trim().length < 2) {
        setError('يرجى إدخال الاسم الكامل.');
        return;
      }
      if (cleanUsername.length < 3) {
        setError('اسم المستخدم يجب أن يتكون من 3 أحرف إنجليزية أو أرقام على الأقل.');
        return;
      }
      if (!cleanEmail && !cleanPhone) {
        setError('يرجى إدخال بريد Gmail أو رقم الجوال على الأقل لتتمكن من استرجاع حسابك.');
        return;
      }
      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError('صيغة البريد الإلكتروني غير صحيحة.');
        return;
      }
      if (cleanPhone && !/^\+?\d{7,15}$/.test(cleanPhone)) {
        setError('صيغة رقم الجوال غير صحيحة (أدخل أرقاماً صالحة).');
        return;
      }
      if (password.length < 6) {
        setError('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
        return;
      }

      if (isOfficialReservedHandle(cleanUsername)) {
        setError('هذا اليوزر محجوز ومثبت للحسابات الرسمية في فلوستا ولا يمكن إنشاء حساب به.');
        setUsernameAvailable(false);
        return;
      }

      setLoading(true);
      try {
        // Strict cloud uniqueness check preventing identical or lookalike usernames
        const taken = await isUsernameTakenOrSimilar(cleanUsername);
        if (taken) {
          setError('اسم المستخدم مستخدم أو مشابه لحساب موجود. اختر اسماً فريداً.');
          setUsernameAvailable(false);
          setLoading(false);
          return;
        }

        if (cleanEmail) {
          const emailSnap = await get(ref(db, `recoveryContacts/${encodeContactKey(cleanEmail)}`));
          if (emailSnap.exists()) {
            setError('هذا البريد الإلكتروني مسجل بحساب آخر بالفعل.');
            setLoading(false);
            return;
          }
        }

        if (cleanPhone) {
          const phoneSnap = await get(ref(db, `recoveryContacts/${encodeContactKey(cleanPhone)}`));
          if (phoneSnap.exists()) {
            setError('رقم الجوال هذا مسجل بحساب آخر بالفعل.');
            setLoading(false);
            return;
          }
        }

        const hashRes = await fetch('/api/auth/hash', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password, username: cleanUsername }),
        });
        const { passwordHash, error: hashErr } = await hashRes.json();
        if (!hashRes.ok || !passwordHash) {
          setError(hashErr || 'تعذر تأمين كلمة المرور.');
          setLoading(false);
          return;
        }

        const userId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const generatedInviteCode = `FL-${cleanUsername.slice(0, 4).toUpperCase()}${Math.floor(100 + Math.random() * 899)}`;
        const trimmedInvite = inviteCode.trim().toUpperCase();

        let invitedById = '';

        if (trimmedInvite) {
          const allUsersSnap = await get(ref(db, 'users'));
          const allUsers = (allUsersSnap.val() || {}) as Record<string, FlostaUser>;
          const inviter = Object.values(allUsers).find(
            (u) =>
              (u.inviteCode || '').toUpperCase() === trimmedInvite ||
              u.id.toUpperCase() === trimmedInvite
          );
          if (inviter) {
            invitedById = inviter.id;
            await runTransaction(
              ref(db, `users/${inviter.id}/points`),
              (pts) => (pts || 0) + REFERRAL_REWARD_POINTS
            );
          }
        }

        const newUser: FlostaUser = {
          id: userId,
          username: cleanUsername,
          fullName: fullName.trim(),
          ...(cleanEmail ? { email: cleanEmail } : {}),
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          bio: 'مبدع جديد في مجتمع فلوستا',
          avatar: ASSET_IMAGES.FLOSTA_LOGO,
          passwordHash,
          verified: false,
          followersCount: 0,
          followingIds: {
            [OFFICIAL_IDS.TREASURY]: true,
            [OFFICIAL_IDS.AI]: true,
          },
          followerIds: {},
          blockedIds: {},
          savedPostIds: {},
          points: 50,
          coins: 10,
          usdBalance: 0,
          inviteCode: generatedInviteCode,
          invitedBy: invitedById,
          createdAt: Date.now(),
        };

        const updates: Record<string, unknown> = {
          [`users/${userId}`]: newUser,
          [`usernames/${encodeUsernameKey(cleanUsername)}`]: userId,
        };
        if (cleanEmail) {
          updates[`recoveryContacts/${encodeContactKey(cleanEmail)}`] = userId;
        }
        if (cleanPhone) {
          updates[`recoveryContacts/${encodeContactKey(cleanPhone)}`] = userId;
        }

        await update(ref(db), updates);
        const token = await issueSessionForUser(newUser, password);
        onSuccess(newUser, token);
      } catch (err) {
        console.error(err);
        setError('حدث خطأ في الاتصال بقاعدة البيانات السحابية.');
      } finally {
        setLoading(false);
      }
    }
  };

  const handleClaimOfficialPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingOfficialUser) return;
    setError('');
    if (officialClaimPassword.length < 8) {
      setError('يرجى إدخال كلمة مرور رسمية من 8 أحرف على الأقل.');
      return;
    }
    if (officialClaimPassword !== officialClaimConfirm) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setLoading(true);
    try {
      const claimRes = await fetch('/api/auth/official-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: officialClaimPassword }),
      });
      const claimJson = (await claimRes.json()) as { ok?: boolean; error?: string };
      if (!claimRes.ok || !claimJson.ok) {
        setError(claimJson.error || 'تعذر تفعيل كلمة مرور الحسابات الرسمية.');
        setLoading(false);
        return;
      }
      const token = await issueSessionForUser(pendingOfficialUser, officialClaimPassword);
      setPendingOfficialUser(null);
      setOfficialClaimPassword('');
      setOfficialClaimConfirm('');
      onSuccess(pendingOfficialUser, token);
    } catch {
      setError('حدث خطأ أثناء إعداد الحسابات الرسمية.');
    } finally {
      setLoading(false);
    }
  };

  const handleFindRecoveryAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const raw = recoveryInput.trim();
    if (!raw) {
      setError('أدخل بريدك الإلكتروني (Gmail) أو رقم الجوال المسجل.');
      return;
    }
    setLoading(true);
    try {
      const uid = await resolveUserIdByPrivateContact(raw);
      if (!uid) {
        setError('لم يتم العثور على حساب مرتبط بهذا البريد أو الرقم. الاسترجاع متاح عبر Gmail أو رقم الجوال المسجل فقط.');
        setLoading(false);
        return;
      }
      const userSnap = await get(ref(db, `users/${uid}`));
      if (!userSnap.exists()) {
        setError('تعذر العثور على بيانات الحساب.');
        setLoading(false);
        return;
      }
      const u = userSnap.val() as FlostaUser;
      if (u.isOfficial) {
        setError('لا يمكن استرجاع الحسابات الرسمية.');
        setLoading(false);
        return;
      }

      const rawLower = raw.toLowerCase();
      const normalizedRawPhone = normalizePhone(raw);
      const emailMatches = Boolean(u.email && u.email.trim().toLowerCase() === rawLower);
      const phoneMatches = Boolean(u.phone && normalizePhone(u.phone) === normalizedRawPhone);
      if (!emailMatches && !phoneMatches) {
        setError('وسيلة التواصل المدخلة لا تطابق سجلات الحساب.');
        setLoading(false);
        return;
      }

      setRecoveredUser(u);
      setSuccessMsg('تم التحقق من وسيلة التواصل المسجلة. أكد اسمك الكامل لتعيين كلمة مرور جديدة.');
    } catch {
      setError('حدث خطأ أثناء البحث عن الحساب.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveredUser) return;
    if (recoveredUser.isOfficial || isOfficialReservedHandle(recoveredUser.username)) {
      setError('الحسابات الرسمية محمية ولا يمكن تعديل كلمة مرورها من هنا.');
      return;
    }
    setError('');

    if (
      recoveryFullNameCheck.trim().toLowerCase() !==
      recoveredUser.fullName.trim().toLowerCase()
    ) {
      setError('الاسم الكامل لا يطابق الاسم المسجل في الحساب.');
      return;
    }
    if (newRecoveryPassword.length < 6) {
      setError('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.');
      return;
    }

    setLoading(true);
    try {
      const hashRes = await fetch('/api/auth/hash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: newRecoveryPassword,
          username: recoveredUser.username,
        }),
      });
      const { passwordHash, error: hashErr } = await hashRes.json();
      if (!hashRes.ok || !passwordHash) {
        setError(hashErr || 'تعذر تحديث كلمة المرور.');
        setLoading(false);
        return;
      }
      await update(ref(db, `users/${recoveredUser.id}`), { passwordHash });
      const updatedUser = { ...recoveredUser, passwordHash };
      const token = await issueSessionForUser(updatedUser, newRecoveryPassword);
      onSuccess(updatedUser, token);
    } catch {
      setError('تعذر حفظ كلمة المرور الجديدة.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`${
        isModal
          ? 'fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto overscroll-y-contain'
          : 'h-[100dvh] w-full overflow-y-auto overscroll-y-contain bg-zinc-50 dark:bg-black flex flex-col items-center px-4 py-8'
      }`}
    >
      <div className={`${isModal ? '' : 'my-auto '}w-full max-w-[420px] bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 relative shadow-xl`}>
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={tr('تبديل المظهر', 'Toggle theme')}
              className="h-8 px-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 transition-colors"
            >
              {isDark ? <SunIcon className="w-3.5 h-3.5 text-amber-400" /> : <MoonIcon className="w-3.5 h-3.5 text-sky-500" />}
              <span>{isDark ? tr('فاتح', 'Light') : tr('داكن', 'Dark')}</span>
            </button>
            <button
              type="button"
              onClick={toggleLang}
              className="h-8 px-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 transition-colors"
            >
              <GlobeIcon className="w-3.5 h-3.5 text-[#0095F6]" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
          </div>

          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('إغلاق', 'Close')}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-zinc-900 dark:text-white mb-3">
            <FlostaBrandMark className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-zinc-900 dark:text-white">
            {tr('فلوستا · Flosta', 'Flosta')}
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {mode === 'login'
              ? tr('سجل الدخول عبر اسم المستخدم أو Gmail أو رقم الجوال', 'Sign in with username, Gmail, or phone number')
              : mode === 'signup'
              ? tr('أنشئ حسابك واربطه بجيميل أو رقم جوال لضمان استرجاعه', 'Create your account and link Gmail or phone for recovery')
              : tr('استرجع حسابك فوراً عبر بريد Gmail أو رقم الجوال المسجل', 'Recover your account using your registered Gmail or phone')}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-xl mb-5 border border-zinc-200 dark:border-zinc-800/80">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
              setSuccessMsg('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              mode === 'login' || mode === 'recover'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            {tr('تسجيل الدخول', 'Log In')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
              setSuccessMsg('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              mode === 'signup'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            {tr('حساب جديد', 'Sign Up')}
          </button>
        </div>

        {pendingOfficialUser ? (
          <form onSubmit={handleClaimOfficialPassword} className="space-y-3.5">
            <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-start space-y-1">
              <p className="text-xs font-bold text-sky-600 dark:text-sky-300">
                {tr('إعداد الحماية الأولية للحسابات الرسمية', 'Official Account Security Setup')}
              </p>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {tr(
                  'لم يتم تعيين كلمة مرور الحماية للحسابات الرسمية بعد. اختر كلمة مرور قوية (8 أحرف على الأقل) لتفعيل الحساب الرسمي المحمي.',
                  'Set a strong password (8+ characters) to protect and activate this official account.'
                )}
              </p>
            </div>

            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                {tr('كلمة المرور الرسمية الجديدة', 'New Official Password')}
              </label>
              <input
                type="password"
                autoComplete="new-password"
                dir="ltr"
                value={officialClaimPassword}
                onChange={(e) => setOfficialClaimPassword(e.target.value)}
                placeholder={tr('8 أحرف على الأقل', 'At least 8 characters')}
                required
                className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                {tr('تأكيد كلمة المرور الرسمية', 'Confirm Official Password')}
              </label>
              <input
                type="password"
                autoComplete="new-password"
                dir="ltr"
                value={officialClaimConfirm}
                onChange={(e) => setOfficialClaimConfirm(e.target.value)}
                placeholder={tr('أعد كتابة كلمة المرور', 'Re-enter password')}
                required
                className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
              />
            </div>

            {error && (
              <p className="text-xs text-rose-500 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2.5">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              {loading ? tr('جاري التفعيل...', 'Activating...') : tr('حفظ كلمة المرور والدخول', 'Save Password & Enter')}
            </button>

            <button
              type="button"
              onClick={() => {
                setPendingOfficialUser(null);
                setError('');
              }}
              className="w-full text-center text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white pt-1"
            >
              {tr('إلغاء والعودة', 'Cancel')}
            </button>
          </form>
        ) : mode === 'recover' ? (
          <div className="space-y-4">
            {!recoveredUser ? (
              <form onSubmit={handleFindRecoveryAccount} className="space-y-3.5">
                <div>
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                    {tr('البريد الإلكتروني (Gmail) أو رقم الجوال المسجل', 'Registered Gmail or Phone Number')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={recoveryInput}
                    onChange={(e) => setRecoveryInput(e.target.value)}
                    placeholder="example@gmail.com / +963..."
                    required
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
                  />
                </div>

                {error && (
                  <p className="text-xs text-rose-500 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2.5">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                >
                  {loading ? tr('جاري البحث...', 'Searching...') : tr('البحث عن الحساب', 'Find Account')}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetPassword} className="space-y-3.5">
                <div className="p-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
                  <div className="min-w-0 text-start">
                    <p className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                      {tr('تم التحقق من وسيلة التواصل', 'Contact verified')}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {tr('أكمل تأكيد هويتك لإعادة تعيين كلمة المرور', 'Confirm your identity to reset your password')}
                    </p>
                  </div>
                </div>

                {successMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{successMsg}</p>}

                <div>
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                    {tr('تأكيد الاسم الكامل المسجل', 'Confirm Registered Full Name')}
                  </label>
                  <input
                    type="text"
                    value={recoveryFullNameCheck}
                    onChange={(e) => setRecoveryFullNameCheck(e.target.value)}
                    placeholder={tr('أدخل الاسم الكامل للحساب', 'Enter account full name')}
                    required
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                    {tr('كلمة المرور الجديدة', 'New Password')}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    dir="ltr"
                    value={newRecoveryPassword}
                    onChange={(e) => setNewRecoveryPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
                  />
                </div>

                {error && (
                  <p className="text-xs text-rose-500 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2.5">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                >
                  {loading ? tr('جاري التحديث...', 'Updating...') : tr('تعيين كلمة المرور والدخول', 'Reset Password & Sign In')}
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => {
                setMode('login');
                setRecoveredUser(null);
                setError('');
                setSuccessMsg('');
              }}
              className="w-full text-center text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white pt-1"
            >
              {tr('العودة إلى تسجيل الدخول', 'Back to Log In')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'login' ? (
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                  {tr('اسم المستخدم، البريد الإلكتروني (Gmail)، أو رقم الجوال', 'Username, Gmail, or Phone Number')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="@username / gmail / +963..."
                  required
                  className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                    {tr('الاسم الكامل', 'Full Name')}
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={tr('مثال: كريم المنصور', 'e.g. Kareem Mansour')}
                    required
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs text-zinc-500 dark:text-zinc-400">{tr('اسم المستخدم', 'Username')}</label>
                    {usernameAvailable !== null && (
                      <span
                        className={`text-[11px] font-medium ${
                          usernameAvailable ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400'
                        }`}
                      >
                        {usernameAvailable ? tr('متاح للتسجيل', 'Available') : tr('محجوز مسبقاً', 'Already taken')}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      dir="ltr"
                      value={username}
                      onChange={(e) => {
                        const val = e.target.value;
                        setUsername(val);
                        checkUsernameAvailability(val);
                      }}
                      placeholder="username"
                      required
                      className="w-full h-11 pl-3.5 pr-8 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 text-sm">@</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                    {tr('البريد الإلكتروني (Gmail) للاسترجاع', 'Recovery Gmail')}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                    {tr('رقم الجوال (بديل أو إضافي للاسترجاع)', 'Phone Number (optional recovery)')}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+9639XXXXXXXX"
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                {tr('كلمة المرور', 'Password')}
              </label>
              <input
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
              />
            </div>

            {mode === 'signup' && (
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                  {tr('كود الدعوة (اختياري)', 'Invite Code (optional)')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="FL-XXXX"
                  className="w-full h-11 px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 text-left"
                />
              </div>
            )}

            {error && (
              <p className="text-xs text-rose-500 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2.5 leading-relaxed">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-[#0095F6] hover:bg-[#1877F2] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {loading
                ? tr('جاري التحقق...', 'Verifying...')
                : mode === 'login'
                ? tr('تسجيل الدخول', 'Log In')
                : tr('إنشاء الحساب', 'Create Account')}
            </button>

            {mode === 'login' && (
              <button
                type="button"
                onClick={() => {
                  setMode('recover');
                  setRecoveredUser(null);
                  setError('');
                }}
                className="w-full text-center text-xs text-[#0095F6] hover:underline pt-1"
              >
                {tr('فقدت بياناتك؟ استرجاع الحساب عبر Gmail أو رقم الجوال', 'Forgot password? Recover via Gmail or phone')}
              </button>
            )}
          </form>
        )}

        {savedAccounts.length > 0 && !pendingOfficialUser && (
          <div className="mt-6 pt-5 border-t border-zinc-200 dark:border-zinc-800/80">
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">
              {tr('الحسابات المحفوظة على هذا الجهاز (دخول سريع بلمسة واحدة)', 'Saved accounts on this device (one-tap login)')}
            </p>
            <div className="space-y-2">
              {savedAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    if (onQuickSwitch) {
                      onQuickSwitch(acc.id);
                      return;
                    }
                    setMode('login');
                    setLoginIdentifier(`@${acc.username}`);
                    setPassword('');
                    setError('');
                  }}
                  className="w-full flex items-center justify-between p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 hover:bg-zinc-100 dark:hover:bg-zinc-900 border border-zinc-200 dark:border-zinc-800/80 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={acc.avatar} name={acc.fullName} size="sm" />
                    <div className="text-start min-w-0">
                      <UserNameBadge name={acc.fullName} verified={acc.verified} className="text-xs font-semibold text-zinc-900 dark:text-white" />
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate" dir="ltr">@{acc.username}</p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#0095F6] shrink-0">
                    {tr('دخول سريع', 'Quick Login')}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
