import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Building2, Camera, Check, CloudOff, CloudUpload, Download, FileSpreadsheet, Fingerprint, KeyRound,
  ListChecks, Lock, Pencil, Plus, RefreshCw, RotateCcw, ShieldCheck, Smartphone, Trash2, Upload, Users, Warehouse, Wifi, WifiOff, X,
} from 'lucide-react';
import { useStore } from '../store';
import {
  accountBalance, activeWarehouses, can, checkDBIntegrity, deviceName, exportExcel, fileToCompressedDataUrl, fmtDate,
  fmtDateShort, fmtNum, integritySummary, ROLE_NAMES, summaryRows, uid, warehouseName,
} from '../lib';
import { Badge, ComboSelect, ConfirmDialog, EmptyState, Field, Modal, PageHeader } from '../ui';
import { biometricEnroll, webAuthnSupported } from './Auth';
import type { DB, Party, RoleId, RouteParam, ScreenId, User } from '../types';

type Tab = 'establishment' | 'parties' | 'branches' | 'users' | 'security' | 'audit' | 'backup';

export default function SettingsScreen({ routeParam, navigate }: { routeParam?: RouteParam; navigate?: (s: ScreenId, p?: RouteParam) => void }) {
  const { db, update, toast, currentUser, replaceDB, importBackup, recovered, resetDemo, lastSync,
    online, pending, pendingSizeKB, syncing, lastQueuePush, cloudUrl, syncNow, discardPending } = useStore();
  const [tab, setTab] = useState<Tab>((routeParam?.settingsTab as Tab) || 'establishment');
  useEffect(() => { if (routeParam?.settingsTab) setTab(routeParam.settingsTab as Tab); }, [routeParam?.settingsTab]);

  const [est, setEst] = useState({ ...db.settings });
  useEffect(() => { setEst({ ...db.settings }); }, [db.settings.establishmentName, db.settings.description, db.settings.logoDataUrl, db.settings.phone, db.settings.email, db.settings.address]);
  const logoInput = useRef<HTMLInputElement>(null);

  const [health, setHealth] = useState<{ checkedAt: string; errors: string[]; warns: string[] } | null>(null);
  const [importReport, setImportReport] = useState<{ ok: boolean; message: string; warnings?: string[]; mode?: string } | null>(null);
  const [auditQ, setAuditQ] = useState('');
  const [auditAction, setAuditAction] = useState('all');
  const importRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);

  // نموذج طرف
  const [partyModal, setPartyModal] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [partyForm, setPartyForm] = useState({ name: '', kind: 'supplier' as Party['kind'], phone: '', address: '', notes: '' });
  const [partyToDelete, setPartyToDelete] = useState<Party | null>(null);

  // نموذج مستخدم
  const [userModal, setUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [userForm, setUserForm] = useState({ name: '', email: '', phone: '', role: 'viewer' as RoleId, password: '', pin: '', active: true, warehouseId: '' });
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

  /* الفروع والمخازن */
  const [branchModal, setBranchModal] = useState(false);
  const [editingBranch, setEditingBranch] = useState<DB['branches'][0] | null>(null);
  const [branchForm, setBranchForm] = useState({ name: '', code: '', address: '', phone: '', active: true });
  const [branchToDelete, setBranchToDelete] = useState<DB['branches'][0] | null>(null);
  const [whModal, setWhModal] = useState(false);
  const [editingWh, setEditingWh] = useState<DB['warehouses'][0] | null>(null);
  const [whForm, setWhForm] = useState({ name: '', code: '', branchId: '', location: '', active: true });
  const [whToDelete, setWhToDelete] = useState<DB['warehouses'][0] | null>(null);

  const saveBranch = () => {
    if (!branchForm.name.trim() || !branchForm.code.trim()) { toast('اسم الفرع ورمزه مطلوبان', 'error'); return; }
    if (db.branches.some((b) => b.code.toLowerCase() === branchForm.code.trim().toLowerCase() && b.id !== editingBranch?.id)) { toast('رمز الفرع مستخدم مسبقاً', 'error'); return; }
    update((draft) => {
      if (editingBranch) draft.branches = draft.branches.map((b) => (b.id === editingBranch.id ? { ...b, ...branchForm, name: branchForm.name.trim(), code: branchForm.code.trim() } : b));
      else draft.branches.push({ id: uid('br'), ...branchForm, name: branchForm.name.trim(), code: branchForm.code.trim(), isMain: draft.branches.length === 0 });
    }, { action: editingBranch ? 'تعديل فرع' : 'إنشاء فرع', entity: 'فرع', entityId: editingBranch?.id, details: branchForm.name });
    toast(editingBranch ? 'تم تحديث الفرع' : 'تم إنشاء الفرع — أضف مخازنه الآن');
    setBranchModal(false);
  };
  const deleteBranch = () => {
    if (!branchToDelete) return;
    if (db.warehouses.some((w) => w.branchId === branchToDelete.id)) { toast('لا يمكن حذف فرع لديه مخازن — عطّل تفعيله أو انقل مخازنه أولاً', 'error'); setBranchToDelete(null); return; }
    update((draft) => { draft.branches = draft.branches.filter((b) => b.id !== branchToDelete.id); }, { action: 'حذف فرع', entity: 'فرع', entityId: branchToDelete.id, details: branchToDelete.name });
    toast('تم حذف الفرع');
    setBranchToDelete(null);
  };
  const saveWarehouse = () => {
    if (!whForm.name.trim() || !whForm.code.trim() || !whForm.branchId) { toast('اسم المخزن ورمزه وفرعه مطلوبة', 'error'); return; }
    if (db.warehouses.some((w) => w.code.toLowerCase() === whForm.code.trim().toLowerCase() && w.id !== editingWh?.id)) { toast('رمز المخزن مستخدم مسبقاً', 'error'); return; }
    update((draft) => {
      if (editingWh) draft.warehouses = draft.warehouses.map((w) => (w.id === editingWh.id ? { ...w, ...whForm, name: whForm.name.trim(), code: whForm.code.trim() } : w));
      else draft.warehouses.push({ id: uid('wh'), ...whForm, name: whForm.name.trim(), code: whForm.code.trim() });
    }, { action: editingWh ? 'تعديل مخزن' : 'إنشاء مخزن', entity: 'مخزن', entityId: editingWh?.id, details: whForm.name });
    toast(editingWh ? 'تم تحديث المخزن' : 'تم إنشاء المخزن — سيظهر فوراً في كل سندات الاستلام والتغليف والصرف والتحويلات');
    setWhModal(false);
  };
  const whInUse = (id: string) =>
    db.receipts.some((r) => r.warehouseId === id) || db.packagings.some((x) => x.warehouseId === id) ||
    db.issuances.some((x) => x.warehouseId === id) || db.transfers.some((t) => t.fromWarehouseId === id || t.toWarehouseId === id) ||
    db.stockCounts.some((c) => c.warehouseId === id) || db.minStocks.some((m) => m.warehouseId === id);
  const deleteWarehouse = () => {
    if (!whToDelete) return;
    if (whInUse(whToDelete.id)) { toast('هذا المخزن مستخدم في سندات وحركات — لا يمكن حذفه، عطّل تفعيله بدلاً من ذلك', 'error'); setWhToDelete(null); return; }
    update((draft) => { draft.warehouses = draft.warehouses.filter((w) => w.id !== whToDelete.id); }, { action: 'حذف مخزن', entity: 'مخزن', entityId: whToDelete.id, details: whToDelete.name });
    toast('تم حذف المخزن');
    setWhToDelete(null);
  };
  const setMainWarehouse = (id: string) => {
    update((draft) => { draft.settings.mainWarehouseId = id; }, { action: 'تعيين مخزن رئيسي افتراضي', entity: 'مخزن', entityId: id, details: warehouseName(db, id) });
    toast('أصبح هذا المخزن هو الافتراضي في السندات الجديدة');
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
  const openUserCreate = () => { setEditingUser(null); setUserForm({ name: '', email: '', phone: '', role: 'viewer', password: '', pin: '', active: true, warehouseId: '' }); setUserModal(true); };
  const openUserEdit = (u: User) => { setEditingUser(u); setUserForm({ name: u.name, email: u.email, phone: u.phone, role: u.role, password: u.password, pin: u.pin, active: u.active, warehouseId: u.warehouseId ?? '' }); setUserModal(true); };
  const saveUser = () => {
    if (!userForm.name.trim() || !userForm.email.trim()) { toast('الاسم والبريد مطلوبان', 'error'); return; }
    if (db.users.some((u) => u.email.toLowerCase() === userForm.email.trim().toLowerCase() && u.id !== editingUser?.id)) { toast('البريد مستخدم لحساب آخر', 'error'); return; }
    if (editingUser && editingUser.id === currentUser?.id) { userForm.role = 'admin'; userForm.active = true; }
    update((draft) => {
      if (editingUser) {
        draft.users = draft.users.map((u) => (u.id === editingUser.id ? { ...u, ...userForm, name: userForm.name.trim(), email: userForm.email.trim(), password: userForm.password || u.password, pin: userForm.pin || u.pin, lastLogin: u.lastLogin } : u));
      } else {
        draft.users.push({ id: uid('u'), name: userForm.name.trim(), email: userForm.email.trim(), phone: userForm.phone, role: userForm.role, password: userForm.password || '123456', pin: /^\d{4}$/.test(userForm.pin) ? userForm.pin : '1234', active: userForm.active, warehouseId: userForm.warehouseId || undefined });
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
  const runImport = async (f: File | undefined, mode: 'merge' | 'replace') => {
    if (!f) return;
    if (/\.(xlsx|xls|csv)$/i.test(f.name)) {
      toast('هذا ملف إكسل — استخدم شاشة «استيراد من إكسل» بدلاً من النسخة الاحتياطية', 'error');
      setImportReport({ ok: false, mode: 'ملف إكسل', message: 'ملفات Excel تُستورد من شاشة «استيراد من إكسل» (البيانات → استيراد من إكسل) لأنها تحتاج معاينة وربط أعمدة قبل الحفظ.' });
      return;
    }
    try {
      const text = await f.text();
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { toast('الملف ليس JSON صالحاً — تأكد أنه نسخة احتياطية مُصدَّرة من النظام المتكامل', 'error'); return; }
      const res = importBackup(parsed, mode);
      setImportReport({ ok: res.ok, message: res.message, warnings: res.warnings, mode: mode === 'merge' ? 'دمج آمن' : 'استبدال كامل' });
      toast(res.ok ? (mode === 'merge' ? `تم دمج النسخة الاحتياطية — ${res.added.length ? res.added.join('، ') : 'لا بيانات جديدة'}` : 'تم استبدال البيانات بالنسخة الاحتياطية') : res.message, res.ok ? 'success' : 'error');
      if (res.ok) setHealth(null);
    } catch { toast('تعذّر قراءة الملف — تأكد أنه ملف نسخة احتياطية سليم', 'error'); }
  };
  const pickImport = (f: File | undefined, mode: 'merge' | 'replace') => {
    if (!f) return;
    if (mode === 'replace' && !window.confirm('سيتم استبدال جميع البيانات الحالية بالكامل بمحتوى الملف. هل صدّرت نسخة احتياطية أولاً؟ متابعة؟')) return;
    void runImport(f, mode);
  };
  const runHealthCheck = () => {
    const sum = integritySummary(checkDBIntegrity(db));
    setHealth({ checkedAt: new Date().toISOString(), errors: sum.errors.map((i) => i.message), warns: sum.warns.map((i) => i.message) });
    update(() => undefined, { action: 'فحص سلامة البيانات', entity: 'البيانات', details: `${sum.errors.length} خطأ / ${sum.warns.length} تنبيه` });
    toast(sum.ok ? `الفحص سليم — ${sum.warns.length} تنبيه بسيط` : `تم رصد ${sum.errors.length} خطأ في البيانات`, sum.ok ? 'success' : 'error');
  };
  const downloadRecovered = () => {
    if (!recovered?.brokenRaw) return;
    const blob = new Blob([recovered.brokenRaw], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `بيانات-مستعادة-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); URL.revokeObjectURL(url);
    toast('تم تنزيل نسخة من البيانات التالفة قبل الاستعادة');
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
    { id: 'branches', label: 'الفروع والمخازن', icon: <Warehouse size={15} /> },
    { id: 'users', label: 'المستخدمون والصلاحيات', icon: <Users size={15} /> },
    { id: 'security', label: 'الأمان والجلسة', icon: <ShieldCheck size={15} /> },
    { id: 'audit', label: 'سجل الرقابة', icon: <Lock size={15} /> },
    { id: 'backup', label: 'النسخ الاحتياطي', icon: <Download size={15} /> },
  ];

  const whStockTotals = new Map<string, number>();
  for (const r of summaryRows(db)) whStockTotals.set(r.warehouseId, (whStockTotals.get(r.warehouseId) ?? 0) + r.totalRemaining);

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
                <img src={est.logoDataUrl || 'icons/icon-512.png'} alt="شعار المنشأة" />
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
                          <td><Badge tone={u.role === 'admin' ? 'red' : u.role === 'accountant' ? 'blue' : u.role === 'storekeeper' ? 'teal' : u.role === 'procurement' ? 'amber' : 'gray'}>{ROLE_NAMES[u.role]}</Badge><span className="small muted" style={{ display: 'block' }}>{u.warehouseId ? warehouseName(db, u.warehouseId) : 'كل المخازن'}</span></td>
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

      {tab === 'branches' && (
        <div className="anim-rise">
          <div className="toolbar">
            <Badge tone="gray">{db.branches.length} فرع</Badge>
            <Badge tone="teal">{db.warehouses.filter((w) => w.active).length} مخزن مفعّل</Badge>
            <span className="small muted">كل سند استلام/تغليف/صرف وتجويل وجرد يُسجَّل على مخزن محدد — وسياق الترويسة العلوية يفلتر الشاشات حسب المخزن الحالي</span>
            <span className="spacer" />
            {canSettings && (
              <>
                <button className="btn btn-ghost" onClick={() => { setEditingBranch(null); setBranchForm({ name: '', code: '', address: '', phone: '', active: true }); setBranchModal(true); }}><Plus size={15} /> فرع جديد</button>
                <button className="btn btn-primary" onClick={() => { setEditingWh(null); setWhForm({ name: '', code: '', branchId: db.branches[0]?.id ?? '', location: '', active: true }); setWhModal(true); }}><Plus size={15} /> مخزن جديد</button>
              </>
            )}
          </div>
          <div className="settings-grid" style={{ gridTemplateColumns: '1fr 1.4fr' }}>
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div className="card-title" style={{ padding: '16px 18px 0' }}><Building2 size={18} /> الفروع</div>
              <div className="table-wrap" style={{ border: 'none' }}>
                <table className="data" style={{ minWidth: 0 }}>
                  <thead><tr><th>الفرع</th><th>المخازن</th><th>الحالة</th><th /></tr></thead>
                  <tbody>
                    {db.branches.map((b) => (
                      <tr key={b.id} style={{ opacity: b.active ? 1 : 0.55 }}>
                        <td><b>{b.name}</b>{b.isMain && <Badge tone="gold">رئيسي</Badge>}<span className="small muted" style={{ display: 'block' }}>{b.code} · {b.address}</span></td>
                        <td className="num">{db.warehouses.filter((w) => w.branchId === b.id).length}</td>
                        <td><Badge tone={b.active ? 'green' : 'gray'}>{b.active ? 'مفعّل' : 'معطّل'}</Badge></td>
                        <td>
                          {canSettings && (
                            <div className="row-actions">
                              <button className="icon-btn" onClick={() => { setEditingBranch(b); setBranchForm({ name: b.name, code: b.code, address: b.address, phone: b.phone, active: b.active }); setBranchModal(true); }}><Pencil size={14} /></button>
                              <button className="icon-btn red" onClick={() => setBranchToDelete(b)}><Trash2 size={14} /></button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div className="card-title" style={{ padding: '16px 18px 0' }}><Warehouse size={18} /> المخازن والثلاجات</div>
              <div className="table-wrap" style={{ border: 'none' }}>
                <table className="data" style={{ minWidth: 0 }}>
                  <thead><tr><th>المخزن</th><th>الفرع</th><th>رصيد حالي (كغ)</th><th>الحالة</th><th /></tr></thead>
                  <tbody>
                    {db.warehouses.map((w) => (
                      <tr key={w.id} style={{ opacity: w.active ? 1 : 0.55 }}>
                        <td><b>{w.name}</b>{db.settings.mainWarehouseId === w.id && <Badge tone="gold">افتراضي</Badge>}<span className="small muted" style={{ display: 'block' }}>{w.code} · {w.location || '—'}</span></td>
                        <td className="small">{db.branches.find((b) => b.id === w.branchId)?.name ?? '—'}</td>
                        <td className="num">{fmtNum(Math.round(whStockTotals.get(w.id) ?? 0))}</td>
                        <td><Badge tone={w.active ? 'green' : 'gray'}>{w.active ? 'مفعّل' : 'معطّل'}</Badge></td>
                        <td>
                          {canSettings && (
                            <div className="row-actions">
                              {db.settings.mainWarehouseId !== w.id && <button className="btn btn-ghost btn-sm" onClick={() => setMainWarehouse(w.id)}>جعله افتراضياً</button>}
                              <button className="icon-btn" onClick={() => { setEditingWh(w); setWhForm({ name: w.name, code: w.code, branchId: w.branchId, location: w.location, active: w.active }); setWhModal(true); }}><Pencil size={14} /></button>
                              <button className="icon-btn red" onClick={() => setWhToDelete(w)}><Trash2 size={14} /></button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <p className="small muted mt-8">المخزن الافتراضي يُقترح في كل سند جديد. التحويل بين المخازن من شاشة «التحويلات المخزنية»، وأرصدة كل مخزن تظهر منفصلة في الخلاصة والجرد.</p>
        </div>
      )}

      {tab === 'backup' && (
        <div className="anim-rise">
          {recovered && (
            <div className={`callout ${recovered.status === 'reset' ? 'callout-danger' : 'callout-warn'}`} style={{ alignItems: 'flex-start' }}>
              <AlertTriangle size={18} />
              <span style={{ flex: 1 }}>
                <b>{recovered.status === 'reset' ? 'أُعيدت تهيئة البيانات تلقائياً عند التشغيل:' : 'أُصلحت البيانات تلقائياً عند التشغيل:'}</b> {recovered.reason}
                <br /><span className="small">
                  {recovered.status === 'reset'
                    ? 'استُبدلت قاعدة البيانات المحلية ببيانات تجريبية سليمة لأن النسخة المخزنة كانت تالفة. يمكنك تنزيل النسخة التالفة للاطلاع عليها أو استيرادها بعد الإصلاح.'
                    : 'أُصلحت الحقول الناقصة/التالفة تلقائياً مع الحفاظ على بقية البيانات. يُنصح بتنزيل نسخة احتياطية الآن.'}
                </span>
                {recovered.brokenRaw && <div className="mt-8"><button className="btn btn-ghost btn-sm" onClick={downloadRecovered}><Download size={14} /> تنزيل النسخة المسترجعة (قبل الإصلاح)</button></div>}
              </span>
            </div>
          )}
          <div className="settings-grid">
            <div className="card">
              <div className="card-title"><Download size={18} /> نسخة احتياطية كاملة (JSON)</div>
              <p className="small muted mb-14">تصدير كل البيانات: المخازن، المحاسبة، المستخدمون، سجل الرقابة، الإعدادات والعملات — لاستعادتها على أي جهاز.</p>
              <div className="flex gap-8" style={{ flexWrap: 'wrap' }}>
                <button className="btn btn-primary" onClick={exportBackup}><Download size={16} /> تنزيل النسخة الاحتياطية</button>
                <button className="btn btn-gold" onClick={() => importRef.current?.click()}><Upload size={16} /> استيراد بدمج آمن</button>
                <button className="btn btn-ghost" onClick={() => replaceRef.current?.click()}><Upload size={16} /> استبدال كامل</button>
                <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(e) => { pickImport(e.target.files?.[0], 'merge'); e.target.value = ''; }} />
                <input ref={replaceRef} type="file" accept="application/json,.json" hidden onChange={(e) => { pickImport(e.target.files?.[0], 'replace'); e.target.value = ''; }} />
              </div>
              {importReport && (
                <div className={`callout ${importReport.ok ? 'callout-ok' : 'callout-danger'} mt-14`} style={{ alignItems: 'flex-start' }}>
                  {importReport.ok ? <Check size={17} /> : <AlertTriangle size={17} />}
                  <span style={{ flex: 1 }}>
                    <b>{importReport.mode}:</b> {importReport.message}
                    {importReport.warnings && importReport.warnings.length > 0 && (
                      <span className="small" style={{ display: 'block', marginTop: 6 }}>تنبيهات الفحص: {importReport.warnings.join(' · ')}</span>
                    )}
                  </span>
                  <button className="icon-btn" onClick={() => setImportReport(null)} aria-label="إخفاء"><X size={14} /></button>
                </div>
              )}
              <p className="small muted mt-14">حجم البيانات الحالية تقريباً: {fmtNum(Math.round(JSON.stringify(db).length / 1024))} كيلوبايت — آخر مزامنة: {new Date(lastSync).toLocaleTimeString('ar-EG')}</p>
              <p className="small muted mt-8">الدمج الآمن يضيف السجلات الجديدة فقط ويعتمد المعرّفات وعدم تكرار أرقام السندات، ولا يضيف مستخدمين من ملفات خارجية (تُضاف يدوياً بصلاحية المدير العام).</p>
              <div className="flex gap-8 mt-14" style={{ flexWrap: 'wrap' }}>
                <button className="btn btn-ghost btn-sm" onClick={() => navigate?.('import')}>
                  <FileSpreadsheet size={14} /> استيراد سندات من ملف إكسل
                </button>
              </div>
            </div>
            <div className="list-manager">
              <div className="card">
                <div className="card-title">{online ? <Wifi size={18} /> : <WifiOff size={18} />} حالة المزامنة ووضع عدم الاتصال</div>
                <div className="sync-grid mb-14">
                  <div className="sync-mini">
                    <b style={{ color: online ? '#047857' : '#b45309' }}>{online ? 'متصل' : 'دون اتصال'}</b>
                    <span>حالة الشبكة الحالية</span>
                  </div>
                  <div className="sync-mini">
                    <b>{pending?.count ?? 0}</b>
                    <span>تعديل بانتظار المزامنة</span>
                  </div>
                  <div className="sync-mini">
                    <b>{pendingSizeKB ? `≈ ${fmtNum(pendingSizeKB)} ك.ب` : '—'}</b>
                    <span>حجم الحزمة المعلّقة</span>
                  </div>
                  <div className="sync-mini">
                    <b>{cloudUrl ? 'مربوط' : 'محلي فقط'}</b>
                    <span>الخادم السحابي (VITE_SYNC_URL)</span>
                  </div>
                </div>
                {pending && pending.count > 0 && (
                  <div className="callout callout-warn" style={{ alignItems: 'flex-start' }}>
                    <CloudUpload size={17} />
                    <span style={{ flex: 1 }}>
                      <b>{pending.count} عملية محفوظة محلياً</b> من {new Date(pending.firstTs).toLocaleString('ar-EG')} حتى {new Date(pending.lastTs).toLocaleString('ar-EG')} على جهاز «{pending.device}».
                      <span className="small" style={{ display: 'block', marginTop: 4 }}>
                        {online
                          ? (cloudUrl ? 'الاتصال متاح — اضغط «مزامنة الآن» لرفع الحزمة.' : 'الاتصال متاح لكن الخادم السحابي غير مربوط بعد؛ البيانات محفوظة على هذا الجهاز ولن تُرفع حتى يُضبط VITE_SYNC_URL. صدّر نسخة احتياطية للاحتفاظ بها.')
                          : 'بانتظار عودة الشبكة — ستُرفع الحزمة تلقائياً بمجرد الاتصال.'}
                      </span>
                      <div className="flex gap-8 mt-8" style={{ flexWrap: 'wrap' }}>
                        <button className="btn btn-primary btn-sm" onClick={() => void syncNow().then((r) => toast(r.message, r.ok ? 'success' : 'error'))} disabled={syncing}>
                          {syncing ? <RefreshCw size={14} className="spin" /> : <CloudUpload size={14} />} مزامنة الآن
                        </button>
                        <button className="btn btn-ghost btn-sm" onClick={exportBackup}><Download size={14} /> تنزيل الحزمة كنسخة احتياطية</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => { if (window.confirm('حذف قائمة الانتظار؟ لن تُفقد البيانات الحالية لكن سيُلغى تسجيل ما ينتظر الرفع.')) { discardPending(); toast('تم مسح قائمة الانتظار'); } }}><Trash2 size={14} /> مسح القائمة</button>
                      </div>
                    </span>
                  </div>
                )}
                {lastQueuePush && (
                  <div className={`callout ${lastQueuePush.ok ? 'callout-ok' : 'callout-warn'} mb-14`}>
                    {lastQueuePush.ok ? <Check size={16} /> : <CloudOff size={16} />}
                    <span>آخر محاولة مزامنة ({new Date(lastQueuePush.at).toLocaleTimeString('ar-EG')}): {lastQueuePush.message}</span>
                  </div>
                )}
                <p className="small muted">يعمل التطبيق كاملاً دون إنترنت: كل العمليات تُحفظ على الجهاز وتُسجَّل في قائمة الانتظار، وعند عودة الشبكة تُرفع تلقائياً إلى الخادم السحابي إن كان مربوطاً (متغير البيئة <span dir="ltr">VITE_SYNC_URL</span>).</p>
              </div>
              <div className="card">
                <div className="card-title"><ShieldCheck size={18} /> فحص سلامة البيانات</div>
                <p className="small muted mb-14">يفحص اتساق قاعدة البيانات: توازن القيود، سلامة مراجع السندات، تكرار أرقام السندات، الحسابات المستخدمة، والكميات المنطقية.</p>
                <button className="btn btn-primary" onClick={runHealthCheck}><ShieldCheck size={16} /> فحص الآن</button>
                {health && (
                  <div className={`callout ${health.errors.length ? 'callout-danger' : health.warns.length ? 'callout-warn' : 'callout-ok'} mt-14`} style={{ alignItems: 'flex-start' }}>
                    <span style={{ flex: 1 }}>
                      <b>{health.errors.length ? `${health.errors.length} خطأ بحاجة لمراجعة` : 'لا أخطاء بنيوية'}{health.warns.length ? ` · ${health.warns.length} تنبيه` : ''}</b>
                      {health.errors.slice(0, 5).map((m, i) => <span key={`e${i}`} className="small" style={{ display: 'block', marginTop: 4 }}>• {m}</span>)}
                      {health.warns.slice(0, 5).map((m, i) => <span key={`w${i}`} className="small muted" style={{ display: 'block', marginTop: 4 }}>• {m}</span>)}
                      <span className="small muted" style={{ display: 'block', marginTop: 6 }}>تم الفحص: {new Date(health.checkedAt).toLocaleString('ar-EG')}</span>
                    </span>
                  </div>
                )}
              </div>
              <div className="card">
                <div className="card-title"><RotateCcw size={18} /> إعادة تعيين البيانات التجريبية</div>
                <p className="small muted mb-14">يستبدل جميع البيانات الحالية بالبيانات التجريبية الافتراضية (مفيدة للتدريب والعرض). صدّر نسختك الاحتياطية أولاً إن أردت الاحتفاظ بها.</p>
                <button className="btn btn-danger" onClick={() => { if (window.confirm('سيتم مسح البيانات الحالية واستبدالها بالبيانات التجريبية. متابعة؟')) resetDemo(); }}><RotateCcw size={16} /> إعادة تعيين للبيانات التجريبية</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* مودال فرع */}
      <Modal open={branchModal} title={editingBranch ? 'تعديل فرع' : 'إنشاء فرع جديد'} onClose={() => setBranchModal(false)}>
        <div className="form-grid">
          <Field label="اسم الفرع"><input className="inp" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} placeholder="مثال: فرع عدن" /></Field>
          <Field label="رمز الفرع"><input className="inp" dir="ltr" value={branchForm.code} onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value })} placeholder="ADE" /></Field>
          <Field label="العنوان"><input className="inp" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} /></Field>
          <Field label="الهاتف"><input className="inp" dir="ltr" value={branchForm.phone} onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })} /></Field>
          <label className="check-row"><input type="checkbox" checked={branchForm.active} onChange={(e) => setBranchForm({ ...branchForm, active: e.target.checked })} /> فرع مفعّل</label>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={saveBranch}><Check size={16} /> حفظ الفرع</button>
          <button className="btn btn-ghost" onClick={() => setBranchModal(false)}>إلغاء</button>
        </div>
      </Modal>
      <ConfirmDialog open={!!branchToDelete} title="حذف فرع" message={`حذف الفرع «${branchToDelete?.name}»؟`} onCancel={() => setBranchToDelete(null)} onConfirm={deleteBranch} />

      {/* مودال مخزن */}
      <Modal open={whModal} title={editingWh ? 'تعديل مخزن' : 'إنشاء مخزن جديد'} onClose={() => setWhModal(false)}>
        <div className="form-grid">
          <Field label="اسم المخزن"><input className="inp" value={whForm.name} onChange={(e) => setWhForm({ ...whForm, name: e.target.value })} placeholder="مثال: مخزن عدن" /></Field>
          <Field label="رمز المخزن"><input className="inp" dir="ltr" value={whForm.code} onChange={(e) => setWhForm({ ...whForm, code: e.target.value })} placeholder="WH-ADE-01" /></Field>
          <Field label="الفرع التابع">
            <select className="inp" value={whForm.branchId} onChange={(e) => setWhForm({ ...whForm, branchId: e.target.value })}>
              <option value="">اختر الفرع…</option>
              {db.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <Field label="الموقع"><input className="inp" value={whForm.location} onChange={(e) => setWhForm({ ...whForm, location: e.target.value })} /></Field>
          <label className="check-row"><input type="checkbox" checked={whForm.active} onChange={(e) => setWhForm({ ...whForm, active: e.target.checked })} /> مخزن مفعّل (يظهر في السندات)</label>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={saveWarehouse}><Check size={16} /> حفظ المخزن</button>
          <button className="btn btn-ghost" onClick={() => setWhModal(false)}>إلغاء</button>
        </div>
      </Modal>
      <ConfirmDialog open={!!whToDelete} title="حذف مخزن" message={`حذف المخزن «${whToDelete?.name}»؟`} onCancel={() => setWhToDelete(null)} onConfirm={deleteWarehouse} />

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
          <Field label="المخزن المخصص (اختياري)" hint="إن حُدد مخزن يرى المستخدم سنداته فقط ولا يستطيع تغيير سياق المخزن">
            <select className="inp" value={userForm.warehouseId} onChange={(e) => setUserForm({ ...userForm, warehouseId: e.target.value })}>
              <option value="">كل مخازن الشركة</option>
              {activeWarehouses(db).map((w) => <option key={w.id} value={w.id}>{w.name} — {db.branches.find((b) => b.id === w.branchId)?.name ?? ''}</option>)}
            </select>
          </Field>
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
