import * as XLSX from 'xlsx';
import type { Account, DB, PackagingVoucher, Receipt, RoleId, ScreenId } from './types';

/* ---------------- أدوات عامة ---------------- */
export const uid = (p = 'id') =>
  `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const daysAgoISO = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const fmtDate = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ar-EG', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
};

export const fmtDateShort = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ar-EG', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

export const fmtNum = (n: number, digits = 0) =>
  (Number.isFinite(n) ? n : 0).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

export const fmtKg = (n: number) => fmtNum(Math.round(n * 10) / 10, 1);

export const money = (n: number) => fmtNum(Math.round(n));

export const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000);

export const addDaysISO = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const deviceName = () => {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad/i.test(ua)) return 'iOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Macintosh/i.test(ua)) return 'Mac';
  return 'متصفح ويب';
};

/* ---------------- الصلاحيات RBAC ---------------- */
export type Permission =
  | 'warehouse.create' | 'warehouse.edit' | 'warehouse.delete'
  | 'receipts.create' | 'packaging.create' | 'issuance.create'
  | 'override' | 'pricing' | 'accounting.create' | 'accounting.post' | 'inventory.approve'
  | 'reports.view' | 'settings.manage' | 'users.manage' | 'audit.view' | 'lists.manage' | 'parties.manage';

const ROLE_PERMS: Record<RoleId, Permission[]> = {
  admin: ['warehouse.create', 'warehouse.edit', 'warehouse.delete', 'receipts.create', 'packaging.create', 'issuance.create', 'override', 'pricing', 'accounting.create', 'accounting.post', 'inventory.approve', 'reports.view', 'settings.manage', 'users.manage', 'audit.view', 'lists.manage', 'parties.manage'],
  manager: ['warehouse.edit', 'override', 'pricing', 'inventory.approve', 'reports.view', 'audit.view'],
  storekeeper: ['warehouse.create', 'warehouse.edit', 'packaging.create', 'issuance.create'],
  accountant: ['pricing', 'accounting.create', 'accounting.post', 'inventory.approve', 'reports.view', 'parties.manage'],
  procurement: ['warehouse.create', 'warehouse.edit', 'receipts.create', 'parties.manage', 'pricing'],
  viewer: ['reports.view'],
};

export const ROLE_NAMES: Record<RoleId, string> = {
  admin: 'مدير عام — صلاحيات كاملة',
  manager: 'مدير تنفيذي',
  storekeeper: 'أمين مخزن',
  accountant: 'محاسب',
  procurement: 'مسؤول مشتريات',
  viewer: 'مشاهد فقط',
};

export const can = (role: RoleId, perm: Permission) => ROLE_PERMS[role]?.includes(perm) ?? false;

/* ---------------- المخزون والحسابات ---------------- */
export const keyOf = (item: string, size: string, packaging: string) =>
  `${item.trim()}_${size.trim()}_${packaging.trim()}`;

export const warehouseOf = (db: DB, id?: string) => db.warehouses?.find((w) => w.id === id);
export const warehouseName = (db: DB, id?: string) => warehouseOf(db, id)?.name ?? 'المخزن الرئيسي';
export const branchOfWarehouse = (db: DB, warehouseId?: string) => {
  const w = warehouseOf(db, warehouseId);
  return db.branches?.find((b) => b.id === w?.branchId);
};
export const branchNameOfWarehouse = (db: DB, warehouseId?: string) => branchOfWarehouse(db, warehouseId)?.name ?? '—';
export const mainWarehouseIdOf = (db: DB) =>
  db.settings.mainWarehouseId && warehouseOf(db, db.settings.mainWarehouseId)
    ? db.settings.mainWarehouseId
    : (db.warehouses?.find((w) => w.active)?.id ?? '');
export const activeWarehouses = (db: DB) => (db.warehouses ?? []).filter((w) => w.active);

export const partyName = (db: DB, id?: string) => db.parties.find((p) => p.id === id)?.name ?? '—';
export const accountName = (db: DB, id?: string) => db.accounts.find((a) => a.id === id)?.name ?? '—';
export const userNameOf = (db: DB, id?: string) => db.users.find((u) => u.id === id)?.name ?? 'النظام';

/** توزيع كميات التغليف على سندات الاستلام المرتبطة (FIFO بالترتيب) */
export function allocations(db: DB) {
  const packedByReceipt = new Map<string, number>();
  const surplusByPackaging = new Map<string, number>();
  const sorted = [...db.packagings].sort((a, b) => a.date.localeCompare(b.date) || a.voucherNo.localeCompare(b.voucherNo));
  for (const pk of sorted) {
    let left = pk.qty;
    for (const rid of pk.receiptIds) {
      const r = db.receipts.find((x) => x.id === rid);
      if (!r) continue;
      const already = packedByReceipt.get(rid) ?? 0;
      const remaining = Math.max(0, r.qty - already);
      const take = Math.min(remaining, left);
      if (take > 0) packedByReceipt.set(rid, already + take);
      left -= take;
      if (left <= 0) break;
    }
    surplusByPackaging.set(pk.id, Math.max(0, left));
  }
  return { packedByReceipt, surplusByPackaging };
}

export type ReceiptStatus = 'none' | 'partial' | 'full';
export function receiptStatus(db: DB, r: Receipt, packedMap?: Map<string, number>): ReceiptStatus {
  const packed = (packedMap ?? allocations(db).packedByReceipt).get(r.id) ?? 0;
  if (packed >= r.qty - 0.001 && r.qty > 0) return 'full';
  if (packed > 0.001) return 'partial';
  return 'none';
}

export interface SummaryRow {
  key: string;
  item: string; size: string; packaging: string;
  warehouseId: string; warehouseName: string; branchName: string;
  received: number; packed: number; allocated: number;
  issuedPacked: number; issuedFresh: number;
  transferInPacked: number; transferInFresh: number; transferOutPacked: number; transferOutFresh: number;
  adjPacked: number; adjFresh: number;
  remainingPacked: number; raw: number; totalRemaining: number; surplus: number;
}

export function summaryRows(db: DB): SummaryRow[] {
  const map = new Map<string, SummaryRow>();
  const get = (item: string, size: string, packaging: string, warehouseId: string) => {
    const k = `${warehouseId}|${keyOf(item, size, packaging)}`;
    if (!map.has(k)) map.set(k, {
      key: keyOf(item, size, packaging), item, size, packaging, warehouseId,
      warehouseName: warehouseName(db, warehouseId), branchName: branchNameOfWarehouse(db, warehouseId),
      received: 0, packed: 0, allocated: 0, issuedPacked: 0, issuedFresh: 0,
      transferInPacked: 0, transferInFresh: 0, transferOutPacked: 0, transferOutFresh: 0, adjPacked: 0, adjFresh: 0,
      remainingPacked: 0, raw: 0, totalRemaining: 0, surplus: 0,
    });
    return map.get(k)!;
  };
  const { packedByReceipt, surplusByPackaging } = allocations(db);
  for (const r of db.receipts) { const row = get(r.item, r.size, r.packaging, r.warehouseId); row.received += r.qty; row.allocated += packedByReceipt.get(r.id) ?? 0; }
  for (const pk of db.packagings) { const row = get(pk.item, pk.size, pk.packaging, pk.warehouseId); row.packed += pk.qty; row.surplus += surplusByPackaging.get(pk.id) ?? 0; }
  for (const i of db.issuances) {
    const row = get(i.item, i.size, i.packaging, i.warehouseId);
    if (i.source === 'المغلف') row.issuedPacked += i.qty; else row.issuedFresh += i.qty;
  }
  for (const t of db.transfers ?? []) {
    if (t.status !== 'completed') continue;
    const src = get(t.item, t.size, t.packaging, t.fromWarehouseId);
    const dst = get(t.item, t.size, t.packaging, t.toWarehouseId);
    if (t.stockType === 'المغلف') { src.transferOutPacked += t.qty; dst.transferInPacked += t.qty; }
    else { src.transferOutFresh += t.qty; dst.transferInFresh += t.qty; }
  }
  for (const a of db.stockAdjustments ?? []) {
    const row = get(a.item, a.size, a.packaging, a.warehouseId);
    row.adjPacked += a.qtyPackedDelta; row.adjFresh += a.qtyFreshDelta;
  }
  for (const row of map.values()) {
    row.remainingPacked = row.packed + row.transferInPacked - row.transferOutPacked - row.issuedPacked + row.adjPacked;
    row.raw = row.received - row.allocated - row.issuedFresh + row.transferInFresh - row.transferOutFresh + row.adjFresh;
    row.totalRemaining = row.remainingPacked + row.raw;
  }
  return [...map.values()].sort((a, b) => b.totalRemaining - a.totalRemaining);
}

export function availableFor(db: DB, item: string, size: string, packaging: string, source: string, warehouseId?: string): number {
  const k = keyOf(item, size, packaging);
  const rows = summaryRows(db).filter((r) => r.key === k && (!warehouseId || warehouseId === 'all' || r.warehouseId === warehouseId));
  if (!rows.length) return 0;
  const pick = (r: SummaryRow) => (source === 'المغلف' ? r.remainingPacked : r.raw);
  return warehouseId && warehouseId !== 'all' ? pick(rows[0]) : rows.reduce((s, r) => s + pick(r), 0);
}

/** المتبقي غير المغلف من سندات استلام محددة (للتحقق في التغليف) */
export function linkedRemaining(db: DB, receiptIds: string[], excludePackagingId?: string): number {
  const sub: DB = excludePackagingId
    ? { ...db, packagings: db.packagings.filter((p) => p.id !== excludePackagingId) }
    : db;
  const { packedByReceipt } = allocations(sub);
  let sum = 0;
  for (const id of receiptIds) {
    const r = db.receipts.find((x) => x.id === id);
    if (r) sum += Math.max(0, r.qty - (packedByReceipt.get(id) ?? 0));
  }
  return sum;
}

/* ---------------- العملات ---------------- */
export function rateFor(db: DB, code: string, date: string): number {
  if (code === db.settings.baseCurrency || code === 'YER') return 1;
  const rows = db.rates.filter((r) => r.code === code).sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length) return 1;
  const before = rows.filter((r) => r.date <= date);
  return (before.length ? before[before.length - 1] : rows[0]).rateToBase;
}

export const toBase = (db: DB, amount: number, currency: string, date: string) =>
  amount * rateFor(db, currency, date);

/* ---------------- المحاسبة ---------------- */
export function accountBalance(db: DB, accountId: string): number {
  let bal = 0;
  for (const j of db.journals) for (const l of j.lines) if (l.accountId === accountId) bal += l.debit - l.credit;
  return bal;
}

export function accountNameByCode(db: DB, code: string): Account | undefined {
  return db.accounts.find((a) => a.code === code);
}

export const TYPE_NAMES: Record<string, string> = {
  asset: 'الأصول', liability: 'الخصوم', equity: 'حقوق الملكية', revenue: 'الإيرادات', expense: 'المصروفات',
  purchase: 'فاتورة مشتريات', sales: 'فاتورة مبيعات / تصدير', receipt: 'سند قبض', payment: 'سند صرف',
  expense_j: 'سند مصروفات', manual: 'قيد يومية', opening: 'قيد افتتاحي',
};

export interface MonthPoint { label: string; received: number; packed: number; issued: number }

export function monthlySeries(db: DB, months = 6, warehouseId?: string): MonthPoint[] {
  const out: MonthPoint[] = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
    const inMonth = (iso: string) => iso.startsWith(ym);
    const wh = (w: string) => !warehouseId || warehouseId === 'all' || w === warehouseId;
    out.push({
      label,
      received: db.receipts.filter((r) => inMonth(r.date) && wh(r.warehouseId)).reduce((s, r) => s + r.qty, 0),
      packed: db.packagings.filter((p) => inMonth(p.date) && wh(p.warehouseId)).reduce((s, p) => s + p.qty, 0),
      issued: db.issuances.filter((x) => inMonth(x.date) && wh(x.warehouseId)).reduce((s, x) => s + x.qty, 0),
    });
  }
  return out;
}

/* ---------------- التنبيهات ---------------- */
export interface AlertItem {
  id: string;
  title: string;
  desc: string;
  severity: 'danger' | 'warn' | 'info';
  screen: ScreenId;
  search?: string;
  highlightId?: string;
}

export function computeAlerts(db: DB): AlertItem[] {
  const alerts: AlertItem[] = [];
  const { packedByReceipt, surplusByPackaging } = allocations(db);
  const today = todayISO();

  for (const r of db.receipts) {
    const packed = packedByReceipt.get(r.id) ?? 0;
    const st = receiptStatus(db, r, packedByReceipt);
    const age = daysBetween(r.date, today);
    if (st === 'none' && age >= 1)
      alerts.push({ id: `unpacked-${r.id}`, title: `سند استلام لم يُغلَّف بعد`, desc: `${r.voucherNo} — ${r.item} (${fmtKg(r.qty)} كغ) منذ ${age} يوم`, severity: 'warn', screen: 'receipts', highlightId: r.id });
    else if (st === 'partial' && r.qty - packed >= 1000)
      alerts.push({ id: `partial-${r.id}`, title: 'تغليف جزئي — متبقي كمية', desc: `${r.voucherNo} — ${r.item}: متبقٍ ${fmtKg(r.qty - packed)} كغ لم يُغلَّف`, severity: 'info', screen: 'receipts', highlightId: r.id });
    if (r.unitPrice <= 0)
      alerts.push({ id: `unpriced-r-${r.id}`, title: 'سند استلام بلا تسعير', desc: `${r.voucherNo} — ${r.item}: لم يُرحَّل محاسبياً`, severity: 'info', screen: 'receipts', highlightId: r.id });
  }

  for (const p of db.packagings) {
    const surplus = surplusByPackaging.get(p.id) ?? 0;
    if (surplus > 0.001)
      alerts.push({ id: `surplus-${p.id}`, title: 'زيادة في التغليف عن المستلم', desc: `${p.voucherNo} — ${p.item}: زيادة ${fmtKg(surplus)} كغ عن سندات الاستلام المرتبطة`, severity: 'danger', screen: 'packaging', highlightId: p.id });
  }

  for (const row of summaryRows(db)) {
    if (row.remainingPacked < -0.001)
      alerts.push({ id: `neg-${row.key}`, title: 'رصيد مغلف سالب', desc: `${row.key}: الرصيد ${fmtKg(row.remainingPacked)} كغ`, severity: 'danger', screen: 'summary', search: row.item });
    else if (row.raw > 1000)
      alerts.push({ id: `raw-${row.key}`, title: 'مخزون خام (طازج) مرتفع', desc: `${row.item} ${row.size}: ${fmtKg(row.raw)} كغ بانتظار التغليف`, severity: 'warn', screen: 'summary', search: row.item });
  }

  for (const i of db.issuances) {
    if (i.unitPrice > 0 && !i.postedJournalId)
      alerts.push({ id: `unposted-i-${i.id}`, title: 'سند صرف مسعّر بانتظار الترحيل', desc: `${i.voucherNo} — ${i.item} إلى ${partyName(db, i.partyId)}`, severity: 'info', screen: 'issuance', highlightId: i.id });
  }

  // حدود المخزون الدنيا
  {
    const rows = summaryRows(db);
    const rowOf = new Map(rows.map((r) => [`${r.warehouseId}|${r.key}`, r]));
    for (const ms of db.minStocks ?? []) {
      const row = rowOf.get(`${ms.warehouseId}|${keyOf(ms.item, ms.size, ms.packaging)}`);
      const whName = warehouseName(db, ms.warehouseId);
      if (ms.minPacked > 0 && (!row || (row.remainingPacked >= 0 && row.remainingPacked < ms.minPacked))) {
        alerts.push({ id: `minpacked-${ms.id}`, title: 'مخزون جاهز دون الحد الأدنى', desc: `${ms.item} ${ms.size} — ${whName}: الحالي ${fmtKg(row?.remainingPacked ?? 0)} كغ والحد الأدنى ${fmtKg(ms.minPacked)} كغ`, severity: 'warn', screen: 'inventory' });
      }
      if (ms.minRaw > 0 && (!row || (row.raw >= 0 && row.raw < ms.minRaw))) {
        alerts.push({ id: `minraw-${ms.id}`, title: 'مخزون خام دون الحد الأدنى', desc: `${ms.item} ${ms.size} — ${whName}: الحالي ${fmtKg(row?.raw ?? 0)} كغ والحد الأدنى ${fmtKg(ms.minRaw)} كغ`, severity: 'warn', screen: 'inventory' });
      }
    }
  }

  // صلاحية الدفعات (خلال 30 يوماً أو منتهية)
  {
    const groups = new Map<string, { qty: number; expiry: string; item: string; pool: string; wh: string }>();
    for (const b of batchRemaining(db)) {
      const daysLeft = daysBetween(today, b.expiryDate);
      if (daysLeft > 30) continue;
      const gk = `${b.warehouseId}|${b.item}|${b.size}|${b.pool}`;
      const g = groups.get(gk) ?? { qty: 0, expiry: b.expiryDate, item: `${b.item} ${b.size}`, pool: b.pool, wh: b.warehouseId };
      g.qty += b.qty;
      if (b.expiryDate < g.expiry) g.expiry = b.expiryDate;
      groups.set(gk, g);
    }
    for (const [gk, g] of groups) {
      const daysLeft = daysBetween(today, g.expiry);
      alerts.push({
        id: `expiry-${gk}`, title: daysLeft < 0 ? 'دفعة منتهية الصلاحية في المخزن!' : 'دفعة تقترب من انتهاء الصلاحية',
        desc: `${g.item} (${g.pool}) — ${warehouseName(db, g.wh)}: ${fmtKg(g.qty)} كغ تنتهي ${fmtDateShort(g.expiry)} (${daysLeft < 0 ? `متجاوزة بـ ${-daysLeft} يوم` : `بعد ${daysLeft} يوم`})`,
        severity: daysLeft < 0 ? 'danger' : 'warn', screen: 'inventory',
      });
    }
  }

  // تحويلات معلّقة
  {
    const pending = (db.transfers ?? []).filter((t) => t.status === 'pending');
    if (pending.length) {
      alerts.push({ id: 'pending-transfers', title: 'تحويلات مخزنية بانتظار التنفيذ', desc: `${pending.length} تحويل لم يُنفَّذ بعد (إجمالي ${fmtKg(pending.reduce((s, t) => s + t.qty, 0))} كغ) — أكمل إجراءات النقل والاستلام`, severity: 'info', screen: 'transfers' });
    }
  }

  // فترة سابقة لم تُقفل
  {
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevYM = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    if (lockedThrough(db) < prevYM) {
      alerts.push({ id: 'period-open', title: 'فترة محاسبية سابقة غير مقفلة', desc: `الشهر السابق (${prevYM}) لم يُقفل بعد — أقفِل الفترة المحاسبية من شاشة إقفال الفترات لحماية الأرصدة المرحّلة`, severity: 'info', screen: 'periods' });
    }
  }

  alerts.sort((a, b) => (a.severity === 'danger' ? 0 : a.severity === 'warn' ? 1 : 2) - (b.severity === 'danger' ? 0 : b.severity === 'warn' ? 1 : 2));
  return alerts;
}


/* ---------------- إقفال الفترات المحاسبية ---------------- */
export function lockedThrough(db: DB): string {
  const locks = db.periodLocks ?? [];
  if (!locks.length) return '';
  return locks.map((l) => l.yearMonth).sort().slice(-1)[0];
}
export function isLocked(db: DB, date?: string): boolean {
  if (!date) return false;
  const through = lockedThrough(db);
  return !!through && date.slice(0, 7) <= through;
}
export function lockInfo(db: DB, date?: string): { locked: boolean; through: string } {
  return { locked: isLocked(db, date), through: lockedThrough(db) };
}

/* ---------------- تكلفة الوحدة (متوسط مرجح للمشتريات) ---------------- */
export function unitCostForItem(db: DB, item: string): number {
  const priced = db.receipts.filter((r) => r.item === item && r.unitPrice > 0);
  if (priced.length) {
    const qty = priced.reduce((s, r) => s + r.qty, 0);
    const cost = priced.reduce((s, r) => s + toBase(db, r.qty * r.unitPrice, r.currency, r.date), 0);
    return qty > 0 ? cost / qty : 0;
  }
  const sold = db.issuances.filter((i) => i.item === item && i.unitPrice > 0);
  if (sold.length) {
    const qty = sold.reduce((s, i) => s + i.qty, 0);
    const cost = sold.reduce((s, i) => s + toBase(db, i.qty * i.unitPrice, i.currency, i.date), 0);
    return qty > 0 ? cost / qty : 0;
  }
  return 0;
}

/* ---------------- تفاصيل توزيع التغليف والدفعات والصلاحية ---------------- */
export interface AllocationDetail { packagingId: string; packagingVoucherNo: string; date: string; receiptId: string; qty: number }
export function allocationDetails(db: DB): AllocationDetail[] {
  const out: AllocationDetail[] = [];
  const remaining = new Map<string, number>();
  for (const r of db.receipts) remaining.set(r.id, r.qty);
  const sorted = [...db.packagings].sort((a, b) => a.date.localeCompare(b.date) || a.voucherNo.localeCompare(b.voucherNo));
  for (const pk of sorted) {
    let left = pk.qty;
    for (const rid of pk.receiptIds) {
      const room = Math.max(0, remaining.get(rid) ?? 0);
      const take = Math.min(room, left);
      if (take > 0) { out.push({ packagingId: pk.id, packagingVoucherNo: pk.voucherNo, date: pk.date, receiptId: rid, qty: take }); remaining.set(rid, room - take); }
      left -= take;
      if (left <= 0) break;
    }
  }
  return out;
}

export const shelfLifeFor = (db: DB, item: string) =>
  db.settings.itemShelfLife?.[item] ?? db.settings.defaultShelfLifeDays ?? 180;

export interface Batch {
  receiptId: string; voucherNo: string; item: string; size: string; packaging: string;
  warehouseId: string; date: string; pool: 'المغلف' | 'الطازج'; qty: number; expiryDate: string;
}

/** محاكاة FIFO لدفعات المخزون المتبقية (خام/مغلف) حسب تاريخ سند الاستلام */
export function batchRemaining(db: DB): Batch[] {
  const batches: Batch[] = db.receipts.map((r) => ({
    receiptId: r.id, voucherNo: r.voucherNo, item: r.item, size: r.size, packaging: r.packaging,
    warehouseId: r.warehouseId, date: r.date, pool: 'الطازج' as const, qty: r.qty,
    expiryDate: addDaysISO(r.date, shelfLifeFor(db, r.item)),
  }));

  const consumeFIFO = (warehouseId: string, item: string, size: string, packaging: string, pool: string, qty: number): Batch[] => {
    const pieces: Batch[] = [];
    let left = qty;
    const ordered = batches.filter((b) => b.qty > 0.001 && b.warehouseId === warehouseId && b.pool === pool && b.item === item && b.size === size && b.packaging === packaging)
      .sort((a, b) => a.date.localeCompare(b.date));
    for (const b of ordered) {
      if (left <= 0) break;
      const take = Math.min(b.qty, left);
      b.qty -= take; left -= take;
      pieces.push({ ...b, qty: take });
    }
    return pieces;
  };

  type Ev =
    | { date: string; pri: number; kind: 'alloc'; wh: string; receiptId: string; qty: number; pk: PackagingVoucher }
    | { date: string; pri: number; kind: 'issue'; wh: string; item: string; size: string; packaging: string; pool: string; qty: number }
    | { date: string; pri: number; kind: 'transfer'; t: DB['transfers'][0] }
    | { date: string; pri: number; kind: 'adj'; a: DB['stockAdjustments'][0] };

  const events: Ev[] = [];
  for (const d of allocationDetails(db)) {
    const pk = db.packagings.find((x) => x.id === d.packagingId);
    const r = db.receipts.find((x) => x.id === d.receiptId);
    if (pk && r) events.push({ date: d.date, pri: 1, kind: 'alloc', wh: pk.warehouseId, receiptId: d.receiptId, qty: d.qty, pk });
  }
  for (const i of db.issuances) events.push({ date: i.date, pri: 3, kind: 'issue', wh: i.warehouseId, item: i.item, size: i.size, packaging: i.packaging, pool: i.source, qty: i.qty });
  for (const t of db.transfers ?? []) if (t.status === 'completed') events.push({ date: t.date, pri: 2, kind: 'transfer', t });
  for (const a of db.stockAdjustments ?? []) events.push({ date: a.date, pri: 2, kind: 'adj', a });
  events.sort((x, y) => x.date.localeCompare(y.date) || x.pri - y.pri);

  for (const ev of events) {
    if (ev.kind === 'alloc') {
      const r = db.receipts.find((x) => x.id === ev.receiptId)!;
      const b = batches.find((x) => x.receiptId === ev.receiptId && x.pool === 'الطازج');
      if (b) b.qty = Math.max(0, b.qty - ev.qty);
      batches.push({
        receiptId: r.id, voucherNo: r.voucherNo, item: ev.pk.item, size: ev.pk.size, packaging: ev.pk.packaging,
        warehouseId: ev.pk.warehouseId, date: r.date, pool: 'المغلف', qty: ev.qty,
        expiryDate: addDaysISO(r.date, shelfLifeFor(db, r.item)),
      });
    } else if (ev.kind === 'issue') {
      consumeFIFO(ev.wh, ev.item, ev.size, ev.packaging, ev.pool, ev.qty);
    } else if (ev.kind === 'transfer') {
      const pieces = consumeFIFO(ev.t.fromWarehouseId, ev.t.item, ev.t.size, ev.t.packaging, ev.t.stockType, ev.t.qty);
      for (const piece of pieces) batches.push({ ...piece, warehouseId: ev.t.toWarehouseId });
    } else {
      const a = ev.a;
      if (a.qtyPackedDelta > 0) batches.push({ receiptId: '', voucherNo: 'تسوية جرد', item: a.item, size: a.size, packaging: a.packaging, warehouseId: a.warehouseId, date: a.date, pool: 'المغلف', qty: a.qtyPackedDelta, expiryDate: addDaysISO(a.date, shelfLifeFor(db, a.item)) });
      else if (a.qtyPackedDelta < 0) consumeFIFO(a.warehouseId, a.item, a.size, a.packaging, 'المغلف', -a.qtyPackedDelta);
      if (a.qtyFreshDelta > 0) batches.push({ receiptId: '', voucherNo: 'تسوية جرد', item: a.item, size: a.size, packaging: a.packaging, warehouseId: a.warehouseId, date: a.date, pool: 'الطازج', qty: a.qtyFreshDelta, expiryDate: addDaysISO(a.date, shelfLifeFor(db, a.item)) });
      else if (a.qtyFreshDelta < 0) consumeFIFO(a.warehouseId, a.item, a.size, a.packaging, 'الطازج', -a.qtyFreshDelta);
    }
  }
  return batches.filter((b) => b.qty > 0.001).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}

/* ---------------- تصدير وطباعة ---------------- */
export function exportExcel(title: string, headers: string[], rows: (string | number)[][]) {
  const data = [headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = headers.map(() => ({ wch: 20 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 28));
  XLSX.writeFile(wb, `${title}.xlsx`);
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* هوية المنشأة المستخدمة في كل التقارير المطبوعة/المصدَّرة PDF */
export interface PrintBrand { name: string; description: string; phone: string; address: string; logo?: string; systemName?: string }
let PRINT_BRAND: PrintBrand = {
  name: 'شركة لؤلؤة المهرة للمنتجات البحرية', description: '', phone: '', address: '',
  systemName: 'النظام المتكامل — عمار بافضل',
};
export function setPrintBrand(brand: PrintBrand) { PRINT_BRAND = { ...PRINT_BRAND, ...brand }; }
export const getPrintBrand = () => PRINT_BRAND;

export function printSheet(title: string, subtitle: string, headers: string[], rows: (string | number)[][], totals?: (string | number)[]) {
  const w = window.open('', '_blank', 'width=1000,height=750');
  if (!w) return;
  const brand = PRINT_BRAND;
  const th = headers.map((h) => `<th>${esc(h)}</th>`).join('');
  const trs = rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  const tfoot = totals ? `<tfoot><tr>${totals.map((c) => `<td><b>${esc(c)}</b></td>`).join('')}</tr></tfoot>` : '';
  const contact = [brand.phone && `هاتف: ${brand.phone}`, brand.address].filter(Boolean).map(esc).join(' &nbsp;•&nbsp; ');
  w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)} — ${esc(brand.name)}</title>
  <style>
    @page { margin: 14mm 10mm; }
    body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;margin:26px;color:#0b2b3a}
    .brand{display:flex;align-items:center;gap:14px;border-bottom:3px solid #07293a;padding-bottom:12px;margin-bottom:16px}
    .brand-logo{width:64px;height:64px;border-radius:14px;background:#fff;border:1px solid #d6e3e8;overflow:hidden;flex-shrink:0;display:flex;align-items:center;justify-content:center}
    .brand-logo img{width:100%;height:100%;object-fit:contain}
    .brand-name{font-size:18px;font-weight:800;line-height:1.3}
    .brand-desc{font-size:12px;color:#567;margin-top:2px}
    .brand-contact{font-size:11.5px;color:#567;margin-top:3px}
    .brand-sys{margin-inline-start:auto;text-align:left;font-size:11.5px;color:#8a9aa4}
    .brand-sys b{display:block;font-size:13px;color:#b3122e;font-family:'Amiri','Segoe UI',serif}
    h1{font-size:19px;margin:0 0 4px} .sub{color:#567;margin-bottom:16px;font-size:12.5px}
    table{width:100%;border-collapse:collapse;font-size:12.5px}
    th{background:#07293a;color:#fff;padding:8px;border:1px solid #355;text-align:right} td{padding:7px 8px;border:1px solid #ccd6da;text-align:right}
    tr:nth-child(even) td{background:#f2f7f8} tfoot td{background:#e6f2f2}
    .sig{margin-top:46px;display:flex;justify-content:space-between;gap:40px;font-size:12.5px;color:#345;flex-wrap:wrap}
    .sig span{min-width:180px}
    .foot{margin-top:18px;font-size:10.5px;color:#9aa9b2;text-align:center}
    @media print{body{margin:0}}
  </style></head><body>
    <div class="brand">
      ${brand.logo ? `<div class="brand-logo"><img src="${esc(brand.logo)}" alt=""></div>` : ''}
      <div>
        <div class="brand-name">${esc(brand.name)}</div>
        ${brand.description ? `<div class="brand-desc">${esc(brand.description)}</div>` : ''}
        ${contact ? `<div class="brand-contact">${contact}</div>` : ''}
      </div>
      <div class="brand-sys"><b>${esc(brand.systemName ?? 'النظام المتكامل')}</b>نظام مخزني ومحاسبي متكامل</div>
    </div>
    <h1>${esc(title)}</h1><div class="sub">${esc(subtitle)} &nbsp;|&nbsp; ${esc(fmtDate(todayISO()))}</div>
    <table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody>${tfoot}</table>
    <div class="sig"><span>إعداد: ........................</span><span>المراجعة: ........................</span><span>التوقيع/الاعتماد: ........................</span></div>
    <div class="foot">طُبع من ${esc(brand.systemName ?? 'النظام المتكامل')} — ${esc(new Date().toLocaleString('ar-EG'))} — ${esc(subtitle)}</div>
    <script>window.onload=()=>window.print()<\/script>
  </body></html>`);
  w.document.close();
}

/** ضغط صورة مرفقة قبل الحفظ */
export function fileToCompressedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(String(reader.result));
      img.onload = () => {
        const max = 900;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(String(reader.result)); return; }
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const sortByDateDesc = <T extends { date: string }>(arr: T[]) =>
  [...arr].sort((a, b) => b.date.localeCompare(a.date));

/* ---------------- فحص سلامة البيانات ---------------- */
export type { IntegrityIssue } from './lib/validate';
export { validateDBShape, checkDBIntegrity, integritySummary, repairDB } from './lib/validate';

export type { PackagingVoucher };
