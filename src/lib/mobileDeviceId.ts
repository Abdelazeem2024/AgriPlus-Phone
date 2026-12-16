/**
 * معرّف جهاز ثابت لنسخة الهاتف — مكافئ getMachineId() في نسخة سطح المكتب
 * =========================================================================
 * على سطح المكتب: بصمة مبنية من (اسم الجهاز + المعالج + الذاكرة...).
 * على الهاتف: `Device.getId()` من Capacitor، وهو معرّف يتغيّر عند إعادة
 * تثبيت التطبيق من الصفر — وده كان بيضيّع الترخيص (E04).
 *
 * الحل: نحتفظ بنسخة من المعرّف في مكان لا يمسحه إعادة التثبيت:
 *   1) مجلد المستندات (Documents/agri-plus-device-id.txt) — يبقى بعد إعادة
 *      التثبيت على أندرويد.
 *   2) نسخة محلية سريعة في localStorage.
 * أول تشغيل: نولّد المعرّف من Device.getId ونكتبه في المكانين. أي تشغيل بعد
 * كده (حتى بعد إعادة التثبيت) يقرأ نفس المعرّف، فيبقى الترخيص صالحاً.
 */
import { Device } from '@capacitor/device';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { verifyCodeBindsToDevice } from './licenseCodeVerify';
import { keystoreAvailable, keystoreSign, keystoreVerify, appSignatureFingerprint } from './keystoreBridge';
import { sealDeviceState, verifyDeviceSeal } from './deviceSeal';

const FILE_NAME = 'agri-plus-device-id.txt';
const HISTORY_FILE = 'agri-plus-device-history.json';
const CACHE_KEY = 'agri-device-id';

/** نقطة واحدة لعمليات الجهاز والملفات — تسمح للاختبار بتشغيل نفس الدالة */
export const mobileDeviceIo = {
  getId: () => Device.getId(),
  /** AGP-249: مصدر بصمة تاني (معلومات العتاد) — API مختلف عن getId */
  getInfo: () => Device.getInfo(),
  readFile: (o: any) => Filesystem.readFile(o),
  writeFile: (o: any) => Filesystem.writeFile(o),
  deleteFile: (o: any) => Filesystem.deleteFile(o)
};

/** مفتاح توقيع الهوية — في Documents عشان يفضل بعد إعادة التثبيت (E04) */
const DEVICE_KEY_FILE = 'agri-plus-device-key.json';
const DEVICE_KEY_CACHE = 'agri-device-key';

/* ── AGP-187: ملف الهوية بقى موقّع بمفتاح الجهاز، والقبول اتوسّع مش اتضيّق
 *
 * العيب المقاس على r56: الملف والسجل نص عادي، فأي حد يحط فيهم هوية = اتبنّت،
 * ومفيش أي إشارة للمستخدم إن ده حصل.
 *
 * المحاولة الأولى (r59 المرفوضة) كانت: القبول = هوية العتاد أو mac مفتاحه هوية
 * العتاد. **وده كسر E04/E74**: `Device.getId()` بيتغيّر مع إعادة التثبيت، فمفتاح
 * العتاد بيتغيّر معاه، والملف اللي التطبيق نفسه كتبه بيبقى «مش موقّع» ⇒ هوية
 * جديدة ⇒ الترخيص يضيع. يعني الإصلاح اللي المفروض يحمي الترخيص هو اللي كسره.
 *
 * القاعدة الحالية (اللي بتعدّي E04/E74 وبتزيد عليهم):
 *   1. الملف بقى `{v:3, id, macs:[{k:'device',mac}]}`، والـmac = HMAC-SHA256 على
 *      الهوية بمفتاح **بيتولد عشوائي وبيعيش في `Documents`**
 *      (`agri-plus-device-key.json`) — مش هوية العتاد. المستندات بتفضل بعد
 *      إعادة التثبيت، فالتوقيع بيفضل بيتحقق بعد ما `Device.getId()` يتغيّر.
 *   2. القبول = هوية العتاد، **أو** توقيع بمفتاح الجهاز (بيعيش عبر إعادة
 *      التثبيت، وبيشتغل حتى لو السجل اتمسح)، **أو** الهوية مسجّلة في سجل الجهاز
 *      (سلوك E04/E74 الأصلي — ما ينفعش نضيّقه وإلا الترخيص بيضيع).
 *   3. أي حاجة تانية ⇒ الملف اتجاهل، والهوية = هوية العتاد، **ومعاها إشارة
 *      نزاهة ظاهرة** في الإعدادات (ده اللي r57 ما كانش بيعمله).
 *
 * حد معروف (بصراحة): حد يقدر يكتب الملفين (الهوية + السجل) على جهاز جديد
 * بيتقبل، لأن مفيش سر بيحتفظ بيه العتاد نفسه. قفل الحالة دي محتاج مفتاح في
 * Android Keystore — قرار مالك، مش حاجة ملفات JS تقدر تحلها.
 */
export const IDENTITY_FILE_VERSION = 2;
export const IDENTITY_SIGNAL_KEY = 'agri-identity-integrity';

export interface IdentityMacEntry { k: 'device' | 'license'; mac: string }
export interface IdentityFileShape { v: number; id: string; macs: IdentityMacEntry[]; sig?: string }

/**
 * E975 (عيب ١) + إعادة مراجعة A: شاهد ترحيل الهوية في **ذاكرة ما بعد
 * التحميل** بس، والكود ما بيتكتبش في أي تخزين إضافي. مصدره البيانات
 * الكاملة من قاعدة الهاتف المشفّرة/الاستيراد/الحفظ — وكمان مرآة قديمة
 * كاملة (قبل تجريد الأسرار) لما هي اللي تكسب التحميل (قاعدة فارغة/مرآة
 * أحدث/فشل تحميل القاعدة): الكود موجود أصلاً في تخزين التطبيق الخاص
 * وفي البيانات المحمّلة نفسها، وتجاهله كان بيسقّط هوية HMAC المتبنّاة
 * لهوية العتاد رغم وجود الكود. المرآة الجديدة المجرّدة بلا كود، فزرعها
 * زرع-فقط (`seedOnly`): غياب الكود منها مش دليل إلغاء تفعيل وما يمسحش
 * شاهداً مسجلاً من القاعدة.
 */
let memoryLicenseWitness: { code: string; machineId: string } | null = null;

/**
 * تسجيل شاهد الترخيص من بيانات محمّلة (قاعدة/مرآة قديمة كاملة/استيراد/حفظ).
 * `seedOnly` للمرآة: تزرع لو فيها كود، ولا تمسح أبداً لو مجرّدة.
 */
export function rememberLicenseWitness(license: any, seedOnly = false): void {
  const code = typeof license?.licenseCode === 'string' ? license.licenseCode.trim() : '';
  if (code) {
    // إعادة مراجعة A: كود باقٍ مع activated:false (حالة تعطيل من فحص
    // هوية سابق فاشل، الكود محفوظ للتشخيص) يزرع الشاهد ولا يمسحه —
    // وإلا العميل يفضل عالقاً في تجربة وإعادة إدخال الكود تتحسب نقلة.
    // إلغاء التفعيل الصريح بيمسح الكود نفسه من البيانات، فمش بيمر هنا.
    // الشاهد وحده ما بيفتحش حاجة: قبول الهوية لسه مشروط بتحقق توقيع
    // الكود وربطه بالهوية المتبنّاة.
    memoryLicenseWitness = {
      code,
      machineId: typeof license.machineId === 'string' ? normalizeId(license.machineId) : ''
    };
  } else if (!seedOnly && license && license.activated !== true) {
    // إلغاء تفعيل/حالة بلا كود من بيانات كاملة: الشاهد القديم ما يعيشش
    memoryLicenseWitness = null;
  }
  // غياب الكود مع activated (مرآة مجرّدة) ما بيمسحش شاهداً مسجلاً من القاعدة
}

/** للحراس/إعادة الضبط الصريحة */
export function clearLicenseWitness(): void {
  memoryLicenseWitness = null;
}

/** المفتاح اللي بيتحقق منه — كود الترخيص الساري (من ذاكرة ما بعد التحميل) */
export const identityBindingIo = {
  getLicenseCode: (): string | null => memoryLicenseWitness?.code || null,
  /** تحقق توقيع الكود مقابل الهوية — المصدر الوحيد لثقة «الترخيص ده للهوية دي» */
  verifyCodeBinding: async (code: string, machineId: string): Promise<{ ok: boolean; reason?: string }> => {
    return verifyCodeBindsToDevice(code, machineId);
  },
  /** معرّف الجهاز اللي الترخيص اتفعّل عليه (للترحيل من ملف قديم غير موقّع) */
  getActivatedMachineId: (): string | null => memoryLicenseWitness?.machineId || null
};

async function hmacHex(key: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(message));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * بصمة الهوية المتاحة على الجهاز ده.
 * **بصمة `device` بس** — مفتاحها هوية العتاد، ومش مكتوبة في أي ملف ولا مشتقة
 * من حاجة يقدر حد يحسبها (الكود الموقّع مفتاحه معروف لصاحبه).
 * (بصمة `license` اتشالت من القبول بعد ما المدقق أثبت إن مفتاحها نص عام.)
 */
/** مفتاح توقيع الهوية: عشوائي، بيتولد مرة واحدة، وعايش في المستندات */
async function getDeviceKey(create = true): Promise<string> {
  try {
    const cached = localStorage.getItem(DEVICE_KEY_CACHE);
    if (cached && /^[0-9A-F]{64}$/.test(cached)) return cached;
  } catch { /* ignore */ }
  try {
    const file = await mobileDeviceIo.readFile({ path: DEVICE_KEY_FILE, directory: Directory.Documents, encoding: Encoding.UTF8 });
    const text = typeof file.data === 'string' ? file.data : '';
    const key = String(JSON.parse(text)?.k || '');
    if (/^[0-9A-F]{64}$/.test(key)) {
      try { localStorage.setItem(DEVICE_KEY_CACHE, key); } catch { /* ignore */ }
      return key;
    }
  } catch { /* لسه ما اتولدش */ }
  // U-015: مسارات التحقق ما بتولّدش مفتاحاً صريحاً جديداً في Documents
  if (!create) return '';
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const key = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  try {
    await mobileDeviceIo.writeFile({
      path: DEVICE_KEY_FILE, data: JSON.stringify({ v: 1, k: key }),
      directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true
    });
  } catch { /* الكاش كفاية للجلسة */ }
  try { localStorage.setItem(DEVICE_KEY_CACHE, key); } catch { /* ignore */ }
  return key;
}

/**
 * بصمة الهوية بمفتاح الجهاز (اللي في المستندات). الوسيط الأول محفوظ للتوافق
 * مع النداءات القديمة، ومش مستخدم في المفتاح: مفتاح العتاد بيتغيّر مع إعادة
 * التثبيت، وده بالظبط اللي كسر E04.
 */
export async function computeIdentityMacs(_derivedId: string, id: string): Promise<IdentityMacEntry[]> {
  const key = await getDeviceKey();
  return [{ k: 'device', mac: await hmacHex('device:' + key, id) }];
}

/**
 * بيتحقق إن الهوية في الملف موقّعة بمفتاح موجود على الجهاز ده.
 *
 * AGP-187 (تدقيق مستقل — هجوم مقاس): مفتاح بصمة `license` نص عام
 * (`'license:' + licenseCode`)، فأي حد يقدر يحسبها بكود مزوّر ويكتبها في الملف
 * ⇒ الهوية المحقونة تتبنّى بلا إنذار. القاعدة:
 *   - بصمة `device` (مفتاحها هوية العتاد، مش مكتوبة في أي ملف) ⇒ كفاية لوحدها.
 *   - بصمة `license` ⇒ **ما تنفعش غير لو `verifyCodeBindsToDevice` عدّت**
 *     (الكود موقّع فعلاً وحمولته بتقول إنه للهوية دي).
 */
export async function verifyIdentityMacs(derivedId: string, id: string, macs: IdentityMacEntry[]): Promise<boolean> {
  if (!Array.isArray(macs) || !macs.length) return false;
  const deviceKey = await getDeviceKey(false).catch(() => '');
  if (deviceKey) {
    const expected = await hmacHex('device:' + deviceKey, id);
    if (macs.some(m => m && m.k === 'device' && String(m.mac) === expected)) return true;
  }
  // توافق مع ملفات v2 (كانت موقّعة بمفتاح هوية العتاد)
  if (derivedId) {
    const legacy = await hmacHex('device:' + derivedId, id);
    if (macs.some(m => m && m.k === 'device' && String(m.mac) === legacy)) return true;
  }
  // بصمة `license` ما بتقبلش: مفتاحها نص عام معروف لصاحب الكود.
  return false;
}

/** إشارة نزاهة للعرض في الإعدادات (بتتمسح لما الملف يتبنى من جديد موقّع) */
export function getIdentityIntegritySignal(): { untrusted: boolean; message: string } | null {
  try {
    const raw = localStorage.getItem(IDENTITY_SIGNAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.untrusted) return null;
    return { untrusted: true, message: String(parsed.message || 'ملف هوية الجهاز مش موقّع/متعدّل — الهوية المعتمدة هي هوية العتاد.') };
  } catch { return null; }
}

function setIdentityIntegritySignal(untrusted: boolean, message = ''): void {
  try {
    if (untrusted) localStorage.setItem(IDENTITY_SIGNAL_KEY, JSON.stringify({ untrusted: true, message, at: new Date().toISOString() }));
    else localStorage.removeItem(IDENTITY_SIGNAL_KEY);
  } catch { /* ignore */ }
}

function parseIdentityFile(text: string): IdentityFileShape | null {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && typeof parsed.id === 'string') {
      return {
        v: Number(parsed.v) || 0,
        id: normalizeId(parsed.id),
        macs: Array.isArray(parsed.macs)
          ? parsed.macs.filter((m: any) => m && (m.k === 'device' || m.k === 'license') && typeof m.mac === 'string')
          : [],
        sig: typeof parsed.sig === 'string' ? parsed.sig : undefined
      };
    }
  } catch { /* ملف قديم: نص عادي فيه الهوية بس */ }
  return null;
}

function normalizeId(raw: string): string {
  return raw.trim().toUpperCase().slice(0, 32);
}

/** معرّف صالح = 32 حرف hex — أي قيمة تانية مش هوية (E74) */
function isValidId(id: string): boolean {
  return /^[0-9A-F]{32}$/.test(id);
}

async function hashOf(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').substring(0, 32).toUpperCase();
}

/** سجل المعرّفات المقبولة على هذا الجهاز (آخر 3) — في المستندات */
/**
 * سجل المعرّفات **الموثوق** على هذا الجهاز.
 *
 * AGP-187 (v3): السجل نفسه بقى موقّع بمفتاح الجهاز (اللي في Documents). السجل
 * غير الموقّع (نص عادي أو مكتوب بإيد) مش مصدر ثقة ⇒ بيرجع فاضي، وصاحبه بيتعامل
 * كأنه مالوش سجل. ده اللي بيفرّق بين إعادة تثبيت حقيقية (التطبيق كتب السجل
 * ووقّعه) وحقن ملفات بإيد.
 */
async function readHistory(): Promise<string[]> {
  const st = await readHistoryState();
  return st.trusted;
}

/** السجل: المعرّفات الموثوقة + هل فيه سجل غير موثوق (للإشارة) */
async function readHistoryState(): Promise<{ trusted: string[]; untrusted: boolean }> {
  let text = '';
  try {
    const file = await mobileDeviceIo.readFile({ path: HISTORY_FILE, directory: Directory.Documents, encoding: Encoding.UTF8 });
    text = typeof file.data === 'string' ? file.data : '';
  } catch {
    return { trusted: [], untrusted: false }; // مفيش سجل: أول تشغيل
  }
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { return { trusted: [], untrusted: true }; }
  if (Array.isArray(parsed)) {
    // سجل قديم (r57 وما قبلها) غير موقّع: مش موثوق. الترقية بتحصل من مسار
    // هوية العتاد (الهوية = المشتقة) وبعدها السجل بيتكتب موقّع.
    const ids = parsed.map(normalizeId).filter(isValidId).slice(-3);
    return { trusted: [], untrusted: ids.length > 0 };
  }
  const ids = Array.isArray(parsed?.ids) ? parsed.ids.map(normalizeId).filter(isValidId).slice(-3) : [];
  const mac = String(parsed?.mac || '');
  if (!ids.length) return { trusted: [], untrusted: false };
  // U-015: سجل مختوم بمفتاح Keystore — التحقق على الجهاز ده بس، والنسخ
  // لجهاز تاني بيكسره. ختم بايظ = سجل غير موثوق.
  if (typeof parsed?.sig === 'string' && parsed.sig) {
    const ok = await verifyDeviceSeal('device-history', { ids }, parsed.sig);
    return ok ? { trusted: ids, untrusted: false } : { trusted: [], untrusted: true };
  }
  // سجل HMAC بس (مفتاحه ملف في Documents قابل للنسخ): على جهاز فيه
  // Keystore ده downgrade/نسخ ⇒ ما بيكفيش لوحده. E975 (عيب ١): ترحيل
  // عميل قائم بيحصل بشاهد مستقل — كود ترخيص موقّع مربوط بواحدة من
  // هويات السجل (من ذاكرة ما بعد تحميل القاعدة، مش المرآة المجرّدة) أو
  // علامة تبنّي Keystore على العتاد ده — وبعدها السجل بيتعاد ختمه
  // بـKeystore فوراً. بلا شاهد يفضل غير موثوق، وبلا Keystore
  // (سطح مكتب/ويب) بيبقى سلوك التوافق زي ما هو.
  if (!mac) return { trusted: [], untrusted: true };
  let hmacOk = false;
  try {
    const key = await getDeviceKey(false);
    if (key) {
      const expected = await hmacHex('history:' + key, ids.join('|'));
      hmacOk = mac === expected;
    }
  } catch { /* مفتاح مش متاح */ }
  if (!hmacOk) return { trusted: [], untrusted: true };
  if (!(await keystoreAvailable().catch(() => false))) {
    return { trusted: ids, untrusted: false };
  }
  let witnessed = false;
  const code = identityBindingIo.getLicenseCode();
  if (code) {
    for (const id of ids) {
      const bound = await identityBindingIo.verifyCodeBinding(code, id).catch(() => ({ ok: false }));
      if (bound.ok) { witnessed = true; break; }
    }
  }
  if (!witnessed) {
    for (const id of ids) {
      if (await isAdoptedOnThisHardware(id).catch(() => false)) { witnessed = true; break; }
    }
  }
  if (!witnessed) return { trusted: [], untrusted: true };
  // ترحيل مُثبت بشاهد: إعادة ختم السجل بمفتاح Keystore (مش غسيل — الشاهد
  // كود موقّع/تبنّي على العتاد، مش الملف نفسه)
  try { await writeHistory(ids); } catch { /* القراءة الجاية بتعيد المحاولة */ }
  return { trusted: ids, untrusted: false };
}

async function writeHistory(list: string[]): Promise<void> {
  const ids = [...new Set(list.map(normalizeId).filter(isValidId))].slice(-3);
  try {
    const key = await getDeviceKey();
    const mac = await hmacHex('history:' + key, ids.join('|'));
    const sig = await sealDeviceState('device-history', { ids }).catch(() => null);
    await mobileDeviceIo.writeFile({
      path: HISTORY_FILE, data: JSON.stringify(sig ? { v: 2, ids, mac, sig } : { v: 1, ids, mac }),
      directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true
    });
  } catch { /* النسخة المحلية كافية */ }
}

/**
 * المعرّف المخزَّن بيتقبل لو:
 *   ١) هو هوية العتاد الحالية (`hashOf(Device.getId())`)، أو
 *   ٢) **مسجّل في سجل موقّع بمفتاح الجهاز** (السجل اللي التطبيق نفسه كتبه) —
 *      ده اللي بيعدّي E04/E74 (إعادة التثبيت بتغيّر هوية العتاد، والسجل الموقّع
 *      بيفضل) وبيرفض في نفس الوقت حقن ملفات مكتوبة بإيد (سجل غير موقّع = مالوش سجل).
 * أي حاجة تانية ⇒ الملف اتجاهل، الهوية = هوية العتاد، ومعاها إشارة نزاهة.
 *
 * **مفيش إصلاح تلقائي للملف المرفوض**: الملف المحقون ما بيتعاد توقيعهوش بمفتاح
 * الجهاز (ده كان غسيل هوية: يتعاد توقيعه مرة واحدة، وبعدها يبقى شكله سليم للأبد).
 */
/** هل آخر قراءة رفضت ملف هوية موجود؟ (يعني مش أول تشغيل) */
let lastIdentityRejected = false;

async function readStoredId(derivedId?: string): Promise<string | null> {
  lastIdentityRejected = false;
  const derived = derivedId || '';
  const history = await readHistoryState();
  const registered = (id: string) => !!id && isValidId(id) && history.trusted.includes(id);

  // ١) الكاش المحلي — نسخة سريعة غير موقّعة، فبنتحقق منها بنفس القواعد
  try {
    const local = localStorage.getItem(CACHE_KEY);
    if (local) {
      const id = normalizeId(local);
      if (id === derived || registered(id)) return id;
    }
  } catch { /* ignore */ }

  // ٢) ملف الهوية — موقّع (v2/v3) أو ملف قديم نص عادي
  let raw: string | null = null;
  try {
    const file = await mobileDeviceIo.readFile({ path: FILE_NAME, directory: Directory.Documents, encoding: Encoding.UTF8 });
    raw = typeof file.data === 'string' ? file.data : '';
  } catch { raw = null; }

  if (raw == null) {
    // مفيش ملف هوية. سجل موجود ومش موثوق = حقن جزئي ⇒ إشارة.
    if (history.untrusted) {
      setIdentityIntegritySignal(true,
        'سجل هوية موجود بلا ملف هوية ومش موقّع بمفتاح الجهاز — الهوية المعتمدة هي هوية العتاد.');
    }
    return null;
  }

  const parsed = parseIdentityFile(raw);
  const id = parsed ? parsed.id : normalizeId(raw);
  const macs = parsed ? parsed.macs : [];

  if (!isValidId(id)) {
    setIdentityIntegritySignal(true,
      'ملف هوية الجهاز فيه قيمة غير صالحة — اتجاهل، والهوية المعتمدة هي هوية العتاد.');
    lastIdentityRejected = true;
    return null;
  }

  if (id === derived) {
    // هوية العتاد نفسها: قبول، وترقية الملفين للشكل الموقّع (مش غسيل — الهوية
    // هي هوية الجهاز، مش حاجة اتاخدت من ملف).
    setIdentityIntegritySignal(false);
    try { localStorage.setItem(CACHE_KEY, id); } catch { /* ignore */ }
    try { await storeId(id, derived); } catch { /* الملف مش حرج للفتح */ }
    return id;
  }

  // الملف موقّع بمفتاح الجهاز (اللي في Documents): المفتاح موجود على الجهاز ده،
  // فالتوقيع بيشهد إن التطبيق هو اللي كتب الملف. ده مسار الإنقاذ لما ملف السجل
  // يضيع والهوية تفضل — من غير ما نرجع هوية جديدة ونضيّع الترخيص.
  // (نسخ مجلد Documents كله بيتقبل هنا، وده مقصود: المنع بيحصل عند بوابة
  // الترخيص — الكود الموقّع لازم يكون لهوية العتاد نفسه وإلا يبقى تبنّي بنقلة.)
  // U-015: ختم Keystore سليم = الهوية اتكتبت على الجهاز ده بتطبيق موقّع
  // بنفس الشهادة — ده أقوى قبول وبيعدّي حتى لو السجل ضاع.
  if (parsed?.sig && await verifyDeviceSeal('device-identity', { id }, parsed.sig)) {
    setIdentityIntegritySignal(false);
    try { localStorage.setItem(CACHE_KEY, id); } catch { /* ignore */ }
    return id;
  }
  if (await verifyIdentityMacs(derived, id, macs)) {
    // HMAC بمفتاح ملف في Documents: المفتاح نفسه قابل للنسخ، فعلى جهاز
    // فيه Keystore ما بيكفيش لوحده — لازم شاهد مستقل: كود ترخيص موقّع
    // للهوية دي، أو علامة تبنّي Keystore على العتاد ده. بلا Keystore
    // (سطح مكتب/ويب) بيبقى قبول التوافق. القبول هنا بيعيد ختم الملف.
    const ks = await keystoreAvailable().catch(() => false);
    let witnessed = !ks;
    if (!witnessed) {
      const code = identityBindingIo.getLicenseCode();
      if (code) {
        const bound = await identityBindingIo.verifyCodeBinding(code, id).catch(() => ({ ok: false }));
        witnessed = !!bound.ok;
      }
      if (!witnessed) witnessed = await isAdoptedOnThisHardware(id).catch(() => false);
    }
    if (witnessed) {
      setIdentityIntegritySignal(false);
      try { localStorage.setItem(CACHE_KEY, id); } catch { /* ignore */ }
      try { await storeId(id, derived); } catch { /* إعادة ختم ترحيلية */ }
      return id;
    }
  }

  if (registered(id)) {
    // السجل الموقّع بيشهد للهوية دي (إعادة تثبيت/استعادة على نفس التليفون).
    setIdentityIntegritySignal(false);
    try { localStorage.setItem(CACHE_KEY, id); } catch { /* ignore */ }
    // لو الملف نفسه مش موقّع بالشكل الحالي، بنكتبه موقّع — الهوية موثوقة من
    // السجل، مش من الملف.
    if (!(await verifyIdentityMacs(derived, id, macs))) {
      try { await storeId(id, derived); } catch { /* ignore */ }
    }
    return id;
  }

  // مرفوض: الملف مش هو هوية العتاد، ومش في سجل موثوق. **ما بنصلحش الملف.**
  setIdentityIntegritySignal(true,
    'ملف هوية الجهاز مش مطابق لهوية العتاد ومش في سجل موثوق (السجل غير موقّع أو مش فيه الهوية) — اتجاهل، والهوية المعتمدة هي هوية العتاد.');
  lastIdentityRejected = true;
  return null;
}

/** U-015: بعد الختم بـKeystore، مفتاح HMAC الصريح في Documents مالوش لازمة وبيتشال */
async function dropPlainDeviceKey(): Promise<void> {
  try { localStorage.removeItem(DEVICE_KEY_CACHE); } catch { /* ignore */ }
  try {
    await mobileDeviceIo.deleteFile({ path: DEVICE_KEY_FILE, directory: Directory.Documents });
  } catch { /* مش موجود أصلاً */ }
}

async function storeId(id: string, derivedId?: string): Promise<void> {
  try { localStorage.setItem(CACHE_KEY, id); } catch { /* ignore */ }
  const history = await readHistory();
  if (!history.includes(id)) await writeHistory([...history, id]);
  const derived = derivedId || await hashOf((await mobileDeviceIo.getId()).identifier);
  const macs = await computeIdentityMacs(derived, id);
  // U-015: ملف الهوية مختوم بمفتاح Keystore مربوط بشهادة توقيع التطبيق —
  // نسخ Documents كله (هوية+سجل+مفتاح HMAC) لجهاز تاني ما بيعدّيش.
  const sig = await sealDeviceState('device-identity', { id }).catch(() => null);
  try {
    await mobileDeviceIo.writeFile({
      path: FILE_NAME,
      data: JSON.stringify(sig ? { v: 3, id, macs, sig } : { v: IDENTITY_FILE_VERSION, id, macs }),
      directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true
    });
  } catch { /* النسخة المحلية كافية لهذه الجلسة */ }
  if (sig) await dropPlainDeviceKey();
}

/**
 * هوية العتاد المشتقة (بلا أي اعتماد على الملفات). بتفرّق بين «نفس الجهاز»
 * و«جهاز تاني» في حساب نقلات الترخيص (AGP-186).
 */
/* ── AGP-249: علامة التبنّي موقّعة بمفتاح Android Keystore (مش بيتصدّر) ──────
 * في v5 كانت العلامة موقّعة بمفتاح محسوب في JS (هوية العتاد) — واللي بيشغّل كود
 * جوه التطبيق يقدر يحسبه ويوقّع علامة مزوّرة. هنا التوقيع بيتعمل بمفتاح جوه
 * Keystore الجهاز نفسه، ما بيتصدّرش أبدًا، فعلامة منسوخة على جهاز تاني بتفشل.
 *
 * وبنربط العلامة بـ**٣ بصمات مستقلة** من ٣ مصادر مختلفة (مش API واحد):
 *   a) معرّف التطبيق/الجهاز (Device.getId)
 *   b) معلومات العتاد (Device.getInfo: الشركة/الموديل/النظام)
 *   c) بيئة العرض والمعالج (screen + hardwareConcurrency + المنطقة الزمنية)
 *
 * الحد الصادق: ده بيرفع الصعوبة، مش إغلاق تام. الإغلاق التام محتاج سيرفر يعدّ
 * الأجهزة، وقرار المالك كان: حل مجاني.
 */
const ADOPTION_FILE = 'agri-plus-device-adoption.json';
export interface AdoptionEntry { id: string; fps: string[] }

/** ٣ بصمات من ٣ مصادر مختلفة + البصمة القديمة للتوافق */
export async function getHardwareFingerprints(): Promise<string[]> {
  const out: string[] = [];
  let rawId = '';
  try {
    const info = await mobileDeviceIo.getId();
    rawId = String(info?.identifier || '');
    if (rawId) {
      out.push('a:' + await hashOf('a:' + rawId));
      // v5 legacy: كان المفتاح = hashOf(identifier) — بنقبله للتوافق
      out.push('L:' + await hashOf(rawId));
    }
  } catch { /* مفيش معرّف */ }
  try {
    const info: any = await (mobileDeviceIo as any).getInfo?.();
    if (info) {
      const part = [info.manufacturer, info.model, info.platform, info.operatingSystem].join('|');
      if (part.replace(/\|/g, '')) out.push('b:' + await hashOf('b:' + part));
    }
  } catch { /* مفيش معلومات عتاد */ }
  try {
    const g: any = globalThis;
    const scr = g?.screen ? `${g.screen.width}x${g.screen.height}x${g.screen.devicePixelRatio}` : '';
    if (scr) {
      const hc = String(g?.navigator?.hardwareConcurrency ?? '');
      let tz = '';
      try { tz = String(g.Intl?.DateTimeFormat?.().resolvedOptions?.().timeZone ?? ''); } catch { /* ignore */ }
      out.push('c:' + await hashOf('c:' + scr + '|' + hc + '|' + tz));
    }
  } catch { /* مفيش بيئة عرض */ }
  return out;
}

interface AdoptionFileShape { mode: 'keystore' | 'hmac'; entries: AdoptionEntry[]; mac: string; sig?: string }

function adoptionPayload(entries: AdoptionEntry[], cert = ''): string {
  const base: any = { v: 2, entries: entries.map(e => ({ id: e.id, fps: [...e.fps].sort() })) };
  // U-015: ربط العلامة بشهادة توقيع التطبيق — علامة من نسخة موقّعة بشهادة
  // تانية ما تتقبلش حتى لو اتولّد مفتاح Keystore جديد على نفس الجهاز
  if (cert) base.cert = cert;
  return JSON.stringify(base);
}

async function readAdoptions(): Promise<AdoptionEntry[]> {
  let text = '';
  try {
    const file = await mobileDeviceIo.readFile({ path: ADOPTION_FILE, directory: Directory.Documents, encoding: Encoding.UTF8 });
    text = typeof file.data === 'string' ? file.data : '';
  } catch { return []; }
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { return []; }
  if (!parsed || typeof parsed !== 'object') return [];

  // توافق مع v4/v5: {v:1, entries:[{id,hwid}], mac}
  let entries: AdoptionEntry[] = [];
  if (Array.isArray(parsed.entries)) {
    entries = parsed.entries.map((e: any) => {
      if (Array.isArray(e?.fps)) {
        return { id: normalizeId(String(e?.id || '')), fps: e.fps.map((f: any) => String(f)).filter(Boolean) };
      }
      const hw = normalizeId(String(e?.hwid || ''));
      return { id: normalizeId(String(e?.id || '')), fps: hw ? ['L:' + hw] : [] };
    }).filter((e: AdoptionEntry) => isValidId(e.id) && e.fps.length).slice(-10);
  }
  if (!entries.length) return [];

  const payload = adoptionPayload(entries);

  // ١) توقيع Keystore: بيتحقق بس على الجهاز اللي فيه نفس المفتاح
  if (parsed.mode === 'keystore' && typeof parsed.sig === 'string' && parsed.sig) {
    const cert = await appSignatureFingerprint().catch(() => '');
    if (cert && await keystoreVerify(adoptionPayload(entries, cert), parsed.sig)) return entries;
    return (await keystoreVerify(payload, parsed.sig)) ? entries : [];
  }

  // ٢) توافق HMAC (v4/v5): مفتاح هوية العتاد — أضعف.
  // AGP-249: على جهاز فيه Keystore، العلامة **لازم** تكون موقّعة بالمفتاح. لو
  // لقينا علامة HMAC على جهاز فيه Keystore، يبقى دي علامة اتعملت بره الجهاز أو
  // اتعمل لها downgrade ⇒ مرفوضة.
  if (await keystoreAvailable().catch(() => false)) return [];

  try {
    const key = await getHardwareDerivedId();
    const legacyPayload = entries.map(e => e.id + ':' + e.fps.map(f => f.replace(/^L:/, '')).join(',')).join('|');
    const expected = await hmacHex('adopt:' + key, legacyPayload);
    return String(parsed.mac || '') === expected ? entries : [];
  } catch { return []; }
}

/** الهوية دي اتتبنّت بكود حقيقي على **العتاد ده**؟ */
export async function isAdoptedOnThisHardware(id: string): Promise<boolean> {
  const target = normalizeId(id);
  if (!isValidId(target)) return false;
  const fps = await getHardwareFingerprints();
  if (!fps.length) return false;
  const entries = await readAdoptions();
  // U-015: بصمات الموديل/الشاشة/المنطقة الزمنية (b:/c:) ضعيفة ومتشابهة
  // بين أجهزة كتير — ما بتكفيش لوحدها. لازم بصمة معرّف الجهاز القوية
  // (a:/L:) تطابق، والباقي إشارة مساعدة بس.
  const strong = fps.filter(f => f.startsWith('a:') || f.startsWith('L:'));
  if (!strong.length) return false;
  return entries.some(e => e.id === target && e.fps.some(f => strong.includes(f)));
}

/** بتتسجّل بعد تبنّي ناجح بكود موقّع — مربوطة ببصمات العتاد الحالية */
export async function recordAdoptionOnHardware(id: string): Promise<void> {
  const target = normalizeId(id);
  if (!isValidId(target)) return;
  const fps = await getHardwareFingerprints();
  if (!fps.length) return;
  const existing = await readAdoptions();
  const entries = [...existing.filter(e => e.id !== target), { id: target, fps }].slice(-10);
  const cert = await appSignatureFingerprint().catch(() => '');
  const payload = adoptionPayload(entries, cert);
  const sig = await keystoreSign(payload).catch(() => null);
  try {
    if (sig) {
      await mobileDeviceIo.writeFile({
        path: ADOPTION_FILE,
        data: JSON.stringify({ v: 2, mode: 'keystore', entries, sig }),
        directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true
      });
      return;
    }
    // مفيش Keystore (سطح مكتب/ويب): توافق HMAC بمفتاح هوية العتاد
    const key = await getHardwareDerivedId();
    const legacyPayload = entries.map(e => e.id + ':' + e.fps.map(f => f.replace(/^L:/, '')).join(',')).join('|');
    const mac = await hmacHex('adopt:' + key, legacyPayload);
    await mobileDeviceIo.writeFile({
      path: ADOPTION_FILE,
      data: JSON.stringify({ v: 2, mode: 'hmac', entries, mac }),
      directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true
    });
  } catch { /* العلامة مش حرجة للفتح */ }
}

/** هل العلامة محمية بمفتاح Keystore على الجهاز ده؟ (للتقرير والتشخيص) */
export async function adoptionProtectedByKeystore(): Promise<boolean> {
  try { return await keystoreAvailable(); } catch { return false; }
}

/** هل المنصة بتوفّر معرّف عتاد فعلاً؟ (لو لأ، مفيش ربط بالعتاد نقدر نتحقق منه) */
export async function hasHardwareIdentifier(): Promise<boolean> {
  try {
    const info = await mobileDeviceIo.getId();
    return !!String(info?.identifier || '').trim();
  } catch { return false; }
}

export async function getHardwareDerivedId(): Promise<string> {
  const info = await mobileDeviceIo.getId();
  return hashOf(info.identifier);
}

/** سجل الهويات اللي اتسجلت على الجهاز ده (ملف المستندات) */
export async function getIdentityHistory(): Promise<string[]> {
  return readHistory();
}

export async function getMobileDeviceId(): Promise<string> {
  const info = await mobileDeviceIo.getId();
  const derivedId = await hashOf(info.identifier);

  const stored = await readStoredId(derivedId);
  if (stored) return stored;

  // ملف هوية موجود واترفض: **ما بنكتبش فوقه**. الكتابة فوقه بتصلّح الملف
  // بصمت وتمسح أثر التعديل (غسيل الهوية). بنرجع هوية العتاد وبنسيب الملف
  // والإشارة زي ما هما.
  if (lastIdentityRejected) return derivedId;

  // نُمرّر المعرّف الخام عبر نفس تحويل SHA-256 المستخدَم على سطح المكتب،
  // حتى يكون الشكل النهائي (32 حرفاً hex) متطابقاً تماماً بين المنصتين
  await storeId(derivedId, derivedId);
  return derivedId;
}

/**
 * هل فيه هوية محفوظة على الجهاز قبل كده؟
 * بنستخدمها في مسار الاسترجاع: التبنّي مسموح بس لو الجهاز مفيهوش هوية
 * (تثبيت جديد/إعادة تثبيت)، مش على جهاز شغّال عنده هوية.
 */
export async function hasStoredMobileIdentity(): Promise<boolean> {
  try {
    if (localStorage.getItem(CACHE_KEY)) return true;
  } catch { /* ignore */ }
  const history = await readHistory();
  return history.length > 0;
}

/** يثبّت هوية مسترجَعة من كود سليم (إعادة تثبيت) — نفس مسار التخزين العادي */
export async function adoptMobileDeviceId(id: string): Promise<void> {
  const normalized = normalizeId(id);
  if (!isValidId(normalized)) throw new Error('هوية غير صالحة');
  await storeId(normalized);
  // العلامة الموقّعة: الهوية دي اتقبلت بكود حقيقي على العتاد ده
  await recordAdoptionOnHardware(normalized);
}
