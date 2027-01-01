import { useMemo, useState } from 'react';
import {
  CalendarClock, CircleCheck, FileText, Hourglass, Landmark, Lock, LockOpen, Plus, Scale, Trash2, Wallet,
} from 'lucide-react';
import { useStore } from '../store';
import {
  can, fmtDateShort, isLocked, lockedThrough, money, printSheet, todayISO, uid, userNameOf,
} from '../lib';
import { Badge, ConfirmDialog, EmptyState, Field, Modal, PageHeader } from '../ui';
import type { BankRec, DB, Journal } from '../types';

/* ============================================================
   إقفال الفترات المحاسبية
============================================================ */
export function PeriodsScreen() {
  const { db, update, toast, currentUser } = useStore();
  const [lockOpen, setLockOpen] = useState(false);
  const [form, setForm] = useState({ yearMonth: todayISO().slice(0, 7), note: '' });
  const [toUnlock, setToUnlock] = useState<string | null>(null);

  const canLock = currentUser ? can(currentUser.role, 'accounting.post') || can(currentUser.role, 'settings.manage') : false;
  const canUnlock = currentUser ? can(currentUser.role, 'settings.manage') : false;
  const through = lockedThrough(db);

  const months = useMemo(() => {
    const out: { ym: string; label: string; locked: boolean; isCurrent: boolean }[] = [];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      out.push({
        ym, label: d.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' }),
        locked: !!through && ym <= through, isCurrent: i === 0,
      });
    }
    return out;
  }, [through]);

  const doLock = () => {
    const ym = form.yearMonth;
    const curYM = todayISO().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) { toast('اختر الشهر', 'error'); return; }
    if (ym > curYM) { toast('لا يمكن إقفال شهر في المستقبل', 'error'); return; }
    if (db.periodLocks.some((l) => l.yearMonth === ym)) { toast('هذا الشهر مقفل مسبقاً', 'error'); return; }
    update((draft) => {
      draft.periodLocks.push({ id: uid('lock'), yearMonth: ym, lockedAt: new Date().toISOString(), lockedBy: currentUser?.id ?? '', note: form.note });
    }, { action: 'إقفال فترة محاسبية', entity: 'فترة', entityId: ym, details: `${ym}${form.note ? ' — ' + form.note : ''} (حُظر إنشاء/تعديل وحذف السندات والقيود لتواريخها)` });
    toast(`تم إقفال الفترة ${ym} — سنداتها وقيودها محمية من أي تعديل`);
    setLockOpen(false);
  };

  const doUnlock = () => {
    if (!toUnlock) return;
    update((draft) => { draft.periodLocks = draft.periodLocks.filter((l) => l.yearMonth !== toUnlock); }, { action: 'فتح فترة محاسبية', entity: 'فترة', entityId: toUnlock, details: `أعيد فتح الفترة ${toUnlock} بصلاحية المدير العام` });
    toast(`تم فتح الفترة ${toUnlock} — يمكن تعديل سنداتها وسيُسجَّل الفتح في سجل الرقابة`);
    setToUnlock(null);
  };

  return (
    <div className="page-enter">
      <PageHeader
        icon={<CalendarClock size={24} />}
        title="إقفال الفترات المحاسبية"
        subtitle="حماية الفترات المكتملة من أي تعديل أو حذف — السندات والقيود والمصروفات والجرد والتحويلات"
        actions={canLock ? <button className="btn btn-primary" onClick={() => { setForm({ yearMonth: todayISO().slice(0, 7), note: '' }); setLockOpen(true); }}><Lock size={16} /> إقفال فترة</button> : undefined}
      />

      <div className="callout callout-info">
        <Lock size={17} />
        <span>
          قاعدة الإقفال: أي تاريخ شهره ≤ <b>{through || 'لا توجد فترات مقفلة حالياً'}</b> يُعتبر مقفلاً. تشمل الحماية: سندات الاستلام والتغليف والصرف والتحويلات، القيود اليدوية والآلية، المصروفات، اعتماد الجرد، وأسعار الصرف.
          الترجيعات الآلية لسندات التواريخ المقفلة تتوقف تلقائياً. الفتح بصلاحية المدير العام فقط ويُوثَّق في سجل الرقابة.
        </span>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-title"><CalendarClock size={18} /> آخر 12 شهراً</div>
          {months.map((m) => {
            const rec = db.periodLocks.find((l) => l.yearMonth === m.ym);
            const implied = m.locked && !rec;
            return (
              <div className="top-list-item" key={m.ym}>
                <span className={`top-rank ${m.locked ? '' : ''}`} style={m.locked ? { background: '#fee2e2', color: '#991b1b' } : undefined}>
                  {m.locked ? <Lock size={14} /> : <LockOpen size={14} />}
                </span>
                <span style={{ flex: 1 }}>
                  <b style={{ fontSize: 13.5 }}>{m.label} {m.isCurrent && <Badge tone="blue">الشهر الحالي</Badge>}</b>
                  <span className="small muted" style={{ display: 'block' }}>
                    {m.locked ? (rec ? `مقفل رسمياً بتاريخ ${fmtDateShort(rec.lockedAt.slice(0, 10))} بواسطة ${userNameOf(db, rec.lockedBy)}${rec.note ? ' — ' + rec.note : ''}` : 'مقفل ضمنياً (شهر أحدث منه مقفل)') : 'مفتوح — قابل للتعديل'}
                  </span>
                </span>
                {rec && canUnlock && <button className="btn btn-danger btn-sm" onClick={() => setToUnlock(m.ym)}><LockOpen size={14} /> فتح الفترة</button>}
                {!m.locked && canLock && <button className="btn btn-ghost btn-sm" onClick={() => { setForm({ yearMonth: m.ym, note: '' }); setLockOpen(true); }}><Lock size={14} /> إقفال</button>}
              </div>
            );
          })}
        </div>

        <div className="card">
          <div className="card-title"><FileText size={18} /> سجل الإقفالات الرسمية</div>
          {db.periodLocks.length === 0 ? (
            <EmptyState icon={<LockOpen size={28} />} title="لا فترات مقفلة" desc="أقفل أي شهر مكتمل لحماية قيوده وسنداته من التعديل اللاحق." />
          ) : (
            <div className="table-wrap">
              <table className="data" style={{ minWidth: 0 }}>
                <thead><tr><th>الفترة</th><th>قُفلت بتاريخ</th><th>بواسطة</th><th>ملاحظة</th></tr></thead>
                <tbody>
                  {[...db.periodLocks].sort((a, b) => b.yearMonth.localeCompare(a.yearMonth)).map((l) => (
                    <tr key={l.id}>
                      <td><Badge tone="red">{l.yearMonth}</Badge></td>
                      <td className="small">{fmtDateShort(l.lockedAt.slice(0, 10))}</td>
                      <td className="small">{userNameOf(db, l.lockedBy)}</td>
                      <td className="small muted">{l.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="small muted mt-14">توصية تشغيلية: أقفل الشهر فور اعتماد ميزان المراجعة وكشوف البنوك، خاصة قبل إرسال القوائم المالية للإدارة.</p>
        </div>
      </div>

      <Modal open={lockOpen} title="إقفال فترة محاسبية" subtitle="منع أي إنشاء/تعديل/حذف على سندات وقيود هذه الفترة وما قبلها" onClose={() => setLockOpen(false)}>
        <div className="form-grid">
          <Field label="الشهر المراد إقفاله"><input type="month" className="inp" value={form.yearMonth} onChange={(e) => setForm({ ...form, yearMonth: e.target.value })} /></Field>
          <Field label="ملاحظة / سبب الإقفال"><input className="inp" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="مثال: اعتماد ميزانية الشهر وإرسالها للإدارة" /></Field>
        </div>
        <div className="callout callout-warn mt-14"><Lock size={16} /><span>بعد الإقفال ستُحظر الحركات المؤرخة في هذا الشهر أو قبله، ولن تُرحَّل آلياً أي سندات مسعّرة بتاريخ مقفل.</span></div>
        <div className="form-actions">
          <button className="btn btn-danger" onClick={doLock}><Lock size={16} /> تأكيد إقفال الفترة</button>
          <button className="btn btn-ghost" onClick={() => setLockOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <ConfirmDialog open={!!toUnlock} title="فتح فترة محاسبية مقفلة" message={`سيُعاد فتح الفترة ${toUnlock} ويسمح بتعديل سنداتها وقيودها. الإجراء بصلاحية المدير العام وسيُوثَّق في سجل الرقابة. متابعة؟`} onCancel={() => setToUnlock(null)} onConfirm={doUnlock} />
    </div>
  );
}

/* ============================================================
   المطابقة البنكية
============================================================ */
interface RecLineView { journalId: string; date: string; ref: string; desc: string; amount: number; matched: boolean }

function recLineViews(db: DB, rec: BankRec): RecLineView[] {
  const out: RecLineView[] = [];
  for (const l of rec.lines) {
    if (l.snapshot) { out.push({ journalId: l.journalId, date: l.snapshot.date, ref: l.snapshot.ref, desc: l.snapshot.description, amount: l.snapshot.amount, matched: l.matched }); continue; }
    const j = db.journals.find((x) => x.id === l.journalId);
    if (!j) continue;
    for (const jl of j.lines) if (jl.accountId === rec.bankAccountId) {
      out.push({ journalId: j.id, date: j.date, ref: j.ref, desc: j.description, amount: jl.debit - jl.credit, matched: l.matched });
    }
  }
  if (rec.adjustmentJournalId) {
    const j = db.journals.find((x) => x.id === rec.adjustmentJournalId);
    if (j && !out.some((o) => o.journalId === j.id)) {
      for (const jl of j.lines) if (jl.accountId === rec.bankAccountId) {
        out.push({ journalId: j.id, date: j.date, ref: j.ref, desc: `قيد تسوية مطابقة (${j.description})`, amount: jl.debit - jl.credit, matched: true });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function recCalc(db: DB, rec: BankRec) {
  const lines = recLineViews(db, rec);
  const bookEnding = rec.openingClearedBalance + lines.reduce((s, l) => s + l.amount, 0);
  const matchedNet = lines.filter((l) => l.matched).reduce((s, l) => s + l.amount, 0);
  const uncleared = lines.filter((l) => !l.matched).reduce((s, l) => s + l.amount, 0);
  const adjustedBank = rec.statementEndingBalance + uncleared;
  const diff = bookEnding - adjustedBank;
  return { lines, bookEnding, matchedNet, uncleared, adjustedBank, diff };
}

export function BankRecScreen() {
  const { db, update, toast, currentUser } = useStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ bankAccountId: 'acc_bank', asOfDate: todayISO(), statementEndingBalance: 0, notes: '' });
  const [stmtForm, setStmtForm] = useState({ date: todayISO(), description: '', amount: '' });
  const [toDelete, setToDelete] = useState<BankRec | null>(null);

  const canCreate = currentUser ? can(currentUser.role, 'accounting.create') : false;
  const canApprove = currentUser ? can(currentUser.role, 'accounting.post') : false;
  const selected = db.bankRecs.find((r) => r.id === selectedId) ?? null;
  const calc = selected ? recCalc(db, selected) : null;

  const bankAccounts = db.accounts.filter((a) => a.type === 'asset' && (a.code.startsWith('111') || a.name.includes('بنك')));

  const openCreate = () => { setForm({ bankAccountId: bankAccounts[0]?.id ?? 'acc_bank', asOfDate: todayISO(), statementEndingBalance: 0, notes: '' }); setCreateOpen(true); };

  const createRec = () => {
    if (!form.bankAccountId || !form.asOfDate) { toast('اختر البنك وتاريخ المطابقة', 'error'); return; }
    // الحركات المستهلكة في مطابقات سابقة معتمدة
    const consumed = new Set<string>();
    let opening = 0;
    for (const r of db.bankRecs) {
      if (r.status !== 'reconciled') continue;
      for (const l of recLineViews(db, r)) { consumed.add(l.journalId); opening += l.amount; }
    }
    const newLines: BankRec['lines'] = [];
    const sorted = [...db.journals].sort((a, b) => a.date.localeCompare(b.date));
    for (const j of sorted) {
      if (j.date > form.asOfDate || consumed.has(j.id)) continue;
      for (const jl of j.lines) {
        if (jl.accountId !== form.bankAccountId) continue;
        newLines.push({ journalId: j.id, matched: false, snapshot: { date: j.date, ref: j.ref, description: j.description, amount: jl.debit - jl.credit } });
      }
    }
    let newId = '';
    update((draft) => {
      draft.counters.bankrec += 1;
      newId = uid('bnk');
      draft.bankRecs.push({
        id: newId, code: `BNK-${draft.counters.bankrec}`, bankAccountId: form.bankAccountId, asOfDate: form.asOfDate,
        statementEndingBalance: Number(form.statementEndingBalance || 0), openingClearedBalance: opening,
        lines: newLines, statementLines: [], status: 'draft', notes: form.notes, createdBy: currentUser?.id ?? '',
      });
    }, { action: 'بدء مطابقة بنكية', entity: 'مطابقة بنكية', entityId: newId, details: `${db.accounts.find((a) => a.id === form.bankAccountId)?.name ?? ''} حتى ${form.asOfDate}` });
    toast(`تم إنشاء المطابقة بـ ${newLines.length} حركة غير مسوّاة — طابِقها مع كشف البنك`);
    setCreateOpen(false);
    setTimeout(() => setSelectedId(newId), 50);
  };

  const toggleLine = (journalId: string, matched: boolean) => {
    if (!selected || selected.status !== 'draft') return;
    update((draft) => {
      const rec = draft.bankRecs.find((r) => r.id === selected.id);
      if (rec) rec.lines = rec.lines.map((l) => (l.journalId === journalId ? { ...l, matched } : l));
    });
  };

  const addStatementLine = () => {
    if (!selected || selected.status !== 'draft') return;
    const amt = Number(stmtForm.amount);
    if (!stmtForm.description.trim() || !Number.isFinite(amt) || amt === 0) { toast('أدخل بيان ومبلغ كشف البنك (إيداع موجب / خصم سالب)', 'error'); return; }
    update((draft) => {
      const rec = draft.bankRecs.find((r) => r.id === selected.id);
      if (rec) rec.statementLines = [...rec.statementLines, { date: stmtForm.date, description: stmtForm.description.trim(), amount: amt }];
    }, { action: 'إضافة سطر كشف بنك', entity: 'مطابقة بنكية', entityId: selected.id, details: stmtForm.description });
    setStmtForm({ date: todayISO(), description: '', amount: '' });
  };

  const removeStatementLine = (idx: number) => {
    if (!selected) return;
    update((draft) => {
      const rec = draft.bankRecs.find((r) => r.id === selected.id);
      if (rec) rec.statementLines = rec.statementLines.filter((_, i) => i !== idx);
    });
  };

  const createAdjustment = () => {
    if (!selected || !calc) return;
    if (isLocked(db, selected.asOfDate)) { toast('تاريخ المطابقة في فترة مقفلة — لا يمكن إنشاء قيد تسوية', 'error'); return; }
    const diff = Math.round(calc.diff);
    if (diff === 0) { toast('لا يوجد فرق — المطابقة جاهزة للاعتماد', 'info'); return; }
    update((draft) => {
      const rec = draft.bankRecs.find((r) => r.id === selected.id)!;
      draft.counters.journal += 1;
      const jid = uid('j');
      const lines: Journal['lines'] = diff > 0
        ? [{ accountId: 'acc_exp_other', debit: diff, credit: 0 }, { accountId: rec.bankAccountId, debit: 0, credit: diff }]
        : [{ accountId: rec.bankAccountId, debit: -diff, credit: 0 }, { accountId: 'acc_other_rev', debit: 0, credit: -diff }];
      draft.journals.push({
        id: jid, date: rec.asOfDate, ref: `JV-${draft.counters.journal}`, type: 'manual', currency: 'YER',
        description: `تسوية فرق مطابقة بنكية ${rec.code} — فرق ${money(Math.abs(diff))} ريال`,
        lines, attachments: [], createdBy: currentUser?.id ?? '',
      });
      rec.adjustmentJournalId = jid;
    }, { action: 'قيد تسوية بنكية', entity: 'مطابقة بنكية', entityId: selected.id, details: `فرق ${money(Math.abs(diff))} ريال` });
    toast('تم إنشاء قيد تسوية الفرق البنكي — الفرق الآن صفر ويمكن الاعتماد');
  };

  const approveRec = () => {
    if (!selected || !calc) return;
    if (Math.abs(calc.diff) > 0.5) { toast(`لا يمكن الاعتماد والفرق ${money(calc.diff)} ريال — سوِّ الفرق أولاً بقيد تسوية أو طابِق حركات إضافية`, 'error'); return; }
    update((draft) => {
      const rec = draft.bankRecs.find((r) => r.id === selected.id)!;
      rec.status = 'reconciled';
    }, { action: 'اعتماد مطابقة بنكية', entity: 'مطابقة بنكية', entityId: selected.id, details: `${selected.code} — فرق صفر` });
    toast('تم اعتماد المطابقة البنكية وإقفال حركاتها من المطابقات القادمة');
  };

  const doDelete = () => {
    if (!toDelete) return;
    if (toDelete.adjustmentJournalId) { toast('احذف قيد التسوية المرتبط من القيود اليومية أولاً ثم احذف المسودة', 'error'); setToDelete(null); return; }
    update((draft) => { draft.bankRecs = draft.bankRecs.filter((r) => r.id !== toDelete.id); }, { action: 'حذف مسودة مطابقة', entity: 'مطابقة بنكية', entityId: toDelete.id, details: toDelete.code });
    toast('تم حذف مسودة المطابقة');
    setToDelete(null);
    if (selectedId === toDelete.id) setSelectedId(null);
  };

  const printRec = () => {
    if (!selected || !calc) return;
    printSheet(`تسوية بنكية ${selected.code}`, `${db.settings.establishmentName} — ${db.accounts.find((a) => a.id === selected.bankAccountId)?.name ?? ''} حتى ${fmtDateShort(selected.asOfDate)}`,
      ['التاريخ', 'المرجع', 'البيان', 'المبلغ', 'مطابق؟'],
      calc.lines.map((l) => [fmtDateShort(l.date), l.ref, l.desc, money(l.amount), l.matched ? 'نعم' : 'لا — معلّق']),
      ['', '', 'الرصيد الدفتري / البنك المعدّل', `${money(calc.bookEnding)} / ${money(calc.adjustedBank)}`, `فرق: ${money(calc.diff)}`]);
  };

  return (
    <div className="page-enter">
      <PageHeader
        icon={<Landmark size={24} />}
        title="المطابقة البنكية"
        subtitle="مطابقة كشف البنك مع الدفاتر، متابعة الحركات المعلّقة، وتسوية الفروقات بقيود محاسبية"
        actions={canCreate ? <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> مطابقة جديدة</button> : undefined}
      />

      <div className="card mb-14" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
          <table className="data">
            <thead><tr><th>رقم المطابقة</th><th>البنك</th><th>حتى تاريخ</th><th>رصيد كشف البنك</th><th>الرصيد الدفتري</th><th>الفرق</th><th>الحالة</th><th>إجراءات</th></tr></thead>
            <tbody>
              {db.bankRecs.map((r) => {
                const c = recCalc(db, r);
                return (
                  <tr key={r.id} style={selectedId === r.id ? { background: '#f0f7ff' } : undefined}>
                    <td><span className="doc-ref">{r.code}</span></td>
                    <td className="small">{db.accounts.find((a) => a.id === r.bankAccountId)?.name ?? '—'}</td>
                    <td>{fmtDateShort(r.asOfDate)}</td>
                    <td className="num">{money(r.statementEndingBalance)}</td>
                    <td className="num">{money(c.bookEnding)}</td>
                    <td><Badge tone={Math.abs(c.diff) < 0.5 ? 'green' : 'amber'}>{money(c.diff)} ريال</Badge></td>
                    <td>{r.status === 'reconciled' ? <Badge tone="green"><CircleCheck size={13} /> معتمَدة</Badge> : <Badge tone="amber"><Hourglass size={13} /> مسودة</Badge>}</td>
                    <td>
                      <div className="row-actions">
                        <button className="icon-btn" title="فتح تفاصيل المطابقة" onClick={() => setSelectedId(r.id)}><Scale size={15} /></button>
                        {r.status === 'draft' && canCreate && <button className="icon-btn red" title="حذف المسودة" onClick={() => setToDelete(r)}><Trash2 size={15} /></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {db.bankRecs.length === 0 && <tr><td colSpan={8} className="text-center muted small" style={{ padding: 24 }}>لا توجد مطابقات بنكية — ابدأ مطابقة جديدة من زر «مطابقة جديدة».</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {selected && calc && (
        <div className="report-box anim-rise" key={selected.id}>
          <div className="report-head">
            <h3>تفاصيل {selected.code} — {db.accounts.find((a) => a.id === selected.bankAccountId)?.name} حتى {fmtDateShort(selected.asOfDate)}</h3>
            <div className="flex gap-8">
              <button className="btn btn-ghost btn-sm" onClick={printRec}><FileText size={14} /> طباعة التسوية</button>
              {selected.status === 'draft' && canApprove && (
                <button className="btn btn-primary btn-sm" disabled={Math.abs(calc.diff) > 0.5} onClick={approveRec}><CircleCheck size={14} /> اعتماد المطابقة</button>
              )}
            </div>
          </div>

          <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', marginBottom: 16 }}>
            <div className="kpi-card"><div className="kpi-icon tone-navy-bg"><Wallet size={18} /></div><div className="kpi-value" style={{ fontSize: 19 }}>{money(selected.openingClearedBalance)}</div><div className="kpi-label">رصيد افتتاحي مُسوّى سابقاً</div></div>
            <div className="kpi-card"><div className="kpi-icon tone-blue-bg"><Landmark size={18} /></div><div className="kpi-value" style={{ fontSize: 19 }}>{money(calc.bookEnding)}</div><div className="kpi-label">الرصيد الدفتري الحالي</div></div>
            <div className="kpi-card"><div className="kpi-icon tone-gold-bg"><Wallet size={18} /></div><div className="kpi-value" style={{ fontSize: 19 }}>{money(selected.statementEndingBalance)}</div><div className="kpi-label">رصيد كشف البنك الختامي</div></div>
            <div className="kpi-card"><div className="kpi-icon tone-teal-bg"><Scale size={18} /></div><div className="kpi-value" style={{ fontSize: 19 }}>{money(calc.adjustedBank)}</div><div className="kpi-label">البنك بعد الحركات المعلّقة</div></div>
            <div className="kpi-card"><div className="kpi-icon" style={{ background: Math.abs(calc.diff) < 0.5 ? 'linear-gradient(135deg,#10b981,#047857)' : 'linear-gradient(135deg,#e11d48,#9f1239)' }}><Scale size={18} /></div><div className="kpi-value" style={{ fontSize: 19 }}>{money(calc.diff)}</div><div className="kpi-label">الفرق (يجب أن يكون صفراً للاعتماد)</div></div>
          </div>

          <div className="callout callout-info">
            <Scale size={16} />
            <span>الحركات غير المؤشّرة «مطابق» تبقى <b>معلّقة</b> (شيكات لم تُحصّل أو إيداعات في الطريق) وتُضاف للبنك المعدّل. إذا تبقّى فرق بعد المطابقة أنشئ «قيد تسوية» لتسويته محاسبياً.</span>
          </div>

          <div className="grid-2">
            <div>
              <h4 className="mb-14">حركات الدفاتر ({calc.lines.length})</h4>
              <div className="table-wrap">
                <table className="data" style={{ minWidth: 0 }}>
                  <thead><tr><th>مطابق؟</th><th>التاريخ / المرجع</th><th>البيان</th><th>المبلغ</th></tr></thead>
                  <tbody>
                    {calc.lines.map((l) => {
                      const isAdj = selected.adjustmentJournalId === l.journalId;
                      return (
                        <tr key={l.journalId} style={{ opacity: l.matched ? 1 : 0.75 }}>
                          <td>
                            <input type="checkbox" disabled={selected.status !== 'draft' || isAdj} checked={l.matched} onChange={(e) => toggleLine(l.journalId, e.target.checked)} style={{ width: 18, height: 18, accentColor: '#0b6e63' }} />
                          </td>
                          <td className="small">{fmtDateShort(l.date)}<span className="muted" style={{ display: 'block' }}>{l.ref}</span></td>
                          <td className="small">{l.desc}{isAdj && <Badge tone="blue">قيد تسوية</Badge>}</td>
                          <td className={`num small ${l.amount < 0 ? 'down' : 'up'}`}>{money(l.amount)}</td>
                        </tr>
                      );
                    })}
                    {calc.lines.length === 0 && <tr><td colSpan={4} className="text-center muted small" style={{ padding: 18 }}>لا حركات بنكية غير مسوّاة حتى هذا التاريخ</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4 className="mb-14">سطور كشف البنك اليدوية ({selected.statementLines.length})</h4>
              {selected.status === 'draft' && canCreate && (
                <div className="form-grid" style={{ gridTemplateColumns: '1fr 1.4fr 1fr auto', marginBottom: 12, alignItems: 'end' }}>
                  <input type="date" className="inp" value={stmtForm.date} onChange={(e) => setStmtForm({ ...stmtForm, date: e.target.value })} />
                  <input className="inp" value={stmtForm.description} onChange={(e) => setStmtForm({ ...stmtForm, description: e.target.value })} placeholder="بيان البنك…" />
                  <input type="number" step="any" className="inp" value={stmtForm.amount} onChange={(e) => setStmtForm({ ...stmtForm, amount: e.target.value })} placeholder="+-المبلغ" dir="ltr" />
                  <button className="btn btn-primary btn-sm" onClick={addStatementLine}><Plus size={14} /> إضافة</button>
                </div>
              )}
              {selected.statementLines.length === 0 ? <p className="muted small">لا سطور مدخلة — يمكنك الاكتفاء برصيد الكشف الختامي أعلاه.</p> : (
                <div className="table-wrap">
                  <table className="data" style={{ minWidth: 0 }}>
                    <thead><tr><th>التاريخ</th><th>البيان</th><th>المبلغ</th><th /></tr></thead>
                    <tbody>
                      {selected.statementLines.map((s, i) => (
                        <tr key={i}><td className="small">{fmtDateShort(s.date)}</td><td className="small">{s.description}</td><td className={`num small ${s.amount < 0 ? 'down' : 'up'}`}>{money(s.amount)}</td>
                          <td>{selected.status === 'draft' && <button className="icon-btn red" onClick={() => removeStatementLine(i)}><Trash2 size={13} /></button>}</td></tr>
                      ))}
                      <tr><td colSpan={2}><b>صافي سطور الكشف</b></td><td className="num"><b>{money(selected.statementLines.reduce((s, x) => s + x.amount, 0))}</b></td><td /></tr>
                    </tbody>
                  </table>
                </div>
              )}
              {selected.status === 'draft' && Math.abs(calc.diff) > 0.5 && canCreate && (
                <div className="callout callout-warn mt-14">
                  <Scale size={16} />
                  <span>فرق قائم قدره {money(calc.diff)} ريال. أنشئ قيد تسوية ليُرحَّل الفرق (مصروفات بنكية / إيرادات فروق) ويصبح الفرق صفراً.</span>
                </div>
              )}
              {selected.status === 'draft' && canCreate && (
                <div className="form-actions">
                  <button className="btn btn-gold" disabled={Math.abs(calc.diff) < 0.5} onClick={createAdjustment}><Plus size={15} /> إنشاء قيد تسوية الفرق</button>
                </div>
              )}
              {selected.status === 'reconciled' && <div className="callout callout-ok mt-14"><CircleCheck size={16} /><span>هذه المطابقة معتمَدة ومقفلة — حركاتها مستهلكة ولن تتكرر في المطابقات اللاحقة.</span></div>}
            </div>
          </div>

          <button className="btn btn-ghost btn-sm mt-14" onClick={() => setSelectedId(null)}>إغلاق التفاصيل</button>
        </div>
      )}

      <Modal open={createOpen} title="مطابقة بنكية جديدة" subtitle="تُجلب الحركات غير المسوّاة من الدفاتر تلقائياً حتى تاريخ المطابقة" onClose={() => setCreateOpen(false)}>
        <div className="form-grid">
          <Field label="الحساب البنكي">
            <select className="inp" value={form.bankAccountId} onChange={(e) => setForm({ ...form, bankAccountId: e.target.value })}>
              {bankAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
          </Field>
          <Field label="المطابقة حتى تاريخ"><input type="date" className="inp" value={form.asOfDate} onChange={(e) => setForm({ ...form, asOfDate: e.target.value })} /></Field>
          <Field label="رصيد كشف البنك الختامي (ريال)"><input type="number" step="any" className="inp" value={form.statementEndingBalance || ''} onChange={(e) => setForm({ ...form, statementEndingBalance: Number(e.target.value) })} placeholder="من كشف حساب البنك" /></Field>
          <Field label="ملاحظات"><input className="inp" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={createRec}><Scale size={16} /> إنشاء المطابقة</button>
          <button className="btn btn-ghost" onClick={() => setCreateOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف مسودة مطابقة" message={`حذف مسودة المطابقة ${toDelete?.code}؟ الحركات ستصبح متاحة مجدداً لمطابقة لاحقة.`} onCancel={() => setToDelete(null)} onConfirm={doDelete} />
    </div>
  );
}

