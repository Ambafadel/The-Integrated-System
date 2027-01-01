import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Boxes, Calculator, CheckCircle2, CircleCheck, Clock3, Download, FileSpreadsheet, Hourglass, Link2,
  Lock, Package, PackageCheck, Pencil, Plus, Printer, ReceiptText, Scale, Search, Send, Sparkles,
  Trash2, Truck, X,
} from 'lucide-react';
import { useStore } from '../store';
import {
  activeWarehouses, allocations, availableFor, can, exportExcel, fmtDateShort, fmtKg, fmtNum, isLocked,
  keyOf, linkedRemaining, mainWarehouseIdOf, money, partyName, printSheet, receiptStatus, sortByDateDesc,
  summaryRows, toBase, todayISO, uid, warehouseName,
} from '../lib';
import { Badge, ComboSelect, ConfirmDialog, EmptyState, Field, Modal, PageHeader, PartySelect, ProgressBar, SearchBox } from '../ui';
import type { DB, Issuance, PackagingVoucher, Receipt, RouteParam } from '../types';

/* ---------- ترحيل محاسبي آلي ---------- */
function nextJournalRef(draft: DB) { draft.counters.journal += 1; return `JV-${draft.counters.journal}`; }

export function postReceipt(draft: DB, r: Receipt): string | undefined {
  if (r.unitPrice <= 0 || r.postedJournalId || isLocked(draft, r.date)) return r.postedJournalId;
  const party = draft.parties.find((p) => p.id === r.supplierId);
  if (!party) return undefined;
  const amount = Math.round(toBase(draft, r.qty * r.unitPrice, r.currency, r.date));
  if (amount <= 0) return undefined;
  const jid = uid('j');
  draft.journals.push({
    id: jid, date: r.date, ref: nextJournalRef(draft), type: 'purchase', currency: r.currency,
    description: `فاتورة مشتريات آلية — سند استلام ${r.voucherNo} (${r.item} × ${fmtKg(r.qty)} كغ)${r.currency !== 'YER' ? ` — ${fmtNum(r.qty * r.unitPrice)} ${r.currency}` : ''}`,
    lines: [
      { accountId: 'acc_inventory', debit: amount, credit: 0 },
      { accountId: party.accountId, debit: 0, credit: amount },
    ],
    attachments: [], linkedType: 'receipt', linkedId: r.id, createdBy: draft.__currentUserId ?? '',
  });
  r.postedJournalId = jid;
  return jid;
}

export function postIssuance(draft: DB, x: Issuance): string | undefined {
  if (x.unitPrice <= 0 || x.postedJournalId || isLocked(draft, x.date)) return x.postedJournalId;
  const party = draft.parties.find((p) => p.id === x.partyId);
  if (!party) return undefined;
  const amount = Math.round(toBase(draft, x.qty * x.unitPrice, x.currency, x.date));
  if (amount <= 0) return undefined;
  const isExport = x.destination.includes('تصدير') || !!x.containerNo;
  const jid = uid('j');
  draft.journals.push({
    id: jid, date: x.date, ref: nextJournalRef(draft), type: 'sales', currency: x.currency,
    description: `فاتورة ${isExport ? 'تصدير' : 'مبيعات'} آلية — سند صرف ${x.voucherNo} (${x.item} × ${fmtKg(x.qty)} كغ)${x.containerNo ? ` — حاوية ${x.containerNo}` : ''} إلى ${party.name}`,
    lines: [
      { accountId: party.accountId, debit: amount, credit: 0 },
      { accountId: isExport ? 'acc_sales_export' : 'acc_sales_local', debit: 0, credit: amount },
    ],
    attachments: [], linkedType: 'issuance', linkedId: x.id, createdBy: draft.__currentUserId ?? '',
  });
  x.postedJournalId = jid;
  return jid;
}

declare module '../types' {
  interface DB { __currentUserId?: string }
}

function StatusPill({ status }: { status: 'none' | 'partial' | 'full' }) {
  if (status === 'full') return <Badge tone="green"><CheckCircle2 size={13} /> مُغلَّف بالكامل</Badge>;
  if (status === 'partial') return <Badge tone="amber"><Hourglass size={13} /> مُغلَّف جزئياً</Badge>;
  return <Badge tone="red"><AlertTriangle size={13} /> لم يُغلَّف</Badge>;
}

export function WarehouseSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const { db } = useStore();
  return (
    <select className="inp" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">اختر المخزن…</option>
      {activeWarehouses(db).map((w) => (
        <option key={w.id} value={w.id}>{w.name} — {db.branches.find((b) => b.id === w.branchId)?.name ?? ''}</option>
      ))}
    </select>
  );
}

function useHighlight(param?: RouteParam) {
  useEffect(() => {
    if (param?.highlightId) {
      setTimeout(() => document.getElementById(`row-${param.highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
    }
  }, [param?.highlightId]);
}

function ensureListValue(draft: DB, list: 'items' | 'sizes' | 'packagings', v: string) {
  const t = v.trim();
  if (t && !draft.lists[list].includes(t)) draft.lists[list].push(t);
}

const currencyOptions = (db: DB) => Array.from(new Set(db.rates.map((r) => r.code)));

/* ============================================================
   الاستلام
============================================================ */
export function ReceiptsScreen({ routeParam }: { routeParam?: RouteParam }) {
  const { db, update, toast, currentUser, activeWarehouseId } = useStore();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Receipt | null>(null);
  const [toDelete, setToDelete] = useState<Receipt | null>(null);
  useHighlight(routeParam);

  const { packedByReceipt } = useMemo(() => allocations(db), [db]);
  const canCreate = currentUser ? can(currentUser.role, 'receipts.create') : false;
  const canEdit = currentUser ? can(currentUser.role, 'receipts.create') || can(currentUser.role, 'warehouse.edit') : false;
  const canDelete = currentUser ? can(currentUser.role, 'warehouse.delete') : false;
  const canPost = currentUser ? can(currentUser.role, 'accounting.post') : false;
  const canPrice = currentUser ? can(currentUser.role, 'pricing') : false;

  const rows = useMemo(() => {
    let list = sortByDateDesc(db.receipts);
    if (activeWarehouseId && activeWarehouseId !== 'all') list = list.filter((r) => r.warehouseId === activeWarehouseId);
    if (statusFilter !== 'all') list = list.filter((r) => receiptStatus(db, r, packedByReceipt) === statusFilter || (statusFilter === 'unpriced' && r.unitPrice <= 0));
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((r) => [r.voucherNo, r.item, r.size, r.packaging, partyName(db, r.supplierId), keyOf(r.item, r.size, r.packaging)].join(' ').toLowerCase().includes(q));
    }
    return list;
  }, [db, search, statusFilter, packedByReceipt, activeWarehouseId]);

  // نموذج
  const emptyForm = (): Partial<Receipt> => ({ date: todayISO(), warehouseId: activeWarehouseId !== 'all' ? activeWarehouseId : mainWarehouseIdOf(db), supplierId: '', item: '', size: '', packaging: '', qty: 0, unitPrice: 0, currency: 'YER', notes: '', overrideQty: false });
  const [form, setForm] = useState<Partial<Receipt>>(emptyForm());
  const openCreate = () => { setEditing(null); setForm(emptyForm()); setModalOpen(true); };
  const openEdit = (r: Receipt) => { setEditing(r); setForm({ ...r }); setModalOpen(true); };

  const packedOfForm = editing ? (packedByReceipt.get(editing.id) ?? 0) : 0;
  const qtyBelowPacked = !!editing && Number(form.qty ?? 0) < packedOfForm - 0.001;
  const formTotalBase = form.qty && form.unitPrice ? toBase(db, Number(form.qty) * Number(form.unitPrice), form.currency ?? 'YER', form.date ?? todayISO()) : 0;

  const save = () => {
    if (!form.supplierId || !form.item?.trim() || !form.size?.trim() || !form.packaging?.trim()) { toast('يرجى تعبئة المورد والصنف والحجم والعبوة', 'error'); return; }
    if (!(Number(form.qty) > 0)) { toast('الكمية يجب أن تكون أكبر من صفر', 'error'); return; }
    if (qtyBelowPacked && !form.overrideQty) { toast('الكمية أقل من المغلف فعلياً — فعّل التجاوز بصلاحية المدير أو صحّح الكمية', 'error'); return; }
    if (!form.warehouseId) { toast('اختر مخزن الاستلام', 'error'); return; }
    if (isLocked(db, form.date ?? todayISO()) || (editing && isLocked(db, editing.date))) { toast('الفترة المحاسبية لهذا السند مقفلة — لا يمكن الإنشاء أو التعديل. اطلب فتح الفترة من شاشة إقفال الفترات إن لزم.', 'error'); return; }
    update((draft) => {
      draft.__currentUserId = currentUser?.id ?? '';
      ensureListValue(draft, 'items', form.item!); ensureListValue(draft, 'sizes', form.size!); ensureListValue(draft, 'packagings', form.packaging!);
      const wasPosted = editing?.postedJournalId;
      const pricingChanged = editing ? (editing.qty !== form.qty || editing.unitPrice !== form.unitPrice || editing.currency !== form.currency) : false;
      let r: Receipt;
      if (editing) {
        r = editing;
        draft.receipts = draft.receipts.map((x) => (x.id === editing.id ? { ...x, ...form, id: x.id, voucherNo: x.voucherNo, postedJournalId: wasPosted } : x));
        r = draft.receipts.find((x) => x.id === editing.id)!;
        if (wasPosted && pricingChanged) {
          draft.journals = draft.journals.filter((j) => j.id !== wasPosted);
          r.postedJournalId = undefined;
        }
      } else {
        draft.counters.receipt += 1;
        r = {
          id: uid('r'), voucherNo: `RST-${draft.counters.receipt}`, warehouseId: form.warehouseId!, date: form.date ?? todayISO(),
          supplierId: form.supplierId!, item: form.item!.trim(), size: form.size!.trim(), packaging: form.packaging!.trim(),
          qty: Number(form.qty), unitPrice: Number(form.unitPrice ?? 0), currency: form.currency ?? 'YER',
          notes: form.notes ?? '', createdBy: currentUser?.id ?? '', overrideQty: !!form.overrideQty,
        };
        draft.receipts.push(r);
      }
      if (r.unitPrice > 0 && db.settings.autoPostOnPricing && canPost) postReceipt(draft, r);
      delete draft.__currentUserId;
    }, { action: editing ? 'تعديل' : 'إنشاء', entity: 'سند استلام', entityId: editing?.id, details: `${form.item} — ${fmtKg(Number(form.qty))} كغ` });
    toast(editing ? 'تم تحديث سند الاستلام' : `تم إنشاء سند الاستلام`);
    setModalOpen(false);
  };

  const doPost = (r: Receipt) => {
    update((draft) => {
      draft.__currentUserId = currentUser?.id ?? '';
      const target = draft.receipts.find((x) => x.id === r.id)!;
      postReceipt(draft, target);
      delete draft.__currentUserId;
    }, { action: 'ترحيل محاسبي', entity: 'فاتورة مشتريات', entityId: r.id, details: r.voucherNo });
    toast('تم الترحيل المحاسبي — قُيّد المبلغ لصالح حساب المورد');
  };

  const doDelete = () => {
    if (!toDelete) return;
    if (isLocked(db, toDelete.date)) { toast('لا يمكن حذف سند في فترة محاسبية مقفلة', 'error'); return; }
    update((draft) => {
      const target = draft.receipts.find((x) => x.id === toDelete.id);
      if (target?.postedJournalId) draft.journals = draft.journals.filter((j) => j.id !== target.postedJournalId);
      draft.receipts = draft.receipts.filter((x) => x.id !== toDelete.id);
      draft.packagings = draft.packagings.map((p) => ({ ...p, receiptIds: p.receiptIds.filter((id) => id !== toDelete.id) }));
    }, { action: 'حذف', entity: 'سند استلام', entityId: toDelete.id, details: toDelete.voucherNo });
    toast('تم حذف سند الاستلام وفك ارتباطه من التغليف');
    setToDelete(null);
  };

  return (
    <div className="page-enter">
      <PageHeader
        icon={<ReceiptText size={24} />}
        title="الاستلام"
        subtitle="سندات استلام البضاعة من الموردين — تحديث حالة التغليف تلقائياً"
        actions={canCreate ? <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> سند استلام جديد</button> : undefined}
      />
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="بحث برقم السند، الصنف، المورد، المفتاح…" />
        <select className="inp filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">كل الحالات</option>
          <option value="none">لم يُغلَّف</option>
          <option value="partial">مُغلَّف جزئياً</option>
          <option value="full">مُغلَّف بالكامل</option>
          <option value="unpriced">بلا تسعير</option>
        </select>
        <span className="spacer" />
        <Badge tone="gray">{rows.length} سند</Badge>
      </div>

      {rows.length === 0 ? (
        <div className="card"><EmptyState icon={<ReceiptText size={30} />} title="لا توجد سندات مطابقة" desc="جرّب تغيير البحث أو أنشئ سند استلام جديد." action={canCreate ? <button className="btn btn-primary btn-sm mt-14" onClick={openCreate}><Plus size={15} /> سند جديد</button> : undefined} /></div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>رقم السند</th><th>التاريخ</th><th>المخزن</th><th>المورد</th><th>الصنف / الحجم / العبوة</th><th>المفتاح التلقائي</th><th>الكمية</th><th>المُغلَّف منه</th><th>حالة التغليف</th><th>التسعير</th><th>إجراءات</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const packed = packedByReceipt.get(r.id) ?? 0;
                const st = receiptStatus(db, r, packedByReceipt);
                const pct = r.qty > 0 ? (packed / r.qty) * 100 : 0;
                return (
                  <tr key={r.id} id={`row-${r.id}`} className={routeParam?.highlightId === r.id ? 'highlighted' : ''}>
                    <td><span className="doc-ref">{r.voucherNo}</span></td>
                    <td>{fmtDateShort(r.date)}</td>
                    <td className="small">{warehouseName(db, r.warehouseId)}</td>
                    <td>{partyName(db, r.supplierId)}</td>
                    <td><b>{r.item}</b> — {r.size} <span className="muted">({r.packaging})</span></td>
                    <td><span className="key-cell">{keyOf(r.item, r.size, r.packaging)}</span></td>
                    <td className="num">{fmtKg(r.qty)} كغ</td>
                    <td style={{ minWidth: 130 }}>
                      <div className="flex items-center gap-8"><ProgressBar value={pct} tone={st === 'full' ? 'teal' : st === 'partial' ? 'amber' : 'red'} /><span className="num small">{fmtKg(packed)}</span></div>
                    </td>
                    <td><StatusPill status={st} /></td>
                    <td>
                      {r.unitPrice > 0 ? (
                        <span>
                          <Badge tone={r.postedJournalId ? 'green' : 'blue'}>{r.postedJournalId ? 'مُرحَّل' : 'مسعّر — بانتظار الترحيل'}</Badge>
                          <span className="small muted" style={{ display: 'block', marginTop: 3 }}>{fmtNum(r.qty * r.unitPrice)} {r.currency}{r.currency !== 'YER' ? ` ≈ ${money(toBase(db, r.qty * r.unitPrice, r.currency, r.date))} ريال` : ''}</span>
                        </span>
                      ) : <Badge tone="gray">بلا تسعير</Badge>}
                    </td>
                    <td>
                      <div className="row-actions">
                        {canEdit && <button className="icon-btn" title="تعديل" onClick={() => openEdit(r)}><Pencil size={15} /></button>}
                        {canPost && r.unitPrice > 0 && !r.postedJournalId && <button className="icon-btn" title="ترحيل محاسبي (فاتورة مشتريات)" onClick={() => doPost(r)}><Calculator size={15} /></button>}
                        {canDelete && <button className="icon-btn red" title="حذف" onClick={() => setToDelete(r)}><Trash2 size={15} /></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? `تعديل سند ${editing.voucherNo}` : 'سند استلام جديد'} subtitle="يُولَّد رقم السند والمفتاح تلقائياً — الصنف_الحجم_العبوة" onClose={() => setModalOpen(false)} wide>
        {qtyBelowPacked && (
          <div className="callout callout-danger"><AlertTriangle size={17} /><span>تنبيه: الكمية المدخلة أقل من المُغلَّف فعلياً من هذا السند ({fmtKg(packedOfForm)} كغ من سندات التغليف). لا يمكن الحفظ إلا بتفعيل التجاوز أدناه بصلاحية المدير.</span></div>
        )}
        {editing?.postedJournalId && (
          <div className="callout callout-warn"><AlertTriangle size={17} /><span>هذا السند مُرحَّل محاسبياً. عند تغيير الكمية أو السعر سيُعاد إنشاء قيد المشتريات تلقائياً بالقيمة الجديدة.</span></div>
        )}
        {isLocked(db, form.date ?? '') && (
          <div className="callout callout-danger"><Lock size={17} /><span>الفترة المحاسبية لهذا التاريخ <b>مقفلة</b> — الحفظ معطّل حتى فتح الفترة من شاشة «إقفال الفترات» بصلاحية المدير العام.</span></div>
        )}
        <div className="form-grid">
          <Field label="التاريخ"><input type="date" className="inp" value={form.date ?? todayISO()} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="مخزن الاستلام"><WarehouseSelect value={form.warehouseId ?? ''} disabled={!!currentUser?.warehouseId} onChange={(v) => setForm({ ...form, warehouseId: v })} /></Field>
          <Field label="المورد"><PartySelect kinds={['supplier', 'both']} value={form.supplierId ?? ''} onChange={(id) => setForm({ ...form, supplierId: id })} placeholder="اختر المورد…" /></Field>
          <Field label="الصنف"><ComboSelect value={form.item ?? ''} onChange={(v) => setForm({ ...form, item: v })} options={db.lists.items} placeholder="مثال: تبانة FT" /></Field>
          <Field label="الحجم"><ComboSelect value={form.size ?? ''} onChange={(v) => setForm({ ...form, size: v })} options={db.lists.sizes} placeholder="مثال: 4_6" /></Field>
          <Field label="العبوة"><ComboSelect value={form.packaging ?? ''} onChange={(v) => setForm({ ...form, packaging: v })} options={db.lists.packagings} placeholder="كرتون 10kg…" /></Field>
          <Field label="الكمية (كغ)"><input type="number" min="0" step="any" className="inp" value={form.qty || ''} onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })} placeholder="0" /></Field>
          <Field label={`سعر الكغ ${canPrice ? '' : '(تسعير للمحاسب/المدير)'} `}>
            <input type="number" min="0" step="any" className="inp" disabled={!canPrice} value={form.unitPrice || ''} onChange={(e) => setForm({ ...form, unitPrice: Number(e.target.value) })} placeholder="0" />
          </Field>
          <Field label="العملة">
            <select className="inp" disabled={!canPrice} value={form.currency ?? 'YER'} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
              {currencyOptions(db).map((c) => <option key={c} value={c}>{c}{c !== 'YER' ? ` (1 = ${fmtNum(db.rates.filter((r) => r.code === c).sort((a, b) => b.date.localeCompare(a.date))[0]?.rateToBase ?? 1)} ريال)` : ''}</option>)}
            </select>
          </Field>
          <Field label="الملاحظات"><input className="inp" value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="أي ملاحظات…" /></Field>
          <div className="full">
            <div className="callout callout-info" style={{ marginBottom: 0 }}>
              <Scale size={17} />
              <span>
                المفتاح التلقائي: <b className="key-cell">{keyOf(form.item ?? '', form.size ?? '', form.packaging ?? '')}</b>
                {formTotalBase > 0 && <> · إجمالي السند: <b>{money(formTotalBase)} ريال</b>{(form.currency ?? 'YER') !== 'YER' && ` (سعر الصرف: 1 ${form.currency} = ${fmtNum(toBase(db, 1, form.currency ?? 'YER', form.date ?? todayISO()))} ريال)`}</>}
              </span>
            </div>
          </div>
          {qtyBelowPacked && currentUser && can(currentUser.role, 'override') && (
            <div className="full"><label className="check-row"><input type="checkbox" checked={!!form.overrideQty} onChange={(e) => setForm({ ...form, overrideQty: e.target.checked })} /> تجاوز بصلاحية المدير: أقرّ بأن الكمية الجديدة أقل من المغلف فعلياً (سيُسجَّل في سجل الرقابة)</label></div>
          )}
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={save}><CircleCheck size={16} /> حفظ سند الاستلام</button>
          <button className="btn btn-ghost" onClick={() => setModalOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف سند استلام" message={`سيتم حذف سند الاستلام ${toDelete?.voucherNo} نهائياً وفكّ ارتباطه من سندات التغليف${toDelete?.postedJournalId ? ' وحذف قيد المشتريات المرتبط به' : ''}. متابعة؟`} onCancel={() => setToDelete(null)} onConfirm={doDelete} />
    </div>
  );
}

/* ============================================================
   التغليف والمطابقة
============================================================ */
export function PackagingScreen({ routeParam }: { routeParam?: RouteParam }) {
  const { db, update, toast, currentUser, activeWarehouseId } = useStore();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PackagingVoucher | null>(null);
  const [toDelete, setToDelete] = useState<PackagingVoucher | null>(null);
  useHighlight(routeParam);

  const { packedByReceipt, surplusByPackaging } = useMemo(() => allocations(db), [db]);
  const canCreate = currentUser ? can(currentUser.role, 'packaging.create') : false;
  const canEdit = currentUser ? canCreate || can(currentUser.role, 'warehouse.edit') : false;
  const canDelete = currentUser ? can(currentUser.role, 'warehouse.delete') : false;
  const canOverride = currentUser ? can(currentUser.role, 'override') : false;

  const rows = useMemo(() => {
    let list = sortByDateDesc(db.packagings);
    if (activeWarehouseId && activeWarehouseId !== 'all') list = list.filter((pk) => pk.warehouseId === activeWarehouseId);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((p) => {
        const linkedNos = p.receiptIds.map((id) => db.receipts.find((r) => r.id === id)?.voucherNo ?? '').join(' ');
        return [p.voucherNo, p.item, p.size, p.packaging, linkedNos, keyOf(p.item, p.size, p.packaging)].join(' ').toLowerCase().includes(q);
      });
    }
    return list;
  }, [db, search, activeWarehouseId]);

  interface PForm { date: string; warehouseId: string; receiptIds: string[]; item: string; size: string; packaging: string; qty: number; notes: string; overrideQty: boolean }
  const emptyForm = (): PForm => ({ date: todayISO(), warehouseId: activeWarehouseId !== 'all' ? activeWarehouseId : mainWarehouseIdOf(db), receiptIds: [], item: '', size: '', packaging: '', qty: 0, notes: '', overrideQty: false });
  const [form, setForm] = useState<PForm>(emptyForm());
  const openCreate = () => { setEditing(null); setForm(emptyForm()); setModalOpen(true); };
  const openEdit = (p: PackagingVoucher) => { setEditing(p); setForm({ date: p.date, warehouseId: p.warehouseId, receiptIds: [...p.receiptIds], item: p.item, size: p.size, packaging: p.packaging, qty: p.qty, notes: p.notes, overrideQty: p.overrideQty }); setModalOpen(true); };

  const remainingForLinks = linkedRemaining(db, form.receiptIds, editing?.id);
  const linkedReceived = form.receiptIds.reduce((s, id) => s + (db.receipts.find((r) => r.id === id)?.qty ?? 0), 0);
  const diff = Number(form.qty || 0) - remainingForLinks; // موجب = زيادة عن المستلم
  const surplus = diff > 0.001;
  const mismatched = form.receiptIds.filter((id) => {
    const r = db.receipts.find((x) => x.id === id);
    return r && (r.warehouseId !== form.warehouseId || r.item !== form.item || r.size !== form.size || r.packaging !== form.packaging);
  });
  const canSave = !!form.warehouseId && form.receiptIds.length > 0 && Number(form.qty) > 0 && form.item.trim() && form.size.trim() && form.packaging.trim() && mismatched.length === 0 && (!surplus || (canOverride && form.overrideQty)) && !isLocked(db, form.date);

  const autoLink = () => {
    if (!form.item || !form.size || !form.packaging) { toast('اختر الصنف والحجم والعبوة أولاً لاستخدام الربط التلقائي', 'error'); return; }
    const target = Number(form.qty) || 0;
    const candidates = db.receipts
      .filter((r) => r.warehouseId === form.warehouseId && keyOf(r.item, r.size, r.packaging) === keyOf(form.item, form.size, form.packaging))
      .filter((r) => {
        const remain = editing ? linkedRemaining(db, [r.id], editing.id) : r.qty - (packedByReceipt.get(r.id) ?? 0);
        return remain > 0.001;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
    const chosen: string[] = [];
    let covered = 0;
    for (const r of candidates) {
      const remain = editing ? linkedRemaining(db, [r.id], editing.id) : Math.max(0, r.qty - (packedByReceipt.get(r.id) ?? 0));
      if (remain <= 0.001) continue;
      chosen.push(r.id); covered += remain;
      if (chosen.length >= 5) break;
      if (target > 0 && covered >= target) break;
    }
    if (!chosen.length) { toast('لا توجد سندات استلام بنفس المفتاح لديها كمية متبقية للتغليف', 'error'); return; }
    setForm({ ...form, receiptIds: chosen });
    toast(`تم الربط التلقائي: ${chosen.length} سند استلام (الأقدم أولاً)`);
  };

  const save = () => {
    if (!canSave) { toast(isLocked(db, form.date) ? 'الفترة المحاسبية مقفلة لهذا التاريخ — لا يمكن الحفظ' : 'تحقق من المخزن والربط والكمية والمطابقة قبل الحفظ', 'error'); return; }
    if (editing && isLocked(db, editing.date)) { toast('لا يمكن تعديل سند في فترة مقفلة', 'error'); return; }
    update((draft) => {
      ensureListValue(draft, 'items', form.item); ensureListValue(draft, 'sizes', form.size); ensureListValue(draft, 'packagings', form.packaging);
      if (editing) {
        draft.packagings = draft.packagings.map((p) => (p.id === editing.id ? { ...p, ...form, id: p.id, voucherNo: p.voucherNo, qty: Number(form.qty) } : p));
      } else {
        draft.counters.packaging += 1;
        draft.packagings.push({
          id: uid('pk'), voucherNo: `PKG-${draft.counters.packaging}`, warehouseId: form.warehouseId, date: form.date,
          receiptIds: form.receiptIds, item: form.item.trim(), size: form.size.trim(), packaging: form.packaging.trim(),
          qty: Number(form.qty), notes: form.notes, createdBy: currentUser?.id ?? '', overrideQty: form.overrideQty,
        });
      }
    }, { action: editing ? 'تعديل' : 'إنشاء', entity: 'سند تغليف', entityId: editing?.id, details: `${form.item} — ${fmtKg(Number(form.qty))} كغ مربوط بـ ${form.receiptIds.length} سند${form.overrideQty && surplus ? ' (تجاوز مدير)' : ''}` });
    toast(surplus ? 'تم الحفظ بتجاوز المدير — سُجّل التنبيه في سجل الرقابة' : 'تم حفظ سند التغليف وتحديث حالة الاستلام تلقائياً');
    setModalOpen(false);
  };

  const doDelete = () => {
    if (!toDelete) return;
    if (isLocked(db, toDelete.date)) { toast('لا يمكن حذف سند في فترة محاسبية مقفلة', 'error'); return; }
    update((draft) => { draft.packagings = draft.packagings.filter((p) => p.id !== toDelete.id); }, { action: 'حذف', entity: 'سند تغليف', entityId: toDelete.id, details: toDelete.voucherNo });
    toast('تم حذف سند التغليف وتحديث أرصدة الاستلام');
    setToDelete(null);
  };

  // محاكاة توزيع الكمية على السندات المرتبطة داخل النموذج (FIFO)
  const simulation = useMemo(() => {
    let left = Number(form.qty || 0);
    return form.receiptIds.map((id) => {
      const r = db.receipts.find((x) => x.id === id);
      if (!r) return null;
      const before = (allocations({ ...db, packagings: db.packagings.filter((p) => p.id !== editing?.id) }).packedByReceipt.get(id) ?? 0);
      const room = Math.max(0, r.qty - before);
      const take = Math.min(room, Math.max(0, left));
      left -= take;
      return { r, before, take, roomAfter: room - take };
    }).filter(Boolean) as { r: Receipt; before: number; take: number; roomAfter: number }[];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, db, editing]);

  const receiptOptions = sortByDateDesc(db.receipts.filter((r) => !form.warehouseId || r.warehouseId === form.warehouseId));

  return (
    <div className="page-enter">
      <PageHeader
        icon={<PackageCheck size={24} />}
        title="التغليف والمطابقة"
        subtitle="اربط سند التغليف بما يصل إلى 5 سندات استلام — مطابقة فورية ومنع الزيادة"
        actions={canCreate ? <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> سند تغليف جديد</button> : undefined}
      />
      <div className="callout callout-info"><Link2 size={17} /><span>الميزة الجوهرية: سند التغليف الواحد يمكن ربطه بما يصل إلى <b>5 سندات استلام</b> لتسوية الدفعات المجمّعة، مع زر <b>ربط تلقائي</b> يختار الأقدم أولاً. تُوزَّع الكمية المُغلَّفة على السندات المرتبطة بالتسلسل وتتحدث حالاتها فوراً.</span></div>
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="بحث برقم السند أو سند استلام مرتبط أو الصنف…" />
        <span className="spacer" />
        <Badge tone="gray">{rows.length} سند تغليف</Badge>
      </div>

      {rows.length === 0 ? (
        <div className="card"><EmptyState icon={<Package size={30} />} title="لا توجد سندات تغليف" desc="أنشئ سند التغليف الأول واربطه بسندات الاستلام لتحديث أرصدتها." action={canCreate ? <button className="btn btn-primary btn-sm mt-14" onClick={openCreate}><Plus size={15} /> سند تغليف</button> : undefined} /></div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>رقم السند</th><th>التاريخ</th><th>المخزن</th><th>سندات الاستلام المرتبطة</th><th>الصنف / الحجم / العبوة</th><th>المفتاح</th><th>الكمية المُغلَّفة</th><th>المطابقة</th><th>الملاحظات</th><th>إجراءات</th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const sur = surplusByPackaging.get(p.id) ?? 0;
                return (
                  <tr key={p.id} id={`row-${p.id}`} className={routeParam?.highlightId === p.id ? 'highlighted' : ''}>
                    <td><span className="doc-ref">{p.voucherNo}</span></td>
                    <td>{fmtDateShort(p.date)}</td>
                    <td className="small">{warehouseName(db, p.warehouseId)}</td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {p.receiptIds.map((id) => <Badge key={id} tone="blue">{db.receipts.find((r) => r.id === id)?.voucherNo ?? '—'}</Badge>)}
                        {p.receiptIds.length === 0 && <span className="muted small">غير مربوط</span>}
                      </div>
                    </td>
                    <td><b>{p.item}</b> — {p.size} <span className="muted">({p.packaging})</span></td>
                    <td><span className="key-cell">{keyOf(p.item, p.size, p.packaging)}</span></td>
                    <td className="num">{fmtKg(p.qty)} كغ</td>
                    <td>{sur > 0.001 ? <Badge tone="red"><AlertTriangle size={13} /> زيادة {fmtKg(sur)} كغ</Badge> : <Badge tone="green"><CheckCircle2 size={13} /> مطابق</Badge>}{p.overrideQty && <span className="small muted" style={{ display: 'block' }}>تجاوز مدير</span>}</td>
                    <td className="muted small">{p.notes || '—'}</td>
                    <td>
                      <div className="row-actions">
                        {canEdit && <button className="icon-btn" title="تعديل" onClick={() => openEdit(p)}><Pencil size={15} /></button>}
                        {canDelete && <button className="icon-btn red" title="حذف" onClick={() => setToDelete(p)}><Trash2 size={15} /></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? `تعديل سند تغليف ${editing.voucherNo}` : 'سند تغليف جديد'} subtitle="ربط متعدد (حتى 5) + مطابقة فورية مع رصيد كل سند مرتبط" onClose={() => setModalOpen(false)} wide>
        {isLocked(db, form.date) && <div className="callout callout-danger"><Lock size={17} /><span>الفترة المحاسبية لهذا التاريخ <b>مقفلة</b> — الحفظ معطّل.</span></div>}
        <div className="form-grid">
          <Field label="تاريخ التغليف"><input type="date" className="inp" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="مخزن التغليف"><WarehouseSelect value={form.warehouseId} disabled={!!currentUser?.warehouseId} onChange={(v) => setForm({ ...form, warehouseId: v, receiptIds: [] })} /></Field>
          <Field label="الصنف"><ComboSelect value={form.item} onChange={(v) => setForm({ ...form, item: v })} options={db.lists.items} /></Field>
          <Field label="الحجم"><ComboSelect value={form.size} onChange={(v) => setForm({ ...form, size: v })} options={db.lists.sizes} /></Field>
          <Field label="العبوة"><ComboSelect value={form.packaging} onChange={(v) => setForm({ ...form, packaging: v })} options={db.lists.packagings} /></Field>
          <Field label="الكمية المُغلَّفة (كغ)"><input type="number" min="0" step="any" className="inp" value={form.qty || ''} onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })} placeholder="0" /></Field>
          <Field label="الملاحظات"><input className="inp" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        </div>

        <div className="mt-18">
          <div className="flex items-center gap-8 mb-14" style={{ justifyContent: 'space-between' }}>
            <b style={{ fontSize: 14 }}>سندات الاستلام المرتبطة ({form.receiptIds.length}/5)</b>
            <button type="button" className="btn btn-gold btn-sm" onClick={autoLink}><Sparkles size={15} /> ربط تلقائي</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {form.receiptIds.map((id, idx) => {
              const r = db.receipts.find((x) => x.id === id);
              const packed = packedByReceipt.get(id) ?? 0;
              const remain = editing && editing.receiptIds.includes(id) ? linkedRemaining(db, [id], editing.id) : Math.max(0, (r?.qty ?? 0) - packed);
              const mismatch = r && keyOf(r.item, r.size, r.packaging) !== keyOf(form.item, form.size, form.packaging);
              return (
                <div key={`${idx}-${id}`} className="flex items-center gap-8" style={{ flexWrap: 'wrap' }}>
                  <select className="inp" style={{ flex: 1, minWidth: 240 }} value={id} onChange={(e) => {
                    const next = [...form.receiptIds]; next[idx] = e.target.value;
                    setForm({ ...form, receiptIds: Array.from(new Set(next)) });
                  }}>
                    {receiptOptions.map((rec) => (
                      <option key={rec.id} value={rec.id}>{rec.voucherNo} — {rec.item} {rec.size} ({fmtKg(rec.qty - (packedByReceipt.get(rec.id) ?? 0))} كغ متبقٍ)</option>
                    ))}
                  </select>
                  {r && <Badge tone={mismatch ? 'red' : packed >= r.qty ? 'green' : packed > 0 ? 'amber' : 'blue'}>{mismatch ? 'مفتاح مختلف' : `متبقٍ ${fmtKg(remain)} كغ`}</Badge>}
                  <button type="button" className="icon-btn red" onClick={() => setForm({ ...form, receiptIds: form.receiptIds.filter((_, x) => x !== idx) })}><X size={15} /></button>
                </div>
              );
            })}
            {form.receiptIds.length < 5 && (
              <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} disabled={!receiptOptions.length}
                onClick={() => {
                  const firstFree = receiptOptions.find((r) => !form.receiptIds.includes(r.id));
                  if (firstFree) setForm({ ...form, receiptIds: [...form.receiptIds, firstFree.id] });
                }}>
                <Plus size={15} /> إضافة سند استلام مرتبط
              </button>
            )}
          </div>
        </div>

        {form.receiptIds.length > 0 && (
          <div className="mt-18">
            <div className="callout" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, background: surplus ? '#fef2f2' : '#ecfdf5', borderColor: surplus ? '#fecaca' : '#a7f3d0', color: surplus ? '#991b1b' : '#065f46' }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {surplus ? <AlertTriangle size={17} /> : <CircleCheck size={17} />}
                <span>
                  <b>المطابقة الفورية:</b> إجمالي المرتبط المستلم {fmtKg(linkedReceived)} كغ · المتبقي القابل للتغليف {fmtKg(remainingForLinks)} كغ · هذه الكمية {fmtKg(Number(form.qty || 0))} كغ
                  {surplus ? <> — <b>زيادة {fmtKg(diff)} كغ فوق المستلم!</b></> : <> — سيتبقى {fmtKg(remainingForLinks - Number(form.qty || 0))} كغ غير مُغلَّف</>}
                </span>
              </span>
              {simulation.length > 0 && (
                <span className="small" style={{ display: 'block' }}>
                  التوزيع المتسلسل: {simulation.map((s) => `${s.r.voucherNo}: يأخذ ${fmtKg(s.take)} (متبقٍ بعده ${fmtKg(s.roomAfter)})`).join(' · ')}
                </span>
              )}
            </div>
            {mismatched.length > 0 && (
              <div className="callout callout-danger"><AlertTriangle size={17} /><span>سندات مرتبطة بمفتاح مختلف عن مفتاح التغليف — يجب أن يتطابق الصنف والحجم والعبوة في جميع السندات المرتبطة.</span></div>
            )}
            {surplus && canOverride && (
              <label className="check-row"><input type="checkbox" checked={form.overrideQty} onChange={(e) => setForm({ ...form, overrideQty: e.target.checked })} /> تجاوز بصلاحية المدير: أسمح بتغليف كمية أكبر من المستلم (يُسجَّل في سجل الرقابة ويظهر كتنبيه)</label>
            )}
            {surplus && !canOverride && (
              <div className="callout callout-warn"><AlertTriangle size={17} /><span>صلاحيتك لا تسمح بتجاوز الكمية المستلمة. اطلب اعتماد المدير العام أو عدّل الكمية إلى {fmtKg(remainingForLinks)} كغ كحد أقصى.</span></div>
            )}
          </div>
        )}

        <div className="form-actions">
          <button className="btn btn-primary" disabled={!canSave} onClick={save}><CircleCheck size={16} /> حفظ سند التغليف</button>
          <button className="btn btn-ghost" onClick={() => setModalOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف سند تغليف" message={`سيتم حذف سند التغليف ${toDelete?.voucherNo} وسيعود المُغلَّف منه إلى حالة «لم يُغلَّف/جزئي» في سندات الاستلام المرتبطة. متابعة؟`} onCancel={() => setToDelete(null)} onConfirm={doDelete} />
    </div>
  );
}

/* ============================================================
   الصرف
============================================================ */
export function IssuanceScreen({ routeParam }: { routeParam?: RouteParam }) {
  const { db, update, toast, currentUser, activeWarehouseId } = useStore();
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Issuance | null>(null);
  const [toDelete, setToDelete] = useState<Issuance | null>(null);
  useHighlight(routeParam);

  const canCreate = currentUser ? can(currentUser.role, 'issuance.create') : false;
  const canEdit = currentUser ? canCreate || can(currentUser.role, 'warehouse.edit') : false;
  const canDelete = currentUser ? can(currentUser.role, 'warehouse.delete') : false;
  const canPost = currentUser ? can(currentUser.role, 'accounting.post') : false;
  const canPrice = currentUser ? can(currentUser.role, 'pricing') : false;
  const canOverride = currentUser ? can(currentUser.role, 'override') : false;

  const rows = useMemo(() => {
    let list = sortByDateDesc(db.issuances);
    if (activeWarehouseId && activeWarehouseId !== 'all') list = list.filter((i) => i.warehouseId === activeWarehouseId);
    if (sourceFilter !== 'all') list = list.filter((i) => i.source === sourceFilter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((i) => [i.voucherNo, i.item, i.size, i.packaging, i.destination, i.containerNo, partyName(db, i.partyId), keyOf(i.item, i.size, i.packaging)].join(' ').toLowerCase().includes(q));
    }
    return list;
  }, [db, search, sourceFilter, activeWarehouseId]);

  const emptyForm = (): Partial<Issuance> => ({ date: todayISO(), warehouseId: activeWarehouseId !== 'all' ? activeWarehouseId : mainWarehouseIdOf(db), partyId: '', destination: 'سوق محلي', source: 'المغلف', item: '', size: '', packaging: '', qty: 0, unitPrice: 0, currency: 'YER', containerNo: '', notes: '', overrideQty: false });
  const [form, setForm] = useState<Partial<Issuance>>(emptyForm());
  const openCreate = () => { setEditing(null); setForm(emptyForm()); setModalOpen(true); };
  const openEdit = (x: Issuance) => { setEditing(x); setForm({ ...x }); setModalOpen(true); };

  const avail = form.item && form.size && form.packaging && form.warehouseId
    ? availableFor(db, form.item, form.size, form.packaging, form.source ?? 'المغلف', form.warehouseId) + (editing && editing.warehouseId === form.warehouseId && keyOf(editing.item, editing.size, editing.packaging) === keyOf(form.item, form.size, form.packaging) && editing.source === form.source ? editing.qty : 0)
    : 0;
  const exceeds = Number(form.qty || 0) > avail + 0.001 && Number(form.qty || 0) > 0;
  const canSave = !!form.warehouseId && form.partyId && form.item?.trim() && form.size?.trim() && form.packaging?.trim() && Number(form.qty) > 0 && (!exceeds || (canOverride && form.overrideQty)) && !isLocked(db, form.date ?? '');

  const save = () => {
    if (!canSave) { toast(isLocked(db, form.date ?? '') ? 'الفترة المحاسبية مقفلة لهذا التاريخ — لا يمكن الحفظ' : exceeds ? 'الكمية تتجاوز الرصيد المتاح — فعّل تجاوز المدير أو صحّح الكمية' : 'أكمل الحقول المطلوبة', 'error'); return; }
    if (editing && isLocked(db, editing.date)) { toast('لا يمكن تعديل سند في فترة مقفلة', 'error'); return; }
    update((draft) => {
      draft.__currentUserId = currentUser?.id ?? '';
      ensureListValue(draft, 'items', form.item!); ensureListValue(draft, 'sizes', form.size!); ensureListValue(draft, 'packagings', form.packaging!);
      const wasPosted = editing?.postedJournalId;
      const pricingChanged = editing ? (editing.qty !== form.qty || editing.unitPrice !== form.unitPrice || editing.currency !== form.currency || editing.partyId !== form.partyId) : false;
      let x: Issuance;
      if (editing) {
        draft.issuances = draft.issuances.map((it) => (it.id === editing.id ? { ...it, ...form, id: it.id, voucherNo: it.voucherNo, postedJournalId: wasPosted } : it));
        x = draft.issuances.find((it) => it.id === editing.id)!;
        if (wasPosted && pricingChanged) { draft.journals = draft.journals.filter((j) => j.id !== wasPosted); x.postedJournalId = undefined; }
      } else {
        draft.counters.issuance += 1;
        x = {
          id: uid('i'), voucherNo: `ISS-${draft.counters.issuance}`, warehouseId: form.warehouseId!, date: form.date ?? todayISO(), partyId: form.partyId!,
          destination: form.destination ?? 'سوق محلي', source: form.source ?? 'المغلف', item: form.item!.trim(), size: form.size!.trim(), packaging: form.packaging!.trim(),
          qty: Number(form.qty), unitPrice: Number(form.unitPrice ?? 0), currency: form.currency ?? 'YER', containerNo: form.containerNo ?? '',
          notes: form.notes ?? '', createdBy: currentUser?.id ?? '', overrideQty: !!form.overrideQty,
        };
        draft.issuances.push(x);
      }
      if (x.unitPrice > 0 && db.settings.autoPostOnPricing && canPost) postIssuance(draft, x);
      delete draft.__currentUserId;
    }, { action: editing ? 'تعديل' : 'إنشاء', entity: 'سند صرف', entityId: editing?.id, details: `${form.item} — ${fmtKg(Number(form.qty))} كغ (${form.source})${form.overrideQty && exceeds ? ' — تجاوز مدير' : ''}` });
    toast(exceeds ? 'تم الصرف بتجاوز المدير وسُجّل في سجل الرقابة' : 'تم حفظ سند الصرف بنجاح');
    setModalOpen(false);
  };

  const doPost = (x: Issuance) => {
    update((draft) => {
      draft.__currentUserId = currentUser?.id ?? '';
      postIssuance(draft, draft.issuances.find((it) => it.id === x.id)!);
      delete draft.__currentUserId;
    }, { action: 'ترحيل محاسبي', entity: 'فاتورة مبيعات', entityId: x.id, details: x.voucherNo });
    toast('تم الترحيل المحاسبي — قُيّد المبلغ على حساب العميل');
  };

  const doDelete = () => {
    if (!toDelete) return;
    if (isLocked(db, toDelete.date)) { toast('لا يمكن حذف سند في فترة محاسبية مقفلة', 'error'); return; }
    update((draft) => {
      const t = draft.issuances.find((x) => x.id === toDelete.id);
      if (t?.postedJournalId) draft.journals = draft.journals.filter((j) => j.id !== t.postedJournalId);
      draft.issuances = draft.issuances.filter((x) => x.id !== toDelete.id);
    }, { action: 'حذف', entity: 'سند صرف', entityId: toDelete.id, details: toDelete.voucherNo });
    toast('تم حذف سند الصرف واسترجاع الكمية للمخزن');
    setToDelete(null);
  };

  return (
    <div className="page-enter">
      <PageHeader
        icon={<Truck size={24} />}
        title="الصرف"
        subtitle="صرف البضاعة للعملاء والتصدير والسوق المحلي مع تحقق ذكي من الرصيد"
        actions={canCreate ? <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> سند صرف جديد</button> : undefined}
      />
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="بحث برقم السند، العميل، الحاوية، الصنف…" />
        <select className="inp filter-select" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
          <option value="all">كل مصادر الصرف</option>
          {db.lists.sources.map((s) => <option key={s} value={s}>{s === 'المغلف' ? 'المغلف (جاهز)' : s === 'الطازج' ? 'الطازج (خام)' : s}</option>)}
        </select>
        <span className="spacer" />
        <Badge tone="gray">{rows.length} سند صرف</Badge>
      </div>

      {rows.length === 0 ? (
        <div className="card"><EmptyState icon={<Truck size={30} />} title="لا توجد سندات صرف" desc="أنشئ سند صرف جديد — سيتحقق النظام من الرصيد المتاح قبل الحفظ." action={canCreate ? <button className="btn btn-primary btn-sm mt-14" onClick={openCreate}><Plus size={15} /> سند صرف</button> : undefined} /></div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>رقم السند</th><th>التاريخ</th><th>المخزن</th><th>الجهة / الوجهة</th><th>المصدر</th><th>الصنف / الحجم / العبوة</th><th>المفتاح</th><th>الكمية</th><th>السعر</th><th>الحاوية</th><th>إجراءات</th></tr></thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.id} id={`row-${x.id}`} className={routeParam?.highlightId === x.id ? 'highlighted' : ''}>
                  <td><span className="doc-ref">{x.voucherNo}</span></td>
                  <td>{fmtDateShort(x.date)}</td>
                  <td className="small">{warehouseName(db, x.warehouseId)}</td>
                  <td><b>{partyName(db, x.partyId)}</b><span className="small muted" style={{ display: 'block' }}>{x.destination}</span></td>
                  <td><Badge tone={x.source === 'المغلف' ? 'teal' : 'amber'}>{x.source === 'المغلف' ? 'المغلف' : 'الطازج'}</Badge>{x.overrideQty && <span className="small muted" style={{ display: 'block' }}>تجاوز مدير</span>}</td>
                  <td><b>{x.item}</b> — {x.size} <span className="muted">({x.packaging})</span></td>
                  <td><span className="key-cell">{keyOf(x.item, x.size, x.packaging)}</span></td>
                  <td className="num">{fmtKg(x.qty)} كغ</td>
                  <td>
                    {x.unitPrice > 0 ? (
                      <span><Badge tone={x.postedJournalId ? 'green' : 'blue'}>{x.postedJournalId ? 'مُرحَّل محاسبياً' : 'بانتظار الترحيل'}</Badge>
                      <span className="small muted" style={{ display: 'block', marginTop: 3 }}>{fmtNum(x.qty * x.unitPrice)} {x.currency}</span></span>
                    ) : <Badge tone="gray">بلا تسعير</Badge>}
                  </td>
                  <td>{x.containerNo ? <span className="doc-ref">{x.containerNo}</span> : '—'}</td>
                  <td>
                    <div className="row-actions">
                      {canEdit && <button className="icon-btn" title="تعديل" onClick={() => openEdit(x)}><Pencil size={15} /></button>}
                      {canPost && x.unitPrice > 0 && !x.postedJournalId && <button className="icon-btn" title="ترحيل محاسبي (فاتورة مبيعات)" onClick={() => doPost(x)}><Calculator size={15} /></button>}
                      {canDelete && <button className="icon-btn red" title="حذف" onClick={() => setToDelete(x)}><Trash2 size={15} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? `تعديل سند صرف ${editing.voucherNo}` : 'سند صرف جديد'} subtitle="يظهر الرصيد المتاح فوراً ويُمنع الصرف بما يتجاوزه إلا بصلاحية المدير" onClose={() => setModalOpen(false)} wide>
        {editing?.postedJournalId && <div className="callout callout-warn"><AlertTriangle size={17} /><span>هذا السند مُرحَّل محاسبياً — تغيير الكمية/السعر/العميل سيعيد إنشاء قيد المبيعات تلقائياً.</span></div>}
        {isLocked(db, form.date ?? '') && <div className="callout callout-danger"><Lock size={17} /><span>الفترة المحاسبية لهذا التاريخ <b>مقفلة</b> — الحفظ معطّل.</span></div>}
        <div className="form-grid">
          <Field label="التاريخ"><input type="date" className="inp" value={form.date ?? todayISO()} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="الجهة (عميل / تصدير / سوق محلي)"><PartySelect kinds={['customer', 'both']} value={form.partyId ?? ''} onChange={(id) => setForm({ ...form, partyId: id })} placeholder="اختر العميل…" /></Field>
          <Field label="نوع الجهة"><ComboSelect value={form.destination ?? ''} onChange={(v) => setForm({ ...form, destination: v })} options={['سوق محلي', 'تصدير — حاوية', 'مطاعم', 'تاجر جملة', 'منفذ بيع']} /></Field>
          <Field label="مصدر الصرف">
            <select className="inp" value={form.source ?? 'المغلف'} onChange={(e) => setForm({ ...form, source: e.target.value })}>
              {db.lists.sources.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="مخزن الصرف"><WarehouseSelect value={form.warehouseId ?? ''} disabled={!!currentUser?.warehouseId} onChange={(v) => setForm({ ...form, warehouseId: v })} /></Field>
          <Field label="الصنف"><ComboSelect value={form.item ?? ''} onChange={(v) => setForm({ ...form, item: v })} options={db.lists.items} /></Field>
          <Field label="الحجم"><ComboSelect value={form.size ?? ''} onChange={(v) => setForm({ ...form, size: v })} options={db.lists.sizes} /></Field>
          <Field label="العبوة"><ComboSelect value={form.packaging ?? ''} onChange={(v) => setForm({ ...form, packaging: v })} options={db.lists.packagings} /></Field>
          <Field label="الكمية (كغ)"><input type="number" min="0" step="any" className="inp" value={form.qty || ''} onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })} placeholder="0" /></Field>
          <Field label="سعر الكغ"><input type="number" min="0" step="any" className="inp" disabled={!canPrice} value={form.unitPrice || ''} onChange={(e) => setForm({ ...form, unitPrice: Number(e.target.value) })} /></Field>
          <Field label="العملة">
            <select className="inp" disabled={!canPrice} value={form.currency ?? 'YER'} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
              {currencyOptions(db).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="رقم الحاوية / الشحنة"><input className="inp" value={form.containerNo ?? ''} onChange={(e) => setForm({ ...form, containerNo: e.target.value })} placeholder="اختياري — للتصدير" /></Field>
          <Field label="الملاحظات"><input className="inp" value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        </div>

        <div className="mt-18">
          {form.item && form.size && form.packaging ? (
            <div className={`callout ${exceeds ? 'callout-danger' : 'callout-ok'}`} style={{ marginBottom: 10 }}>
              {exceeds ? <AlertTriangle size={17} /> : <CircleCheck size={17} />}
              <span>
                الرصيد المتاح ({form.source}): <b>{fmtKg(avail)} كغ</b> — المفتاح: <span className="key-cell">{keyOf(form.item, form.size, form.packaging)}</span>
                {exceeds && <> · <b>الكمية المطلوبة تتجاوز المتاح بمقدار {fmtKg(Number(form.qty || 0) - avail)} كغ</b></>}
                {!exceeds && Number(form.qty || 0) > 0 && <> · بعد الصرف سيتبقى <b>{fmtKg(avail - Number(form.qty || 0))} كغ</b></>}
              </span>
            </div>
          ) : (
            <div className="callout callout-info"><InfoIcon /> اختر الصنف والحجم والعبوة ومصدر الصرف لعرض الرصيد المتاح فوراً.</div>
          )}
          {exceeds && canOverride && (
            <label className="check-row"><input type="checkbox" checked={!!form.overrideQty} onChange={(e) => setForm({ ...form, overrideQty: e.target.checked })} /> تجاوز بصلاحية المدير: الصرف بما يتجاوز الرصيد المتاح (يُسجَّل في سجل الرقابة)</label>
          )}
          {exceeds && !canOverride && (
            <div className="callout callout-warn"><AlertTriangle size={17} /><span>لا تملك صلاحية تجاوز الرصيد — خفّض الكمية أو اطلب اعتماد المدير العام.</span></div>
          )}
        </div>

        <div className="form-actions">
          <button className="btn btn-primary" disabled={!canSave} onClick={save}><Send size={16} /> حفظ سند الصرف</button>
          <button className="btn btn-ghost" onClick={() => setModalOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف سند صرف" message={`سيتم حذف سند الصرف ${toDelete?.voucherNo} واسترجاع ${fmtKg(toDelete?.qty ?? 0)} كغ إلى المخزن${toDelete?.postedJournalId ? ' مع حذف قيد المبيعات المرتبط' : ''}. متابعة؟`} onCancel={() => setToDelete(null)} onConfirm={doDelete} />
    </div>
  );
}

function InfoIcon() {
  return <Clock3 size={17} />;
}

/* ============================================================
   الخلاصة والأرصدة
============================================================ */
export function SummaryScreen({ routeParam }: { routeParam?: RouteParam }) {
  const { db, activeWarehouseId } = useStore();
  const [search, setSearch] = useState(routeParam?.search ?? '');
  const [itemFilter, setItemFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'total' | 'ready' | 'raw' | 'received'>('total');

  useEffect(() => { if (routeParam?.search) setSearch(routeParam.search); }, [routeParam?.search]);

  const allRows = useMemo(() => summaryRows(db), [db]);
  const rows = useMemo(() => {
    let list = [...allRows];
    if (activeWarehouseId && activeWarehouseId !== 'all') list = list.filter((r) => r.warehouseId === activeWarehouseId);
    if (itemFilter !== 'all') list = list.filter((r) => r.item === itemFilter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((r) => `${r.key} ${r.item} ${r.size} ${r.packaging} ${r.warehouseName} ${r.branchName}`.toLowerCase().includes(q));
    }
    const key = { total: 'totalRemaining', ready: 'remainingPacked', raw: 'raw', received: 'received' }[sortBy] as 'totalRemaining';
    return list.sort((a, b) => (b[key] as number) - (a[key] as number));
  }, [allRows, search, itemFilter, sortBy, activeWarehouseId]);

  const totals = rows.reduce((t, r) => ({
    received: t.received + r.received, packed: t.packed + r.packed,
    issuedPacked: t.issuedPacked + r.issuedPacked, issuedFresh: t.issuedFresh + r.issuedFresh,
    remainingPacked: t.remainingPacked + r.remainingPacked, raw: t.raw + r.raw, totalRemaining: t.totalRemaining + r.totalRemaining,
  }), { received: 0, packed: 0, issuedPacked: 0, issuedFresh: 0, remainingPacked: 0, raw: 0, totalRemaining: 0 });

  const doExcel = () => {
    exportExcel('خلاصة الأرصدة', ['الفرع', 'المخزن', 'الصنف', 'الحجم', 'العبوة', 'المفتاح', 'إجمالي المستلم', 'إجمالي المغلف', 'المصروف (مغلف)', 'المتبقي المغلف (جاهز)', 'المصروف (طازج)', 'المخزون الخام', 'إجمالي المتبقي'],
      rows.map((r) => [r.branchName, r.warehouseName, r.item, r.size, r.packaging, r.key, r.received, r.packed, r.issuedPacked, Math.round(r.remainingPacked * 10) / 10, r.issuedFresh, Math.round(r.raw * 10) / 10, Math.round(r.totalRemaining * 10) / 10]));
  };
  const doPrint = () => {
    printSheet('خلاصة الأرصدة والمخزون', `${db.settings.establishmentName} — النظام المتكامل (عمار بافضل)`,
      ['المخزن', 'الصنف', 'الحجم', 'العبوة', 'المستلم', 'المغلف', 'المتبقي المغلف', 'المخزون الخام', 'الإجمالي المتبقي'],
      rows.map((r) => [r.warehouseName, r.item, r.size, r.packaging, fmtKg(r.received), fmtKg(r.packed), fmtKg(r.remainingPacked), fmtKg(r.raw), fmtKg(r.totalRemaining)]),
      ['', '', '', 'الإجمالي', fmtKg(totals.received), fmtKg(totals.packed), fmtKg(totals.remainingPacked), fmtKg(totals.raw), fmtKg(totals.totalRemaining)]);
  };

  return (
    <div className="page-enter">
      <PageHeader
        icon={<Boxes size={24} />}
        title="الخلاصة والأرصدة"
        subtitle="أرصدة فورية لكل مفتاح (الصنف_الحجم_العبوة) — جاهز مغلف وخام طازج"
        actions={(
          <>
            <button className="btn btn-ghost" onClick={doPrint}><Printer size={16} /> تصدير PDF</button>
            <button className="btn btn-primary" onClick={doExcel}><FileSpreadsheet size={16} /> تصدير Excel</button>
          </>
        )}
      />

      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))' }}>
        <div className="kpi-card"><div className="kpi-icon tone-blue-bg"><Download size={20} /></div><div className="kpi-value">{fmtKg(totals.received)}</div><div className="kpi-label">إجمالي المستلم (كغ)</div></div>
        <div className="kpi-card"><div className="kpi-icon tone-teal-bg"><PackageCheck size={20} /></div><div className="kpi-value">{fmtKg(totals.packed)}</div><div className="kpi-label">إجمالي المُغلَّف (كغ)</div></div>
        <div className="kpi-card"><div className="kpi-icon tone-green-bg"><CircleCheck size={20} /></div><div className="kpi-value">{fmtKg(totals.remainingPacked)}</div><div className="kpi-label">المتبقي المغلف الجاهز (كغ)</div></div>
        <div className="kpi-card"><div className="kpi-icon tone-gold-bg"><Clock3 size={20} /></div><div className="kpi-value">{fmtKg(totals.raw)}</div><div className="kpi-label">المخزون الخام / الطازج (كغ)</div></div>
      </div>

      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="بحث بالمفتاح أو الصنف أو الحجم…" />
        <select className="inp filter-select" value={itemFilter} onChange={(e) => setItemFilter(e.target.value)}>
          <option value="all">كل الأصناف</option>
          {Array.from(new Set(allRows.map((r) => r.item))).sort().map((i) => <option key={i} value={i}>{i}</option>)}
        </select>
        <select className="inp filter-select" value={sortBy} onChange={(e) => setSortBy(e.target.value as never)}>
          <option value="total">الفرز: الأكبر إجمالياً</option>
          <option value="ready">الفرز: الأكبر جاهزاً مغلفاً</option>
          <option value="raw">الفرز: الأكبر خاماً</option>
          <option value="received">الفرز: الأكبر مستلماً</option>
        </select>
        <span className="spacer" />
        <Badge tone="gray"><Search size={12} /> {rows.length} مفتاح</Badge>
      </div>

      {rows.length === 0 ? (
        <div className="card"><EmptyState icon={<Boxes size={30} />} title="لا أرصدة مطابقة" desc="ستظهر الأرصدة هنا فور تسجيل سندات الاستلام والتغليف والصرف." /></div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>المخزن / الفرع</th><th>الصنف</th><th>الحجم</th><th>العبوة</th><th>المفتاح</th><th>المستلم</th><th>المُغلَّف</th><th>المصروف (مغلف)</th><th>المتبقي المغلف (جاهز)</th><th>المصروف (طازج)</th><th>المخزون الخام</th><th>الإجمالي المتبقي</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.warehouseId}|${r.key}`}>
                  <td className="small"><b>{r.warehouseName}</b><span className="muted" style={{ display: 'block' }}>{r.branchName}</span></td>
                  <td><b>{r.item}</b></td><td>{r.size}</td><td>{r.packaging}</td>
                  <td><span className="key-cell">{r.key}</span>{r.surplus > 0.001 && <span className="small down" style={{ display: 'block' }}>زيادة تغليف {fmtKg(r.surplus)}</span>}</td>
                  <td className="num">{fmtKg(r.received)}</td>
                  <td className="num">{fmtKg(r.packed)}</td>
                  <td className="num muted">{fmtKg(r.issuedPacked)}</td>
                  <td><Badge tone={r.remainingPacked < 0 ? 'red' : r.remainingPacked === 0 ? 'gray' : 'green'}>{fmtKg(r.remainingPacked)} كغ</Badge></td>
                  <td className="num muted">{fmtKg(r.issuedFresh)}</td>
                  <td><Badge tone={r.raw < 0 ? 'red' : r.raw > 1000 ? 'amber' : 'blue'}>{fmtKg(r.raw)} كغ</Badge></td>
                  <td className="num">{fmtKg(r.totalRemaining)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>الإجمالي</td>
                <td className="num">{fmtKg(totals.received)}</td>
                <td className="num">{fmtKg(totals.packed)}</td>
                <td className="num">{fmtKg(totals.issuedPacked)}</td>
                <td className="num">{fmtKg(totals.remainingPacked)}</td>
                <td className="num">{fmtKg(totals.issuedFresh)}</td>
                <td className="num">{fmtKg(totals.raw)}</td>
                <td className="num">{fmtKg(totals.totalRemaining)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
