import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, BookOpen, Camera, CircleCheck, Coins, FileSpreadsheet, FileText, Hourglass, Info, Landmark, Lock, MessageCircle,
  Pencil, Plus, Scale, Trash2, TrendingDown, TrendingUp, Wallet, ArrowDownCircle, ArrowUpCircle, Phone,
} from 'lucide-react';
import { useStore } from '../store';
import {
  accountBalance, can, exportExcel, fmtDateShort, fmtKg, fmtNum, isLocked, money, partyName, printSheet,
  toBase, todayISO, TYPE_NAMES, uid,
} from '../lib';
import { AGING_BUCKETS, agingReport, cashFlowReport, cashAccounts } from '../aging';
import { AttachmentsInput, Badge, ComboSelect, ConfirmDialog, EmptyState, Field, Modal, PageHeader, PartySelect, SearchBox } from '../ui';
import type { Account, AccountType, DB, Expense, Journal, JournalLine, RouteParam } from '../types';

/* ---------- أدوات ---------- */
const acctLabel = (db: DB, a: Account) => `${a.code} — ${a.name}`;
const sortedAccounts = (db: DB) => [...db.accounts].sort((x, y) => x.code.localeCompare(y.code));

function AccountSelect({ db, value, onChange, filterType }: { db: DB; value: string; onChange: (v: string) => void; filterType?: AccountType }) {
  const list = sortedAccounts(db).filter((a) => !filterType || a.type === filterType);
  return (
    <select className="inp" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">اختر حساب…</option>
      {list.map((a) => <option key={a.id} value={a.id}>{acctLabel(db, a)}</option>)}
    </select>
  );
}

export const fmtBalance = (bal: number) =>
  bal >= 0 ? `${money(bal)} مدين` : `${money(-bal)} دائن`;

function journalTotals(j: Journal) {
  return {
    debit: j.lines.reduce((s, l) => s + Number(l.debit || 0), 0),
    credit: j.lines.reduce((s, l) => s + Number(l.credit || 0), 0),
  };
}

function cleanupLinked(draft: DB, j: Journal) {
  if (j.linkedType === 'receipt' && j.linkedId) {
    const r = draft.receipts.find((x) => x.id === j.linkedId); if (r) r.postedJournalId = undefined;
  }
  if (j.linkedType === 'issuance' && j.linkedId) {
    const x = draft.issuances.find((it) => it.id === j.linkedId); if (x) x.postedJournalId = undefined;
  }
  for (const e of draft.expenses) if (e.journalId === j.id) e.journalId = undefined;
}

const EXPENSE_CATEGORIES = ['ثلج', 'تغليف ومواد تعبئة', 'كراتين', 'نقل وشحن', 'عمالة وأجور', 'كهرباء ووقود', 'صيانة', 'إيجارات', 'أخرى'];
function expenseAccountId(db: DB, category: string): string {
  const map: [string[], string][] = [
    [['ثلج'], 'ثلج'], [['تغليف', 'مواد'], 'تغليف'], [['كراتين', 'كرتون'], 'كراتين'],
    [['نقل', 'شحن'], 'النقل'], [['عمالة', 'أجور'], 'العمالة'], [['كهرباء', 'وقود'], 'الكهرباء'],
  ];
  for (const [keys, frag] of map) if (keys.some((k) => category.includes(k))) {
    const hit = db.accounts.find((a) => a.name.includes(frag) && a.type === 'expense');
    if (hit) return hit.id;
  }
  return db.accounts.find((a) => a.code === '5107')?.id ?? 'acc_exp_other';
}

/* ============================================================
   القيود اليومية والفواتير
============================================================ */
export function JournalsScreen({ routeParam }: { routeParam?: RouteParam }) {
  const { db, update, toast, currentUser } = useStore();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [viewing, setViewing] = useState<Journal | null>(null);
  const [editing, setEditing] = useState<Journal | null>(null);
  const [toDelete, setToDelete] = useState<Journal | null>(null);
  const isAuto = (j: Journal) => !!j.linkedType || j.type === 'expense';
  const canCreate = currentUser ? can(currentUser.role, 'accounting.create') : false;
  const canPost = currentUser ? can(currentUser.role, 'accounting.post') : false;

  useEffect(() => {
    if (routeParam?.highlightId) setTimeout(() => document.getElementById(`row-${routeParam.highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
  }, [routeParam?.highlightId]);

  const rows = useMemo(() => {
    let list = [...db.journals].sort((a, b) => b.date.localeCompare(a.date) || b.ref.localeCompare(a.ref));
    if (typeFilter !== 'all') list = list.filter((j) => j.type === typeFilter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((j) => `${j.ref} ${j.description}`.toLowerCase().includes(q));
    }
    return list;
  }, [db, search, typeFilter]);

  const totalDebit = rows.reduce((s, j) => s + journalTotals(j).debit, 0);
  const unbalanced = db.journals.some((j) => Math.abs(journalTotals(j).debit - journalTotals(j).credit) > 0.5);

  interface JForm { date: string; description: string; type: Journal['type']; currency: string; lines: JournalLine[]; attachments: Journal['attachments'] }
  const emptyForm = (): JForm => ({
    date: todayISO(), description: '', type: 'manual', currency: 'YER',
    lines: [{ accountId: '', debit: 0, credit: 0 }, { accountId: '', debit: 0, credit: 0 }],
    attachments: [],
  });
  const [form, setForm] = useState<JForm>(emptyForm());
  const openCreate = () => { setEditing(null); setForm(emptyForm()); setModalOpen(true); };
  const openEdit = (j: Journal) => {
    if (isAuto(j)) { toast('القيود الآلية من المخازن لا تُعدَّل من هنا — عدّل السند الأصلي وسيُعاد ترحيله', 'error'); return; }
    setEditing(j);
    setForm({ date: j.date, description: j.description, type: j.type, currency: j.currency, lines: j.lines.map((l) => ({ ...l })), attachments: [...j.attachments] });
    setModalOpen(true);
  };

  const formDebit = form.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const formCredit = form.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
  const balanced = formDebit > 0 && Math.abs(formDebit - formCredit) < 0.01 && form.lines.every((l) => l.accountId);

  const save = () => {
    if (!form.description.trim()) { toast('أدخل بيان القيد', 'error'); return; }
    if (!balanced) { toast('القيد يجب أن يكون متوازناً: مجموع المدين = مجموع الدائن، مع اختيار حساب لكل سطر', 'error'); return; }
    if (isLocked(db, form.date) || (editing && isLocked(db, editing.date))) { toast('الفترة المحاسبية مقفلة — لا يمكن إنشاء أو تعديل قيود في فترة مقفلة', 'error'); return; }
    update((draft) => {
      if (editing) {
        draft.journals = draft.journals.map((j) => (j.id === editing.id ? { ...j, ...form, lines: form.lines.map((l) => ({ ...l, debit: Number(l.debit), credit: Number(l.credit) })) } : j));
      } else {
        draft.counters.journal += 1;
        draft.journals.push({
          id: uid('j'), date: form.date, ref: `JV-${draft.counters.journal}`, description: form.description.trim(),
          type: form.type, currency: form.currency, lines: form.lines.map((l) => ({ ...l, debit: Number(l.debit), credit: Number(l.credit) })),
          attachments: form.attachments, createdBy: currentUser?.id ?? '',
        });
      }
    }, { action: editing ? 'تعديل' : 'إنشاء', entity: 'قيد يومية', entityId: editing?.id, details: form.description });
    toast(editing ? 'تم تحديث القيد' : 'تم إنشاء القيد اليومي المتوازن');
    setModalOpen(false);
  };

  const doDelete = () => {
    if (!toDelete) return;
    if (isLocked(db, toDelete.date)) { toast('لا يمكن حذف قيد من فترة محاسبية مقفلة', 'error'); return; }
    update((draft) => {
      const j = draft.journals.find((x) => x.id === toDelete.id);
      if (j) cleanupLinked(draft, j);
      draft.journals = draft.journals.filter((x) => x.id !== toDelete.id);
    }, { action: 'حذف', entity: 'قيد يومية', entityId: toDelete.id, details: `${toDelete.ref} ${toDelete.description}` });
    toast('تم حذف القيد وفك ارتباطه بأي سند');
    setToDelete(null);
  };

  const typeTone = (t: Journal['type']): 'blue' | 'green' | 'amber' | 'gray' | 'teal' | 'red' =>
    t === 'purchase' ? 'amber' : t === 'sales' ? 'green' : t === 'receipt' ? 'teal' : t === 'payment' ? 'red' : t === 'expense' ? 'blue' : 'gray';

  return (
    <div className="page-enter">
      <PageHeader
        icon={<BookOpen size={24} />}
        title="القيود اليومية والفواتير"
        subtitle="قيود مزدوجة متوازنة — آلية من المخازن أو يدوية مع إرفاق صور المستندات"
        actions={canCreate ? <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> قيد يومية جديد</button> : undefined}
      />
      {unbalanced && <div className="callout callout-danger"><AlertTriangle size={16} /><span>توجد قيود غير متوازنة في الدفاتر — راجع ميزان المراجعة فوراً.</span></div>}
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))' }}>
        <div className="kpi-card"><div className="kpi-icon tone-navy-bg"><BookOpen size={20} /></div><div className="kpi-value">{fmtNum(db.journals.length)}</div><div className="kpi-label">قيداً في الدفاتر</div></div>
        <div className="kpi-card"><div className="kpi-icon tone-teal-bg"><Wallet size={20} /></div><div className="kpi-value">{money(totalDebit)}</div><div className="kpi-label">إجمالي المدين (ريال) — المعروض</div></div>
        <div className="kpi-card"><div className="kpi-icon tone-gold-bg"><Camera size={20} /></div><div className="kpi-value">{fmtNum(db.journals.reduce((s, j) => s + j.attachments.length, 0))}</div><div className="kpi-label">صورة مستند مرفقة</div></div>
      </div>

      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="بحث برقم القيد أو البيان…" />
        <select className="inp filter-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="all">كل الأنواع</option>
          <option value="purchase">فواتير مشتريات</option>
          <option value="sales">فواتير مبيعات/تصدير</option>
          <option value="receipt">سندات قبض</option>
          <option value="payment">سندات صرف</option>
          <option value="expense">مصروفات</option>
          <option value="manual">قيود يدوية</option>
          <option value="opening">افتتاحية</option>
        </select>
        <span className="spacer" />
        <Badge tone="gray">{rows.length} قيد</Badge>
      </div>

      {rows.length === 0 ? (
        <div className="card"><EmptyState icon={<BookOpen size={30} />} title="لا قيود مطابقة" desc="ستظهر هنا قيود المشتريات والمبيعات الآلية من المخازن بالإضافة للقيود اليدوية." /></div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>مرجع القيد</th><th>التاريخ</th><th>البيان</th><th>النوع</th><th>المدين</th><th>الدائن</th><th>الأصل</th><th>مرفقات</th><th>إجراءات</th></tr></thead>
            <tbody>
              {rows.map((j) => {
                const t = journalTotals(j);
                return (
                  <tr key={j.id} id={`row-${j.id}`} className={routeParam?.highlightId === j.id ? 'highlighted' : ''}>
                    <td><span className="doc-ref">{j.ref}</span></td>
                    <td>{fmtDateShort(j.date)}</td>
                    <td style={{ maxWidth: 340 }}>{j.description}</td>
                    <td><Badge tone={typeTone(j.type)}>{TYPE_NAMES[j.type]?.replace('_j', '') ?? j.type}</Badge></td>
                    <td className="num">{money(t.debit)}</td>
                    <td className="num">{money(t.credit)}</td>
                    <td>{j.linkedType ? <Badge tone="blue">سند مخزني آلي</Badge> : <Badge tone="gray">يدوي</Badge>}</td>
                    <td>{j.attachments.length ? <Badge tone="teal"><Camera size={12} /> {j.attachments.length}</Badge> : '—'}</td>
                    <td>
                      <div className="row-actions">
                        <button className="icon-btn" title="عرض" onClick={() => setViewing(j)}><FileText size={15} /></button>
                        {!isAuto(j) && canCreate && <button className="icon-btn" title="تعديل" onClick={() => openEdit(j)}><Pencil size={15} /></button>}
                        {canPost && <button className="icon-btn red" title="حذف القيد" onClick={() => setToDelete(j)}><Trash2 size={15} /></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? `تعديل قيد ${editing.ref}` : 'قيد يومية يدوي جديد'} subtitle="قيد مزدوج متوازن — جميع المبالغ بالريال اليمني" onClose={() => setModalOpen(false)} wide>
        {isLocked(db, form.date) && <div className="callout callout-danger"><Lock size={16} /><span>الفترة المحاسبية لهذا التاريخ <b>مقفلة</b> — لا يمكن حفظ قيود فيها.</span></div>}
        <div className="form-grid" style={{ marginBottom: 16 }}>
          <Field label="التاريخ"><input type="date" className="inp" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="النوع">
            <select className="inp" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Journal['type'] })}>
              <option value="manual">قيد يومية</option><option value="receipt">سند قبض</option><option value="payment">سند صرف</option><option value="opening">قيد افتتاحي</option>
            </select>
          </Field>
          <Field label="البيان / الوصف"><input className="inp" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="مثال: قبض نقدي من العميل…" /></Field>
        </div>
        <b style={{ fontSize: 13.5 }}>سطور القيد</b>
        <div className="journal-lines mt-8">
          {form.lines.map((l, i) => (
            <div className="journal-line-row" key={i}>
              <AccountSelect db={db} value={l.accountId} onChange={(v) => { const nl = [...form.lines]; nl[i] = { ...nl[i], accountId: v }; setForm({ ...form, lines: nl }); }} />
              <input type="number" min="0" step="any" className="inp" placeholder="مدين" value={l.debit || ''} onChange={(e) => { const nl = [...form.lines]; nl[i] = { ...nl[i], debit: Number(e.target.value), credit: Number(e.target.value) > 0 ? 0 : nl[i].credit }; setForm({ ...form, lines: nl }); }} />
              <input type="number" min="0" step="any" className="inp" placeholder="دائن" value={l.credit || ''} onChange={(e) => { const nl = [...form.lines]; nl[i] = { ...nl[i], credit: Number(e.target.value), debit: Number(e.target.value) > 0 ? 0 : nl[i].debit }; setForm({ ...form, lines: nl }); }} />
              <button type="button" className="icon-btn red" disabled={form.lines.length <= 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, x) => x !== i) })}><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-8 mt-14" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm({ ...form, lines: [...form.lines, { accountId: '', debit: 0, credit: 0 }] })}><Plus size={14} /> سطر جديد</button>
          <span className="spacer" style={{ flex: 1 }} />
          <Badge tone={Math.abs(formDebit - formCredit) < 0.01 && formDebit > 0 ? 'green' : 'red'}>مدين {money(formDebit)} = دائن {money(formCredit)}{Math.abs(formDebit - formCredit) >= 0.01 ? ` (فرق ${money(Math.abs(formDebit - formCredit))})` : ''}</Badge>
        </div>
        <div className="mt-18">
          <b style={{ fontSize: 13.5 }}>إرفاق صورة المستند (فاتورة / إيصال)</b>
          <div className="mt-8"><AttachmentsInput value={form.attachments} onChange={(a) => setForm({ ...form, attachments: a })} /></div>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" disabled={!balanced} onClick={save}><CircleCheck size={16} /> حفظ القيد المتوازن</button>
          <button className="btn btn-ghost" onClick={() => setModalOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <Modal open={!!viewing} title={`تفاصيل القيد ${viewing?.ref ?? ''}`} subtitle={viewing?.description} onClose={() => setViewing(null)} wide>
        {viewing && (
          <div>
            <div className="flex items-center gap-12 mb-14" style={{ flexWrap: 'wrap' }}>
              <Badge tone="gray">{fmtDateShort(viewing.date)}</Badge>
              <Badge tone={typeTone(viewing.type)}>{TYPE_NAMES[viewing.type] ?? viewing.type}</Badge>
              <Badge tone="blue">العملة: {viewing.currency}</Badge>
              {isAuto(viewing) && <Badge tone="amber"><Lock size={12} /> قيد آلي من المخازن</Badge>}
            </div>
            <div className="table-wrap">
              <table className="data" style={{ minWidth: 0 }}>
                <thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th></tr></thead>
                <tbody>
                  {viewing.lines.map((l, i) => (
                    <tr key={i}>
                      <td>{db.accounts.find((a) => a.id === l.accountId)?.name ?? '—'} <span className="small muted">({db.accounts.find((a) => a.id === l.accountId)?.code ?? ''})</span>{l.notes && <span className="small muted" style={{ display: 'block' }}>{l.notes}</span>}</td>
                      <td className="num">{l.debit ? money(l.debit) : '—'}</td>
                      <td className="num">{l.credit ? money(l.credit) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td>الإجمالي</td><td className="num">{money(journalTotals(viewing).debit)}</td><td className="num">{money(journalTotals(viewing).credit)}</td></tr></tfoot>
              </table>
            </div>
            {viewing.attachments.length > 0 && (
              <div className="mt-18">
                <b style={{ fontSize: 13.5 }}>المستندات المرفقة</b>
                <div className="attach-thumbs">
                  {viewing.attachments.map((a, i) => (
                    <a key={i} href={a.dataUrl} target="_blank" rel="noreferrer" className="attach-thumb" style={{ width: 130, height: 130 }}>
                      <img src={a.dataUrl} alt={a.name} />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف قيد محاسبي" message={`سيتم حذف القيد ${toDelete?.ref} نهائياً${toDelete?.linkedType ? ' وسيعود السند المخزني المرتبط إلى حالة «بانتظار الترحيل»' : ''}. هذا الإجراء يُسجَّل في سجل الرقابة. متابعة؟`} onCancel={() => setToDelete(null)} onConfirm={doDelete} />
    </div>
  );
}

/* ============================================================
   دليل الحسابات
============================================================ */
export function ChartScreen() {
  const { db, update, toast, currentUser } = useStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [toDelete, setToDelete] = useState<Account | null>(null);
  const canManage = currentUser ? can(currentUser.role, 'accounting.create') : false;

  const childrenOf = (pid?: string) => db.accounts.filter((a) => (a.parentId ?? '') === (pid ?? '')).sort((a, b) => a.code.localeCompare(b.code));
  const hasLines = (id: string) => db.journals.some((j) => j.lines.some((l) => l.accountId === id));

  const [form, setForm] = useState({ code: '', name: '', type: 'asset' as AccountType, parentId: '' });
  const openCreate = () => { setEditing(null); setForm({ code: '', name: '', type: 'asset', parentId: '' }); setModalOpen(true); };
  const openEdit = (a: Account) => { setEditing(a); setForm({ code: a.code, name: a.name, type: a.type, parentId: a.parentId ?? '' }); setModalOpen(true); };

  const save = () => {
    if (!form.code.trim() || !form.name.trim()) { toast('أدخل رمز الحساب واسمه', 'error'); return; }
    if (db.accounts.some((a) => a.code === form.code.trim() && a.id !== editing?.id)) { toast('رمز الحساب مستخدم مسبقاً', 'error'); return; }
    update((draft) => {
      if (editing) {
        draft.accounts = draft.accounts.map((a) => (a.id === editing.id ? { ...a, code: form.code.trim(), name: form.name.trim(), type: form.type, parentId: form.parentId || undefined } : a));
      } else {
        draft.accounts.push({ id: uid('acc'), code: form.code.trim(), name: form.name.trim(), type: form.type, parentId: form.parentId || undefined });
      }
    }, { action: editing ? 'تعديل' : 'إنشاء', entity: 'حساب', entityId: editing?.id, details: `${form.code} ${form.name}` });
    toast('تم حفظ الحساب في دليل الحسابات');
    setModalOpen(false);
  };

  const doDelete = () => {
    if (!toDelete) return;
    update((draft) => { draft.accounts = draft.accounts.filter((a) => a.id !== toDelete.id); }, { action: 'حذف', entity: 'حساب', entityId: toDelete.id, details: `${toDelete.code} ${toDelete.name}` });
    toast('تم حذف الحساب');
    setToDelete(null);
  };

  const renderTree = (parentId: string | undefined, depth: number): React.ReactNode =>
    childrenOf(parentId).map((a) => (
      <div key={a.id}>
        <div className={`acc-tree-row ${depth === 0 ? 'root' : ''}`} style={{ marginInlineStart: depth * 26 }}>
          <span className="acc-code">{a.code}</span>
          <span style={{ fontWeight: depth === 0 ? 900 : 700, fontSize: 14 }}>{a.name}</span>
          <Badge tone={a.type === 'asset' ? 'blue' : a.type === 'liability' ? 'amber' : a.type === 'equity' ? 'purple' as never : a.type === 'revenue' ? 'green' : 'red'}>{TYPE_NAMES[a.type]}</Badge>
          {a.partyId && <span className="small muted">{partyName(db, a.partyId)}</span>}
          <span className="acc-bal">{fmtBalance(accountBalance(db, a.id))}</span>
          {canManage && depth > 0 && (
            <span className="row-actions">
              <button className="icon-btn" onClick={() => openEdit(a)}><Pencil size={14} /></button>
              {!hasLines(a.id) && childrenOf(a.id).length === 0 && <button className="icon-btn red" onClick={() => setToDelete(a)}><Trash2 size={14} /></button>}
            </span>
          )}
        </div>
        {renderTree(a.id, depth + 1)}
      </div>
    ));

  return (
    <div className="page-enter">
      <PageHeader
        icon={<Landmark size={24} />}
        title="دليل الحسابات"
        subtitle="شجرة حسابات مرنة: الأصول، الخصوم، حقوق الملكية، الإيرادات، المصروفات — مع حسابات فرعية للموردين والعملاء والصناديق والبنوك"
        actions={canManage ? <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> حساب جديد</button> : undefined}
      />
      <div className="card">
        {renderTree(undefined, 0)}
        <p className="small muted mt-14">الأرصدة المعروضة = مجموع المدين − الدائن لكل حساب. تُربط حسابات الموردين والعملاء الفرعية تلقائياً من شاشة القوائم/الأطراف في الإعدادات.</p>
      </div>

      <Modal open={modalOpen} title={editing ? 'تعديل حساب' : 'حساب جديد'} onClose={() => setModalOpen(false)}>
        <div className="form-grid">
          <Field label="رمز الحساب"><input className="inp" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="مثال: 1125" dir="ltr" /></Field>
          <Field label="اسم الحساب"><input className="inp" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="التصنيف">
            <select className="inp" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as AccountType })}>
              <option value="asset">الأصول</option><option value="liability">الخصوم</option><option value="equity">حقوق الملكية</option><option value="revenue">الإيرادات</option><option value="expense">المصروفات</option>
            </select>
          </Field>
          <Field label="الحساب الأب">
            <select className="inp" value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })}>
              <option value="">(بدون — رئيسي)</option>
              {sortedAccounts(db).filter((a) => a.id !== editing?.id).map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={save}><CircleCheck size={16} /> حفظ الحساب</button>
          <button className="btn btn-ghost" onClick={() => setModalOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف حساب" message={`حذف الحساب ${toDelete?.code} — ${toDelete?.name}؟ لا يمكن التراجع.`} onCancel={() => setToDelete(null)} onConfirm={doDelete} />
    </div>
  );
}

/* ============================================================
   المصروفات التشغيلية
============================================================ */
export function ExpensesScreen() {
  const { db, update, toast, currentUser } = useStore();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [toDelete, setToDelete] = useState<Expense | null>(null);
  const canCreate = currentUser ? can(currentUser.role, 'accounting.create') : false;

  const rows = useMemo(() => {
    const sorted = [...db.expenses].sort((a, b) => b.date.localeCompare(a.date));
    if (!search.trim()) return sorted;
    const q = search.trim().toLowerCase();
    return sorted.filter((e) => `${e.category} ${e.description} ${e.allocateItem}`.toLowerCase().includes(q));
  }, [db, search]);

  const ym = todayISO().slice(0, 7);
  const monthTotal = db.expenses.filter((e) => e.date.startsWith(ym)).reduce((s, e) => s + toBase(db, e.amount, e.currency, e.date), 0);
  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of db.expenses) map.set(e.category, (map.get(e.category) ?? 0) + toBase(db, e.amount, e.currency, e.date));
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [db]);

  const emptyForm = (): Partial<Expense> => ({ date: todayISO(), category: 'ثلج', description: '', amount: 0, currency: 'YER', payFrom: 'acc_cash', allocateItem: '', notes: '' });
  const [form, setForm] = useState<Partial<Expense>>(emptyForm());
  const openCreate = () => { setEditing(null); setForm(emptyForm()); setModalOpen(true); };
  const openEdit = (e: Expense) => { setEditing(e); setForm({ ...e }); setModalOpen(true); };

  const save = () => {
    if (!form.description?.trim() || !(Number(form.amount) > 0)) { toast('أدخل الوصف والمبلغ', 'error'); return; }
    if (isLocked(db, form.date ?? '') || (editing && isLocked(db, editing.date))) { toast('الفترة المحاسبية مقفلة — لا يمكن تسجيل مصروف فيها', 'error'); return; }
    update((draft) => {
      const base = Math.round(toBase(draft, Number(form.amount), form.currency ?? 'YER', form.date ?? todayISO()));
      if (editing?.journalId) draft.journals = draft.journals.filter((j) => j.id !== editing.journalId);
      const jid = uid('j');
      draft.counters.journal += 1;
      draft.journals.push({
        id: jid, date: form.date ?? todayISO(), ref: `JV-${draft.counters.journal}`, type: 'expense', currency: form.currency ?? 'YER',
        description: `${form.description} — ${form.category}`,
        lines: [
          { accountId: expenseAccountId(draft, form.category ?? 'أخرى'), debit: base, credit: 0 },
          { accountId: form.payFrom ?? 'acc_cash', debit: 0, credit: base },
        ],
        attachments: [], createdBy: currentUser?.id ?? '',
      });
      if (editing) {
        draft.expenses = draft.expenses.map((e) => (e.id === editing.id ? { ...e, ...form, amount: Number(form.amount), journalId: jid } : e));
      } else {
        draft.expenses.push({
          id: uid('e'), date: form.date ?? todayISO(), category: form.category ?? 'أخرى', description: form.description!.trim(),
          amount: Number(form.amount), currency: form.currency ?? 'YER', payFrom: form.payFrom ?? 'acc_cash',
          allocateItem: form.allocateItem ?? '', notes: form.notes ?? '', journalId: jid, createdBy: currentUser?.id ?? '',
        });
      }
    }, { action: editing ? 'تعديل' : 'إنشاء', entity: 'مصروف تشغيلي', entityId: editing?.id, details: `${form.category} — ${form.description}` });
    toast('تم تسجيل المصروف وترحيله محاسبياً فوراً');
    setModalOpen(false);
  };

  const doDelete = () => {
    if (!toDelete) return;
    if (isLocked(db, toDelete.date)) { toast('لا يمكن حذف مصروف من فترة محاسبية مقفلة', 'error'); return; }
    update((draft) => {
      if (toDelete.journalId) draft.journals = draft.journals.filter((j) => j.id !== toDelete.journalId);
      draft.expenses = draft.expenses.filter((e) => e.id !== toDelete.id);
    }, { action: 'حذف', entity: 'مصروف تشغيلي', entityId: toDelete.id, details: toDelete.description });
    toast('تم حذف المصروف وقيده المحاسبي');
    setToDelete(null);
  };

  return (
    <div className="page-enter">
      <PageHeader
        icon={<TrendingDown size={24} />}
        title="المصروفات والتشغيل"
        subtitle="ثلج، تغليف، كراتين، نقل، عمالة، كهرباء — مع تحميلها على تكلفة صنف محدد لمعرفة صافي الربح الفعلي"
        actions={canCreate ? <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> مصروف جديد</button> : undefined}
      />
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))' }}>
        <div className="kpi-card"><div className="kpi-icon tone-gold-bg"><Wallet size={20} /></div><div className="kpi-value">{money(monthTotal)}</div><div className="kpi-label">مصروفات الشهر (ريال)</div></div>
        <div className="kpi-card"><div className="kpi-icon tone-navy-bg"><TrendingDown size={20} /></div><div className="kpi-value">{fmtNum(db.expenses.length)}</div><div className="kpi-label">سند مصروف مسجل</div></div>
      </div>
      <div className="card mb-14">
        <div className="card-title"><Coins size={18} /> التوزيع حسب النوع (كل الفترات — بالريال)</div>
        <div className="chip-wrap">
          {byCategory.map(([cat, val]) => <span key={cat} className="list-chip">{cat}: <b>{money(val)}</b></span>)}
          {byCategory.length === 0 && <span className="muted small">لا مصروفات بعد</span>}
        </div>
      </div>
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="بحث في المصروفات أو الصنف المحمّل…" />
        <span className="spacer" /><Badge tone="gray">{rows.length} مصروف</Badge>
      </div>
      {rows.length === 0 ? (
        <div className="card"><EmptyState icon={<Wallet size={30} />} title="لا مصروفات مسجلة" desc="سجّل مصروفات الثلج والتغليف والنقل والعمالة وسيُرحَّل كل مصروف محاسبياً تلقائياً." /></div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>التاريخ</th><th>النوع</th><th>البيان</th><th>المبلغ</th><th>بالريال</th><th>مدفوع من</th><th>محمّل على صنف</th><th>إجراءات</th></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td>{fmtDateShort(e.date)}</td>
                  <td><Badge tone="amber">{e.category}</Badge></td>
                  <td>{e.description}{e.notes && <span className="small muted" style={{ display: 'block' }}>{e.notes}</span>}</td>
                  <td className="num">{fmtNum(e.amount)} {e.currency}</td>
                  <td className="num">{money(toBase(db, e.amount, e.currency, e.date))}</td>
                  <td>{db.accounts.find((a) => a.id === e.payFrom)?.name ?? '—'}</td>
                  <td>{e.allocateItem ? <Badge tone="teal">{e.allocateItem}</Badge> : <span className="muted small">غير موزع</span>}</td>
                  <td>
                    <div className="row-actions">
                      {canCreate && <button className="icon-btn" onClick={() => openEdit(e)}><Pencil size={15} /></button>}
                      {canCreate && <button className="icon-btn red" onClick={() => setToDelete(e)}><Trash2 size={15} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? 'تعديل مصروف' : 'مصروف تشغيلي جديد'} subtitle="يُنشأ قيد محاسبي تلقائي: مدين حساب المصروف / دائن الصندوق أو البنك" onClose={() => setModalOpen(false)} wide>
        <div className="form-grid">
          <Field label="التاريخ"><input type="date" className="inp" value={form.date ?? todayISO()} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="نوع المصروف"><ComboSelect value={form.category ?? ''} onChange={(v) => setForm({ ...form, category: v })} options={EXPENSE_CATEGORIES} /></Field>
          <Field label="البيان"><input className="inp" value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="مثال: شراء ثلج لدفعة التبانة" /></Field>
          <Field label="المبلغ"><input type="number" min="0" step="any" className="inp" value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} /></Field>
          <Field label="العملة"><select className="inp" value={form.currency ?? 'YER'} onChange={(e) => setForm({ ...form, currency: e.target.value })}>{Array.from(new Set(db.rates.map((r) => r.code))).map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="مدفوع من"><AccountSelect db={db} value={form.payFrom ?? 'acc_cash'} onChange={(v) => setForm({ ...form, payFrom: v })} filterType="asset" /></Field>
          <Field label="تحميل التكلفة على صنف (اختياري)" hint="لحساب صافي ربح كل صنف في التقارير">
            <select className="inp" value={form.allocateItem ?? ''} onChange={(e) => setForm({ ...form, allocateItem: e.target.value })}>
              <option value="">غير موزّع على صنف</option>
              {db.lists.items.map((i) => <option key={i} value={i}>{i}</option>)}
            </select>
          </Field>
          <Field label="ملاحظات"><input className="inp" value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        </div>
        <div className="callout callout-info mt-14"><Scale size={16} /><span>القيمة بالريال اليمني: <b>{money(toBase(db, Number(form.amount || 0), form.currency ?? 'YER', form.date ?? todayISO()))}</b> — ستظهر في سطور القيد المرتبط وتُحمَّل على تكلفة الصنف المحدد إن وُجد.</span></div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={save}><CircleCheck size={16} /> حفظ وترحيل المصروف</button>
          <button className="btn btn-ghost" onClick={() => setModalOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف مصروف" message={`حذف المصروف «${toDelete?.description}» وقيدُه المحاسبي المرتبط؟`} onCancel={() => setToDelete(null)} onConfirm={doDelete} />
    </div>
  );
}

/* ============================================================
   التقارير المالية
============================================================ */
type ReportTab = 'statement' | 'trial' | 'income' | 'balance' | 'itemprofit' | 'aging' | 'cashflow';

export function ReportsScreen({ routeParam }: { routeParam?: RouteParam }) {
  const { db, currentUser } = useStore();
  const [tab, setTab] = useState<ReportTab>((routeParam?.reportTab as ReportTab) || 'statement');
  const [partyId, setPartyId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [agingAsOf, setAgingAsOf] = useState(todayISO());
  const [agingSide, setAgingSide] = useState<'all' | 'receivable' | 'payable'>('all');
  const [cashMonths, setCashMonths] = useState(6);
  const [openAgingParty, setOpenAgingParty] = useState<string | null>(null);
  useEffect(() => { if (routeParam?.reportTab) setTab(routeParam.reportTab as ReportTab); }, [routeParam?.reportTab]);

  const allowed = currentUser ? can(currentUser.role, 'reports.view') : false;
  const party = db.parties.find((p) => p.id === partyId);

  const statement = useMemo(() => {
    if (!party) return { lines: [] as { date: string; ref: string; desc: string; debit: number; credit: number; bal: number }[], totalD: 0, totalC: 0, closing: 0 };
    const raw: { date: string; ref: string; desc: string; debit: number; credit: number }[] = [];
    for (const j of db.journals) {
      if (from && j.date < from) continue;
      if (to && j.date > to) continue;
      for (const l of j.lines) if (l.accountId === party.accountId) raw.push({ date: j.date, ref: j.ref, desc: j.description, debit: l.debit, credit: l.credit });
    }
    raw.sort((a, b) => a.date.localeCompare(b.date));
    let bal = 0;
    const lines = raw.map((r) => { bal += r.debit - r.credit; return { ...r, bal }; });
    return { lines, totalD: raw.reduce((s, r) => s + r.debit, 0), totalC: raw.reduce((s, r) => s + r.credit, 0), closing: bal };
  }, [db, party, from, to]);

  const trial = useMemo(() => {
    const rows = sortedAccounts(db).map((a) => {
      let d = 0, c = 0;
      for (const j of db.journals) for (const l of j.lines) if (l.accountId === a.id) { d += l.debit; c += l.credit; }
      return { a, d, c, bal: d - c };
    }).filter((r) => r.d > 0 || r.c > 0);
    return { rows, td: rows.reduce((s, r) => s + r.d, 0), tc: rows.reduce((s, r) => s + r.c, 0) };
  }, [db]);

  const income = useMemo(() => {
    const byType = (t: AccountType) => sortedAccounts(db).filter((a) => a.type === t).map((a) => ({ a, val: t === 'revenue' ? -accountBalance(db, a.id) : accountBalance(db, a.id) })).filter((r) => r.val !== 0);
    const rev = byType('revenue'); const exp = byType('expense');
    const totalRev = rev.reduce((s, r) => s + r.val, 0); const totalExp = exp.reduce((s, r) => s + r.val, 0);
    return { rev, exp, totalRev, totalExp, net: totalRev - totalExp };
  }, [db]);

  const balance = useMemo(() => {
    const byType = (t: AccountType, sign: 1 | -1) =>
      sortedAccounts(db).filter((a) => a.type === t).map((a) => ({ a, val: sign * accountBalance(db, a.id) })).filter((r) => r.val !== 0);
    const assets = byType('asset', 1); const liabs = byType('liability', -1); const equity = byType('equity', -1);
    const tA = assets.reduce((s, r) => s + r.val, 0);
    const tL = liabs.reduce((s, r) => s + r.val, 0) + equity.reduce((s, r) => s + r.val, 0) + income.net;
    return { assets, liabs, equity, tA, tL, balanced: Math.abs(tA - tL) < 1 };
  }, [db, income.net]);

  const itemProfit = useMemo(() => {
    const items = Array.from(new Set([...db.receipts.map((r) => r.item), ...db.issuances.map((i) => i.item)]));
    return items.map((item) => {
      const sales = db.issuances.filter((i) => i.item === item && i.unitPrice > 0).reduce((s, i) => s + toBase(db, i.qty * i.unitPrice, i.currency, i.date), 0);
      const purchases = db.receipts.filter((r) => r.item === item && r.unitPrice > 0).reduce((s, r) => s + toBase(db, r.qty * r.unitPrice, r.currency, r.date), 0);
      const expenses = db.expenses.filter((e) => e.allocateItem === item).reduce((s, e) => s + toBase(db, e.amount, e.currency, e.date), 0);
      const soldQty = db.issuances.filter((i) => i.item === item).reduce((s, i) => s + i.qty, 0);
      return { item, sales, purchases, expenses, net: sales - purchases - expenses, soldQty };
    }).sort((a, b) => b.net - a.net);
  }, [db]);

  const aging = useMemo(() => agingReport(db, agingAsOf), [db, agingAsOf]);
  const cash = useMemo(() => cashFlowReport(db, cashMonths, agingAsOf), [db, cashMonths, agingAsOf]);

  if (!allowed) {
    return (
      <div className="page-enter">
        <PageHeader icon={<FileText size={24} />} title="التقارير المالية" />
        <div className="card"><EmptyState icon={<Lock size={30} />} title="صلاحية مقيدة" desc="التقارير المالية متاحة للمدير والمحاسب فقط حسب مصفوفة الصلاحيات (RBAC). اطلب تفعيل الصلاحية من المدير العام في الإعدادات." /></div>
      </div>
    );
  }

  const printStatement = () => {
    if (!party) return;
    printSheet(`كشف حساب — ${party.name}`, `${db.settings.establishmentName} · ${party.kind === 'customer' ? 'عميل' : 'مورد'} · ${from || 'البداية'} ← ${to || 'اليوم'}`,
      ['التاريخ', 'المرجع', 'البيان', 'مدين', 'دائن', 'الرصيد'],
      statement.lines.map((l) => [fmtDateShort(l.date), l.ref, l.desc, l.debit ? money(l.debit) : '', l.credit ? money(l.credit) : '', fmtBalance(l.bal)]),
      ['', '', 'الإجمالي / الرصيد الختامي', money(statement.totalD), money(statement.totalC), fmtBalance(statement.closing)]);
  };

  const shareWhatsApp = () => {
    if (!party) return;
    const phone = party.phone.replace(/[^\d]/g, '');
    const head = `كشف حساب ${party.name} — ${db.settings.establishmentName}%0Aالرصيد الختامي: ${fmtBalance(statement.closing)}%0Aإجمالي مدين: ${money(statement.totalD)} | دائن: ${money(statement.totalC)}`;
    const last = statement.lines.slice(-5).map((l) => `${l.ref} ${fmtDateShort(l.date)}: ${l.debit ? money(l.debit) + ' مدين' : money(l.credit) + ' دائن'}`).join('%0A');
    window.open(`https://wa.me/${phone.startsWith('967') || phone.length > 9 ? phone : '967' + phone}?text=${head}%0A%0Aآخر الحركات:%0A${encodeURIComponent(last).replace(/%0A/g, '%0A')}`, '_blank');
  };

  const tabs: { id: ReportTab; label: string; icon: React.ReactNode }[] = [
    { id: 'statement', label: 'كشف حساب مورد / عميل', icon: <FileText size={15} /> },
    { id: 'trial', label: 'ميزان المراجعة', icon: <Scale size={15} /> },
    { id: 'income', label: 'قائمة الدخل', icon: <TrendingUp size={15} /> },
    { id: 'balance', label: 'الميزانية العمومية', icon: <Landmark size={15} /> },
    { id: 'itemprofit', label: 'ربحية الأصناف', icon: <Coins size={15} /> },
    { id: 'aging', label: 'أعمار الذمم', icon: <Hourglass size={15} /> },
    { id: 'cashflow', label: 'القائمة النقدية', icon: <Wallet size={15} /> },
  ];

  return (
    <div className="page-enter">
      <PageHeader icon={<FileText size={24} />} title="التقارير المالية" subtitle="كشوف حسابات، ميزان مراجعة، قائمة دخل، ميزانية عمومية وربحية أصناف — قابلة للتصدير والمشاركة" />
      <div className="tabs">
        {tabs.map((t) => <button key={t.id} className={`tab-btn ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>{t.icon}{t.label}</button>)}
      </div>

      {tab === 'statement' && (
        <div className="report-box anim-rise">
          <div className="report-head">
            <h3>كشف حساب تفصيلي (مع رصيد جارٍ)</h3>
            <div className="flex gap-8" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-ghost btn-sm" onClick={printStatement} disabled={!party}><FileText size={14} /> طباعة / PDF</button>
              {party && <button className="btn btn-ghost btn-sm" onClick={() => exportExcel(`كشف حساب ${party.name}`, ['التاريخ', 'المرجع', 'البيان', 'مدين', 'دائن', 'الرصيد'], statement.lines.map((l) => [l.date, l.ref, l.desc, l.debit, l.credit, l.bal]))}><FileSpreadsheet size={14} /> Excel</button>}
              {party && <button className="btn btn-gold btn-sm" onClick={shareWhatsApp}><MessageCircle size={14} /> مشاركة واتساب</button>}
            </div>
          </div>
          <div className="form-grid" style={{ marginBottom: 16 }}>
            <Field label="المورد / العميل"><PartySelect kinds={['supplier', 'customer', 'both']} value={partyId} onChange={setPartyId} placeholder="اختر الطرف…" /></Field>
            <Field label="من تاريخ"><input type="date" className="inp" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="إلى تاريخ"><input type="date" className="inp" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
          {!party ? (
            <EmptyState icon={<FileText size={28} />} title="اختر مورداً أو عميلاً" desc="سيعرض النظام كشف حسابه التفصيلي مع الرصيد الجاري بعد كل حركة وإمكانية المشاركة عبر واتساب كـ PDF." />
          ) : statement.lines.length === 0 ? (
            <EmptyState icon={<FileText size={28} />} title="لا حركات في الفترة" desc={`لا توجد قيود على حساب ${party.name} ضمن الفترة المحددة.`} />
          ) : (
            <>
              <div className="flex gap-12 mb-14" style={{ flexWrap: 'wrap' }}>
                <Badge tone="blue">إجمالي مدين: {money(statement.totalD)}</Badge>
                <Badge tone="amber">إجمالي دائن: {money(statement.totalC)}</Badge>
                <Badge tone={statement.closing >= 0 ? 'green' : 'red'}>الرصيد الختامي: {fmtBalance(statement.closing)}</Badge>
                {party.phone && <Badge tone="gray">واتساب: <span dir="ltr">{party.phone}</span></Badge>}
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>التاريخ</th><th>المرجع</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد الجاري</th></tr></thead>
                  <tbody>
                    {statement.lines.map((l, i) => (
                      <tr key={i}><td>{fmtDateShort(l.date)}</td><td><span className="doc-ref">{l.ref}</span></td><td>{l.desc}</td><td className="num">{l.debit ? money(l.debit) : '—'}</td><td className="num">{l.credit ? money(l.credit) : '—'}</td><td className="num">{fmtBalance(l.bal)}</td></tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan={3}>الإجمالي والرصيد الختامي</td><td className="num">{money(statement.totalD)}</td><td className="num">{money(statement.totalC)}</td><td className="num">{fmtBalance(statement.closing)}</td></tr></tfoot>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'trial' && (
        <div className="report-box anim-rise">
          <div className="report-head">
            <h3>ميزان المراجعة — {db.settings.establishmentName}</h3>
            <div className="flex gap-8">
              <button className="btn btn-ghost btn-sm" onClick={() => printSheet('ميزان المراجعة', db.settings.establishmentName, ['الرمز', 'الحساب', 'التصنيف', 'مدين', 'دائن', 'الرصيد'], trial.rows.map((r) => [r.a.code, r.a.name, TYPE_NAMES[r.a.type], money(r.d), money(r.c), fmtBalance(r.bal)]), ['', '', 'الإجمالي', money(trial.td), money(trial.tc), ''])}><FileText size={14} /> PDF</button>
              <button className="btn btn-ghost btn-sm" onClick={() => exportExcel('ميزان المراجعة', ['الرمز', 'الحساب', 'التصنيف', 'مدين', 'دائن', 'الرصيد'], trial.rows.map((r) => [r.a.code, r.a.name, TYPE_NAMES[r.a.type], r.d, r.c, r.bal]))}><FileSpreadsheet size={14} /> Excel</button>
            </div>
          </div>
          <Badge tone={Math.abs(trial.td - trial.tc) < 1 ? 'green' : 'red'}>{Math.abs(trial.td - trial.tc) < 1 ? 'الميزان متوازن' : `فرق ${money(Math.abs(trial.td - trial.tc))}`}</Badge>
          <div className="table-wrap mt-14">
            <table className="data">
              <thead><tr><th>الرمز</th><th>الحساب</th><th>التصنيف</th><th>مجموع مدين</th><th>مجموع دائن</th><th>الرصيد</th></tr></thead>
              <tbody>
                {trial.rows.map((r) => (
                  <tr key={r.a.id}><td className="num">{r.a.code}</td><td><b>{r.a.name}</b></td><td>{TYPE_NAMES[r.a.type]}</td><td className="num">{r.d ? money(r.d) : '—'}</td><td className="num">{r.c ? money(r.c) : '—'}</td><td className="num">{fmtBalance(r.bal)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>الإجمالي العام</td><td className="num">{money(trial.td)}</td><td className="num">{money(trial.tc)}</td><td /></tr></tfoot>
            </table>
          </div>
        </div>
      )}

      {tab === 'income' && (
        <div className="report-box anim-rise">
          <div className="report-head">
            <h3>قائمة الدخل (الأرباح والخسائر)</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => printSheet('قائمة الدخل', db.settings.establishmentName, ['البند', 'المبلغ (ريال)'], [
              ...income.rev.map((r) => [r.a.name, money(r.val)]), ['إجمالي الإيرادات', money(income.totalRev)],
              ...income.exp.map((r) => [r.a.name, money(-r.val)]), ['إجمالي المصروفات', money(income.totalExp)], ['صافي الربح / (الخسارة)', money(income.net)],
            ])}><FileText size={14} /> PDF</button>
          </div>
          <div className="grid-2">
            <div>
              <h4 className="mb-14" style={{ color: '#047857' }}>الإيرادات</h4>
              {income.rev.map((r) => <div key={r.a.id} className="top-list-item"><span style={{ flex: 1 }}>{r.a.name} <span className="small muted">({r.a.code})</span></span><b className="num up">{money(r.val)}</b></div>)}
              <div className="top-list-item"><b style={{ flex: 1 }}>إجمالي الإيرادات</b><b className="num up">{money(income.totalRev)}</b></div>
            </div>
            <div>
              <h4 className="mb-14" style={{ color: '#b91c1c' }}>المصروفات</h4>
              {income.exp.map((r) => <div key={r.a.id} className="top-list-item"><span style={{ flex: 1 }}>{r.a.name} <span className="small muted">({r.a.code})</span></span><b className="num down">{money(r.val)}</b></div>)}
              <div className="top-list-item"><b style={{ flex: 1 }}>إجمالي المصروفات</b><b className="num down">{money(income.totalExp)}</b></div>
            </div>
          </div>
          <div className="card mt-14 text-center" style={{ background: income.net >= 0 ? 'linear-gradient(120deg,#ecfdf5,#fff)' : 'linear-gradient(120deg,#fef2f2,#fff)' }}>
            <div className="muted" style={{ fontWeight: 800 }}>صافي ربح الفترة</div>
            <div style={{ fontSize: 30, fontWeight: 900 }} className={income.net >= 0 ? 'up' : 'down'}>{money(income.net)} ريال</div>
          </div>
        </div>
      )}

      {tab === 'balance' && (
        <div className="report-box anim-rise">
          <div className="report-head">
            <h3>الميزانية العمومية</h3>
            <Badge tone={balance.balanced ? 'green' : 'red'}>{balance.balanced ? 'الميزانية متوازنة' : 'غير متوازنة — راجع القيود'}</Badge>
          </div>
          <div className="grid-2">
            <div>
              <h4 className="mb-14" style={{ color: '#075985' }}>الأصول</h4>
              {balance.assets.map((r) => <div key={r.a.id} className="top-list-item"><span style={{ flex: 1 }}>{r.a.name} <span className="small muted">({r.a.code})</span></span><b className="num">{money(r.val)}</b></div>)}
              <div className="top-list-item"><b style={{ flex: 1 }}>إجمالي الأصول</b><b className="num">{money(balance.tA)}</b></div>
            </div>
            <div>
              <h4 className="mb-14" style={{ color: '#92400e' }}>الخصوم وحقوق الملكية</h4>
              {balance.liabs.map((r) => <div key={r.a.id} className="top-list-item"><span style={{ flex: 1 }}>{r.a.name} <span className="small muted">({r.a.code})</span></span><b className="num">{money(r.val)}</b></div>)}
              {balance.equity.map((r) => <div key={r.a.id} className="top-list-item"><span style={{ flex: 1 }}>{r.a.name} <span className="small muted">({r.a.code})</span></span><b className="num">{money(r.val)}</b></div>)}
              <div className="top-list-item"><span style={{ flex: 1 }}>صافي ربح الفترة (غير مقفل)</span><b className={`num ${income.net >= 0 ? 'up' : 'down'}`}>{money(income.net)}</b></div>
              <div className="top-list-item"><b style={{ flex: 1 }}>الإجمالي</b><b className="num">{money(balance.tL)}</b></div>
            </div>
          </div>
        </div>
      )}

      {tab === 'itemprofit' && (
        <div className="report-box anim-rise">
          <div className="report-head"><h3>صافي ربح كل صنف</h3><span className="small muted">المبيعات − المشتريات − المصروفات المحمّلة على الصنف (بالريال)</span></div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>الصنف</th><th>الكمية المباعة</th><th>مبيعات</th><th>مشتريات</th><th>مصروفات محمّلة</th><th>صافي الربح</th></tr></thead>
              <tbody>
                {itemProfit.map((r) => (
                  <tr key={r.item}><td><b>{r.item}</b></td><td className="num">{fmtKg(r.soldQty)} كغ</td><td className="num up">{money(r.sales)}</td><td className="num">{money(r.purchases)}</td><td className="num down">{money(r.expenses)}</td><td><Badge tone={r.net >= 0 ? 'green' : 'red'}>{money(r.net)} ريال</Badge></td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted mt-14">المصروفات غير الموزعة على صنف محدد تُعرض مجمّعة في قائمة الدخل ولا تُحمَّل هنا — وزّعها من شاشة المصروفات بحقل «تحميل التكلفة على صنف».</p>
        </div>
      )}

      {tab === 'aging' && (
        <div className="report-box anim-rise">
          <div className="report-head">
            <h3>أعمار الذمم — المستحقات والمطلوبات حسب عمر الدين</h3>
            <div className="flex gap-8" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => printSheet(
                'تقرير أعمار الذمم',
                `${db.settings.establishmentName} — حتى تاريخ ${fmtDateShort(agingAsOf)} (تسوية FIFO)`,
                ['الطرف', 'النوع', ...AGING_BUCKETS.map((b) => b.label), 'الإجمالي', 'أقدم فاتورة', 'العمر (يوم)'],
                [...(agingSide !== 'payable' ? aging.receivables.map((p) => [`${p.partyName}`, 'عميل / ذمة مدينة', ...p.buckets.map((v) => (v ? money(v) : '')), money(p.balance), fmtDateShort(p.oldestDate), p.oldestDays]) : []),
                 ...(agingSide !== 'receivable' ? aging.payables.map((p) => [`${p.partyName}`, 'مورد / ذمة دائنة', ...p.buckets.map((v) => (v ? money(v) : '')), money(p.balance), fmtDateShort(p.oldestDate), p.oldestDays]) : [])],
                ['الإجمالي', '', ...AGING_BUCKETS.map((_, i) => money(aging.recTotals.buckets[i] + aging.payTotals.buckets[i])), money(aging.recTotals.balance + aging.payTotals.balance), '', ''],
              )}><FileText size={14} /> طباعة / PDF</button>
              <button className="btn btn-ghost btn-sm" onClick={() => exportExcel('أعمار الذمم', ['الطرف', 'النوع', 'الرصيد', ...AGING_BUCKETS.map((b) => b.label), 'أقدم فاتورة', 'العمر (يوم)'],
                [...aging.receivables.map((p) => [p.partyName, 'عميل', p.balance, ...p.buckets, p.oldestDate, p.oldestDays]),
                 ...aging.payables.map((p) => [p.partyName, 'مورد', p.balance, ...p.buckets, p.oldestDate, p.oldestDays])])}><FileSpreadsheet size={14} /> Excel</button>
            </div>
          </div>

          <div className="form-grid" style={{ marginBottom: 16 }}>
            <Field label="التقرير حتى تاريخ"><input type="date" className="inp" value={agingAsOf} onChange={(e) => setAgingAsOf(e.target.value || todayISO())} /></Field>
            <Field label="طبيعة الذمة">
              <select className="inp" value={agingSide} onChange={(e) => setAgingSide(e.target.value as typeof agingSide)}>
                <option value="all">الاثنان معاً</option>
                <option value="receivable">ذمم مدينة (عملاء)</option>
                <option value="payable">ذمم دائنة (موردون)</option>
              </select>
            </Field>
          </div>

          <div className="callout callout-info">
            <Info size={16} />
            <span>تُسوّى الدفعات والتحصيلات بأقدم الفواتير أولاً (FIFO)، ثم تُوزَّع الذمم المفتوحة على الشرائح العمرية حسب تاريخ الفاتورة. الزبائن المتأخرون يظهرون في الشرائح الحمراء (٦١ يومًا وأكثر) — تواصل معهم مباشرة من زر الواتساب.</span>
          </div>

          {[
            { title: 'الذمم المدينة (مستحقات لنا على العملاء)', kind: 'receivable' as const, rows: aging.receivables, totals: aging.recTotals, tone: 'green' as const },
            { title: 'الذمم الدائنة (مستحقات علينا للموردين)', kind: 'payable' as const, rows: aging.payables, totals: aging.payTotals, tone: 'amber' as const },
          ].filter((sec) => agingSide === 'all' || agingSide === sec.kind).map((sec) => (
            <div key={sec.kind} style={{ marginBottom: 22 }}>
              <div className="flex items-center gap-8 mb-14" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
                <h4 style={{ fontSize: 15, fontWeight: 900, display: 'flex', alignItems: 'center', gap: 8 }}>
                  {sec.kind === 'receivable' ? <ArrowDownCircle size={17} style={{ color: '#047857' }} /> : <ArrowUpCircle size={17} style={{ color: '#b45309' }} />}
                  {sec.title}
                </h4>
                <Badge tone={sec.tone}>الإجمالي: {money(sec.totals.balance)} ريال</Badge>
              </div>
              {sec.rows.length === 0 ? (
                <EmptyState icon={<Scale size={28} />} title="لا ذمم مفتوحة" desc="جميع الحسابات مسوّاة حتى هذا التاريخ." />
              ) : (
                <>
                  <div className="table-wrap">
                    <table className="data" style={{ minWidth: 780 }}>
                      <thead>
                        <tr>
                          <th>الطرف</th>
                          {AGING_BUCKETS.map((b) => <th key={b.label} className={b.from >= 61 ? 'aging-bad' : ''}>{b.label}</th>)}
                          <th>الإجمالي</th>
                          <th>أقدم فاتورة</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {sec.rows.map((p) => (
                          <Fragment key={p.partyId}>
                            <tr className={openAgingParty === p.partyId ? 'row-open' : ''}>
                              <td>
                                <b style={{ cursor: 'pointer' }} onClick={() => setOpenAgingParty(openAgingParty === p.partyId ? null : p.partyId)}>
                                  {p.partyName}
                                </b>
                                {p.oldestDays > 90 && <Badge tone="red"><AlertTriangle size={12} /> متأخرة {p.oldestDays} يوم</Badge>}
                                <span className="small muted" style={{ display: 'block' }}>{p.docs.length} فاتورة مفتوحة</span>
                              </td>
                              {p.buckets.map((v, i) => (
                                <td key={i} className="num" style={{ color: v ? (AGING_BUCKETS[i].from >= 61 ? '#b91c1c' : undefined) : '#c3d2d8' }}>
                                  {v ? money(v) : '—'}
                                </td>
                              ))}
                              <td className="num"><b>{money(p.balance)}</b></td>
                              <td className="small">{fmtDateShort(p.oldestDate)} <span className="muted">({p.oldestDays} يوم)</span></td>
                              <td>
                                <div className="row-actions">
                                  <button className="icon-btn" title="عرض الفواتير المفتوحة" onClick={() => setOpenAgingParty(openAgingParty === p.partyId ? null : p.partyId)}>
                                    <FileText size={14} />
                                  </button>
                                  {p.phone && (
                                    <a className="icon-btn" title="تذكير واتساب" target="_blank" rel="noreferrer"
                                      href={`https://wa.me/${p.phone.replace(/[^\d]/g, '')}?text=${encodeURIComponent(`تذكير ودّي من ${db.settings.establishmentName}: الرصيد المستحق على حسابكم ${money(p.balance)} ريال، أقدم فاتورة بتاريخ ${fmtDateShort(p.oldestDate)} (${p.oldestDays} يوم). نرجو التسوية، شاكرين تعاونكم.`)}`}>
                                      <Phone size={14} />
                                    </a>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {openAgingParty === p.partyId && (
                              <tr>
                                <td colSpan={AGING_BUCKETS.length + 4} style={{ background: '#f7fbfc' }}>
                                  <div className="small" style={{ fontWeight: 900, marginBottom: 8 }}>الفواتير المفتوحة — {p.partyName}</div>
                                  <table className="data" style={{ minWidth: 520 }}>
                                    <thead><tr><th>التاريخ</th><th>المرجع</th><th>البيان</th><th>المتبقي</th><th>العمر</th></tr></thead>
                                    <tbody>
                                      {p.docs.map((d, i) => (
                                        <tr key={i}>
                                          <td className="small">{fmtDateShort(d.date)}</td>
                                          <td><span className="doc-ref">{d.ref}</span></td>
                                          <td className="small">{d.description}</td>
                                          <td className="num">{money(d.amount)}</td>
                                          <td><Badge tone={d.ageDays > 90 ? 'red' : d.ageDays > 60 ? 'amber' : d.ageDays > 30 ? 'blue' : 'gray'}>{d.ageDays} يوم</Badge></td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>الإجمالي</td>
                          {sec.totals.buckets.map((v, i) => <td key={i} className="num">{money(v)}</td>)}
                          <td className="num">{money(sec.totals.balance)}</td>
                          <td colSpan={2} />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              )}
            </div>
          ))}
          <div className="grid-3" style={{ marginTop: 8 }}>
            <div className="sync-mini"><b className="up">{money(aging.recTotals.balance)}</b><span>صافي الذمم المدينة (لنا)</span></div>
            <div className="sync-mini"><b className="down">{money(aging.payTotals.balance)}</b><span>صافي الذمم الدائنة (علينا)</span></div>
            <div className="sync-mini"><b>{money(aging.recTotals.balance - aging.payTotals.balance)}</b><span>الصافي المتحقق قريباً</span></div>
          </div>
        </div>
      )}

      {tab === 'cashflow' && (
        <div className="report-box anim-rise">
          <div className="report-head">
            <h3>القائمة النقدية الشهرية (التدفقات النقدية — أساس نقدي)</h3>
            <div className="flex gap-8" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => printSheet(
                'القائمة النقدية الشهرية',
                `${db.settings.establishmentName} — ${cashMonths} أشهر حتى ${fmtDateShort(agingAsOf)} — حسابات النقدية: ${cash.cashAccounts.map((a) => a.name).join('، ') || '—'}`,
                ['الشهر', 'التدفقات الداخلة (تحصيلات)', 'التدفقات الخارجة (مدفوعات)', 'الصافي', 'الرصيد التراكمي'],
                cash.months.map((m) => [m.label, money(m.inflow), money(m.outflow), money(m.net), money(m.closing)]),
                ['الإجمالي', money(cash.totalIn), money(cash.totalOut), money(cash.totalIn - cash.totalOut), money(cash.closing)],
              )}><FileText size={14} /> طباعة / PDF</button>
              <button className="btn btn-ghost btn-sm" onClick={() => exportExcel('القائمة النقدية الشهرية', ['الشهر', 'داخل', 'خارج', 'الصافي', 'الرصيد التراكمي'],
                cash.months.map((m) => [m.label, m.inflow, m.outflow, m.net, m.closing]))}><FileSpreadsheet size={14} /> Excel</button>
            </div>
          </div>

          <div className="form-grid" style={{ marginBottom: 16 }}>
            <Field label="عدد الأشهر">
              <select className="inp" value={cashMonths} onChange={(e) => setCashMonths(Number(e.target.value))}>
                <option value={3}>آخر 3 أشهر</option>
                <option value={6}>آخر 6 أشهر</option>
                <option value={12}>آخر 12 شهراً</option>
              </select>
            </Field>
            <Field label="حتى تاريخ"><input type="date" className="inp" value={agingAsOf} onChange={(e) => setAgingAsOf(e.target.value || todayISO())} /></Field>
          </div>

          <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
            <div className="kpi-card"><div className="kpi-icon tone-navy-bg"><Wallet size={20} /></div><div className="kpi-value" style={{ fontSize: 21 }}>{money(cash.openingBalance)}</div><div className="kpi-label">الرصيد النقدي الافتتاحي</div></div>
            <div className="kpi-card"><div className="kpi-icon tone-green-bg"><ArrowDownCircle size={20} /></div><div className="kpi-value up" style={{ fontSize: 21 }}>{money(cash.totalIn)}</div><div className="kpi-label">إجمالي التحصيلات / الإيداعات</div></div>
            <div className="kpi-card"><div className="kpi-icon tone-red-bg"><ArrowUpCircle size={20} /></div><div className="kpi-value" style={{ fontSize: 21 }}>{money(cash.totalOut)}</div><div className="kpi-label">إجمالي المدفوعات</div></div>
            <div className="kpi-card"><div className="kpi-icon tone-teal-bg"><TrendingUp size={20} /></div><div className={`kpi-value ${cash.closing >= 0 ? 'up' : 'down'}`} style={{ fontSize: 21 }}>{money(cash.closing)}</div><div className="kpi-label">الرصيد النقدي الختامي</div></div>
          </div>

          <div className="callout callout-info">
            <Info size={16} />
            <span>الحسابات النقدية المرصودة: {cash.cashAccounts.length ? cash.cashAccounts.map((a) => a.name).join(' • ') : 'لا توجد حسابات نقدية معرّفة'}. لا تشمل هذه القائمة حسابات العملاء أو المخزون — تُعرض فقط حركة الصندوق والبنوك الفعلية.</span>
          </div>

          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>الشهر</th><th>الداخل (تحصيلات)</th><th>الخارج (مدفوعات)</th><th>الصافي</th><th>الرصيد التراكمي</th><th /></tr></thead>
              <tbody>
                {cash.months.map((m) => (
                  <tr key={m.ym}>
                    <td><b>{m.label}</b><span className="small muted" style={{ display: 'block' }}>{m.items.length} حركة</span></td>
                    <td className="num up">{m.inflow ? money(m.inflow) : '—'}</td>
                    <td className="num down">{m.outflow ? money(m.outflow) : '—'}</td>
                    <td className="num"><Badge tone={m.net >= 0 ? 'green' : 'red'}>{money(m.net)}</Badge></td>
                    <td className="num"><b>{money(m.closing)}</b></td>
                    <td><Badge tone={m.items.length ? 'blue' : 'gray'}>{m.items.length} حركة</Badge></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>الإجمالي</td>
                  <td className="num">{money(cash.totalIn)}</td>
                  <td className="num">{money(cash.totalOut)}</td>
                  <td className="num">{money(cash.totalIn - cash.totalOut)}</td>
                  <td className="num">{money(cash.closing)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   العملات وأسعار الصرف
============================================================ */
export function CurrenciesScreen() {
  const { db, update, toast, currentUser } = useStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);
  const canManage = currentUser ? can(currentUser.role, 'accounting.create') || can(currentUser.role, 'settings.manage') : false;
  const [form, setForm] = useState({ code: 'USD', name: '', rateToBase: 0, date: todayISO() });

  const latestByCode = useMemo(() => {
    const map = new Map<string, DB['rates'][0]>();
    for (const r of db.rates) {
      const cur = map.get(r.code);
      if (!cur || r.date > cur.date) map.set(r.code, r);
    }
    return [...map.values()];
  }, [db]);

  const openNew = () => { setEditingId(null); setForm({ code: 'USD', name: '', rateToBase: 0, date: todayISO() }); setModalOpen(true); };
  const openEdit = (r: DB['rates'][0]) => { setEditingId(r.code + r.date); setForm({ code: r.code, name: r.name, rateToBase: r.rateToBase, date: r.date }); setModalOpen(true); };

  const save = () => {
    if (!form.code.trim() || !(Number(form.rateToBase) > 0)) { toast('أدخل رمز العملة وسعر الصرف', 'error'); return; }
    if (isLocked(db, form.date)) { toast('لا يمكن تعديل أسعار صرف فترة محاسبية مقفلة', 'error'); return; }
    const name = form.name.trim() || form.code;
    update((draft) => {
      const key = (r: DB['rates'][0]) => r.code + r.date;
      if (editingId) draft.rates = draft.rates.filter((r) => key(r) !== editingId);
      draft.rates = draft.rates.filter((r) => !(r.code === form.code.trim().toUpperCase() && r.date === form.date));
      draft.rates.push({ code: form.code.trim().toUpperCase(), name, symbol: form.code.trim().toUpperCase(), rateToBase: Number(form.rateToBase), date: form.date });
    }, { action: editingId ? 'تعديل سعر صرف' : 'إضافة سعر صرف', entity: 'عملة', details: `${form.code} = ${fmtNum(Number(form.rateToBase))} ريال بتاريخ ${form.date}` });
    toast('تم حفظ سعر الصرف — ستُستخدم أحدث الأسعار عند الترحيل');
    setModalOpen(false);
  };

  const doDelete = () => {
    const rate = db.rates.find((r) => r.code + r.date === toDelete);
    if (rate && isLocked(db, rate.date)) { toast('لا يمكن حذف سعر صرف من فترة مقفلة', 'error'); setToDelete(null); return; }
    update((draft) => { draft.rates = draft.rates.filter((r) => r.code + r.date !== toDelete); }, { action: 'حذف سعر صرف', entity: 'عملة', entityId: toDelete ?? '' });
    toast('تم حذف سعر الصرف');
    setToDelete(null);
  };

  const rows = [...db.rates].sort((a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code));

  return (
    <div className="page-enter">
      <PageHeader
        icon={<Coins size={24} />}
        title="العملات وأسعار الصرف"
        subtitle="الريال اليمني عملة الأساس — دولار وريال سعودي بأسعار يومية قابلة للتعديل"
        actions={canManage ? <button className="btn btn-primary" onClick={openNew}><Plus size={17} /> إضافة سعر صرف</button> : undefined}
      />
      <div className="callout callout-info"><Coins size={17} /><span>عند تسعير أي سند بعملة أجنبية يُحوَّل المبلغ تلقائياً للريال اليمني بسعر صرف <b>تاريخ السند</b> لترحيل القيد، وتظهر فروق العملة عند التسوية الفعلية بسعر مختلف كقيد فرق عملة في الدفاتر.</span></div>

      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
        {latestByCode.map((r) => (
          <div className="kpi-card" key={r.code}>
            <div className="kpi-icon tone-navy-bg"><Coins size={20} /></div>
            <div className="kpi-value" style={{ fontSize: 21 }}>1 {r.code} = {fmtNum(r.rateToBase)} <small style={{ fontSize: 12, color: '#66808d' }}>ريال</small></div>
            <div className="kpi-label">{r.name} — آخر سعر {fmtDateShort(r.date)}</div>
            <div className="kpi-sub muted">100 {r.code} = {money(100 * r.rateToBase)} ريال</div>
          </div>
        ))}
      </div>

      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>العملة</th><th>الاسم</th><th>التاريخ</th><th>السعر (1 وحدة = ريال يمني)</th><th>إجراءات</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code + r.date}>
                <td><Badge tone="blue">{r.code}</Badge></td><td>{r.name}</td><td>{fmtDateShort(r.date)}</td>
                <td className="num">{fmtNum(r.rateToBase)}</td>
                <td>
                  {canManage && r.code !== 'YER' && (
                    <div className="row-actions">
                      <button className="icon-btn" onClick={() => openEdit(r)}><Pencil size={15} /></button>
                      <button className="icon-btn red" onClick={() => setToDelete(r.code + r.date)}><Trash2 size={15} /></button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={modalOpen} title={editingId ? 'تعديل سعر صرف' : 'إضافة سعر صرف يومي'} onClose={() => setModalOpen(false)}>
        <div className="form-grid">
          <Field label="رمز العملة"><input className="inp" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="USD" dir="ltr" /></Field>
          <Field label="اسم العملة"><input className="inp" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="دولار أمريكي" /></Field>
          <Field label="التاريخ"><input type="date" className="inp" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="السعر: 1 وحدة = كم ريال يمني؟"><input type="number" min="0" step="any" className="inp" value={form.rateToBase || ''} onChange={(e) => setForm({ ...form, rateToBase: Number(e.target.value) })} placeholder="مثال: 1610" /></Field>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={save}><CircleCheck size={16} /> حفظ سعر الصرف</button>
          <button className="btn btn-ghost" onClick={() => setModalOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف سعر صرف" message="حذف سعر الصرف لهذا التاريخ؟ سيُستخدم أقرب سعر سابق في الترحيلات المستقبلية." onCancel={() => setToDelete(null)} onConfirm={doDelete} />
    </div>
  );
}
