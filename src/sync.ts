import type { DB } from './types';
import { queueClear, queueLoad, queueSave, SYNC_URL, type PendingSync } from './queue';

/**
 * طبقة المزامنة السحابية (اختيارية):
 * - بلا متغير البيئة VITE_SYNC_URL يعمل التطبيق محلياً بالكامل (وضع عدم الاتصال الأصلي).
 * - عند ضبط العنوان، تُرفع الحزمة المعلّقة تلقائياً عند عودة الشبكة (POST {url}).
 *   الشكل المتوقع للخادم: POST JSON { device, queuedAt, db } ويعيد 200 عند الحفظ.
 */
export interface SyncConfig { url: string; enabled: boolean }
export const syncConfig = (): SyncConfig => ({ url: SYNC_URL, enabled: !!SYNC_URL });

function online(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export interface PushResult { ok: boolean; message: string; at: string }

/** رفع الحزمة المعلّقة إلى الخادم السحابي */
export async function pushQueue(queue: PendingSync | null): Promise<PushResult> {
  const at = new Date().toISOString();
  if (!queue) return { ok: true, message: 'لا توجد تعديلات معلّقة', at };
  if (!syncConfig().enabled) {
    return { ok: true, message: 'الخادم السحابي غير مربوط (VITE_SYNC_URL غير محدد) — الحزمة محفوظة محلياً', at };
  }
  if (!online()) return { ok: false, message: 'لا يوجد اتصال بالشبكة — ستُرفع الحزمة تلقائياً عند عودة الاتصال', at };
  try {
    const res = await fetch(syncConfig().url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device: queue.device, queuedAt: queue.lastTs, operations: queue.count, db: queue.snapshot }),
    });
    if (!res.ok) return { ok: false, message: `رفض الخادم الحزمة (${res.status}) — سيعاد المحاولة`, at };
    queueClear();
    return { ok: true, message: `تم رفع ${queue.count} عملية معلّقة إلى الخادم السحابي`, at };
  } catch {
    return { ok: false, message: 'تعذّر الاتصال بالخادم — سيعاد المحاولة تلقائياً', at };
  }
}

/** استدعاء الخادم (إن كان مربوطاً) لجلب أحدث نسخة */
export async function pullRemote(): Promise<DB | null> {
  if (!syncConfig().enabled || !online()) return null;
  try {
    const res = await fetch(syncConfig().url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = (await res.json()) as { db?: DB } | DB;
    const db = (data as { db?: DB }).db ?? (data as DB);
    return db && Array.isArray(db.users) ? db : null;
  } catch { return null; }
}

export { queueLoad, queueSave, queueClear, SYNC_URL };
export type { PendingSync };
