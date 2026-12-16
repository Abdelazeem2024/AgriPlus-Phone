/**
 * U-014/U-015/U-017: ختم ملفات حالة الجهاز بمفتاح Android Keystore
 * =====================================================================
 * عدّاد نقلات الترخيص ومرساة التجربة وملف الهوية كانوا JSON صريحاً في
 * Documents: أي حد يقدر يعدّل الرقم/التاريخ بمدير ملفات. الختم هنا توقيع
 * EC بمفتاح Keystore غير قابل للتصدير، مربوط بمجال (domain) وببصمة شهادة
 * توقيع التطبيق، فنسخ الملف لجهاز تاني أو لتطبيق موقّع بشهادة تانية بيكسر
 * التحقق. حذف الملف نفسه لسه ممكن من مدير الملفات — ده حد نموذج بلا خادم،
 * وبيتقال صراحة في التقارير بدل ادعاء إغلاق تام.
 */
import { keystoreSign, keystoreVerify, keystoreAvailable, appSignatureFingerprint } from './keystoreBridge';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value as object).sort()
      .map(k => JSON.stringify(k) + ':' + canonical((value as any)[k])).join(',') + '}';
  }
  return JSON.stringify(value) ?? 'null';
}

async function sealPayload(domain: string, payload: unknown, withCert: boolean): Promise<string> {
  const cert = withCert ? await appSignatureFingerprint().catch(() => '') : '';
  return `agri-seal:v1:${domain}:${cert}:${canonical(payload)}`;
}

/** يوقّع حمولة — null لو Keystore مش متاح (سطح مكتب/ويب/بلجن قديم) */
export async function sealDeviceState(domain: string, payload: unknown): Promise<string | null> {
  return keystoreSign(await sealPayload(domain, payload, true)).catch(() => null);
}

/**
 * يتحقق من ختم. بيجرّب الحمولة مربوطة ببصمة الشهادة الحالية، وبعدين بلا
 * بصمة (توافق مع أختام اتعملت قبل ما البلجن يرجّع البصمة). التوقيع نفسه
 * بمفتاح الجهاز في الحالتين، فالتوافق مش ثغرة نسخ.
 */
export async function verifyDeviceSeal(
  domain: string, payload: unknown, signature: unknown
): Promise<boolean> {
  if (typeof signature !== 'string' || !signature) return false;
  if (await keystoreVerify(await sealPayload(domain, payload, true), signature).catch(() => false)) return true;
  return keystoreVerify(await sealPayload(domain, payload, false), signature).catch(() => false);
}

/** هل الختم ممكن على الجهاز ده أصلاً؟ */
export function deviceSealAvailable(): Promise<boolean> {
  return keystoreAvailable().catch(() => false);
}
