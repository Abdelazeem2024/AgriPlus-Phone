import React, { useState, useEffect, useRef, type ReactNode } from 'react';
import { Fingerprint, Loader2, AlertTriangle, Lock } from 'lucide-react';
import { isCapacitorNative } from '../db/capacitorDb';
import { isBiometricAvailable, verifyBiometric } from '../lib/biometricLock';
import {
  verifyPinWithUpgrade, isLockedOutAsync, lockoutRemainingMsAsync,
  recordFailedAttemptAsync, resetFailedAttemptsAsync,
  isWeakPin, isValidPin, describePinProblem, hashPin, readLockMarker
} from '../lib/appLock';
import { useApp } from '../store/AppContext';
import { setScreenSecure } from '../lib/screenGuard';
import { decideGate } from '../lib/appLockGate';
import RescueImport from './RescueImport';
import LockedChildren from './LockedChildren';
import { tryBeginInFlight, endInFlight } from '../lib/duplicateWrite';

/**
 * بوابة فتح البرنامج على الهاتف.
 *
 * E53 (قرار المالك): بيفتح بالبصمة أو بقفل الجهاز (نمط/PIN/كلمة سر)، ومايفتحش
 * خالص لو التحقق فشل أو اتلغى. قبل كده كان بيفتح لوحده لو الجهاز مفيهوش بصمة
 * مسجّلة — يعني أي موبايل مفيهوش بصمة بيفتح على طول.
 *
 * E102: شاشة إنقاذ فشل تحميل البيانات لازم تفضل قابلة للوصول، وبس بعد التحقق
 * نفسه — مش طريق مسدود ولا تجاوز. لو الجهاز مفيهوش أي وسيلة تحقق أصلاً
 * (مفيش بصمة ولا قفل شاشة) والإعدادات مش معروفة، بنسمح بشاشة الإنقاذ بس،
 * لأن القفل في الحالة دي مش بيحمي حاجة وبيبقى طريق مسدود.
 *
 * AGP-100 (البناء الثاني): بعد الفتح بالبصمة ورجوع التطبيق من الخلفية كانت
 * البوابة بتقفل وبعدها **مافيش طلب بصمة تاني**، والرسالة اللي بتظهر كانت
 * رسالة الفشل («التحقق فشل. جرّب تاني») رغم إن مفيش تحقق فشل أصلاً — لأن
 * relock كان بيحط state = 'ok'، و'ok' هي الحالة الافتراضية اللي بتقع على
 * رسالة الفشل في الشاشة. دلوقتي: relock ⇒ حالة 'locked' برسالتها الصح،
 * وطلب بصمة جديد **لما التطبيق يرجع للواجهة** (أندرويد ما بيعرضش بصمة
 * والتطبيق في الخلفية)، أو فوراً لو القفل جه من السكون والتطبيق في الواجهة.
 */
export default function BiometricGate({ children }: { children: ReactNode }) {
  const { data, storageReady, storageLoadFailed, storageWarning, retryLoadFromDatabase, updateSettings } = useApp();
  const [showRescue, setShowRescue] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  // U-10/U-25: بعد أول فتح الشجرة ما بتتفكش أبداً — القفل طبقة تغطية
  // فوقها، فنموذج نص مكتوب يفضل زي ما هو (والمسودة محفوظة كمان).
  const [everUnlocked, setEverUnlocked] = useState(false);
  const [idleWarn, setIdleWarn] = useState(false);
  const [checking, setChecking] = useState(true);
  // 'locked' = البوابة قفلت من نفسها (خلفية/سكون) ومستنية بصمة جديدة — مش فشل تحقق
  const [state, setState] = useState<'ok' | 'failed' | 'cancelled' | 'unavailable' | 'locked'>('ok');
  // PH-21: رقم سري بديل — قرار المالك: بصمة أو رقم سري، وبديل لو البصمة مش متاحة
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  // U-049: PIN قديم ضعيف (٤ أرقام) اتفتح بيه — لازم يتعيّن رقم قوي قبل الدخول
  const [mustChangePin, setMustChangePin] = useState(false);
  const [newPin, setNewPin] = useState('');
  const hiddenAtRef = useRef(0);
  const graceUnlockRef = useRef(false);
  const HIDE_GRACE_MS = 30 * 1000;
  const attemptedRef = useRef(false);
  // كل زيادة = طلب بصمة جديد (بعد relock أو رجوع التطبيق للواجهة)
  const [promptSeq, setPromptSeq] = useState(0);
  // البوابة مقفولة دلوقتي؟ (الـlistener بيقرا من الـref عشان يفضل متسجّل)
  const lockedRef = useRef(false);

  const native = isCapacitorNative();
  // E975 (عيب ١): enabled/hasPin ما بيتحسموش قبل جاهزية التخزين —
  // المرآة مجرّدة الأسرار فحسمهم منها كان بيفتح زر إنقاذ يفتح الكل.
  // R20 محفوظ بعد الجاهزية: PIN متعيَّن يعني القفل شغال حتى لو العلم
  // مااتعلّمش.
  // U-030: علامة القفل المختومة برّه البيانات (بتعيش بعد مسحها) — أثر
  // يحفظ FLAG_SECURE بس، ما بيفتحش ولا بيقفل بيانات سليمة لوحده
  const [lockMarkerEnabled, setLockMarkerEnabled] = useState(false);
  useEffect(() => {
    if (!native) return;
    let alive = true;
    readLockMarker().then(m => { if (alive) setLockMarkerEnabled(m?.enabled === true); }).catch(() => {});
    return () => { alive = false; };
  }, [native]);
  const gate = decideGate({
    native,
    storageReady,
    loadFailed: storageLoadFailed,
    biometricLockEnabled: data.settings?.biometricLockEnabled,
    appLockPinHash: data.settings?.appLockPinHash,
    lockMarkerEnabled
  });
  const enabled = gate.enabled;
  // فشل تحميل مؤكد: الإعدادات مش معروفة وenabled=false بمعنى «مش محسوم»،
  // لكن الفتح بالبصمة حصل فعلاً — فالخلفية لازم تقفل احتياطاً زي FLAG_SECURE،
  // وإلا تحميل ناجح بعد الرجوع يفتح البيانات بلا بصمة جديدة (e320/e903/e968).
  const relockCapable = enabled || gate.phase === 'load-failed';

  // U-050: طول ما قفل البرنامج مفعَّل، FLAG_SECURE شغال مقفولاً ومفتوحاً —
  // لقطات الشاشة وصورة المبدّل أثناء العمل فيها أرقام المحل. اللي عايز
  // يصوّر شاشات يطفي القفل من الإعدادات (قراره، مش ثغرة صامتة).
  useEffect(() => {
    if (!native) return;
    // أثناء التحميل/فشل التحميل الإعدادات مش معروفة: FLAG_SECURE احتياطاً
    void setScreenSecure(gate.screenSecure);
  }, [native, gate.screenSecure, unlocked]);

  // العلم مايفضلش ماسك بعد ما البوابة تتشال (فكّ/إعادة تركيب) — وإلا التصوير
  // يفضل مقفول لحد ما العملية تموت.
  useEffect(() => {
    if (!native) return;
    return () => { void setScreenSecure(false); };
  }, [native]);

  /** طلب بصمة واحد — نفس المسار للفتح الأول ولإعادة الطلب */
  const requestBiometric = async () => {
    setChecking(true);
    const available = await isBiometricAvailable();
    if (!available) { setChecking(false); setState('unavailable'); return; }
    const outcome = await verifyBiometric();
    setChecking(false);
    setState(outcome);
    if (outcome === 'ok') setUnlocked(true);
  };

  useEffect(() => {
    if (!native) { setUnlocked(true); setChecking(false); return; }
    // E975: تحميل بطيء لسه شغال = انتظار مقفول بس، بلا بصمة ولا PIN
    // ولا إنقاذ. فشل مؤكد أو جاهزية بقفل = طلب بصمة.
    if (gate.phase === 'loading') { attemptedRef.current = false; setChecking(true); return; }
    if (gate.phase === 'open') { setUnlocked(true); setChecking(false); return; }
    if (!gate.requestBiometric) { setChecking(false); return; }
    if (attemptedRef.current) return;
    attemptedRef.current = true;
    void requestBiometric();
  }, [native, gate.phase, gate.requestBiometric]);

  /**
   * E-11 (المراجع): البوابة كانت بتفتح مرة واحدة وخلاص. دلوقتي القفل يرجع لما
   * التطبيق يروح للخلفية (visibilitychange) أو بعد سكون IDLE_LOCK_MS بلا لمس.
   * AGP-100: القفل بيرجّع حالة 'locked' وبيرفع promptSeq — والطلب الفعلي
   * بيحصل في التأثير اللي تحت، مش هنا.
   */
  const relock = () => {
    lockedRef.current = true;
    setUnlocked(false);
    setPin('');
    setPinError('');
    setState('locked');
    attemptedRef.current = false;
    setPromptSeq(n => n + 1);
  };

  /**
   * مستمع الخلفية/الواجهة **متسجّل دايماً** (مش مربوط بحالة الفتح): لو اتسجّل
   * وقت الفتح بس، بيتشال لحظة ما البوابة تقفل — فالرجوع للواجهة ما كانش
   * بيلاقي مستمع، وده السبب الجذري ورا إن مفيش طلب بصمة تاني.
   */
  useEffect(() => {
    if (!native || !relockCapable) return;
    const doc: any = (globalThis as any).document;
    const onVisibility = () => {
      if (doc?.hidden) {
        // U-050: المحتوى بيختفي فوراً (وصورة المبدّل محمية بـFLAG_SECURE)،
        // لكن رجوع سريع (مشاركة/كاميرا/منتقي ملفات) خلال مهلة قصيرة
        // بيفتح بلا بصمة جديدة؛ بعد المهلة بصمة جديدة لازمة.
        if (!lockedRef.current) {
          graceUnlockRef.current = true;
          hiddenAtRef.current = Date.now();
          lockedRef.current = true;
          setUnlocked(false);
          setState('locked');
          attemptedRef.current = false;
        }
      } else if (lockedRef.current) {
        if (graceUnlockRef.current && hiddenAtRef.current
          && Date.now() - hiddenAtRef.current <= HIDE_GRACE_MS) {
          graceUnlockRef.current = false;
          lockedRef.current = false;
          setUnlocked(true);
        } else {
          graceUnlockRef.current = false;
          // رجع للواجهة وهو مقفول: طلب بصمة جديد (أندرويد ما بيعرضش بصمة في الخلفية)
          setPromptSeq(n => n + 1);
        }
      }
      if (!doc?.hidden) hiddenAtRef.current = 0;
    };
    try { doc?.addEventListener('visibilitychange', onVisibility); } catch { /* بيئة بلا document */ }
    return () => {
      try { doc?.removeEventListener('visibilitychange', onVisibility); } catch { /* */ }
    };
  }, [native, relockCapable]);

  /**
   * U-25: سكون ٣ دقايق بلا أي إدخال حقيقي ⇒ تحذير قبلها بـ٣٠ ثانية
   * ثم قفل طبقة تغطية. التمرير/العجلة/اللمس/الكتابة كلها إدخال حقيقي
   * بيصفّر العدّاد — القراءة والتمرير ما يقفلوش فجأة.
   */
  const IDLE_LOCK_MS = 3 * 60 * 1000;
  const IDLE_WARN_MS = 30 * 1000;
  const idleResetRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!enabled || !unlocked) { setIdleWarn(false); return; }
    let warnTimer: any = null;
    let lockTimer: any = null;
    let lastReset = 0;
    const arm = () => {
      if (warnTimer) clearTimeout(warnTimer);
      if (lockTimer) clearTimeout(lockTimer);
      warnTimer = setTimeout(() => setIdleWarn(true), IDLE_LOCK_MS - IDLE_WARN_MS);
      lockTimer = setTimeout(() => { setIdleWarn(false); relock(); }, IDLE_LOCK_MS);
      (warnTimer as any)?.unref?.(); (lockTimer as any)?.unref?.();
    };
    const resetIdle = () => {
      const now = Date.now();
      if (now - lastReset < 1000) return; // تمرير متواصل ما يعيدش جدولة كل حدث
      lastReset = now;
      setIdleWarn(false);
      arm();
    };
    idleResetRef.current = () => { lastReset = 0; resetIdle(); };
    const win: any = (globalThis as any).window;
    const events = ['pointerdown', 'mousedown', 'keydown', 'input', 'touchstart', 'touchmove', 'wheel', 'scroll'];
    for (const ev of events) {
      try { win?.addEventListener(ev, resetIdle, { capture: true, passive: true }); } catch { /* بيئة بلا window */ }
    }
    arm();
    return () => {
      for (const ev of events) {
        try { win?.removeEventListener(ev, resetIdle, true); } catch { /* */ }
      }
      if (warnTimer) clearTimeout(warnTimer);
      if (lockTimer) clearTimeout(lockTimer);
      idleResetRef.current = null;
    };
  }, [enabled, unlocked]);

  // البوابة اتفتحت: مبقاش «مقفول»
  useEffect(() => {
    if (unlocked) { lockedRef.current = false; setEverUnlocked(true); }
  }, [unlocked]);

  /** AGP-100: طلب بصمة جديد بعد أي relock — بس والتطبيق في الواجهة */
  useEffect(() => {
    if (!native || unlocked || promptSeq === 0) return;
    const doc: any = (globalThis as any).document;
    if (doc?.hidden) return; // في الخلفية: الطلب بيستنى الرجوع للواجهة
    void requestBiometric();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptSeq, unlocked, native]);

  const retry = async () => { await requestBiometric(); };

  if (!native) return <>{children}</>;
  // الفتح بييجي من بصمة/PIN/قفل مطفي بعد الجاهزية بس — زر الإنقاذ عمره
  // ما بيحط unlocked. بعد بصمة ناجحة في فشل تحميل، LicenseGate هي اللي
  // بتعرض التحذير/الإنقاذ المقيد.
  if (unlocked) return (
    <>
      {children}
      {idleWarn && (
        <div data-testid="idle-lock-warning" role="alert"
          className="fixed bottom-4 inset-x-4 z-[9998] mx-auto max-w-md rounded-2xl bg-amber-100 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-700 px-4 py-3 text-sm text-amber-900 dark:text-amber-100 flex items-center gap-3 shadow-xl">
          <span className="flex-1">البرنامج هيتقفل بعد ٣٠ ثانية من غير نشاط — شغلك محفوظ كمسودة.</span>
          <button type="button" data-testid="idle-lock-stay"
            onClick={() => idleResetRef.current?.()}
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold shrink-0">أنا هنا</button>
        </div>
      )}
    </>
  );
  // E975: إنقاذ مقيد بعد فشل مؤكد — شاشة استيراد/استرجاع بس، عمرها
  // ما بترجع children ولا بتفتح بيانات.
  if (showRescue && gate.rescueAvailable) {
    return (
      <RescueImport
        message={storageWarning || 'تعذّر تحميل بيانات البرنامج.'}
        onRetryLoad={() => { setShowRescue(false); attemptedRef.current = false; retryLoadFromDatabase(); }}
      />
    );
  }
  if (gate.phase === 'loading') {
    return (
      <div className="fixed inset-0 z-[9999] bg-primary flex flex-col items-center justify-center gap-5 text-white px-6">
        <Loader2 className="w-9 h-9 animate-spin" />
        <p className="text-sm text-slate-200" data-testid="gate-loading">جارٍ تحميل البيانات...</p>
      </div>
    );
  }

  const message =
    checking ? 'جارٍ التحقق...'
    : state === 'unavailable' ? 'الجهاز مفيهوش بصمة مسجّلة ولا قفل شاشة (نمط/PIN/كلمة سر). سجّل بصمة أو فعّل قفل شاشة من إعدادات الجهاز، وبعدين اضغط «إعادة المحاولة».'
    : state === 'cancelled' ? 'اتلغى التحقق. البرنامج مش هيفتح غير بعد التحقق.'
    : state === 'locked' ? 'البرنامج اتقفل. افتحه ببصمة الإصبع أو بالرقم السري.'
    : 'التحقق فشل. جرّب تاني — البرنامج مش هيفتح غير بعد التحقق.';

  const lockScreen = (
    <div className="fixed inset-0 z-[9999] bg-primary flex flex-col items-center justify-center gap-5 text-white px-6">
      <div className="w-20 h-20 rounded-3xl bg-white/10 flex items-center justify-center">
        {checking ? <Loader2 className="w-9 h-9 animate-spin" />
          : state === 'unavailable' ? <Lock className="w-9 h-9 text-amber-400" />
          : state === 'locked' || state === 'ok' ? <Fingerprint className="w-9 h-9" />
          : <AlertTriangle className="w-9 h-9 text-amber-400" />}
      </div>
      <div className="text-center max-w-sm">
        <h2 className="font-bold text-lg">Agri Plus</h2>
        <p className="text-sm text-slate-200 mt-2 leading-6" data-testid="biometric-message">{message}</p>
      </div>
      {!checking && gate.showPin && !mustChangePin && (
        <div className="w-full max-w-xs space-y-2">
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={e => { setPin(e.target.value); setPinError(''); }}
            placeholder="الرقم السري"
            data-testid="app-lock-pin"
            className="w-full px-4 py-2.5 rounded-xl bg-white/10 text-white text-center tracking-widest outline-none"
          />
          {pinError && <p className="text-xs text-amber-300 text-center">{pinError}</p>}
          <button
            onClick={async () => {
              // E1033: ضغطة مزدوجة كانت بتحسب محاولتين فاشلتين
              if (!tryBeginInFlight('app-lock-pin-verify')) return;
              try {
              // E-02: التحقق بقى غير متزامن (PBKDF2) + حد محاولات
              // AGP-099: القفل بيتقرأ من المرآة الدائمة — مسح مفتاح localStorage ما بيفتحوش
              if (await isLockedOutAsync()) {
                setPinError(`الرقم مقفول مؤقتًا — استنى ${Math.ceil((await lockoutRemainingMsAsync()) / 1000)} ثانية.`);
                return;
              }
              // AGP-099: أول فتح ناجح بيرقّي تجزئة SHA-256 القديمة لـPBKDF2
              const res = await verifyPinWithUpgrade(pin, data.settings?.appLockPinHash);
              if (res.ok) {
                if (res.upgradedHash) updateSettings({ appLockPinHash: res.upgradedHash } as any);
                await resetFailedAttemptsAsync();
                // U-049: رقم قديم ٤ أرقام ما يعيشش للأبد — تغيير إجباري دلوقتي
                if (isWeakPin(pin)) { setMustChangePin(true); setPin(''); return; }
                setUnlocked(true);
                return;
              }
              await recordFailedAttemptAsync();
              setPinError('الرقم السري غلط. جرّب تاني.');
              setPin('');
              } finally { endInFlight('app-lock-pin-verify'); }
            }}
            className="w-full bg-secondary text-white px-6 py-2.5 rounded-xl text-sm font-medium"
          >
            فتح بالرقم السري
          </button>
        </div>
      )}
      {!checking && mustChangePin && (
        <div className="w-full max-w-xs space-y-2">
          <p className="text-xs text-amber-300 text-center">عيّن رقماً سرياً جديداً (٦ أرقام على الأقل).</p>
          <input
            type="password" inputMode="numeric" value={newPin}
            onChange={e => { setNewPin(e.target.value); setPinError(''); }}
            placeholder="رقم سري جديد" data-testid="app-lock-new-pin"
            className="w-full px-4 py-2.5 rounded-xl bg-white/10 text-white text-center tracking-widest outline-none"
          />
          {pinError && <p className="text-xs text-amber-300 text-center">{pinError}</p>}
          <button
            onClick={async () => {
              if (!tryBeginInFlight('app-lock-pin-set')) return;
              try {
                if (!isValidPin(newPin)) { setPinError(describePinProblem(newPin) || 'الرقم ضعيف — اختار رقم تاني.'); return; }
                updateSettings({ appLockPinHash: await hashPin(newPin), biometricLockEnabled: true } as any);
                setMustChangePin(false); setNewPin('');
                setUnlocked(true);
              } finally { endInFlight('app-lock-pin-set'); }
            }}
            className="w-full bg-secondary text-white px-6 py-2.5 rounded-xl text-sm font-medium"
          >
            تعيين الرقم الجديد وفتح البرنامج
          </button>
        </div>
      )}
      {!checking && gate.rescueAvailable && (
        <div className="w-full max-w-xs space-y-2 text-center">
          {/* E975 (عيب ١): إنقاذ بعد فشل تحميل مؤكد بس، وبيفتح شاشة
              استيراد/استرجاع مقيدة — مش التطبيق ولا البيانات */}
          <p className="text-xs text-slate-200 leading-5">البيانات غير محمّلة — افتح الإنقاذ.</p>
          <button
            onClick={() => setShowRescue(true)}
            data-testid="biometric-rescue"
            className="w-full bg-secondary text-white px-6 py-2.5 rounded-xl text-sm font-medium"
          >
            فتح شاشة الإنقاذ والاستيراد
          </button>
        </div>
      )}
      {!checking && !mustChangePin && (
        <button onClick={retry} className="bg-white/10 text-white px-6 py-2.5 rounded-xl text-sm font-medium">
          إعادة المحاولة بالبصمة
        </button>
      )}
    </div>
  );
  // U-10/U-25: قفل بعد شغل = طبقة فوق الشجرة الحية، مش فكّها.
  // قبل أول فتح مفيش شجرة أصلاً فمفيش حاجة تتغطى.
  if (everUnlocked) {
    return (
      <>
        <LockedChildren>{children}</LockedChildren>
        {lockScreen}
      </>
    );
  }
  return lockScreen;
}
