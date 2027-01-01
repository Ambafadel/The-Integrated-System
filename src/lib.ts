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
  | 'override' | 'pricing' | 'accounting.create' | 'accounting.post'
  | 'reports.view' | 'settings.manage' | 'users.manage' | 'audit.view' | 'lists.manage' | 'parties.manage';

const ROLE_PERMS: Record<RoleId, Permission[]> = {
  admin: ['warehouse.create', 'warehouse.edit', 'warehouse.delete', 'receipts.create', 'packaging.create', 'issuance.create', 'override', 'pricing', 'accounting.create', 'accounting.post', 'reports.view', 'settings.manage', 'users.manage', 'audit.view', 'lists.manage', 'parties.manage'],
  manager: ['warehouse.edit', 'override', 'pricing', 'reports.view', 'audit.view'],
  storekeeper: ['warehouse.create', 'warehouse.edit', 'packaging.create', 'issuance.create'],
  accountant: ['pricing', 'accounting.create', 'accounting.post', 'reports.view', 'parties.manage'],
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
  received: number; packed: number; allocated: number;
  issuedPacked: number; issuedFresh: number;
  remainingPacked: number; raw: number; totalRemaining: number; surplus: number;
}

export function summaryRows(db: DB): SummaryRow[] {
  const map = new Map<string, SummaryRow>();
  const get = (item: string, size: string, packaging: string) => {
    const k = keyOf(item, size, packaging);
    if (!map.has(k)) map.set(k, { key: k, item, size, packaging, received: 0, packed: 0, allocated: 0, issuedPacked: 0, issuedFresh: 0, remainingPacked: 0, raw: 0, totalRemaining: 0, surplus: 0 });
    return map.get(k)!;
  };
  const { packedByReceipt, surplusByPackaging } = allocations(db);
  for (const r of db.receipts) { const row = get(r.item, r.size, r.packaging); row.received += r.qty; row.allocated += packedByReceipt.get(r.id) ?? 0; }
  for (const p of db.packagings) { const row = get(p.item, p.size, p.packaging); row.packed += p.qty; row.surplus += surplusByPackaging.get(p.id) ?? 0; }
  for (const i of db.issuances) {
    const row = get(i.item, i.size, i.packaging);
    if (i.source === 'المغلف') row.issuedPacked += i.qty; else row.issuedFresh += i.qty;
  }
  for (const row of map.values()) {
    row.remainingPacked = row.packed - row.issuedPacked;
    row.raw = row.received - row.allocated - row.issuedFresh;
    row.totalRemaining = row.remainingPacked + row.raw;
  }
  return [...map.values()].sort((a, b) => b.totalRemaining - a.totalRemaining);
}

export function availableFor(db: DB, item: string, size: string, packaging: string, source: string): number {
  const row = summaryRows(db).find((r) => r.key === keyOf(item, size, packaging));
  if (!row) return 0;
  return source === 'المغلف' ? row.remainingPacked : row.raw;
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

export function monthlySeries(db: DB, months = 6): MonthPoint[] {
  const out: MonthPoint[] = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
    const inMonth = (iso: string) => iso.startsWith(ym);
    out.push({
      label,
      received: db.receipts.filter((r) => inMonth(r.date)).reduce((s, r) => s + r.qty, 0),
      packed: db.packagings.filter((p) => inMonth(p.date)).reduce((s, p) => s + p.qty, 0),
      issued: db.issuances.filter((x) => inMonth(x.date)).reduce((s, x) => s + x.qty, 0),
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

  alerts.sort((a, b) => (a.severity === 'danger' ? 0 : a.severity === 'warn' ? 1 : 2) - (b.severity === 'danger' ? 0 : b.severity === 'warn' ? 1 : 2));
  return alerts;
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

export function printSheet(title: string, subtitle: string, headers: string[], rows: (string | number)[][], totals?: (string | number)[]) {
  const w = window.open('', '_blank', 'width=1000,height=750');
  if (!w) return;
  const th = headers.map((h) => `<th>${esc(h)}</th>`).join('');
  const trs = rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  const tfoot = totals ? `<tfoot><tr>${totals.map((c) => `<td><b>${esc(c)}</b></td>`).join('')}</tr></tfoot>` : '';
  w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>
  <style>
    body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;margin:28px;color:#0b2b3a}
    h1{font-size:20px;margin:0 0 4px} .sub{color:#567;margin-bottom:16px;font-size:13px}
    table{width:100%;border-collapse:collapse;font-size:13px}
    th{background:#07293a;color:#fff;padding:8px;border:1px solid #355} td{padding:7px 8px;border:1px solid #ccd6da;text-align:right}
    tr:nth-child(even) td{background:#f2f7f8} tfoot td{background:#e6f2f2}
    .sig{margin-top:44px;display:flex;gap:60px;font-size:13px;color:#345}
    @media print{body{margin:12px}}
  </style></head><body>
    <h1>${esc(title)}</h1><div class="sub">${esc(subtitle)} &nbsp;|&nbsp; ${esc(fmtDate(todayISO()))}</div>
    <table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody>${tfoot}</table>
    <div class="sig"><span>النظام المتكامل — عمار بافضل</span><span>التوقيع: ........................</span></div>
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

export type { PackagingVoucher };
