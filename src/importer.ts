import * as XLSX from 'xlsx';
import type { DB, Issuance, PackagingVoucher, Receipt } from './types';
import { keyOf, todayISO, uid } from './lib';

/* ============================================================
   استيراد بيانات ملفات الإكسل (لوحة المفاتيح: استلام/تغليف/صرف/قوائم)
   مع معاينة وتحقق قبل الحفظ — دون أي تعديل على البيانات الحالية.
   ============================================================ */

export type ImportTarget = 'receipts' | 'packagings' | 'issuances' | 'items' | 'ignore';

export interface TargetField { key: string; label: string; required?: boolean; aliases: string[] }

export const TARGET_FIELDS: Record<Exclude<ImportTarget, 'ignore'>, TargetField[]> = {
  receipts: [
    { key: 'date', label: 'التاريخ', required: true, aliases: ['تاريخ', 'التاريخ', 'date', 'تاريخ الاستلام'] },
    { key: 'voucherNo', label: 'رقم السند', aliases: ['رقم السند', 'السند', 'رقم', 'voucher', 'voucherno', 'رقم استلام'] },
    { key: 'supplier', label: 'المورد', required: true, aliases: ['المورد', 'اسم المورد', 'supplier', 'الجهة'] },
    { key: 'item', label: 'الصنف', required: true, aliases: ['الصنف', 'النوع', 'item', 'الاصناف'] },
    { key: 'size', label: 'الحجم', required: true, aliases: ['الحجم', 'المقاس', 'size', 'الاحجام'] },
    { key: 'packaging', label: 'العبوة', required: true, aliases: ['العبوة', 'التعبئة', 'packaging', 'العبوات', 'الكرتون'] },
    { key: 'qty', label: 'الكمية (كغ)', required: true, aliases: ['الكمية', 'الكميه', 'الوزن', 'qty', 'quantity', 'الكمية كغ'] },
    { key: 'unitPrice', label: 'سعر الكغ', aliases: ['السعر', 'سعر', 'سعر الكغ', 'سعر الوحدة', 'price', 'unitprice'] },
    { key: 'currency', label: 'العملة', aliases: ['العملة', 'currency'] },
    { key: 'notes', label: 'ملاحظات', aliases: ['ملاحظات', 'الملاحظات', 'notes', 'ملاحظة'] },
  ],
  packagings: [
    { key: 'date', label: 'التاريخ', required: true, aliases: ['تاريخ', 'التاريخ', 'date', 'تاريخ التغليف'] },
    { key: 'voucherNo', label: 'رقم السند', aliases: ['رقم السند', 'السند', 'voucher', 'رقم التغليف'] },
    { key: 'receiptLinks', label: 'سندات الاستلام المرتبطة', required: true, aliases: ['سند الاستلام', 'سندات الاستلام', 'سند استلام 1', 'receipts', 'ارقام الاستلام', 'الربط'] },
    { key: 'item', label: 'الصنف', required: true, aliases: ['الصنف', 'النوع', 'item'] },
    { key: 'size', label: 'الحجم', required: true, aliases: ['الحجم', 'المقاس', 'size'] },
    { key: 'packaging', label: 'العبوة', required: true, aliases: ['العبوة', 'التعبئة', 'packaging'] },
    { key: 'qty', label: 'الكمية المُغلَّفة (كغ)', required: true, aliases: ['الكمية', 'الكميه', 'المغلف', 'qty', 'الكمية المغلفة'] },
    { key: 'notes', label: 'ملاحظات', aliases: ['ملاحظات', 'الملاحظات', 'notes'] },
  ],
  issuances: [
    { key: 'date', label: 'التاريخ', required: true, aliases: ['تاريخ', 'التاريخ', 'date', 'تاريخ الصرف'] },
    { key: 'voucherNo', label: 'رقم السند', aliases: ['رقم السند', 'السند', 'voucher', 'رقم الصرف'] },
    { key: 'party', label: 'الجهة / العميل', required: true, aliases: ['الجهة', 'العميل', 'اسم العميل', 'party', 'customer', 'المشتري'] },
    { key: 'destination', label: 'الوجهة', aliases: ['الوجهة', 'النوع', 'destination', 'نوع الجهة'] },
    { key: 'source', label: 'مصدر الصرف', aliases: ['المصدر', 'مصدر الصرف', 'source', 'الطازج/المغلف'] },
    { key: 'item', label: 'الصنف', required: true, aliases: ['الصنف', 'النوع', 'item'] },
    { key: 'size', label: 'الحجم', required: true, aliases: ['الحجم', 'المقاس', 'size'] },
    { key: 'packaging', label: 'العبوة', required: true, aliases: ['العبوة', 'التعبئة', 'packaging'] },
    { key: 'qty', label: 'الكمية (كغ)', required: true, aliases: ['الكمية', 'الكميه', 'الوزن', 'qty'] },
    { key: 'unitPrice', label: 'سعر الكغ', aliases: ['السعر', 'سعر', 'سعر الكغ', 'price'] },
    { key: 'currency', label: 'العملة', aliases: ['العملة', 'currency'] },
    { key: 'containerNo', label: 'رقم الحاوية', aliases: ['الحاوية', 'رقم الحاوية', 'container', 'الشحنة', 'رقم الشحنة'] },
    { key: 'notes', label: 'ملاحظات', aliases: ['ملاحظات', 'notes'] },
  ],
  items: [
    { key: 'value', label: 'القيمة (صنف / حجم / عبوة)', required: true, aliases: ['الصنف', 'الأصناف', 'القيمة', 'الاسم', 'value', 'item'] },
  ],
};

/* ---------- تطبيع النصوص العربية للعناوين ---------- */
export const normAr = (s: unknown) =>
  String(s ?? '')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\s_\-\/\\:.,()]/g, '')
    .toLowerCase()
    .trim();

const toLatinDigits = (s: string) =>
  s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
   .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));

/** قراءة رقم عربي/إنجليزي مع فواصل — تُرجع NaN عند الفشل */
export function parseNumber(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const s = toLatinDigits(String(v ?? '')).replace(/[,\s٬]/g, '').replace(/[^\d.\-]/g, '');
  if (!s || s === '-' || s === '.') return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/** قراءة تاريخ بأشكال متعددة: Date، رقم تسلسلي، ISO، dd/mm/yyyy، yyyy/mm/dd */
export function parseDate(v: unknown): string {
  if (v instanceof Date && !isNaN(v.getTime())) return toISO(v);
  if (typeof v === 'number' && Number.isFinite(v)) {
    // رقم تسلسلي من Excel
    const d = XLSX.SSF.parse_date_code(v);
    if (d && d.y) return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const raw = toLatinDigits(String(v ?? '').trim());
  if (!raw) return '';
  let m = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    // افتراض اليوم/الشهر (شائع في الملفات العربية)
    const d1 = Number(m[1]); const d2 = Number(m[2]);
    const day = d1 > 12 ? d1 : d1; const month = d1 > 12 ? d2 : d2;
    return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const d = new Date(raw);
  return isNaN(d.getTime()) ? '' : toISO(d);
}

function toISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---------- قراءة الملف والأوراق ---------- */
export interface SheetPreview {
  name: string;
  headers: string[];
  headerRow: number;
  rows: unknown[][];
  target: ImportTarget;
  mapping: Record<string, number>; // fieldKey → column index
  detected: string;
}

export interface WorkbookPreview { fileName: string; sheets: SheetPreview[]; unknown: string[] }

const HEADER_SCAN_ROWS = 8;

/** تخمين نوع الورقة من اسم الورقة ثم من عناوينها */
export function detectTarget(name: string, headers: string[]): ImportTarget {
  const n = normAr(name);
  const hs = headers.map(normAr).join('|');
  // 1) اسم الورقة أولاً (له الأولوية على العناوين — ورقة «تغليف» تحتوي عمود «سند الاستلام»)
  if (/استلام|receipt|مشتريات/.test(n)) return 'receipts';
  if (/تغليف|مطابق|pack|ربط/.test(n)) return 'packagings';
  if (/صرف|تصدير|مبيعات|issu|sales/.test(n)) return 'issuances';
  if (/قوائم|عنصر|عناصر|اصناف|lists|master/.test(n)) return 'items';
  if (/خلاص|ملخص|summary|لوحة|dashboard|رصيد|احصائ/.test(n)) return 'ignore';
  // 2) ثم من العناوين عند غياب اسم واضح
  if (/تغليف|مطابق/.test(hs)) return 'packagings';
  if (/سند الاستلام|سندات الاستلام|المورد|supplier/.test(hs)) return 'receipts';
  if (/الوجهه|العميل|رقم الحاويه|container|الجهه/.test(hs)) return 'issuances';
  if (/الصنف|الاصناف/.test(hs)) return 'receipts';
  return 'ignore';
}

/** العثور على أنسب صف عناوين وأنسب ورقة */
function pickHeaderRow(rows: unknown[][]): { headerRow: number; headers: string[] } {
  let best = { headerRow: 0, headers: [] as string[], score: 0 };
  for (let r = 0; r < Math.min(HEADER_SCAN_ROWS, rows.length); r++) {
    const cells = (rows[r] ?? []).map((c) => String(c ?? '').trim());
    const texts = cells.filter((c) => c && isNaN(Number(c)));
    const score = texts.length;
    // نُفضّل الصف الأغنى بالنصوص؛ ونقبل صفاً بعنوان واحد لقوائم العمود الواحد
    if (score > best.score && score >= 1) best = { headerRow: r, headers: cells, score };
  }
  return { headerRow: best.headerRow, headers: best.headers };
}

export function autoMap(target: ImportTarget, headers: string[]): Record<string, number> {
  if (target === 'ignore') return {};
  const fields = TARGET_FIELDS[target];
  const normHeaders = headers.map(normAr);
  const out: Record<string, number> = {};
  for (const f of fields) {
    // مطابقة تامة أولاً ثم جزئية
    let idx = normHeaders.findIndex((h) => f.aliases.some((a) => normAr(a) === h));
    if (idx < 0) idx = normHeaders.findIndex((h) => h && f.aliases.some((a) => h.includes(normAr(a)) || normAr(a).includes(h)) && h.length > 1);
    if (idx >= 0) out[f.key] = idx;
  }
  return out;
}

export async function readWorkbookPreview(file: File): Promise<WorkbookPreview> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { cellDates: true });
  const sheets: SheetPreview[] = [];
  const unknown: string[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: '' }) as unknown[][];
    const nonEmpty = rows.filter((r) => (r ?? []).some((c) => String(c ?? '').trim() !== ''));
    if (!nonEmpty.length) { unknown.push(`${name}: ورقة فارغة`); continue; }
    const { headerRow, headers } = pickHeaderRow(rows);
    let target = detectTarget(name, headers);
    if (target === 'ignore') {
      // محاولة أخيرة: تخمين من العناوين
      const hs = headers.map(normAr).join('|');
      if (/كميه|qty|الكمية/.test(hs) && /صنف|item/.test(hs)) target = /تغليف|pack/.test(normAr(name)) ? 'packagings' : /صرف|بيع|issu/.test(normAr(name)) ? 'issuances' : 'receipts';
    }
    const mapping = autoMap(target, headers);
    if (target !== 'ignore' && Object.keys(mapping).length === 0) {
      unknown.push(`${name}: تعذّر التعرف على العناوين — يمكنك ربط الأعمدة يدوياً`);
    }
    sheets.push({ name, headers, headerRow, rows, target, mapping, detected: target });
  }
  return { fileName: file.name, sheets, unknown };
}

/* ---------- بناء خطة الاستيراد ---------- */
export interface ImportRowIssue { sheet: string; rowNo: number; text: string }
export interface ImportPlan {
  receipts: Omit<Receipt, 'id'>[];
  packagings: Omit<PackagingVoucher, 'id'>[];
  issuances: Omit<Issuance, 'id'>[];
  items: string[];
  sizes: string[];
  packagingsList: string[];
  parties: { name: string; kind: 'supplier' | 'customer' }[];
  issues: ImportRowIssue[];
  skipped: number;
  perSheet: { name: string; target: ImportTarget; accepted: number; skipped: number }[];
}

const cell = (row: unknown[], idx?: number) => (idx === undefined || idx < 0 ? '' : (row[idx] ?? ''));
const str = (row: unknown[], idx?: number) => String(cell(row, idx) ?? '').trim();

export function buildImportPlan(preview: WorkbookPreview, db: DB, options: { sheets: Record<string, { target: ImportTarget; mapping: Record<string, number> }> }): ImportPlan {
  const plan: ImportPlan = {
    receipts: [], packagings: [], issuances: [], items: [], sizes: [], packagingsList: [], parties: [],
    issues: [], skipped: 0, perSheet: [],
  };
  const seenReceiptNos = new Set(db.receipts.map((r) => r.voucherNo));
  const seenPkgNos = new Set(db.packagings.map((p) => p.voucherNo));
  const seenIssNos = new Set(db.issuances.map((i) => i.voucherNo));
  const addParty = (name: string, kind: 'supplier' | 'customer') => {
    const n = name.trim();
    if (!n) return;
    if (db.parties.some((p) => p.name.trim() === n)) return;
    if (plan.parties.some((p) => p.name.trim() === n && p.kind === kind)) return;
    plan.parties.push({ name: n, kind });
  };

  for (const sheet of preview.sheets) {
    const cfg = options.sheets[sheet.name] ?? { target: sheet.target, mapping: sheet.mapping };
    if (cfg.target === 'ignore') { plan.perSheet.push({ name: sheet.name, target: 'ignore', accepted: 0, skipped: 0 }); continue; }
    let accepted = 0; let skipped = 0;
    const dataRows = sheet.rows.slice(sheet.headerRow + 1);
    dataRows.forEach((row, i) => {
      const rowNo = sheet.headerRow + 2 + i;
      if (!row || !row.some((c) => String(c ?? '').trim() !== '')) return;
      const val = (k: string) => { const idx = cfg.mapping[k]; return idx === undefined ? '' : cell(row, idx); };
      const sval = (k: string) => String(val(k) ?? '').trim();
      const pushIssue = (text: string) => { plan.issues.push({ sheet: sheet.name, rowNo, text }); skipped += 1; };

      if (cfg.target === 'items') {
        const v = sval('value') || sval('item');
        if (!v) { plan.skipped += 1; return; }
        if (!plan.items.includes(v)) plan.items.push(v);
        accepted += 1;
        return;
      }

      const date = parseDate(val('date')) || todayISO();
      const item = sval('item'); const size = sval('size'); const packaging = sval('packaging');
      const qty = parseNumber(val('qty'));
      if (!item || !size || !packaging) { pushIssue(`الصنف/الحجم/العبوة ناقص`); return; }
      if (!(qty > 0)) { pushIssue(`الكمية غير صالحة: «${sval('qty')}»`); return; }

      if (cfg.target === 'receipts') {
        const supplier = sval('supplier');
        if (!supplier) { pushIssue('اسم المورد مفقود'); return; }
        const voucherNo = sval('voucherNo') || `RST-IMP-${plan.receipts.length + 1}`;
        if (seenReceiptNos.has(voucherNo)) { pushIssue(`رقم السند ${voucherNo} موجود مسبقاً — تم التخطي`); return; }
        const unitPrice = Math.max(0, parseNumber(val('unitPrice')) || 0);
        const currency = (sval('currency') || 'YER').toUpperCase().slice(0, 3) || 'YER';
        seenReceiptNos.add(voucherNo);
        addParty(supplier, 'supplier');
        plan.receipts.push({
          voucherNo, warehouseId: db.settings?.mainWarehouseId || db.warehouses?.[0]?.id || '', date,
          supplierId: '', item, size, packaging, qty, unitPrice, currency,
          notes: sval('notes'), createdBy: 'import', overrideQty: false, _supplierName: supplier,
        } as Omit<Receipt, 'id'> & { _supplierName?: string });
        if (!plan.items.includes(item)) plan.items.push(item);
        if (!plan.sizes.includes(size)) plan.sizes.push(size);
        if (!plan.packagingsList.includes(packaging)) plan.packagingsList.push(packaging);
        accepted += 1;
        return;
      }

      if (cfg.target === 'packagings') {
        const links = sval('receiptLinks').split(/[،,;|\n]+/).map((x) => x.trim()).filter(Boolean);
        if (!links.length) { pushIssue('لم تُحدد سندات الاستلام المرتبطة'); return; }
        if (links.length > 5) { pushIssue(`عدد السندات المرتبطة ${links.length} يتجاوز الحد (5)`); return; }
        const voucherNo = sval('voucherNo') || `PKG-IMP-${plan.packagings.length + 1}`;
        if (seenPkgNos.has(voucherNo)) { pushIssue(`رقم سند التغليف ${voucherNo} موجود مسبقاً — تم التخطي`); return; }
        seenPkgNos.add(voucherNo);
        plan.packagings.push({
          voucherNo, warehouseId: db.settings?.mainWarehouseId || db.warehouses?.[0]?.id || '', date,
          receiptIds: [], item, size, packaging, qty, notes: sval('notes'), createdBy: 'import', overrideQty: false,
          _links: links,
        } as Omit<PackagingVoucher, 'id'> & { _links?: string[] });
        if (!plan.items.includes(item)) plan.items.push(item);
        accepted += 1;
        return;
      }

      if (cfg.target === 'issuances') {
        const party = sval('party');
        if (!party) { pushIssue('اسم الجهة/العميل مفقود'); return; }
        const voucherNo = sval('voucherNo') || `ISS-IMP-${plan.issuances.length + 1}`;
        if (seenIssNos.has(voucherNo)) { pushIssue(`رقم سند الصرف ${voucherNo} موجود مسبقاً — تم التخطي`); return; }
        seenIssNos.add(voucherNo);
        addParty(party, 'customer');
        const source = /طازج|fresh/i.test(sval('source')) ? 'الطازج' : 'المغلف';
        const destination = sval('destination') || (sval('containerNo') || /تصدير|export/i.test(sval('destination')) ? 'تصدير — حاوية' : 'سوق محلي');
        plan.issuances.push({
          voucherNo, warehouseId: db.settings?.mainWarehouseId || db.warehouses?.[0]?.id || '', date,
          partyId: '', destination, source, item, size, packaging, qty,
          unitPrice: Math.max(0, parseNumber(val('unitPrice')) || 0),
          currency: (sval('currency') || 'YER').toUpperCase().slice(0, 3) || 'YER',
          containerNo: sval('containerNo'), notes: sval('notes'), createdBy: 'import', overrideQty: false,
          _partyName: party,
        } as Omit<Issuance, 'id'> & { _partyName?: string });
        if (!plan.items.includes(item)) plan.items.push(item);
        accepted += 1;
        return;
      }
    });
    plan.perSheet.push({ name: sheet.name, target: cfg.target, accepted, skipped });
  }
  return plan;
}

/* ---------- تطبيق الخطة على قاعدة البيانات ---------- */
export interface ImportApplyResult { receipts: number; packagings: number; issuances: number; parties: number; lists: number; warnings: string[] }

export function applyImportPlan(draft: DB, plan: ImportPlan, userId: string, opts: { autoPost: boolean; postReceipt?: (d: DB, r: Receipt) => string | undefined; postIssuance?: (d: DB, x: Issuance) => string | undefined }): ImportApplyResult {
  const res: ImportApplyResult = { receipts: 0, packagings: 0, issuances: 0, parties: 0, lists: 0, warnings: [] };
  const touchedBefore = { items: draft.lists.items.length, sizes: draft.lists.sizes.length, pack: draft.lists.packagings.length };

  const touchList = (list: 'items' | 'sizes' | 'packagings', v: string) => {
    const t = v.trim();
    if (t && !draft.lists[list].includes(t)) draft.lists[list].push(t);
  };
  for (const v of plan.items) touchList('items', v);
  for (const v of plan.sizes) touchList('sizes', v);
  for (const v of plan.packagingsList) touchList('packagings', v);
  res.lists = (draft.lists.items.length - touchedBefore.items) + (draft.lists.sizes.length - touchedBefore.sizes) + (draft.lists.packagings.length - touchedBefore.pack);

  // الأطراف + حساباتها
  const partyByName = new Map(draft.parties.map((p) => [p.name.trim(), p]));
  const ensureParty = (name: string, kind: 'supplier' | 'customer'): string => {
    const n = name.trim();
    const found = partyByName.get(n) ?? draft.parties.find((p) => p.name.trim() === n);
    if (found) return found.id;
    const isCustomer = kind === 'customer';
    const prefix = isCustomer ? 1120 : 2100;
    const existing = draft.accounts.filter((a) => a.code.startsWith(String(prefix))).map((a) => parseInt(a.code, 10)).filter((x) => Number.isFinite(x));
    const code = String(prefix + (existing.length ? Math.max(...existing) - prefix + 1 : 1));
    const accId = uid('acc'); const pid = uid('party');
    draft.accounts.push({ id: accId, code, name: `حساب ${n}`, type: isCustomer ? 'asset' : 'liability', parentId: isCustomer ? 'acc_customers' : 'acc_suppliers', partyId: pid });
    const p = { id: pid, kind, name: n, phone: '', address: '', notes: 'أُنشئ تلقائياً عند الاستيراد من الإكسل', accountId: accId, active: true };
    draft.parties.push(p);
    partyByName.set(n, p);
    res.parties += 1;
    return pid;
  };

  // الاستلام
  for (const raw of plan.receipts) {
    const r = raw as Omit<Receipt, 'id'> & { _supplierName?: string };
    const supplierId = ensureParty(r._supplierName || '', 'supplier');
    draft.counters.receipt += 1;
    const rec: Receipt = {
      id: uid('r'), voucherNo: r.voucherNo || `RST-${draft.counters.receipt}`,
      warehouseId: r.warehouseId || draft.settings.mainWarehouseId || draft.warehouses?.[0]?.id || '',
      date: r.date, supplierId, item: r.item, size: r.size, packaging: r.packaging, qty: r.qty,
      unitPrice: r.unitPrice, currency: r.currency, notes: r.notes, createdBy: userId || 'import', overrideQty: false,
    };
    delete (rec as unknown as Record<string, unknown>)._supplierName;
    draft.receipts.push(rec);
    if (opts.autoPost && rec.unitPrice > 0 && opts.postReceipt) opts.postReceipt(draft, rec);
    res.receipts += 1;
  }

  // التغليف
  const receiptByNo = new Map(draft.receipts.map((r) => [r.voucherNo, r]));
  for (const raw of plan.packagings) {
    const p = raw as Omit<PackagingVoucher, 'id'> & { _links?: string[] };
    const links = (p._links ?? []);
    const ids = links.map((no) => receiptByNo.get(no)?.id).filter(Boolean) as string[];
    // مطابقة المفتاح: أول سند مرتبط يحدد الصنف/الحجم/العبوة للتأكد
    const first = ids.map((id) => draft.receipts.find((r) => r.id === id)).find(Boolean);
    if (first && keyOf(first.item, first.size, first.packaging) !== keyOf(p.item, p.size, p.packaging)) {
      res.warnings.push(`سند التغليف ${p.voucherNo}: مفتاح الصنف لا يطابق سند الاستلام المرتبط (${first.voucherNo})`);
    }
    draft.counters.packaging += 1;
    draft.packagings.push({
      id: uid('pk'), voucherNo: p.voucherNo || `PKG-${draft.counters.packaging}`,
      warehouseId: p.warehouseId || draft.settings.mainWarehouseId || draft.warehouses?.[0]?.id || '',
      date: p.date, receiptIds: ids, item: p.item, size: p.size, packaging: p.packaging, qty: p.qty,
      notes: p.notes, createdBy: userId || 'import', overrideQty: false,
    });
    res.packagings += 1;
  }

  // الصرف
  for (const raw of plan.issuances) {
    const x = raw as Omit<Issuance, 'id'> & { _partyName?: string };
    const partyId = ensureParty(x._partyName || '', 'customer');
    draft.counters.issuance += 1;
    const iss: Issuance = {
      id: uid('i'), voucherNo: x.voucherNo || `ISS-${draft.counters.issuance}`,
      warehouseId: x.warehouseId || draft.settings.mainWarehouseId || draft.warehouses?.[0]?.id || '',
      date: x.date, partyId, destination: x.destination, source: x.source, item: x.item, size: x.size,
      packaging: x.packaging, qty: x.qty, unitPrice: x.unitPrice, currency: x.currency,
      containerNo: x.containerNo, notes: x.notes, createdBy: userId || 'import', overrideQty: false,
    };
    draft.issuances.push(iss);
    if (opts.autoPost && iss.unitPrice > 0 && opts.postIssuance) opts.postIssuance(draft, iss);
    res.issuances += 1;
  }
  return res;
}

/** توليد قالب إكسل جاهز للتعبئة يتوافق تماماً مع معالج الاستيراد */
export function downloadImportTemplate() {
  const wb = XLSX.utils.book_new();
  const mk = (name: string, headers: string[], sample: (string | number)[][]) => {
    const ws = XLSX.utils.aoa_to_sheet([headers, ...sample]);
    ws['!cols'] = headers.map(() => ({ wch: 18 }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  mk('استلام', ['التاريخ', 'رقم السند', 'المورد', 'الصنف', 'الحجم', 'العبوة', 'الكمية', 'سعر الكغ', 'العملة', 'ملاحظات'], [
    [todayISO(), 'RST-1001', 'سالم بن عبود للمصايد', 'تبانة FT', '4_6', 'كرتون 10kg', 2400, 1650, 'YER', 'دفعة أولى'],
  ]);
  mk('تغليف', ['التاريخ', 'رقم السند', 'سندات الاستلام', 'الصنف', 'الحجم', 'العبوة', 'الكمية', 'ملاحظات'], [
    [todayISO(), 'PKG-2001', 'RST-1001', 'تبانة FT', '4_6', 'كرتون 10kg', 2400, 'تغليف كامل'],
  ]);
  mk('صرف', ['التاريخ', 'رقم السند', 'الجهة', 'الوجهة', 'المصدر', 'الصنف', 'الحجم', 'العبوة', 'الكمية', 'سعر الكغ', 'العملة', 'رقم الحاوية', 'ملاحظات'], [
    [todayISO(), 'ISS-3001', 'شركة النور للتصدير', 'تصدير — حاوية', 'المغلف', 'تبانة FT', '4_6', 'كرتون 10kg', 1800, 6.5, 'USD', 'MSKU-4821', 'شحنة تصدير'],
  ]);
  mk('قوائم', ['الصنف'], [['تبانة FT'], ['سيوف A+'], ['ساردين WS']]);
  XLSX.writeFile(wb, `قالب-استيراد-النظام-المتكامل-${new Date().toISOString().slice(0, 10)}.xlsx`);
}
