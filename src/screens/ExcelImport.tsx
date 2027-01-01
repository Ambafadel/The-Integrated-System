import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Check, ChevronDown, FileSpreadsheet, Info, RotateCcw, ShieldCheck, Trash2, Upload,
} from 'lucide-react';
import { useStore } from '../store';
import { Badge, EmptyState, Field, PageHeader } from '../ui';
import { fmtNum, todayISO } from '../lib';
import {
  applyImportPlan, autoMap, buildImportPlan, downloadImportTemplate, readWorkbookPreview, TARGET_FIELDS,
  type ImportPlan, type ImportTarget, type SheetPreview, type WorkbookPreview,
} from '../importer';
import { postIssuance, postReceipt } from './Warehouse';

interface SheetCfg { target: ImportTarget; mapping: Record<string, number> }

const TARGET_LABELS: Record<ImportTarget, string> = {
  receipts: 'سندات استلام', packagings: 'سندات تغليف', issuances: 'سندات صرف', items: 'قوائم (أصناف)', ignore: 'تجاهل الورقة',
};
const TARGET_TONE: Record<ImportTarget, 'green' | 'blue' | 'amber' | 'gray'> = {
  receipts: 'green', packagings: 'blue', issuances: 'amber', items: 'gray', ignore: 'gray',
};

export default function ExcelImportScreen() {
  const { db, update, toast, currentUser } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<WorkbookPreview | null>(null);
  const [cfgs, setCfgs] = useState<Record<string, SheetCfg>>({});
  const [autoPost, setAutoPost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string; warnings: string[] } | null>(null);
  const [openSheet, setOpenSheet] = useState<string | null>(null);
  const [error, setError] = useState('');

  const plan: ImportPlan | null = useMemo(() => {
    if (!preview) return null;
    return buildImportPlan(preview, db, { sheets: cfgs });
  }, [preview, cfgs, db]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(''); setResult(null); setBusy(true);
    try {
      const p = await readWorkbookPreview(f);
      if (!p.sheets.length) { setError('الملف لا يحتوي على أوراق بيانات قابلة للقراءة.'); setPreview(null); return; }
      setPreview(p);
      const init: Record<string, SheetCfg> = {};
      for (const s of p.sheets) init[s.name] = { target: s.target, mapping: { ...s.mapping } };
      setCfgs(init);
      setOpenSheet(p.sheets.find((s) => s.target !== 'ignore')?.name ?? null);
      toast(`تمت قراءة ${f.name}: ${p.sheets.length} ورقة`, 'success');
    } catch (e) {
      setError(`تعذّر قراءة الملف: ${e instanceof Error ? e.message : 'صيغة غير مدعومة'}`);
      setPreview(null);
    } finally { setBusy(false); }
  };

  const commit = () => {
    if (!plan || !preview) return;
    const total = plan.receipts.length + plan.packagings.length + plan.issuances.length + plan.items.length;
    if (total === 0) { toast('لا توجد صفوف صالحة للاستيراد', 'error'); return; }
    if (!window.confirm(`سيتم استيراد:\n• ${plan.receipts.length} سند استلام\n• ${plan.packagings.length} سند تغليف\n• ${plan.issuances.length} سند صرف\n• ${plan.items.length} صنف جديد\n• ${plan.parties.length} طرف جديد\n\nمع ${plan.issues.length} صف متخطى. متابعة؟`)) return;
    // نبني النسخة الجديدة خارج حالة React حتى نعرف نتيجة الاستيراد فوراً ثم نُثبّتها
    const draft = structuredClone(db);
    const r = applyImportPlan(draft, plan, currentUser?.id ?? 'import', {
      autoPost,
      postReceipt: (d, rec) => postReceipt(d, rec),
      postIssuance: (d, x) => postIssuance(d, x),
    });
    update((d) => { Object.assign(d, draft); }, {
      action: 'استيراد بيانات من ملف إكسل', entity: 'الاستيراد',
      details: `${preview.fileName}: ${r.receipts} استلام، ${r.packagings} تغليف، ${r.issuances} صرف`,
    });
    if (r) {
      setResult({
        ok: true,
        text: `تم الاستيراد بنجاح: ${r.receipts} سند استلام، ${r.packagings} سند تغليف، ${r.issuances} سند صرف، ${r.parties} طرف جديد، ${r.lists} عنصر قائمة جديد${autoPost ? ' — ورُحّلت القيود المحاسبية تلقائياً' : ''}.`,
        warnings: r.warnings,
      });
      toast('تم الاستيراد من ملف الإكسل', 'success');
    }
    setPreview(null); setCfgs({});
  };

  const cols = preview?.sheets.find((s) => s.name === openSheet) ?? null;
  const sheetRows = (s: SheetPreview) => s.rows.slice(s.headerRow + 1).filter((r) => r && r.some((c) => String(c ?? '').trim() !== '')).slice(0, 6);

  return (
    <div className="page-enter">
      <PageHeader icon={<FileSpreadsheet size={24} />} title="استيراد من ملف إكسل"
        subtitle="ارفع ملف Excel (xlsx / xls / csv) واستورد سندات الاستلام والتغليف والصرف وقوائم الأصناف — مع معاينة وربط أعمدة قبل الحفظ"
        actions={
          <div className="flex gap-8" style={{ flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={downloadImportTemplate}><FileSpreadsheet size={16} /> تنزيل قالب إكسل جاهز</button>
            <button className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload size={16} /> {busy ? 'جارٍ القراءة…' : 'اختيار ملف إكسل'}
            </button>
          </div>
        } />
      <input ref={fileRef} type="file" hidden accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
        onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />

      <div className="callout callout-info mb-14">
        <Info size={17} />
        <span>
          يقرأ المعالج الورقة تلقائياً ويخمّن نوعها (استلام / تغليف / صرف / قوائم) من اسم الورقة وعناوين الأعمدة، بغض النظر عن ترتيبها أو اللغة.
          يمكنك تعديل نوع كل ورقة وربط الأعمدة يدوياً قبل الاستيراد، ويُعرض كل صف متخطى مع سبب تخطيه. لا يُستبدل أي بيان موجود — تُضاف السجلات الجديدة فقط.
        </span>
      </div>

      {error && (
        <div className="callout callout-danger mb-14" style={{ alignItems: 'flex-start' }}>
          <AlertTriangle size={17} /> <span style={{ flex: 1 }}>{error}</span>
        </div>
      )}

      {result && (
        <div className={`callout ${result.ok ? 'callout-ok' : 'callout-danger'} mb-14`} style={{ alignItems: 'flex-start' }}>
          <Check size={17} />
          <span style={{ flex: 1 }}>
            <b>{result.text}</b>
            {result.warnings.length > 0 && (
              <span className="small" style={{ display: 'block', marginTop: 6 }}>تنبيهات: {result.warnings.slice(0, 6).join(' · ')}</span>
            )}
          </span>
          <button className="icon-btn" onClick={() => setResult(null)} aria-label="إخفاء"><Trash2 size={13} /></button>
        </div>
      )}

      {!preview && !busy && (
        <EmptyState icon={<FileSpreadsheet size={34} />} title="لم يتم اختيار ملف بعد"
          desc="اضغط «اختيار ملف إكسل» لرفع ملف Excel. إن لم يكن لديك ملف، نزّل القالب الجاهز وعبّئه ثم ارفعه." />
      )}

      {preview && plan && (
        <>
          <div className="card mb-14">
            <div className="card-title"><FileSpreadsheet size={18} /> {preview.fileName}</div>
            <div className="sync-grid mb-14">
              <div className="sync-mini"><b>{preview.sheets.length}</b><span>أوراق في الملف</span></div>
              <div className="sync-mini"><b>{plan.receipts.length}</b><span>سند استلام جاهز</span></div>
              <div className="sync-mini"><b>{plan.packagings.length}</b><span>سند تغليف جاهز</span></div>
              <div className="sync-mini"><b>{plan.issuances.length}</b><span>سند صرف جاهز</span></div>
              <div className="sync-mini"><b>{plan.parties.length}</b><span>طرف سيُنشأ تلقائياً</span></div>
              <div className="sync-mini"><b style={{ color: plan.issues.length ? '#b45309' : '#047857' }}>{plan.issues.length}</b><span>صف متخطى</span></div>
            </div>
            {preview.unknown.length > 0 && (
              <div className="callout callout-warn" style={{ alignItems: 'flex-start' }}>
                <AlertTriangle size={16} /> <span style={{ flex: 1 }}>{preview.unknown.join(' · ')}</span>
              </div>
            )}
            <label className="flex items-center gap-8 small" style={{ cursor: 'pointer', marginTop: 10 }}>
              <input type="checkbox" checked={autoPost} onChange={(e) => setAutoPost(e.target.checked)} />
              <span>ترحيل القيود المحاسبية تلقائياً للسندات التي تحتوي سعراً (إن كان لديك صلاحية الترحيل)</span>
            </label>
          </div>

          {preview.sheets.map((sheet) => {
            const cfg = cfgs[sheet.name] ?? { target: sheet.target, mapping: sheet.mapping };
            const fields = cfg.target === 'ignore' ? [] : TARGET_FIELDS[cfg.target];
            const open = openSheet === sheet.name;
            const ps = plan.perSheet.find((x) => x.name === sheet.name);
            return (
              <div key={sheet.name} className="card mb-14">
                <div className="flex items-center" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <button className="flex items-center gap-8" onClick={() => setOpenSheet(open ? null : sheet.name)}
                    style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0 }}>
                    <ChevronDown size={17} style={{ transform: open ? 'rotate(0)' : 'rotate(-90deg)', transition: 'transform .15s' }} />
                    <b style={{ fontSize: 15 }}>{sheet.name}</b>
                    <Badge tone={TARGET_TONE[cfg.target]}>{TARGET_LABELS[cfg.target]}</Badge>
                    <span className="small muted">{ps?.accepted ?? 0} صف مقبول{(ps?.skipped ?? 0) > 0 ? ` · ${ps?.skipped} متخطى` : ''}</span>
                  </button>
                  <div className="flex gap-8" style={{ flexWrap: 'wrap' }}>
                    <select className="inp" style={{ width: 'auto', minWidth: 170 }} value={cfg.target}
                      onChange={(e) => {
                        const t = e.target.value as ImportTarget;
                        setCfgs((c) => ({ ...c, [sheet.name]: { target: t, mapping: autoMapFor(sheet, t) } }));
                      }}>
                      {(Object.keys(TARGET_LABELS) as ImportTarget[]).map((t) => <option key={t} value={t}>{TARGET_LABELS[t]}</option>)}
                    </select>
                  </div>
                </div>

                {open && (
                  <div style={{ marginTop: 14 }}>
                    {fields.length > 0 && (
                      <>
                        <div className="small muted" style={{ marginBottom: 8, fontWeight: 800 }}>ربط الأعمدة</div>
                        <div className="form-grid" style={{ marginBottom: 14 }}>
                          {fields.map((f) => (
                            <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                              <select className="inp" value={cfg.mapping[f.key] ?? ''}
                                onChange={(e) => {
                                  const v = e.target.value === '' ? undefined : Number(e.target.value);
                                  setCfgs((c) => {
                                    const cur = c[sheet.name] ?? { target: sheet.target, mapping: sheet.mapping };
                                    const mapping = { ...cur.mapping };
                                    if (v === undefined) delete mapping[f.key]; else mapping[f.key] = v;
                                    return { ...c, [sheet.name]: { target: cur.target, mapping } };
                                  });
                                }}>
                                <option value="">— غير مربوط —</option>
                                {sheet.headers.map((h, i) => (
                                  <option key={i} value={i}>{i + 1}. {String(h || `عمود ${i + 1}`)}</option>
                                ))}
                              </select>
                            </Field>
                          ))}
                        </div>
                      </>
                    )}

                    <div className="table-wrap">
                      <table className="data" style={{ minWidth: 520 }}>
                        <thead>
                          <tr>
                            {sheet.headers.map((h, i) => (
                              <th key={i}>{String(h || `عمود ${i + 1}`)}
                                {(() => {
                                  const f = fields.find((x) => cfg.mapping[x.key] === i);
                                  return f ? <span style={{ display: 'block', fontSize: 10.5, opacity: 0.9 }}>{f.label}</span> : null;
                                })()}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sheetRows(sheet).map((r, ri) => (
                            <tr key={ri}>{sheet.headers.map((_, i) => <td key={i} className="small">{String((r[i] ?? '') instanceof Date ? todayISO() : (r[i] ?? ''))}</td>)}</tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="small muted mt-8">عرض أول 6 صفوف فقط — العناوين في الصف {sheet.headerRow + 1} من الورقة.</p>
                  </div>
                )}
              </div>
            );
          })}

          {plan.issues.length > 0 && (
            <div className="card mb-14">
              <div className="card-title"><AlertTriangle size={18} /> صفوف متخطاة ({plan.issues.length})</div>
              <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
                <table className="data">
                  <thead><tr><th>الورقة</th><th>الصف</th><th>سبب التخطي</th></tr></thead>
                  <tbody>
                    {plan.issues.slice(0, 100).map((it, i) => (
                      <tr key={i}><td className="small">{it.sheet}</td><td className="num">{it.rowNo}</td><td className="small">{it.text}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {plan.issues.length > 100 && <p className="small muted mt-8">… ويعرض أول 100 سطر فقط. صحّح الملف أو اربط الأعمدة يدوياً ثم أعد الرفع.</p>}
            </div>
          )}

          <div className="flex gap-8 mb-14" style={{ flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={commit} disabled={busy}>
              <ShieldCheck size={16} /> تنفيذ الاستيراد بعد المراجعة
            </button>
            <button className="btn btn-ghost" onClick={() => { setPreview(null); setCfgs({}); setResult(null); }}>
              <RotateCcw size={16} /> إلغاء واختيار ملف آخر
            </button>
            <span className="small muted" style={{ alignSelf: 'center' }}>
              {fmtNum(plan.receipts.length + plan.packagings.length + plan.issuances.length)} سند جاهز للاستيراد — لم يُحفظ شيء بعد.
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function autoMapFor(sheet: SheetPreview, t: ImportTarget): Record<string, number> {
  if (t === 'ignore') return {};
  return autoMap(t, sheet.headers);
}
