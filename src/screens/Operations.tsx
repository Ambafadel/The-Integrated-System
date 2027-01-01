import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowLeftRight, CalendarClock, CircleCheck, ClipboardCheck, FileSpreadsheet,
  Hourglass, Lock, Pencil, Play, Plus, Printer, Repeat, Scale, Trash2,
} from 'lucide-react';
import { useStore } from '../store';
import {
  addDaysISO, availableFor, batchRemaining, can, daysBetween, exportExcel, fmtDateShort, fmtKg,
  fmtNum, isLocked, keyOf, mainWarehouseIdOf, money, printSheet, shelfLifeFor, sortByDateDesc,
  summaryRows, todayISO, uid, unitCostForItem, warehouseName,
} from '../lib';
import { Badge, ComboSelect, ConfirmDialog, EmptyState, Field, Modal, PageHeader, ProgressBar, SearchBox } from '../ui';
import { WarehouseSelect } from './Warehouse';
import type { DB, MinStock, RouteParam, StockCount, Transfer } from '../types';

/* ============================================================
   التحويلات بين المخازن والفروع
============================================================ */
export function TransfersScreen({ routeParam }: { routeParam?: RouteParam }) {
  const { db, update, toast, currentUser, activeWarehouseId } = useStore();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Transfer | null>(null);
  const [toDelete, setToDelete] = useState<Transfer | null>(null);
  const [toExecute, setToExecute] = useState<Transfer | null>(null);

  useEffect(() => {
    if (routeParam?.highlightId) setTimeout(() => document.getElementById(`row-${routeParam.highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
  }, [routeParam?.highlightId]);

  const canCreate = currentUser ? can(currentUser.role, 'warehouse.create') : false;
  const canEdit = currentUser ? canCreate || can(currentUser.role, 'warehouse.edit') : false;
  const canDelete = currentUser ? can(currentUser.role, 'warehouse.delete') : false;
  const canOverride = currentUser ? can(currentUser.role, 'override') : false;

  const rows = useMemo(() => {
    let list = sortByDateDesc(db.transfers);
    if (activeWarehouseId && activeWarehouseId !== 'all') list = list.filter((t) => t.fromWarehouseId === activeWarehouseId || t.toWarehouseId === activeWarehouseId);
    if (statusFilter !== 'all') list = list.filter((t) => t.status === statusFilter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((t) => [t.voucherNo, t.item, t.size, t.packaging, warehouseName(db, t.fromWarehouseId), warehouseName(db, t.toWarehouseId), keyOf(t.item, t.size, t.packaging)].join(' ').toLowerCase().includes(q));
    }
    return list;
  }, [db, search, statusFilter, activeWarehouseId]);

  const ym = todayISO().slice(0, 7);
  const pendingCount = db.transfers.filter((t) => t.status === 'pending').length;
  const monthQty = db.transfers.filter((t) => t.date.startsWith(ym) && t.status === 'completed').reduce((s, t) => s + t.qty, 0);

  interface TForm { date: string; fromWarehouseId: string; toWarehouseId: string; stockType: string; item: string; size: string; packaging: string; qty: number; status: 'completed' | 'pending'; vehicle: string; notes: string; overrideQty: boolean }
  const mainWh = mainWarehouseIdOf(db);
  const adenWh = db.warehouses.find((w) => w.active && w.id !== mainWh)?.id ?? mainWh;
  const emptyForm = (): TForm => ({
    date: todayISO(),
    fromWarehouseId: activeWarehouseId !== 'all' ? activeWarehouseId : mainWh,
    toWarehouseId: adenWh,
    stockType: 'المغلف', item: '', size: '', packaging: '', qty: 0, status: 'completed', vehicle: '', notes: '', overrideQty: false,
  });
  const [form, setForm] = useState<TForm>(emptyForm());
  const openCreate = () => { setEditing(null); setForm(emptyForm()); setModalOpen(true); };
  const openEdit = (t: Transfer) => { setEditing(t); setForm({ date: t.date, fromWarehouseId: t.fromWarehouseId, toWarehouseId: t.toWarehouseId, stockType: t.stockType, item: t.item, size: t.size, packaging: t.packaging, qty: t.qty, status: t.status, vehicle: t.vehicle, notes: t.notes, overrideQty: t.overrideQty ?? false } as TForm); setModalOpen(true); };

  const avail = form.fromWarehouseId && form.item && form.size && form.packaging
    ? availableFor(db, form.item, form.size, form.packaging, form.stockType, form.fromWarehouseId)
    : 0;
  const exceeds = Number(form.qty || 0) > avail + 0.001 && Number(form.qty || 0) > 0;
  const locked = isLocked(db, form.date);
  const canSave = !!form.fromWarehouseId && !!form.toWarehouseId && form.fromWarehouseId !== form.toWarehouseId &&
    form.item.trim() && form.size.trim() && form.packaging.trim() && Number(form.qty) > 0 && !locked &&
    (form.status === 'pending' || !exceeds || (canOverride && form.overrideQty));

  const save = () => {
    if (locked || (editing && isLocked(db, editing.date))) { toast('الفترة المحاسبية مقفلة لهذا التاريخ', 'error'); return; }
    if (!canSave) { toast(form.fromWarehouseId === form.toWarehouseId ? 'اختر مخزنَين مختلفين للتحويل' : exceeds && form.status === 'completed' ? 'الكمية تتجاوز رصيد مخزن المصدر — فعّل تجاوز المدير أو حوّل كمية أقل' : 'أكمل الحقول المطلوبة', 'error'); return; }
    update((draft) => {
      ensureVocab(draft, form);
      if (editing) {
        draft.transfers = draft.transfers.map((t) => (t.id === editing.id ? { ...t, ...form, id: t.id, voucherNo: t.voucherNo, qty: Number(form.qty) } : t));
      } else {
        draft.counters.transfer += 1;
        draft.transfers.push({
          id: uid('tr'), voucherNo: `TRF-${draft.counters.transfer}`, date: form.date,
          fromWarehouseId: form.fromWarehouseId, toWarehouseId: form.toWarehouseId, stockType: form.stockType,
          item: form.item.trim(), size: form.size.trim(), packaging: form.packaging.trim(), qty: Number(form.qty),
          status: form.status, notes: form.notes, vehicle: form.vehicle, createdBy: currentUser?.id ?? '',
        });
      }
    }, { action: editing ? 'تعديل' : 'إنشاء', entity: 'تحويل مخزني', entityId: editing?.id, details: `${form.item} ${fmtKg(Number(form.qty))} كغ — ${form.status === 'completed' ? 'مكتمل' : 'معلّق'}${form.overrideQty && exceeds ? ' (تجاوز مدير)' : ''}` });
    toast(form.status === 'pending' ? 'تم إنشاء التحويل كمعلّق — لن يؤثر على الأرصدة حتى تنفيذه' : 'تم تنفيذ التحويل وتحديث أرصدة المخزنين فوراً');
    setModalOpen(false);
  };

  const execute = (t: Transfer) => {
    if (isLocked(db, t.date)) { toast('لا يمكن تنفيذ تحويل في فترة محاسبية مقفلة', 'error'); return; }
    const av = availableFor(db, t.item, t.size, t.packaging, t.stockType, t.fromWarehouseId);
    const over = t.qty > av + 0.001;
    update((draft) => {
      const target = draft.transfers.find((x) => x.id === t.id)!;
      target.status = 'completed';
      target.executedBy = currentUser?.id ?? '';
    }, { action: 'تنفيذ تحويل', entity: 'تحويل مخزني', entityId: t.id, details: `${t.voucherNo} — ${fmtKg(t.qty)} كغ${over ? ` (تجاوز رصيد المصدر المتاح ${fmtKg(av)} بصلاحية المدير)` : ''}` });
    toast(over ? 'تم تنفيذ التحويل بتجاوز الرصيد وسُجّل في سجل الرقابة' : 'تم تنفيذ النقل — خُصمت الكمية من المصدر وأُضيفت للوجهة');
    setToExecute(null);
  };

  const doDelete = () => {
    if (!toDelete) return;
    if (isLocked(db, toDelete.date)) { toast('لا يمكن حذف تحويل من فترة مقفلة', 'error'); return; }
    update((draft) => { draft.transfers = draft.transfers.filter((x) => x.id !== toDelete.id); }, { action: 'حذف', entity: 'تحويل مخزني', entityId: toDelete.id, details: `${toDelete.voucherNo}${toDelete.status === 'completed' ? ' (عُكست حركته من أرصدة المخزنين)' : ''}` });
    toast('تم حذف سند التحويل وعكس أثره على الأرصدة إن كان مكتملاً');
    setToDelete(null);
  };

  return (
    <div className="page-enter">
      <PageHeader
        icon={<ArrowLeftRight size={24} />}
        title="التحويلات بين المخازن والفروع"
        subtitle="نقل البضاعة بين المخازن والفروع (المكلا، عدن، الثلاجات) مع تحديث فوري للأرصدة"
        actions={canCreate ? <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> تحويل جديد</button> : undefined}
      />
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))' }}>
        <div className="kpi-card"><div className="kpi-icon tone-gold-bg"><Hourglass size={20} /></div><div className="kpi-value">{pendingCount}</div><div className="kpi-label">تحويل معلّق بانتظار النقل</div></div>
        <div className="kpi-card"><div className="kpi-icon tone-teal-bg"><Repeat size={20} /></div><div className="kpi-value">{fmtKg(monthQty)} <small style={{ fontSize: 12, color: '#66808d' }}>كغ</small></div><div className="kpi-label">منقول هذا الشهر (مكتمل)</div></div>
        <div className="kpi-card"><div className="kpi-icon tone-blue-bg"><ArrowLeftRight size={20} /></div><div className="kpi-value">{fmtNum(db.transfers.length)}</div><div className="kpi-label">سند تحويل إجمالاً</div></div>
      </div>

      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="بحث برقم التحويل أو الصنف أو المخزن…" />
        <select className="inp filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">كل الحالات</option><option value="completed">مكتمل</option><option value="pending">معلّق بانتظار النقل</option>
        </select>
        <span className="spacer" /><Badge tone="gray">{rows.length} تحويل</Badge>
      </div>

      {rows.length === 0 ? (
        <div className="card"><EmptyState icon={<ArrowLeftRight size={30} />} title="لا تحويلات مطابقة" desc="أنشئ سند تحويل لنقل البضاعة بين مخازن الشركة وفروعها — تُخصم من المصدر وتُضاف للوجهة فور التنفيذ." /></div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>رقم التحويل</th><th>التاريخ</th><th>من ← إلى</th><th>النوع</th><th>الصنف / الحجم / العبوة</th><th>المفتاح</th><th>الكمية</th><th>الحالة</th><th>وسيلة النقل</th><th>إجراءات</th></tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} id={`row-${t.id}`} className={routeParam?.highlightId === t.id ? 'highlighted' : ''}>
                  <td><span className="doc-ref">{t.voucherNo}</span></td>
                  <td>{fmtDateShort(t.date)}</td>
                  <td className="small"><b>{warehouseName(db, t.fromWarehouseId)}</b> ← <b>{warehouseName(db, t.toWarehouseId)}</b></td>
                  <td><Badge tone={t.stockType === 'المغلف' ? 'teal' : 'amber'}>{t.stockType === 'المغلف' ? 'مغلف' : 'طازج'}</Badge></td>
                  <td><b>{t.item}</b> — {t.size} <span className="muted">({t.packaging})</span></td>
                  <td><span className="key-cell">{keyOf(t.item, t.size, t.packaging)}</span></td>
                  <td className="num">{fmtKg(t.qty)} كغ</td>
                  <td>{t.status === 'completed' ? <Badge tone="green"><CircleCheck size={13} /> مكتمل</Badge> : <Badge tone="amber"><Hourglass size={13} /> معلّق</Badge>}</td>
                  <td className="small muted">{t.vehicle || '—'}{t.notes && <span style={{ display: 'block' }}>{t.notes}</span>}</td>
                  <td>
                    <div className="row-actions">
                      {t.status === 'pending' && canEdit && <button className="icon-btn" title="تنفيذ النقل الآن" onClick={() => setToExecute(t)}><Play size={15} /></button>}
                      {t.status === 'pending' && canEdit && <button className="icon-btn" title="تعديل" onClick={() => openEdit(t)}><Pencil size={15} /></button>}
                      {canDelete && <button className="icon-btn red" title="حذف" onClick={() => setToDelete(t)}><Trash2 size={15} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? `تعديل تحويل ${editing.voucherNo}` : 'سند تحويل مخزني جديد'} subtitle="تُخصم الكمية من مخزن المصدر وتُضاف إلى الوجهة عند التنفيذ/الاعتماد" onClose={() => setModalOpen(false)} wide>
        {locked && <div className="callout callout-danger"><Lock size={16} /><span>الفترة المحاسبية مقفلة لهذا التاريخ.</span></div>}
        <div className="form-grid">
          <Field label="التاريخ"><input type="date" className="inp" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="من مخزن"><WarehouseSelect value={form.fromWarehouseId} onChange={(v) => setForm({ ...form, fromWarehouseId: v })} /></Field>
          <Field label="إلى مخزن"><WarehouseSelect value={form.toWarehouseId} onChange={(v) => setForm({ ...form, toWarehouseId: v })} /></Field>
          <Field label="نوع البضاعة المنقولة">
            <select className="inp" value={form.stockType} onChange={(e) => setForm({ ...form, stockType: e.target.value })}>
              {db.lists.sources.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="الصنف"><ComboSelect value={form.item} onChange={(v) => setForm({ ...form, item: v })} options={db.lists.items} /></Field>
          <Field label="الحجم"><ComboSelect value={form.size} onChange={(v) => setForm({ ...form, size: v })} options={db.lists.sizes} /></Field>
          <Field label="العبوة"><ComboSelect value={form.packaging} onChange={(v) => setForm({ ...form, packaging: v })} options={db.lists.packagings} /></Field>
          <Field label="الكمية (كغ)"><input type="number" min="0" step="any" className="inp" value={form.qty || ''} onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })} /></Field>
          <Field label="حالة التحويل">
            <select className="inp" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TForm['status'] })}>
              <option value="completed">مكتمل فوراً (نقل واستلام تمّا)</option>
              <option value="pending">معلّق بانتظار النقل والتنفيذ لاحقاً</option>
            </select>
          </Field>
          <Field label="وسيلة النقل / لوحة المركبة"><input className="inp" value={form.vehicle} onChange={(e) => setForm({ ...form, vehicle: e.target.value })} placeholder="اختياري" /></Field>
          <Field label="ملاحظات"><input className="inp" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        </div>
        <div className="mt-14">
          {form.item && form.size && form.packaging && form.fromWarehouseId ? (
            <div className={`callout ${exceeds && form.status === 'completed' ? 'callout-danger' : 'callout-info'}`} style={{ marginBottom: 10 }}>
              {exceeds ? <AlertTriangle size={16} /> : <CircleCheck size={16} />}
              <span>رصيد المصدر المتاح ({form.stockType}) في <b>{warehouseName(db, form.fromWarehouseId)}</b>: <b>{fmtKg(avail)} كغ</b>
                {exceeds && form.status === 'completed' && <> — الكمية تتجاوز المتاح بمقدار {fmtKg(Number(form.qty || 0) - avail)} كغ</>}
                {exceeds && form.status === 'pending' && <> — سيُتحقق من الرصيد مجدداً عند التنفيذ</>}
                {!exceeds && Number(form.qty || 0) > 0 && <> · بعد التحويل سيتبقى في المصدر {fmtKg(avail - Number(form.qty || 0))} كغ</>}
              </span>
            </div>
          ) : <div className="callout callout-info"><Scale size={16} /><span>اختر المصدر والصنف لعرض الرصيد المتاح للتحويل.</span></div>}
          {exceeds && form.status === 'completed' && canOverride && (
            <label className="check-row"><input type="checkbox" checked={form.overrideQty} onChange={(e) => setForm({ ...form, overrideQty: e.target.checked })} /> تجاوز بصلاحية المدير: تنفيذ التحويل بما يتجاوز رصيد المصدر (يُسجَّل رقابياً)</label>
          )}
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" disabled={!canSave} onClick={save}><CircleCheck size={16} /> حفظ سند التحويل</button>
          <button className="btn btn-ghost" onClick={() => setModalOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      <Modal open={!!toExecute} title="تنفيذ النقل والاستلام" onClose={() => setToExecute(null)}>
        {toExecute && (
          <div>
            <p style={{ lineHeight: 1.8 }}>سيتم خصم <b>{fmtKg(toExecute.qty)} كغ</b> من «{warehouseName(db, toExecute.fromWarehouseId)}» وإضافتها إلى «{warehouseName(db, toExecute.toWarehouseId)}» ({toExecute.item} — {toExecute.stockType}).
            {availableFor(db, toExecute.item, toExecute.size, toExecute.packaging, toExecute.stockType, toExecute.fromWarehouseId) < toExecute.qty && canOverride ? ' تنبيه: الكمية تتجاوز الرصيد المتاح حالياً — سيتم التنفيذ بصلاحية المدير وتسجيله رقابياً.' : ''}</p>
            <div className="form-actions">
              <button className="btn btn-primary" onClick={() => execute(toExecute)}><Play size={16} /> تأكيد التنفيذ</button>
              <button className="btn btn-ghost" onClick={() => setToExecute(null)}>إلغاء</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف سند تحويل" message={`حذف التحويل ${toDelete?.voucherNo}؟${toDelete?.status === 'completed' ? ' سيُعكس أثره: تعود الكمية إلى مخزن المصدر وتُخصم من الوجهة.' : ''}`} onCancel={() => setToDelete(null)} onConfirm={doDelete} />
    </div>
  );
}

function ensureVocab(draft: DB, form: { item: string; size: string; packaging: string }) {
  for (const [list, v] of [['items', form.item], ['sizes', form.size], ['packagings', form.packaging]] as const) {
    const t = v.trim();
    if (t && !draft.lists[list].includes(t)) draft.lists[list].push(t);
  }
}

/* ============================================================
   الجرد الفعلي + الحدود الدنيا + صلاحية الدفعات
============================================================ */
export function InventoryScreen() {
  const { db, update, toast, currentUser, activeWarehouseId } = useStore();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<StockCount | null>(null);
  const [toDelete, setToDelete] = useState<StockCount | null>(null);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [createForm, setCreateForm] = useState({ warehouseId: mainWarehouseIdOf(db), date: todayISO(), notes: '' });
  const [minModal, setMinModal] = useState(false);
  const [editingMin, setEditingMin] = useState<MinStock | null>(null);
  const [minForm, setMinForm] = useState({ warehouseId: mainWarehouseIdOf(db), item: '', size: '', packaging: '', minPacked: 0, minRaw: 0 });
  const [minToDelete, setMinToDelete] = useState<MinStock | null>(null);
  const [shelfDefault, setShelfDefault] = useState(String(db.settings.defaultShelfLifeDays ?? 180));
  const [shelfItem, setShelfItem] = useState({ item: '', days: '' });
  useEffect(() => { setShelfDefault(String(db.settings.defaultShelfLifeDays ?? 180)); }, [db.settings.defaultShelfLifeDays]);

  const canCount = currentUser ? can(currentUser.role, 'warehouse.create') || can(currentUser.role, 'inventory.approve') : false;
  const canApprove = currentUser ? can(currentUser.role, 'inventory.approve') : false;
  const canSettings = currentUser ? can(currentUser.role, 'settings.manage') : false;

  const counts = useMemo(() => {
    let list = [...db.stockCounts].sort((a, b) => b.date.localeCompare(a.date) || b.code.localeCompare(a.code));
    if (activeWarehouseId && activeWarehouseId !== 'all') list = list.filter((c) => c.warehouseId === activeWarehouseId);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((c) => `${c.code} ${warehouseName(db, c.warehouseId)} ${c.notes}`.toLowerCase().includes(q));
    }
    return list;
  }, [db, search, activeWarehouseId]);

  const countValue = (c: StockCount) => {
    let surplus = 0, shortage = 0;
    for (const l of c.lines) {
      const cost = unitCostForItem(db, l.item);
      const dP = l.countedPacked - l.systemPacked;
      const dF = l.countedFresh - l.systemRaw;
      for (const d of [dP, dF]) {
        if (d > 0) surplus += d * cost;
        else shortage += -d * cost;
      }
    }
    return { surplus, shortage, net: surplus - shortage };
  };

  const createCount = () => {
    if (!createForm.warehouseId) { toast('اختر المخزن', 'error'); return; }
    if (isLocked(db, createForm.date)) { toast('لا يمكن إنشاء جرد في فترة محاسبية مقفلة', 'error'); return; }
    const rows = summaryRows(db).filter((r) => r.warehouseId === createForm.warehouseId && (r.received > 0 || r.packed > 0 || r.transferInPacked > 0 || r.transferInFresh > 0 || r.totalRemaining !== 0));
    if (!rows.length) { toast('لا توجد أصناف ذات أرصدة في هذا المخزن لإنشائها في الجرد', 'error'); return; }
    let newId = '';
    update((draft) => {
      draft.counters.count += 1;
      newId = uid('cnt');
      draft.stockCounts.push({
        id: newId, code: `CNT-${draft.counters.count}`, date: createForm.date, warehouseId: createForm.warehouseId,
        status: 'draft',
        lines: rows.map((r) => ({
          item: r.item, size: r.size, packaging: r.packaging,
          systemPacked: Math.round(r.remainingPacked * 100) / 100, systemRaw: Math.round(r.raw * 100) / 100,
          countedPacked: Math.max(0, Math.round(r.remainingPacked * 100) / 100), countedFresh: Math.max(0, Math.round(r.raw * 100) / 100),
          notes: '',
        })),
        notes: createForm.notes, createdBy: currentUser?.id ?? '', countedBy: currentUser?.id ?? '',
      });
    }, { action: 'بدء جرد فعلي', entity: 'جرد مخزني', entityId: newId, details: warehouseName(db, createForm.warehouseId) });
    toast(`تم إنشاء جلسة الجرد — ${rows.length} صنف بانتظار العد الفعلي`);
    setCreateOpen(false);
  };

  const saveCountDraft = () => {
    if (!detail) return;
    update((draft) => {
      draft.stockCounts = draft.stockCounts.map((c) => (c.id === detail.id ? { ...c, lines: detail.lines, countedBy: currentUser?.id ?? c.countedBy } : c));
    }, { action: 'حفظ عدّ جرد', entity: 'جرد مخزني', entityId: detail.id, details: detail.code });
    toast('تم حفظ نتائج العدّ كمسودة');
  };

  const approveCount = () => {
    if (!detail) return;
    if (!canApprove) { toast('اعتماد الجرد يتطلب صلاحية المحاسب أو المدير (فصل المهام عن العدّاد)', 'error'); return; }
    if (isLocked(db, detail.date)) { toast('الفترة المحاسبية مقفلة — لا يمكن اعتماد الجرد', 'error'); return; }
    update((draft) => {
      const target = draft.stockCounts.find((c) => c.id === detail.id);
      if (!target || target.status === 'approved') return;
      target.lines = detail.lines;
      let surplusVal = 0, shortageVal = 0;
      const adjRows: DB['stockAdjustments'] = [];
      for (const l of detail.lines) {
        const cost = unitCostForItem(draft, l.item);
        const dP = Math.round((l.countedPacked - l.systemPacked) * 100) / 100;
        const dF = Math.round((l.countedFresh - l.systemRaw) * 100) / 100;
        if (dP === 0 && dF === 0) continue;
        adjRows.push({ id: uid('adj'), date: target.date, warehouseId: target.warehouseId, countId: target.id, item: l.item, size: l.size, packaging: l.packaging, qtyPackedDelta: dP, qtyFreshDelta: dF, createdBy: currentUser?.id ?? '' });
        if (dP > 0) surplusVal += dP * cost; else shortageVal += -dP * cost;
        if (dF > 0) surplusVal += dF * cost; else shortageVal += -dF * cost;
      }
      target.countedBy = currentUser?.id ?? target.countedBy;
      target.approvedBy = currentUser?.id ?? '';
      target.status = 'approved';
      draft.stockAdjustments.push(...adjRows);
      surplusVal = Math.round(surplusVal); shortageVal = Math.round(shortageVal);
      if (surplusVal > 0 || shortageVal > 0) {
        draft.counters.journal += 1;
        const jid = uid('j');
        const lines: DB['journals'][0]['lines'] = [];
        if (surplusVal > 0) lines.push({ accountId: 'acc_inventory', debit: surplusVal, credit: 0 }, { accountId: 'acc_other_rev', debit: 0, credit: surplusVal });
        if (shortageVal > 0) lines.push({ accountId: 'acc_inv_loss', debit: shortageVal, credit: 0 }, { accountId: 'acc_inventory', debit: 0, credit: shortageVal });
        draft.journals.push({
          id: jid, date: target.date, ref: `JV-${draft.counters.journal}`, type: 'manual', currency: 'YER',
          description: `تسوية فروقات جرد مخزني ${target.code} — ${warehouseName(draft, target.warehouseId)} (فائض ${money(surplusVal)} / عجز ${money(shortageVal)} ريال)`,
          lines, attachments: [], createdBy: currentUser?.id ?? '',
        });
        target.journalId = jid;
      }
    }, { action: 'اعتماد جرد وتسوية فروقات', entity: 'جرد مخزني', entityId: detail.id, details: detail.code });
    toast(adjCount(detail) ? 'تم اعتماد الجرد وإنشاء قيود تسوية الفروقات وتحديث الأرصدة' : 'تم اعتماد الجرد — لا فروقات كمية');
    setConfirmApprove(false);
    setDetail(null);
  };

  const adjCount = (c: StockCount) => c.lines.some((l) => l.countedPacked !== l.systemPacked || l.countedFresh !== l.systemRaw);

  const doDeleteCount = () => {
    if (!toDelete) return;
    update((draft) => { draft.stockCounts = draft.stockCounts.filter((c) => c.id !== toDelete.id); }, { action: 'حذف مسودة جرد', entity: 'جرد مخزني', entityId: toDelete.id, details: toDelete.code });
    toast('تم حذف مسودة الجرد');
    setToDelete(null);
  };

  const printCount = (c: StockCount) => {
    printSheet(`كشف جرد مخزني ${c.code}`, `${db.settings.establishmentName} — ${warehouseName(db, c.warehouseId)} — ${fmtDateShort(c.date)} — الحالة: ${c.status === 'approved' ? 'معتمَد' : 'مسودة'}`,
      ['الصنف', 'الحجم', 'العبوة', 'النظام (مغلف)', 'الفعلي (مغلف)', 'الفرق', 'النظام (خام)', 'الفعلي (خام)', 'الفرق'],
      c.lines.map((l) => [l.item, l.size, l.packaging, fmtKg(l.systemPacked), fmtKg(l.countedPacked), fmtKg(l.countedPacked - l.systemPacked), fmtKg(l.systemRaw), fmtKg(l.countedFresh), fmtKg(l.countedFresh - l.systemRaw)]));
  };

  /* حدود دنيا */
  const saveMin = () => {
    if (!minForm.warehouseId || !minForm.item.trim() || !minForm.size.trim() || !minForm.packaging.trim()) { toast('أكمل المخزن والصنف والحجم والعبوة', 'error'); return; }
    const key = keyOf(minForm.item, minForm.size, minForm.packaging);
    if (db.minStocks.some((m) => m.id !== editingMin?.id && m.warehouseId === minForm.warehouseId && keyOf(m.item, m.size, m.packaging) === key)) { toast('يوجد حد أدنى مسجل لهذا المفتاح في نفس المخزن', 'error'); return; }
    update((draft) => {
      if (editingMin) draft.minStocks = draft.minStocks.map((m) => (m.id === editingMin.id ? { ...m, ...minForm, minPacked: Number(minForm.minPacked), minRaw: Number(minForm.minRaw) } : m));
      else draft.minStocks.push({ id: uid('ms'), warehouseId: minForm.warehouseId, item: minForm.item.trim(), size: minForm.size.trim(), packaging: minForm.packaging.trim(), minPacked: Number(minForm.minPacked || 0), minRaw: Number(minForm.minRaw || 0) });
    }, { action: editingMin ? 'تعديل حد أدنى' : 'إضافة حد أدنى', entity: 'حد مخزون', details: `${key} — مغلف ${fmtKg(Number(minForm.minPacked))} / خام ${fmtKg(Number(minForm.minRaw))}` });
    toast('تم حفظ حد المخزون الأدنى — ستظهر تنبيهاته في لوحة التحكم');
    setMinModal(false);
  };
  const doDeleteMin = () => {
    if (!minToDelete) return;
    update((draft) => { draft.minStocks = draft.minStocks.filter((m) => m.id !== minToDelete.id); }, { action: 'حذف حد أدنى', entity: 'حد مخزون', entityId: minToDelete.id, details: keyOf(minToDelete.item, minToDelete.size, minToDelete.packaging) });
    toast('تم حذف الحد الأدنى');
    setMinToDelete(null);
  };

  /* صلاحية */
  const saveShelfDefault = () => {
    const days = Number(shelfDefault);
    if (!(days > 0)) { toast('أدخل عدد أيام صحيح', 'error'); return; }
    update((draft) => { draft.settings.defaultShelfLifeDays = days; }, { action: 'تعديل مدة صلاحية افتراضية', entity: 'إعدادات صلاحية', details: `${days} يوم` });
    toast('تم حفظ المدة الافتراضية لصلاحية الدفعات');
  };
  const addShelfRule = () => {
    const item = shelfItem.item.trim(); const days = Number(shelfItem.days);
    if (!item || !(days > 0)) { toast('اختر الصنف وأدخل عدد الأيام', 'error'); return; }
    update((draft) => {
      draft.settings.itemShelfLife = { ...(draft.settings.itemShelfLife ?? {}), [item]: days };
      if (!draft.lists.items.includes(item)) draft.lists.items.push(item);
    }, { action: 'إضافة قاعدة صلاحية', entity: 'صلاحية صنف', details: `${item}: ${days} يوم من تاريخ الاستلام` });
    setShelfItem({ item: '', days: '' });
    toast('تم حفظ قاعدة صلاحية الصنف');
  };
  const removeShelfRule = (item: string) => {
    update((draft) => { const copy = { ...(draft.settings.itemShelfLife ?? {}) }; delete copy[item]; draft.settings.itemShelfLife = copy; }, { action: 'حذف قاعدة صلاحية', entity: 'صلاحية صنف', details: item });
    toast('تم حذف قاعدة الصلاحية');
  };

  const expiryBatches = useMemo(() => {
    const today = todayISO();
    return batchRemaining(db)
      .filter((b) => !activeWarehouseId || activeWarehouseId === 'all' || b.warehouseId === activeWarehouseId)
      .map((b) => ({ ...b, daysLeft: daysBetween(today, b.expiryDate) }))
      .filter((b) => b.daysLeft <= 60)
      .sort((a, b) => a.daysLeft - b.daysLeft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, activeWarehouseId]);

  const rowsSummary = useMemo(() => summaryRows(db), [db]);

  return (
    <div className="page-enter">
      <PageHeader
        icon={<ClipboardCheck size={24} />}
        title="الجرد الفعلي للمخازن"
        subtitle="عدّ فعلي دوري مقابل النظام، فروقات تُوافق بقيد محاسبي، حدود دنيا، وتنبيهات صلاحية الدفعات"
        actions={canCount ? <button className="btn btn-primary" onClick={() => { setCreateForm({ warehouseId: activeWarehouseId !== 'all' ? activeWarehouseId : mainWarehouseIdOf(db), date: todayISO(), notes: '' }); setCreateOpen(true); }}><Plus size={17} /> جلسة جرد جديدة</button> : undefined}
      />

      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="بحث برقم الجرد أو المخزن…" />
        <span className="spacer" /><Badge tone="gray">{counts.length} جلسة جرد</Badge>
      </div>

      {counts.length === 0 ? (
        <div className="card mb-14"><EmptyState icon={<ClipboardCheck size={30} />} title="لا جلسات جرد بعد" desc="ابدأ أول جلسة جرد: سيقارن النظام الكميات الدفترية مع العدّ الفعلي وتُولَّد قيود تسوية للفروقات عند الاعتماد." /></div>
      ) : (
        <div className="card mb-14" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
            <table className="data">
              <thead><tr><th>رقم الجرد</th><th>التاريخ</th><th>المخزن</th><th>الأصناف</th><th>قيمة الفائض</th><th>قيمة العجز</th><th>الحالة</th><th>إجراءات</th></tr></thead>
              <tbody>
                {counts.map((c) => {
                  const v = countValue(c);
                  return (
                    <tr key={c.id}>
                      <td><span className="doc-ref">{c.code}</span></td>
                      <td>{fmtDateShort(c.date)}</td>
                      <td className="small">{warehouseName(db, c.warehouseId)}</td>
                      <td className="num">{c.lines.length}</td>
                      <td className="num up">{v.surplus ? money(v.surplus) : '—'}</td>
                      <td className="num down">{v.shortage ? money(v.shortage) : '—'}</td>
                      <td>{c.status === 'approved' ? <Badge tone="green"><CircleCheck size={13} /> معتمَد</Badge> : <Badge tone="amber"><Hourglass size={13} /> مسودة</Badge>}</td>
                      <td>
                        <div className="row-actions">
                          <button className="icon-btn" title={c.status === 'approved' ? 'عرض الاعتماد' : 'فتح العد الفعلي'} onClick={() => { setDetail(JSON.parse(JSON.stringify(c))); setConfirmApprove(false); }}><ClipboardCheck size={15} /></button>
                          <button className="icon-btn" title="طباعة كشف الجرد" onClick={() => printCount(c)}><Printer size={15} /></button>
                          <button className="icon-btn" title="تصدير Excel" onClick={() => exportExcel(`جرد ${c.code}`, ['الصنف', 'الحجم', 'العبوة', 'النظام مغلف', 'الفعلي مغلف', 'الفرق', 'النظام خام', 'الفعلي خام', 'الفرق'], c.lines.map((l) => [l.item, l.size, l.packaging, l.systemPacked, l.countedPacked, l.countedPacked - l.systemPacked, l.systemRaw, l.countedFresh, l.countedFresh - l.systemRaw]))}><FileSpreadsheet size={15} /></button>
                          {c.status === 'draft' && canApprove && <button className="icon-btn red" title="حذف المسودة" onClick={() => setToDelete(c)}><Trash2 size={15} /></button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid-2">
        {/* حدود دنيا */}
        <div className="card">
          <div className="card-title"><Scale size={18} /> حدود المخزون الدنيا
            <span className="spacer" />
            {canSettings || canApprove ? <button className="btn btn-primary btn-sm" onClick={() => { setEditingMin(null); setMinForm({ warehouseId: activeWarehouseId !== 'all' ? activeWarehouseId : mainWarehouseIdOf(db), item: '', size: '', packaging: '', minPacked: 0, minRaw: 0 }); setMinModal(true); }}><Plus size={14} /> إضافة حد</button> : null}
          </div>
          {db.minStocks.length === 0 ? <p className="muted small">لا حدود دنيا معرفة بعد — أضف حداً لأي صنف وستصلك تنبيهات عند انخفاضه.</p> : (
            <div className="table-wrap">
              <table className="data" style={{ minWidth: 0 }}>
                <thead><tr><th>المفتاح / المخزن</th><th>الحالي (جاهز/خام)</th><th>الحد الأدنى</th><th /></tr></thead>
                <tbody>
                  {db.minStocks.map((m) => {
                    const row = rowsSummary.find((r) => r.warehouseId === m.warehouseId && r.key === keyOf(m.item, m.size, m.packaging));
                    const lowP = m.minPacked > 0 && (row?.remainingPacked ?? 0) < m.minPacked;
                    const lowR = m.minRaw > 0 && (row?.raw ?? 0) < m.minRaw;
                    return (
                      <tr key={m.id}>
                        <td className="small"><b>{m.item} {m.size}</b><span className="muted" style={{ display: 'block' }}>{warehouseName(db, m.warehouseId)} · {m.packaging}</span></td>
                        <td className="small">{fmtKg(row?.remainingPacked ?? 0)} / {fmtKg(row?.raw ?? 0)} كغ</td>
                        <td className="small">{m.minPacked ? `${fmtKg(m.minPacked)} جاهز ` : ''}{m.minRaw ? `${fmtKg(m.minRaw)} خام` : ''}{(lowP || lowR) && <Badge tone="red">دون الحد!</Badge>}</td>
                        <td>
                          <div className="row-actions">
                            <button className="icon-btn" onClick={() => { setEditingMin(m); setMinForm({ warehouseId: m.warehouseId, item: m.item, size: m.size, packaging: m.packaging, minPacked: m.minPacked, minRaw: m.minRaw }); setMinModal(true); }}><Pencil size={13} /></button>
                            <button className="icon-btn red" onClick={() => setMinToDelete(m)}><Trash2 size={13} /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* صلاحية الدفعات */}
        <div className="card">
          <div className="card-title"><CalendarClock size={18} /> دفعات تقترب صلاحيتها من الانتهاء (≤ 60 يوم)</div>
          {expiryBatches.length === 0 ? <p className="muted small">لا دفعات ضمن 60 يوماً من انتهاء الصلاحية حسب قواعد الصلاحية الحالية.</p> : (
            <div className="table-wrap">
              <table className="data" style={{ minWidth: 0 }}>
                <thead><tr><th>الدفعة</th><th>الكمية</th><th>الانتهاء</th><th>المتبقي</th></tr></thead>
                <tbody>
                  {expiryBatches.slice(0, 12).map((b, i) => (
                    <tr key={i}>
                      <td className="small"><b>{b.item} {b.size}</b><span className="muted" style={{ display: 'block' }}>{b.pool} · {warehouseName(db, b.warehouseId)} · استلام {fmtDateShort(b.date)}</span></td>
                      <td className="num small">{fmtKg(b.qty)} كغ</td>
                      <td className="small">{fmtDateShort(b.expiryDate)}</td>
                      <td><Badge tone={b.daysLeft < 0 ? 'red' : b.daysLeft <= 14 ? 'red' : 'amber'}>{b.daysLeft < 0 ? `منتهية منذ ${-b.daysLeft} يوم` : `${b.daysLeft} يوم`}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-14" style={{ borderTop: '1px dashed var(--line)', paddingTop: 12 }}>
            <b className="small">قواعد الصلاحية (أيام من تاريخ الاستلام)</b>
            <div className="flex gap-8 mt-8" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <input className="inp" style={{ width: 110 }} type="number" min={1} value={shelfDefault} onChange={(e) => setShelfDefault(e.target.value)} placeholder="افتراضي" />
              <button className="btn btn-ghost btn-sm" onClick={saveShelfDefault}>حفظ الافتراضي</button>
            </div>
            <div className="chip-wrap">
              {Object.entries(db.settings.itemShelfLife ?? {}).map(([item, days]) => (
                <span key={item} className="list-chip">{item}: {days} يوم <button onClick={() => removeShelfRule(item)} title="حذف"><Trash2 size={12} /></button></span>
              ))}
            </div>
            <div className="add-inline mt-8">
              <ComboSelect value={shelfItem.item} onChange={(v) => setShelfItem({ ...shelfItem, item: v })} options={db.lists.items} placeholder="الصنف…" />
              <input className="inp" style={{ width: 110 }} type="number" min={1} value={shelfItem.days} onChange={(e) => setShelfItem({ ...shelfItem, days: e.target.value })} placeholder="أيام" />
              <button className="btn btn-primary btn-sm" onClick={addShelfRule}><Plus size={14} /> قاعدة</button>
            </div>
          </div>
        </div>
      </div>

      {/* إنشاء جلسة */}
      <Modal open={createOpen} title="جلسة جرد فعلي جديدة" subtitle="تُلتقط الأرصدة الدفترية الحالية لكل مفتاح في المخزن المختار" onClose={() => setCreateOpen(false)}>
        <div className="form-grid">
          <Field label="المخزن"><WarehouseSelect value={createForm.warehouseId} onChange={(v) => setCreateForm({ ...createForm, warehouseId: v })} /></Field>
          <Field label="تاريخ الجرد"><input type="date" className="inp" value={createForm.date} onChange={(e) => setCreateForm({ ...createForm, date: e.target.value })} /></Field>
          <Field label="ملاحظات"><input className="inp" value={createForm.notes} onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })} placeholder="جرد دوري / مفاجئ…" /></Field>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={createCount}><ClipboardCheck size={16} /> إنشاء وبدء العدّ</button>
          <button className="btn btn-ghost" onClick={() => setCreateOpen(false)}>إلغاء</button>
        </div>
      </Modal>

      {/* تفاصيل العد */}
      <Modal open={!!detail} title={detail ? `جرد ${detail.code} — ${warehouseName(db, detail.warehouseId)}` : ''} subtitle={detail ? `${fmtDateShort(detail.date)} · الحالة: ${detail.status === 'approved' ? 'معتمَد (مقفل)' : 'مسودة — لم يُعتمد بعد'}` : ''} onClose={() => setDetail(null)} wide>
        {detail && (
          <div>
            {detail.status === 'approved' ? (
              <div className="callout callout-ok"><CircleCheck size={16} /><span>تم اعتماد هذا الجرد وتسوية فروقاته محاسبياً{detail.journalId ? ` بالقيد ${db.journals.find((j) => j.id === detail.journalId)?.ref ?? ''}` : ' (دون فروقات مالية)'} — الأرصدة الحالية تشمل التسوية.</span></div>
            ) : (
              <div className="callout callout-info"><ClipboardCheck size={16} /><span>عدّ الكميات الفعلية في الحقول القابلة للتعديل — الفروقات تُحسب تلقائياً وتُسوّى بقيد عند الاعتماد (صلاحية المحاسب/المدير).</span></div>
            )}
            <div className="table-wrap">
              <table className="data" style={{ minWidth: 720 }}>
                <thead><tr><th>المفتاح</th><th>النظام مغلف</th><th>الفعلي مغلف</th><th>فرق</th><th>النظام خام</th><th>الفعلي خام</th><th>فرق</th><th>تكلفة الكغ</th></tr></thead>
                <tbody>
                  {detail.lines.map((l, i) => {
                    const dP = l.countedPacked - l.systemPacked;
                    const dF = l.countedFresh - l.systemRaw;
                    const cost = unitCostForItem(db, l.item);
                    const readOnly = detail.status === 'approved';
                    return (
                      <tr key={i}>
                        <td className="small"><b>{l.item}</b> {l.size}<span className="muted" style={{ display: 'block' }}>{l.packaging}</span></td>
                        <td className="num">{fmtKg(l.systemPacked)}</td>
                        <td><input type="number" min="0" step="any" className="inp" style={{ width: 105, padding: '7px 10px' }} disabled={readOnly} value={l.countedPacked} onChange={(e) => setDetail({ ...detail, lines: detail.lines.map((x, xi) => xi === i ? { ...x, countedPacked: Number(e.target.value) } : x) })} /></td>
                        <td><Badge tone={dP === 0 ? 'gray' : dP > 0 ? 'green' : 'red'}>{dP > 0 ? '+' : ''}{fmtKg(dP)}</Badge></td>
                        <td className="num">{fmtKg(l.systemRaw)}</td>
                        <td><input type="number" min="0" step="any" className="inp" style={{ width: 105, padding: '7px 10px' }} disabled={readOnly} value={l.countedFresh} onChange={(e) => setDetail({ ...detail, lines: detail.lines.map((x, xi) => xi === i ? { ...x, countedFresh: Number(e.target.value) } : x) })} /></td>
                        <td><Badge tone={dF === 0 ? 'gray' : dF > 0 ? 'green' : 'red'}>{dF > 0 ? '+' : ''}{fmtKg(dF)}</Badge></td>
                        <td className="num small">{cost ? money(cost) : '—'} ريال</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {(() => { const v = countValue(detail); return (
              <div className="flex gap-12 mt-14" style={{ flexWrap: 'wrap' }}>
                <Badge tone="green">قيمة الفائض: {money(v.surplus)} ريال</Badge>
                <Badge tone="red">قيمة العجز: {money(v.shortage)} ريال</Badge>
                <Badge tone={v.net >= 0 ? 'blue' : 'amber'}>الصافي: {money(v.net)} ريال</Badge>
              </div>); })()}
            {detail.status !== 'approved' && (
              <>
                {confirmApprove && (
                  <div className="callout callout-warn mt-14"><AlertTriangle size={16} /><span>باعتماد الجرد ستُحدَّث الأرصدة بالفروقات أعلاه ويُنشأ قيد تسوية (فائض: مدين مخزون/دائن إيرادات فروقات — عجز: مدين خسائر فروقات/دائن مخزون) ولا يمكن تعديله بعد الاعتماد. متابعة؟</span></div>
                )}
                <div className="form-actions">
                  <button className="btn btn-ghost" onClick={saveCountDraft}><Pencil size={15} /> حفظ العدّ كمسودة</button>
                  {!confirmApprove
                    ? <button className="btn btn-primary" disabled={!canApprove} onClick={() => setConfirmApprove(true)} title={canApprove ? '' : 'يتطلب صلاحية اعتماد الجرد'}><CircleCheck size={16} /> اعتماد الجرد والتسوية</button>
                    : <button className="btn btn-danger" onClick={approveCount}><CircleCheck size={16} /> تأكيد الاعتماد والتسوية المحاسبية</button>}
                  {confirmApprove && <button className="btn btn-ghost" onClick={() => setConfirmApprove(false)}>تراجع</button>}
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* مودال حد أدنى */}
      <Modal open={minModal} title={editingMin ? 'تعديل حد المخزون الأدنى' : 'إضافة حد مخزون أدنى'} onClose={() => setMinModal(false)}>
        <div className="form-grid">
          <Field label="المخزن"><WarehouseSelect value={minForm.warehouseId} onChange={(v) => setMinForm({ ...minForm, warehouseId: v })} /></Field>
          <Field label="الصنف"><ComboSelect value={minForm.item} onChange={(v) => setMinForm({ ...minForm, item: v })} options={db.lists.items} /></Field>
          <Field label="الحجم"><ComboSelect value={minForm.size} onChange={(v) => setMinForm({ ...minForm, size: v })} options={db.lists.sizes} /></Field>
          <Field label="العبوة"><ComboSelect value={minForm.packaging} onChange={(v) => setMinForm({ ...minForm, packaging: v })} options={db.lists.packagings} /></Field>
          <Field label="الحد الأدنى — مغلف جاهز (كغ)"><input type="number" min="0" step="any" className="inp" value={minForm.minPacked || ''} onChange={(e) => setMinForm({ ...minForm, minPacked: Number(e.target.value) })} /></Field>
          <Field label="الحد الأدنى — خام طازج (كغ)"><input type="number" min="0" step="any" className="inp" value={minForm.minRaw} onChange={(e) => setMinForm({ ...minForm, minRaw: Number(e.target.value) })} /></Field>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={saveMin}><CircleCheck size={16} /> حفظ الحد الأدنى</button>
          <button className="btn btn-ghost" onClick={() => setMinModal(false)}>إلغاء</button>
        </div>
      </Modal>

      <ConfirmDialog open={!!toDelete} title="حذف مسودة جرد" message={`حذف مسودة الجرد ${toDelete?.code}؟ لم يُعتمد بعد ولن يؤثر على الأرصدة.`} onCancel={() => setToDelete(null)} onConfirm={doDeleteCount} />
      <ConfirmDialog open={!!minToDelete} title="حذف حد أدنى" message={`حذف حد المخزون الأدنى للصنف ${minToDelete?.item}؟ ستتوقف تنبيهاته.`} onCancel={() => setMinToDelete(null)} onConfirm={doDeleteMin} />
    </div>
  );
}

export { addDaysISO };
