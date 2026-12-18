/**
 * M-002: بوابة أرباح واحدة لكل الأسطح.
 * كلمة سر الأرباح كانت بتحمي صفحة الأرباح بس، ونفس الرقم ظاهر في التقارير
 * والمساعد وتصدير المخزون. الفتح بقى جلسة واحدة في الذاكرة بمهلة إعادة
 * قفل: فتح صفحة الأرباح بيفتح باقي الأسطح لنفس المهلة، وبعدها الكل يقفل.
 * مفيش كلمة سر معيّنة أصلًا ⇒ مفيش بوابة (لسه ما اتعيّنتش من صفحة الأرباح).
 *
 * E998 (مراجعة مستقلة): المهلة كانت بتتحسب بس وقت رسم الشاشة — شاشة
 * تقارير/لوحة مفتوحة تفضل عارضة الربح بعد انتهاء المهلة، وزر التصدير
 * بيستخدم القيمة القديمة فيصدّر بعد القفل. وصفحة الأرباح كانت بتمدّ
 * الجلسة ٥ دقائق كاملة عند كل فتح من غير كلمة سر. دلوقتي: المتبقي
 * بيتحسب من لحظة الفتح، والشاشات على خطاف بيقفل نفسه عند الانتهاء.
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

/** هل عرض الربح/التكلفة مقفول دلوقتي على البيانات دي؟ */
export function profitGateLocked(settings: any, now: number = Date.now()): boolean {
  const pw = String(settings?.profitPassword || '');
  if (!pw) return false;
  return !isProfitUnlocked(now);
}

export const PROFIT_LOCKED_LABEL = 'مقفول بكلمة مرور الأرباح';

/** E999/M-002: قناع قيمة تكلفة/هامش في جدول — الرقم ما يظهرش، والخانة مكانها */
export const PROFIT_MASKED_VALUE = '••••';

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
