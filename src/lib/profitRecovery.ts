/**
 * U-01: استرجاع كلمة سر الأرباح — قاعدة المالك حرفيًا.
 * =====================================================
 * ١) كود عميل قوي بيظهر أول تعيين/تأكيد لكلمة الأرباح (والمستخدم
 *    القديم بياخده أول دخول ناجح)، مع أيقونة نسخ → ✓ «تم النسخ»
 *    عند النسخ الفعلي بس، وتنبيه الحفظ في مكانين آمنين، ورسالة
 *    حاسمة: نسيان الكلمة وضياع الكود = مفيش دخول.
 * ٢) الكود ما بيتخزنش صريح أبدًا — PBKDF2 hash بس في
 *    settings.profitRecoveryHash، وبيسافر في التصدير الشامل زي
 *    تجزئة كلمة الأرباح (مش بيتمسح من الشامل؛ النسخ الداخلية
 *    المجرّدة بتشيله زي باقي الأسرار).
 * ٣) «نسيت كلمة المرور؟» من شاشة الفتح بس: إدخال الكود بيفتح
 *    كلمة جديدة + تأكيد، وبعدها كود عميل جديد بيبطل القديم.
 * ٤) طريق مطوّر مخفي (نفس خانة الاسترجاع، بلا أي تلميح في
 *    الواجهة): نفس الجزء الثابت في كل البرامج + (اليوم + الشهر + 5)
 *    كمجموع ملزوق مباشرة — بلا شرطة، بلا رقم تحقق، بلا مولّد.
 *    صالح في تاريخه بس ومرة واحدة في التاريخ (التعليم في
 *    profitGate). الثابت نفسه مش مكتوب هنا: بصمته SHA-256 بس،
 *    فقراءة الكود ما بتكشفوش. الصور القديمة بشرطة/تحقق مرفوضة
 *    لأن المطابقة حرفية على الشكل ده بس.
 * ٥) كل المحاولات (فتح/استرجاع) على عدّاد U-14 وتدقيق.
 */
import { hashPassword, verifyPassword } from './password';
import { sha256Hex } from './dataIntegrity';

/* ── كلمة أرباح جديدة: حد أدنى 4 بقرار المالك 2026-12-29 (U-14) ─────
 * PIN عادي من 4 أرقام/أحرف مقبول في التعيين والتغيير والاسترجاع
 * (عميل/مطوّر — نفس الدالة). الضعيف الواضح بس مرفوض: 1234 لأنها
 * الافتراضية القديمة وقبولها بيعيد شاشة التعيين، والمكرر كله
 * (1111/0000)، و123456 وpassword. قفل التطبيق منفصل ولسه 6. */
export const MIN_NEW_PROFIT_PASSWORD = 4;
const WEAK_NEW_PASSWORDS = new Set(['1234', '123456', '111111', '000000', 'password']);

/** سبب رفض كلمة جديدة، أو null لو مقبولة. الحالية القصيرة لسه بتفتح. */
export function describeNewProfitPasswordProblem(password: string): string | null {
  const pw = String(password || '');
  if (pw.length < MIN_NEW_PROFIT_PASSWORD) {
    return `كلمة المرور لازم ${MIN_NEW_PROFIT_PASSWORD} أرقام أو أحرف على الأقل.`;
  }
  if (WEAK_NEW_PASSWORDS.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw)) {
    return 'كلمة المرور دي سهلة التخمين — اختار كلمة تانية.';
  }
  return null;
}

/* ── كود العميل ─────────────────────────────────────────────────────── */
/** أبجدية بلا حروف ملتبسة (I/O) — ٣٢ رمز، ١٦ خانة = ٨٠ بت */
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const RECOVERY_CODE_LENGTH = 16;

/** كود قوي جديد بصيغة XXXX-XXXX-XXXX-XXXX من عشوائية النظام */
export function generateCustomerRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(RECOVERY_CODE_LENGTH));
  const chars = Array.from(bytes, b => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]);
  return [0, 4, 8, 12].map(i => chars.slice(i, i + 4).join('')).join('-');
}

/** تطبيع الإدخال: كبير وبلا شرطات/مسافات — الكتابة بالشرطات أو من غيرها واحدة */
export function normalizeCustomerRecoveryCode(code: string): string {
  return String(code || '').toUpperCase().replace(/[-\s]/g, '');
}

export function isWellFormedCustomerRecoveryCode(code: string): boolean {
  const n = normalizeCustomerRecoveryCode(code);
  return n.length === RECOVERY_CODE_LENGTH
    && [...n].every(c => RECOVERY_ALPHABET.includes(c));
}

/** تجزئة الكود للتخزين — النص الصريح ما بيتحفظش في أي مكان */
export async function hashCustomerRecoveryCode(code: string): Promise<string> {
  return hashPassword(normalizeCustomerRecoveryCode(code));
}

export async function verifyCustomerRecoveryCode(
  code: string,
  storedHash: string | undefined | null
): Promise<boolean> {
  if (!storedHash || !isWellFormedCustomerRecoveryCode(code)) return false;
  const res = await verifyPassword(normalizeCustomerRecoveryCode(code), storedHash);
  return res.ok;
}

/* ── كود المطوّر اليومي المخفي ──────────────────────────────────────── */
/**
 * بصمة الجزء الثابت المشترك بين كل البرامج (SHA-256 مع نطاق).
 * القيمة نفسها عند المالك بس ومش مكتوبة في أي كود أو تقرير.
 */
const DEVELOPER_SECRET_HASH = '431ed5d145a42c29c727a0092b2503a7283d5718ac1bab6565a73b39d8dd7577';
const DEVELOPER_SECRET_LENGTH = 6;

export function developerSecretHash(secret: string): string {
  return sha256Hex('agri-profit-dev:' + String(secret || ''));
}

/** اللاحقة اليومية: اليوم + الشهر + 5 كمجموع (مثال المالك: 28/12 ⇒ 45) */
export function developerDailySuffix(date: Date = new Date()): string {
  return String(date.getDate() + (date.getMonth() + 1) + 5);
}

/** بناء الكود من ثابت معروف — للاختبار بثابت صناعي بس */
export function developerCodeFor(secret: string, date: Date = new Date()): string {
  return String(secret || '') + developerDailySuffix(date);
}

/**
 * تحقق حرفي: ثابت + لاحقة اليوم ملزوقة مباشرة، ولا شيء غير كده.
 * شرطة، رقم تحقق، مسافة، لاحقة يوم تاني — كله مرفوض.
 */
export function verifyDeveloperCode(
  code: string,
  date: Date = new Date(),
  secretHash: string = DEVELOPER_SECRET_HASH,
  secretLength: number = DEVELOPER_SECRET_LENGTH
): boolean {
  // الشكل الحرفي بس: مسافة خارجية حوالين الكود مرفوضة زي الداخلية
  // والشرطة — مفيش trim (إصلاح المراجع عيب ٦).
  const entered = String(code || '');
  const suffix = developerDailySuffix(date);
  if (entered.length !== secretLength + suffix.length) return false;
  if (!entered.endsWith(suffix)) return false;
  const prefix = entered.slice(0, secretLength);
  return developerSecretHash(prefix) === secretHash;
}
