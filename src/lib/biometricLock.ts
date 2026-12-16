/**
 * قفل فتح البرنامج (نسخة الهاتف) — بصمة الجهاز أو قفل الشاشة
 * ============================================================
 * E53 (قرار المالك): البرنامج بيفتح بالبصمة **أو** بقفل الجهاز نفسه
 * (نمط/PIN/كلمة سر)، ومابيفتحش خالص لو التحقق فشل أو اتلغى أو مفيش وسيلة
 * تحقق أصلاً. قبل كده كانت البوابة بتفتح لوحدها لما مفيش بصمة مسجّلة.
 *
 * الإضافة المستخدمة (@capgo/capacitor-native-biometric 6.0.4) بتدعم ده بخيار
 * useFallback: بيخلي أندرويد يعرض شاشة قفل الجهاز كبديل للبصمة.
 */
import { NativeBiometric } from '@capgo/capacitor-native-biometric';

/** نقطة واحدة لعمليات التحقق — عشان الحارس يشغّل نفس الكود بحالات مختلفة */
export const biometricIo = {
  isAvailable: (opts?: any) => NativeBiometric.isAvailable(opts),
  verify: (opts?: any) => NativeBiometric.verifyIdentity(opts)
};

/** أكواد الإضافة: 11 APP_CANCEL، 15 SYSTEM_CANCEL، 16 USER_CANCEL */
const CANCEL_CODES = [11, 15, 16];

export type BiometricOutcome = 'ok' | 'failed' | 'cancelled' | 'unavailable';

/** هل فيه وسيلة تحقق على الجهاز؟ (بصمة أو قفل شاشة — useFallback) */
export async function isBiometricAvailable(): Promise<boolean> {
  try {
    const result = await biometricIo.isAvailable({ useFallback: true });
    return !!result.isAvailable;
  } catch {
    return false;
  }
}

/** يفتح شاشة التحقق ويقول بالظبط إيه اللي حصل (مش true/false مبهمة) */
let verifyInFlight: Promise<BiometricOutcome> | null = null;
export function verifyBiometric(): Promise<BiometricOutcome> {
  if (verifyInFlight) return verifyInFlight;
  verifyInFlight = verifyBiometricOnce().finally(() => { verifyInFlight = null; });
  return verifyInFlight;
}
async function verifyBiometricOnce(): Promise<BiometricOutcome> {
  try {
    await biometricIo.verify({
      reason: 'افتح Agri Plus',
      title: 'Agri Plus',
      subtitle: 'تحقق من هويتك للمتابعة',
      description: 'استخدم بصمتك أو قفل الشاشة',
      useFallback: true
    });
    return 'ok';
  } catch (e: any) {
    const code = Number(e?.code ?? e?.errorCode ?? NaN);
    if (CANCEL_CODES.includes(code)) return 'cancelled';
    return 'failed';
  }
}
