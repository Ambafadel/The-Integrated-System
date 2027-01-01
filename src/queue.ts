import type { DB } from './types';

/**
 * قائمة انتظار المزامنة — تحفظ آخر نسخة من البيانات عند انقطاع الاتصال
 * إلى أن تعود الشبكة فتُرفع تلقائياً إلى الخادم السحابي (VITE_SYNC_URL).
 * التخزين محلي (localStorage) ليعمل التطبيق كاملاً دون إنترنت.
 */
const QUEUE_KEY = 'ti.queue.v1';

export interface PendingSync {
  /** عدد العمليات المحفوظة محلياً بانتظار المزامنة */
  count: number;
  /** أول وآخر وقت لتعديل معلّق */
  firstTs: string;
  lastTs: string;
  device: string;
  /** أحدث نسخة كاملة من قاعدة البيانات للرفع عند عودة الاتصال */
  snapshot: DB;
}

export const SYNC_URL: string = (import.meta.env.VITE_SYNC_URL as string | undefined)?.trim() ?? '';

export function queueLoad(): PendingSync | null {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingSync;
    if (parsed && typeof parsed === 'object' && parsed.snapshot && Array.isArray(parsed.snapshot.users)) return parsed;
  } catch { /* تجاهل */ }
  return null;
}

export function queueSave(db: DB, prevCount = 0, device = 'جهاز'): PendingSync {
  const now = new Date().toISOString();
  const existing = queueLoad();
  const item: PendingSync = {
    count: Math.max(1, prevCount + 1, existing?.count ?? 0),
    firstTs: existing?.firstTs ?? now,
    lastTs: now,
    device,
    snapshot: db,
  };
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(item)); } catch { /* مساحة ممتلئة — نتجاهل الحزمة */ }
  return item;
}

export function queueClear() {
  try { localStorage.removeItem(QUEUE_KEY); } catch { /* تجاهل */ }
}

/** حجم الحزمة بالكيلوبايت (تقريبي) */
export function queueSizeKB(q: PendingSync | null): number {
  if (!q) return 0;
  try { return Math.max(1, Math.round(JSON.stringify(q.snapshot).length / 1024)); } catch { return 0; }
}
