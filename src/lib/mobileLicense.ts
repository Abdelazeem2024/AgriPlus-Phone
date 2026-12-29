/**
 * التحقق من ترخيص الهاتف — Ed25519 (منتج PROD-002، مفتاح الهاتف المعتمد)
 * ==========================================================================
 * هذا الملف "تحقق فقط" (Verify Only) — لا يحتوي على أي مفتاح خاص.
 * B3/M-073: التعليق القديم وثابت مفتاح سطح المكتب اتشالوا — كانوا بيقولوا
 * إن الهاتف بيستخدم مفتاح الحاسوب، وده غلط ومضلل للصيانة: الهاتف والحاسوب
 * نفس معرّف المنتج PROD-002 لكن بمفتاحين مختلفين، والمفتاح هو الفاصل.
 * مصدر الحقيقة الواحد للمفاتيح المقبولة: `src/lib/licenseKeys.ts`
 * (`ACCEPTED_PRODUCTS` = مفاتيح الشجرة في `treeProducts.ts` + أي مفتاح
 * محقون وقت البناء بمعرّف منتجه الصريح). المولّد القانوني هو أداة
 * البائع الخارجية (AgriPlus Activator) المسجلة بمفتاح الهاتف منفصلاً.
 *
 * لماذا @noble/ed25519 وليس Web Crypto API: دعم Ed25519 داخل SubtleCrypto
 * متفاوت وغير مضمون عبر كل إصدارات WebView أندرويد الموجودة فعلياً على
 * أجهزة العملاء، بينما @noble/ed25519 مكتبة JS بحتة تعمل بشكل متطابق على
 * أي جهاز بغض النظر عن دعم المتصفح لهذه الخوارزمية تحديداً.
 */
import { verifyAsync } from '@noble/ed25519';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { ACCEPTED_PRODUCTS } from './licenseKeys';
import { TREE_PRODUCTS, type AcceptedProduct } from './treeProducts';
import { getHardwareDerivedId, getIdentityHistory, hasHardwareIdentifier, getMobileDeviceId, isAdoptedOnThisHardware } from './mobileDeviceId';
import { sealDeviceState, verifyDeviceSeal } from './deviceSeal';
import { monotonicNowMs } from './trialAnchor';
import { localDateString } from './utils';

export const PRODUCT_ID = 'PROD-002';
export const CODE_PREFIX = 'AGRI2';

/**
 * المنتجات المقبولة على الهاتف (قرار المالك، تليجرام 6:35 ص):
 * كود الهاتف بيتولّد على منتج ومفتاح مختلفين عن الحاسوب، والهاتف لازم يقبل
 * الاتنين — التوقيع هو اللي يثبت الأصالة، ومعرّف المنتج بس بيقول نجرب أي مفتاح.
 * القيد الوحيد اللي بيفضل: التوقيع سليم ومعرّف الجهاز مطابق والكود في مدته.
 *
 * المفتاح الخاص مش في الأرشيف (عند البائع/الوصي)، والمفتاح العام المعتمد بقى
 * مضمَّناً في `src/lib/treeProducts.ts` — قايمة واحدة يقراها المتحقق ومسار
 * الحقن مع بعض، عشان مافيش نسختين من الحقيقة يتباعدوا.
 */
// المفاتيح المضمَّنة في الشجرة نفسها — في `src/lib/treeProducts.ts`، وبيقراها
// كمان مسار الحقن (licenseKeys.ts) عشان القايمتين مايقدروش يتباعدوا.
export type { AcceptedProduct };
export { TREE_PRODUCTS };

// B3/M-060: القايمة المقبولة فعلياً (شجرة + محقون) مصدرها الواحد
// licenseKeys.ts، وبيقراها متحقق الربط كمان — إعادة التصدير هنا لتوافق
// المستدعين والحراس القدام بس.
export { ACCEPTED_PRODUCTS };

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes;
}

function base64UrlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(str.length + (4 - (str.length % 4)) % 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

interface DecodedPayload {
  productId: string;
  machineId: string;
  type: string;
  expiry: string;
  firstActivation: string;
  reissueCount: number;
  issuedAt: string;
}

function decodePayload(payloadStr: string): DecodedPayload | null {
  const parts = payloadStr.split('|');
  if (parts.length !== 7) return null;
  const [productId, machineId, type, expiry, firstActivation, reissueCount, issuedAt] = parts;
  const reissues = Number(reissueCount);
  // U-014: حمولة موقّعة لكن أرقامها مستحيلة (إعادة إصدار سالبة/كسرية) مرفوضة
  if (!Number.isInteger(reissues) || reissues < 0) return null;
  return { productId, machineId, type, expiry, firstActivation, reissueCount: reissues, issuedAt };
}

export interface MobileLicenseResult {
  valid: boolean;
  type?: 'permanent' | 'yearly';
  expiresAt?: string;
  message: string;
  payload?: DecodedPayload;
  /** المعرّف اللي اتبنّي من الكود وقت الاسترجاع (إعادة تثبيت) */
  adoptedMachineId?: string;
  /** سبب الفشل بشكل مكني (expired / bad-signature / machine-mismatch ...) */
  reason?: string;
}


/* ── أكواد DAYS<n>: المدة من أول تفعيل على الجهاز (مثل الكمبيوتر) ─────────
 * المولّد يصدر type=DAYS<n> وexpiry=<n> (1..3650). أول مرة يُقبل الكود
 * يُسجَّل تاريخ التفعيل في مرساة مستقلة (localStorage + ملف Documents يبقى
 * بعد مسح بيانات التطبيق)، والانتهاء = أول تفعيل + n يوم. إعادة إدخال
 * الكود لا تمدّد المدة أبداً: المرساة الأقدم هي الحكم دائماً. */
export const DAYS_ANCHOR_KEY = 'agri-plus-days-activation';
export const DAYS_ANCHOR_FILE = 'agri-plus-days-activation.json';
export const daysAnchorIo = {
  getItem: (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } },
  setItem: (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* ignore */ } },
  readFile: async (): Promise<string | null> => {
    const res = await Filesystem.readFile({ path: DAYS_ANCHOR_FILE, directory: Directory.Documents, encoding: Encoding.UTF8 });
    return typeof res.data === 'string' ? res.data : null;
  },
  writeFile: async (data: string): Promise<void> => {
    await Filesystem.writeFile({ path: DAYS_ANCHOR_FILE, data, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
  }
};
function parseDaysAnchors(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = n;
    }
    return out;
  } catch { return {}; }
}
/** أول تفعيل مسجل لهذا الكود، أو تسجيل الآن إن لم يوجد. الأقدم دائماً. */
export async function daysActivationStartMs(code: string, nowMs: number = monotonicNowMs()): Promise<number> {
  const key = transferCodeKey(code);
  const local = parseDaysAnchors(daysAnchorIo.getItem(DAYS_ANCHOR_KEY));
  let file: Record<string, number> = {};
  try { file = parseDaysAnchors(await daysAnchorIo.readFile()); } catch { /* لا ملف بعد */ }
  const existing = [local[key], file[key]].filter((n): n is number => typeof n === 'number' && n > 0);
  const start = existing.length ? Math.min(...existing, nowMs) : nowMs;
  const merged = { ...file, ...local, [key]: start };
  daysAnchorIo.setItem(DAYS_ANCHOR_KEY, JSON.stringify(merged));
  try { await daysAnchorIo.writeFile(JSON.stringify(merged)); } catch { /* localStorage يكفي مؤقتاً */ }
  return start;
}
/**
 * Band B/U-07: مرساة DAYS تدخل النسخ الثلاثة وتندمج بالأقدم ولا تتجاوز
 * الآن أبداً — نقل نسخة لهاتف جديد ما بيجدّدش مدة منتهية ولا شغالة.
 * DAYS7 بعد 6 أيام يفضل يوم واحد عند النقل.
 */
export async function readDaysAnchors(): Promise<Record<string, number>> {
  const local = parseDaysAnchors(daysAnchorIo.getItem(DAYS_ANCHOR_KEY));
  let file: Record<string, number> = {};
  try { file = parseDaysAnchors(await daysAnchorIo.readFile()); } catch { /* لا ملف بعد */ }
  const out: Record<string, number> = { ...file };
  for (const [k, v] of Object.entries(local)) {
    out[k] = out[k] ? Math.min(out[k], v) : v;
  }
  return out;
}

export async function mergeDaysAnchors(
  incoming: Record<string, number> | null | undefined,
  nowMs: number = monotonicNowMs()
): Promise<Record<string, number>> {
  const current = await readDaysAnchors();
  const merged: Record<string, number> = { ...current };
  if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
    for (const [k, v] of Object.entries(incoming)) {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) continue;
      const capped = Math.min(n, nowMs);
      merged[k] = merged[k] ? Math.min(merged[k], capped) : capped;
    }
  }
  // أي مرساة مستقبلية موجودة أصلاً بتتقص لدلوقتي — ما تتجاوزش الآن
  for (const k of Object.keys(merged)) merged[k] = Math.min(merged[k], nowMs);
  daysAnchorIo.setItem(DAYS_ANCHOR_KEY, JSON.stringify(merged));
  try { await daysAnchorIo.writeFile(JSON.stringify(merged)); } catch { /* localStorage يكفي مؤقتاً */ }
  return merged;
}

export function parseDaysType(type: string, expiry: string): number | null {
  const m = /^DAYS(\d{1,4})$/.exec(String(type || ''));
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isInteger(n) || n < 1 || n > 3650) return null;
  if (String(expiry || '') !== String(n)) return null;
  return n;
}

/** يتحقق من كود تفعيل بصيغة AGRI2.<payload>.<signature> — مطابق تماماً لمنطق verifyLicenseCode في license.cjs */
/**
 * المفتاح البديل مسموح في بيئة الاختبار فقط. في حزمة الإنتاج لا يوجد
 * `process` أصلاً، فالشرط false مهما نادى أحد الدالة بثلاثة وسائط.
 */
const TEST_KEY_OVERRIDE = (() => {
  try {
    return typeof process !== 'undefined' && !!process.env && process.env.NODE_ENV === 'test';
  } catch {
    return false;
  }
})();

/* ── AGP-186: حد نقلات الترخيص — عداد مستقل عن بيانات التطبيق ─────────────
 * العيب المقاس على r56/r57: `MAX_LICENSE_TRANSFERS` موجودة، لكن العدد اللي
 * بيتحاكم عليه كان بييجي من `data.auditLogs` (AppContext:3705) — يعني مسح
 * بيانات التطبيق أو استعادة نسخة أقدم بيرجّعه صفر، والكود يفضل ينقل بلا حد.
 *
 * الحل هنا: عداد في مكانين، والعدد الفعلي = الأكبر من الاتنين:
 *   ١) مفتاح `agri-plus-license-transfers` في localStorage (سريع).
 *   ٢) ملف `agri-plus-license-transfers.json` في **Directory.Documents** —
 *      نفس مكان ملف هوية الجهاز (`mobileDeviceId.ts`)، وهو المكان اللي
 *      بيعيش بعد مسح بيانات التطبيق وبعد إعادة التثبيت. (اتأكدت من الخريطة
 *      في بلجن الملفات نفسه: Directory.Data ⇒ getFilesDir() = التخزين الداخلي
 *      اللي بيتمسح مع «مسح بيانات التطبيق»، فمينفعش نعتمد عليه هنا.)
 * المفتاح في العداد = بصمة الكود (FNV-1a) مش الكود نفسه — عشان الملف مايبقاش
 * نسخة تانية من أكواد الترخيص، ومش هوية الجهاز عشان مايتعارضش مع مرساة الجهاز.
 *
 * الحد الفعلي: **ضد النسخ العادي (واحد ياخد الكود يديه لحد تاني) وبعد مسح
 * بيانات التطبيق/الاستعادة**. اللي بيكسره تماماً هو حذف ملف المستندات نفسه —
 * والحل الجذري قرار مالك: الكود يتصدر مربوط بجهاز من المولّد.
 */
export const TRANSFER_LEDGER_KEY = 'agri-plus-license-transfers';
export const TRANSFER_LEDGER_FILE = 'agri-plus-license-transfers.json';

/** نقطة واحدة لقراءة/كتابة العداد — الحارس بيحلّ بديلاً في الذاكرة بدلها */
export const transferLedgerIo = {
  getItem: (key: string): string | null => {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem: (key: string, value: string): void => {
    try { localStorage.setItem(key, value); } catch { /* التخزين مقفول */ }
  },
  readFile: async (): Promise<string | null> => {
    const res = await Filesystem.readFile({
      path: TRANSFER_LEDGER_FILE, directory: Directory.Documents, encoding: Encoding.UTF8
    });
    return typeof res.data === 'string' ? res.data : null;
  },
  writeFile: async (data: string): Promise<void> => {
    await Filesystem.writeFile({
      path: TRANSFER_LEDGER_FILE, data, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true
    });
  }
};

/** بصمة الكود كمفتاح في العداد (مش تخزين للكود) */
export function transferCodeKey(code: string): string {
  let h = 0x811c9dc5;
  const text = String(code || '').trim();
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return 'c' + h.toString(16).padStart(8, '0') + '-' + text.length;
}

function parseLedgerCounts(parsed: any): Record<string, number> {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(parsed)) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) out[k] = Math.floor(n);
  }
  return out;
}

function parseLedger(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    // شكل مختوم {v:2, counts, sig} — العدّات جوّه counts
    if (parsed && typeof parsed === 'object' && parsed.counts) return parseLedgerCounts(parsed.counts);
    return parseLedgerCounts(parsed);
  } catch { return {}; }
}

/** دمج المصدرين — الأكبر لكل كود (عشان مسح أحدهما ماينزّلش العدد) */
async function readTransferLedger(): Promise<Record<string, number>> {
  const local = parseLedger(transferLedgerIo.getItem(TRANSFER_LEDGER_KEY));
  let disk: Record<string, number> = {};
  try {
    const raw = await transferLedgerIo.readFile();
    // U-014: ملف عدّاد مختوم بمفتاح Keystore وختمه بايظ (تعديل/نسخ من
    // جهاز تاني) ما بيتحسبش — بنعتمد على الكاش المحلي بس (E975:
    // reissueCount مش نقلات مستهلكة افتراضياً). ملف قديم بلا ختم بيعدّي
    // مرة ويتختم (ترحيل).
    let trusted = true;
    try {
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed?.sig) {
        trusted = await verifyDeviceSeal('license-transfers', parseLedgerCounts(parsed.counts), parsed.sig);
      }
    } catch { trusted = false; }
    disk = trusted ? parseLedger(raw) : {};
  } catch { disk = {}; }
  const merged: Record<string, number> = { ...disk };
  for (const [k, v] of Object.entries(local)) merged[k] = Math.max(merged[k] || 0, v);
  return merged;
}

async function writeTransferLedger(ledger: Record<string, number>): Promise<void> {
  transferLedgerIo.setItem(TRANSFER_LEDGER_KEY, JSON.stringify(ledger));
  // U-014: ملف المستندات مختوم بمفتاح الجهاز — تنزيل العدّاد بمدير ملفات
  // بيكسر الختم. حذف الملف نفسه حد نموذج بلا خادم (بيتقال صراحة).
  const sig = await sealDeviceState('license-transfers', ledger).catch(() => null);
  const text = JSON.stringify(sig ? { v: 2, counts: ledger, sig } : ledger);
  try { await transferLedgerIo.writeFile(text); } catch { /* النسخة المحلية كافية للجلسة */ }
}

/** كام نقلة اتسجلت للكود ده على الجهاز؟ */
export async function licenseTransfersUsed(code: string): Promise<number> {
  const ledger = await readTransferLedger();
  return ledger[transferCodeKey(code)] || 0;
}

/** قراءة عدّاد النقلات كاملاً (للنسخة الاحتياطية الشاملة — مفاتيحه بصمات أكواد، مش الأكواد) */
export async function readTransferLedgerCounts(): Promise<Record<string, number>> {
  return readTransferLedger();
}

/**
 * دمج عدّاد نقلات جاي من نسخة احتياطية: **الأكبر لكل كود بس** — الاستيراد
 * عمره ما ينزّل عدّاداً ولا يصفّره، فاسترجاع نسخة أقدم مش طريق لتجاوز حد النقل.
 */
export async function mergeTransferLedgerCounts(
  incoming: Record<string, unknown> | null | undefined
): Promise<Record<string, number>> {
  const current = await readTransferLedger();
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return current;
  const merged = { ...current };
  for (const [k, v] of Object.entries(incoming)) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) merged[k] = Math.max(merged[k] || 0, Math.floor(n));
  }
  await writeTransferLedger(merged);
  return merged;
}

/**
 * E975 (عيب ٦) — افتراض أأمن موثّق قابل للعكس، وقرار مالك باقٍ:
 * `reissueCount` (مرات إعادة إصدار البائع للكود) **لا** يُحسب نقلات
 * مستهلكة افتراضياً. إعادة الإصدار ممكن تكون فقد كود/تصحيح بيانات بلا
 * أي نقل جهاز، وحسابها كان بيقفل عميلاً شرعياً بصمت عند ٣ إعادة إصدار
 * (مراجعة مستقلة: effectiveTransfersUsed(0,{reissueCount:3}) كانت ٣).
 * الحد بيتحاكم على النقلات الفعلية المسجلة في عدّاد الجهاز بس، وكل
 * تبنّي على عتاد مختلف بيتسجل نقلة كالمعتاد.
 * قرار مالك/بائع باقٍ: لو سياسة البيع إن كل إعادة إصدار = نقلة، قلب
 * الثابت ده لـtrue بيرجع السلوك القديم بحرفيته — بس ده قرار بيع صريح
 * مش افتراض كودي صامت.
 */
export const REISSUE_COUNT_COUNTS_AS_TRANSFER = false;
export function effectiveTransfersUsed(ledgerUsed: number, payload?: { reissueCount?: number } | null): number {
  const ledger = Math.max(0, Math.floor(ledgerUsed) || 0);
  if (!REISSUE_COUNT_COUNTS_AS_TRANSFER) return ledger;
  const reissues = Number(payload?.reissueCount) || 0;
  return Math.max(ledger, Math.min(reissues, MAX_LICENSE_TRANSFERS));
}

/** تسجيل نقلة — بتزيد بس، وعمرها ما تنزل */
export async function recordLicenseTransfer(code: string): Promise<number> {
  const ledger = await readTransferLedger();
  const key = transferCodeKey(code);
  const next = (ledger[key] || 0) + 1;
  ledger[key] = next;
  await writeTransferLedger(ledger);
  return next;
}

export async function verifyMobileLicenseCode(
  code: string,
  currentMachineId: string,
  // خيارات حقيقية بتشتغل في الإنتاج:
  //   adoptMachineId — تبنّي هوية الكود على جهاز مفيهوش هوية (إعادة تثبيت)
  // ومفاتيح/منتجات بديلة — للاختبار فقط، ومقفولة بره NODE_ENV=test.
  options?: { adoptMachineId?: boolean; products?: AcceptedProduct[]; publicKeyHex?: string; productId?: string }
): Promise<MobileLicenseResult> {
  // التبنّي **مش** إعداد اختبار: لازم يشتغل في البناء المسلَّم.
  const adoptMachineId = options?.adoptMachineId === true;
  const override = TEST_KEY_OVERRIDE ? options : undefined;
  if (!code || typeof code !== 'string') {
    return { valid: false, message: 'كود التفعيل فارغ' };
  }

  const trimmed = code.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== CODE_PREFIX) {
    return { valid: false, message: 'صيغة كود التفعيل غير صحيحة' };
  }

  let payloadStr: string, signature: Uint8Array;
  try {
    payloadStr = new TextDecoder().decode(base64UrlDecode(parts[1]));
    signature = base64UrlDecode(parts[2]);
  } catch {
    return { valid: false, message: 'تعذّر قراءة كود التفعيل' };
  }

  // نجرب كل مفتاح مقبول لحد ما التوقيع يتحقق: التوقيع هو إثبات الأصالة
  const products: AcceptedProduct[] = override?.products
    || (override?.publicKeyHex
      ? [{ productId: override.productId || PRODUCT_ID, publicKeyHex: override.publicKeyHex, label: 'اختبار' }]
      : ACCEPTED_PRODUCTS);
  let matched: AcceptedProduct | null = null;
  try {
    const messageBytes = new TextEncoder().encode(payloadStr);
    for (const candidate of products) {
      const ok = await verifyAsync(signature, messageBytes, hexToBytes(candidate.publicKeyHex));
      if (ok) { matched = candidate; break; }
    }
  } catch {
    matched = null;
  }
  if (!matched) {
    return { valid: false, message: 'التوقيع غير صالح — كود مزوّر أو تالف' };
  }

  const payload = decodePayload(payloadStr);
  if (!payload) {
    return { valid: false, message: 'بيانات الكود غير مكتملة' };
  }

  // U-017: كود تاريخ إصداره في المستقبل البعيد عن الساعة الرتيبة = ساعة
  // مترجعة أو كود ملعوب فيه — بنرفض بدل ما نفتح على وقت مش موثوق.
  // (تسامح يومين لاختلاف توقيت البائع/السفر.)
  const issuedMs = Date.parse(payload.issuedAt);
  if (Number.isFinite(issuedMs) && issuedMs > monotonicNowMs() + 2 * 24 * 60 * 60 * 1000) {
    return { valid: false, reason: 'issued-in-future', message: 'تاريخ إصدار الكود في المستقبل — راجع تاريخ وساعة الجهاز وبعدين جرّب تاني.' };
  }

  // الكود لازم يكون لمنتج من المنتجات المقبولة، ومفتاحه هو اللي وقّع
  if (payload.productId !== matched.productId) {
    return { valid: false, message: 'هذا الكود لا يخص هذا البرنامج' };
  }

  // AGP-187 (v4): الكود الموقّع بيخص **العتاد** اللي اتصدر له، مش ملف هوية.
  // نسخ مجلد المستندات (هوية + سجل + مفتاح) مع بيانات التطبيق على تليفون تاني
  // كان بيخلي الهوية المحفوظة تتبنّى، والترخيص الدائم يفتح بصمت على أي عدد
  // أجهزة. القاعدة: الفتح الصامت لازم يكون لهوية العتاد نفسه؛ أي هوية تانية
  // بتمشي بمسار التبنّي الصريح (كود + عدّاد نقلات، الحد 3).
  if (!adoptMachineId) {
    const hw = await getHardwareDerivedId().catch(() => '');
    // الربط بيتطبق لما التحقق بيحصل على **هوية الهاتف** نفسها (مش على بصمة
    // سطح المكتب اللي ليها نظامها). ولو المنصة مش بتوفّر معرّف عتاد، ما فيش
    // ربط نقدر نتحقق منه ⇒ السلوك القديم.
    const mobileId = await getMobileDeviceId().catch(() => '');
    const hwAvailable = await hasHardwareIdentifier().catch(() => false);
    const onMobileIdentity = !!mobileId && currentMachineId === mobileId;
    const adoptedHere = payload.machineId !== hw && (await isAdoptedOnThisHardware(payload.machineId).catch(() => false));
    if (onMobileIdentity && hwAvailable && hw && payload.machineId !== hw && !adoptedHere) {
      return {
        valid: false,
        reason: 'other-device',
        message: 'هذا الكود مخصص لجهاز آخر — الترخيص مش بيتنقل بنسخ الملفات. ادخل الكود على الجهاز ده (تبنّي).'
      };
    }
  }

  // تبنّي صريح على جهاز هويته المحفوظة = هوية الكود (نسخة احتياطية كاملة):
  // المسار العادي تحت مش هيتحرك لأن المعرّفين متساويين، فالنقلة بتتحسب هنا.
  if (adoptMachineId && payload.machineId === currentMachineId) {
    const hw = await getHardwareDerivedId().catch(() => '');
    if (hw && payload.machineId !== hw) {
      const used = effectiveTransfersUsed(await licenseTransfersUsed(trimmed), payload);
      if (used >= MAX_LICENSE_TRANSFERS) {
        return {
          valid: false,
          reason: 'transfer-limit',
          message: `الترخيص ده اتنقل ${used} مرات على الجهاز ده — الحد الأقصى ${MAX_LICENSE_TRANSFERS} نقلات. للاسترجاع على جهاز تاني كلّم البائع.`
        };
      }
      try { await recordLicenseTransfer(trimmed); } catch { /* العداد مش حرج للفتح */ }
    }
  }

  if (payload.machineId !== currentMachineId) {
    // إعادة التثبيت بتمسح هوية الجهاز على الهاتف (Device.getId بيتغيّر)، فكود
    // مدى الحياة السليم بيبان «جهاز آخر». لو الجهاز لسه مفيهوش هوية محفوظة
    // خالص، وبنتحقق من توقيع الكود، بنتبنّى المعرّف اللي الكود اتصدر له —
    // ده اللي بيخلي نفس الكود السليم يشتغل بعد إعادة التثبيت من غير كود جديد.
    // (مش بنعمل ده لو فيه هوية محفوظة، عشان الكود مايتنقلش لجهاز تاني شغّال.)
    if (adoptMachineId) {
      // AGP-186: حد النقلات بيتقاس على عداد مستقل عن بيانات التطبيق.
      // AGP-187 (تدقيق): «النقلة» = الترخيص راح **جهاز تاني** — مش أي تبنّي.
      // فمابنحسبش نقلة لو الكود اتصدر لهوية **العتاد ده** نفسه، أو لهوية اتسجلت
      // على الجهاز ده قبل كده (إعادة تثبيت/استعادة على نفس التليفون). غير كده
      // = نقلة حقيقية بتتحسب وبتتحاكم على الحد.
      // v4: المرجع هو **هوية العتاد** بس. سجل الهوية بيتنسخ مع ملفات المستندات،
      // فما ينفعش يشهد إن الترخيص على نفس الجهاز (كان بيسمح بنسخة احتياطية
      // كاملة على تليفون تاني بتبنّي بلا نقلة). إعادة التثبيت العادية على أندرويد
      // بتحافظ على `Device.getId()` (مربوط بمفتاح التوقيع + الجهاز + المستخدم)،
      // فحالتها `payload.machineId === hardwareId` ⇒ صفر نقلات.
      const hardwareId = await getHardwareDerivedId().catch(() => '');
      const sameDevice = !!hardwareId && payload.machineId === hardwareId;
      const countsAsTransfer = !sameDevice;
      if (countsAsTransfer) {
        const used = effectiveTransfersUsed(await licenseTransfersUsed(trimmed), payload);
        if (used >= MAX_LICENSE_TRANSFERS) {
          return {
            valid: false,
            reason: 'transfer-limit',
            message: `الترخيص ده اتنقل ${used} مرات على الجهاز ده — الحد الأقصى ${MAX_LICENSE_TRANSFERS} نقلات. للاسترجاع على جهاز تاني كلّم البائع.`
          };
        }
      }
      // التبنّي مش بيعيد الحياة لكود منتهي: لازم نتحقق من النوع والصلاحية
      // بنفس قواعد المسار العادي قبل ما نعتبره ترخيصاً سارياً.
      if (payload.type === 'PERM') {
        if (countsAsTransfer) { try { await recordLicenseTransfer(trimmed); } catch { /* العداد مش حرج للفتح */ } }
        return { valid: true, type: 'permanent', message: 'تم استرجاع الترخيص على الجهاز ده',
          payload, adoptedMachineId: payload.machineId };
      }
      if (payload.type === 'YEAR') {
        if (!/^\d{8}$/.test(payload.expiry)) {
          return { valid: false, reason: 'bad-expiry', message: 'تاريخ انتهاء غير صالح' };
        }
        const expStr = `${payload.expiry.slice(0, 4)}-${payload.expiry.slice(4, 6)}-${payload.expiry.slice(6, 8)}`;
        const expDate = new Date(expStr + 'T23:59:59');
        if (isNaN(expDate.getTime()) || expDate.getTime() < monotonicNowMs()) {
          return { valid: false, reason: 'expired', message: 'الترخيص ده انتهت صلاحيته بتاريخ ' + expStr + ' — إعادة التثبيت مش بتجدده.' };
        }
        if (countsAsTransfer) { try { await recordLicenseTransfer(trimmed); } catch { /* العداد مش حرج للفتح */ } }
        return { valid: true, type: 'yearly', expiresAt: expDate.toISOString(),
          message: 'تم استرجاع الترخيص على الجهاز ده', payload, adoptedMachineId: payload.machineId };
      }
      const adoptDays = parseDaysType(payload.type, payload.expiry);
      if (adoptDays !== null) {
        const startMs = await daysActivationStartMs(trimmed);
        const expDate = new Date(startMs + adoptDays * 24 * 60 * 60 * 1000);
        if (expDate.getTime() < monotonicNowMs()) {
          return { valid: false, reason: 'expired', message: 'الترخيص ده انتهت صلاحيته — إعادة التثبيت مش بتجدده.' };
        }
        if (countsAsTransfer) { try { await recordLicenseTransfer(trimmed); } catch { /* العداد مش حرج للفتح */ } }
        return { valid: true, type: 'yearly', expiresAt: expDate.toISOString(),
          message: 'تم استرجاع الترخيص على الجهاز ده', payload, adoptedMachineId: payload.machineId };
      }
      return { valid: false, message: 'نوع ترخيص غير معروف' };
    }
    return { valid: false, message: 'هذا الكود مخصص لجهاز آخر. تأكد من إرسال معرّف الجهاز الصحيح.' };
  }

  if (payload.type === 'PERM') {
    return { valid: true, type: 'permanent', message: 'ترخيص دائم صالح', payload };
  }

  if (payload.type === 'YEAR') {
    if (!/^\d{8}$/.test(payload.expiry)) {
      return { valid: false, message: 'تاريخ انتهاء غير صالح' };
    }
    const expStr = `${payload.expiry.slice(0, 4)}-${payload.expiry.slice(4, 6)}-${payload.expiry.slice(6, 8)}`;
    const expDate = new Date(expStr + 'T23:59:59');
    if (isNaN(expDate.getTime())) {
      return { valid: false, message: 'تاريخ انتهاء غير صالح' };
    }
    if (expDate.getTime() < monotonicNowMs()) {
      return { valid: false, message: 'انتهت صلاحية هذا الترخيص بتاريخ ' + expStr };
    }
    return {
      valid: true,
      type: 'yearly',
      expiresAt: expDate.toISOString(),
      message: 'ترخيص سنوي صالح حتى ' + expStr,
      payload
    };
  }

  const days = parseDaysType(payload.type, payload.expiry);
  if (days !== null) {
    const startMs = await daysActivationStartMs(trimmed);
    const expDate = new Date(startMs + days * 24 * 60 * 60 * 1000);
    if (expDate.getTime() < monotonicNowMs()) {
      return { valid: false, reason: 'expired', message: 'انتهت صلاحية هذا الترخيص بتاريخ ' + localDateString(expDate) };
    }
    return {
      valid: true,
      type: 'yearly',
      expiresAt: expDate.toISOString(),
      message: `ترخيص لمدة ${days} يوم صالح حتى ` + localDateString(expDate),
      payload
    };
  }

  return { valid: false, message: 'نوع ترخيص غير معروف' };
}

/** E-02: حد نقلات الترخيص بين الأجهزة — كل نقلة بتحتاج موافقة صريحة وبتتسجل */
export const MAX_LICENSE_TRANSFERS = 3;

export interface LicenseTransferCheck {
  /** مسموح نكمل التحقق بالتبنّي */
  ok: boolean;
  /** محتاج موافقة صريحة من المستخدم الأول */
  needsConfirm: boolean;
  /** رسالة تتعرض للمستخدم (سبب الرفض أو نص السؤال) */
  message?: string;
  transfersLeft: number;
}

/**
 * E-02/B3: بوّابة نقل الترخيص. أي تبنّي لهوية تانية (حتى على جهاز جديد
 * بلا هوية محفوظة) ⇒ موافقة صريحة + تسجيل في سجل التدقيق. وبعد
 * MAX_LICENSE_TRANSFERS نقلة ⇒ رفض برسالة تسمّي الحد، عشان الكود مايبقاش
 * شغّال على أي عدد أجهزة.
 */
/**
 * قراءة معرّف جهاز الكود بلا تحقق توقيع — لبوابة النقل بس (تفعيل مطابق
 * على نفس الجهاز ما يتحجبش بعدّاد التدقيق قبل فحص الكود). التحقق الحقيقي
 * بالتوقيع في verifyMobileLicenseCode هو الحكم، فتزوير القراءة دي ما بيفتحش حاجة.
 */
export function peekLicenseMachineId(code: string): string {
  try {
    const parts = String(code || '').trim().split('.');
    if (parts.length !== 3 || parts[0] !== CODE_PREFIX) return '';
    const payload = decodePayload(new TextDecoder().decode(base64UrlDecode(parts[1])));
    return payload?.machineId || '';
  } catch { return ''; }
}

export function checkLicenseTransfer(opts: {
  hasStoredIdentity: boolean;
  /** B3/M-059: من عدّاد النقلات المستقل (licenseTransfersUsed) — مش من سجل التدقيق القابل للمسح/الاستعادة */
  previousTransfers: number;
  confirmed?: boolean;
  /** الكود مخصص لهوية الجهاز الحالي نفسها — تفعيل مطابق، مش نقلة */
  sameDeviceIdentity?: boolean;
  /** B3/M-053: الكود لهوية تانية غير هوية الجهاز الحالي (تبنّي) — تأكيد صريح دايماً حتى على جهاز جديد بلا هوية محفوظة */
  adoptionToOtherIdentity?: boolean;
}): LicenseTransferCheck {
  const prev = Math.max(0, Math.floor(Number(opts.previousTransfers) || 0));
  const left = Math.max(0, MAX_LICENSE_TRANSFERS - prev);
  // U-014: بلوغ الحد كان بيمنع حتى تفعيلاً شرعياً مطابقاً على نفس الجهاز
  // قبل فحص الكود أصلاً.
  if (opts.sameDeviceIdentity) return { ok: true, needsConfirm: false, transfersLeft: left };
  // حد العدّاد بيتحاكم نهائياً في verifyMobileLicenseCode (بيفرّق نفس
  // العتاد بعد إعادة تثبيت عن جهاز تاني). البوابة بتوقّف بدري بس لما
  // فيه هوية محفوظة، عشان ما تحبسش استرجاع نفس الجهاز بهوية ضايعة.
  if (opts.hasStoredIdentity && prev >= MAX_LICENSE_TRANSFERS) {
    return {
      ok: false, needsConfirm: false, transfersLeft: 0,
      message: `الترخيص ده اتنقل ${prev} مرات على الجهاز ده — الحد الأقصى ${MAX_LICENSE_TRANSFERS} نقلات. للاسترجاع على جهاز تاني كلّم البائع.`
    };
  }
  // B3/M-053: التبنّي على جهاز جديد كان بيعدّي صامت بتأكيد واحد ضمني.
  // بلا خادم مفيش حد كلي لعدد الأجهزة (كل جهاز جديد عدّاده بيبدأ صفر)،
  // فاللي نقدر نقفله هنا: مفيش تبنّي صامت أبداً — تأكيد صريح بيسمّي إنها
  // نقلة بتتحسب في عدّاد الجهاز، والتدقيق سجل مش مصدر حد (M-059).
  if ((opts.hasStoredIdentity || opts.adoptionToOtherIdentity) && !opts.confirmed) {
    return {
      ok: false, needsConfirm: true, transfersLeft: left,
      message: 'الكود ده اتصدر لهوية جهاز تانية.\n\n' +
        'لو ده تليفونك الجديد أو بعد إعادة تثبيت، أكّد نقل الترخيص للجهاز ده. ' +
        'النقلة بتتحسب في عدّاد نقلات الجهاز (الحد ' + MAX_LICENSE_TRANSFERS + ' على الجهاز الواحد) وبتتسجل في سجل التدقيق.\n\nتنقل الترخيص؟'
    };
  }
  return { ok: true, needsConfirm: false, transfersLeft: left };
}
