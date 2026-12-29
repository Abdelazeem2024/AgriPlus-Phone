import { useState, useEffect, Component, Fragment, lazy, Suspense, type ReactNode } from 'react';
import { runDailyUpdateCheck, currentVersionCode } from './lib/appUpdate';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AppProvider, useApp } from './store/AppContext';
import Layout from './components/Layout';
import SplashScreen from './components/SplashScreen';
import BiometricGate from './components/BiometricGate';
import LockedChildren from './components/LockedChildren';
import RescueImport from './components/RescueImport';
import Dashboard from './pages/Dashboard';
import Customers from './pages/Customers';
import Products from './pages/Products';
import Invoices from './pages/Invoices';
import NewInvoice from './pages/NewInvoice';
import Representatives from './pages/Representatives';
import Reports from './pages/Reports';
import Profits from './pages/Profits';
import Settings from './pages/Settings';
import CustomerReturns from './pages/CustomerReturns';
import CustomerStatement from './pages/CustomerStatement';
import EditInvoice from './pages/EditInvoice';
import RepPayments from './pages/RepPayments';
import StockReceipts from './pages/StockReceipts';
import Collections from './pages/Collections';
import Expenses from './pages/Expenses';
import RepresentativeReturns from './pages/RepresentativeReturns';
import RepresentativeStatement from './pages/RepresentativeStatement';
// المساعد بيتحمّل عند الطلب: مش جزء من باندل فتح التطبيق (E175)
const AIAssistant = lazy(() => import('./pages/AIAssistant'));
import OpeningStock from './pages/OpeningStock';
import { getLicenseExpiryMs } from './db/storage';
import { licensePhase, licenseWarnMinutes, LICENSE_WARN_MS } from './lib/licenseExpiry';
import { monotonicNowMs } from './lib/trialAnchor';

declare global {
  interface Window {
    electronAPI?: {
      getMachineId: () => Promise<string>;
      getAppPath: () => Promise<string>;
      getUserDataPath: () => Promise<string>;
      saveFileDialog: (options: any) => Promise<any>;
      openFileDialog: (options: any) => Promise<any>;
      writeFile: (path: string, data: string) => Promise<any>;
      readFile: (path: string) => Promise<any>;
      openExternal: (url: string) => Promise<void>;
      dbLoad: () => Promise<{ success: boolean; data?: any; error?: string }>;
      dbSave: (data: any) => Promise<{ success: boolean; error?: string }>;
      dbExportJson: () => Promise<{ success: boolean; data?: string; error?: string }>;
      dbImportJson: (json: string) => Promise<{ success: boolean; message?: string; summary?: any }>;
      dbPath: () => Promise<string | null>;
      licenseValidate: (code: string) => Promise<{ valid: boolean; type?: string; expiresAt?: string; message: string; identity?: string }>;
    };
  }
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: boolean; resetKey: number }> {
  state = { error: false, resetKey: 0 };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidCatch(err: Error) {
    // M-065: التفاصيل في سجل الأخطاء للتشخيص، مش نص إنجليزي على الشاشة
    import('./lib/errorLog').then(m => m.logError('واجهة', err)).catch(() => {});
  }
  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center p-8 bg-background text-slate-900 dark:text-slate-100" style={{ direction: 'rtl', fontFamily: 'Tahoma' }}>
          <div className="bg-surface rounded-2xl p-8 shadow-xl max-w-md space-y-4 border border-slate-200 dark:border-slate-600">
            <h2 className="text-xl font-bold">حدث خطأ</h2>
            <p className="text-sm">بياناتك محفوظة.</p>
            <div className="flex flex-wrap gap-2">
              <button className="bg-secondary text-white px-5 py-2.5 rounded-xl min-h-[44px]" onClick={() => this.setState(s => ({ error: false, resetKey: s.resetKey + 1 }))}>حاول تاني</button>
              <button className="bg-slate-200 dark:bg-slate-700 px-5 py-2.5 rounded-xl min-h-[44px]" onClick={() => location.reload()}>إعادة فتح البرنامج</button>
            </div>
          </div>
        </div>
      );
    }
    // M-065: «حاول تاني» بيعيد تركيب الشجرة من جديد (حالة نظيفة) من غير
    // إعادة فتح كاملة — ولو الخطأ ثابت، الشاشة دي ترجع وزر إعادة الفتح موجود.
    return <Fragment key={this.state.resetKey}>{this.props.children}</Fragment>;
  }
}

function UpdateChecker() {
  const navigate = useNavigate();
  // U-21: فحص صامت — لا بانر ولا نص فوق الشاشات. الجديد بيبان في
  // الجرس الأحمر، والبحث اليدوي في الإعدادات بنص المالك بس.
  useEffect(() => {
    const run = (force = false) => {
      runDailyUpdateCheck(currentVersionCode(), new Date(), { force }).catch(() => { /* الفحص مش حرج */ });
    };
    run();
    (async () => {
      try {
        const au: any = await import('./lib/appUpdate');
        au.reconcilePendingUpdate(currentVersionCode());
        if (au.isPhoneBuild()) {
          const r = await au.updateInstallerIo.consumeOpenUpdate();
          if (r?.openUpdate) navigate('/settings');
        }
      } catch { /* مش حرج */ }
    })();
    const timer = setInterval(() => run(), 6 * 60 * 60 * 1000);
    (timer as any)?.unref?.();
    let onlineTimer: any = null;
    const onOnline = () => { clearTimeout(onlineTimer); onlineTimer = setTimeout(() => run(false), 45000); };
    if (typeof window !== 'undefined') window.addEventListener('online', onOnline);
    return () => {
      clearInterval(timer);
      clearTimeout(onlineTimer);
      if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
    };
  }, []);
  return null;
}

export function LicenseGate({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const { licenseValid, trialDaysLeft, storageReady, storageRescueKind, storageWarning, integrityNotice, dismissIntegrityNotice, dateMigrationNotice, dismissDateMigrationNotice, continueOnLocalCopy, retryLoadFromDatabase } = useApp();
  const location = useLocation();
  // نسمح بالوصول لصفحة الإعدادات دائماً حتى بعد انتهاء الترخيص — وإلا فزر
  // "الذهاب لشاشة التفعيل" لن يوصل المستخدم لأي مكان فعلياً (كانت هذه
  // البوابة تحجب صفحة الإعدادات أيضاً بلا استثناء، فيصبح كود التفعيل غير
  // قابل للإدخال إطلاقاً بعد انتهاء التجربة — خطأ حقيقي أصلحته الآن)
  const isSettingsPage = location.pathname === '/settings';
  // U-16: تحذير قبل ساعة من الانتهاء، وقفل في الموعد بلا تأجيل مفتوح.
  // المسودة محفوظة أصلاً (U-10) فالقفل ما بيضيّعش شغل مكتوب.
  const [nowMs, setNowMs] = useState(() => monotonicNowMs());
  const expiryMs = storageReady ? getLicenseExpiryMs() : null;
  const phase = licensePhase(expiryMs, nowMs);
  useEffect(() => {
    if (expiryMs == null) return;
    const timers: any[] = [];
    const now = Date.now();
    for (const at of [expiryMs - LICENSE_WARN_MS, expiryMs]) {
      if (at > now) {
        const timer = setTimeout(() => setNowMs(monotonicNowMs()), Math.min(at - now + 50, 2147483647));
        (timer as any)?.unref?.();
        timers.push(timer);
      }
    }
    const tick = setInterval(() => setNowMs(monotonicNowMs()), 30000);
    (tick as any)?.unref?.();
    timers.push(tick);
    return () => timers.forEach(clearTimeout);
  }, [expiryMs]);

  // R15: تعديل البيانات = لافتة ظاهرة قابلة للتجاهل (البرنامج بيفتح ويشتغل)
  // R33: تقرير تصحيح التواريخ — بيسمّي الصفوف اللي اتغيّرت واللي محتاجة تصحيح يدوي
  const dateBanner = dateMigrationNotice ? (
    <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-900/30 dark:border-amber-700 p-3 mb-3 flex items-start gap-2 text-sm">
      <span className="flex-1 whitespace-pre-line">{dateMigrationNotice}</span>
      <button onClick={dismissDateMigrationNotice} className="text-xs underline shrink-0">تم</button>
    </div>
  ) : null;

  const integrityBanner = integrityNotice ? (
    <div className="fixed top-0 inset-x-0 z-[60] bg-amber-100 dark:bg-amber-900/40 border-b border-amber-300 dark:border-amber-700 px-4 py-2 text-sm text-amber-900 dark:text-amber-100 flex items-center gap-3">
      <span className="flex-1">{integrityNotice}</span>
      <button onClick={() => navigate('/settings')} className="px-3 py-1 rounded-lg bg-amber-600 text-white text-xs">استرجاع نسخة احتياطية</button>
      <button onClick={dismissIntegrityNotice} className="px-3 py-1 rounded-lg bg-amber-200 dark:bg-amber-800 text-xs">إخفاء التحذير</button>
    </div>
  ) : null;

  if (!storageReady && storageRescueKind === 'keystore-decrypt-failed') {
    // E975 (عيب ٢): فقد مفتاح Keystore — إنقاذ مقيد بس، بلا متابعة على
    // مرآة قديمة وبلا حفظ فوق القرص المشفّر
    return (
      <RescueImport
        message={storageWarning || 'قاعدة بيانات الهاتف مشفّرة ومش بتتفك.'}
        onRetryLoad={retryLoadFromDatabase}
      />
    );
  }
  if (!storageReady) {
    return (
      <div className="fixed inset-0 bg-primary dark:bg-slate-950 flex items-center justify-center z-50 p-6">
        {storageWarning ? (
          <div className="bg-surface rounded-2xl p-8 max-w-md text-center space-y-4 shadow-2xl">
            <h2 className="text-xl font-bold text-red-600 dark:text-red-400">تعذّر تحميل بيانات البرنامج</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">{storageWarning}</p>
            <p className="text-sm text-slate-500">جاري إعادة المحاولة…</p>
            <div className="flex flex-col gap-2">
              <button onClick={retryLoadFromDatabase} className="bg-secondary text-white px-5 py-2.5 rounded-xl text-sm">
                إعادة المحاولة الآن
              </button>
              <button onClick={continueOnLocalCopy} className="bg-slate-200 dark:bg-slate-700 px-5 py-2.5 rounded-xl text-sm">
                المتابعة على النسخة المحلية (قد تكون أقدم)
              </button>
            </div>
          </div>
        ) : (
          <p className="text-white text-lg">جاري تحميل البيانات...</p>
        )}
      </div>
    );
  }
  const licenseWarnBanner = phase === 'warn' && expiryMs != null ? (
    <div data-testid="license-expiry-warning" role="alert"
      className="fixed top-0 inset-x-0 z-[70] bg-amber-100 dark:bg-amber-900/60 border-b border-amber-300 dark:border-amber-700 px-4 py-2 text-sm text-amber-900 dark:text-amber-100 flex items-center gap-3">
      <span className="flex-1">الترخيص/التجربة هينتهي بعد {licenseWarnMinutes(expiryMs, nowMs)} دقيقة — احفظ شغلك، والمسودة محفوظة. بعدها البرنامج هيتقفل عدا التفعيل والتصدير والاسترجاع.</span>
      <button onClick={() => navigate('/settings')} className="px-3 py-1 rounded-lg bg-amber-600 text-white text-xs shrink-0">التفعيل</button>
    </div>
  ) : null;

  if ((!licenseValid && trialDaysLeft <= 0 || phase === 'expired') && !isSettingsPage) {
    // U-16: طبقة قفل فوق الشجرة الحية — النموذج المفتوح ما بيتفكش،
    // والمسودة محفوظة وترجع بعد التفعيل.
    return (
      <>
      <LockedChildren>{children}</LockedChildren>
      <div data-testid="license-locked-overlay" className="fixed inset-0 bg-primary flex items-center justify-center p-6 z-50">
        <div className="bg-surface rounded-2xl p-8 max-w-md text-center space-y-4 shadow-2xl border border-slate-200 dark:border-slate-600">
          <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">انتهت الفترة التجريبية / الترخيص</h2>
          <p className="text-slate-600 dark:text-slate-300">انتهت صلاحية الاستخدام. أرسل معرّف الجهاز للبائع واطلب كود التفعيل.</p>
          <a
            href="#/settings"
            className="inline-block bg-secondary text-white px-6 py-3 rounded-xl font-medium"
          >
            الذهاب لشاشة التفعيل
          </a>
        </div>
      </div>
      </>
    );
  }
  return <>{licenseWarnBanner}{integrityBanner}{dateBanner}{children}</>;
}

function AppRoutes() {
  return (
    <LicenseGate>
      <UpdateChecker />
      <Suspense fallback={<div className="p-6 text-center text-slate-500">بيتحمّل…</div>}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/products" element={<Products />} />
          <Route path="/invoices" element={<Invoices />} />
          <Route path="/invoices/new" element={<NewInvoice />} />
          <Route path="/representatives" element={<Representatives />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/profits" element={<Profits />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/customer-returns" element={<CustomerReturns />} />
          <Route path="/invoices/:id/edit" element={<EditInvoice />} />
          <Route path="/rep-payments" element={<RepPayments />} />
          <Route path="/stock-receipts" element={<StockReceipts />} />
          <Route path="/opening-stock" element={<OpeningStock />} />
          <Route path="/collections" element={<Collections />} />
          <Route path="/expenses" element={<Expenses />} />
          <Route path="/customers/:id/statement" element={<CustomerStatement />} />
          <Route path="/representative-returns" element={<RepresentativeReturns />} />
          <Route path="/representatives/:id/statement" element={<RepresentativeStatement />} />
          <Route path="/ai-assistant" element={<AIAssistant />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      </Suspense>
    </LicenseGate>
  );
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true);

  return (
    <ErrorBoundary>
      <AppProvider>
        {showSplash && <SplashScreen onFinish={() => setShowSplash(false)} />}
        {!showSplash && (
          <BiometricGate>
            <AppRoutes />
          </BiometricGate>
        )}
      </AppProvider>
    </ErrorBoundary>
  );
}
