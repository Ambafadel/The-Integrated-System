import { useEffect, useRef, useState } from 'react';
import { Delete, Fingerprint, KeyRound, Loader2, Lock, Mail, ShieldCheck, Smartphone } from 'lucide-react';
import { useStore } from '../store';
import { ROLE_NAMES } from '../lib';
import { Field, Badge } from '../ui';
import type { User } from '../types';

/* ---------- WebAuthn (بصمة حقيقية عبر BiometricPrompt على أندرويد) ---------- */
const BIO_KEY = 'ti.biometric.v1';
interface BioRecord { userId: string; credentialId: string }

function bioLoad(): BioRecord | null {
  try { const r = localStorage.getItem(BIO_KEY); return r ? JSON.parse(r) : null; } catch { return null; }
}
function bioSave(r: BioRecord) { try { localStorage.setItem(BIO_KEY, JSON.stringify(r)); } catch { /* تجاهل */ } }
export const webAuthnSupported = () =>
  typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;

const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export async function biometricEnroll(user: User): Promise<boolean> {
  if (!webAuthnSupported()) return false;
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: rnd(32),
      rp: { name: 'النظام المتكامل', id: location.hostname },
      user: { id: rnd(16), name: user.email, displayName: user.name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { userVerification: 'required', authenticatorAttachment: 'platform' },
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) return false;
  bioSave({ userId: user.id, credentialId: b64(cred.rawId) });
  return true;
}

export async function biometricUnlock(expectedUserId?: string): Promise<string | null> {
  if (!webAuthnSupported()) return null;
  const rec = bioLoad();
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: rnd(32),
      rpId: location.hostname,
      userVerification: 'required',
      timeout: 60000,
      ...(rec ? { allowCredentials: [{ type: 'public-key', id: unb64(rec.credentialId) as BufferSource }] } : {}),
    },
  })) as PublicKeyCredential | null;
  if (!assertion) return null;
  const rec2 = bioLoad();
  const uidFromBio = rec2?.userId;
  if (expectedUserId && uidFromBio && uidFromBio !== expectedUserId) return null;
  return uidFromBio ?? expectedUserId ?? null;
}

/* ---------- لوحة PIN ---------- */
export function PinPad({ length = 4, onComplete, disabled }: { length?: number; onComplete: (pin: string) => void; disabled?: boolean }) {
  const [pin, setPin] = useState('');
  const press = (k: string) => {
    if (disabled) return;
    if (k === 'del') { setPin((p) => p.slice(0, -1)); return; }
    if (pin.length >= length) return;
    const next = pin + k;
    setPin(next);
    if (next.length === length) setTimeout(() => { onComplete(next); setPin(''); }, 180);
  };
  return (
    <div>
      <div className="pin-dots">
        {Array.from({ length }).map((_, i) => (
          <span key={i} className={`pin-dot ${i < pin.length ? 'filled' : ''}`} />
        ))}
      </div>
      <div className="pin-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
          <button type="button" key={n} className="pin-key" onClick={() => press(n)}>{n}</button>
        ))}
        <span />
        <button type="button" className="pin-key" onClick={() => press('0')}>0</button>
        <button type="button" className="pin-key" onClick={() => press('del')} aria-label="مسح"><Delete size={20} style={{ verticalAlign: 'middle' }} /></button>
      </div>
    </div>
  );
}

/* ---------- شاشة الدخول ---------- */
export function LoginScreen() {
  const { db, setSessionUser, update, toast } = useStore();
  const [step, setStep] = useState<'login' | 'otp' | 'pin'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [demoOtp, setDemoOtp] = useState('');
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [enrolled, setEnrolled] = useState<boolean>(() => !!bioLoad());
  const otpRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (step === 'otp') setTimeout(() => otpRef.current?.focus(), 120); }, [step]);

  const finishLogin = (user: User, method: string) => {
    update((draft) => {
      const u = draft.users.find((x) => x.id === user.id);
      if (u) u.lastLogin = new Date().toISOString();
    }, { action: 'دخول', entity: 'النظام', details: `${user.name} — ${method}` });
    setSessionUser(user.id);
    toast(`مرحباً بك ${user.name} — تم الدخول بنجاح (${method})`);
  };

  const submitPassword = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const user = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.active);
    if (!user || user.password !== password) {
      setError('بيانات الدخول غير صحيحة — تحقق من البريد وكلمة المرور');
      return;
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    setPendingUser(user);
    setDemoOtp(code);
    setStep('otp');
  };

  const verifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingUser) return;
    if (otp !== demoOtp) { setError('رمز التحقق غير صحيح'); return; }
    finishLogin(pendingUser, 'كلمة مرور + OTP');
  };

  const tryBiometric = async () => {
    setError(''); setBusy(true);
    try {
      const target = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase()) ?? null;
      const uidFound = await biometricUnlock(target?.id);
      const user = db.users.find((u) => u.id === (uidFound ?? target?.id)) ?? null;
      if (user) { finishLogin(user, 'بصمة'); return; }
      throw new Error('no-user');
    } catch {
      // بديل تلقائي: رمز PIN
      const byEmail = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
      const byBio = bioLoad() ? db.users.find((u) => u.id === bioLoad()?.userId) : undefined;
      const target = byEmail ?? byBio ?? db.users[0];
      setPendingUser(target ?? db.users[0]);
      setStep('pin');
      setError(webAuthnSupported() ? 'تعذّر التحقق بالبصمة في هذه المحاولة — أدخل رمز PIN' : 'البصمة غير متاحة في هذا المتصفح/الجهاز — الدخول برمز PIN');
    } finally { setBusy(false); }
  };

  const enrollBiometric = async () => {
    const user = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user) { setError('أدخل بريد حساب مفعّل أولاً لتسجيل البصمة على هذا الجهاز'); return; }
    setBusy(true);
    try {
      const ok = await biometricEnroll(user);
      if (ok) { setEnrolled(true); toast('تم تفعيل الدخول بالبصمة على هذا الجهاز'); }
      else setError('جهازك لا يدعم البصمة (WebAuthn) — يمكنك استخدام رمز PIN');
    } catch { setError('تعذّر تسجيل البصمة — جرّب مرة أخرى أو استخدم PIN'); }
    finally { setBusy(false); }
  };

  const submitPin = (pin: string) => {
    const user = pendingUser ?? db.users[0];
    if (user && user.pin === pin) finishLogin(user, 'رمز PIN');
    else { setError('رمز PIN غير صحيح'); }
  };

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-logo"><img src="/icons/icon-512.png" alt="النظام المتكامل — عمار بافضل" /></div>
        <h1>النظام المتكامل</h1>
        <p className="auth-sub">منصة المخازن والمحاسبة الموحّدة<br />توقيع <span className="font-calligraphy" style={{ color: '#b3122e', fontWeight: 700 }}>عمار بافضل</span> — إدارة، رقابة، وتقارير لحظية</p>

        {error && <div className="callout callout-danger mt-14" style={{ marginBottom: 0 }}><Lock size={16} />{error}</div>}

        {step === 'login' && (
          <>
            <form className="auth-form" onSubmit={submitPassword}>
              <Field label="البريد الإلكتروني أو رقم الهاتف">
                <div style={{ position: 'relative' }}>
                  <Mail size={16} style={{ position: 'absolute', right: 12, top: 13, color: '#66808d' }} />
                  <input className="inp" style={{ paddingRight: 36 }} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@integrated.system" dir="ltr" />
                </div>
              </Field>
              <Field label="كلمة المرور">
                <div style={{ position: 'relative' }}>
                  <KeyRound size={16} style={{ position: 'absolute', right: 12, top: 13, color: '#66808d' }} />
                  <input className="inp" type="password" style={{ paddingRight: 36 }} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" dir="ltr" />
                </div>
              </Field>
              <button className="btn btn-primary w-full" type="submit" style={{ padding: 13 }}><ShieldCheck size={17} /> دخول آمن — إرسال رمز التحقق</button>
            </form>

            <button className="bio-btn mt-14" onClick={() => void tryBiometric()} disabled={busy}>
              {busy ? <Loader2 size={20} className="spin" /> : <Fingerprint size={22} />}
              الدخول بالبصمة / التعرف على الوجه
            </button>
            <div className="text-center mt-8">
              <button className="btn btn-ghost btn-sm" onClick={() => void enrollBiometric()} disabled={busy}>
                <Smartphone size={15} /> {enrolled ? 'إعادة تسجيل البصمة لهذا الجهاز' : 'تفعيل البصمة على هذا الجهاز'}
              </button>
            </div>

            <div className="demo-accounts">
              <h5>حسابات تجريبية — انقر للملء التلقائي</h5>
              {db.users.filter((u) => u.active).map((u) => (
                <button key={u.id} className="demo-acc" onClick={() => { setEmail(u.email); setPassword(u.password); setError(''); }}>
                  <span className="avatar">{u.name.trim()[0]}</span>
                  <span style={{ flex: 1 }}>
                    <b>{u.name}</b>
                    <span>{u.email} — PIN: {u.pin}</span>
                  </span>
                  <Badge tone={u.role === 'admin' ? 'red' : u.role === 'accountant' ? 'blue' : 'teal'}>{ROLE_NAMES[u.role]}</Badge>
                </button>
              ))}
              <p className="small muted text-center mt-8">بعد إدخال كلمة المرور ستصلك خطوة رمز تحقق OTP (تظهر هنا تجريبياً بدل SMS)</p>
            </div>
          </>
        )}

        {step === 'otp' && pendingUser && (
          <form className="auth-form" onSubmit={verifyOtp}>
            <div className="callout callout-info">
              <Smartphone size={17} />
              <span>تم إرسال رمز التحقق إلى <b>{pendingUser.email}</b>. في النسخة السحابية يصل عبر SMS / البريد.<br />
              <b>الرمز التجريبي لهذه الجلسة: <span dir="ltr">{demoOtp}</span></b></span>
            </div>
            <Field label="رمز التحقق المكون من 6 أرقام">
              <input ref={otpRef} className="inp otp-input" inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="––––––" />
            </Field>
            <button className="btn btn-primary w-full" type="submit" disabled={otp.length !== 6} style={{ padding: 13 }}>تأكيد والدخول</button>
            <button className="btn btn-ghost w-full" type="button" onClick={() => { setStep('login'); setOtp(''); setError(''); }}>رجوع</button>
          </form>
        )}

        {step === 'pin' && (
          <div className="mt-14">
            <p className="text-center muted small">الدخول السريع برمز PIN {pendingUser ? `للمستخدم ${pendingUser.name}` : ''}</p>
            <PinPad onComplete={submitPin} />
            <button className="btn btn-ghost w-full mt-14" onClick={() => { setStep('login'); setError(''); }}>رجوع للدخول الكامل</button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- شاشة القفل التلقائي ---------- */
export function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const { db, currentUser, update, toast } = useStore();
  const [mode, setMode] = useState<'pin' | 'password'>('pin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const succeed = (method: string) => {
    update(() => undefined, { action: 'فك القفل', entity: 'النظام', details: method });
    onUnlock();
  };

  const submitPin = (pin: string) => {
    if (currentUser && currentUser.pin === pin) succeed('رمز PIN');
    else setError('رمز PIN غير صحيح');
  };

  const submitPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser && currentUser.password === password) succeed('كلمة المرور');
    else setError('كلمة المرور غير صحيحة');
  };

  const tryBio = async () => {
    setError(''); setBusy(true);
    try {
      const uidFound = await biometricUnlock(currentUser?.id);
      if (uidFound && currentUser && uidFound === currentUser.id) { succeed('بصمة'); return; }
      throw new Error('no');
    } catch {
      setError(webAuthnSupported() ? 'لم تتم قراءة البصمة — حاول مجدداً أو استخدم PIN' : 'البصمة غير متاحة على هذا الجهاز — استخدم رمز PIN');
    } finally { setBusy(false); }
  };

  if (!currentUser) return null;
  return (
    <div className="lock-screen">
      <div className="lock-card">
        <div className="lock-avatar">{currentUser.name.trim()[0]}</div>
        <h2 style={{ fontSize: 20, fontWeight: 900 }}>النظام مقفل لحماية البيانات</h2>
        <p style={{ color: '#93b8c4', fontSize: '13px', marginTop: 5 }}>{currentUser.name} — {ROLE_NAMES[currentUser.role]}</p>
        {error && <p style={{ color: '#fda4af', fontSize: '13px', marginTop: 10, fontWeight: 700 }}>{error}</p>}

        <button className="bio-btn mt-18" onClick={() => void tryBio()} disabled={busy} style={{ maxWidth: 300, margin: '18px auto 0' }}>
          {busy ? <Loader2 size={20} className="spin" /> : <Fingerprint size={22} />} فتح بالبصمة
        </button>

        {mode === 'pin' ? (
          <div className="mt-14">
            <PinPad onComplete={submitPin} />
            <button className="btn btn-ghost btn-sm mt-14" onClick={() => setMode('password')}>استخدم كلمة المرور بدل PIN</button>
          </div>
        ) : (
          <form onSubmit={submitPassword} style={{ maxWidth: 300, margin: '16px auto 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input className="inp" type="password" placeholder="كلمة المرور" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" style={{ textAlign: 'center' }} />
            <button className="btn btn-primary" type="submit">فتح القفل</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setMode('pin')}>رجوع لرمز PIN</button>
          </form>
        )}
        <p className="small" style={{ color: '#5f8494', marginTop: 16 }}>يُقفل التطبيق تلقائياً عند الخروج للخلفية حسب إعدادات الأمان — {db.settings.establishmentName}</p>
      </div>
    </div>
  );
}
