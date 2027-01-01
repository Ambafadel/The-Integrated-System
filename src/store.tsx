import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { DB, User } from './types';
import { seedDB, WH_MAIN } from './seed';
import { deviceName, uid } from './lib';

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
  resetDemo: () => void;
  lastSync: string;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  dismissToast: (id: string) => void;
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

function loadDB(): DB {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DB;
      if (parsed && Array.isArray(parsed.users) && parsed.version === 1) return migrateDB(parsed);
    }
  } catch { /* بيانات تالفة — إعادة بذر */ }
  const seeded = seedDB();
  try { localStorage.setItem(DB_KEY, JSON.stringify(seeded)); } catch { /* تجاهل */ }
  return seeded;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<DB>(loadDB);
  const [sessionUserId, setSessionUserId] = useState<string | null>(() => {
    try { return localStorage.getItem(SESSION_KEY); } catch { return null; }
  });
  const [rawActiveWh, setRawActiveWh] = useState<string>(() => {
    try { return localStorage.getItem(WH_KEY) || 'all'; } catch { return 'all'; }
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [lastSync, setLastSync] = useState<string>(new Date().toISOString());
  const skipNextSave = useRef(false);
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

  /* حفظ محلي + مزامنة لحظية بين الأجهزة/التبويبات عبر BroadcastChannel */
  useEffect(() => {
    if (skipNextSave.current) { skipNextSave.current = false; return; }
    try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch {
      toast('مساحة التخزين المحلية ممتلئة — صدّر نسخة احتياطية', 'error');
    }
    try {
      channelRef.current?.postMessage({ type: 'db-updated', from: TAB_ID, ts: new Date().toISOString() });
    } catch { /* تجاهل */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);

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
            if (raw) setDb(JSON.parse(raw) as DB);
          } catch { /* تجاهل */ }
          if (msg.ts) setLastSync(msg.ts);
        }
      };
    } catch { /* متصفح لا يدعم BroadcastChannel */ }
    const onStorage = (e: StorageEvent) => {
      if (e.key === DB_KEY && e.newValue) {
        skipNextSave.current = true;
        try { setDb(JSON.parse(e.newValue) as DB); setLastSync(new Date().toISOString()); } catch { /* تجاهل */ }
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

  const resetDemo = useCallback(() => {
    const fresh = seedDB();
    setDb(fresh);
    toast('تمت إعادة تعيين البيانات التجريبية');
  }, [toast]);

  const value: StoreCtx = { db, currentUser, setSessionUser, activeWarehouseId, setActiveWarehouseId, update, replaceDB, resetDemo, lastSync, toasts, toast, dismissToast };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
