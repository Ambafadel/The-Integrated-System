import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { DB, User } from './types';
import { seedDB, WH_MAIN } from './seed';
import { checkDBIntegrity, deviceName, repairDB, setPrintBrand, uid, validateDBShape } from './lib';
import { queueClear, queueLoad, queueSave, queueSizeKB, type PendingSync } from './queue';
import { pushQueue, syncConfig } from './sync';

const DB_KEY = 'ti.db.v1';
const SESSION_KEY = 'ti.session.v1';
const WH_KEY = 'ti.wh.v1';
const CHANNEL = 'integrated-system-sync';
const TAB_ID = uid('tab');

export interface Toast { id: string; kind: 'success' | 'error' | 'info'; text: string }

interface AuditInfo { action: string; entity: string; entityId?: string; details?: string }

interface StoreCtx {
  db: DB;
  currentUser: User | null;
  setSessionUser: (id: string | null) => void;
  activeWarehouseId: string; // 'all' أو معرّف مخزن (يُلغى عند تعيين مخزن للمستخدم)
  setActiveWarehouseId: (id: string) => void;
  update: (recipe: (draft: DB) => void, audit?: AuditInfo) => void;
  replaceDB: (next: DB) => void;
  /** استيراد نسخة احتياطية بدمج آمن مع البيانات الحالية ثم فحص السلامة */
  importBackup: (raw: unknown, mode?: 'merge' | 'replace') => ImportResult;
  /** نتيجة الاسترجاع التلقائي عند الإقلاع (تلف جزئي أُصلح، أو إعادة بذر كاملة) */
  recovered: { status: 'repaired' | 'reset'; reason: string; brokenRaw?: string } | null;
  /* ---------- وضع عدم الاتصال الكامل وقائمة انتظار المزامنة ---------- */
  online: boolean;
  /** التعديلات المحفوظة محلياً بانتظار المزامنة (فارغة عند وجود اتصال أو بعد نجاح الرفع) */
  pending: PendingSync | null;
  pendingSizeKB: number;
  syncing: boolean;
  lastQueuePush: { ok: boolean; message: string; at: string } | null;
  cloudUrl: string;
  /** محاولة رفع/مزامنة الحزمة المعلّقة الآن */
  syncNow: () => Promise<{ ok: boolean; message: string; at: string }>;
  /** حذف الحزمة المعلّقة (بعد رفعها يدوياً من نسخة احتياطية مثلاً) */
  discardPending: () => void;
  resetDemo: () => void;
  lastSync: string;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  dismissToast: (id: string) => void;
}

export interface ImportResult {
  ok: boolean;
  message: string;
  /** تفاصيل ما تم دمجه أو استبعاده من الملف */
  added: string[];
  skipped: string[];
  warnings: string[];
}

const Ctx = createContext<StoreCtx>(null!);
export const useStore = () => useContext(Ctx);


/** ترقية قاعدة بيانات قديمة (قبل إضافة الفروع/الجرد/الإقفال/المطابقة) دون فقدان أي بيانات */
export function migrateDB(db: DB): DB {
  db.branches ??= [
    { id: 'br_main', name: 'المقر الرئيسي — المكلا', code: 'MUK', address: 'المكلا — حضرموت', phone: '', active: true, isMain: true },
  ];
  db.warehouses ??= [
    { id: WH_MAIN, name: 'مخزن التغليف والصرف الرئيسي', code: 'WH-MUK-01', branchId: 'br_main', location: '', active: true },
  ];
  db.transfers ??= [];
  db.stockCounts ??= [];
  db.stockAdjustments ??= [];
  db.minStocks ??= [];
  db.periodLocks ??= [];
  db.bankRecs ??= [];
  db.settings.mainWarehouseId ||= db.warehouses[0]?.id ?? WH_MAIN;
  db.settings.defaultShelfLifeDays ??= 180;
  db.settings.itemShelfLife ??= {};
  db.counters.transfer ??= 5000;
  db.counters.count ??= 7000;
  db.counters.bankrec ??= 9000;
  if (!db.accounts.some((a) => a.code === '4300')) db.accounts.push({ id: 'acc_other_rev', code: '4300', name: 'إيرادات أخرى وفروقات جرد وبنوك', type: 'revenue', parentId: 'acc_rev' });
  if (!db.accounts.some((a) => a.code === '5300')) db.accounts.push({ id: 'acc_inv_loss', code: '5300', name: 'خسائر وفروقات الجرد', type: 'expense', parentId: 'acc_exp' });
  const mainWh = db.settings.mainWarehouseId || WH_MAIN;
  for (const r of db.receipts) r.warehouseId ||= mainWh;
  for (const pk of db.packagings) pk.warehouseId ||= mainWh;
  for (const i of db.issuances) i.warehouseId ||= mainWh;
  for (const u of db.users) u.warehouseId ??= '';
  return db;
}

/** نتيجة تحميل قاعدة البيانات مع سبب أي استرجاع تلقائي */
export interface LoadResult {
  db: DB;
  /** حالة الاسترجاع: ok = سليم، repaired = أُصلح تلقائياً، reset = أُعيد بذر البيانات التجريبية */
  status: 'ok' | 'repaired' | 'reset';
  reason: string;
  /** نسخة خام من البيانات التالفة للسماح بتنزيلها قبل استبدالها */
  brokenRaw?: string;
}

/** فحص + إصلاح أي قاعدة بيانات قادمة من التخزين المحلي أو من ملف نسخة احتياطية */
export function normalizeLoadedDB(candidate: unknown, rawText?: string): LoadResult {
  const shape = validateDBShape(candidate);
  if (!shape.ok) {
    return {
      db: seedDB(), status: 'reset',
      reason: `البيانات المحفوظة غير مكتملة (${shape.errors.slice(0, 2).join('، ')})`,
      brokenRaw: rawText ?? (candidate ? JSON.stringify(candidate).slice(0, 200000) : undefined),
    };
  }
  let db = migrateDB(candidate as DB);
  const issues = checkDBIntegrity(db);
  const summary = issues.filter((i) => i.level === 'error');
  if (summary.length) {
    db = repairDB(db);
    const after = checkDBIntegrity(db).filter((i) => i.level === 'error');
    if (after.length) {
      return {
        db: seedDB(), status: 'reset',
        reason: `أخطاء بنيوية في البيانات المحفوظة: ${after.slice(0, 2).map((i) => i.message).join('؛ ')}`,
        brokenRaw: rawText ?? JSON.stringify(candidate).slice(0, 200000),
      };
    }
    return { db, status: 'repaired', reason: summary.slice(0, 2).map((i) => i.message).join('؛ '), brokenRaw: rawText };
  }
  return { db, status: 'ok', reason: '' };
}

function loadDB(): LoadResult {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw && raw.trim().length > 2) {
      let parsed: unknown = null;
      let parseFailed = false;
      try { parsed = JSON.parse(raw); } catch { parseFailed = true; }
      if (!parseFailed && parsed && typeof parsed === 'object') {
        // الإصدار الحالي أو إصدار أقدم — يُفحص ويُرقّى مع الحفاظ على البيانات
        const res = normalizeLoadedDB(parsed, raw);
        if (res.status !== 'reset') return res;
        // بيانات تالفة بنيوياً: إعادة بذر مع الإبقاء على النسخة التالفة للتنزيل
        try { localStorage.setItem(DB_KEY, JSON.stringify(res.db)); } catch { /* تجاهل */ }
        return res;
      }
      if (parseFailed) {
        // ملف التخزين المحلي غير قابل للقراءة (JSON تالف)
        const seeded = seedDB();
        try { localStorage.setItem(DB_KEY, JSON.stringify(seeded)); } catch { /* تجاهل */ }
        return {
          db: seeded, status: 'reset',
          reason: 'النسخة المحفوظة في هذا الجهاز كانت تالفة (تعذّر قراءة JSON) — أُعيدت البيانات التجريبية',
          brokenRaw: raw.slice(0, 200000),
        };
      }
    }
  } catch { /* التخزين غير متاح — إعادة بذر */ }
  const seeded = seedDB();
  try { localStorage.setItem(DB_KEY, JSON.stringify(seeded)); } catch { /* تجاهل */ }
  return { db: seeded, status: 'ok', reason: '' };
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [boot] = useState<LoadResult>(() => loadDB());
  const [db, setDb] = useState<DB>(boot.db);
  const [sessionUserId, setSessionUserId] = useState<string | null>(() => {
    try { return localStorage.getItem(SESSION_KEY); } catch { return null; }
  });
  const [rawActiveWh, setRawActiveWh] = useState<string>(() => {
    try { return localStorage.getItem(WH_KEY) || 'all'; } catch { return 'all'; }
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [lastSync, setLastSync] = useState<string>(new Date().toISOString());
  const [online, setOnline] = useState<boolean>(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [pending, setPending] = useState<PendingSync | null>(() => queueLoad());
  const [syncing, setSyncing] = useState(false);
  const [lastQueuePush, setLastQueuePush] = useState<{ ok: boolean; message: string; at: string } | null>(null);
  const onlineRef = useRef(online);
  const skipNextSave = useRef(false);
  const firstSaveRef = useRef(true);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const currentUser = db.users.find((u) => u.id === sessionUserId && u.active) ?? null;
  const activeWarehouseId = currentUser?.warehouseId || rawActiveWh || 'all';
  const setActiveWarehouseId = useCallback((id: string) => {
    setRawActiveWh(id);
    try { localStorage.setItem(WH_KEY, id); } catch { /* تجاهل */ }
  }, []);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = uid('t');
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  /* حفظ محلي + مزامنة لحظية بين الأجهزة/التبويبات عبر BroadcastChannel + تسجيل التعديلات في قائمة الانتظار عند انقطاع الاتصال */
  useEffect(() => {
    if (skipNextSave.current) { skipNextSave.current = false; return; }
    try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch {
      toast('مساحة التخزين المحلية ممتلئة — صدّر نسخة احتياطية', 'error');
    }
    if (firstSaveRef.current) {
      firstSaveRef.current = false;
    } else if (!online) {
      // وضع عدم الاتصال: كل تعديل يُسجَّل في قائمة انتظار المزامنة (تُرفع تلقائياً عند عودة الشبكة)
      const q = queueSave(db, queueLoad()?.count ?? 0, deviceName());
      setPending(q);
    }
    try {
      channelRef.current?.postMessage({ type: 'db-updated', from: TAB_ID, ts: new Date().toISOString() });
    } catch { /* تجاهل */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, online]);

  /* متابعة حالة الشبكة: عند العودة تُرفع قائمة الانتظار تلقائياً */
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => { window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline); };
  }, []);

  useEffect(() => { onlineRef.current = online; }, [online]);

  useEffect(() => {
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel(CHANNEL);
      channelRef.current = ch;
      ch.onmessage = (ev) => {
        const msg = ev.data as { type?: string; from?: string; ts?: string };
        if (msg?.type === 'db-updated' && msg.from !== TAB_ID) {
          skipNextSave.current = true;
          try {
            const raw = localStorage.getItem(DB_KEY);
            if (raw) setDb(migrateDB(JSON.parse(raw) as DB));
          } catch { /* تجاهل */ }
          if (msg.ts) setLastSync(msg.ts);
        }
      };
    } catch { /* متصفح لا يدعم BroadcastChannel */ }
    const onStorage = (e: StorageEvent) => {
      if (e.key === DB_KEY && e.newValue) {
        skipNextSave.current = true;
        try { setDb(migrateDB(JSON.parse(e.newValue) as DB)); setLastSync(new Date().toISOString()); } catch { /* تجاهل */ }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('storage', onStorage); ch?.close(); };
  }, []);

  const setSessionUser = useCallback((id: string | null) => {
    setSessionUserId(id);
    try {
      if (id) localStorage.setItem(SESSION_KEY, id); else localStorage.removeItem(SESSION_KEY);
    } catch { /* تجاهل */ }
  }, []);

  const update = useCallback((recipe: (draft: DB) => void, audit?: AuditInfo) => {
    setDb((prev) => {
      const next: DB = structuredClone(prev);
      recipe(next);
      if (audit) {
        const user = next.users.find((u) => u.id === sessionUserId);
        next.audit.unshift({
          id: uid('a'), ts: new Date().toISOString(),
          userId: user?.id ?? 'system', userName: user?.name ?? 'النظام',
          action: audit.action, entity: audit.entity, entityId: audit.entityId ?? '',
          details: audit.details ?? '', device: deviceName(),
        });
        next.audit = next.audit.slice(0, 500);
      }
      return next;
    });
    setLastSync(new Date().toISOString());
  }, [sessionUserId]);

  const replaceDB = useCallback((next: DB) => { setDb(next); }, []);

  const importBackup = useCallback((raw: unknown, mode: 'merge' | 'replace' = 'merge'): ImportResult => {
    const shape = validateDBShape(raw);
    if (!shape.ok) {
      return { ok: false, added: [], skipped: [], warnings: shape.errors, message: `ملف غير صالح — ${shape.errors.slice(0, 2).join('، ')}` };
    }
    const incoming = migrateDB(repairDB(structuredClone(raw as DB)));
    const issues = checkDBIntegrity(incoming);
    const incomingWarnings = issues.filter((i) => i.level === 'warn').slice(0, 6).map((i) => i.message);
    const incomingErrors = issues.filter((i) => i.level === 'error');
    if (incomingErrors.length > 2) {
      return { ok: false, added: [], skipped: [], warnings: incomingErrors.slice(0, 4).map((i) => i.message), message: 'الملف يحتوي أخطاءً بنيوية متعددة — رُفض الاستيراد' };
    }
    if (mode === 'replace') {
      setDb(incoming);
      setLastSync(new Date().toISOString());
      return { ok: true, added: ['استبدال كامل للبيانات'], skipped: [], warnings: incomingWarnings, message: `تم استبدال البيانات بالكامل (${incoming.receipts.length} سند استلام، ${incoming.journals.length} قيد)` };
    }
    const next: DB = structuredClone(db);
    {
      const added: string[] = [];
      const skipped: string[] = [];
      // 1) دمج القوائم (الأصناف، الأحجام، العبوات، المصادر، الوحدات)
      for (const key of ['items', 'sizes', 'packagings', 'sources', 'uoms'] as const) {
        const merged = new Set([...next.lists[key], ...incoming.lists[key]]);
        if (merged.size !== next.lists[key].length) added.push(`قائمة ${key} (+${merged.size - next.lists[key].length})`);
        next.lists[key] = [...merged];
      }
      // 2) دمج السجلات: لا تكرار للمعرّف ولا للرقم التسلسلي، ولا حذف لأي بيانات حالية
      const mergeById = <T extends { id: string }>(cur: T[], inc: T[], label: string, key: string | ((x: T) => string)) => {
        const byId = new Map(cur.map((x) => [x.id, x]));
        const keyFn = typeof key === 'function' ? key : (x: T) => String((x as never as Record<string, unknown>)[key] ?? '');
        const keys = new Set(cur.map(keyFn));
        let addedN = 0; let skippedN = 0;
        for (const f of inc) {
          const k = keyFn(f);
          const idTaken = !f.id || byId.has(f.id);
          const keyTaken = k !== '' && keys.has(k);
          if (idTaken || keyTaken) { skippedN += 1; continue; }
          byId.set(f.id, f);
          if (k !== '') keys.add(k);
          addedN += 1;
        }
        if (addedN) added.push(`${label} (+${addedN})`);
        if (skippedN || !addedN) skipped.push(`${label} (${skippedN ? `${skippedN} مكرر/موجود` : 'لا جديد'})`);
        return [...byId.values()];
      };
      next.receipts = mergeById(next.receipts, incoming.receipts, 'سندات الاستلام', 'voucherNo');
      next.packagings = mergeById(next.packagings, incoming.packagings, 'سندات التغليف', 'voucherNo');
      next.issuances = mergeById(next.issuances, incoming.issuances, 'سندات الصرف', 'voucherNo');
      next.journals = mergeById(next.journals, incoming.journals, 'القيود المحاسبية', 'ref');
      next.expenses = mergeById(next.expenses, incoming.expenses, 'المصروفات', (e) => `${e.date}|${e.amount}|${e.category}|${e.description}`);
      next.parties = mergeById(next.parties, incoming.parties, 'الأطراف', 'name');
      next.accounts = mergeById(next.accounts, incoming.accounts, 'الحسابات', 'code');
      next.transfers = mergeById(next.transfers ?? [], incoming.transfers ?? [], 'التحويلات', 'voucherNo');
      next.stockCounts = mergeById(next.stockCounts ?? [], incoming.stockCounts ?? [], 'جلسات الجرد', 'code');
      next.minStocks = mergeById(next.minStocks ?? [], incoming.minStocks ?? [], 'الحدود الدنيا', 'id');
      next.periodLocks = mergeById(next.periodLocks ?? [], incoming.periodLocks ?? [], 'إقفال الفترات', 'yearMonth');
      next.bankRecs = mergeById(next.bankRecs ?? [], incoming.bankRecs ?? [], 'المطابقات البنكية', 'code');
      // 3) أسعار الصرف: تُعتمد أحدث نسخة لكل (عملة + تاريخ)
      {
        const key = (r: DB['rates'][0]) => `${r.code}|${r.date}`;
        const map = new Map(next.rates.map((r) => [key(r), r]));
        let n = 0;
        for (const r of incoming.rates) if (!map.has(key(r))) { map.set(key(r), r); n += 1; }
        next.rates = [...map.values()];
        if (n) added.push(`أسعار صرف (+${n})`); else skipped.push('أسعار الصرف (لا جديد)');
      }
      // 4) المستخدمون: لا نضيف مستخدمين من ملف خارجي تلقائياً لأسباب أمنية — نُبلّغ فقط
      const newUsers = incoming.users.filter((u) => !next.users.some((x) => x.email.toLowerCase() === u.email.toLowerCase()));
      if (newUsers.length) skipped.push(`مستخدمون في الملف لم يُضافوا (${newUsers.map((u) => u.email).join('، ')}) — أضفهم من الإعدادات بصلاحية المدير العام`);
      // 5) الفروع والمخازن
      next.branches = mergeById(next.branches ?? [], incoming.branches ?? [], 'الفروع', 'code');
      next.warehouses = mergeById(next.warehouses ?? [], incoming.warehouses ?? [], 'المخازن', 'code');
      // 6) العدادت: تُرفع لأكبر رقم مستخدم لتفادي تكرار أرقام السندات
      for (const k of ['receipt', 'packaging', 'issuance', 'journal', 'transfer', 'count', 'bankrec'] as const) {
        next.counters[k] = Math.max(next.counters[k] ?? 0, incoming.counters?.[k] ?? 0);
      }
      // 7) سجل الرقابة: دمج بلا تكرار مع إضافة إشعار الاستيراد
      {
        const seen = new Set(next.audit.map((a) => a.id));
        const fresh = incoming.audit.filter((a) => a.id && !seen.has(a.id));
        next.audit = [...fresh, ...next.audit].slice(0, 500);
        if (fresh.length) added.push(`سجل الرقابة (+${fresh.length})`);
      }
      next.audit.unshift({
        id: uid('a'), ts: new Date().toISOString(), userId: 'system', userName: 'النظام', action: 'استيراد نسخة احتياطية',
        entity: 'البيانات', entityId: '', details: `دمج آمن: ${added.join('، ') || 'لا تغييرات'}`, device: deviceName(),
      });
      setDb(next);
      setLastSync(new Date().toISOString());
      return {
        ok: true, added, skipped, warnings: incomingWarnings,
        message: `تم الدمج الآمن: ${added.length ? added.join('، ') : 'لا توجد بيانات جديدة'}${skipped.length ? ` — تم تجاهل/تكرار: ${skipped.length} عنصراً` : ''}`,
      };
    }
  }, [db]);

  const resetDemo = useCallback(() => {
    const fresh = seedDB();
    setDb(fresh);
    toast('تمت إعادة تعيين البيانات التجريبية');
  }, [toast]);

  const syncNow = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await pushQueue(queueLoad());
      // نُبقي الحزمة معلّقة إن لم يكن هناك خادم مربوط أو لا يوجد اتصال — حتى لا تضيع من العلاقة
      const stillLocal = res.message.includes('غير مربوط') || res.message.includes('لا يوجد اتصال');
      if (res.ok && !stillLocal) setPending(null);
      else setPending(queueLoad());
      setLastQueuePush(res);
      setLastSync(new Date().toISOString());
      return res;
    } finally { setSyncing(false); }
  }, []);

  const discardPending = useCallback(() => { queueClear(); setPending(null); }, []);

  /** عند عودة الاتصال: رفع ما تَراكم من تعديلات أثناء انقطاع الشبكة */
  useEffect(() => {
    if (!online) return;
    const q = queueLoad();
    if (!q) return;
    void (async () => {
      setSyncing(true);
      const res = await pushQueue(q);
      setLastQueuePush(res);
      const stillLocal = res.message.includes('غير مربوط') || res.message.includes('لا يوجد اتصال');
      if (res.ok && !stillLocal) { setPending(null); toast(res.message); }
      else { setPending(queueLoad()); if (res.ok) toast(res.message, 'info'); }
      setSyncing(false);
      setLastSync(new Date().toISOString());
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const recovered = useMemo(
    () => (boot.status === 'reset' || boot.status === 'repaired'
      ? { status: boot.status, reason: boot.reason, brokenRaw: boot.brokenRaw }
      : null),
    [boot]
  );

  /** هوية المنشأة في التقارير المطبوعة (PDF) تتحدث فوراً مع الإعدادات */
  useEffect(() => {
    setPrintBrand({
      name: db.settings.establishmentName || 'المنشأة',
      description: db.settings.description || '',
      phone: db.settings.phone || '',
      address: db.settings.address || '',
      logo: db.settings.logoDataUrl || 'icons/icon-512.png',
    });
  }, [db.settings.establishmentName, db.settings.description, db.settings.phone, db.settings.address, db.settings.logoDataUrl]);

  /** فحص سلامة البيانات في وضع التطوير فقط — طباعة تحذيرية للمطور */
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const issues = checkDBIntegrity(db).filter((i) => i.level === 'error');
    if (issues.length) console.warn(`[Integrity] ${issues.length} مشكلة في البيانات:`, issues.slice(0, 5).map((i) => i.message));
  }, [db]);

  const pendingSizeKB = useMemo(() => queueSizeKB(pending), [pending]);
  const cloudUrl = syncConfig().url;

  const value: StoreCtx = {
    db, currentUser, setSessionUser, activeWarehouseId, setActiveWarehouseId, update, replaceDB, importBackup, recovered,
    online, pending, pendingSizeKB, syncing, lastQueuePush, cloudUrl, syncNow, discardPending,
    resetDemo, lastSync, toasts, toast, dismissToast,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
