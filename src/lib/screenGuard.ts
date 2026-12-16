/**
 * AGP-100: حماية صورة الشاشة (FLAG_SECURE) — مقفولة = ممنوع تصوير/تسجيل،
 * ومفتوحة = التصوير شغال عادي.
 *
 * القرار: العلم بيتحط وقت القفل بس. القفل بالبصمة بيمنع الدخول، مش بيمنع
 * سكرين شوت لشاشة البوابة ولا صورة التطبيق في قائمة التطبيقات الأخيرة.
 */
import { registerPlugin } from '@capacitor/core';
import { isCapacitorNative } from '../db/capacitorDb';

interface ScreenGuardPlugin {
  setSecure(opts: { secure: boolean }): Promise<{ secure: boolean }>;
}
const ScreenGuard = registerPlugin<ScreenGuardPlugin>('ScreenGuard');

/** نقطة الحقن — الحارس بيبدّلها عشان يقيس النداء من غير جهاز */
export const screenGuardIo = {
  setSecure: (secure: boolean) => ScreenGuard.setSecure({ secure })
};

/** بيحط/يشيل FLAG_SECURE. على الكمبيوتر مفيش حاجة تتعمل. */
export async function setScreenSecure(secure: boolean): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    await screenGuardIo.setSecure(secure);
    return true;
  } catch {
    // الحماية مش حرجة لتشغيل البرنامج: لو البلَجن مش متسجّل (نسخة قديمة) بنكمّل
    return false;
  }
}
