import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, ArrowLeftRight, Bell, BookOpen, Boxes, CalendarClock, CheckCircle2, ClipboardCheck,
  Coins, Download, FileBarChart, Home, Info, Landmark, Lock, LogOut, Menu, PackageCheck, ReceiptText,
  Settings as SettingsIcon, Truck, Wallet, Warehouse, X, CloudOff, CloudUpload, RefreshCw, FileSpreadsheet,
} from 'lucide-react';
import { StoreProvider, useStore } from './store';
import { activeWarehouses, can, computeAlerts, ROLE_NAMES, warehouseName } from './lib';
import { LoginScreen, LockScreen } from './screens/Auth';
import Dashboard from './screens/Dashboard';
import { IssuanceScreen, PackagingScreen, ReceiptsScreen, SummaryScreen } from './screens/Warehouse';
import { ChartScreen, CurrenciesScreen, ExpensesScreen, JournalsScreen, ReportsScreen } from './screens/Accounting';
import SettingsScreen from './screens/Settings';
import ExcelImportScreen from './screens/ExcelImport';
import { InventoryScreen, TransfersScreen } from './screens/Operations';
import { BankRecScreen, PeriodsScreen } from './screens/AccountingOps';
import type { RouteParam, ScreenId } from './types';

interface NavItem { id: ScreenId; label: string; icon: React.ReactNode; show: (role: string) => boolean }
const ALL = () => true;

const NAV_SECTIONS: { title: string; items: NavItem[] }[] = [
  { title: 'الرئيسية', items: [
    { id: 'dashboard', label: 'لوحة التحكم', icon: <Home size={19} />, show: ALL },
  ] },
  { title: 'القسم المخزني', items: [
    { id: 'receipts', label: 'الاستلام', icon: <ReceiptText size={19} />, show: ALL },
    { id: 'packaging', label: 'التغليف والمطابقة', icon: <PackageCheck size={19} />, show: ALL },
    { id: 'issuance', label: 'الصرف', icon: <Truck size={19} />, show: ALL },
    { id: 'summary', label: 'الخلاصة والأرصدة', icon: <Boxes size={19} />, show: ALL },
    { id: 'transfers', label: 'التحويلات المخزنية', icon: <ArrowLeftRight size={19} />, show: ALL },
    { id: 'inventory', label: 'الجرد الفعلي', icon: <ClipboardCheck size={19} />, show: ALL },
  ] },
  { title: 'القسم المحاسبي', items: [
    { id: 'journals', label: 'القيود والفواتير', icon: <BookOpen size={19} />, show: (r) => can(r as never, 'accounting.create') || can(r as never, 'reports.view') },
    { id: 'chart', label: 'دليل الحسابات', icon: <Landmark size={19} />, show: (r) => can(r as never, 'accounting.create') || can(r as never, 'reports.view') },
    { id: 'expenses', label: 'المصروفات التشغيلية', icon: <Wallet size={19} />, show: (r) => can(r as never, 'accounting.create') },
    { id: 'reports', label: 'التقارير المالية', icon: <FileBarChart size={19} />, show: (r) => can(r as never, 'reports.view') },
    { id: 'currencies', label: 'العملات وأسعار الصرف', icon: <Coins size={19} />, show: (r) => can(r as never, 'accounting.create') || can(r as never, 'settings.manage') },
    { id: 'bankrec', label: 'المطابقة البنكية', icon: <Landmark size={19} />, show: (r) => can(r as never, 'accounting.create') || can(r as never, 'reports.view') },
    { id: 'periods', label: 'إقفال الفترات', icon: <CalendarClock size={19} />, show: (r) => can(r as never, 'accounting.post') || can(r as never, 'settings.manage') || can(r as never, 'reports.view') },
  ] },
  { title: 'البيانات', items: [
    { id: 'import', label: 'استيراد من إكسل', icon: <FileSpreadsheet size={19} />, show: (r) => can(r as never, 'settings.manage') || can(r as never, 'receipts.create') || can(r as never, 'issuance.create') },
  ] },
  { title: 'الإدارة', items: [
    { id: 'settings', label: 'الإعدادات والقوائم', icon: <SettingsIcon size={19} />, show: ALL },
  ] },
];

function Toasts() {
  const { toasts, dismissToast } = useStore();
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {t.kind === 'success' ? <CheckCircle2 size={18} /> : t.kind === 'error' ? <AlertCircle size={18} /> : <Info size={18} />}
          <span style={{ flex: 1 }}>{t.text}</span>
          <button onClick={() => dismissToast(t.id)} aria-label="إغلاق"><X size={15} /></button>
        </div>
      ))}
    </div>
  );
}

function Shell() {
  const { db, currentUser, setSessionUser, update, lastSync, toasts, activeWarehouseId, setActiveWarehouseId, recovered, online, pending, pendingSizeKB, syncing, syncNow, cloudUrl } = useStore();
  const [screen, setScreen] = useState<ScreenId>('dashboard');
  const [param, setParam] = useState<RouteParam | undefined>(undefined);
  const [locked, setLocked] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [installEvt, setInstallEvt] = useState<Event | null>(null);
  const [recoveryDismissed, setRecoveryDismissed] = useState(false);

  const lastActiveRef = useRef<number>(Date.now());
  const hiddenAtRef = useRef<number | null>(null);

  const alerts = useMemo(() => computeAlerts(db), [db]);
  const role = currentUser?.role ?? 'viewer';

  useEffect(() => {
    const onBefore = (e: Event) => { e.preventDefault(); setInstallEvt(e); };
    window.addEventListener('beforeinstallprompt', onBefore);
    return () => window.removeEventListener('beforeinstallprompt', onBefore);
  }, []);

  /* القفل التلقائي */
  useEffect(() => {
    if (!currentUser) return;
    const mins = db.settings.autoLockMinutes;
    if (!mins || mins <= 0) return;
    const bump = () => { lastActiveRef.current = Date.now(); };
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
    const onVis = () => {
      if (document.hidden) hiddenAtRef.current = Date.now();
      else {
        if (hiddenAtRef.current && Date.now() - hiddenAtRef.current >= mins * 60000) setLocked(true);
        hiddenAtRef.current = null;
        lastActiveRef.current = Date.now();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    const timer = setInterval(() => {
      if (!document.hidden && Date.now() - lastActiveRef.current >= mins * 60000) setLocked(true);
    }, 5000);
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bump));
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(timer);
    };
  }, [currentUser?.id, db.settings.autoLockMinutes, currentUser]);

  useEffect(() => {
    if (currentUser) { lastActiveRef.current = Date.now(); setLocked(false); }
  }, [currentUser?.id]);

  const navigate = (s: ScreenId, p?: RouteParam) => {
    setScreen(s); setParam(p); setDrawerOpen(false); setBellOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const logout = () => {
    update(() => undefined, { action: 'خروج', entity: 'النظام', details: currentUser?.name ?? '' });
    setSessionUser(null);
    setScreen('dashboard');
  };

  const renderNavItems = () => (
    <>
      {NAV_SECTIONS.map((sec) => {
        const visible = sec.items.filter((i) => i.show(role));
        if (!visible.length) return null;
        return (
          <div className="nav-section" key={sec.title}>
            <div className="nav-section-title">{sec.title}</div>
            {visible.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${screen === item.id ? 'active' : ''}`}
                onClick={() => navigate(item.id)}
              >
                {item.icon}<span>{item.label}</span>
                {item.id === 'dashboard' && alerts.length > 0 && <span className="nav-badge">{alerts.length}</span>}
              </button>
            ))}
          </div>
        );
      })}
    </>
  );

  if (!currentUser) {
    return (<><LoginScreen /><Toasts /></>);
  }

  const screenEl = (() => {
    switch (screen) {
      case 'dashboard': return <Dashboard navigate={navigate} />;
      case 'receipts': return <ReceiptsScreen routeParam={param} />;
      case 'packaging': return <PackagingScreen routeParam={param} />;
      case 'issuance': return <IssuanceScreen routeParam={param} />;
      case 'summary': return <SummaryScreen routeParam={param} />;
      case 'transfers': return <TransfersScreen routeParam={param} />;
      case 'inventory': return <InventoryScreen />;
      case 'journals': return <JournalsScreen routeParam={param} />;
      case 'chart': return <ChartScreen />;
      case 'expenses': return <ExpensesScreen />;
      case 'reports': return <ReportsScreen routeParam={param} />;
      case 'currencies': return <CurrenciesScreen />;
      case 'periods': return <PeriodsScreen />;
      case 'bankrec': return <BankRecScreen />;
      case 'import': return <ExcelImportScreen />;
      case 'settings': return <SettingsScreen routeParam={param} navigate={navigate} />;
      default: return <Dashboard navigate={navigate} />;
    }
  })();

  return (
    <div className="app-shell">
      {/* الشريط الجانبي */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="sidebar-logo"><img src="icons/icon-512.png" alt="النظام المتكامل — عمار بافضل" /></div>
          <h2>النظام المتكامل</h2>
          <p>{db.settings.establishmentName}</p>
          <p className="sig">عمار بافضل</p>
        </div>
        <nav className="sidebar-nav">{renderNavItems()}</nav>
        <div className="sidebar-foot">
          {installEvt && (
            <button className="btn btn-gold btn-sm w-full mb-14" onClick={() => { (installEvt as unknown as { prompt: () => void }).prompt(); }}>
              <Download size={15} /> تثبيت التطبيق على الجهاز
            </button>
          )}
          <div className="user-chip">
            <span className="avatar">{currentUser.name.trim()[0]}</span>
            <span className="meta"><b>{currentUser.name}</b><span>{ROLE_NAMES[currentUser.role]}</span></span>
            <button className="icon-btn-dark" title="قفل التطبيق" onClick={() => setLocked(true)}><Lock size={16} /></button>
            <button className="icon-btn-dark" title="تسجيل الخروج" onClick={logout}><LogOut size={16} /></button>
          </div>
        </div>
      </aside>

      <div className="main-col">
        {/* الترويسة العلوية */}
        <header className="topbar">
          <button className="icon-btn menu-btn-top" onClick={() => setDrawerOpen(true)} aria-label="القائمة">
            <Menu size={18} />
          </button>
          <div className="topbar-title">
            <img src="icons/icon-192.png" alt="" />
            <span style={{ minWidth: 0 }}>
              <b>النظام المتكامل</b>
              <span>{db.settings.establishmentName}</span>
            </span>
          </div>
          <div className="topbar-spacer" />
          {currentUser.warehouseId ? (
            <span className="sync-pill" title="مخزنك المخصص"><Warehouse size={14} /> {warehouseName(db, currentUser.warehouseId)}</span>
          ) : (
            <select
              className="inp sink-hide-m"
              style={{ width: 'auto', maxWidth: 230, padding: '7px 10px', fontSize: 12.5, fontWeight: 800, borderRadius: 99 }}
              value={activeWarehouseId} onChange={(e) => setActiveWarehouseId(e.target.value)}
              title="سياق المخزن الحالي — يفلتر الاستلام والتغليف والصرف والخلاصة واللوحة"
            >
              <option value="all">🏢 كل المخازن والفروع</option>
              {activeWarehouses(db).map((w) => (
                <option key={w.id} value={w.id}>{w.name} — {db.branches.find((b) => b.id === w.branchId)?.name ?? ''}</option>
              ))}
            </select>
          )}
          {pending && pending.count > 0 && (
            <button className="pending-chip sink-hide-m" onClick={() => void syncNow()} disabled={syncing} title="رفع التعديلات المعلّقة الآن">
              {syncing ? <RefreshCw size={14} className="spin-slow" /> : <CloudUpload size={14} />}
              {pending.count} تعديلاً معلّقاً — مزامنة الآن
            </button>
          )}
          <span className={`sync-pill sink-hide-m ${online ? '' : 'offline'}`} title={online ? 'جميع التعديلات محفوظة ومتزامنة لحظياً بين نوافذ هذا الجهاز' : 'لا يوجد اتصال بالشبكة — التعديلات تُحفظ محلياً وتُزامن عند عودة الاتصال'}>
            <span className="sync-dot" /> {online ? 'مُزامن لحظياً' : 'يعمل دون اتصال'} · {new Date(lastSync).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
          </span>

          <div className="bell-wrap">
            <button className={`bell-btn ${alerts.length ? 'has-alerts' : ''}`} onClick={() => setBellOpen((o) => !o)} aria-label="التنبيهات">
              <Bell size={19} />
              {alerts.length > 0 && <span className="bell-count">{alerts.length}</span>}
            </button>
            {bellOpen && (
              <>
                <div style={{ position: 'fixed', inset: 0, zIndex: 55 }} onClick={() => setBellOpen(false)} />
                <div className="bell-drop" style={{ zIndex: 60 }}>
                  <div className="bell-drop-head">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Bell size={16} /> التنبيهات ({alerts.length})</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => navigate('dashboard')}>لوحة التحكم</button>
                  </div>
                  <div style={{ maxHeight: 380, overflowY: 'auto' }}>
                    {alerts.length === 0 && <p className="text-center muted small" style={{ padding: 22 }}>لا توجد تنبيهات حالياً — كل الأرصدة والدفعات سليمة</p>}
                    {alerts.slice(0, 12).map((a) => (
                      <button key={a.id} className="bell-item" onClick={() => navigate(a.screen, { search: a.search, highlightId: a.highlightId })}>
                        <span className={`sev sev-${a.severity}`} />
                        <span><b>{a.title}</b><p>{a.desc}</p></span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          <button className="icon-btn" title="قفل التطبيق" onClick={() => setLocked(true)}><Lock size={17} /></button>
          <button className="icon-btn red" title="تسجيل الخروج" onClick={logout}><LogOut size={17} /></button>
        </header>

        {!online && (
          <div className="recovery-banner is-offline" role="status">
            <CloudOff size={18} />
            <span style={{ flex: 1 }}>
              <b>وضع عدم الاتصال الكامل:</b> لا يوجد اتصال بالشبكة — التطبيق يعمل بشكل كامل وتُحفظ كل العمليات على هذا الجهاز.
              {pending && pending.count > 0
                ? <span className="small" style={{ display: 'block', marginTop: 2 }}>يوجد {pending.count} تعديلاً معلّقاً (≈ {pendingSizeKB} ك.ب) بانتظار المزامنة — ستُرفع تلقائياً فور عودة الشبكة.</span>
                : <span className="small" style={{ display: 'block', marginTop: 2 }}>أي تعديل تجريه الآن سيُسجَّل في قائمة الانتظار ويُزامن تلقائياً عند عودة الاتصال.</span>}
            </span>
          </div>
        )}
        {recovered && !recoveryDismissed && (
          <div className={`recovery-banner ${recovered.status === 'reset' ? 'is-reset' : 'is-repaired'}`} role="status">
            <AlertCircle size={18} />
            <span style={{ flex: 1 }}>
              <b>{recovered.status === 'reset' ? 'أُعيدت تهيئة البيانات تلقائياً:' : 'أُصلحت البيانات تلقائياً:'}</b> {recovered.reason}
              <span className="small" style={{ display: 'block', marginTop: 2 }}>
                {recovered.status === 'reset'
                  ? 'النسخة المحفوظة على هذا الجهاز كانت تالفة، فاستُخدمت بيانات سليمة. يمكنك تنزيل النسخة التالفة من الإعدادات ← النسخ الاحتياطي.'
                  : 'حُفظت بقية البيانات كما هي. راجع الإعدادات ← النسخ الاحتياطي لفحص السلامة وتنزيل نسخة.'}
              </span>
            </span>
            <button className="btn btn-ghost btn-sm" onClick={() => navigate('settings', { settingsTab: 'backup' })}>فتح النسخ الاحتياطي</button>
            <button className="icon-btn" onClick={() => setRecoveryDismissed(true)} aria-label="إخفاء"><X size={15} /></button>
          </div>
        )}
        <main className="content" key={screen + JSON.stringify(param ?? {})}>{screenEl}</main>
      </div>

      {/* درج الجوال */}
      {drawerOpen && (
        <div className="mobile-drawer" onClick={() => setDrawerOpen(false)}>
          <div className="mobile-drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-8 mb-14">
              <span className="avatar">{currentUser.name.trim()[0]}</span>
              <span style={{ flex: 1, color: '#fff' }}><b style={{ display: 'block', fontSize: 14 }}>{currentUser.name}</b><span style={{ fontSize: 11.5, color: '#93b8c4' }}>{ROLE_NAMES[currentUser.role]}</span></span>
              <button className="icon-btn-dark" onClick={() => setDrawerOpen(false)}><X size={17} /></button>
            </div>
            {renderNavItems()}
            <div className="flex gap-8 mt-18">
              <button className="btn btn-ghost btn-sm" style={{ flex: 1 }} onClick={() => { setLocked(true); setDrawerOpen(false); }}><Lock size={15} /> قفل</button>
              <button className="btn btn-danger btn-sm" style={{ flex: 1 }} onClick={logout}><LogOut size={15} /> خروج</button>
            </div>
          </div>
        </div>
      )}

      {/* تنقل سفلي للجوال */}
      <nav className="bottom-nav">
        <button className={`bottom-nav-item ${screen === 'dashboard' ? 'active' : ''}`} onClick={() => navigate('dashboard')}>
          <Home size={21} /> الرئيسية
          {alerts.length > 0 && screen !== 'dashboard' && <span className="bell-count" style={{ top: -2 }}>{alerts.length}</span>}
        </button>
        <button className={`bottom-nav-item ${screen === 'receipts' ? 'active' : ''}`} onClick={() => navigate('receipts')}><ReceiptText size={21} /> استلام</button>
        <button className={`bottom-nav-item ${screen === 'packaging' ? 'active' : ''}`} onClick={() => navigate('packaging')}><PackageCheck size={21} /> تغليف</button>
        <button className={`bottom-nav-item ${screen === 'issuance' ? 'active' : ''}`} onClick={() => navigate('issuance')}><Truck size={21} /> صرف</button>
        <button className="bottom-nav-item" onClick={() => setDrawerOpen(true)}><Menu size={21} /> القائمة</button>
      </nav>

      {locked && <LockScreen onUnlock={() => setLocked(false)} />}
      {toasts.length > 0 && <Toasts />}
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
