import { useMemo } from 'react';
import {
  AlertTriangle, ArrowLeft, Boxes, CalendarDays, CircleAlert, Coins, FileText, Flame,
  Gauge, HandCoins, Info, PackageCheck, ReceiptText, TrendingUp, Trophy,
} from 'lucide-react';
import { useStore } from '../store';
import { accountBalance, computeAlerts, fmtDate, fmtKg, fmtNum, monthlySeries, summaryRows, todayISO } from '../lib';
import { Badge, ProgressBar } from '../ui';
import type { RouteParam, ScreenId } from '../types';

export default function Dashboard({ navigate }: { navigate: (s: ScreenId, p?: RouteParam) => void }) {
  const { db, currentUser, activeWarehouseId } = useStore();
  const today = todayISO();
  const ym = today.slice(0, 7);

  const m = useMemo(() => {
    const inToday = (iso: string) => iso === today;
    const inMonth = (iso: string) => iso.startsWith(ym);
    const inWh = (w: string) => !activeWarehouseId || activeWarehouseId === 'all' || w === activeWarehouseId;
    const packedToday = db.packagings.filter((p) => inToday(p.date) && inWh(p.warehouseId)).reduce((s, p) => s + p.qty, 0);
    const packedMonth = db.packagings.filter((p) => inMonth(p.date) && inWh(p.warehouseId)).reduce((s, p) => s + p.qty, 0);
    const receivedMonth = db.receipts.filter((r) => inMonth(r.date) && inWh(r.warehouseId)).reduce((s, r) => s + r.qty, 0);
    const receivedTotal = db.receipts.filter((r) => inWh(r.warehouseId)).reduce((s, r) => s + r.qty, 0);
    const packedTotal = db.packagings.filter((p) => inWh(p.warehouseId)).reduce((s, p) => s + p.qty, 0);
    const issuedPackedTotal = db.issuances.filter((i) => i.source === 'المغلف' && inWh(i.warehouseId)).reduce((s, i) => s + i.qty, 0);
    const receivedToday = db.receipts.filter((r) => inToday(r.date) && inWh(r.warehouseId)).reduce((s, r) => s + r.qty, 0);
    const issuedToday = db.issuances.filter((i) => inToday(i.date) && inWh(i.warehouseId)).reduce((s, i) => s + i.qty, 0);

    const accType = (id: string) => db.accounts.find((a) => a.id === id)?.type;
    const netIn = (pred: (iso: string) => boolean) => {
      let rev = 0, exp = 0;
      for (const j of db.journals) {
        if (!pred(j.date)) continue;
        for (const l of j.lines) {
          const t = accType(l.accountId);
          if (t === 'revenue') rev += l.credit - l.debit;
          if (t === 'expense') exp += l.debit - l.credit;
        }
      }
      return rev - exp;
    };
    return {
      packedToday, packedMonth, receivedMonth, receivedToday, issuedToday, netMonth: netIn(inMonth), netToday: netIn(inToday),
      packingRatio: receivedTotal > 0 ? (packedTotal / receivedTotal) * 100 : 0,
      issueRatio: packedTotal > 0 ? (issuedPackedTotal / packedTotal) * 100 : 0,
    };
  }, [db, today, ym, activeWarehouseId]);

  const series = useMemo(() => monthlySeries(db, 6, activeWarehouseId), [db, activeWarehouseId]);
  const maxVal = Math.max(1, ...series.flatMap((s) => [s.received, s.packed, s.issued]));
  const alerts = useMemo(() => computeAlerts(db), [db]);
  const topReady = useMemo(
    () => summaryRows(db).filter((r) => r.remainingPacked > 0 && (!activeWarehouseId || activeWarehouseId === 'all' || r.warehouseId === activeWarehouseId)).sort((a, b) => b.remainingPacked - a.remainingPacked).slice(0, 7),
    [db, activeWarehouseId]
  );
  const recentAudit = db.audit.slice(0, 6);
  const cashBalance = accountBalance(db, 'acc_cash') + accountBalance(db, 'acc_bank');

  const goAlert = (screen: ScreenId, search?: string, highlightId?: string) =>
    navigate(screen, { search, highlightId });

  return (
    <div className="page-enter">
      {/* ترويسة المنشأة */}
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-logo">
            <img src={db.settings.logoDataUrl || '/icons/icon-512.png'} alt="شعار المنشأة" />
          </div>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h1>{db.settings.establishmentName || 'النظام المتكامل'}</h1>
            <p className="desc">{db.settings.description}</p>
            <div className="date-chip">
              <CalendarDays size={14} /> {fmtDate(today)} — أهلاً {currentUser?.name ?? ''}
            </div>
            <div className="hero-sig">النظام المتكامل — توقيع عمار بافضل</div>
          </div>
          <div style={{ textAlign: 'center', position: 'relative' }}>
            <div style={{ fontSize: 12, color: '#9fd8e8', fontWeight: 700 }}>تنبيهات تحتاج انتباهك</div>
            <div style={{ fontSize: 44, fontWeight: 900, lineHeight: 1.1 }}>{alerts.length}</div>
            <button className="btn btn-gold btn-sm" onClick={() => document.getElementById('alerts-card')?.scrollIntoView({ behavior: 'smooth' })}>
              <Flame size={15} /> عرض التنبيهات
            </button>
          </div>
        </div>
      </section>

      {/* مؤشرات */}
      <div className="kpi-grid">
        <div className="kpi-card" style={{ animationDelay: '0.05s' }}>
          <div className="kpi-icon tone-teal-bg"><PackageCheck size={22} /></div>
          <div className="kpi-value">{fmtKg(m.packedToday)} <small style={{ fontSize: 13, color: '#66808d' }}>كغ</small></div>
          <div className="kpi-label">بضاعة اليوم المُغلَّفة</div>
          <div className="kpi-sub muted">مستلم اليوم: {fmtKg(m.receivedToday)} كغ · مصروف اليوم: {fmtKg(m.issuedToday)} كغ</div>
        </div>
        <div className="kpi-card" style={{ animationDelay: '0.12s' }}>
          <div className="kpi-icon tone-blue-bg"><Boxes size={22} /></div>
          <div className="kpi-value">{fmtKg(m.packedMonth)} <small style={{ fontSize: 13, color: '#66808d' }}>كغ</small></div>
          <div className="kpi-label">بضاعة الشهر المُغلَّفة</div>
          <div className="kpi-sub muted">مستلم الشهر: {fmtKg(m.receivedMonth)} كغ</div>
        </div>
        <div className="kpi-card" style={{ animationDelay: '0.19s' }}>
          <div className="kpi-icon tone-gold-bg"><Gauge size={22} /></div>
          <div className="kpi-value">{fmtNum(Math.round(m.packingRatio))}<small style={{ fontSize: 15, color: '#66808d' }}>%</small></div>
          <div className="kpi-label">نسبة التغليف من المستلم</div>
          <div className="kpi-sub"><ProgressBar value={m.packingRatio} tone={m.packingRatio >= 80 ? 'teal' : m.packingRatio >= 50 ? 'amber' : 'red'} /></div>
        </div>
        <div className="kpi-card" style={{ animationDelay: '0.26s' }}>
          <div className="kpi-icon tone-navy-bg"><TrendingUp size={22} /></div>
          <div className="kpi-value">{fmtNum(Math.round(m.issueRatio))}<small style={{ fontSize: 15, color: '#66808d' }}>%</small></div>
          <div className="kpi-label">نسبة الصرف من المُغلَّف</div>
          <div className="kpi-sub"><ProgressBar value={m.issueRatio} tone="blue" /></div>
        </div>
        <div className="kpi-card" style={{ animationDelay: '0.33s' }}>
          <div className="kpi-icon tone-green-bg"><HandCoins size={22} /></div>
          <div className={`kpi-value ${m.netMonth < 0 ? 'down' : ''}`}>{fmtNum(Math.round(m.netMonth))} <small style={{ fontSize: 13, color: '#66808d' }}>ريال</small></div>
          <div className="kpi-label">صافي الشهر (إيرادات − مصروفات)</div>
          <div className="kpi-sub muted">صافي اليوم: <b className={m.netToday < 0 ? 'down' : 'up'}>{fmtNum(Math.round(m.netToday))} ريال</b></div>
        </div>
        <div className="kpi-card" style={{ animationDelay: '0.4s' }}>
          <div className="kpi-icon tone-red-bg"><Coins size={22} /></div>
          <div className="kpi-value">{fmtNum(Math.round(cashBalance))} <small style={{ fontSize: 13, color: '#66808d' }}>ريال</small></div>
          <div className="kpi-label">أرصدة الصندوق والبنوك</div>
          <div className="kpi-sub"><button className="btn btn-ghost btn-sm" onClick={() => navigate('reports')}><FileText size={14} /> التقارير المالية</button></div>
        </div>
      </div>

      <div className="dash-grid">
        {/* الرسم البياني */}
        <div className="card anim-rise" style={{ animationDelay: '0.15s' }}>
          <div className="card-title">
            <TrendingUp size={19} /> اتجاه الحركة الشهرية
            <span className="spacer" />
            <span className="chart-legend">
              <span><span className="legend-dot bar-received" />المستلم</span>
              <span><span className="legend-dot bar-packed" />المُغلَّف</span>
              <span><span className="legend-dot bar-issued" />المصروف</span>
            </span>
          </div>
          <div className="chart">
            {series.map((s, i) => (
              <div className="chart-col" key={i}>
                <div className="chart-bars">
                  <div className="chart-bar bar-received" style={{ height: `${Math.max(2, (s.received / maxVal) * 100)}%`, animationDelay: `${i * 0.08}s` }} title={`المستلم: ${fmtKg(s.received)} كغ`} />
                  <div className="chart-bar bar-packed" style={{ height: `${Math.max(2, (s.packed / maxVal) * 100)}%`, animationDelay: `${0.1 + i * 0.08}s` }} title={`المغلّف: ${fmtKg(s.packed)} كغ`} />
                  <div className="chart-bar bar-issued" style={{ height: `${Math.max(2, (s.issued / maxVal) * 100)}%`, animationDelay: `${0.2 + i * 0.08}s` }} title={`المصروف: ${fmtKg(s.issued)} كغ`} />
                </div>
                <div className="chart-label">{s.label.split(' ')[0]}<br />{fmtKg(s.packed)} كغ</div>
              </div>
            ))}
          </div>
          <p className="small muted mt-8">الأرقام أسفل الأعمدة = كمية التغليف خلال الشهر (كغ). مرّر فوق أي عمود لعرض التفاصيل.</p>
        </div>

        {/* أعلى الأصناف الجاهزة */}
        <div className="card anim-rise" style={{ animationDelay: '0.22s' }}>
          <div className="card-title">
            <Trophy size={19} /> أعلى الأصناف الجاهزة في المخزن
            <span className="spacer" />
            <button className="btn btn-ghost btn-sm" onClick={() => navigate('summary')}>كل الأرصدة <ArrowLeft size={13} /></button>
          </div>
          {topReady.length === 0 && <p className="muted small">لا توجد كميات مغلفة جاهزة حالياً.</p>}
          {topReady.map((r, i) => (
            <div className="top-list-item" key={r.key} role="button" style={{ cursor: 'pointer' }} onClick={() => navigate('summary', { search: r.item })}>
              <span className={`top-rank ${i < 3 ? `r${i + 1}` : ''}`}>{i + 1}</span>
              <span style={{ flex: 1 }}>
                <b style={{ fontSize: 13.5 }}>{r.item} — {r.size}</b>
                <span className="small muted" style={{ display: 'block' }}>{r.packaging} · {r.warehouseName}</span>
              </span>
              <Badge tone="teal">{fmtKg(r.remainingPacked)} كغ جاهز</Badge>
            </div>
          ))}
        </div>
      </div>

      <div className="dash-grid">
        {/* التنبيهات */}
        <div className="card anim-rise" id="alerts-card" style={{ animationDelay: '0.28s' }}>
          <div className="card-title">
            <CircleAlert size={19} /> بطاقة التنبيهات
            <span className="spacer" />
            <Badge tone={alerts.length ? 'red' : 'green'}>{alerts.length} تنبيه</Badge>
          </div>
          {alerts.length === 0 && (
            <div className="empty" style={{ padding: '24px 10px' }}>
              <div className="empty-icon"><ShieldCheckIcon /></div>
              <h4>كل شيء على ما يرام</h4>
              <p>لا توجد تنبيهات مخزنية أو محاسبية حالياً — التغليف والمطابقة ضمن المعدلات الطبيعية.</p>
            </div>
          )}
          <div style={{ maxHeight: 430, overflowY: 'auto', paddingLeft: 4 }}>
            {alerts.map((a) => (
              <button key={a.id} className={`alert-item ${a.severity}`} onClick={() => goAlert(a.screen, a.search, a.highlightId)}>
                <span className="alert-icon">
                  {a.severity === 'danger' ? <AlertTriangle size={18} /> : a.severity === 'warn' ? <AlertTriangle size={18} /> : <Info size={18} />}
                </span>
                <span style={{ flex: 1 }}>
                  <b>{a.title}</b>
                  <p>{a.desc}</p>
                </span>
                <ArrowLeft size={16} className="alert-arrow" />
              </button>
            ))}
          </div>
          <p className="small muted">اضغط على أي تنبيه للانتقال مباشرة إلى السند أو الشاشة المعنية.</p>
        </div>

        {/* أحدث الحركات */}
        <div className="card anim-rise" style={{ animationDelay: '0.35s' }}>
          <div className="card-title"><ReceiptText size={19} /> أحدث الحركات المدققة</div>
          {recentAudit.length === 0 && <p className="muted small">لا توجد حركات بعد.</p>}
          {recentAudit.map((a) => (
            <div className="top-list-item" key={a.id}>
              <span className="top-rank"><FileText size={14} /></span>
              <span style={{ flex: 1 }}>
                <b style={{ fontSize: 13 }}>{a.action} — {a.entity}</b>
                <span className="small muted" style={{ display: 'block' }}>{a.details} · {fmtDate(a.ts.slice(0, 10))}</span>
              </span>
              <span className="small muted">{a.userName}</span>
            </div>
          ))}
          <button className="btn btn-ghost btn-sm mt-14 w-full" onClick={() => navigate('settings', { settingsTab: 'audit' })}>
            عرض سجل الرقابة الكامل <ArrowLeft size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

function ShieldCheckIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}
