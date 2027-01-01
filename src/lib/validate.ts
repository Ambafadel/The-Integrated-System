import type { DB } from '../types';

/**
 * فحص سلامة البيانات (Data Integrity) — يكشف أي تلف أو تعارض في قاعدة البيانات المحلية
 * أو في ملف نسخة احتياطية مستورد قبل السماح باستخدامه.
 * ملاحظة: بقية الشاشات تستورد من «../lib.ts»، لذا هذا الملف مستقل تماماً بلا أي تبعيات تشغيلية.
 */
export interface IntegrityIssue {
  level: 'error' | 'warn';
  code: string;
  message: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isArr = (v: unknown): v is unknown[] => Array.isArray(v);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function validateDBShape(raw: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isObject(raw)) return { ok: false, errors: ['الملف ليس كائن بيانات صالحاً'] };
  for (const key of ['users', 'accounts', 'parties', 'receipts', 'packagings', 'issuances', 'journals', 'expenses', 'audit', 'lists', 'settings', 'counters', 'rates']) {
    if (!(key in raw)) errors.push(`حقل مفقود: ${key}`);
  }
  for (const key of ['users', 'accounts', 'parties', 'receipts', 'packagings', 'issuances', 'journals', 'expenses', 'audit']) {
    if (raw[key] !== undefined && !isArr(raw[key])) errors.push(`الحقل ${key} يجب أن يكون قائمة`);
  }
  if (raw.lists !== undefined) {
    if (!isObject(raw.lists)) errors.push('القوائم (lists) غير صالحة');
    else for (const k of ['items', 'sizes', 'packagings', 'sources', 'uoms']) {
      if (!isArr((raw.lists as Record<string, unknown>)[k])) errors.push(`قائمة مفقودة: lists.${k}`);
    }
  }
  if (raw.settings !== undefined && !isObject(raw.settings)) errors.push('الإعدادات (settings) غير صالحة');
  if (raw.counters !== undefined && !isObject(raw.counters)) errors.push('العدادات (counters) غير صالحة');
  if (isArr(raw.users) && raw.users.length === 0) errors.push('لا يوجد أي مستخدم في الملف');
  if (errors.length) return { ok: false, errors };
  return { ok: true, errors: [] };
}

/** ترقيم وفحص منطقي لقاعدة البيانات — يُستخدم عند حلّ التلف وعند فحص النسخ الاحتياطي */
export function checkDBIntegrity(db: DB): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const err = (code: string, message: string) => issues.push({ level: 'error', code, message });
  const warn = (code: string, message: string) => issues.push({ level: 'warn', code, message });

  if (!Array.isArray(db.receipts)) { err('receipts', 'تجريد سندات الاستلام مفقود'); return issues; }
  if (!Array.isArray(db.packagings)) err('packagings', 'تجريد سندات التغليف مفقود');
  if (!Array.isArray(db.issuances)) err('issuances', 'تجريد سندات الصرف مفقود');
  if (!Array.isArray(db.journals)) err('journals', 'تجريد القيود مفقود');
  if (!isObject(db.settings)) err('settings', 'الإعدادات مفقودة');
  if (!isArr(db.users) || db.users.length === 0) err('users', 'لا يوجد مستخدمون في قاعدة البيانات');

  // 1) مراجع السندات الداخلية
  const receiptIds = new Set((db.receipts ?? []).map((r) => r.id));
  for (const p of db.packagings ?? []) {
    for (const rid of p.receiptIds ?? []) {
      if (!receiptIds.has(rid)) warn('packaging-link', `سند التغليف ${p.voucherNo} مرتبط بسند استلام غير موجود (${rid})`);
    }
  }
  // 2) روابط القيود الآلية بالسندات
  const issuanceIds = new Set((db.issuances ?? []).map((i) => i.id));
  for (const j of db.journals ?? []) {
    if (j.linkedType === 'receipt' && j.linkedId && !receiptIds.has(j.linkedId)) warn('journal-link', `القيد ${j.ref} مرتبط بسند استلام محذوف`);
    if (j.linkedType === 'issuance' && j.linkedId && !issuanceIds.has(j.linkedId)) warn('journal-link', `القيد ${j.ref} مرتبط بسند صرف محذوف`);
  }
  // 3) القيود المتوازنة
  for (const j of db.journals ?? []) {
    const d = (j.lines ?? []).reduce((s, l) => s + num(l.debit), 0);
    const c = (j.lines ?? []).reduce((s, l) => s + num(l.credit), 0);
    if (Math.abs(d - c) > 1) err('journal-unbalanced', `القيد ${j.ref} غير متوازن (مدين ${d} / دائن ${c})`);
  }
  // 4) الحسابات المستخدمة في القيود
  const accountIds = new Set((db.accounts ?? []).map((a) => a.id));
  for (const j of db.journals ?? []) {
    for (const l of j.lines ?? []) {
      if (!accountIds.has(l.accountId)) warn('journal-account', `القيد ${j.ref} يحتوي سطراً على حساب غير موجود (${l.accountId})`);
    }
  }
  // 5) الكميات المنطقية
  for (const r of db.receipts ?? []) {
    if (num(r.qty) <= 0) warn('receipt-qty', `سند الاستلام ${r.voucherNo} بكمية غير موجبة`);
  }
  for (const x of db.issuances ?? []) {
    if (num(x.qty) <= 0) warn('issuance-qty', `سند الصرف ${x.voucherNo} بكمية غير موجبة`);
  }
  // 6) تكرار أرقام السندات
  const dupCheck = (label: string, docs: { voucherNo: string }[]) => {
    const seen = new Set<string>();
    for (const d of docs) {
      const v = d.voucherNo;
      if (!v) { err('voucher-missing', `سند ${label} بلا رقم`); continue; }
      if (seen.has(v)) err('voucher-dup', `رقم سند مكرر في ${label}: ${v}`);
      seen.add(v);
    }
  };
  dupCheck('الاستلام', db.receipts ?? []);
  dupCheck('التغليف', db.packagings ?? []);
  dupCheck('الصرف', db.issuances ?? []);
  // 7) المخازن المرتبطة بالسندات
  const warehouseIds = new Set((db.warehouses ?? []).map((w) => w.id));
  for (const r of db.receipts ?? []) if (r.warehouseId && !warehouseIds.has(r.warehouseId)) warn('warehouse-ref', `سند الاستلام ${r.voucherNo} مرتبط بمخزن غير موجود`);
  return issues;
}

export function integritySummary(issues: IntegrityIssue[]) {
  const errors = issues.filter((i) => i.level === 'error');
  const warns = issues.filter((i) => i.level === 'warn');
  return { errors, warns, ok: errors.length === 0 };
}

/** إصلاحات تلقائية خفيفة لأي بيانات مستوردة أو مرمّمة من نسخة تالفة */
export function repairDB(db: DB): DB {
  const fix = { ...db } as DB;
  fix.users = Array.isArray(fix.users) ? fix.users : [];
  fix.receipts = Array.isArray(fix.receipts) ? fix.receipts : [];
  fix.packagings = (Array.isArray(fix.packagings) ? fix.packagings : []).map((p) => ({ ...p, receiptIds: Array.isArray(p.receiptIds) ? p.receiptIds : [] }));
  fix.issuances = Array.isArray(fix.issuances) ? fix.issuances : [];
  fix.journals = (Array.isArray(fix.journals) ? fix.journals : []).map((j) => ({
    ...j,
    lines: Array.isArray(j.lines) ? j.lines : [],
    attachments: Array.isArray(j.attachments) ? j.attachments : [],
  }));
  fix.expenses = Array.isArray(fix.expenses) ? fix.expenses : [];
  fix.audit = Array.isArray(fix.audit) ? fix.audit : [];
  return fix;
}
