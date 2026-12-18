/**
 * B1/M-033: إذن مجلد المستندات على أندرويد ٦–١٠ (API 23–29).
 * بلجن Filesystem بيشترط قراءة+كتابة التخزين العام قبل API 30،
 * والمانيفست كان بيشيل READ_EXTERNAL_STORAGE وبيعلن WRITE بس،
 * ومفيش طلب إذن في الكود — فكل مراسي Documents (هوية/تجربة/نقلات/
 * قفل/أرضية تحديث/نسخة يومية) كانت بتفشل بصمت على الأجهزة القديمة.
 * دلوقتي: READ+WRITE معلنين maxSdkVersion=29، والإذن بيطلب وقت الحاجة
 * من هنا، وفشله بيرجع false صريح للمتصل يعلنه — مش ابتلاع.
 * على أندرويد ١١+ الإذن granted أصلاً فمفيش أي طلب بيظهر.
 */
import { Capacitor } from '@capacitor/core';
import { Filesystem } from '@capacitor/filesystem';

let cached: boolean | null = null;

/** نقطة حقن للحراس */
export const documentsPermissionIo = {
  isNative: (): boolean => { try { return Capacitor.isNativePlatform(); } catch { return false; } },
  check: async (): Promise<string> => {
    const r: any = await (Filesystem as any).checkPermissions();
    return String(r?.publicStorage || '');
  },
  request: async (): Promise<string> => {
    const r: any = await (Filesystem as any).requestPermissions({ permissions: ['publicStorage'] });
    return String(r?.publicStorage || '');
  }
};

export async function ensureDocumentsPermission(): Promise<boolean> {
  if (!documentsPermissionIo.isNative()) return true;
  if (cached !== null) return cached;
  try {
    let state = await documentsPermissionIo.check();
    if (state !== 'granted') state = await documentsPermissionIo.request();
    cached = state === 'granted';
  } catch {
    cached = false;
  }
  return cached;
}

/** للحراس: تصفير الكاش */
export function resetDocumentsPermissionCache(): void { cached = null; }
