/**
 * AGP-187 (تدقيق مستقل): «الكود الموقّع هو مصدر الثقة، مش بيانات التطبيق».
 *
 * العيب اللي كشفه المدقق: مسار ترحيل ملف الهوية القديم كان بيتقبل لو بيانات
 * التطبيق بتقول `license.activated = true` و`machineId` = هوية الملف. وبيانات
 * التطبيق ملف قابل للتحرير (localStorage / استيراد JSON) ⇒ حد ينسخ ملفات الهوية
 * ويصنع بيانات تطبيق فيها `activated:true` ⇒ الهوية المحقونة تتبنّى.
 *
 * الملف ده بيعمل **تحقق التوقيع بس** (بلا أي أثر جانبي): هل الكود موقّع بمفتاح
 * مقبول، وهل حمولته الموقّعة بتقول إنه لهذه الهوية؟ التطبيق الكامل للترخيص
 * (النوع/الصلاحية/التبنّي) لسه في `mobileLicense.ts` — ده مدخل مستقل عشان
 * `mobileDeviceId` يستخدمه من غير استيراد دائري.
 * B3/M-060: بيقرا نفس `ACCEPTED_PRODUCTS` (شجرة + محقون) اللي بيقراها
 * المتحقق الكامل — مصدر واحد في licenseKeys.ts.
 */
import { verifyAsync } from '@noble/ed25519';
import { ACCEPTED_PRODUCTS } from './licenseKeys';
import type { AcceptedProduct } from './treeProducts';

export const LICENSE_CODE_PREFIX = 'AGRI2';
export const LICENSE_PRODUCT_ID = 'PROD-002';

const TEST_KEY_OVERRIDE = (() => {
  try {
    return typeof process !== 'undefined' && !!process.env && process.env.NODE_ENV === 'test';
  } catch { return false; }
})();

function base64UrlDecode(str: string): Uint8Array {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) out[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  return out;
}

export interface CodeBindingResult { ok: boolean; reason?: string }

/**
 * هل الكود `code` موقّع فعلاً، وحمولته تقول إنه اتصدر للهوية `machineId`؟
 * (توقيع + منتج + هوية — بلا أي فحص صلاحية زمنية، وده مقصود: الربط هو اللي
 * بيهمّنا هنا، والصلاحية بيتحقق منها مسار الترخيص.)
 */
export async function verifyCodeBindsToDevice(
  code: string,
  machineId: string,
  options?: { publicKeyHex?: string; productId?: string; products?: AcceptedProduct[] }
): Promise<CodeBindingResult> {
  const trimmed = String(code || '').trim();
  const wantedId = String(machineId || '').trim().toUpperCase();
  if (!trimmed || !wantedId) return { ok: false, reason: 'كود أو هوية ناقصة' };
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== LICENSE_CODE_PREFIX) return { ok: false, reason: 'صيغة الكود غير صحيحة' };

  let payloadStr = '';
  let signature: Uint8Array;
  try {
    payloadStr = new TextDecoder().decode(base64UrlDecode(parts[1]));
    signature = base64UrlDecode(parts[2]);
  } catch { return { ok: false, reason: 'تعذّر قراءة الكود' }; }

  const override = TEST_KEY_OVERRIDE ? options : undefined;
  const products: AcceptedProduct[] = override?.products
    || (override?.publicKeyHex
      ? [{ productId: override.productId || LICENSE_PRODUCT_ID, publicKeyHex: override.publicKeyHex, label: 'اختبار' }]
      : ACCEPTED_PRODUCTS);

  let matched: AcceptedProduct | null = null;
  try {
    const messageBytes = new TextEncoder().encode(payloadStr);
    for (const candidate of products) {
      if (await verifyAsync(signature, messageBytes, hexToBytes(candidate.publicKeyHex))) { matched = candidate; break; }
    }
  } catch { matched = null; }
  if (!matched) return { ok: false, reason: 'توقيع الكود غير صالح' };

  const fields = payloadStr.split('|');
  if (fields.length !== 7) return { ok: false, reason: 'حمولة الكود غير مكتملة' };
  const [productId, codeMachineId] = fields;
  if (productId !== matched.productId) return { ok: false, reason: 'الكود لمنتج تاني' };
  if (String(codeMachineId).trim().toUpperCase() !== wantedId) {
    return { ok: false, reason: 'الكود اتصدر لهوية تانية' };
  }
  return { ok: true };
}
