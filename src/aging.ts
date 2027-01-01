import type { DB, Party } from './types';
import { daysBetween, money, toBase, todayISO } from './lib';

/* ============================================================
   تقرير أعمار الذمم (Aging) والقائمة النقدية الشهرية
   ============================================================ */

export interface AgingBucket { label: string; from: number; to: number }
export const AGING_BUCKETS: AgingBucket[] = [
  { label: 'غير مستحقة (٠ يوم)', from: -99999, to: 0 },
  { label: '١ – ٣٠ يوم', from: 1, to: 30 },
  { label: '٣١ – ٦٠ يوم', from: 31, to: 60 },
  { label: '٦١ – ٩٠ يوم', from: 61, to: 90 },
  { label: 'أكثر من ٩٠ يوم', from: 91, to: 99999 },
];

export type AgingKind = 'receivable' | 'payable';

export interface OpenDoc {
  partyId: string;
  partyName: string;
  partyKind: Party['kind'];
  kind: AgingKind;
  journalId: string;
  date: string;
  ref: string;
  description: string;
  /** القيمة المفتوحة للطرف (بالريال اليمني) */
  amount: number;
  ageDays: number;
  bucket: number; // فهرس AGING_BUCKETS
}

export interface PartyAging {
  partyId: string;
  partyName: string;
  phone: string;
  kind: AgingKind;
  balance: number;
  buckets: number[];
  oldestDate: string;
  oldestDays: number;
  docs: OpenDoc[];
}

export interface AgingReport {
  asOf: string;
  receivables: PartyAging[];
  payables: PartyAging[];
  recTotals: { balance: number; buckets: number[] };
  payTotals: { balance: number; buckets: number[] };
}

const bucketIndex = (age: number) => {
  for (let i = 0; i < AGING_BUCKETS.length; i++) {
    if (age >= AGING_BUCKETS[i].from && age <= AGING_BUCKETS[i].to) return i;
  }
  return AGING_BUCKETS.length - 1;
};

/**
 * تسوية الحساب (FIFO): تُقابل الدفعات/التحصيلات بأقدم الفواتير أولاً،
 * والمتبقي غير المسدد يُعرض في شريحة عمره حسب تاريخ الفاتورة.
 * - الذمم المدينة (عملاء): الأصول ← رصيد مدين = ما لنا على العميل.
 * - الذمم الدائنة (موردون): الخصوم ← رصيد دائن = ما علينا للمورد.
 */
export function agingReport(db: DB, asOfDate = todayISO()): AgingReport {
  const out: AgingReport = {
    asOf: asOfDate,
    receivables: [], payables: [],
    recTotals: { balance: 0, buckets: AGING_BUCKETS.map(() => 0) },
    payTotals: { balance: 0, buckets: AGING_BUCKETS.map(() => 0) },
  };

  for (const p of db.parties) {
    if (!p.accountId) continue;
    // حركات الحساب حتى تاريخ التقرير مرتبة زمنياً
    const moves = db.journals
      .filter((j) => j.date <= asOfDate)
      .flatMap((j) => j.lines.filter((l) => l.accountId === p.accountId).map((l) => ({
        journalId: j.id, date: j.date, ref: j.ref, description: j.description,
        debit: Number(l.debit || 0), credit: Number(l.credit || 0),
      })))
      .sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));

    const netDebit = moves.reduce((s, m) => s + m.debit - m.credit, 0);
    if (Math.abs(netDebit) < 0.5) continue;

    const isReceivable = netDebit > 0; // مدين = ذمة على العميل
    const kind: AgingKind = isReceivable ? 'receivable' : 'payable';

    // فواتير (الزيادة في المدين للعملاء أو في الدائن للموردين) + تسويات (الطرف المقابل)
    type Doc = { journalId: string; date: string; ref: string; description: string; amount: number; open: number };
    const docs: Doc[] = [];
    const settle: Doc[] = [];

    for (const m of moves) {
      const isInvoice = isReceivable ? m.debit > 0 : m.credit > 0;
      const amount = isReceivable ? (m.debit > 0 ? m.debit : 0) : (m.credit > 0 ? m.credit : 0);
      const settleAmount = isReceivable ? m.credit : m.debit;
      if (isInvoice && amount > 0) docs.push({ journalId: m.journalId, date: m.date, ref: m.ref, description: m.description, amount, open: amount });
      if (settleAmount > 0) settle.push({ journalId: m.journalId, date: m.date, ref: m.ref, description: m.description, amount: settleAmount, open: settleAmount });
    }

    // تسوية FIFO: كل سداد يُخصم من أقدم الفواتير
    let pool = settle.reduce((s, x) => s + x.open, 0);
    for (const d of docs) {
      if (pool <= 0) break;
      const take = Math.min(d.open, pool);
      d.open -= take; pool -= take;
    }
    const openDocs = docs.filter((d) => d.open > 0.5).map((d) => {
      const age = Math.max(0, daysBetween(d.date, asOfDate));
      return {
        partyId: p.id, partyName: p.name, partyKind: p.kind, kind,
        journalId: d.journalId, date: d.date, ref: d.ref, description: d.description,
        amount: d.open, ageDays: age, bucket: bucketIndex(age),
      } as OpenDoc;
    });

    if (!openDocs.length) continue;
    const buckets = AGING_BUCKETS.map(() => 0);
    for (const d of openDocs) buckets[d.bucket] += d.amount;
    const oldest = openDocs.reduce((a, b) => (a.date < b.date ? a : b));
    const pa: PartyAging = {
      partyId: p.id, partyName: p.name, phone: p.phone, kind,
      balance: openDocs.reduce((s, d) => s + d.amount, 0),
      buckets, oldestDate: oldest.date, oldestDays: oldest.ageDays, docs: openDocs.sort((a, b) => a.date.localeCompare(b.date)),
    };
    if (isReceivable) {
      out.receivables.push(pa);
      out.recTotals.balance += pa.balance;
      pa.buckets.forEach((v, i) => { out.recTotals.buckets[i] += v; });
    } else {
      out.payables.push(pa);
      out.payTotals.balance += pa.balance;
      pa.buckets.forEach((v, i) => { out.payTotals.buckets[i] += v; });
    }
  }
  out.receivables.sort((a, b) => b.balance - a.balance);
  out.payables.sort((a, b) => b.balance - a.balance);
  return out;
}

/* ============================================================
   القائمة النقدية الشهرية (التدفقات النقدية — أساس نقدي)
   ============================================================ */
export interface CashMonth {
  ym: string;
  label: string;
  inflow: number;   // مدين الصندوق والبنوك (تحصيلات وإيداعات)
  outflow: number;  // دائن الصندوق والبنوك (مدفوعات)
  net: number;
  closing: number;  // الرصيد التراكمي في نهاية الشهر
  items: { date: string; ref: string; description: string; amount: number }[];
}

export interface CashFlowReport {
  months: CashMonth[];
  openingBalance: number;
  closing: number;
  totalIn: number;
  totalOut: number;
  cashAccounts: { id: string; name: string }[];
}

/** حسابات النقدية: أي حساب أصل نقدي/بنكي (صناديق وبنوك) */
export function cashAccounts(db: DB) {
  return db.accounts.filter((a) => a.type === 'asset' && /صندوق|بنك|نقد|خزينة|صك/.test(a.name)).map((a) => ({ id: a.id, name: a.name }));
}

export function cashFlowReport(db: DB, monthsCount = 6, asOfDate = todayISO()): CashFlowReport {
  const accounts = cashAccounts(db);
  const ids = new Set(accounts.map((a) => a.id));
  const today = new Date(asOfDate + 'T00:00:00');

  const monthKeys: { ym: string; label: string }[] = [];
  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    monthKeys.push({
      ym: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleDateString('ar-EG', { month: 'short', year: 'numeric' }),
    });
  }
  const firstYM = monthKeys[0]?.ym ?? '';

  // رصيد افتتاحي = صافي حركة النقدية قبل أول شهر معروض
  let opening = 0;
  const perMonth = new Map<string, { inflow: number; outflow: number; items: { date: string; ref: string; description: string; amount: number }[] }>();
  for (const k of monthKeys) perMonth.set(k.ym, { inflow: 0, outflow: 0, items: [] });

  for (const j of db.journals) {
    for (const l of j.lines) {
      if (!ids.has(l.accountId)) continue;
      const amt = Number(l.debit || 0) - Number(l.credit || 0);
      if (Math.abs(amt) < 0.01) continue;
      const ym = j.date.slice(0, 7);
      if (j.date > asOfDate) continue;
      if (ym < firstYM) { opening += amt; continue; }
      const bucket = perMonth.get(ym);
      if (!bucket) continue;
      if (amt > 0) bucket.inflow += amt; else bucket.outflow += -amt;
      bucket.items.push({ date: j.date, ref: j.ref, description: j.description, amount: amt });
    }
  }

  let running = opening;
  const months: CashMonth[] = monthKeys.map(({ ym, label }) => {
    const b = perMonth.get(ym)!;
    running += b.inflow - b.outflow;
    return {
      ym, label, inflow: b.inflow, outflow: b.outflow, net: b.inflow - b.outflow, closing: running,
      items: b.items.sort((a, b2) => a.date.localeCompare(b2.date)),
    };
  });

  const totalIn = months.reduce((s, m) => s + m.inflow, 0);
  const totalOut = months.reduce((s, m) => s + m.outflow, 0);
  return { months, openingBalance: opening, closing: running, totalIn, totalOut, cashAccounts: accounts };
}

/** قيمة نقدية معبّرة للعرض */
export const cashLabel = (n: number) => `${money(Math.round(n))} ريال`;
export const inBase = (db: DB, amount: number, currency: string, date: string) => toBase(db, amount, currency, date);
