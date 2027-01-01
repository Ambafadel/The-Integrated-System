import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, ChevronDown, Search, Trash2, X } from 'lucide-react';
import type { Attachment } from './types';
import { fileToCompressedDataUrl } from './lib';
import { useStore } from './store';

/* ---------- نافذة منبثقة ---------- */
export function Modal({ open, title, subtitle, onClose, children, wide }: {
  open: boolean; title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className={`modal-panel ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

/* ---------- حقل إدخال ---------- */
export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/* ---------- قائمة منسدلة قابلة للبحث مع إدخال حر ---------- */
export function ComboSelect({ value, onChange, options, placeholder = 'اكتب أو اختر…' }: {
  value: string; onChange: (v: string) => void; options: string[]; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (!open) setText(value); }, [value, open]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const filtered = options.filter((o) => o.toLowerCase().includes(text.trim().toLowerCase()));
  const isNew = text.trim() !== '' && !options.includes(text.trim());

  const pick = (v: string) => { onChange(v); setText(v); setOpen(false); };

  return (
    <div className="combo" ref={wrapRef}>
      <div className="combo-box">
        <Search size={15} className="combo-search-icon" />
        <input
          className="inp combo-inp"
          value={open ? text : value}
          placeholder={placeholder}
          onFocus={() => { setText(value); setOpen(true); }}
          onChange={(e) => { setText(e.target.value); onChange(e.target.value); setOpen(true); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); pick(text.trim()); } }}
          autoComplete="off"
        />
        <button type="button" className="combo-toggle" onClick={() => setOpen((o) => !o)} tabIndex={-1}>
          <ChevronDown size={16} className={open ? 'rot' : ''} />
        </button>
      </div>
      {open && (
        <div className="combo-list anim-drop">
          {filtered.length === 0 && !isNew && <div className="combo-empty">لا توجد نتائج مطابقة</div>}
          {filtered.map((o) => (
            <button type="button" key={o} className={`combo-item ${o === value ? 'sel' : ''}`} onClick={() => pick(o)}>
              <span>{o}</span>{o === value && <Check size={15} />}
            </button>
          ))}
          {isNew && (
            <button type="button" className="combo-item combo-new" onClick={() => pick(text.trim())}>
              ＋ إضافة «{text.trim()}» كقيمة جديدة
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- اختيار طرف (مورد/عميل) قابل للبحث ---------- */
export function PartySelect({ value, onChange, kinds, placeholder }: {
  value: string; onChange: (id: string) => void; kinds: ('supplier' | 'customer' | 'both')[]; placeholder?: string;
}) {
  const { db } = useStore();
  const parties = db.parties.filter((p) => p.active && kinds.includes(p.kind));
  return (
    <select className="inp" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder ?? 'اختر…'}</option>
      {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

/* ---------- مستطيل بحث ---------- */
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search-box">
      <Search size={16} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? 'بحث…'} />
      {value && <button onClick={() => onChange('')} aria-label="مسح"><X size={14} /></button>}
    </div>
  );
}

/* ---------- شارات ---------- */
export function Badge({ tone = 'gray', children }: { tone?: 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'teal' | 'gold' | 'purple'; children: React.ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function EmptyState({ icon, title, desc, action }: { icon?: React.ReactNode; title: string; desc?: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <h4>{title}</h4>
      {desc && <p>{desc}</p>}
      {action}
    </div>
  );
}

/* ---------- تأكيد الحذف ---------- */
export function ConfirmDialog({ open, title, message, onCancel, onConfirm }: {
  open: boolean; title: string; message: string; onCancel: () => void; onConfirm: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <div className="confirm-box">
        <div className="confirm-icon"><Trash2 size={26} /></div>
        <p>{message}</p>
        <div className="form-actions">
          <button className="btn btn-ghost" onClick={onCancel}>إلغاء</button>
          <button className="btn btn-danger" onClick={onConfirm}>نعم، تأكيد الحذف</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- مرفقات صور (كاميرا) ---------- */
export function AttachmentsInput({ value, onChange }: { value: Attachment[]; onChange: (a: Attachment[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const handle = async (files: FileList | null) => {
    if (!files) return;
    const added: Attachment[] = [];
    for (const f of Array.from(files)) {
      try { added.push({ name: f.name, dataUrl: await fileToCompressedDataUrl(f) }); } catch { /* تجاهل */ }
    }
    if (added.length) onChange([...value, ...added]);
  };
  return (
    <div>
      <div className="attach-row">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => inputRef.current?.click()}>
          <Camera size={16} /> إرفاق صورة (كاميرا / معرض)
        </button>
        <span className="attach-count">{value.length} صورة مرفقة</span>
      </div>
      <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void handle(e.target.files); e.target.value = ''; }} />
      {value.length > 0 && (
        <div className="attach-thumbs">
          {value.map((a, i) => (
            <div className="attach-thumb" key={i}>
              <img src={a.dataUrl} alt={a.name} />
              <button type="button" onClick={() => onChange(value.filter((_, x) => x !== i))} aria-label="حذف الصورة"><X size={13} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- شريط نسبة ---------- */
export function ProgressBar({ value, tone = 'teal' }: { value: number; tone?: 'teal' | 'amber' | 'red' | 'blue' }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="progress">
      <div className={`progress-fill fill-${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ---------- رأس صفحة ---------- */
export function PageHeader({ icon, title, subtitle, actions }: { icon?: React.ReactNode; title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="page-head anim-rise">
      <div className="page-head-main">
        {icon && <div className="page-head-icon">{icon}</div>}
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="page-head-actions">{actions}</div>}
    </div>
  );
}

/* ---------- تفريغ التنبيهات البصرية ---------- */
export const toneClass: Record<string, string> = { green: 'tone-green', amber: 'tone-amber', red: 'tone-red', blue: 'tone-blue', teal: 'tone-teal', gray: 'tone-gray' };
