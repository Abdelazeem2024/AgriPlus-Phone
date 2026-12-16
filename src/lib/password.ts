/**
 * كلمة مرور الأرباح — hash مع salt بدل النص الصريح (E16)
 * =====================================================
 * قبل كده: الكلمة كانت بتتحفظ زي ما هي، والافتراضي 1234، فأي حد يفتح ملف
 * التصدير أو قاعدة البيانات يقراها ويدخل شاشة الأرباح.
 * الصيغة المحفوظة: pbkdf2$<salt-hex>$<hash-hex> — ولو القيمة القديمة نص صريح
 * بتتحوّل لـhash أول مرة تتقرأ.
 */

const ITERATIONS = 120000;
const KEY_BITS = 256;

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) out[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  return out;
}

export const PASSWORD_PREFIX = 'pbkdf2$';

/** هل القيمة المخزَّنة hash حديث ولا نصاً صريحاً قديماً؟ */
export function isHashedPassword(stored: string | undefined | null): boolean {
  return typeof stored === 'string' && stored.startsWith(PASSWORD_PREFIX);
}

export async function hashPassword(password: string, saltHex?: string): Promise<string> {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    KEY_BITS
  );
  const saltOut = saltHex || toHex(salt.buffer as ArrayBuffer);
  return `${PASSWORD_PREFIX}${saltOut}$${toHex(bits)}`;
}

/** يتحقق من كلمة المرور، ويرجّع كمان نسخة hash لو المخزَّن كان نصاً صريحاً */
export async function verifyPassword(
  password: string,
  stored: string | undefined | null
): Promise<{ ok: boolean; migratedHash?: string }> {
  if (!stored) return { ok: false };
  if (!isHashedPassword(stored)) {
    // قيمة قديمة نص صريح: نقارن ثم نحوّلها لـhash
    if (password !== stored) return { ok: false };
    return { ok: true, migratedHash: await hashPassword(password) };
  }
  const [, saltHex, hashHex] = stored.split('$');
  if (!saltHex || !hashHex) return { ok: false };
  const candidate = await hashPassword(password, saltHex);
  return { ok: candidate === stored, migratedHash: undefined };
}

/** هل الكلمة الحالية هي الافتراضية 1234 (نصاً صريحاً أو hash لها)؟ */
export async function isDefaultPassword(stored: string | undefined | null): Promise<boolean> {
  if (!stored) return false;
  if (!isHashedPassword(stored)) return stored === '1234';
  const res = await verifyPassword('1234', stored);
  return res.ok;
}
