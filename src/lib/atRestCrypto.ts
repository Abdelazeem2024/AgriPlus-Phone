/**
 * U-016/U-079: تشفير ما يُحفظ على الجهاز + تجريد أسرار النسخ الداخلية
 * =====================================================================
 * التشفير: AES-GCM بمفتاح Android Keystore غير قابل للتصدير (بلجن
 * AgriKeystore). الظرف `AGRIENC1.<base64>` بيتحط مكان النص الصريح في:
 *   - صف قاعدة SQLite على الهاتف (json_blob) — بدل 'no-encryption' الصريح.
 *   - النسخة اليومية الداخلية في Documents/AgriPlus-Backups.
 * النص الصريح القديم لسه بيتقرأ (ترحيل: أول حفظة بعد التحديث بتشفّر)،
 * ولو Keystore مش متاح (سطح مكتب/ويب/بلجن قديم) بنرجع للنص الصريح بدل
 * ما نقفل على صاحب المحل — مع بقاء allowBackup=false واستبعاد النسخ.
 *
 * حد صادق: المفتاح بلا مصادقة مستخدم (عشان ما فيش تعقيد على صاحب المحل)،
 * فالتشفير بيحمي من قراءة الملفات من برّه التطبيق/نسخها لجهاز تاني، مش من
 * حد فاتح التطبيق نفسه. ونسخة يومية مشفّرة ما بتتفكش بعد حذف التطبيق
 * وإعادة تثبيته (المفتاح بيموت مع الحذف) — عشان كده التصدير اليدوي الشامل
 * بطلب المالك (شامل كود التفعيل) بيبقى صريح زي ما هو، وهو نسخة الإنقاذ
 * الحقيقية برّه الجهاز. النسخة اليومية للاسترجاع على نفس الجهاز بس.
 */
import { keystoreEncrypt, keystoreDecrypt } from './keystoreBridge';
import { withIntegrityLegacy } from './dataIntegrity';
import { stringifyJsonParts, JSON_PART_MAX_CHARS } from './jsonParts';
import { boundParts } from './chunkedLocalBackup';

export const ENCRYPTED_ENVELOPE_PREFIX = 'AGRIENC1.';
/** E1029 (بند 12): ظرف مشفّر على أجزاء — كل سطر جزء مستقل بمفتاح
 * الجهاز، فلا النص الصريح ولا المشفّر بيقعد كاملًا واحدًا في الذاكرة
 * أو في نداء كتابة واحد. AGRIENC1 القديم لسه بيتفك زي ما هو. */
export const ENCRYPTED_PARTS_PREFIX = 'AGRIENC2.';

export function isEncryptedEnvelope(text: unknown): boolean {
  return typeof text === 'string'
    && ((text.startsWith(ENCRYPTED_ENVELOPE_PREFIX)
      && text.length > ENCRYPTED_ENVELOPE_PREFIX.length)
      || (text.startsWith(ENCRYPTED_PARTS_PREFIX)
        && text.length > ENCRYPTED_PARTS_PREFIX.length));
}

/**
 * يشفّر نصاً للتخزين على الجهاز. بيرجّع الظرف، أو null لو التشفير مش متاح
 * (المتصل يقرر: قاعدة البيانات بتكتب صريحاً كترحيل، النسخة الداخلية بتتجرّد).
 */
export async function encryptTextAtRest(plaintext: string): Promise<string | null> {
  const ct = await keystoreEncrypt(plaintext).catch(() => null);
  return ct ? ENCRYPTED_ENVELOPE_PREFIX + ct : null;
}

/**
 * Band B/U-24: فشل تشفير داخلي ما يعدّيش بصمت. النسخ المشفرة/التلقائية
 * بتترفض أصلاً بلا كتابة صريحة، أما قاعدة الجهاز الداخلية فبتكمل عشان
 * شغل المحل ما يضيعش — بس بتحذير ثابت مسجل يظهر في الإعدادات لحد ما
 * تشفير ناجح يمسحه.
 */
export const ENCRYPTION_WARNING_KEY = 'agri-encryption-warning';
export interface EncryptionWarning { at: string; context: string; message: string }
export function noteEncryptionUnavailable(context: string): void {
  try {
    const warning: EncryptionWarning = {
      at: new Date().toISOString(), context,
      message: 'تشفير الجهاز (Keystore) مش متاح دلوقتي — البيانات الداخلية محفوظة بلا تشفير جهاز مؤقتاً. اعمل نسخة مشفرة بكلمة سر البرنامج من الإعدادات واحفظها برّه الجهاز.'
    };
    localStorage.setItem(ENCRYPTION_WARNING_KEY, JSON.stringify(warning));
  } catch { /* التخزين مقفول */ }
}
export function clearEncryptionWarning(): void {
  try { localStorage.removeItem(ENCRYPTION_WARNING_KEY); } catch { /* ignore */ }
}
export function getEncryptionWarning(): EncryptionWarning | null {
  try {
    const raw = localStorage.getItem(ENCRYPTION_WARNING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.message ? parsed : null;
  } catch { return null; }
}

/**
 * E1029: تشفير أجزاء نصية كل جزء لوحده — أجزاء صريحة صغيرة كفاية
 * إن المشفّر base64 بتاعها يفضل تحت حد الجزء حتى لو عربي كله.
 * أي جزء يفشل = null كله، مفيش نص صريح بديل من هنا.
 */
export async function encryptTextPartsAtRest(parts: string[]): Promise<string[] | null> {
  const plainParts = boundParts(parts, 90000);
  const out: string[] = [];
  for (let i = 0; i < plainParts.length; i++) {
    const ct = await keystoreEncrypt(plainParts[i]).catch(() => null);
    if (!ct) return null;
    out.push((i === 0 ? ENCRYPTED_PARTS_PREFIX : '\n') + ct);
  }
  return out;
}

/** يفك ظرفاً مشفّراً — null لو المفتاح مش على الجهاز ده أو النص معدَّل */
export async function decryptTextAtRest(envelope: string): Promise<string | null> {
  if (!isEncryptedEnvelope(envelope)) return null;
  if (envelope.startsWith(ENCRYPTED_PARTS_PREFIX)) {
    const lines = envelope.slice(ENCRYPTED_PARTS_PREFIX.length).split('\n').filter(Boolean);
    const plain: string[] = [];
    for (const line of lines) {
      const part = await keystoreDecrypt(line).catch(() => null);
      if (part == null) return null;
      plain.push(part);
    }
    return plain.join('');
  }
  return keystoreDecrypt(envelope.slice(ENCRYPTED_ENVELOPE_PREFIX.length)).catch(() => null);
}

/** يقرأ نصاً مخزّناً: مشفّر بيتفك، صريح قديم بيعدّي زي ما هو (ترحيل) */
export async function readStoredText(stored: string): Promise<string | null> {
  if (!isEncryptedEnvelope(stored)) return stored;
  return decryptTextAtRest(stored);
}

/* ── U-079: تجريد أسرار النسخ الداخلية (مش تصدير المالك الشامل) ───────────
 * النسخة اليومية ونسخ الأمان الداخلية كانت بتحمل كود التفعيل وتجزئات
 * القفل/الأرباح وكود الدعوة صريحة في Documents العام. دلوقتي النسخ
 * الداخلية بتتجرّد من الأسرار دي (وبعدين تتشفّر لو Keystore متاح)،
 * والتصدير اليدوي الشامل بطلب المالك بيبقى كاملاً بكود التفعيل زي ما طلب.
 * حالة التفعيل نفسها (مفعّل/النوع/الانتهاء) بتفضل عشان الاسترجاع على نفس
 * الجهاز ما يقفلش المحل؛ الكود نفسه مش بيتنسخ داخلياً. */
const SECRET_KEYS = new Set([
  'licenseCode', 'pendingLicenseCode', 'appLockPinHash', 'profitPassword', 'profitRecoveryHash', 'inviteCode', 'lastMobileBackupPasswordHash',
  'inviteCodeLocal', 'deviceKey', 'agri-device-key'
]);

function scrubValue(value: any, secretValues: string[]): any {
  if (Array.isArray(value)) return value.map(v => scrubValue(v, secretValues));
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEYS.has(k)) continue;
      out[k] = scrubValue(v, secretValues);
    }
    return out;
  }
  if (typeof value === 'string' && value) {
    let text = value;
    for (const secret of secretValues) {
      if (secret && secret.length >= 8 && text.includes(secret)) {
        text = text.split(secret).join('[محذوف من النسخة الداخلية]');
      }
    }
    return text;
  }
  return value;
}

/** يجمع قيم الأسرار المعروفة من النسخة عشان يمسحها من أي نص متداخل (تدقيق/ملاحظات) */
function collectSecretValues(data: any): string[] {
  const values: string[] = [];
  const push = (v: unknown) => { if (typeof v === 'string' && v.trim().length >= 8) values.push(v.trim()); };
  push(data?.license?.licenseCode);
  push(data?.license?.pendingLicenseCode);
  push(data?.settings?.appLockPinHash);
  push(data?.settings?.profitPassword);
  push(data?.settings?.profitRecoveryHash);
  push(data?.settings?.inviteCode);
  push(data?.deviceState?.inviteCodeLocal);
  return values;
}

/**
 * نسخة داخلية مجرّدة الأسرار ومختومة من جديد على محتواها المجرّد، ففحص
 * البصمة عند الاسترجاع يعدّي على اللي اتكتب فعلاً. بيرجّع JSON نصاً،
 * أو النص الأصلي لو مش JSON بيانات (المتصل بيتحقق قبل الكتابة).
 */
export function scrubInternalBackupJson(jsonStr: string): string {
  let parsed: any;
  try { parsed = JSON.parse(jsonStr); } catch { return jsonStr; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return jsonStr;
  const scrubbed = scrubValue(parsed, collectSecretValues(parsed));
  // محاولات القفل حالة جهاز عابرة — مش بتتنسخ داخلياً (ولا بتتصفّر بالاسترجاع:
  // الدمج عند الاستيراد بياخد الأشد، وغيابها يعني ما فيش تغيير)
  if (scrubbed.deviceState && typeof scrubbed.deviceState === 'object') {
    delete scrubbed.deviceState.lockAttempts;
    delete scrubbed.deviceState.profitAttempts;
    delete scrubbed.deviceState.inviteCodeLocal;
  }
  delete scrubbed.integrityHash;
  return JSON.stringify(withIntegrityLegacy(scrubbed), null, 2);
}

/**
 * E975 (عيب ٥): حماية نسخة داخلية واحدة لكل النسخ اللي بتفضل على الجهاز
 * (ما قبل التحديث/استرجاع/إنقاذ) — مجرّدة الأسرار دائماً، ومشفّرة بمفتاح
 * Keystore لو متاح. الاسترجاع على نفس الجهاز بيفكّها بـ
 * `unprotectInternalBackupJson` وبعدين يمر على مسار الاستيراد نفسه،
 * والدمج بيحفظ ترخيص/أقفال الجهاز الحالي لأن المجرّد ما فيهوش أسرار.
 * تصدير المالك اليدوي الشامل مش بيمر هنا أصلاً وبيبقى كاملاً حساساً.
 * لو المفتاح ضاع النسخة المشفّرة ما بتتفكش — نسخة الإنقاذ الحقيقية برّه
 * الجهاز هي تصدير المالك الشامل، وده موثّق في رسالة الإنقاذ.
 */
/** تجريد أسرار كائن نسخة داخلية وختمه — بلا تحويله لنص كامل */
export function scrubInternalBackupObject(data: any): any {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const scrubbed = scrubValue(data, collectSecretValues(data));
  if (scrubbed.deviceState && typeof scrubbed.deviceState === 'object') {
    delete scrubbed.deviceState.lockAttempts;
    delete scrubbed.deviceState.profitAttempts;
    delete scrubbed.deviceState.inviteCodeLocal;
  }
  delete scrubbed.integrityHash;
  return withIntegrityLegacy(scrubbed);
}

/**
 * E1029 (بند 12): حماية نسخة داخلية على أجزاء حقيقية — تجريد،
 * تسلسل أجزاء، وتشفير كل جزء بمفتاح الجهاز لو متاح. بلا مفتاح:
 * أجزاء مجرّدة صريحة بتحذير مسجل (نفس سياسة protectInternalBackupJson).
 */
export async function protectInternalBackupParts(data: any): Promise<string[]> {
  const scrubbed = scrubInternalBackupObject(data);
  const innerParts = stringifyJsonParts(scrubbed, JSON_PART_MAX_CHARS);
  const encrypted = await encryptTextPartsAtRest(innerParts).catch(() => null);
  if (encrypted) { clearEncryptionWarning(); return encrypted; }
  noteEncryptionUnavailable('internal-backup');
  return innerParts;
}

export async function protectInternalBackupJson(jsonStr: string): Promise<string> {
  const scrubbed = scrubInternalBackupJson(jsonStr);
  const encrypted = await encryptTextAtRest(scrubbed).catch(() => null);
  if (encrypted) { clearEncryptionWarning(); return encrypted; }
  // داخلي مجرّد الأسرار بيكمل بتحذير ثابت مسجل — مش صمت (U-24)
  noteEncryptionUnavailable('internal-backup');
  return scrubbed;
}

/** فك نسخة داخلية محمية — null لو مشفّرة ومفتاحها مش على الجهاز ده */
export async function unprotectInternalBackupJson(stored: string): Promise<string | null> {
  return readStoredText(stored);
}

const SECRET_FIELD_TEXT = /("(?:licenseCode|pendingLicenseCode|appLockPinHash|profitPassword|profitRecoveryHash|inviteCode|inviteCodeLocal|deviceKey|agri-device-key)"\s*:\s*")[^"]*(")/g;
const LICENSE_CODE_TEXT = /AGRI2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const PBKDF2_TEXT = /pbkdf2\$[^\s"',}]+/g;

/**
 * E975 (عيب ٥): خام تالف ما بيتكتبش كما هو في نسخة الإنقاذ. لو JSON سليم
 * الشكل بيتجرّد زي أي نسخة داخلية؛ ولو تالف فعلاً (مقطوع) بتتشال قيم
 * حقول الأسرار وأكواد التفعيل وتجزئات PBKDF2 من النص نفسه ويفضل باقي
 * الخام للتشخيص/الاسترجاع اليدوي. النسخة التالفة أصلاً ما بتتستوردش،
 * فالتجريد هنا ما بيضيّعش طريق استرجاع كان شغال.
 */
export function scrubCorruptRawText(raw: string): string {
  const text = String(raw ?? '');
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return scrubInternalBackupJson(text);
    }
    if (Array.isArray(parsed)) {
      return JSON.stringify(scrubValue(parsed, []), null, 2);
    }
  } catch { /* خام تالف: تنقيح نصي تحت */ }
  return text
    .replace(SECRET_FIELD_TEXT, '$1[محذوف من نسخة الإنقاذ]$2')
    .replace(LICENSE_CODE_TEXT, '[محذوف من نسخة الإنقاذ]')
    .replace(PBKDF2_TEXT, '[محذوف من نسخة الإنقاذ]');
}
