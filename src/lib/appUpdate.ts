/**
 * بوابة التحديث التلقائي — بيان موقّع Ed25519، وكل حاجة فيها fail-closed.
 *
 * القاعدة: مفيش تنزيل ومفيش تثبيت لأي ملف مش موثّق. أي شك ⇒ ممنوع.
 * البوابة بتتحقق من:
 *   ١) المفتاح العام نفسه موجود في التطبيق (ملف إعداد واحد يكتبه أداة المالك).
 *   ٢) التوقيع على **الحمولة القانونية** للبيان (ترتيب حقول ثابت، مش JSON عشوائي).
 *   ٣) المنتج والمنصة (بيان نسخة الكمبيوتر مايتنفذش على الهاتف).
 *   ٤) الإصدار: رقم أكبر من الحالي فقط (منع الرجوع لإصدار أقدم).
 *   ٥) الصلاحية: البيان ليه `expiresAt` ومابيعديش.
 *   ٦) الرابط: https، ومن نفس أصل ملف البيان بالظبط (مفيش تنزيل من دومين تاني).
 *   ٧) الحجم والبصمة: أرقام صالحة، والبصمة ٦٤ حرف hex.
 * والتحقق من البصمة الفعلية للملف بيحصل بعد التنزيل وقبل التثبيت، والجافا بتعيد
 * التحقق تاني قبل ما تفتح جلسة التثبيت.
 *
 * التثبيت نفسه بموافقة المستخدم على شاشة النظام (PackageInstaller) — أندرويد
 * مايسمحش بتثبيت صامت من غير متجر، ومفيش وعد بغير كده في أي رسالة.
 */
import { verifyAsync } from '@noble/ed25519';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Sha256 } from './sha256';
import { sealDeviceState, verifyDeviceSeal } from './deviceSeal';
import { noteTrustedTimeFloor } from './trialAnchor';
import { version as appVersion } from '../../package.json';

export const APP_VERSION = String(appVersion);

/**
 * رقم الإصدار الحالي بنفس صيغة أندرويد في `android/app/build.gradle`:
 * major×1000000 + minor×10000 + patch×10. الحارس e135 بيتأكد إن الاتنين متطابقين،
 * عشان مقارنة «البيان أحدث من الحالي» ما تبقاش على صيغة تانية.
 */
export function currentVersionCode(): number {
  const parts = APP_VERSION.split('.').map(Number);
  return (parts[0] || 0) * 1000000 + (parts[1] || 0) * 10000 + (parts[2] || 0) * 10;
}

export const UPDATE_PRODUCT = 'agri-plus';
export const UPDATE_PLATFORM = 'android';
/** ملف المفتاح العام المستقل للتحديثات — ليس مفتاح الترخيص ولا شهادة APK */
export const UPDATE_PUBKEY_PATH = 'update-pubkey.txt';
/** مكان ملف البيان على السيرفر */
// GitHub Pages لمستودع التحديثات: المضيف بحروف صغيرة، ومسار المستودع بحروفه
// الأصلية **وبالشرطة في آخره** زي اسم المستودع بالظبط، وتحته مجلد android/.
export const UPDATE_MANIFEST_URL = 'https://abdelazeem2024.github.io/Agri-plus-updates-/android/latest.json';
/**
 * U-081: بيان خصوصية صريح لقرار المالك — بيتعرض في الإعدادات جنب زر التحديث.
 * الطلب نفسه بلا أي معرّف (credentials omit، بلا referrer، بلا query)، لكن
 * أي اتصال بـGitHub بيكشف له بطبيعة الشبكة عنوان IP وUser-Agent بتاع
 * WebView وتوقيت الطلب. تقليل الفحوص (يومي + فاصل أدنى + backoff) بيقلل
 * البصمة، وإيقاف الفحص التلقائي من الإعدادات بيوقفها خالص واليدوي يفضل.
 */
export const AUTO_UPDATE_CHECK_KEY = 'agri-update-auto-check';
export function autoUpdateCheckEnabled(): boolean {
  try { return localStorage.getItem(AUTO_UPDATE_CHECK_KEY) !== 'off'; } catch { return true; }
}
export function setAutoUpdateCheckEnabled(enabled: boolean): void {
  try { localStorage.setItem(AUTO_UPDATE_CHECK_KEY, enabled ? 'on' : 'off'); } catch { /* ignore */ }
}
/** U-081: فاصل أدنى بين أي محاولتين تلقائيتين — رجوع الاتصال المتكرر ما يبقاش بصمة */
export const MIN_AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** اسم الملف المؤقت للتنزيل داخل مساحة التطبيق الخاصة (مفيش صلاحية تخزين عامة) */
const APK_FILE = 'agri-update.apk';

export interface UpdateManifest {
  product: string;
  platform: string;
  version: string;
  versionCode: number;
  publishedAt: string;
  expiresAt: string;
  url: string;
  size: number;
  sha256: string;
  signature: string;
}

export interface GateOk { ok: true; manifest: UpdateManifest }
export interface GateFail { ok: false; reason: string; code?: 'not-newer' }
export type GateResult = GateOk | GateFail;

/** ترتيب الحقول ثابت ومعلن: التوقيع بيتحسب على النص ده بالحرف */
export function canonicalPayload(m: Omit<UpdateManifest, 'signature'>): string {
  return [
    m.product, m.platform, m.version, String(m.versionCode),
    m.publishedAt, m.expiresAt, m.url, String(m.size), m.sha256
  ].join('\n');
}

const HEX64 = /^[0-9a-f]{64}$/i;

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.trim();
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function isValidPublicKey(pub: string | null | undefined): boolean {
  return !!pub && HEX64.test(pub.trim());
}

/** أصل الرابط: البروتوكول + الدومين + البورت — بدون مسار */
function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return null;
    return u.origin;
  } catch { return null; }
}

/**
 * البوابة: كل الفحوص اللي مالهاش علاقة بالشبكة، عشان تتقاس في حارس.
 */
/* ── AGP-184: حدود التحقق من البيان + حماية من إعادة التشغيل ────────────
 * العيب المقاس على r56: البوابة كانت بتتحقق من التوقيع والأصل والصلاحية بس:
 *  - `publishedAt` ما كانش بيتفحص أصلاً (بيان بلا تاريخ نشر أو بتاريخ ٢٠٩٩ مقبول).
 *  - مفيش ترتيب بين النشر والانتهاء، ومفيش سقف لنافذة الصلاحية (بيان صالح ١٠ سنين
 *    = إعادة تشغيل مفتوحة للأبد).
 *  - مفيش أي ربط بين `version` و`versionCode` (بيان بيقول 1.7.50 برقم 9999999).
 *  - الحجم بلا حدود (بيان بـ٨ جيجا مقبول، وبيان بـ١٠ بايت مقبول).
 *  - **إعادة التشغيل**: بيان موقّع قديم (أعلى من المثبَّت) كان بيتقبل عادي، يعني
 *    اللي مسك بيان إصدار قديم يقدر ينزّل نسخة أقدم فيها ثغرة معروفة.
 *    الحل: أرضية دائمة = أعلى `versionCode` موقّع شفناه، وأي بيان أقل منها مرفوض.
 */
export const MANIFEST_MAX_BYTES = 64 * 1024;
export const MANIFEST_FETCH_TIMEOUT_MS = 15000;
/** أقصى نافذة صلاحية لبيان تحديث */
export const MAX_MANIFEST_VALIDITY_DAYS = 400;
/** تسامح في تاريخ النشر (فارق ساعات بين ناشر وجهاز) — مش رخصة لتواريخ ٢٠٩٩ */
export const PUBLISHED_SKEW_MS = 30 * 24 * 60 * 60 * 1000;
export const MIN_APK_BYTES = 1024;
export const MAX_APK_BYTES = 200 * 1024 * 1024;
/** أرضية إعادة التشغيل: أعلى إصدار موقّع اتشاف على الجهاز */
export const HIGHEST_SEEN_KEY = 'agri-update-highest-seen';

/** سياسة قراءة البيان — الحارس بيقصّرها عشان يقيس المهلة بدل ما يستنى */
export const manifestPolicy = { timeoutMs: MANIFEST_FETCH_TIMEOUT_MS, maxBytes: MANIFEST_MAX_BYTES };

/** نفس صيغة رقم الإصدار في أندرويد: major×1000000 + minor×10000 + patch×10 */
export function versionCodeOf(version: string): number | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version || '').trim());
  if (!m) return null;
  return Number(m[1]) * 1000000 + Number(m[2]) * 10000 + Number(m[3]) * 10;
}

/** أعلى إصدار موقّع اتشاف (أرضية إعادة التشغيل) — أو null لو مفيش */
export function highestSeenVersionCode(): number | null {
  let floor: number | null = null;
  try {
    const raw = localStorage.getItem(HIGHEST_SEEN_KEY);
    const n = Number(raw);
    if (raw != null && Number.isFinite(n) && n > 0) floor = n;
  } catch { /* التخزين مقفول */ }
  const last = lastKnownManifest();
  if (last && Number.isFinite(last.versionCode) && (floor === null || last.versionCode > floor)) {
    floor = last.versionCode;
  }
  return floor;
}

/** بيسجّل الأرضية — بتزيد بس، عمرها ما تنزل */
export function recordHighestSeen(versionCode: number): void {
  const v = Number(versionCode);
  if (!Number.isFinite(v) || v <= 0) return;
  try {
    const current = Number(localStorage.getItem(HIGHEST_SEEN_KEY));
    if (Number.isFinite(current) && current >= v) return;
    localStorage.setItem(HIGHEST_SEEN_KEY, String(v));
  } catch { /* التخزين مقفول */ }
}

/* ── U-012: أرضية anti-replay برّه بيانات التطبيق ─────────────────────
 * الأرضية كانت في localStorage بس: مسح بيانات التطبيق بيصفّرها، وبيان
 * موقّع قديم (أعلى من المثبَّت، فيه ثغرة معروفة) يرجع مقبولاً. دلوقتي
 * نسخة مختومة بمفتاح Keystore في Documents (نفس نمط مرساة التجربة
 * وعدّاد النقلات — بتعيش بعد مسح البيانات وإعادة التثبيت)، والدمج
 * بالأكبر دائماً. ختم بايظ (نسخ من جهاز تاني/تعديل يدوي) = الملف
 * بيترفض كله، مش بيتنزّل بالأرضية. حذف الملف نفسه حد بلا خادم. */
export const UPDATE_FLOOR_FILE = 'agri-plus-update-floor.json';
export const updateFloorIo = {
  readFile: async (): Promise<string | null> => {
    const res = await Filesystem.readFile({
      path: UPDATE_FLOOR_FILE, directory: Directory.Documents, encoding: Encoding.UTF8
    });
    return typeof res.data === 'string' ? res.data : null;
  },
  writeFile: async (data: string): Promise<void> => {
    await Filesystem.writeFile({
      path: UPDATE_FLOOR_FILE, data, directory: Directory.Documents,
      encoding: Encoding.UTF8, recursive: true
    });
  }
};

export interface UpdateFloor { versionCode: number; sha256?: string }

/** قراءة الأرضية المختومة من Documents — null لو مفيش/ختمها بايظ */
export async function readUpdateFloorFile(): Promise<UpdateFloor | null> {
  try {
    const raw = await updateFloorIo.readFile();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const versionCode = Number(parsed?.versionCode);
    if (!Number.isInteger(versionCode) || versionCode <= 0) return null;
    const sha256 = typeof parsed?.sha256 === 'string' && HEX64.test(parsed.sha256)
      ? parsed.sha256 : undefined;
    if (typeof parsed?.sig === 'string' && parsed.sig) {
      const ok = await verifyDeviceSeal('update-floor',
        { versionCode, sha256: sha256 || '' }, parsed.sig).catch(() => false);
      if (!ok) return null;
    }
    return { versionCode, sha256 };
  } catch { return null; }
}

/** كتابة الأرضية مختومة — بتزيد بس، عمرها ما تنزل عن اللي على القرص */
export async function persistUpdateFloor(versionCode: number, sha256?: string): Promise<void> {
  const v = Number(versionCode);
  if (!Number.isInteger(v) || v <= 0) return;
  try {
    const existing = await readUpdateFloorFile();
    if (existing && existing.versionCode > v) return;
    if (existing && existing.versionCode === v && existing.sha256 && sha256
        && existing.sha256.toLowerCase() !== sha256.toLowerCase()) return;
    const payload = { versionCode: v, sha256: sha256 || existing?.sha256 || '' };
    const sig = await sealDeviceState('update-floor', payload).catch(() => null);
    await updateFloorIo.writeFile(JSON.stringify(sig ? { ...payload, sig } : payload));
  } catch { /* الأرضية المحلية لسه شغالة للجلسة */ }
}

export async function verifyUpdateManifest(
  raw: unknown,
  publicKeyHex: string,
  ctx: { currentVersionCode: number; manifestUrl: string; now?: Date; highestSeen?: number | null; lastSeen?: { versionCode: number; sha256?: string } | null }
): Promise<GateResult> {
  if (!isValidPublicKey(publicKeyHex)) return { ok: false, reason: 'مفتاح التحديث العام مش متظبّط في التطبيق' };
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'البيان مش كائن JSON صالح' };
  const m = raw as Record<string, unknown>;
  // U-012 صرامة كاملة: مفاتيح البيان العشرة فقط، وأنواعها بالضبط — حقل زائد أو
  // رقم كنص أو كسر في الحجم كان بيعدّي وبيفتح باب اختلاف بين الموقِّع والعميل.
  const EXPECTED_KEYS = ['product','platform','version','versionCode','publishedAt','expiresAt','url','size','sha256','signature'];
  const keys = Object.keys(m);
  if (keys.length !== EXPECTED_KEYS.length || !EXPECTED_KEYS.every(k => keys.includes(k))) {
    return { ok: false, reason: 'حقول البيان مش هي العشرة المعلنة بالضبط — مرفوض' };
  }
  for (const k of ['product','platform','version','publishedAt','expiresAt','url','sha256','signature']) {
    if (typeof m[k] !== 'string' || /[\u0000-\u001f\u007f]/.test(m[k] as string)) {
      return { ok: false, reason: `حقل البيان ${k} مش نص نظيف — مرفوض` };
    }
  }
  if (!Number.isInteger(m.versionCode) || !Number.isInteger(m.size)) {
    return { ok: false, reason: 'versionCode/size لازم أعداد صحيحة — مرفوض' };
  }
  const str = (k: string) => (typeof m[k] === 'string' ? (m[k] as string) : '');
  const manifest: UpdateManifest = {
    product: str('product'),
    platform: str('platform'),
    version: str('version'),
    versionCode: Number(m.versionCode),
    publishedAt: str('publishedAt'),
    expiresAt: str('expiresAt'),
    url: str('url'),
    size: Number(m.size),
    sha256: str('sha256'),
    signature: str('signature')
  };

  if (!manifest.signature) return { ok: false, reason: 'البيان من غير توقيع — ممنوع' };
  if (manifest.product !== UPDATE_PRODUCT) return { ok: false, reason: `البيان لمنتج "${manifest.product}" مش "${UPDATE_PRODUCT}"` };
  if (manifest.platform !== UPDATE_PLATFORM) return { ok: false, reason: `البيان لمنصة "${manifest.platform}" مش "${UPDATE_PLATFORM}"` };
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) return { ok: false, reason: 'رقم الإصدار في البيان مش major.minor.patch' };
  if (!Number.isFinite(manifest.versionCode) || manifest.versionCode <= 0) return { ok: false, reason: 'رقم نشر البيان غير صالح' };
  if (!HEX64.test(manifest.sha256)) return { ok: false, reason: 'بصمة الملف في البيان مش ٦٤ حرف hex' };
  if (!Number.isFinite(manifest.size) || manifest.size <= 0) return { ok: false, reason: 'حجم الملف في البيان غير صالح' };

  // U-012/U-081: رابط نظيف — بلا بيانات دخول ولا query (تتبّع/معرّفات) ولا fragment، وملف .apk
  try {
    const u = new URL(manifest.url);
    if (u.username || u.password || u.search || u.hash || !u.pathname.endsWith('.apk')) {
      return { ok: false, reason: 'رابط التنزيل فيه إضافات ممنوعة (credentials/query/fragment) أو مش .apk — مرفوض' };
    }
  } catch { return { ok: false, reason: 'رابط التنزيل مش URL صالح' }; }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(manifest.publishedAt)
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(manifest.expiresAt)) {
    return { ok: false, reason: 'تواريخ البيان لازم ISO UTC بصيغة Z — مرفوض' };
  }
  // الرابط: https ومن نفس أصل ملف البيان — مفيش تنزيل من دومين تاني
  const urlOrigin = originOf(manifest.url);
  const manifestOrigin = originOf(ctx.manifestUrl);
  if (!urlOrigin) return { ok: false, reason: 'رابط التنزيل لازم يكون https' };
  if (!manifestOrigin) return { ok: false, reason: 'عنوان ملف البيان لازم يكون https' };
  if (urlOrigin !== manifestOrigin) return { ok: false, reason: `رابط التنزيل من أصل مختلف (${urlOrigin}) عن البيان (${manifestOrigin})` };

  // الصلاحية
  const now = ctx.now || new Date();
  const expires = Date.parse(manifest.expiresAt);
  if (!Number.isFinite(expires)) return { ok: false, reason: 'البيان مالوش تاريخ صلاحية صالح' };
  if (expires <= now.getTime()) return { ok: false, reason: `البيان منتهي الصلاحية (${manifest.expiresAt})` };

  // AGP-184: تاريخ النشر لازم يكون موجود وصالح ومش في المستقبل البعيد
  const published = Date.parse(manifest.publishedAt);
  if (!Number.isFinite(published)) return { ok: false, reason: 'البيان مالوش تاريخ نشر صالح (publishedAt)' };
  if (published > now.getTime() + PUBLISHED_SKEW_MS) {
    return { ok: false, reason: `تاريخ نشر البيان في المستقبل (${manifest.publishedAt}) — مرفوض` };
  }
  // AGP-184: النشر قبل الانتهاء، ونافذة الصلاحية محدودة
  if (expires <= published) {
    return { ok: false, reason: 'البيان تاريخ انتهائه قبل تاريخ نشره — مرفوض' };
  }
  const validityDays = (expires - published) / (24 * 60 * 60 * 1000);
  if (validityDays > MAX_MANIFEST_VALIDITY_DAYS) {
    return { ok: false, reason: `صلاحية البيان ${Math.round(validityDays)} يوم — أقصى حد ${MAX_MANIFEST_VALIDITY_DAYS} يوم` };
  }

  // AGP-184: رقم الإصدار لازم يطابق نسخته (بيان بيقول 1.7.50 برقم 9999999 بيلعب بالمقارنة)
  const derivedCode = versionCodeOf(manifest.version);
  if (derivedCode === null || derivedCode !== manifest.versionCode) {
    return { ok: false, reason: `رقم الإصدار ${manifest.versionCode} مش مطابق للنسخة ${manifest.version}` };
  }

  // AGP-184: حدود الحجم — بيان بـ٨ جيجا أو بـ١٠ بايت مش تحديث حقيقي
  if (manifest.size < MIN_APK_BYTES) {
    return { ok: false, reason: `حجم الملف في البيان صغير بشكل غير معقول (${manifest.size} بايت)` };
  }
  if (manifest.size > MAX_APK_BYTES) {
    return { ok: false, reason: `حجم الملف في البيان أكبر من الحد (${manifest.size} بايت)` };
  }

  // التوقيع على الحمولة القانونية
  const { signature, ...unsigned } = manifest;
  if (!/^[A-Za-z0-9+/]{86}==$/.test(signature.trim())) return { ok: false, reason: 'التوقيع مش base64 بطول Ed25519 (٦٤ بايت) — مرفوض' };
  let sigBytes: Uint8Array;
  try { sigBytes = base64ToBytes(signature); } catch { return { ok: false, reason: 'التوقيع مش base64 صالح' }; }
  if (sigBytes.length !== 64) return { ok: false, reason: 'طول التوقيع مش ٦٤ بايت — مرفوض' };
  let valid = false;
  try {
    valid = await verifyAsync(sigBytes, bytesOf(canonicalPayload(unsigned)), publicKeyHex.trim());
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: 'توقيع البيان غلط — ممنوع التنزيل' };

  // AGP-184: إعادة تشغيل بيان قديم موقّع — بعد التأكد من التوقيع عشان الرفض
  // يبقى عن «بيان قديم» مش عن «توقيع غلط»
  const floor = Number.isFinite(Number(ctx.highestSeen)) && Number(ctx.highestSeen) > 0
    ? Number(ctx.highestSeen)
    : null;
  if (floor !== null && manifest.versionCode < floor) {
    return { ok: false, reason: `البيان أقدم من آخر إصدار معروف (${manifest.versionCode} < ${floor}) — إعادة تشغيل مرفوضة` };
  }
  // نفس رقم الإصدار (sequence) ببصمة مختلفة بعد ما شفناه = استبدال صامت — مرفوض.
  // إعادة نشر نفس الإصدار بملف مختلف لازم ترفع الرقم، وإلا العميل مايعرفش يفرّق.
  if (ctx.lastSeen && ctx.lastSeen.versionCode === manifest.versionCode
      && ctx.lastSeen.sha256 && ctx.lastSeen.sha256.toLowerCase() !== manifest.sha256.toLowerCase()) {
    return { ok: false, reason: 'نفس رقم الإصدار ببصمة مختلفة عن اللي اتشاف — استبدال مرفوض، ارفع رقم الإصدار' };
  }

  // الإصدار مش أحدث من الحالي — بعد التحقق من التوقيع والأرضية، فالبيان
  // المزوّر أو الأقدم من الأرضية يفضل مرفوضًا، والسليم بس هو «أحدث نسخة».
  if (manifest.versionCode <= ctx.currentVersionCode) {
    return { ok: false, code: 'not-newer', reason: `البيان لإصدار ${manifest.versionCode} مش أحدث من الحالي (${ctx.currentVersionCode})` };
  }

  return { ok: true, manifest };
}

/** بصمة SHA-256 لبايتات الملف — نفس اللي بيتحسب في الجافا قبل التثبيت */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface DownloadOk { ok: true; path: string }
export interface DownloadFail { ok: false; reason: string }
export type DownloadResult = DownloadOk | DownloadFail;

/** تحويل ArrayBuffer لـbase64 على دفعات آمنة (٣٢ كيلو للدفعة). */
export function toBase64Chunked(buffer: ArrayBuffer, chunkSize: number = 0x8000): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice as unknown as number[]);
  }
  return btoa(binary);
}

/** نقطة واحدة لكتابة ملف التحديث — الحارس بيحلّ بديلاً في الذاكرة بدلها */
export const updateStorageIo = {
  writeFile: (path: string, data: string) =>
    Filesystem.writeFile({ path, data, directory: Directory.Data, recursive: true }),
  /** U-011: إلحاق قطعة base64 بالملف — التنزيل بيتدفق للقرص مش للذاكرة */
  appendFile: (path: string, data: string) =>
    Filesystem.appendFile({ path, data, directory: Directory.Data }),
  readFile: (path: string) => Filesystem.readFile({ path, directory: Directory.Data }),
  getUri: (path: string) => Filesystem.getUri({ path, directory: Directory.Data }),
  /** AGP-183: تنضيف ملفات التحديث — كانت بتفضل على الجهاز بعد النجاح والفشل */
  deleteFile: (path: string) => Filesystem.deleteFile({ path, directory: Directory.Data })
};

/**
 * AGP-183: سياسة التنزيل — مهل واستئناف. الحارس بيقصّرها عشان يقيس السلوك
 * بدل ما يستنى دقايق.
 */
export const downloadPolicy = {
  /** B3/M-061: حد أدنى للمهلة الإجمالية — الفعلية بتتحسب من حجم الملف
   *  (downloadTotalMsForSize) ما لم تُمرَّر totalMs صريحة في السياسة */
  totalMs: 120000,
  /** أقصى سكون بين بايتين — السيرفر المعلّق بيتقطع هنا */
  stallMs: 20000,
  /** محاولة أولى + استئنافين */
  maxAttempts: 3,
  /** AGP-183: تأخير تصاعدي بين محاولات الاستئناف (مللي) — شبكة بتترنّح
   *  ماينفعش تتضرب فورًا بنفس الطلب */
  retryDelayMs: 800,
  /** أقصى تأخير بين محاولتين */
  maxRetryDelayMs: 5000
};

/** AGP-183: سقف ومهلة لقراءة ملف المفتاح العام (كان `fetch` بلا مهلة ولا سقف) */
export const pubkeyPolicy = { timeoutMs: 15000, maxBytes: 8 * 1024 };

/**
 * B3/M-061: مهلة التنزيل الإجمالية من حجم الملف، مش ١٢٠ ثانية ثابتة
 * لأي حجم (حزمة ~٩٠MB كانت محتاجة ~٦Mbit/ث مستمرة فتفشل على شبكة
 * محل ضعيفة رغم إنها شغالة). الحساب: ٦٠ ثانية أساس + الحجم على
 * سرعة دنيا معقولة ٢٥٦KB/ث، بحد أدنى ١٢٠ ثانية وسقف ٣٠ دقيقة.
 * مهلة السكون (stallMs) لسه بتقطع الاتصال الميت بسرعة، فالمهلة
 * الطويلة دي للتنزيل البطيء الشغال بس.
 */
export function downloadTotalMsForSize(sizeBytes: number): number {
  const size = Math.max(0, Number(sizeBytes) || 0);
  const scaled = 60_000 + Math.ceil(size / (256 * 1024)) * 1000;
  return Math.min(30 * 60 * 1000, Math.max(downloadPolicy.totalMs, scaled));
}

export interface ByteDownloadOk { ok: true; bytes: Uint8Array; attempts: number; resumed: boolean }
export interface ByteDownloadFail { ok: false; reason: string; attempts: number; received: number }
export type ByteDownloadResult = ByteDownloadOk | ByteDownloadFail;

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/**
 * AGP-183: تنزيل البايتات بمهلة سكون + مهلة إجمالية + سقف حجم صارم + استئناف
 * بـ`Range`. العيوب المقاسة على r52:
 *  (أ) `fetch` بلا `signal` ⇒ سيرفر معلّق = وعد معلّق للأبد.
 *  (ب) فشل شبكة ⇒ محاولة واحدة، ومفيش استئناف (كل الملف من الأول).
 *  (ج) الحجم بيتفحص **بعد** نزول الجسم كله: بيان ١٠٠٠ بايت بينزّل ١ ميجا ويرفض بعدها.
 * دلوقتي: السقف بيتفرض وإحنا بنقرا (بنقطع فوراً لما نعدّي الحجم)، و`Content-Length`
 * بيتفحص **قبل** قراءة الجسم، والمحاولة اللي بعدها بتكمل من آخر بايت وصل.
 */
export async function downloadBytes(
  url: string,
  expectedSize: number,
  opts: {
    policy?: Partial<typeof downloadPolicy>;
    onProgress?: (received: number, total: number) => void;
    /** U-011: مصرف متدفق — القطع بتروح للقرص أول بأول بدل الذاكرة.
     *  onReset = ابدأ من صفر (416/تجاهل Range/مدى غلط): المصرف يفرّغ ملفه. */
    sink?: { onChunk: (chunk: Uint8Array) => Promise<void>; onReset: () => Promise<void> };
  } = {}
): Promise<ByteDownloadResult> {
  const policy = { ...downloadPolicy, ...(opts.policy || {}) };
  // B3/M-061: بلا totalMs صريحة، المهلة من حجم الملف المتوقع
  if (!opts.policy || typeof opts.policy.totalMs !== 'number') {
    policy.totalMs = downloadTotalMsForSize(expectedSize);
  }
  const startedAt = Date.now();
  let received = new Uint8Array(0);
  let receivedLen = 0;
  const resetReceived = async () => {
    received = new Uint8Array(0); receivedLen = 0; resumed = false;
    if (opts.sink) await opts.sink.onReset();
  };
  let attempts = 0;
  let lastReason = '';
  let resumed = false;
  const maxAttempts = Math.max(1, policy.maxAttempts);

  while (attempts < maxAttempts) {
    const leftMs = policy.totalMs - (Date.now() - startedAt);
    if (leftMs <= 0) { lastReason = 'انتهت مهلة التنزيل — الشبكة بطيئة أو انقطعت (دي مش مشكلة بصمة ملف). جرّب تاني على شبكة أقوى.'; break; }
    attempts++;
    const controller = new AbortController();
    let stalled = false;
    let stallTimer: any = setTimeout(() => { stalled = true; try { controller.abort(); } catch { /* */ } }, policy.stallMs);
    const bumpStall = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => { stalled = true; try { controller.abort(); } catch { /* */ } }, policy.stallMs);
    };
    let totalTimedOut = false;
    const totalTimer: any = setTimeout(() => {
      totalTimedOut = true;
      try { controller.abort(); } catch { /* */ }
    }, leftMs);
    const attemptChunks: Uint8Array[] = [];
    const emit = async (chunk: Uint8Array) => {
      if (opts.sink) { await opts.sink.onChunk(chunk); receivedLen += chunk.length; }
      else attemptChunks.push(chunk);
    };
    let okDone = false;

    try {
      const headers: Record<string, string> = {};
      if (receivedLen > 0) headers.Range = `bytes=${receivedLen}-`;
      // U-081: بلا cookies ولا referrer ولا أي معرّف محل/جهاز في الطلب
      const res: any = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal, headers });

      // الرد: 200 = الملف كامل من الأول، 206 = تكملة من مكان
      if (res.status === 416 && receivedLen > 0) {
        // المدى المطلوب برّه الملف (اتغيّر/اكتمل عند السيرفر) — ابدأ من صفر مرة
        await resetReceived();
        lastReason = 'السيرفر رفض مدى الاستئناف (416) — بنبدأ من الأول';
        continue;
      }
      if (!res.ok && res.status !== 206) {
        lastReason = `سيرفر التحديث رجّع ${res.status}`;
        if (res.status >= 500 && attempts < maxAttempts) continue;
        return { ok: false, reason: lastReason, attempts, received: receivedLen };
      }

      // التحقق من أصل الرابط النهائي (التحويلات) — نفس قاعدة r52
      const finalUrl = res.url;
      if (finalUrl) {
        const finalOrigin = originOf(String(finalUrl));
        const expectedOrigin = originOf(UPDATE_MANIFEST_URL);
        if (!finalOrigin || !expectedOrigin || finalOrigin !== expectedOrigin) {
          return { ok: false, reason: `التنزيل انتهى على أصل مختلف (${finalOrigin || 'غير معروف'}) عن أصل البيان (${expectedOrigin || 'غير معروف'}) — مرفوض`, attempts, received: receivedLen };
        }
      }

      // سيرفر تجاهل Range ورجّع الملف كامل: بنبدأ من صفر
      if (res.status !== 206 && receivedLen > 0) { await resetReceived(); }
      let resumedFrom = res.status === 206 ? receivedLen : 0;
      // AGP-183: التحقق من Content-Range — سيرفر بيرجّع 206 بمدى غلط (أو بيقول
      // إنه بيكمّل وهو راجع من الأول) كان بيخلط بايتات في بعضها وينتج ملف تالف
      // بيتشال بعد التنزيل كله. القاعدة: المدى لازم يبدأ من آخر بايت وصلنا.
      if (res.status === 206 && receivedLen > 0) {
        let cr = '';
        try { cr = String(res.headers?.get?.('content-range') || ''); } catch { cr = ''; }
        const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(cr.trim());
        // سيرفر مابعتش Content-Range: مفيش مدى نتأكد منه، فبنكمّل — البصمة بعد
        // التنزيل هي الحكم. لكن مدى **معلَن** ومش مطابق ⇒ بنبدأ من الأول،
        // وإلا البایتات بتتركّب فوق بعضها ونطلع ملف تالف.
        if (m && m[3] !== '*' && Number(m[3]) !== expectedSize) {
          return { ok: false, reason: `حجم الملف عند السيرفر (${m[3]}) مش زي البيان (${expectedSize}) — مرفوض`, attempts, received: receivedLen };
        }
        if (m && (Number(m[2]) < Number(m[1]) || Number(m[2]) >= expectedSize)) {
          return { ok: false, reason: 'مدى Content-Range برّه حجم البيان — مرفوض', attempts, received: receivedLen };
        }
        if (m && Number(m[1]) !== receivedLen) {
          const expectedStart = receivedLen;
          await resetReceived();
          resumedFrom = 0;
          try { controller.abort(); } catch { /* */ }
          lastReason = `السيرفر رجّع مدى يبدأ من ${m[1]} بدل ${expectedStart} — بنبدأ التنزيل من الأول`;
          continue;
        }
      }
      if (resumedFrom > 0) resumed = true;

      // (ج) الحجم المعلَن — قبل قراءة أي بايت من الجسم
      let declared = NaN;
      try { declared = Number(res.headers?.get?.('content-length')); } catch { declared = NaN; }
      if (Number.isFinite(declared) && declared > 0) {
        const expectedBody = expectedSize - resumedFrom;
        if (declared > expectedBody) {
          try { controller.abort(); } catch { /* */ }
          return { ok: false, reason: `الحجم المعلَن (${declared + resumedFrom}) أكبر من البيان (${expectedSize}) — اترفض قبل التنزيل`, attempts, received: receivedLen };
        }
      }

      // قراءة بالتدفق مع سقف صارم
      let total = resumedFrom;
      let tooBig = '';
      const body: any = res.body;
      if (body && typeof body.getReader === 'function') {
        const reader = body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.length) {
            total += value.length;
            if (total > expectedSize) {
              tooBig = `الملف المنزّل أكبر من البيان (تجاوز ${expectedSize} بايت) — اتقطع في النص`;
              try { await reader.cancel(); } catch { /* */ }
              break;
            }
            bumpStall();
            await emit(value);
            bumpStall();
            try { opts.onProgress?.(total, expectedSize); } catch { /* العرض مش حرج */ }
          }
        }
      } else {
        const buf = new Uint8Array(await res.arrayBuffer());
        total += buf.length;
        if (total > expectedSize) tooBig = `الملف المنزّل أكبر من البيان (${total} > ${expectedSize})`;
        else await emit(buf);
      }
      if (attemptChunks.length) { received = concatBytes([received, ...attemptChunks]); receivedLen = received.length; }
      if (tooBig) {
        try { controller.abort(); } catch { /* */ }
        return { ok: false, reason: tooBig, attempts, received: receivedLen };
      }
      if (receivedLen === expectedSize) { okDone = true; return { ok: true, bytes: received, attempts, resumed }; }
      lastReason = `التنزيل انقطع عند ${receivedLen} من ${expectedSize} بايت`;
    } catch (e: any) {
      // اللي وصل قبل القطع بيتحفظ، والمحاولة الجاية بتكمل منه بـRange
      if (attemptChunks.length) { received = concatBytes([received, ...attemptChunks]); receivedLen = received.length; }
      lastReason = totalTimedOut
        ? 'انتهت مهلة التنزيل — الشبكة بطيئة أو انقطعت (دي مش مشكلة بصمة ملف). جرّب تاني على شبكة أقوى.'
        : stalled
          ? `الشبكة وقفت: ما وصلش أي بايت لمدة ${policy.stallMs >= 1000 ? Math.round(policy.stallMs / 1000) + ' ثانية' : policy.stallMs + ' مللي'} — اتقطع التنزيل (مش مشكلة بصمة). جرّب تاني.`
          : 'فشل تنزيل التحديث (شبكة): ' + String(e?.message || e);
    } finally {
      clearTimeout(stallTimer);
      clearTimeout(totalTimer);
      if (okDone) { /* خلص */ }
    }
    if (attempts >= maxAttempts) break;
    // AGP-183: تأخير تصاعدي بين المحاولات (بدل ما نضرب السيرفر فورًا بنفس الطلب)
    const delay = Math.min(policy.maxRetryDelayMs, policy.retryDelayMs * attempts);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  }
  return { ok: false, reason: lastReason || 'تعذّر تنزيل التحديث', attempts, received: receivedLen };
}

/**
 * تنزيل الملف في مساحة التطبيق الخاصة، والتحقق من الحجم والبصمة **قبل** أي تثبيت.
 * أي اختلاف ⇒ الملف بيتشال ومفيش تثبيت.
 */
const VERIFIED_META_KEY = 'agri-update-verified-meta';
/** U-044: إعادة استخدام ملف منزّل ومتحقَّق (نفس الإصدار/البصمة/الحجم) بدل تنزيل
 *  ~٩٠ ميجا من الأول عند إعادة المحاولة بعد إذن/نسخة. البصمة بتتعاد على الملف
 *  نفسه قبل أي استخدام — أي اختلاف ⇒ تنضيف وتنزيل جديد. */
async function reuseVerified(manifest: UpdateManifest): Promise<DownloadResult | null> {
  try {
    const meta = JSON.parse(localStorage.getItem(VERIFIED_META_KEY) || 'null');
    if (!meta || meta.versionCode !== manifest.versionCode
        || String(meta.sha256 || '').toLowerCase() !== manifest.sha256.toLowerCase()
        || meta.size !== manifest.size) return null;
    // U-011: بصمة الملف على القرص بتتحسب متدفقة في الجافا (hashFile) —
    // قراءة ~٩٠ ميجا base64 في الذاكرة عند كل إعادة محاولة كانت نفس عيب
    // التنزيل. بلجن قديم بلا hashFile ⇒ الطريق القديم كاحتياط.
    const uri0 = await updateStorageIo.getUri(APK_FILE).catch(() => null);
    const nativeHash = uri0?.uri
      ? await updateInstallerIo.hashFile(uri0.uri).catch(() => null)
      : null;
    if (uri0?.uri && nativeHash && typeof nativeHash.sha256 === 'string') {
      if (nativeHash.size !== manifest.size) return null;
      if (nativeHash.sha256.toLowerCase() !== manifest.sha256.toLowerCase()) return null;
      return { ok: true, path: uri0.uri };
    }
    const file: any = await updateStorageIo.readFile(APK_FILE);
    const b64 = typeof file?.data === 'string' ? file.data : '';
    if (!b64) return null;
    const bytes = base64ToBytes(b64);
    if (bytes.length !== manifest.size) return null;
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    if ((await sha256Hex(buffer)).toLowerCase() !== manifest.sha256.toLowerCase()) return null;
    const uri = await updateStorageIo.getUri(APK_FILE);
    return { ok: true, path: uri.uri };
  } catch { return null; }
}

export async function downloadAndVerify(
  manifest: UpdateManifest,
  opts: { onProgress?: (received: number, total: number) => void } = {}
): Promise<DownloadResult> {
  const reused = await reuseVerified(manifest);
  if (reused) { try { opts.onProgress?.(manifest.size, manifest.size); } catch { /* */ } return reused; }
  // AGP-183: تنضيف أي بقايا من محاولة سابقة قبل ما نبدأ
  await cleanupUpdateFiles();
  // U-011: التنزيل بيتدفق للقرص قطعة قطعة (appendFile بـbase64 على حدود
  // ٣ بايت) والبصمة بتتحسب تزايدياً — الملف كله ما بيقعدش في الذاكرة ولا
  // بيتحوّل لنص base64 واحد (+٣٣٪) على هاتف ضعيف. الذاكرة القصوى قطعة
  // شبكة + مخزن محاذاة ~١٩٢ كيلو مهما كان حجم الـAPK.
  let hash = new Sha256();
  let pending = new Uint8Array(0);
  let writeError = '';
  const BLOCK = 192 * 1024; // مضاعف ٣: base64 بلا حشو في النص
  const flush = async (final: boolean) => {
    const usable = final ? pending.length : pending.length - (pending.length % 3);
    if (usable <= 0) return;
    const part = pending.subarray(0, usable);
    pending = pending.slice(usable);
    if (writeError) return;
    try {
      await updateStorageIo.appendFile(
        APK_FILE,
        toBase64Chunked(part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) as ArrayBuffer)
      );
    } catch (e) {
      // فشل الكتابة ما بيوقفش التحقق من البصمة (السبب الأدق بيترجع)،
      // لكنه بيمنع أي تثبيت: الملف على القرص ناقص.
      writeError = 'تعذّر حفظ ملف التحديث في مساحة التطبيق: ' + String((e as any)?.message || e);
    }
  };
  const sink = {
    onChunk: async (chunk: Uint8Array) => {
      hash.update(chunk);
      const merged = new Uint8Array(pending.length + chunk.length);
      merged.set(pending); merged.set(chunk, pending.length);
      pending = merged;
      if (pending.length >= BLOCK) await flush(false);
    },
    onReset: async () => {
      hash = new Sha256();
      pending = new Uint8Array(0);
      writeError = '';
      try { await updateStorageIo.deleteFile(APK_FILE); } catch { /* مش موجود */ }
    }
  };
  const dl = await downloadBytes(manifest.url, manifest.size, { onProgress: opts.onProgress, sink });
  if (!dl.ok) { await cleanupUpdateFiles(); return { ok: false, reason: dl.reason }; }
  await flush(true);
  if (hash.digestHex().toLowerCase() !== manifest.sha256.toLowerCase()) {
    await cleanupUpdateFiles();
    return { ok: false, reason: 'بصمة الملف المنزّل مش مطابقة للبيان — الملف اترفض' };
  }
  if (writeError) {
    await cleanupUpdateFiles();
    return { ok: false, reason: writeError };
  }
  try {
    localStorage.setItem(VERIFIED_META_KEY, JSON.stringify({
      versionCode: manifest.versionCode, sha256: manifest.sha256, size: manifest.size
    }));
  } catch { /* إعادة الاستخدام تحسين، مش شرط */ }
  const uri = await updateStorageIo.getUri(APK_FILE);
  return { ok: true, path: uri.uri };
}

/**
 * AGP-183: تنضيف ملفات التحديث. الملفات (~٩٠ ميجا) كانت بتفضل في مساحة التطبيق
 * بعد كل محاولة ناجحة أو فاشلة، والجهاز بيمتلئ بلا ما حد يعرف.
 * آمنة للنداء في أي وقت: بتتجاهل «مش موجود».
 */
export const VERIFIED_APK_FILE = 'agri-update-verified.apk';
export async function cleanupUpdateFiles(): Promise<void> {
  try { localStorage.removeItem(VERIFIED_META_KEY); } catch { /* */ }
  for (const name of [APK_FILE, VERIFIED_APK_FILE]) {
    try { await updateStorageIo.deleteFile(name); } catch { /* مش موجود أو مقفول */ }
  }
}

/** جسر التثبيت: كل الفحوص الحساسة بتتعاد في الجافا قبل فتح جلسة التثبيت */
interface UpdateInstallerPlugin {
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  install(options: { path: string; sha256: string; versionCode: number }): Promise<{ started: boolean; reason?: string }>;
  notify(options: { title: string; body: string; id: number; versionCode: number }): Promise<{ shown?: boolean }>;
  consumeOpenUpdate(): Promise<{ openUpdate?: boolean }>;
  hashFile(options: { path: string }): Promise<{ sha256: string; size: number }>;
}
const UpdateInstaller = registerPlugin<UpdateInstallerPlugin>('UpdateInstaller');

/**
 * AGP-093 / AGP-092: نقطة واحدة لكل نداء على بلجن التثبيت — عشان الحارس
 * يقدر يحلّ بديلاً في الذاكرة ويقيس الترتيب (إذن قبل تنزيل) والإجراء.
 */
export const updateInstallerIo = {
  canInstall: () => UpdateInstaller.canInstall(),
  openInstallSettings: () => UpdateInstaller.openInstallSettings(),
  // نقطة الحقن: الحارس بيبدّلها عشان يقيس التنضيف بعد بدء التثبيت من غير جهاز
  rawInstall: (opts: { path: string; sha256: string; versionCode: number }) =>
    UpdateInstaller.install(opts),
  install: async (opts: { path: string; sha256: string; versionCode: number }) => {
    const res = await updateInstallerIo.rawInstall(opts);
    // AGP-183: النظام نسخ الملف لجلسة التثبيت ⇒ مفيش لزوم نسيبه في مساحة التطبيق
    if (res?.started) await cleanupUpdateFiles();
    return res;
  },
  notify: (opts: { title: string; body: string; id: number; versionCode: number }) => UpdateInstaller.notify(opts),
  consumeOpenUpdate: () => UpdateInstaller.consumeOpenUpdate(),
  /** U-011: بصمة ملف على القرص متدفقة في الجافا — null لو البلجن قديم */
  hashFile: async (path: string): Promise<{ sha256: string; size: number } | null> => {
    try { return await UpdateInstaller.hashFile({ path }); } catch { return null; }
  }
};

/**
 * AGP-093: إذن تثبيت التطبيقات من النظام — **قبل** أي تنزيل.
 * العيب المقاس: `canInstall` كان بيتسأل بعد تنزيل + تحقق على ملف ~٩٠ ميجا،
 * يعني المستخدم من غير إذن كان بيستنى التنزيل كله عشان ياخد رسالة «محتاج إذن».
 * ولو البلجن مش موجود (نسخة ويب/كمبيوتر) ما بنفترضش الإذن: مفيش تثبيت أندرويد.
 */
export async function canInstallUpdate(): Promise<{ allowed: boolean; reason?: string }> {
  try {
    const res = await updateInstallerIo.canInstall();
    return { allowed: res?.allowed === true };
  } catch (e) {
    return { allowed: false, reason: 'بلجن التثبيت مش متاح على النسخة دي: ' + String((e as any)?.message || e) };
  }
}

/** AGP-093: الزرار اللي بيفتح شاشة «تثبيت تطبيقات مجهولة المصدر» — كان معرَّف بلا مستدعي */
export async function openInstallSettings(): Promise<{ ok: boolean; reason?: string }> {
  try {
    await updateInstallerIo.openInstallSettings();
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: String((e as any)?.message || e) };
  }
}

/* ── AGP-095: نسخة بيانات قبل أي تثبيت ─────────────────────────────────
 * العيب المقاس: مسار التحديث (appUpdate.ts) ما كانش فيه أي نسخة بيانات —
 * التطبيق بيتثبت فوق نفسه والبيانات لو حصل حاجة مفيش مرجع.
 * القاعدة هنا: النسخة **شرط** مش محاولة — لو مفيش مسار نسخة متصل أو فشلت،
 * التثبيت بيوقف ويرجع للمستخدم بسبب واضح. المسار نفسه (writePreUpdateBackup)
 * بيتبعت من الشاشة اللي معاها البيانات الحالية (Settings) — مش من هنا،
 * عشان الملف ده مايلمسش مسار التخزين.
 */
export interface PreInstallBackupResult { ok: boolean; message?: string; key?: string }
export const updateSafetyIo: { write: null | (() => Promise<PreInstallBackupResult>) } = { write: null };

export function setUpdateSafetyWriter(fn: (() => Promise<PreInstallBackupResult>) | null): void {
  updateSafetyIo.write = fn;
}

export async function takePreInstallBackup(): Promise<PreInstallBackupResult> {
  if (!updateSafetyIo.write) {
    return { ok: false, message: 'مفيش مسار نسخة بيانات متصل قبل التثبيت — التثبيت متوقف' };
  }
  try {
    const res = await updateSafetyIo.write();
    if (res && typeof res.ok === 'boolean') return res;
    return { ok: false, message: 'نسخة البيانات مارجّعتش نتيجة — التثبيت متوقف' };
  } catch (e) {
    return { ok: false, message: 'تعذّر أخذ نسخة البيانات قبل التحديث: ' + String((e as any)?.message || e) };
  }
}

export function isPhoneBuild(): boolean {
  return Capacitor.isNativePlatform();
}

export interface CheckOutcome {
  state: 'disabled' | 'none' | 'available' | 'rejected' | 'installed-pending' | 'manifest-404';
  httpStatus?: number;
  reason?: string;
  manifest?: UpdateManifest;
  /** محاولة ماوصلتش للسيرفر (شبكة) — مش «مفيش تحديث»، ومابتتحسبش فحص ناجح */
  offline?: boolean;
  /** AGP-093: فيه تحديث بس النظام محتاج إذن تثبيت — الزرار بيفتح الإعدادات */
  needsPermission?: boolean;
  /** AGP-095: التثبيت اتوقف لأن نسخة البيانات مأخدتش */
  backupFailed?: boolean;
}

/** يقرا المفتاح العام من ملف الإعداد اللي بتكتبه أداة المالك */
export async function loadUpdatePublicKey(): Promise<string | null> {
  const controller = new AbortController();
  const timer: any = setTimeout(() => { try { controller.abort(); } catch { /* */ } }, pubkeyPolicy.timeoutMs);
  try {
    const res = await fetch(UPDATE_PUBKEY_PATH, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal });
    if (!res.ok) return null;
    // السقف قبل قراءة الجسم: ملف مفتاح ١٠ ميجا مش مفتاح
    let declared = NaN;
    try { declared = Number(res.headers?.get?.('content-length')); } catch { declared = NaN; }
    if (Number.isFinite(declared) && declared > pubkeyPolicy.maxBytes) return null;
    const text = (await res.text()).trim();
    if (text.length > pubkeyPolicy.maxBytes) return null;
    return isValidPublicKey(text) ? text : null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

/** U-017: أرضية وقت من بيان موقّع — publishedAt أساس، وترويسة Date بتترفع
 *  بس داخل [publishedAt − يوم، expiresAt] عشان ترويسة ملعوبة ما تقدّمش الوقت سنين */
export function trustedManifestTimeFloor(
  manifest: { publishedAt: string; expiresAt: string },
  dateHeader?: string | null
): number {
  const published = Date.parse(manifest.publishedAt);
  const expires = Date.parse(manifest.expiresAt);
  let floor = Number.isFinite(published) ? published : 0;
  const server = dateHeader ? Date.parse(dateHeader) : NaN;
  if (Number.isFinite(server) && Number.isFinite(published) && Number.isFinite(expires)
      && server >= published - 24 * 60 * 60 * 1000 && server <= expires) {
    floor = Math.max(floor, server);
  }
  return floor;
}

/**
 * الفحص الكامل: بيان موقّع ⇒ بوابة ⇒ (اختياري) تنزيل وتحقق ⇒ تثبيت بموافقة.
 * `autoInstall=false` معناها: بلّغ المستخدم بس، وسيب التنزيل/التثبيت لما يطلب.
 */
export async function checkForUpdate(opts: {
  currentVersionCode: number;
  autoInstall?: boolean;
  now?: Date;
  onProgress?: (received: number, total: number) => void;
}): Promise<CheckOutcome> {
  const pubkey = await loadUpdatePublicKey();
  if (!pubkey) return { state: 'disabled', reason: 'مفتاح التحديث العام مش متظبّط' };
  let serverDateHeader: string | null = null;
  // AGP-184: قراءة البيان بمهلة وبسقف حجم — بيان معلّق أو ضخم مش هيعلّق التطبيق
  let raw: unknown;
  const controller = new AbortController();
  let timedOut = false;
  const timer: any = setTimeout(() => { timedOut = true; try { controller.abort(); } catch { /* */ } }, manifestPolicy.timeoutMs);
  try {
    const res = await fetch(UPDATE_MANIFEST_URL, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal });
    try { serverDateHeader = res.headers?.get?.('date') || null; } catch { serverDateHeader = null; }
    // أي رد غير 2xx = السيرفر/الشبكة مش سليمة، مش «مفيش تحديث». لو اتسجّل
    // «مفيش تحديث» كان الفحص بيتخطى ٢٤ ساعة كاملة وسيرفر واقع يخفي تحديث يوم.
    // offline:true بيخلي الجدولة ما تحسبش الفحص وتعيد المحاولة زي انقطاع الشبكة.
    if (!res.ok) return res.status === 404 ? { state: 'manifest-404', offline: true, httpStatus: 404, reason: 'قناة التحديث غير منشورة بعد (404) — البيان مش موجود على GitHub' } : { state: 'none', offline: true, httpStatus: res.status, reason: `سيرفر التحديث رجّع ${res.status}` };
    let declared = NaN;
    try { declared = Number(res.headers?.get?.('content-length')); } catch { declared = NaN; }
    if (Number.isFinite(declared) && declared > manifestPolicy.maxBytes) {
      return { state: 'none', reason: `بيان التحديث أكبر من الحد (${declared} بايت)` };
    }
    const asText = (res as any).text;
    if (typeof asText === 'function') {
      const text = String(await (res as any).text());
      if (text.length > manifestPolicy.maxBytes) {
        return { state: 'none', reason: `بيان التحديث أكبر من الحد (${text.length} حرف)` };
      }
      raw = JSON.parse(text);
    } else {
      raw = await res.json();
    }
  } catch (e) {
    return {
      state: 'none',
      offline: true,
      reason: timedOut
        ? `بيان التحديث ما وصلش خلال ${manifestPolicy.timeoutMs} مللي — هيتم إعادة المحاولة`
        : 'تعذّر قراءة بيان التحديث: ' + String((e as any)?.message || e)
    };
  } finally {
    clearTimeout(timer);
  }
  // U-012: الأرضية من localStorage + ملف Documents المختوم — الأكبر هو
  // الحكم، فمسح بيانات التطبيق ما بيصفّرش حماية إعادة التشغيل.
  const floorFile = await readUpdateFloorFile().catch(() => null);
  const localFloor = highestSeenVersionCode();
  const floor = Math.max(localFloor || 0, floorFile?.versionCode || 0) || null;
  const localLast = lastKnownManifest();
  const lastSeen = floorFile && (!localLast || floorFile.versionCode > localLast.versionCode)
    ? { versionCode: floorFile.versionCode, version: '', sha256: floorFile.sha256 }
    : localLast;
  const gate = await verifyUpdateManifest(raw, pubkey, {
    currentVersionCode: opts.currentVersionCode,
    manifestUrl: UPDATE_MANIFEST_URL,
    now: opts.now,
    highestSeen: floor,
    lastSeen
  });
  if (!gate.ok) return gate.code === 'not-newer'
    ? { state: 'none', reason: 'أنت على أحدث نسخة.' }
    : { state: 'rejected', reason: gate.reason };
  // U-017: بيان موقّع اجتاز البوابة = مصدر وقت موثوق — أرضية زمنية صامتة
  // (publishedAt وترويسة Date محصورة داخل نافذة البيان) ضد ترجيع الساعة
  void noteTrustedTimeFloor(trustedManifestTimeFloor(gate.manifest, serverDateHeader)).catch(() => {});
  // AGP-184: الأرضية بتترفع بعد ما البيان يعدّي البوابة (توقيع + كل الفحوص)
  recordHighestSeen(gate.manifest.versionCode);
  void persistUpdateFloor(gate.manifest.versionCode, gate.manifest.sha256);
  try {
    localStorage.setItem(LAST_MANIFEST_KEY, JSON.stringify({
      versionCode: gate.manifest.versionCode, version: gate.manifest.version, sha256: gate.manifest.sha256
    }));
  } catch { /* التخزين ممتلئ — المقارنة تبقى غير متاحة، وده مش خطأ */ }
  if (!opts.autoInstall) return { state: 'available', manifest: gate.manifest };

  // AGP-093: إذن التثبيت الأول — قبل تنزيل أي ميجابايت
  const can = await canInstallUpdate();
  if (!can.allowed) {
    return {
      state: 'available',
      manifest: gate.manifest,
      needsPermission: true,
      reason: 'التطبيق محتاج إذن تثبيت من إعدادات النظام' + (can.reason ? ' — ' + can.reason : '')
    };
  }

  // لو التنزيل/الحفظ رمى استثناء (حجم كبير، مساحة، بلجن)، الفحص كله ما يقعش:
  // الفشل يرجع للمستخدم كرسالة بدل وعد مرفوض بلا أي إشعار.
  let dl: DownloadResult;
  try {
    dl = await downloadAndVerify(gate.manifest, { onProgress: opts.onProgress });
  } catch (e) {
    return { state: 'rejected', reason: 'فشل تنزيل التحديث: ' + String((e as any)?.message || e) };
  }
  if (!dl.ok) return { state: 'rejected', reason: dl.reason };

  // AGP-095: نسخة بيانات قبل التثبيت — شرط مش محاولة
  const backup = await takePreInstallBackup();
  if (!backup.ok) {
    return {
      state: 'available',
      manifest: gate.manifest,
      backupFailed: true,
      reason: 'التثبيت متوقف لحد ما نسخة البيانات تتاخد: ' + (backup.message || 'سبب غير معروف')
    };
  }

  // U-046: سجل تحديث معلّق قبل فتح شاشة النظام — بعد إعادة الفتح بنعرف وصلنا
  // للإصدار ولا لسه على القديم (ومكان نسخة الحماية) بدل التخمين.
  try {
    localStorage.setItem(PENDING_UPDATE_KEY, JSON.stringify({
      fromVersionCode: opts.currentVersionCode, toVersionCode: gate.manifest.versionCode,
      backupKey: backup.key || null, at: new Date().toISOString()
    }));
  } catch { /* */ }
  const started = await updateInstallerIo.install({
    path: dl.path,
    sha256: gate.manifest.sha256,
    versionCode: gate.manifest.versionCode
  });
  if (!started.started) return { state: 'rejected', reason: started.reason || 'التثبيت مرفوض' };
  return { state: 'installed-pending', manifest: gate.manifest };
}

/**
 * الفحص اليومي: مرة كل ٢٤ ساعة (فتح التطبيق أو رجوع الاتصال، أيهما أسبق)،
 * وإشعار مرة واحدة لكل إصدار. الرفض أو التأجيل بيتسجّل عشان مايتكررش.
 */
const LAST_CHECK_KEY = 'agri-update-last-check';
const SCHEDULE_KEY = 'agri-update-schedule-v1';
/** آخر بيان تحديث مقروء فعلاً — المقارنة بتشتغل بس لو فيه بيان */
const LAST_MANIFEST_KEY = 'agri-update-last-manifest';
const NOTIFIED_KEY = 'agri-update-notified';
const SNOOZED_KEY = 'agri-update-snoozed';
export const PENDING_UPDATE_KEY = 'agri-update-pending';
const DISMISSED_KEY = 'agri-update-dismissed';
const UPDATE_BELL_SEEN_KEY = 'agriplus-notification-update-seen-v1';
export const UPDATE_MANIFEST_CHANGED_EVENT = 'agriplus-update-manifest-changed';

/** آخر بيان تحديث اتقرأ (أو null لو مفيش) — لكشف فرق النسخة بدون أي طلب شبكة */
export function lastKnownManifest(): { versionCode: number; version: string; sha256?: string } | null {
  try {
    const raw = localStorage.getItem(LAST_MANIFEST_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p && Number.isFinite(Number(p.versionCode))) {
      return { versionCode: Number(p.versionCode), version: String(p.version || ''), sha256: typeof p.sha256 === 'string' ? p.sha256 : undefined };
    }
  } catch { /* ignore */ }
  return null;
}

export function shouldCheckToday(now: Date = new Date()): boolean {
  try {
    const sched = JSON.parse(localStorage.getItem(SCHEDULE_KEY) || 'null');
    // طابع مستقبلي بعيد (ساعة اتلعب فيها/بيانات تالفة) مايكتمش الفحص شهور:
    // أقصى تأجيل مشروع ٢٤ ساعة، وأي أبعد من كده يتعامل كأنه مش موجود.
    if (sched?.nextAttemptAt && now.getTime() < Number(sched.nextAttemptAt)
        && Number(sched.nextAttemptAt) - now.getTime() <= 24 * 60 * 60 * 1000) return false;
    const last = localStorage.getItem(LAST_CHECK_KEY);
    if (!last) return true;
    const lastMs = Date.parse(last);
    if (!Number.isFinite(lastMs)) return true;
    if (lastMs > now.getTime() + 60 * 60 * 1000) return true; // ساعة رجعت/طابع مستقبلي
    return now.getTime() - lastMs >= 24 * 60 * 60 * 1000;
  } catch { return false; }
}

export function markChecked(now: Date = new Date()): void {
  try { localStorage.setItem(LAST_CHECK_KEY, now.toISOString()); } catch { /* ignore */ }
}

/** هل إصدار ده اتبلّغ عنه قبل كده؟ (من غير كده الإشعار كان بيتكرر كل فحص يومي) */
export function wasNotified(versionCode: number): boolean {
  try {
    const raw = localStorage.getItem(NOTIFIED_KEY);
    return raw != null && Number(raw) === versionCode;
  } catch { return false; }
}

/** أعلى إصدار شافه صاحب المحل فعلاً في جرس الإشعارات (لا علاقة له بأرضية منع الرجوع). */
export function bellSeenVersionCode(): number {
  try { return Number(localStorage.getItem(UPDATE_BELL_SEEN_KEY)) || 0; } catch { return 0; }
}
export function markBellSeenVersionCode(versionCode: number): void {
  try {
    const next = Math.max(bellSeenVersionCode(), Number(versionCode) || 0);
    if (next > 0) localStorage.setItem(UPDATE_BELL_SEEN_KEY, String(next));
  } catch { /* ignore */ }
}
function notifyManifestChanged(): void {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(UPDATE_MANIFEST_CHANGED_EVENT));
  } catch { /* ignore */ }
}

export function wasDismissed(versionCode: number): boolean {
  try {
    const list = JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]');
    return Array.isArray(list) && list.includes(versionCode);
  } catch { return false; }
}

export function dismissVersion(versionCode: number): void {
  try {
    const list = JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]');
    const next = Array.isArray(list) ? [...new Set([...list, versionCode])] : [versionCode];
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    notifyManifestChanged();
  } catch { /* ignore */ }
}

/** U-043 «لاحقًا»: تأجيل إشعار إصدار ٧ أيام — مش تخطي نهائي ومش إزعاج يومي */
export function snoozeVersion(versionCode: number, now: Date = new Date(), days = 7): void {
  try {
    localStorage.setItem(SNOOZED_KEY, JSON.stringify({
      versionCode, until: now.getTime() + days * 24 * 60 * 60 * 1000
    }));
    notifyManifestChanged();
  } catch { /* ignore */ }
}
export function wasSnoozed(versionCode: number, now: Date = new Date()): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(SNOOZED_KEY) || 'null');
    return !!v && v.versionCode === versionCode && now.getTime() < Number(v.until);
  } catch { return false; }
}

/** U-046: مصالحة التحديث المعلّق عند الفتح — وصلنا ولا لسه، ونسخة الحماية فين */
export function reconcilePendingUpdate(current: number): { state: 'none' | 'upgraded' | 'still-old'; toVersionCode?: number; backupKey?: string | null } {
  try {
    const v = JSON.parse(localStorage.getItem(PENDING_UPDATE_KEY) || 'null');
    if (!v || !Number.isFinite(Number(v.toVersionCode))) return { state: 'none' };
    if (current >= Number(v.toVersionCode)) {
      localStorage.removeItem(PENDING_UPDATE_KEY);
      return { state: 'upgraded', toVersionCode: Number(v.toVersionCode), backupKey: v.backupKey ?? null };
    }
    return { state: 'still-old', toVersionCode: Number(v.toVersionCode), backupKey: v.backupKey ?? null };
  } catch { return { state: 'none' }; }
}

/**
 * جدولة الفحص: مرة كل ٢٤ ساعة، بس **المحاولة الفاشلة (شبكة) ما بتتحسبش فحص**.
 * يعني لو التطبيق فتح من غير نت، أول ما النت يرجع بيعيد المحاولة فوراً بدل ما
 * يستنى يوم كامل. و`force` بيتخطى العدّاد (بيستخدمه حدث «رجوع الاتصال»).
 *
 * AGP-094: قفل فحص واحد في اللحظة. العيب المقاس: فتح التطبيق + رجوع الاتصال +
 * المؤقت ٦ ساعات بيقابلوا بعض، فبيطلع فحصين متوازيين (`maxInFlight 2`) —
 * طلبان للسيرفر، وتنزيلان محتملان، وكتابتان متزامنتان على نفس المفاتيح.
 * القاعدة: فحص واحد شغال ⇒ النداء التاني **بيستنى نفس النتيجة** (مش فحص جديد
 * ومش فشل)، وبيرجع `coalesced: true` عشان الشاشة ما تقولش «مفيش تحديث».
 */
let inFlightCheck: Promise<{ outcome: CheckOutcome | null; marked: boolean }> | null = null;

/** للحارس: هل فيه فحص شغال دلوقتي؟ */
export function isUpdateCheckInFlight(): boolean {
  return inFlightCheck !== null;
}

export interface ScheduleRunResult {
  outcome: CheckOutcome | null;
  marked: boolean;
  /** النداء ده انضم لفحص شغال بدل ما يفتح واحد تاني */
  coalesced?: boolean;
}

export async function runUpdateCheckWithSchedule(opts: {
  currentVersionCode: number;
  now?: Date;
  force?: boolean;
  check: (ctx: { currentVersionCode: number; now?: Date }) => Promise<CheckOutcome>;
  notify?: (manifest: UpdateManifest) => Promise<boolean | void>;
}): Promise<ScheduleRunResult> {
  // فحص شغال: انضم له بدل ما تفتح فحص تاني
  if (inFlightCheck) {
    const running = await inFlightCheck;
    return { outcome: running.outcome, marked: false, coalesced: true };
  }
  const run = (async (): Promise<{ outcome: CheckOutcome | null; marked: boolean }> => {
    const now = opts.now || new Date();
    // U-081: force (رجوع اتصال) ما بيتخطاش backoff ولا الفاصل الأدنى —
    // كان بيحوّل كل online لطلب GitHub جديد. بيختصر بس انتظار الـ٢٤ ساعة
    // لو آخر محاولة عدّى عليها الفاصل الأدنى ومفيش backoff قائم.
    if (!shouldCheckToday(now)) {
      if (!opts.force) return { outcome: null, marked: false };
      let sched: any = null;
      try { sched = JSON.parse(localStorage.getItem(SCHEDULE_KEY) || 'null'); } catch { sched = null; }
      const backoffUntil = Number(sched?.nextAttemptAt) || 0;
      if (backoffUntil > now.getTime() && backoffUntil - now.getTime() <= 24 * 60 * 60 * 1000) {
        return { outcome: null, marked: false };
      }
      const lastAttempt = Number(sched?.lastAttemptAt) || 0;
      if (lastAttempt > 0 && now.getTime() - lastAttempt < MIN_AUTO_CHECK_INTERVAL_MS
          && lastAttempt <= now.getTime() + 60 * 60 * 1000) {
        return { outcome: null, marked: false };
      }
    }
    try {
      const prev = JSON.parse(localStorage.getItem(SCHEDULE_KEY) || 'null') || {};
      localStorage.setItem(SCHEDULE_KEY, JSON.stringify({ ...prev, lastAttemptAt: now.getTime() }));
    } catch { /* ignore */ }
    const outcome = await opts.check({ currentVersionCode: opts.currentVersionCode, now });
    if (outcome.offline) {
      // U-045: backoff متصاعد بدل إعادة المحاولة عند كل فتح/online (404 ضمنه)
      try {
        const prev = JSON.parse(localStorage.getItem(SCHEDULE_KEY) || 'null') || {};
        const failures = Math.min(10, (Number(prev.failureCount) || 0) + 1);
        const delay = Math.min(24*60*60*1000, 60*60*1000 * Math.pow(4, failures - 1));
        localStorage.setItem(SCHEDULE_KEY, JSON.stringify({ failureCount: failures, nextAttemptAt: now.getTime() + delay, lastStatus: outcome.state, lastHttpStatus: outcome.httpStatus || null, lastAttemptAt: now.getTime() }));
      } catch { /* ignore */ }
      return { outcome, marked: false };
    }
    try { localStorage.setItem(SCHEDULE_KEY, JSON.stringify({ lastAttemptAt: now.getTime() })); } catch { /* ignore */ }
    markChecked(now);
    if (outcome.state === 'available' && outcome.manifest
        && !wasDismissed(outcome.manifest.versionCode)
        && !wasSnoozed(outcome.manifest.versionCode, now)
        && !wasNotified(outcome.manifest.versionCode)) {
      if (opts.notify) {
        // U-043: مايتسجّلش «اتبلّغ» إلا لو الإشعار اتعرض فعلاً
        const shown = await opts.notify(outcome.manifest);
        if (shown !== false) {
          try { localStorage.setItem(NOTIFIED_KEY, String(outcome.manifest.versionCode)); } catch { /* */ }
        }
      } else {
        try {
          // AGP-092: الإشعار بيحمل رقم الإصدار كمان، والجافا بتحوّله لإجراء
          // بيفتح البرنامج (setContentIntent + زر «تحديث الآن») — قبل كده
          // كان {title, body, id} بس، والضغط عليه ما بيعملش أي حاجة.
          const notifyRes: any = await updateInstallerIo.notify({
            title: 'تحديث جديد جاهز',
            body: `إصدار ${outcome.manifest.version} جاهز للتنزيل. هتفتح شاشة النظام للتأكيد — مفيش تثبيت من غير موافقتك.`,
            id: outcome.manifest.versionCode,
            versionCode: outcome.manifest.versionCode
          });
          // رفض إذن الإشعارات (shown:false) مايكتمش الإصدار للأبد — بيتحاول
          // تاني في الفحص الجاي، والتحديث نفسه متاح يدويًا من الإعدادات دايمًا.
          if (notifyRes?.shown === true) {
            localStorage.setItem(NOTIFIED_KEY, String(outcome.manifest.versionCode));
          }
        } catch { /* الإشعار مش حرج */ }
      }
    }
    return { outcome, marked: true };
  })();
  inFlightCheck = run;
  try {
    const result = await run;
    notifyManifestChanged();
    return result;
  } finally {
    inFlightCheck = null;
  }
}

/**
 * الفحص الدوري على الهاتف. بيتنادى عند الفتح، وكل ٦ ساعات والتطبيق مفتوح (عشان
 * جهاز سايب مفتوح شهور يشوف التحديث)، وفوراً عند رجوع الاتصال (force).
 */
/** U-045: الفحص اليدوي من الإعدادات بيمر على نفس قفل الفحص الواحد —
 *  ضغطة يدوية أثناء فحص مجدول ماتفتحش تنزيل/فحص تاني متوازي. */
export async function runManualUpdateCheck(
  opts: { currentVersionCode: number; autoInstall?: boolean; onProgress?: (received: number, total: number) => void }
): Promise<CheckOutcome> {
  if (inFlightCheck) {
    const running = await inFlightCheck;
    // B5/F-04: فحص مجدول (بلا تثبيت) خلص بـ«فيه تحديث» والمستخدم وافق
    // على التثبيت ⇒ ما نرجّعش نتيجته؛ نبدأ مسار تنزيل/تثبيت حقيقي.
    if (running.outcome
      && !(opts.autoInstall !== false && running.outcome.state === 'available')) {
      return running.outcome;
    }
  }
  const run = (async (): Promise<{ outcome: CheckOutcome | null; marked: boolean }> => {
    const outcome = await checkForUpdate({
      currentVersionCode: opts.currentVersionCode,
      autoInstall: opts.autoInstall !== false, onProgress: opts.onProgress
    });
    return { outcome, marked: false };
  })();
  inFlightCheck = run;
  try {
    const res = await run;
    notifyManifestChanged();
    return res.outcome as CheckOutcome;
  } finally {
    if (inFlightCheck === run) inFlightCheck = null;
  }
}

export async function runDailyUpdateCheck(
  currentVersionCode: number,
  now: Date = new Date(),
  opts: { force?: boolean } = {}
): Promise<CheckOutcome | null> {
  if (!isPhoneBuild()) return null;
  if (!autoUpdateCheckEnabled()) return null; // U-081: قرار مالك — اليدوي يفضل شغال
  const res = await runUpdateCheckWithSchedule({
    currentVersionCode,
    now,
    force: opts.force,
    check: (ctx) => checkForUpdate({ currentVersionCode: ctx.currentVersionCode, autoInstall: false, now: ctx.now })
  });
  return res.outcome;
}
