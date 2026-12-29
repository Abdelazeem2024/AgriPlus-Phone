/**
 * M-002: بوابة أرباح واحدة لكل الأسطح.
 * كلمة سر الأرباح كانت بتحمي صفحة الأرباح بس، ونفس الرقم ظاهر في التقارير
 * والمساعد وتصدير المخزون. الفتح بقى جلسة واحدة في الذاكرة بمهلة إعادة
 * قفل: فتح صفحة الأرباح بيفتح باقي الأسطح لنفس المهلة، وبعدها الكل يقفل.
 *
 * U-15: مفيش كلمة سر معيّنة أصلًا ⇒ **مقفول افتراضيًا**، مش مفتوح.
 * تثبيت جديد كان بيعرض التكلفة/الربح لأي حد قبل ما صاحب المحل يعيّن
 * كلمة. دلوقتي كل سطح تكلفة مقنّع لحد التعيين والفتح من صفحة الأرباح،
 * والكلمة الافتراضية القديمة (1234 نصًا) بتتعامل كأنها مش معيّنة.
 *
 * E998 (مراجعة مستقلة): المهلة كانت بتتحسب بس وقت رسم الشاشة — شاشة
 * تقارير/لوحة مفتوحة تفضل عارضة الربح بعد انتهاء المهلة، وزر التصدير
 * بيستخدم القيمة القديمة فيصدّر بعد القفل. وصفحة الأرباح كانت بتمدّ
 * الجلسة ٥ دقائق كاملة عند كل فتح من غير كلمة سر. دلوقتي: المتبقي
 * بيتحسب من لحظة الفتح، والشاشات على خطاف بيقفل نفسه عند الانتهاء.
 *
 * U-14/U-01: محاولات فتح/استرجاع فاشلة بعدّاد دائم وقفل متصاعد.
 * العدّاد برّه جلسة الذاكرة (localStorage + يسافر في deviceState
 * التصدير الشامل وبيندمج بالأشد عند الاستيراد)، فإعادة تشغيل
 * البرنامج أو استيراد نسخة أقدم ما بيصفّروش. نفس الحالة شايلة
 * تواريخ استعمال كود المطوّر اليومي (مرة واحدة في التاريخ).
 */
import { useEffect, useState } from 'react';

export const PROFIT_UNLOCK_MS = 5 * 60 * 1000;

let unlockedUntil = 0;

export function unlockProfit(now: number = Date.now()): void {
  unlockedUntil = now + PROFIT_UNLOCK_MS;
}

export function lockProfit(): void {
  unlockedUntil = 0;
}

export function isProfitUnlocked(now: number = Date.now()): boolean {
  return unlockedUntil > now;
}

/** المتبقي من جلسة الفتح بالمللي — صفر لو مقفول/منتهي */
export function profitUnlockRemainingMs(now: number = Date.now()): number {
  return Math.max(0, unlockedUntil - now);
}

/** كلمة معيّنة فعلًا؟ الفاضية والافتراضية القديمة نصًا = لسه ما اتعيّنتش */
export function profitPasswordIsSet(settings: any): boolean {
  const pw = String(settings?.profitPassword || '');
  return !!pw && pw !== '1234';
}

/** هل عرض الربح/التكلفة مقفول دلوقتي على البيانات دي؟ (U-15: بلا كلمة = مقفول) */
export function profitGateLocked(settings: any, now: number = Date.now()): boolean {
  if (!profitPasswordIsSet(settings)) return true;
  return !isProfitUnlocked(now);
}

export const PROFIT_LOCKED_LABEL = 'مقفول بكلمة مرور الأرباح';

/** E999/M-002: قناع قيمة تكلفة/هامش في جدول — الرقم ما يظهرش، والخانة مكانها */
export const PROFIT_MASKED_VALUE = '••••';

/* ── U-14: حد محاولات الفتح/الاسترجاع ─────────────────────────────── */

export interface ProfitAttemptState {
  fails: number;
  lockedUntil: number;
  /** تواريخ (YYYY-MM-DD محلي) اتستعمل فيها كود المطوّر اليومي — مرة/تاريخ */
  devUsedDates: string[];
}

export const PROFIT_ATTEMPTS_KEY = 'agri-profit-attempts';
/** القفل بيبدأ من المحاولة الخامسة وبيتصاعد: دقيقة، ٥، ١٥، ساعة */
export const PROFIT_LOCKOUT_LADDER_SEC = [60, 300, 900, 3600];
export const PROFIT_MAX_FAILS_BEFORE_LOCK = 5;

const EMPTY_ATTEMPTS: ProfitAttemptState = { fails: 0, lockedUntil: 0, devUsedDates: [] };

function cleanAttemptState(raw: any): ProfitAttemptState {
  const dates = Array.isArray(raw?.devUsedDates)
    ? [...new Set<string>(raw.devUsedDates.filter((d: any): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort()
    : [];
  return {
    fails: Math.max(0, Math.floor(Number(raw?.fails) || 0)),
    lockedUntil: Math.max(0, Number(raw?.lockedUntil) || 0),
    devUsedDates: dates.slice(-1000)
  };
}

export function readProfitAttemptState(): ProfitAttemptState {
  try {
    const raw = (globalThis as any).localStorage?.getItem(PROFIT_ATTEMPTS_KEY);
    return raw ? cleanAttemptState(JSON.parse(raw)) : { ...EMPTY_ATTEMPTS };
  } catch { return { ...EMPTY_ATTEMPTS }; }
}

function writeProfitAttemptState(state: ProfitAttemptState): ProfitAttemptState {
  const clean = cleanAttemptState(state);
  try { (globalThis as any).localStorage?.setItem(PROFIT_ATTEMPTS_KEY, JSON.stringify(clean)); } catch { /* تخزين مقفول */ }
  return clean;
}

/** مللي باقية على قفل المحاولات — صفر لو مش مقفول */
export function profitLockoutRemainingMs(now: number = Date.now()): number {
  return Math.max(0, readProfitAttemptState().lockedUntil - now);
}

export function profitLockoutMessage(now: number = Date.now()): string {
  const sec = Math.ceil(profitLockoutRemainingMs(now) / 1000);
  if (sec <= 0) return '';
  const when = sec < 60 ? `${sec} ثانية` : `${Math.ceil(sec / 60)} دقيقة`;
  return `محاولات غلط كتير — استنى ${when} وجرّب تاني.`;
}

/** محاولة فاشلة (فتح أو استرجاع): بتزود العدّاد الدائم وبتقفل متصاعدًا */
export function recordProfitFailure(now: number = Date.now()): ProfitAttemptState {
  const s = readProfitAttemptState();
  const fails = s.fails + 1;
  let lockedUntil = s.lockedUntil;
  if (fails >= PROFIT_MAX_FAILS_BEFORE_LOCK) {
    const idx = Math.min(fails - PROFIT_MAX_FAILS_BEFORE_LOCK, PROFIT_LOCKOUT_LADDER_SEC.length - 1);
    lockedUntil = now + PROFIT_LOCKOUT_LADDER_SEC[idx] * 1000;
  }
  return writeProfitAttemptState({ ...s, fails, lockedUntil });
}

/** نجاح فتح/استرجاع: العدّاد بيتصفر، وتواريخ كود المطوّر بتفضل */
export function resetProfitFailures(): ProfitAttemptState {
  const s = readProfitAttemptState();
  return writeProfitAttemptState({ ...s, fails: 0, lockedUntil: 0 });
}

/** تاريخ محلي YYYY-MM-DD — كود المطوّر بيتحسب على تاريخ الجهاز المحلي */
export function profitLocalDateKey(date: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function isDeveloperCodeUsed(dateKey: string): boolean {
  return readProfitAttemptState().devUsedDates.includes(dateKey);
}

/** تعليم كود المطوّر كمستعمل في تاريخه — إعادة الاستعمال في نفس التاريخ مرفوضة */
export function markDeveloperCodeUsed(dateKey: string): ProfitAttemptState {
  const s = readProfitAttemptState();
  return writeProfitAttemptState({ ...s, devUsedDates: [...s.devUsedDates, dateKey] });
}

/**
 * دمج حالة جاية من تصدير شامل بالأشد: أقصى محاولات/قفل واتحاد
 * تواريخ كود المطوّر — استيراد نسخة أقدم ما بيصفّرش ولا بيحيي كودًا.
 */
export function mergeProfitAttemptState(incoming: any): ProfitAttemptState {
  const cur = readProfitAttemptState();
  const inc = cleanAttemptState(incoming);
  return writeProfitAttemptState({
    fails: Math.max(cur.fails, inc.fails),
    lockedUntil: Math.max(cur.lockedUntil, inc.lockedUntil),
    devUsedDates: [...cur.devUsedDates, ...inc.devUsedDates]
  });
}

/**
 * حالة القفل لشاشة مفتوحة: بتقفل نفسها لحظة انتهاء المهلة من غير ما
 * تستنى إعادة رسم أو تفاعل من المستخدم.
 */
export function useProfitGateLocked(settings: any): boolean {
  const [locked, setLocked] = useState(() => profitGateLocked(settings));
  const password = String(settings?.profitPassword || '');
  useEffect(() => {
    const tick = () => setLocked(profitGateLocked({ profitPassword: password }));
    tick();
    const remaining = profitUnlockRemainingMs();
    if (!password || remaining <= 0) return;
    const timer = setTimeout(tick, remaining + 50);
    (timer as any)?.unref?.();
    return () => clearTimeout(timer);
  }, [password]);
  return locked;
}
