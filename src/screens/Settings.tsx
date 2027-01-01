import { useEffect, useRef, useState } from 'react';
import {
  Building2, Camera, Check, Download, FileSpreadsheet, Fingerprint, KeyRound, ListChecks,
  Lock, Pencil, Plus, RotateCcw, ShieldCheck, Smartphone, Trash2, Upload, Users, X,
} from 'lucide-react';
import { useStore } from '../store';
import {
  accountBalance, can, deviceName, exportExcel, fileToCompressedDataUrl, fmtDate, fmtDateShort,
  fmtNum, ROLE_NAMES, uid,
} from '../lib';
import { Badge, ComboSelect, ConfirmDialog, EmptyState, Field, Modal, PageHeader } from '../ui';
import { biometricEnroll, webAuthnSupported } from './Auth';
import type { DB, Party, RoleId, RouteParam, User } from '../types';

type Tab = 'establishment' | 'parties' | 'users' | 'security' | 'audit' | 'backup';

export default function SettingsScreen({ routeParam }: { routeParam?: RouteParam }) {
  const { db, update, toast, currentUser, replaceDB, resetDemo, lastSync } = useStore();
  const [tab, setTab] = useState<Tab>((routeParam?.settingsTab as Tab) || 'establishment');
  useEffect(() => { if (routeParam?.settingsTab) setTab(routeParam.settingsTab as Tab); }, [routeParam?.settingsTab]);

  const [est, setEst] = useState({ ...db.settings });
  useEffect(() => { setEst({ ...db.settings }); }, [db.settings.establishmentName, db.settings.description, db.settings.logoDataUrl, db.settings.phone, db.settings.email, db.settings.address]);
  const logoInput = useRef<HTMLInputElement>(null);

  const [auditQ, setAuditQ] = useState('');
  const [auditAction, setAuditAction] = useState('all');
  const importRef = useRef<HTMLInputElement>(null);

  // نموذج طرف
  const [partyModal, setPartyModal] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [partyForm, setPartyForm] = useState({ name: '', kind: 'supplier' as Party['kind'], phone: '', address: '', notes: '' });
  const [partyToDelete, setPartyToDelete] = useState<Party | null>(null);

  // نموذج مستخدم
  const [userModal, setUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [userForm, setUserForm] = useState({ name: '', email: '', phone: '', role: 'viewer' as RoleId, password: '', pin: '', active: true });
  const [userToDelete, setUserToDelete] = useState<User | null>(null);

  // أمان
  const [newPin, setNewPin] = useState('');
  const [curPin, setCurPin] = useState('');
  const [newPass, setNewPass] = useState('');
  const [bioBusy, setBioBusy] = useState(false);

  const canSettings = currentUser ? can(currentUser.role, 'settings.manage') : false;
  const canUsers = currentUser ? can(currentUser.role, 'users.manage') : false;
  const canLists = currentUser ? can(currentUser.role, 'lists.manage') : false;
  const canAudit = currentUser ? can(currentUser.role, 'audit.view') : false;

  const saveEstablishment = () => {
    if (!est.establishmentName.trim()) { toast('اسم المنشأة مطلوب', 'error'); return; }
    update((draft) => { draft.settings = { ...draft.settings, ...est }; }, { action: 'تحديث', entity: 'بيانات المنشأة', details: est.establishmentName });
    toast('تم حفظ بيانات المنشأة — ستظهر فوراً في رأس التطبيق وعلى الصفحة الرئيسية');
  };

  const onLogoFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const url = await fileToCompressedDataUrl(f);
      setEst((s) => ({ ...s, logoDataUrl: url }));
      toast('تم تحديث الشعار — احفظ التغييرات لتطبيقه');
    } catch { toast('تعذّر قراءة صورة الشعار', 'error'); }
  };

  const saveSecurity = () => {
    update((draft) => {
      draft.settings.autoLockMinutes = est.autoLockMinutes;
      draft.settings.autoPostOnPricing = est.autoPostOnPricing;
    }, { action: 'تحديث', entity: 'إعدادات الأمان', details: `قفل تلقائي بعد ${est.autoLockMinutes} دقيقة` });
    toast('تم حفظ إعدادات الأمان');
  };

  const enrollBio = async () => {
    if (!currentUser) return;
    setBioBusy(true);
    try {
      const ok = await biometricEnroll(currentUser);
      toast(ok ? 'تم تفعيل البصمة على هذا الجهاز لهذا الحساب' : 'الجهاز لا يدعم البصمة عبر WebAuthn — استخدم رمز PIN', ok ? 'success' : 'error');
      if (ok) update(() => undefined, { action: 'تفعيل البصمة', entity: 'الأمان', details: currentUser.name });
    } catch { toast('تعذّر تسجيل البصمة — تأكد من دعم الجهاز ثم حاول مجدداً', 'error'); }
    finally { setBioBusy(false); }
  };

  const changePin = () => {
    if (!currentUser) return;
    if (curPin !== currentUser.pin) { toast('رمز PIN الحالي غير صحيح', 'error'); return; }
    if (!/^\d{4}$/.test(newPin)) { toast('رمز PIN الجديد يجب أن يكون 4 أرقام', 'error'); return; }
    update((draft) => { const u = draft.users.find((x) => x.id === currentUser.id); if (u) u.pin = newPin; }, { action: 'تغيير PIN', entity: 'الأمان', details: currentUser.name });
    setCurPin(''); setNewPin('');
    toast('تم تغيير رمز PIN بنجاح');
  };

  const changePassword = () => {
    if (!currentUser || newPass.length < 6) { toast('كلمة المرور الجديدة 6 أحرف على الأقل', 'error'); return; }
    update((draft) => { const u = draft.users.find((x) => x.id === currentUser.id); if (u) u.password = newPass; }, { action: 'تغيير كلمة المرور', entity: 'الأمان', details: currentUser.name });
    setNewPass('');
    toast('تم تغيير كلمة المرور بنجاح');
  };

  /* القوائم */
  const [newListVals, setNewListVals] = useState<Record<string, string>>({});
  const listSections: { key: keyof DB['lists']; label: string; hint: string }[] = [
    { key: 'items', label: 'الأصناف', hint: 'تُستخدم في الاستلام والتغليف والصرف' },
    { key: 'sizes', label: 'الأحجام', hint: 'أحجام الفرز والعبوات' },
    { key: 'packagings', label: 'العبوات', hint: 'كرتون / كيس / جونية' },
    { key: 'sources', label: 'مصادر الصرف', hint: 'الطازج والمغلف' },
    { key: 'uoms', label: 'وحدات القياس', hint: 'الوحدة الافتراضية للكميات' },
  ];
  const usageCount = (key: keyof DB['lists'], v: string) => {
    if (key === 'items') return db.receipts.filter((r) => r.item === v).length + db.packagings.filter((p) => p.item === v).length + db.issuances.filter((i) => i.item === v).length;
    if (key === 'sizes') return db.receipts.filter((r) => r.size === v).length + db.packagings.filter((p) => p.size === v).length + db.issuances.filter((i) => i.size === v).length;
    if (key === 'packagings') return db.receipts.filter((r) => r.packaging === v).length + db.packagings.filter((p) => p.packaging === v).length + db.issuances.filter((i) => i.packaging === v).length;
    if (key === 'sources') return db.issuances.filter((i) => i.source === v).length;
    return 0;
  };
  const addToList = (key: keyof DB['lists']) => {
    const v = (newListVals[key] ?? '').trim();
    if (!v) return;
    if (db.lists[key].includes(v)) { toast('القيمة موجودة مسبقاً', 'error'); return; }
    update((draft) => { draft.lists[key].push(v); }, { action: 'إضافة لقائمة', entity: key, details: v });
    setNewListVals({ ...newListVals, [key]: '' });
    toast(`تمت إضافة «${v}» إلى القائمة`);
  };
  const removeFromList = (key: keyof DB['lists'], v: string) => {
    const used = usageCount(key, v);
    if (used > 0) { toast(`لا يمكن الحذف — القيمة مستخدمة في ${used} سند. عدّل السندات أولاً أو أبقِ القيمة.`, 'error'); return; }
    update((draft) => { draft.lists[key] = draft.lists[key].filter((x) => x !== v); }, { action: 'حذف من قائمة', entity: key, details: v });
    toast('تم حذف القيمة من القائمة');
  };

  /* الأطراف */
  const openPartyCreate = () => { setEditingParty(null); setPartyForm({ name: '', kind: 'supplier', phone: '', address: '', notes: '' }); setPartyModal(true); };
  const openPartyEdit = (p: Party) => { setEditingParty(p); setPartyForm({ name: p.name, kind: p.kind, phone: p.phone, address: p.address, notes: p.notes }); setPartyModal(true); };
  const saveParty = () => {
    if (!partyForm.name.trim()) { toast('اسم الطرف مطلوب', 'error'); return; }
    update((draft) => {
      if (editingParty) {
        draft.parties = draft.parties.map((p) => (p.id === editingParty.id ? { ...p, ...partyForm, name: partyForm.name.trim() } : p));
        const acc = draft.accounts.find((a) => a.id === editingParty.accountId);
        if (acc) acc.name = `حساب ${partyForm.name.trim()}`;
      } else {
        const isCustomer = partyForm.kind === 'customer';
        const prefix = isCustomer ? 1120 : 2100;
        const existing = draft.accounts.filter((a) => a.code.startsWith(String(prefix))).map((a) => parseInt(a.code, 10));
        const code = String(prefix + (existing.length ? Math.max(...existing) - prefix + 1 : 1));
        const accId = uid('acc');
        draft.accounts.push({ id: accId, code, name: `حساب ${partyForm.name.trim()}`, type: isCustomer ? 'asset' : 'liability', parentId: isCustomer ? 'acc_customers' : 'acc_suppliers', partyId: '' });
        const pid = uid('party');
        const acc = draft.accounts.find((a) => a.id === accId)!;
        acc.partyId = pid;
        draft.parties.push({ id: pid, kind: partyForm.kind, name: partyForm.name.trim(), phone: partyForm.phone, address: partyForm.address, notes: partyForm.notes, accountId: accId, active: true });
      }
    }, { action: editingParty ? 'تعديل' : 'إنشاء', entity: 'طرف (مورد/عميل)', entityId: editingParty?.id, details: partyForm.name });
    toast(editingParty ? 'تم تحديث بيانات الطرف' : 'تم إنشاء الطرف وحسابه الفرعي تلقائياً في دليل الحسابات');
    setPartyModal(false);
  };
  const deleteParty = () => {
    if (!partyToDelete) return;
    if (Math.abs(accountBalance(db, partyToDelete.accountId)) > 0.01 || db.journals.some((j) => j.lines.some((l) => l.accountId === partyToDelete.accountId))) {
      toast('لا يمكن حذف طرف لديه حركات أو رصيد — عطّل تفعيله بدلاً من ذلك', 'error');
      setPartyToDelete(null);
      return;
    }
    update((draft) => {
      draft.parties = draft.parties.filter((p) => p.id !== partyToDelete.id);
      draft.accounts = draft.accounts.filter((a) => a.id !== partyToDelete.accountId);
    }, { action: 'حذف', entity: 'طرف', entityId: partyToDelete.id, details: partyToDelete.name });
    toast('تم حذف الطرف وحسابه');
    setPartyToDelete(null);
  };

  /* المستخدمون */
  const openUserCreate = () => { setEditingUser(null); setUserForm({ name: '', email: '', phone: '', role: 'viewer', password: '', pin: '', active: true }); setUserModal(true); };
  const openUserEdit = (u: User) => { setEditingUser(u); setUserForm({ name: u.name, email: u.email, phone: u.phone, role: u.role, password: u.password, pin: u.pin, active: u.active }); setUserModal(true); };
  const saveUser = () => {
    if (!userForm.name.trim() || !userForm.email.trim()) { toast('الاسم والبريد مطلوبان', 'error'); return; }
    if (db.users.some((u) => u.email.toLowerCase() === userForm.email.trim().toLowerCase() && u.id !== editingUser?.id)) { toast('البريد مستخدم لحساب آخر', 'error'); return; }
    if (editingUser && editingUser.id === currentUser?.id) { userForm.role = 'admin'; userForm.active = true; }
    update((draft) => {
      if (editingUser) {
        draft.users = draft.users.map((u) => (u.id === editingUser.id ? { ...u, ...userForm, name: userForm.name.trim(), email: userForm.email.trim(), password: userForm.password || u.password, pin: userForm.pin || u.pin, lastLogin: u.lastLogin } : u));
      } else {
        draft.users.push({ id: uid('u'), name: userForm.name.trim(), email: userForm.email.trim(), phone: userForm.phone, role: userForm.role, password: userForm.password || '123456', pin: /^\d{4}$/.test(userForm.pin) ? userForm.pin : '1234', active: userForm.active });
      }
    }, { action: editingUser ? 'تعديل مستخدم' : 'إنشاء مستخدم', entity: 'مستخدم', entityId: editingUser?.id, details: `${userForm.name} — ${ROLE_NAMES[userForm.role]}` });
    toast(editingUser ? 'تم تحديث المستخدم وصلاحياته' : 'تم إنشاء الحساب — يمكنه الدخول فوراً');
    setUserModal(false);
  };
  const deleteUser = () => {
    if (!userToDelete) return;
    update((draft) => { draft.users = draft.users.filter((u) => u.id !== userToDelete.id); }, { action: 'حذف مستخدم', entity: 'مستخدم', entityId: userToDelete.id, details: userToDelete.name });
    toast('تم حذف المستخدم');
    setUserToDelete(null);
  };

  /* نسخ احتياطي */
  const exportBackup = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `النظام-المتكامل-نسخة-احتياطية-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); URL.revokeObjectURL(url);
    update(() => undefined, { action: 'نسخة احتياطية', entity: 'البيانات', details: 'تصدير JSON كامل' });
    toast('تم تنزيل النسخة الاحتياطية الكاملة (JSON)');
  };
  const importBackup = async (f: File | undefined) => {
    if (!f) return;
    try {
      const text = await f.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.receipts) || !parsed.settings) throw new Error('bad');
      replaceDB(parsed);
      toast('تم استيراد النسخة الاحتياطية واستعادة البيانات بنجاح');
    } catch { toast('ملف غير صالح — تأكد أنه نسخة احتياطية مُصدَّرة من النظام المتكامل', 'error'); }
  };

  const auditRows = db.audit.filter((a) => {
    if (auditAction !== 'all' && a.action !== auditAction) return false;
    if (!auditQ.trim()) return true;
    const q = auditQ.trim().toLowerCase();
    return `${a.userName} ${a.action} ${a.entity} ${a.details} ${a.device}`.toLowerCase().includes(q);
  });

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'establishment', label: 'المنشأة والقوائم', icon: <Building2 size={15} /> },
    { id: 'parties', label: 'الموردون والعملاء', icon: <ListChecks size={15} /> },
    { id: 'users', label: 'المستخدمون والصلاحيات', icon: <Users size={15} /> },
    { id: 'security', label: 'الأمان والجلسة', icon: <ShieldCheck size={15} /> },
    { id: 'audit', label: 'سجل الرقابة', icon: <Lock size={15} /> },
    { id: 'backup', label: 'النسخ الاحتياطي', icon: <Download size={15} /> },
  ];

  return (
    <div className="page-enter">
      <PageHeader icon={<Building2 size={24} />} title="الإعدادات والإدارة" subtitle="بيانات المنشأة والشعار، القوائم المنسدلة، الأطراف المرتبطة بالحسابات، المستخدمون، الأمان، الرقابة والنسخ الاحتياطي" />
      <div className="tabs">
        {tabs.map((t) => <button key={t.id} className={`tab-btn ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>{t.icon}{t.label}</button>)}
      </div>

      {tab === 'establishment' && (
        <div className="settings-grid anim-rise">
          <div className="card">
            <div className="card-title"><Building2 size={18} /> بيانات المنشأة الظاهرة على الصفحة الرئيسية</div>
            <div className="text-center mb-14">
              <div className="logo-preview">
                <img src={est.logoDataUrl || '/icons/icon-512.png'} alt="شعار المنشأة" />
              </div>
              <div className="flex gap-8 mt-14" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
                <button className="btn btn-ghost btn-sm" onClick={() => logoInput.current?.click()}><Camera size={15} /> رفع شعار المنشأة</button>
                <button className="btn btn-ghost btn-sm" onClick={() => { setEst({ ...est, logoDataUrl: '' }); toast('سيتم استخدام أيقونة النظام (عمار بافضل) — احفظ لتطبيق التغيير'); }}><RotateCcw size={14} /> أيقونة النظام الافتراضية</button>
              </div>
              <input ref={logoInput} type="file" accept="image/*" hidden onChange={(e) => { void onLogoFile(e.target.files?.[0]); e.target.value = ''; }} />
              <p className="small muted mt-8">يظهر هذا الشعار والاسم والوصف أعلى الصفحة الرئيسية وتتغير فوراً مع كل حفظ.</p>
            </div>
            <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <Field label="اسم المنشأة"><input className="inp" disabled={!canSettings} value={est.establishmentName} onChange={(e) => setEst({ ...est, establishmentName: e.target.value })} /></Field>
              <Field label="العنوان"><input className="inp" disabled={!canSettings} value={est.address} onChange={(e) => setEst({ ...est, address: e.target.value })} /></Field>
              <Field label="الهاتف"><input className="inp" disabled={!canSettings} value={est.phone} onChange={(e) => setEst({ ...est, phone: e.target.value })} dir="ltr" /></Field>
              <Field label="البريد الإلكتروني"><input className="inp" disabled={!canSettings} value={est.email} onChange={(e) => setEst({ ...est, email: e.target.value })} dir="ltr" /></Field>
              <div style={{ gridColumn: '1 / -1' }}>
                <Field label="وصف المنشأة"><textarea className="inp" disabled={!canSettings} value={est.description} onChange={(e) => setEst({ ...est, description: e.target.value })} rows={3} /></Field>
              </div>
            </div>
            {canSettings && <div className="form-actions"><button className="btn btn-primary" onClick={saveEstablishment}><Check size={16} /> حفظ بيانات المنشأة</button></div>}
          </div>

          <div className="list-manager">
            {listSections.map((sec) => (
              <div className="card" key={sec.key} style={{ padding: 16 }}>
                <div className="card-title" style={{ marginBottom: 4 }}><ListChecks size={17} /> {sec.label}</div>
                <p className="small muted">{sec.hint}</p>
                <div className="chip-wrap">
                  {db.lists[sec.key].map((v) => (
                    <span key={v} className="list-chip">
                      {v}
                      {canLists && <button onClick={() => removeFromList(sec.key, v)} title="حذف"><X size={13} /></button>}
                    </span>
                  ))}
                </div>
                {canLists ? (
                  <div className="add-inline mt-14">
                    <input className="inp" placeholder={`أضف ${sec.label.slice(0, -1) || 'قيمة'} جديدة…`} value={newListVals[sec.key] ?? ''} onChange={(e) => setNewListVals({ ...newListVals, [sec.key]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') addToList(sec.key); }} />
                    <button className="btn btn-primary btn-sm" onClick={() => addToList(sec.key)}><Plus size={15} /> إضافة</button>
                  </div>
                ) : <p className="small muted mt-8">إدارة القوائم بصلاحية المدير العام.</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'parties' && (
        <div className="anim-rise">
          <div className="toolbar">
            <Badge tone="gray">{db.parties.filter((p) => p.active).length} طرف مفعّل</Badge>
            <span className="spacer" />
            {can(currentUser?.role ?? 'viewer', 'parties.manage') && <button className="btn btn-primary" onClick={openPartyCreate}><Plus size={16} /> إضافة مورد / عميل</button>}
          </div>
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
              <table className="data">
                <thead><tr><th>الاسم</th><th>النوع</th><th>الهاتف / واتساب</th><th>العنوان</th><th>الحساب المرتبط</th><th>الرصيد</th><th>الحالة</th><th>إجراءات</th></tr></thead>
                <tbody>
                  {db.parties.map((p) => (
                    <tr key={p.id} style={{ opacity: p.active ? 1 : 0.55 }}>
                      <td><b>{p.name}</b>{p.notes && <span className="small muted" style={{ display: 'block' }}>{p.notes}</span>}</td>
                      <td><Badge tone={p.kind === 'supplier' ? 'amber' : p.kind === 'customer' ? 'green' : 'blue'}>{p.kind === 'supplier' ? 'مورد' : p.kind === 'customer' ? 'عميل' : 'مورد وعميل'}</Badge></td>
                      <td><span dir="ltr">{p.phone || '—'}</span></td>
                      <td>{p.address || '—'}</td>
                      <td className="small">{db.accounts.find((a) => a.id === p.accountId)?.name ?? '—'}</td>
                      <td className="num">{fmtNum(Math.round(Math.abs(accountBalance(db, p.accountId))))} {accountBalance(db, p.accountId) >= 0 ? 'مدين' : 'دائن'}</td>
                      <td><Badge tone={p.active ? 'green' : 'gray'}>{p.active ? 'مفعّل' : 'معطّل'}</Badge></td>
                      <td>
                        <div className="row-actions">
                          {can(currentUser?.role ?? 'viewer', 'parties.manage') && <button className="icon-btn" onClick={() => openPartyEdit(p)}><Pencil size={15} /></button>}
                          {can(currentUser?.role ?? 'viewer', 'parties.manage') && <button className="icon-btn red" onClick={() => setPartyToDelete(p)}><Trash2 size={15} /></button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="small muted mt-8">كل مورد/عميل جديد يُنشأ له حساب فرعي تلقائياً في دليل الحسابات (210x للموردين، 112x للعملاء) وتُرحَّل عليه فواتير الشراء/البيع من المخازن.</p>
        </div>
      )}

      {tab === 'users' && (
        <div className="anim-rise">
          {!canUsers ? (
            <div className="card"><EmptyState icon={<Lock size={30} />} title="إدارة المستخدمين للمدير العام" desc="لا تملك صلاحية إنشاء المستخدمين وتوزيع الصلاحيات. يمكنك تعديل حسابك ورمز PIN من تبويب «الأمان والجلسة»." /></div>
          ) : (
            <>
              <div className="toolbar">
                <Badge tone="gray">{db.users.length} حساب</Badge>
                <span className="small muted">صلاحيات غير محدودة العدد — لكل مستخدم دور محدد مسبقاً</span>
                <span className="spacer" />
                <button className="btn btn-primary" onClick={openUserCreate}><Plus size={16} /> مستخدم جديد</button>
              </div>
              <div className="card mb-14" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
                  <table className="data">
                    <thead><tr><th>المستخدم</th><th>البريد / الهاتف</th><th>الدور والصلاحية</th><th>آخر دخول</th><th>الحالة</th><th>إجراءات</th></tr></thead>
                    <tbody>
                      {db.users.map((u) => (
                        <tr key={u.id} style={{ opacity: u.active ? 1 : 0.55 }}>
                          <td><div className="flex items-center gap-8"><span className="avatar" style={{ width: 36, height: 36, fontSize: 14 }}>{u.name.trim()[0]}</span><b>{u.name}</b>{u.id === currentUser?.id && <Badge tone="teal">أنت</Badge>}</div></td>
                          <td><span dir="ltr">{u.email}</span><span className="small muted" style={{ display: 'block' }} dir="ltr">{u.phone}</span></td>
                          <td><Badge tone={u.role === 'admin' ? 'red' : u.role === 'accountant' ? 'blue' : u.role === 'storekeeper' ? 'teal' : u.role === 'procurement' ? 'amber' : 'gray'}>{ROLE_NAMES[u.role]}</Badge></td>
                          <td className="small">{u.lastLogin ? fmtDate(u.lastLogin.slice(0, 10)) : '—'}</td>
                          <td><Badge tone={u.active ? 'green' : 'gray'}>{u.active ? 'مفعّل' : 'معطّل'}</Badge></td>
                          <td>
                            <div className="row-actions">
                              <button className="icon-btn" onClick={() => openUserEdit(u)}><Pencil size={15} /></button>
                              {u.id !== currentUser?.id && <button className="icon-btn red" onClick={() => setUserToDelete(u)}><Trash2 size={15} /></button>}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="card">
                <div className="card-title"><ShieldCheck size={18} /> مصفوفة الصلاحيات (RBAC)</div>
                <div className="table-wrap">
                  <table className="data" style={{ minWidth: 560 }}>
                    <thead><tr><th>الدور</th><th>استلام</th><th>تغليف</th><th>صرف</th><th>تجاوز كمية</th><th>تسعير</th><th>قيود وترحيل</th><th>تقارير</th><th>حذف سندات</th><th>إعدادات</th></tr></thead>
                    <tbody>
                      {([
                        ['admin', [1, 1, 1, 1, 1, 1, 1, 1, 1]],
                        ['manager', [0, 0, 0, 1, 1, 0, 1, 0, 0]],
                        ['storekeeper', [0, 1, 1, 0, 0, 0, 0, 0, 0]],
                        ['accountant', [0, 0, 0, 0, 1, 1, 1, 0, 0]],
                        ['procurement', [1, 0, 0, 0, 1, 0, 0, 0, 0]],
                        ['viewer', [0, 0, 0, 0, 0, 0, 1, 0, 0]],
                      ] as [RoleId, number[]][]).map(([role, perms]) => (
                        <tr key={role}><td><b>{ROLE_NAMES[role]}</b></td>{perms.map((p, i) => <td key={i}>{p ? <Check size={16} style={{ color: '#059669' }} /> : <X size={15} style={{ color: '#c3d2d8' }} />}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="small muted mt-8">تُطبَّق الصلاحيات فوراً على الأزرار والشاشات: أمين المخزن لا يرى التسعير، المحاسب لا يتجاوز الرصيد، والمدير وحده يعتمد التجاوزات.</p>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'security' && currentUser && (
        <div className="settings-grid anim-rise">
          <div className="card">
            <div className="card-title"><Lock size={18} /> قفل تلقائي والترحيل الآلي</div>
            <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
              <Field label="القفل التلقائي عند الخروج للخلفية / الخمول" hint="بعد المدة المحددة يُطلب PIN أو البصمة لحماية البيانات المالية والمخزنية">
                <select className="inp" value={est.autoLockMinutes} onChange={(e) => setEst({ ...est, autoLockMinutes: Number(e.target.value) })}>
                  <option value={0}>بدون قفل تلقائي</option><option value={1}>بعد دقيقة</option><option value={3}>بعد 3 دقائق</option><option value={5}>بعد 5 دقائق</option><option value={15}>بعد 15 دقيقة</option><option value={30}>بعد 30 دقيقة</option>
                </select>
              </Field>
              <label className="check-row"><input type="checkbox" checked={est.autoPostOnPricing} onChange={(e) => setEst({ ...est, autoPostOnPricing: e.target.checked })} /> الترحيل المحاسبي الآلي فور تسعير سندات الاستلام والصرف</label>
            </div>
            <div className="form-actions"><button className="btn btn-primary" onClick={saveSecurity}><Check size={16} /> حفظ إعدادات الأمان</button></div>
            <div className="callout callout-info mt-14"><Smartphone size={16} /><span>المزامنة اللحظية مفعّلة عبر قناة البث المحلية بين تبويبات/أجهزة المتصفح (BroadcastChannel + Storage). في الإنتاج تُربط نفس واجهة البيانات بخادم سحابي (PostgreSQL + WebSockets) دون تغيير الشاشات — التفاصيل في ملف README.</span></div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="card">
              <div className="card-title"><Fingerprint size={18} /> الدخول بالبصمة (WebAuthn / BiometricPrompt)</div>
              <p className="small muted mb-14">على أجهزة أندرويد الداعمة يظهر النظام البيومتري الرسمي للجهاز. تُحفظ بيانات الاعتماد محلياً على الجهاز ولا تغادر الجهاز أبداً.</p>
              <div className="flex gap-8" style={{ flexWrap: 'wrap' }}>
                <button className="btn btn-primary" onClick={() => void enrollBio()} disabled={bioBusy || !webAuthnSupported()}>
                  <Fingerprint size={16} /> {webAuthnSupported() ? 'تفعيل البصمة لحسابي على هذا الجهاز' : 'البصمة غير مدعومة في هذا المتصفح'}
                </button>
                <Badge tone={webAuthnSupported() ? 'green' : 'amber'}>{webAuthnSupported() ? 'WebAuthn متاح' : 'WebAuthn غير متاح — PIN بديل'}</Badge>
              </div>
            </div>
            <div className="card">
              <div className="card-title"><KeyRound size={18} /> تغيير رمز PIN وكلمة المرور لحسابي</div>
              <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <Field label="PIN الحالي"><input className="inp" inputMode="numeric" maxLength={4} value={curPin} onChange={(e) => setCurPin(e.target.value.replace(/\D/g, ''))} placeholder="••••" /></Field>
                <Field label="PIN الجديد (4 أرقام)"><input className="inp" inputMode="numeric" maxLength={4} value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))} placeholder="••••" /></Field>
              </div>
              <div className="form-actions"><button className="btn btn-ghost" onClick={changePin}><KeyRound size={15} /> تغيير PIN</button></div>
              <div className="form-grid mt-14" style={{ gridTemplateColumns: '1fr' }}>
                <Field label="كلمة مرور جديدة"><input className="inp" type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="6 أحرف على الأقل" dir="ltr" /></Field>
              </div>
              <div className="form-actions"><button className="btn btn-ghost" onClick={changePassword}><Lock size={15} /> تغيير كلمة المرور</button></div>
              <p className="small muted">الجهاز الحالي: {deviceName()} — آخر مزامنة: {new Date(lastSync).toLocaleTimeString('ar-EG')}</p>
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="anim-rise">
          {!canAudit ? (
            <div className="card"><EmptyState icon={<Lock size={30} />} title="سجل الرقابة مقيد الصلاحية" desc="يُسجَّل كل إجراء (إنشاء/تعديل/حذف/ترحيل/تجاوز) باسم المستخدم والوقت والجهاز — العرض الكامل للمدير والمحاسب والمدير التنفيذي." /></div>
          ) : (
            <>
              <div className="toolbar">
                <input className="inp" style={{ maxWidth: 320 }} placeholder="بحث بالمستخدم أو التفاصيل أو الجهاز…" value={auditQ} onChange={(e) => setAuditQ(e.target.value)} />
                <select className="inp filter-select" value={auditAction} onChange={(e) => setAuditAction(e.target.value)}>
                  <option value="all">كل الإجراءات</option>
                  {Array.from(new Set(db.audit.map((a) => a.action))).map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
                <span className="spacer" />
                <button className="btn btn-ghost btn-sm" onClick={() => exportExcel('سجل الرقابة', ['التوقيت', 'المستخدم', 'الإجراء', 'الكيان', 'التفاصيل', 'الجهاز'], auditRows.map((a) => [a.ts, a.userName, a.action, a.entity, a.details, a.device]))}><FileSpreadsheet size={15} /> تصدير السجل</button>
                <Badge tone="gray">{auditRows.length} إجراء</Badge>
              </div>
              <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
                  <table className="data">
                    <thead><tr><th>التوقيت</th><th>المستخدم</th><th>الإجراء</th><th>الكيان</th><th>التفاصيل</th><th>الجهاز</th></tr></thead>
                    <tbody>
                      {auditRows.map((a) => (
                        <tr key={a.id}>
                          <td className="small">{new Date(a.ts).toLocaleString('ar-EG')}</td>
                          <td><b>{a.userName}</b></td>
                          <td><Badge tone={a.action.includes('حذف') ? 'red' : a.action.includes('ترحيل') ? 'blue' : a.action.includes('دخول') || a.action.includes('قفل') ? 'teal' : 'gray'}>{a.action}</Badge></td>
                          <td>{a.entity}</td>
                          <td className="small">{a.details || '—'}</td>
                          <td className="small muted">{a.device}</td>
                        </tr>
                      ))}
                      {auditRows.length === 0 && <tr><td colSpan={6} className="text-center muted small" style={{ padding: 26 }}>لا إجراءات مطابقة</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'backup' && (
        <div className="settings-grid anim-rise">
          <div className="card">
            <div className="card-title"><Download size={18} /> نسخة احتياطية كاملة (JSON)</div>
            <p className="small muted mb-14">تصدير كل البيانات: المخازن، المحاسبة، المستخدمون، سجل الرقابة، الإعدادات والعملات — لاستعادتها على أي جهاز.</p>
            <div className="flex gap-8" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={exportBackup}><Download size={16} /> تنزيل النسخة الاحتياطية</button>
              <button className="btn btn-ghost" onClick={() => importRef.current?.click()}><Upload size={16} /> استيراد نسخة احتياطية</button>
              <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(e) => { void importBackup(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            <p className="small muted mt-14">حجم البيانات الحالية تقريباً: {fmtNum(Math.round(JSON.stringify(db).length / 1024))} كيلوبايت — آخر مزامنة: {new Date(lastSync).toLocaleTimeString('ar-EG')}</p>
          </div>
          <div className="card">
            <div className="card-title"><RotateCcw size={18} /> إعادة تعيين البيانات التجريبية</div>
            <p className="small muted mb-14">يستبدل جميع البيانات الحالية بالبيانات التجريبية الافتراضية (مفيدة للتدريب والعرض). صدّر نسختك الاحتياطية أولاً إن أردت الاحتفاظ بها.</p>
            <button className="btn btn-danger" onClick={() => { if (window.confirm('سيتم مسح البيانات الحالية واستبدالها بالبيانات التجريبية. متابعة؟')) resetDemo(); }}><RotateCcw size={16} /> إعادة تعيين للبيانات التجريبية</button>
          </div>
        </div>
      )}

      {/* مودال طرف */}
      <Modal open={partyModal} title={editingParty ? 'تعديل طرف' : 'إضافة مورد / عميل جديد'} subtitle="يُنشأ حساب فرعي مرتبط تلقائياً في دليل الحسابات" onClose={() => setPartyModal(false)}>
        <div className="form-grid">
          <Field label="الاسم"><input className="inp" value={partyForm.name} onChange={(e) => setPartyForm({ ...partyForm, name: e.target.value })} /></Field>
          <Field label="النوع">
            <select className="inp" value={partyForm.kind} onChange={(e) => setPartyForm({ ...partyForm, kind: e.target.value as Party['kind'] })}>
              <option value="supplier">مورد</option><option value="customer">عميل</option><option value="both">مورد وعميل</option>
            </select>
          </Field>
          <Field label="الهاتف / واتساب"><input className="inp" value={partyForm.phone} onChange={(e) => setPartyForm({ ...partyForm, phone: e.target.value })} placeholder="9677xxxxxxx" dir="ltr" /></Field>
          <Field label="العنوان"><input className="inp" value={partyForm.address} onChange={(e) => setPartyForm({ ...partyForm, address: e.target.value })} /></Field>
          <div style={{ gridColumn: '1 / -1' }}><Field label="ملاحظات"><input className="inp" value={partyForm.notes} onChange={(e) => setPartyForm({ ...partyForm, notes: e.target.value })} /></Field></div>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={saveParty}><Check size={16} /> حفظ الطرف</button>
          <button className="btn btn-ghost" onClick={() => setPartyModal(false)}>إلغاء</button>
        </div>
      </Modal>
      <ConfirmDialog open={!!partyToDelete} title="حذف طرف" message={`حذف «${partyToDelete?.name}» وحسابه الفرعي نهائياً؟`} onCancel={() => setPartyToDelete(null)} onConfirm={deleteParty} />

      {/* مودال مستخدم */}
      <Modal open={userModal} title={editingUser ? 'تعديل مستخدم وصلاحياته' : 'إنشاء مستخدم جديد'} subtitle="لا حد لعدد الحسابات — وزّع الأدوار بدقة" onClose={() => setUserModal(false)} wide>
        <div className="form-grid">
          <Field label="الاسم الكامل"><input className="inp" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} /></Field>
          <Field label="البريد الإلكتروني (اسم الدخول)"><input className="inp" dir="ltr" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} placeholder="name@integrated.system" /></Field>
          <Field label="رقم الهاتف"><input className="inp" dir="ltr" value={userForm.phone} onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })} /></Field>
          <Field label="الدور / الصلاحية">
            <select className="inp" value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as RoleId })}>
              {(Object.keys(ROLE_NAMES) as RoleId[]).map((r) => <option key={r} value={r}>{ROLE_NAMES[r]}</option>)}
            </select>
          </Field>
          <Field label="كلمة المرور"><input className="inp" type="password" dir="ltr" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder={editingUser ? 'اتركها دون تغيير' : '6 أحرف على الأقل'} /></Field>
          <Field label="رمز PIN للدخول السريع (4 أرقام)"><input className="inp" inputMode="numeric" maxLength={4} dir="ltr" value={userForm.pin} onChange={(e) => setUserForm({ ...userForm, pin: e.target.value.replace(/\D/g, '') })} placeholder="1234" /></Field>
          <label className="check-row"><input type="checkbox" checked={userForm.active} onChange={(e) => setUserForm({ ...userForm, active: e.target.checked })} /> حساب مفعّل (يمكنه الدخول)</label>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={saveUser}><Check size={16} /> حفظ المستخدم</button>
          <button className="btn btn-ghost" onClick={() => setUserModal(false)}>إلغاء</button>
        </div>
      </Modal>
      <ConfirmDialog open={!!userToDelete} title="حذف مستخدم" message={`حذف حساب «${userToDelete?.name}» نهائياً؟ لن يتمكن من الدخول بعد الآن.`} onCancel={() => setUserToDelete(null)} onConfirm={deleteUser} />
    </div>
  );
}

export { fmtDateShort };
