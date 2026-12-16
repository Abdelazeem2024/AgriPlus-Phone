/**
 * AGP-249: جسر مفتاح الجهاز (Android Keystore) — توقيع علامة التبنّي بمفتاح
 * **مش بيتصدّر** من عتاد الجهاز.
 *
 * ليه: أي مفتاح محلي محسوب في JS (مفتاح ملفات أو هوية عتاد) المهاجم يقدر يحسبه
 * لو شغّل كود جوه التطبيق. المفتاح اللي جوه Keystore ما بيتصدّرش أصلاً، فحتى
 * الكود اللي جوه التطبيق يقدر يوقّع بس على الجهاز ده — والعلامة المنسوخة على
 * جهاز تاني بتفشل في التحقق.
 *
 * مجاني بالكامل (جزء من أندرويد)، وبلا سيرفر. الحد الصادق: بيرفع الصعوبة، مش
 * إغلاق تام.
 */
import { registerPlugin } from '@capacitor/core';

interface AgriKeystorePlugin {
  isAvailable(): Promise<{ available: boolean; level: string }>;
  sign(o: { payload: string }): Promise<{ signature: string; level: string }>;
  verify(o: { payload: string; signature: string }): Promise<{ valid: boolean }>;
  encrypt(o: { plaintext: string }): Promise<{ ciphertext: string; level: string }>;
  decrypt(o: { ciphertext: string }): Promise<{ plaintext: string }>;
  appSignature(): Promise<{ fingerprint: string }>;
  publicKey(): Promise<{ publicKey: string }>;
}

const Native = registerPlugin<AgriKeystorePlugin>('AgriKeystore');

/**
 * نقطة الحقن للحراس: على سطح المكتب/الويب (والتست) مفيش Keystore، فالجسر
 * بيرجّع «مش متاح» بدل ما يرمي. الحارس بيحاكي جهاز تاني بحقن نسخة مزيّفة هنا.
 */
export const keystoreIo = {
  isAvailable: async (): Promise<{ available: boolean; level: string }> => {
    try {
      return await Native.isAvailable();
    } catch {
      return { available: false, level: 'none' };
    }
  },
  sign: async (payload: string): Promise<string | null> => {
    try {
      const res = await Native.sign({ payload });
      return res?.signature || null;
    } catch {
      return null;
    }
  },
  verify: async (payload: string, signature: string): Promise<boolean> => {
    try {
      const res = await Native.verify({ payload, signature });
      return !!res?.valid;
    } catch {
      return false;
    }
  },
  /** U-016: تشفير AES-GCM بمفتاح Keystore غير قابل للتصدير — null لو مش متاح */
  encrypt: async (plaintext: string): Promise<string | null> => {
    try {
      const res = await Native.encrypt({ plaintext });
      return res?.ciphertext || null;
    } catch {
      return null;
    }
  },
  decrypt: async (ciphertext: string): Promise<string | null> => {
    try {
      const res = await Native.decrypt({ ciphertext });
      return typeof res?.plaintext === 'string' ? res.plaintext : null;
    } catch {
      return null;
    }
  },
  /** U-014: المفتاح العام EC (SPKI) لمفتاح Keystore — عام بطبيعته، بيتحط في
   *  رمز نقل الترخيص عشان الجهاز الجديد يتحقق من توقيع الأصلي. الخاص ما بيطلعش. */
  publicKey: async (): Promise<string> => {
    try {
      const res = await Native.publicKey();
      return String(res?.publicKey || '');
    } catch {
      return '';
    }
  },
  /** U-015: بصمة شهادة توقيع التطبيق نفسه — ربط الهوية/التبنّي بالتوقيع */
  appSignature: async (): Promise<string> => {
    try {
      const res = await Native.appSignature();
      return String(res?.fingerprint || '');
    } catch {
      return '';
    }
  }
};

/** هل فيه مفتاح Keystore فعلاً على الجهاز ده؟ */
export async function keystoreAvailable(): Promise<boolean> {
  const st = await keystoreIo.isAvailable();
  return !!st?.available;
}

/** توقيع حمولة بمفتاح الجهاز — null لو مش متاح */
export function keystoreSign(payload: string): Promise<string | null> {
  return keystoreIo.sign(payload);
}

/** تحقق من توقيع حمولة — false لو المفتاح مش موجود (جهاز تاني) */
export function keystoreVerify(payload: string, signature: string): Promise<boolean> {
  return keystoreIo.verify(payload, signature);
}

/** تشفير نص بمفتاح بيانات Keystore — null لو مش متاح (سطح مكتب/ويب/بلجن قديم) */
export function keystoreEncrypt(plaintext: string): Promise<string | null> {
  return keystoreIo.encrypt(plaintext);
}

/** فك تشفير — null لو المفتاح مش موجود على الجهاز ده أو النص معدَّل */
export function keystoreDecrypt(ciphertext: string): Promise<string | null> {
  return keystoreIo.decrypt(ciphertext);
}

/** بصمة شهادة توقيع التطبيق (SHA-256 hex) أو '' لو مش متاحة */
export function appSignatureFingerprint(): Promise<string> {
  return keystoreIo.appSignature();
}

/** المفتاح العام لمفتاح توقيع الجهاز (SPKI base64) أو '' لو مش متاح */
export function keystorePublicKey(): Promise<string> {
  return keystoreIo.publicKey();
}
