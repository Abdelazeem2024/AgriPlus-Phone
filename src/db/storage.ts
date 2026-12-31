import type {
  Customer, Representative, Product, Invoice, Collection, Return,
  StockReceipt, Payment, StockMovement, RepresentativeReturn,
  CompanySettings, LicenseInfo, AuditLog, InventoryLayer, OpeningStockDoc, Expense, RequestLedgerEntry
} from '../types';
import { decideSave, SAVE_REFUSED_MESSAGE } from '../lib/saveBaseline';
import { generateId, normalizeDateStr, localDateString } from '../lib/utils';
import { migrateLegacyPaidField, invoicePaidTotal, invoiceRemaining, legacyPaidOnInvoice, invoiceOverpaid, buildInvoicePaymentIndex, invoiceRemainingFromIndex, invoiceOverpaidFromIndex, legacyPaidFromIndex } from '../lib/invoicePayments';
import { migrateLegacyReceiptPayments } from '../lib/receiptPayments';
import { isCapacitorNative, loadFromCapacitor, saveToCapacitor, saveToCapacitorData, markCapacitorBaselineUnknown, isKeystoreDecryptError, KEYSTORE_DECRYPT_FAILED_MESSAGE, newWriteToken, getSessionBaseline as getCapacitorBaseline, getSessionBaselineToken as getCapacitorBaselineToken } from './capacitorDb';
import { getMobileDeviceId, rememberLicenseWitness } from '../lib/mobileDeviceId';
import { withIntegrity, withIntegrityLegacy, verifyIntegrity, canonicalJson, computeIntegrityHash, computeIntegrityHashV2, INTEGRITY_V2_PREFIX, freezeDeep, isDeepFrozen } from '../lib/dataIntegrity';
import { linkLegacyRows, type LegacyLinkReport } from '../lib/legacyLink';
import { verifyMobileLicenseCode, readTransferLedgerCounts, mergeTransferLedgerCounts, readDaysAnchors, mergeDaysAnchors } from '../lib/mobileLicense';
import { mergeUsedTransferTokens, mergeTransferredOut, readUsedTransferTokenHashes, readTransferredOut } from '../lib/licenseTransfer';
// AGP-189 (r59): أنكور بداية التجربة — مصدر تاني أقدم من trialStart في الملف
import { trialAnchorStartMs, hydrateTrialAnchor, readTrialAnchor, mergeTrialAnchor, monotonicNowMs } from '../lib/trialAnchor';
import { validateImportData, describeImportProblems, normalizeImportAmounts, normalizeImportAliases, sectionLabelAr, type ImportProblem } from './importValidation';
import { encodeBackupEnvelope, encodeBackupEnvelopeParts, decodeBackupEnvelope, isBackupEnvelope, backupEnvelopeNeedsPassword, BackupEnvelopeError, type BackupKind } from '../lib/backupEnvelope';
import { invoiceSeqFloorByDay } from '../lib/utils';
import { verifyPassword, isDefaultPassword } from '../lib/password';
import { scrubInternalBackupJson, isEncryptedEnvelope, decryptTextAtRest, protectInternalBackupJson, protectInternalBackupParts, encryptTextPartsAtRest, unprotectInternalBackupJson, scrubCorruptRawText } from '../lib/atRestCrypto';
import { writeChunkedLocal, readChunkedLocal, deleteChunkedLocal, chunkedLocalBytes, isChunkKey, boundParts } from '../lib/chunkedLocalBackup';
import { mergeLockAttempts } from '../lib/appLock';
import { readProfitAttemptState, mergeProfitAttemptState } from '../lib/profitGate';
import { sanitizeLogoSource } from '../lib/imageSources';
import { stringifyJsonParts } from '../lib/jsonParts';
import { rebuildMissingStock, reconcileStockLayers } from '../lib/importStockRebuild';
import { repairOrphanProducts, alignRepairedStock, describeRepairedProducts, collectProductRefs, type RepairedProduct } from '../lib/orphanProducts';
import { licenseExpiryMs } from '../lib/licenseExpiry';

/** AGP-091 (P-039 / U-042): رقم إصدار مخطط بيانات الهاتف.
 *  الترحيلات الشكلية كانت بتعمل كل تحميل بلا علامة اكتمال، وفشل كتابتها صامت.
 *  القاعدة: ترحيل واحد مختوم برقم إصدار + علامة اكتمال على القرص + فشل مسموع. */
export const SCHEMA_VERSION = 2;

/**
 * هل البيانات دي محتاجة ترحيل شكل؟ (رقم إصدار أقدم أو غايب/غير رقمي)
 * U-042: رقم **أحدث** من البرنامج (بيانات من نسخة أجدد) مش «ترحيل» —
 * كان بيتعامل كترحيل وبيتختم برقم أقدم (تخفيض صامت يخفي إن البيانات من
 * نسخة أجدد، وحقولها الجديدة ممكن تتفهم غلط). الأحدث: الرقم يفضل زي ما هو
 * في كل كتابة، وبيتبلّغ في لافتة التحميل، والحقول غير المعروفة بتفضل
 * محفوظة بالانتشار (spread) في التطبيع.
 */
function needsSchemaMigration(data: any): boolean {
  const v = Number(data && (data as any).schemaVersion);
  return !Number.isFinite(v) || v < SCHEMA_VERSION;
}

/** رقم مخطط أعلى من البرنامج — يفضل محفوظًا لا يُخفَّض أبدًا (U-042) */
export function preservedSchemaVersion(data: any): number {
  const v = Number(data && (data as any).schemaVersion);
  return Number.isFinite(v) && v > SCHEMA_VERSION ? v : SCHEMA_VERSION;
}

function noteNewerSchema(data: any): void {
  const v = Number(data && (data as any).schemaVersion);
  if (Number.isFinite(v) && v > SCHEMA_VERSION && !lastIntegrityNotice) {
    lastIntegrityNotice =
      `البيانات دي من نسخة أحدث من البرنامج (مخطط ${v} والبرنامج ده مخطط ${SCHEMA_VERSION}). `
      + 'الشغل شغال والبيانات مش هتتخفّض، بس الأفضل تحدّث البرنامج قبل ما تسجّل شغل جديد.';
  }
}

const STORAGE_KEY = 'agri-plus-data';

/**
 * Band B/U-08: مرآة الهاتف بيانات وصفية فقط (≤1MB دائماً).
 * كانت مرآة كاملة مجرّدة الأسرار بتنافس على حصة localStorage (~5MB)
 * فتمتلئ وتكسر الحفظ نفسه عند عشرات آلاف الفواتير، وكل حفظة بتعيد
 * تسلسل/تجريد/ختم المحل كله للمرآة. دلوقتي على الهاتف: قاعدة SQLite
 * هي الأصل وتتفتح أولاً، والمرآة فيها savedAt/revision/writeToken/
 * عدّادات/إعدادات بلا أسرار وحالة تفعيل بلا كود — كفاية لبوابات
 * «نسخة أحدث» والفتح الأول، ومفيش بيانات محل صريحة فيها أصلاً.
 * على الويب/سطح المكتب المرآة ممكن تكون المخزن الوحيد فبتفضل كاملة.
 * مرآة كاملة قديمة على الهاتف لسه بتتقرأ (ترحيل) وأول حفظة بتحوّلها.
 */
export const MIRROR_META_MARKER = '__agriMirrorMeta';
const MIRROR_META_MAX_BYTES = 900 * 1024;
let mirrorMetaCounts: Record<string, number> | null = null;
export function isMirrorMetaOnly(): boolean { return mirrorMetaCounts !== null; }
export function getMirrorMetaCounts(): Record<string, number> | null { return mirrorMetaCounts; }

function mirrorMetaJson(data: any): string {
  const counts: Record<string, number> = {};
  for (const k of ['customers', 'representatives', 'products', 'invoices', 'collections',
    'returns', 'stockReceipts', 'representativeReturns', 'payments', 'stockMovements',
    'openingStockDocs', 'inventoryLayers', 'auditLogs', 'expenses', 'customerSettlements']) {
    counts[k] = Array.isArray(data?.[k]) ? data[k].length : 0;
  }
  const settings: any = { ...(data?.settings || {}) };
  delete settings.profitPassword;
  delete settings.lastMobileBackupPasswordHash;
  delete settings.appLockPinHash;
  delete settings.inviteCode;
  const meta: any = {
    [MIRROR_META_MARKER]: 1,
    savedAt: data?.savedAt, revision: data?.revision, writeToken: data?.writeToken,
    schemaVersion: data?.schemaVersion, counts,
    trialStart: data?.trialStart, trialPeriodDays: data?.trialPeriodDays,
    settings,
    license: {
      activated: !!data?.license?.activated,
      type: data?.license?.type || 'trial',
      machineId: data?.license?.machineId || '',
      expiresAt: data?.license?.expiresAt,
      activatedAt: data?.license?.activatedAt
    }
  };
  let json = JSON.stringify(meta);
  if (json.length > MIRROR_META_MAX_BYTES) {
    // شعار ضخم هو المتهم الوحيد الممكن — المرآة الوصفية ما تحملوش
    delete meta.settings.logo;
    json = JSON.stringify(meta);
  }
  if (json.length > MIRROR_META_MAX_BYTES) {
    meta.settings = { name: settings.name || '', currency: settings.currency || 'ج.م' };
    json = JSON.stringify(meta);
  }
  return json;
}

function mirrorJson(data: unknown): string {
  if (isCapacitorNative()) return mirrorMetaJson(data as any);
  return JSON.stringify(data);
}

export function isMirrorMeta(raw: unknown): boolean {
  return !!raw && typeof raw === 'object' && (raw as any)[MIRROR_META_MARKER] === 1;
}

/** بيانات مؤقتة من مرآة وصفية — أقسام فاضية لحد ما القاعدة تتفتح أولاً */
function dataFromMirrorMeta(meta: any): AppData {
  const base = getDefaultData();
  return {
    ...base,
    settings: { ...defaultSettings, ...(meta.settings || {}), profitPassword: '' },
    license: { ...defaultLicense, ...(meta.license || {}) },
    trialStart: meta.trialStart || base.trialStart,
    trialPeriodDays: meta.trialPeriodDays,
    savedAt: meta.savedAt,
    ...({ revision: meta.revision, writeToken: meta.writeToken, schemaVersion: meta.schemaVersion } as any)
  } as AppData;
}

/**
 * Band B/U-08: سقف البيانات — تحذير قبل السقف بكتير، ووضع آمن
 * (قراءة + تصدير + أرشفة) عند السقف بدل ما البيع يقف فجأة في نص الشغل.
 * العتبات بالفاتورة والحجم المقدّر معاً لأن بايت الفاتورة بيتحرك حسب
 * بنودها. الاستيراد/الأرشفة/الحذف ما بيتمنعوش في الوضع الآمن؛ اللي
 * بيتمنع هو نمو الفواتير فوق السقف لحد الأرشفة.
 */
export const DATA_WARN_INVOICES = 80000;
export const DATA_SAFE_INVOICES = 200000;
export const DATA_WARN_EST_BYTES = 48 * 1024 * 1024;
export const DATA_SAFE_EST_BYTES = 128 * 1024 * 1024;
export interface DataCeilingState {
  level: 'ok' | 'warn' | 'safe';
  invoices: number;
  estimatedBytes: number;
  message: string;
}
/**
 * E1029+E1030 (بند 11): تقدير الحجم بمكوّنات جمعية صادقة.
 * الأرضية (ذاكرة كائن لكل سجل) والهيكل (مفاتيح/كائنات/مصفوفات من
 * مرور عام على كل قسم وسطر) تقديران لنفس كلفة الكائنات — بناخد
 * الأكبر منهما عشان ما نعدّش الكائن مرتين. أما حمولة النصوص
 * (شعار/صورة/اسم/ملاحظات/إعدادات) فهي بايتات حقيقية فوق كلفة
 * الكائن، وبتتجمع دائمًا: كان التقدير الأكبر بين الأرضية ومجموع
 * النصوص، فشعار +500,000 فوق أرضية 136.4 مليون أعاد فرق صفر
 * وعدّى في الوضع الآمن. دلوقتي أي حرف نصي جديد يزوّد التقدير
 * بحرفه بالضبط، فوق أي أرضية وفي محل صغير أو كبير على السواء.
 */
interface DataByteComponents {
  floor: number; structural: number; stringBytes: number; estimate: number;
  /** E1031: فائض الفروع النظامية المتخطاة فوق سقفها — لا إعفاء بلا حد */
  skippedExcess: number; skippedStringExcess: number;
}
/** E1031 (بند 11): بايتات UTF-8 الحقيقية لا عدد حروف JS — شعار عربي
 * 5000 حرف كان يزوّد التقدير 5000 وبايتاته 10000، فالسقف يتأخر مع
 * نص عربي كثيف. بلا تخصيص TextEncoder على نصوص ضخمة. */
export function utf8ByteLength(v: string): number {
  let bytes = 0;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < v.length) {
      const d = v.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { bytes += 4; i++; }
      else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}
// أقسام/حقول نظامية محدودة لا تُحسب نموًّا للمستخدم في قياس النمو
// **داخل سقفها**: التدقيق والحركات والطبقات مشتقة من العملية نفسها
// (حذف/تصحيح بيولّدها)، والترخيص وكلمات المرور وبيانات النسخ حقول
// محدودة لازم تفضل شغالة في الوضع الآمن (تفعيل/تعيين كلمة/نسخ
// يومي). E1031: الإعفاء كان بلا حد — inviteCode/تجزئة استرجاع/أي
// *Id/costSlices بـ500 ألف حرف عبر المتجر اتحفظت في الوضع الآمن.
// دلوقتي كل فرع متخطى له سقف بايتات، وأي نص مفرد فوق 16384 بايت
// داخل فرع متخطى فائضه نمو مهما كان الفرع، فلا باب بلا بوابة.
const GROWTH_SKIP_TOP = new Set(['auditLogs', 'stockMovements', 'inventoryLayers', 'requestLedger',
  'license', 'trialStart', 'trialPeriodDays', 'savedAt', 'revision', 'writeToken',
  'integrityHash', 'schemaVersion']);
const GROWTH_SKIP_KEYS = new Set(['id', 'createdAt', 'updatedAt', 'timestamp',
  'savedAt', 'integrityHash', 'writeToken', 'profitPassword', 'profitRecoveryHash',
  'appLockPinHash', 'inviteCode', 'lastMobileBackupDate', 'lastMobileBackupPasswordHash',
  'licenseCode', 'pendingLicenseCode', 'machineId', 'requestId',
  // شرائح التكلفة هوية محاسبية مشتقة يعيد النظام بناءها في تصحيح
  // سعر/تكلفة — نصوصها (مصدر/تاريخ) مش نمو مستخدم داخل سقفها.
  'costSlices']);
const SKIPPED_STRING_CAP = 16384;
function skippedAllowance(key: string, top: boolean): number {
  if (top && key === 'auditLogs') return 5000 * 1024; // سقف التدقيق × كيلوبايت للسطر
  if (top && key === 'requestLedger') return 4 * 1024 * 1024; // سجل منع تكرار محدود في المتجر
  if (top && (key === 'stockMovements' || key === 'inventoryLayers')) return 8 * 1024 * 1024;
  if (top && key === 'license') return 16384;
  if (key === 'costSlices') return 65536;
  if (key === 'inviteCode' || key === 'profitRecoveryHash' || key === 'profitPassword'
    || key === 'appLockPinHash' || key === 'lastMobileBackupPasswordHash'
    || key === 'licenseCode' || key === 'pendingLicenseCode') return 1024;
  if (key === 'id' || key === 'requestId' || key === 'machineId' || key.endsWith('Id')) return 512;
  return 1024;
}
function dataByteComponentsIterative(data: any, forGrowth = false): DataByteComponents {
  // أرضية لكل سجل (ذاكرة كائنات JS) — سجل فارغ الشكل لسه بياكل ذاكرة
  const n = (k: string) => (Array.isArray(data?.[k]) ? data[k].length : 0);
  const invoiceLines = (Array.isArray(data?.invoices) ? data.invoices : [])
    .reduce((a: number, inv: any) => a + (Array.isArray(inv?.items) ? inv.items.length : 0), 0);
  const floor = n('invoices') * 800 + invoiceLines * 140 + n('customerSettlements') * 220
    + n('openingStockDocs') * 600 + n('collections') * 220 + n('returns') * 500
    + (forGrowth ? 0 : n('stockMovements') * 180 + n('inventoryLayers') * 160 + n('auditLogs') * 220)
    + n('customers') * 260 + n('products') * 300 + n('stockReceipts') * 600
    + n('representativeReturns') * 500 + n('payments') * 220 + n('expenses') * 180;
  let structural = 0;
  let stringBytes = 0;
  interface SkippedBranch { bytes: number; stringExcess: number; allowance: number }
  const branches: SkippedBranch[] = [];
  let scalarSkippedExcess = 0;
  // مكدسات متوازية بلا كائن لكل عقدة — التقدير بيمر على المحل كله
  // في كل حفظة، وتخصيص كائن لكل سجل كان بيبطّأ الحفظ نفسه.
  const vStack: any[] = [data];
  const keyStack: string[] = [''];
  const topStack: boolean[] = [true];
  const branchStack: Array<SkippedBranch | null> = [null];
  const seen = new Set<any>();
  const keyBytesCache = new Map<string, number>();
  while (vStack.length) {
    const v = vStack.pop();
    const key = keyStack.pop()!;
    const top = topStack.pop()!;
    let branch = branchStack.pop()!;
    if (forGrowth && !branch && key
      && ((top && GROWTH_SKIP_TOP.has(key)) || GROWTH_SKIP_KEYS.has(key) || key.endsWith('Id'))) {
      if (typeof v === 'string') {
        // حقل نظامي مفرد: سقفه هو حدّه، وفائضه نمو مسمّى فورًا
        const excess = utf8ByteLength(v) - skippedAllowance(key, top);
        if (excess > 0) scalarSkippedExcess += excess;
        continue;
      }
      if (v == null || typeof v !== 'object') continue;
      branch = { bytes: 0, stringExcess: 0, allowance: skippedAllowance(key, top) };
      branches.push(branch);
    }
    if (typeof v === 'string') {
      const bytes = utf8ByteLength(v) + 2;
      if (branch) {
        branch.bytes += bytes;
        if (bytes - 2 > SKIPPED_STRING_CAP) branch.stringExcess += bytes - 2 - SKIPPED_STRING_CAP;
      } else stringBytes += bytes;
      continue;
    }
    if (v == null || typeof v === 'number' || typeof v === 'boolean') {
      if (branch) branch.bytes += 8; else structural += 8;
      continue;
    }
    if (typeof v !== 'object') continue;
    if (seen.has(v)) continue;
    seen.add(v);
    if (Array.isArray(v)) {
      if (branch) branch.bytes += 16 + v.length * 8; else structural += 16 + v.length * 8;
      for (let i = 0; i < v.length; i++) {
        vStack.push(v[i]); keyStack.push(key); topStack.push(false); branchStack.push(branch);
      }
    } else {
      if (branch) branch.bytes += 32; else structural += 32;
      const isTop = v === data;
      for (const k in v) {
        const val = v[k];
        if (val === undefined || typeof val === 'function' || typeof val === 'symbol') continue;
        let kb = keyBytesCache.get(k);
        if (kb === undefined) { kb = utf8ByteLength(k) + 4; keyBytesCache.set(k, kb); }
        if (branch) branch.bytes += kb; else structural += kb;
        // مفاتيح القسم العلوي تتوسم top عشان أقسام النظام تتخطى كلها
        vStack.push(val); keyStack.push(k); topStack.push(isTop); branchStack.push(branch);
      }
    }
  }
  let skippedExcess = scalarSkippedExcess;
  let skippedStringExcess = scalarSkippedExcess;
  for (const b of branches) {
    skippedExcess += Math.max(Math.max(0, b.bytes - b.allowance), b.stringExcess);
    skippedStringExcess += b.stringExcess;
  }
  return {
    floor, structural, stringBytes, skippedExcess, skippedStringExcess,
    estimate: Math.max(floor, structural) + stringBytes + skippedExcess
  };
}

/**
 * بند 6: مكوّنات الحجم تفاضلياً — مكوّن كل كائن/صف مجمّد يتحسب مرة
 * ويتخزن بهويته وسياقه، والحفظة تجمع مكوّنات الأقسام بلا مسح المحل.
 * غير المجمّد يتحسب طازجاً ولا يدخل الكاش. النتيجة مطابقة للمسح
 * التكراري القديم في بيانات البرنامج (لا كائنات مشتركة بين الأقسام —
 * الاستيراد JSON والمتجر بينسخ الصفوف)؛ كائن مشترك برمجياً بين قسمين
 * يُحسب في كل قسم: تقدير أشدّ لا أخفّ، فالسقف لا يتأخر أبداً.
 */
interface ByteComp {
  structural: number; stringBytes: number;
  skippedExcess: number; skippedStringExcess: number;
  branchBytes: number; branchStringExcess: number;
}
const zeroComp = (): ByteComp => ({
  structural: 0, stringBytes: 0, skippedExcess: 0, skippedStringExcess: 0,
  branchBytes: 0, branchStringExcess: 0
});
const byteCompCache = new WeakMap<object, Map<string, ByteComp>>();
const keyBytesMemo = new Map<string, number>();
function keyBytes(k: string): number {
  let kb = keyBytesMemo.get(k);
  if (kb === undefined) { kb = utf8ByteLength(k) + 4; keyBytesMemo.set(k, kb); }
  return kb;
}
function addComp(into: ByteComp, from: ByteComp): void {
  into.structural += from.structural;
  into.stringBytes += from.stringBytes;
  into.skippedExcess += from.skippedExcess;
  into.skippedStringExcess += from.skippedStringExcess;
  into.branchBytes += from.branchBytes;
  into.branchStringExcess += from.branchStringExcess;
}
function byteCompValue(
  v: any, key: string, top: boolean, forGrowth: boolean,
  inBranch: boolean, seen: Set<any>, depth: number
): ByteComp {
  const out = zeroComp();
  if (forGrowth && !inBranch && key
    && ((top && GROWTH_SKIP_TOP.has(key)) || GROWTH_SKIP_KEYS.has(key) || key.endsWith('Id'))) {
    if (typeof v === 'string') {
      const excess = utf8ByteLength(v) - skippedAllowance(key, top);
      if (excess > 0) { out.skippedExcess = excess; out.skippedStringExcess = excess; }
      return out;
    }
    if (v == null || typeof v !== 'object') return out;
    const inner = byteCompValue(v, key, top, forGrowth, true, seen, depth);
    out.skippedExcess = Math.max(
      Math.max(0, inner.branchBytes - skippedAllowance(key, top)),
      inner.branchStringExcess);
    out.skippedStringExcess = inner.branchStringExcess;
    return out;
  }
  if (typeof v === 'string') {
    const bytes = utf8ByteLength(v) + 2;
    if (inBranch) {
      out.branchBytes = bytes;
      if (bytes - 2 > SKIPPED_STRING_CAP) out.branchStringExcess = bytes - 2 - SKIPPED_STRING_CAP;
    } else out.stringBytes = bytes;
    return out;
  }
  if (v == null || typeof v === 'number' || typeof v === 'boolean') {
    if (inBranch) out.branchBytes = 8; else out.structural = 8;
    return out;
  }
  if (typeof v !== 'object') return out;
  if (seen.has(v)) return out;
  const frozen = isDeepFrozen(v);
  const ctx = `${forGrowth ? 1 : 0}|${top ? 1 : 0}|${inBranch ? 1 : 0}|${key}`;
  if (frozen) {
    const cached = byteCompCache.get(v)?.get(ctx);
    if (cached) { seen.add(v); return { ...cached }; }
  }
  if (depth > 100) {
    // تداخل عميق مصنوع: المسح التكراري القديم بلا كاش ولا مكدس نداءات
    const whole = dataByteComponentsIterative(
      forGrowth ? { [key || 'x']: v } : v, forGrowth);
    // تقريب آمن للعمق الشاذ: مكوّنات الكل كما هي (أشدّ لا أخفّ)
    out.structural = whole.structural;
    out.stringBytes = whole.stringBytes;
    out.skippedExcess = whole.skippedExcess;
    out.skippedStringExcess = whole.skippedStringExcess;
    if (inBranch) {
      out.branchBytes = out.structural + out.stringBytes;
      out.structural = 0; out.stringBytes = 0;
    }
    return out;
  }
  seen.add(v);
  if (Array.isArray(v)) {
    const overhead = 16 + v.length * 8;
    if (inBranch) out.branchBytes += overhead; else out.structural += overhead;
    for (const item of v) {
      addComp(out, byteCompValue(item, key, false, forGrowth, inBranch, seen, depth + 1));
    }
  } else {
    if (inBranch) out.branchBytes += 32; else out.structural += 32;
    for (const k in v) {
      const val = v[k];
      if (val === undefined || typeof val === 'function' || typeof val === 'symbol') continue;
      if (inBranch) out.branchBytes += keyBytes(k); else out.structural += keyBytes(k);
      addComp(out, byteCompValue(val, k, false, forGrowth, inBranch, seen, depth + 1));
    }
  }
  if (frozen) {
    let byCtx = byteCompCache.get(v);
    if (!byCtx) { byCtx = new Map(); byteCompCache.set(v, byCtx); }
    byCtx.set(ctx, { ...out });
  }
  return out;
}
function dataByteComponents(data: any, forGrowth = false): DataByteComponents {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return dataByteComponentsIterative(data, forGrowth);
  }
  const n = (k: string) => (Array.isArray(data?.[k]) ? data[k].length : 0);
  const invoiceLines = (Array.isArray(data?.invoices) ? data.invoices : [])
    .reduce((a: number, inv: any) => a + (Array.isArray(inv?.items) ? inv.items.length : 0), 0);
  const floor = n('invoices') * 800 + invoiceLines * 140 + n('customerSettlements') * 220
    + n('openingStockDocs') * 600 + n('collections') * 220 + n('returns') * 500
    + (forGrowth ? 0 : n('stockMovements') * 180 + n('inventoryLayers') * 160 + n('auditLogs') * 220)
    + n('customers') * 260 + n('products') * 300 + n('stockReceipts') * 600
    + n('representativeReturns') * 500 + n('payments') * 220 + n('expenses') * 180;
  const total = zeroComp();
  total.structural = 32;
  for (const k in data) {
    const val = data[k];
    if (val === undefined || typeof val === 'function' || typeof val === 'symbol') continue;
    total.structural += keyBytes(k);
    // seen لكل قسم: كائن مشترك بين قسمين يُحسب في كل قسم (أشدّ)
    addComp(total, byteCompValue(val, k, true, forGrowth, false, new Set<any>([data]), 0));
  }
  return {
    floor,
    structural: total.structural,
    stringBytes: total.stringBytes,
    skippedExcess: total.skippedExcess,
    skippedStringExcess: total.skippedStringExcess,
    estimate: Math.max(floor, total.structural) + total.stringBytes + total.skippedExcess
  };
}
export function estimateDataBytes(data: any): number {
  return dataByteComponents(data).estimate;
}
export function getDataCeilingState(data: any): DataCeilingState {
  const invoices = Array.isArray(data?.invoices) ? data.invoices.length : 0;
  const estimatedBytes = estimateDataBytes(data);
  const mb = Math.round(estimatedBytes / 1024 / 1024);
  if (invoices >= DATA_SAFE_INVOICES || estimatedBytes >= DATA_SAFE_EST_BYTES) {
    return {
      level: 'safe', invoices, estimatedBytes,
      message: `وضع آمن: البيانات وصلت سقف الحجم الآمن (${invoices} فاتورة، ~${mb} ميجا). القراءة والتصدير والحذف والأرشفة والتصحيح بلا نمو شغالين، وأي تسجيل جديد أو نمو في البيانات واقف لحد ما تأرشف سنوات قديمة من «الإعدادات ← أرشفة السنوات القديمة» — عشان الشغل ما يقفش فجأة والبيانات ما تتعرّضش للخطر.`
    };
  }
  if (invoices >= DATA_WARN_INVOICES || estimatedBytes >= DATA_WARN_EST_BYTES) {
    return {
      level: 'warn', invoices, estimatedBytes,
      message: `تنبيه حجم: البيانات قربت من سقف الحجم الآمن (${invoices} فاتورة، ~${mb} ميجا). اعمل نسخة احتياطية وأرشف السنوات القديمة من «الإعدادات ← أرشفة السنوات القديمة» قبل ما توصل للسقف ويقف التسجيل الجديد.`
    };
  }
  return { level: 'ok', invoices, estimatedBytes, message: '' };
}

/**
 * E1029+E1030 (بند 11): نمو البيانات من أي باب — مش فاتورة جديدة بس.
 * مصروف/تحصيل جديد وتعديل كمية فاتورة 1←50 كانوا بيعدّوا في الوضع
 * الآمن، وبعده نمو النصوص بالتعديل (شعار +500k واسم/ملاحظات 5000
 * وملاحظة مصروف +500) عدّى لأن فرق البايتات اختفى تحت أرضية
 * السجلات. النمو دلوقتي جمعي بمكوّناته: سجل جديد في أي قسم (عدا
 * المشتق)، أو كمية بنود أكبر، أو أي حرف نصي مستخدم جديد (شعار/
 * صورة/اسم/ملاحظات/إعدادات — بلا حد مادي يبتلع الصغير المتكرر)،
 * أو قفزة هيكلية/أرضية مادية. الحذف والأرشفة والتصدير والتصحيح
 * بلا نمو نصي (سعر/مبلغ/تقصير اسم) والتدقيق والترخيص وكلمة
 * الأرباح مش نمو ويفضلوا شغالين في الوضع الآمن.
 */
export interface DataGrowth {
  grows: boolean; byteDelta: number; stringDelta: number;
  structuralDelta: number; floorDelta: number;
  countIncrease: number; quantityIncrease: number;
  /** E1031: نمو فائض الفروع المتخطاة فوق سقفها، أيًّا كان الحقل */
  skippedDelta: number; skippedStringDelta: number;
}
export function measureDataGrowth(previous: any, next: any): DataGrowth {
  let countIncrease = 0;
  let countDecrease = 0;
  const keys = new Set([...Object.keys(previous || {}), ...Object.keys(next || {})]);
  for (const k of keys) {
    // أقسام مشتقة داخلية: تقسيم طبقة في تعديل فاتورة أو حركة مخزون
    // في تصحيح مش نمو سجلات — نموها الحقيقي بيبان في الكمية/الحجم.
    if (k === 'auditLogs' || k === 'inventoryLayers' || k === 'stockMovements') continue;
    const a = Array.isArray(previous?.[k]) ? previous[k].length : 0;
    const b = Array.isArray(next?.[k]) ? next[k].length : 0;
    if (b > a) countIncrease += b - a;
    if (a > b) countDecrease += a - b;
  }
  const qtyOf = (d: any): number => {
    let q = 0;
    const scanItems = (rows: any, field: string) => {
      for (const r of rows || []) for (const it of r?.[field] || []) q += Number(it?.quantity) || 0;
    };
    scanItems(d?.invoices, 'items');
    scanItems(d?.returns, 'items');
    scanItems(d?.representativeReturns, 'items');
    scanItems(d?.stockReceipts, 'items');
    for (const doc of d?.openingStockDocs || []) {
      for (const l of doc?.lines || []) q += Number(l?.quantity) || 0;
      for (const adj of doc?.adjustments || []) for (const l of adj?.lines || []) q += Number(l?.quantity) || 0;
    }
    return q;
  };
  const quantityIncrease = qtyOf(next) - qtyOf(previous);
  // زيادة رصيد مخزون بلا سجل جديد (جرد لفوق/اعتماد أول مدة/دفعة
  // إضافية) نمو برضه — إلا لو العملية حذف سجل بيرجّع بضاعة للرف.
  const stockOf = (d: any) => (d?.products || [])
    .reduce((a: number, x: any) => a + (Number(x?.currentStock) || 0), 0);
  const stockIncrease = stockOf(next) - stockOf(previous);
  const prevBytes = dataByteComponents(previous, true);
  const nextBytes = dataByteComponents(next, true);
  const byteDelta = nextBytes.estimate - prevBytes.estimate;
  const stringDelta = nextBytes.stringBytes - prevBytes.stringBytes;
  const structuralDelta = nextBytes.structural - prevBytes.structural;
  const floorDelta = nextBytes.floor - prevBytes.floor;
  const skippedDelta = nextBytes.skippedExcess - prevBytes.skippedExcess;
  const skippedStringDelta = nextBytes.skippedStringExcess - prevBytes.skippedStringExcess;
  return {
    grows: countIncrease > 0 || quantityIncrease > 0.00001 || stringDelta > 0
      || structuralDelta > 4096 || floorDelta > 4096
      // E1031: نص ضخم في حقل متخطى نمو بأي زيادة فوق سقفه، وقفزة
      // هيكلية مادية في فرع متخطى (شرائح/حركات مصنوعة) نمو برضه —
      // التصحيح المشروع (سطر تدقيق/طبقة/شريحة صغيرة) تحت الحدين.
      || skippedStringDelta > 0 || skippedDelta > 4096
      || (stockIncrease > 0.00001 && countDecrease === 0),
    byteDelta, stringDelta, structuralDelta, floorDelta, countIncrease, quantityIncrease,
    skippedDelta, skippedStringDelta
  };
}

/**
 * سجلّات الترحيل (R38 — طلب المالك)
 * =================================
 * كانت `console.info` في كل تحميل فيه ترحيل، فتطبع على جهاز صاحب المحل في
 * كل فتح للبرنامج. الترحيل نفسه شغال زي ما هو، والسطر بقى في وضع التطوير
 * بس (أو لو حد شغّل بـVITE_AGRI_DEBUG=1). العدّاد الصامت موجود أصلاً:
 * `getLastCancelledReturnMigrationReport()` و`getLastDateMigrationReport()`.
 */
const DEV_LOGS = (() => {
  try {
    const env = (import.meta as any)?.env;
    return Boolean(env?.DEV) || String(env?.VITE_AGRI_DEBUG || '') === '1';
  } catch {
    return false;
  }
})();

function devInfo(...args: unknown[]): void {
  if (DEV_LOGS) console.info(...args);
}

export interface AppData {
  customers: Customer[];
  representatives: Representative[];
  products: Product[];
  invoices: Invoice[];
  collections: Collection[];
  /** 1.7.51: تسويات العملاء — خصم من المديونية بلا كاش. غائب في ملفات قديمة = فاضي */
  customerSettlements: import('../types').CustomerSettlement[];
  returns: Return[];
  stockReceipts: StockReceipt[];
  /** مستندات بضاعة أول المدة — مش فواتير شراء، ومابتتحسبش في أرصدة المندوبين */
  openingStockDocs: OpeningStockDoc[];
  inventoryLayers: InventoryLayer[];
  representativeReturns: RepresentativeReturn[];
  payments: Payment[];
  expenses?: Expense[];
  stockMovements: StockMovement[];
  settings: CompanySettings;
  license: LicenseInfo;
  auditLogs: AuditLog[];
  /** E1033-Residual: سجل منع تكرار محفوظ (شواهد إنشاء/تعديل/حذف) — يسافر في الشامل */
  requestLedger?: RequestLedgerEntry[];
  trialStart: string;
  /** مدة التجربة بالأيام — بتتحدد مرة واحدة عند إنشاء البيانات (٣٠ للجديد، والغايب = ١٠ للقديم) */
  trialPeriodDays?: number;
  /** وقت آخر حفظ (ISO) — يُقارَن عند الإقلاع لاختيار الأحدث بين النسخة المحلية وقاعدة البيانات */
  savedAt?: string;
}

const defaultSettings: CompanySettings = {
  name: 'شركة المبيدات الزراعية',
  phone: '',
  address: '',
  currency: 'ج.م',
  profitPassword: ''
};

const defaultLicense: LicenseInfo = {
  activated: false,
  type: 'trial',
  machineId: ''
};

export function getDefaultData(): AppData {
  return {
    customers: [],
    representatives: [],
    products: [],
    invoices: [],
    collections: [],
    customerSettlements: [],
    returns: [],
    stockReceipts: [],
    openingStockDocs: [],
    inventoryLayers: [],
    representativeReturns: [],
    payments: [],
    expenses: [],
    stockMovements: [],
    settings: { ...defaultSettings },
    license: { ...defaultLicense },
    auditLogs: [],
    requestLedger: [],
    trialStart: new Date().toISOString(),
    trialPeriodDays: 30
  };
}

function isElectron(): boolean {
  return typeof window !== 'undefined' && !!(window as any).electronAPI?.dbLoad;
}

/** تحذير آخر تحميل: قاعدة البيانات ما استجابتش، والبرنامج على نسخة محلية */
let lastLoadWarning: string | null = null;

/**
 * E975 (عيب ٢): حالة إنقاذ صريحة بعد فشل فك قاعدة الهاتف المشفّرة
 * (مفتاح Keystore ضاع). طول ما هي قائمة: لا متابعة على مرآة قديمة،
 * لا حفظ عادي فوق القرص المشفّر، والخروج الوحيد شاشة إنقاذ مقيدة
 * (استيراد تصدير شامل/استرجاع نسخة) أو إعادة محاولة تحميل ناجحة.
 */
export interface StorageRescueState {
  kind: 'keystore-decrypt-failed';
  message: string;
}
let storageRescueState: StorageRescueState | null = null;
export function getStorageRescueState(): StorageRescueState | null {
  return storageRescueState;
}
function noteKeystoreRescue(): void {
  storageRescueState = { kind: 'keystore-decrypt-failed', message: KEYSTORE_DECRYPT_FAILED_MESSAGE };
  lastLoadWarning = KEYSTORE_DECRYPT_FAILED_MESSAGE;
  markCapacitorBaselineUnknown();
}
function clearStorageRescue(): void {
  storageRescueState = null;
}

/**
 * رجوع الحالة في الذاكرة بعد فشل حفظ (R13): الكاش لازم يرجع مع dataRef،
 * وإلا الحفظة الجديدة هتتبني على حالة فاشلة والفرق يثبت بصامت.
 */
/**
 * R38b (المراجع): حماية «الحفظ فوق نسخة أحدث» كانت على مسار الهاتف بس.
 * الأساس = `savedAt` بتاع النسخة اللي الجلسة دي فتحتها (أو آخر كتابة ناجحة
 * ليها). أي كتابة تانية بعده على القرص معناها إن حد تاني كتب ⇒ نرفض.
 */
let sessionBaselineSavedAt = 0;
// D-11 (المراجع): جلستين في نفس اللحظة بيمسحوا شغل بعض. المقارنة بالساعة بتفشل
// لو الكتابتين في نفس المللي ثانية، فبقى فيه رقم إصدار متزايد (revision).
let sessionBaselineRevision = 0;
// B1/M-038: توكن آخر كتابة/نسخة مفتوحة — كاتب تاني في نفس المللي وبنفس
// revision بيبان بتوكن مختلف على المرآة/القاعدة فيترفض بدل الدهس الصامت.
let sessionBaselineToken = '';
export function getSessionBaselineToken(): string { return sessionBaselineToken; }

/* ── AGP-089: الحفظ بيتنفّذ واحد ورا التاني ────────────────────────────────
 * العيب المقاس: الفحص (القرص أحدث؟) والكتابة كانوا خطوتين بينهم نافذة — على
 * المسار غير المتزامن (dbSave/saveToCapacitor) كاتب تاني يقدر يدخل بينهم،
 * فالفحص يبقى على حالة قديمة والكتابة تدهس شغل حد تاني.
 * مفيش أي تغيير في منطق الأساس أو الرفض: `decideSave` زي ما هي.
 */
let saveLockTail: Promise<unknown> = Promise.resolve();
let saveLockDepth = 0;
/** للحراس والتشخيص */
export function getSaveLockDepth(): number { return saveLockDepth; }

async function withSaveLock<T>(fn: () => Promise<T> | T): Promise<T> {
  saveLockDepth++;
  const run = saveLockTail.then(() => fn());
  saveLockTail = run.then(() => undefined, () => undefined);
  try {
    return await run;
  } finally {
    saveLockDepth--;
  }
}
export function getSessionBaseline(): number { return sessionBaselineSavedAt; }
export function getSessionBaselineRevision(): number { return sessionBaselineRevision; }
export function noteSessionBaseline(data: any): void {
  sessionBaselineSavedAt = Date.parse(String(data?.savedAt || '')) || 0;
  const rev = Number(data?.revision);
  if (Number.isFinite(rev) && rev > sessionBaselineRevision) sessionBaselineRevision = rev;
  if (data?.writeToken) sessionBaselineToken = String(data.writeToken);
}

/**
 * U-003: الأساس بعد تحميل = نسخة «الفائز» بالضبط (مش الأكبر من أساس قديم).
 * رجوعات الفائز المبكرة في loadDataAsync كانت بترجع من غير ما تضبط الأساس،
 * فالأساس يفضل بتاع المرآة الأقدم وكل حفظ/استيراد بعدها يترفض v>mh — قفل
 * كامل بلا علاج واجهة.
 */
function setSessionBaselineExact(data: any): void {
  sessionBaselineSavedAt = Date.parse(String(data?.savedAt || '')) || 0;
  // B1/M-025: نسخة قديمة بلا savedAt اتكتبت في قاعدة الهاتف واتختمت هناك
  // (capacitorDb) — الأساس بياخد ختم القاعدة بدل ما يفضل صفر ويقفل الجلسة.
  if (!(sessionBaselineSavedAt > 0) && isCapacitorNative()) {
    sessionBaselineSavedAt = getCapacitorBaseline() || 0;
  }
  const rev = Number(data?.revision);
  sessionBaselineRevision = Number.isFinite(rev) && rev > 0 ? rev : 0;
  sessionBaselineToken = String(data?.writeToken || '')
    || (isCapacitorNative() ? getCapacitorBaselineToken() : '');
}

/** U-009: تحميل القاعدة الأول لسه شغال — الحفظ في النافذة دي ممكن يدهس أحدث */
let loadInFlight: Promise<AppData> | null = null;

/**
 * U-040: كتابة من تبويب/جلسة تانية على نفس المرآة. بنسجّلها وبنعرضها،
 * ومش بنتبنّى أساسها (تبنّيه كان هيفتح الدهس) ولا بنلمس الكاش.
 */
let externalChangeNotice: string | null = null;
let storageListenerInstalled = false;
export function getExternalChangeNotice(): string | null { return externalChangeNotice; }
function installStorageListener(): void {
  if (storageListenerInstalled) return;
  try {
    if (typeof window === 'undefined' || typeof (window as any).addEventListener !== 'function') return;
    storageListenerInstalled = true;
    (window as any).addEventListener('storage', (e: any) => {
      try {
        if (!e || e.key !== STORAGE_KEY || !e.newValue) return;
        const disk = JSON.parse(String(e.newValue)) || {};
        const diskSavedAt = Date.parse(String(disk.savedAt || '')) || 0;
        const diskRevision = Number(disk.revision) || 0;
        if (diskRevision > sessionBaselineRevision || diskSavedAt > sessionBaselineSavedAt) {
          externalChangeNotice =
            'نسخة تانية من البرنامج كتبت بيانات أحدث على الجهاز. الحفظ من النسخة دي '
            + 'هيتوقف عشان ما يدهسش شغلها — اقفل النسخة دي وافتحها تاني عشان تشتغل على الأحدث.';
          if (!lastIntegrityNotice) lastIntegrityNotice = externalChangeNotice;
        }
      } catch { /* قيمة تالفة من تبويب تاني: بوابات الحفظ بتحمي */ }
    });
  } catch { /* بيئة بلا window */ }
}

export function restoreMemoryCache(data: AppData): void {
  memoryCache = data;
  // الأساس ما يرجعش لورا: الـrollback بعد حفظ فاشل بيرجّع الحالة القديمة، وكان
  // بيرجّع الأساس معاها فيرفض كل حفظ بعدها بحجة «نسخة أحدث على القرص».
  // B1: التوكن كمان ما يرجعش — لقطة قبل سطر تدقيق ناجح توكنها أقدم من
  // توكن القرص، وتبنّيه كان بيقفل كل حفظ بعد فشل واحد (e209).
  if (data) {
    const prev = sessionBaselineSavedAt;
    const prevToken = sessionBaselineToken;
    const snapAt = Date.parse(String((data as any)?.savedAt || '')) || 0;
    noteSessionBaseline(data);
    sessionBaselineSavedAt = Math.max(prev, sessionBaselineSavedAt);
    if (snapAt < prev && prevToken) sessionBaselineToken = prevToken;
  }
}

/**
 * PH-12 على **كل** مسارات التحميل: التخزين المحلي، قاعدة SQLite (إلكترون)،
 * وCapacitor (هاتف). كان التحقق على المسار المحلي بس، فالتعديل من بره على
 * الهاتف أو على قاعدة البيانات ماكانش بيتكشف خالص.
 */
let integrityUnverified = false;

/** هل الجلسة دي مبنية على بيانات مش موثوقة؟ (بتفضل كده لحد استيراد نسخة سليمة) */
export function isIntegrityUnverified(): boolean {
  return integrityUnverified;
}

/** D-03: استيراد نسخة سليمة بيرجّع الثقة — العلم بيتصفّر والختم بيتجدد */
export function clearIntegrityUnverified(): void {
  integrityUnverified = false;
}

export function noteIntegrityIfTampered(raw: any): boolean {
  // R16: `unverified` (بيانات اتكشف تعديلها قبل كده) لازم تترصد كمان عند كل تحميل،
  // وإلا إعادة تشغيل واحدة بتمسح الحماية وبتختم الرقم المعدّل «سليم».
  const state = verifyIntegrity(raw);
  if (state !== 'tampered' && state !== 'unverified') return false;
  // R15: البصمة ما تتختمش على بيانات جاية من ملف معدَّل — تفضل «unverified»
  // لحد ما المستخدم يستورد نسخة سليمة. الحماية كانت مرة واحدة بس.
  integrityUnverified = true;
  lastIntegrityNotice = 'بيانات البرنامج اتعدّلت من بره (الملف مش مطابق للبصمة). الأرقام مش مضمونة — استرجع نسخة احتياطية. البرنامج شغال، والتحذير هيفضل ظاهر.';
  return true;
}

let lastIntegrityNotice: string | null = null;
/** نص لافتة التعديل (قابلة للتجاهل — مش بوابة تمنع الفتح) */
export function getIntegrityNotice(): string | null {
  return lastIntegrityNotice;
}
export function dismissIntegrityNotice(): void {
  lastIntegrityNotice = null;
  // B1/M-037: تجاهل اللافتة = إقرار بالصفوف المحجورة، فإعادة الكتابة
  // التلقائية ترجع تشتغل (النسخة المحجورة نفسها ما بتتمسحش).
  quarantinePendingAck = false;
}

/**
 * U-006: ختم كتابات التحميل/الهجرة/الفائز. المحتوى بييتغيّر في الذاكرة
 * (تطبيع/ترحيل/دمج ترخيص) والبصمة القديمة كانت بتفضل عليه ⇒ «معدَّلة من
 * بره» كاذبة عند الفتح اللي بعده. القواعد:
 *  · كان مختوم ⇒ يتعاد ختمه على المحتوى الجديد، بلا تقديم savedAt/revision
 *    (التحميل مش كتابة جديدة، وتقديمه كل فتح يعمل صراع جلسات).
 *  · كان بلا بصمة ⇒ يفضل بلا بصمة (إضافة بصمة لملف قديم بتخلّي كتابات
 *    جلسات/نسخ أقدم تبان «معدَّلة» — e302).
 *  · جلسة unverified ⇒ علامة unverified، مفيش ختم يغسل التعديل.
 */
function sealIfWasSealed<T extends object>(data: T): T {
  if (integrityUnverified) return { ...(data as any), integrityHash: 'unverified' };
  const hash = (data as any)?.integrityHash;
  if (hash && hash !== 'unverified') {
    try { return withIntegrity(data) as T; } catch { return data; }
  }
  return data;
}

/** ختم كتابة جديدة فعلية (حفظ/مسح/flush): بصمة دايماً إلا لو unverified */
function sealForNewWrite<T extends object>(data: T): T {
  if (integrityUnverified) return { ...(data as any), integrityHash: 'unverified' };
  try { return withIntegrity(data) as T; } catch { return data; }
}

/**
 * U-006: تجهيز كتابة جديدة لقاعدة البيانات (مسح/flush): savedAt وrevision
 * بيتقدّموا والبصمة على المحتوى اللي هيتكتب — كانت الحالة الفارغة/الكاش
 * بيتكتبوا كما هما ببصمة مصدر على محتوى معدَّل.
 */
function advanceForWrite(data: AppData, floorRevision = 0): AppData {
  const revision = Math.max(
    Number((data as any)?.revision) || 0, sessionBaselineRevision, floorRevision
  ) + 1;
  const out: any = {
    ...(data as any),
    savedAt: new Date().toISOString(),
    revision,
    writeToken: newWriteToken(),
    schemaVersion: preservedSchemaVersion(data)
  };
  return sealForNewWrite(reconcileStockLayers(syncInvoiceRemaining(out))) as AppData;
}

/** نسخة الفائز عند التحميل: مخطط معلَّم + ختم معاد، بلا تقديم وقت/إصدار */
function finalizeWinner(data: AppData): AppData {
  noteNewerSchema(data);
  return sealIfWasSealed({ ...(data as any), schemaVersion: preservedSchemaVersion(data) }) as AppData;
}

/**
 * U-26: إنهاء الفائز بلا إعادة ختم لو فحص الترخيص ما غيّرش حاجة
 * والمخطط مضبوط — البصمة الأصلية بتفضل زي ما هي.
 */
const startupSealed = new WeakSet<object>();
async function finalizeAfterLicense(data: AppData): Promise<AppData> {
  const licenseBefore = JSON.stringify(data.license || null);
  const out = await enforceLicenseIntegrity(data);
  const schemaOk = (out as any).schemaVersion === preservedSchemaVersion(out);
  if (schemaOk && JSON.stringify(out.license || null) === licenseBefore) {
    noteNewerSchema(out);
    // اتختم/اتحقق في loadData خلاص = بصمته على محتواه، بلا حساب تاني.
    // فائز قاعدة مطبَّع لسه ما اتقارنش: بصمة واحدة، تساوي = الأصلية
    // تفضل، اختلاف (تطبيع غيّر) = الختم الجديد هو نفسه المحسوب.
    if (startupSealed.has(out) || integrityUnverified) return out;
    const hash = (out as any)?.integrityHash;
    if (!hash || hash === 'unverified') return out;
    // التحقق بصيغة الختم نفسه (v2 شجري أو legacy) — إعادة حساب
    // صيغة بعينها كانت تبدّل الختم كل فتح. اختلاف = تطبيع غيّر
    // المحتوى، فيُختم v2 على الجديد.
    if (verifyIntegrity(out) === 'ok') { startupSealed.add(out); return out; }
    const sealed = withIntegrity(out as any) as AppData;
    startupSealed.add(sealed as object);
    return sealed;
  }
  return finalizeWinner(out);
}

/**
 * U-26: المرآة الحالية هي نفس الكتابة (revision+writeToken) ونفس
 * حالة ترخيص/مخطط؟ يبقى إعادة تجريدها وختمها وكتابتها شغل على الفاضي.
 * التوكن فريد لكل كتابة، فتساويه = نفس المحتوى (عدا الأسرار المجرّدة
 * قصداً من المرآة، وحالة الترخيص المفحوصة هنا صراحةً).
 */
export function startupMirrorCurrent(existingRaw: string | null, data: AppData): boolean {
  if (!existingRaw) return false;
  const token = (data as any)?.writeToken;
  const revision = Number((data as any)?.revision) || 0;
  if (!token || !revision) return false;
  const grab = (re: RegExp) => existingRaw.match(re)?.[1] ?? null;
  if (grab(/"writeToken":"([^"]+)"/) !== String(token)) return false;
  if (Number(grab(/"revision":(\d+)/)) !== revision) return false;
  if (Number(grab(/"schemaVersion":(\d+)/) || 0) !== (Number((data as any).schemaVersion) || 0)) return false;
  const lic: any = data.license || {};
  const activated = grab(/"activated":(true|false)/);
  if ((activated === 'true') !== !!lic.activated) return false;
  const expires = grab(/"expiresAt":"([^"]*)"/) || '';
  if (expires !== String(lic.expiresAt || '')) return false;
  return true;
}

function writeMirrorIfChanged(data: AppData): void {
  try {
    if (startupMirrorCurrent(localStorage.getItem(STORAGE_KEY), data)) return;
    localStorage.setItem(STORAGE_KEY, mirrorJson(data));
  } catch { /* quota: القاعدة هي الأصل */ }
}

export function getLastLoadWarning(): string | null {
  return lastLoadWarning;
}

/** In-memory cache after first load from SQLite */
let memoryCache: AppData | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** مفاتيح إنقاذ البيانات التالفة — النسخة الخام بتتحفظ قبل أي مسح */
export const CORRUPT_RESCUE_PREFIX = 'agri-plus-data-corrupt-';
let lastCorruptRescueKey: string | null = null;
/** مفتاح الإنقاذ اللي اتعمل **خلال** التحميل الحالي (AGP-192) */
let rescuedKeyThisLoad: string | null = null;

/** مفتاح آخر نسخة إنقاذ اتعملت (null لو مفيش) */
export function getCorruptRescueKey(): string | null {
  return lastCorruptRescueKey;
}

/** مفاتيح الإنقاذ الموجودة على الجهاز، الأحدث الأول */
export function listCorruptRescueKeys(): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CORRUPT_RESCUE_PREFIX) && !isChunkKey(k)) keys.push(k);
    }
  } catch { /* ignore */ }
  return keys.sort().reverse();
}

/**
 * U-039: نسخ الاسترجاع/الإنقاذ/ما قبل التحديث كانت بلا تقليم ولا حصة ولا
 * طريق استرجاع، وبتتنافس على حصة localStorage مع المرآة نفسها. هنا:
 * سقف عدد لكل نوع + ميزانية حجم مشتركة + قائمة للواجهة، والاسترجاع بيمر
 * على مسار الاستيراد نفسه (restoreSafetyBackup تحت). أحدث نسخة من كل نوع
 * ما بتتمسحش في تقليم الحجم حتى لو لوحدها فوق الميزانية (دليل/مرجع أخير).
 */
export type RecoveryBackupKind = 'recovery' | 'corrupt' | 'pre-update';
export interface RecoveryBackupInfo {
  key: string;
  kind: RecoveryBackupKind;
  at: string;
  bytes: number;
}
export const AUX_BACKUP_BUDGET_BYTES = 1200 * 1024;
const AUX_BACKUP_CAPS: Record<RecoveryBackupKind, number> = {
  recovery: 3, corrupt: 3, 'pre-update': 5
};
const RECOVERY_PREFIX = 'agri-plus-recovery-';
const PRE_UPDATE_PREFIX = 'agri-plus-pre-update-';

function auxBackupKind(key: string): RecoveryBackupKind | null {
  if (key.startsWith(RECOVERY_PREFIX)) return 'recovery';
  if (key.startsWith(CORRUPT_RESCUE_PREFIX)) return 'corrupt';
  if (key.startsWith(PRE_UPDATE_PREFIX) && key !== `${PRE_UPDATE_PREFIX}latest`) return 'pre-update';
  return null;
}

function auxBackupAt(key: string, kind: RecoveryBackupKind): string {
  const prefix = kind === 'recovery' ? RECOVERY_PREFIX
    : kind === 'corrupt' ? CORRUPT_RESCUE_PREFIX : PRE_UPDATE_PREFIX;
  let suffix = key.slice(prefix.length);
  if (kind === 'recovery') suffix = suffix.replace(/^(local|sqlite)-/, '');
  return suffix.replace(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/,
    '$1-$2-$3T$4:$5:$6.$7Z'
  );
}

/** كل نسخ الاسترجاع/الإنقاذ/ما قبل التحديث على الجهاز، الأحدث الأول */
export function listRecoveryBackups(): RecoveryBackupInfo[] {
  const out: RecoveryBackupInfo[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (isChunkKey(k)) continue;
      const kind = auxBackupKind(k);
      if (!kind) continue;
      out.push({
        key: k, kind, at: auxBackupAt(k, kind),
        bytes: chunkedLocalBytes(localStorage, k)
      });
    }
  } catch { /* تخزين مقفول */ }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : (a.key < b.key ? 1 : -1)));
}

/** تقليم نسخ الاسترجاع/الإنقاذ/ما قبل التحديث: عدد ثم حجم، الأقدم أولاً */
export function pruneAuxiliaryBackups(keepKey?: string): string[] {
  const removed: string[] = [];
  const drop = (key: string) => {
    try { deleteChunkedLocal(localStorage, key); removed.push(key); } catch { /* ignore */ }
  };
  // سقف العدد لكل نوع
  for (const kind of Object.keys(AUX_BACKUP_CAPS) as RecoveryBackupKind[]) {
    const mine = listRecoveryBackups()
      .filter(b => b.kind === kind)
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : (a.key < b.key ? -1 : 1)));
    for (let i = 0; i < mine.length - AUX_BACKUP_CAPS[kind]; i++) {
      if (mine[i].key !== keepKey) drop(mine[i].key);
    }
  }
  // ميزانية الحجم المشتركة: الأقدم أولاً، وأحدث نسخة من كل نوع محمية
  let left = listRecoveryBackups();
  const newestPerKind = new Set<string>();
  for (const kind of Object.keys(AUX_BACKUP_CAPS) as RecoveryBackupKind[]) {
    const newest = left.find(b => b.kind === kind);
    if (newest) newestPerKind.add(newest.key);
  }
  let total = left.reduce((s, b) => s + b.bytes, 0);
  const oldestFirst = [...left].sort((a, b) =>
    (a.at < b.at ? -1 : a.at > b.at ? 1 : (a.key < b.key ? -1 : 1)));
  for (const b of oldestFirst) {
    if (total <= AUX_BACKUP_BUDGET_BYTES) break;
    if (b.key === keepKey || newestPerKind.has(b.key)) continue;
    total -= b.bytes;
    drop(b.key);
  }
  // E1037: الميزانية سقف صلب — لو لسه فوقها، أحدث recovery/corrupt
  // بتتضحّى (pre-update وkeepKey محميين: دي نسخة الرجوع من التحديث)
  if (total > AUX_BACKUP_BUDGET_BYTES) {
    for (const b of oldestFirst) {
      if (total <= AUX_BACKUP_BUDGET_BYTES) break;
      if (b.key === keepKey || b.kind === 'pre-update') continue;
      if (!listRecoveryBackups().some(x => x.key === b.key)) continue;
      total -= b.bytes;
      drop(b.key);
    }
  }
  return removed;
}

function rescueCorruptRaw(raw: string): void {
  try {
    // E975 (عيب ٥): الخام ما بيتكتبش كما هو — مجرّد الأسرار فوراً
    // (حتى لو مقطوع)، وبعدين يتشفّر في مكانه لو Keystore متاح.
    const protectedRaw = scrubCorruptRawText(raw);
    let key = CORRUPT_RESCUE_PREFIX + new Date().toISOString().replace(/[:.]/g, '-');
    try {
      if (localStorage.getItem(key) != null) key = `${key}-${Math.floor(Math.random() * 1e6)}`;
    } catch { /* ignore */ }
    try {
      localStorage.setItem(key, protectedRaw);
    } catch {
      // الحصة مليانة بنسخ قديمة غالباً: قلّم وحاول مرة كمان قبل الاستسلام
      pruneAuxiliaryBackups();
      localStorage.setItem(key, protectedRaw);
    }
    // تشفير في المكان بلا حجب التحميل المتزامن: لو القيمة لسه زي ما
    // كتبناها بالحرف بنبدّلها بظرف مشفّر، والاسترجاع بيفكّه.
    void protectInternalBackupJson(protectedRaw).then((envelope) => {
      try {
        if (envelope !== protectedRaw && localStorage.getItem(key) === protectedRaw) {
          localStorage.setItem(key, envelope);
        }
      } catch { /* المجرّد الصريح باقي */ }
    }).catch(() => { /* المجرّد الصريح باقي */ });
    lastCorruptRescueKey = key;
    pruneAuxiliaryBackups(key);
    // D-08 (r45): النسخة كانت بتتحفظ بصامت — البيانات اتستبدلت والمحل مش عارف،
    // فما يدوّرش على السبب ولا يعرف إن فيه نسخة إنقاذ. اللافتة دي أول حاجة
    // بتظهر بعد التحميل، وفيها اسم النسخة (المفتاح) عشان يلاقيها.
    lastIntegrityNotice =
      'البيانات المحفوظة كانت تالفة، واتعملت نسخة إنقاذ باسم «' + key + '» — '
      + 'البرنامج فتح بنسخة نظيفة. راجع بياناتك من آخر نسخة احتياطية، '
      + 'والنسخة الأصلية التالفة محفوظة على الجهاز بنفس الاسم ده ومش هتتمسح.';
    // AGP-191: نفس الحكاية لازم توصل من `getLastLoadWarning` كمان. كانت بتتحط في
    // `lastIntegrityNotice` بس، فأي شاشة بتقرا تحذير التحميل بتشوف null والمحل ما
    // يعرفش إن حصل حاجة ولا إن فيه نسخة إنقاذ.
    // AGP-192: ما نكدبش. وقت الإنقاذ مش معروف لسه إذا كان فيه نسخة سليمة تتفتح؛
    // الرسالة النهائية بتتحدد بعد التحميل (شوف `loadData`)، ودي نسخة محايدة.
    rescuedKeyThisLoad = key;
    lastLoadWarning =
      'البيانات المحفوظة على الجهاز كانت تالفة (ملف غير مكتمل)، واتعملت نسخة إنقاذ '
      + 'باسم «' + key + '». البيانات القديمة محفوظة في النسخة دي ومش هتتمسح.';
  } catch {
    // حتى نسخة الإنقاذ ما اتكتبتش (حصة): ده لازم يتقال، مش يتبالع
    lastLoadWarning =
      'البيانات المحفوظة على الجهاز كانت تالفة، و**ما قدرناش نعمل نسخة إنقاذ** '
      + '(مساحة التخزين مليانة). فضّي مساحة واسترجع آخر نسخة احتياطية عندك فوراً.';
    lastIntegrityNotice = lastLoadWarning;
  }
}

/**
 * AGP-191: نقطة قراءة واحدة لأي JSON محفوظ (تخزين محلي أو قاعدة الهاتف).
 * لو النص تالف — أو صالح لكن مش كائن (AGP-181) — بنحفظ نسخة إنقاذ **قبل** أي مسح
 * وبنرمي الخطأ زي الأول.
 */
function parseStoredJson(raw: string): any {
  try {
    const rawParsed: any = JSON.parse(raw);
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      throw new Error('شكل البيانات المحفوظة مش كائن');
    }
    return rawParsed;
  } catch (parseErr) {
    rescueCorruptRaw(raw);
    throw parseErr;
  }
}

export function loadData(): AppData {
  // Prefer memory cache (kept in sync)
  if (memoryCache) return memoryCache;
  rescuedKeyThisLoad = null;
  installStorageListener();

  // Electron + SQLite path is async via loadDataAsync; sync fallback for first paint
  let rawForRescue: string | null = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    rawForRescue = raw;
    if (raw) {
      // البيانات المحفوظة تالفة (أو مش كائن): قبل كده كان البرنامج بيبلعها ويبدأ
      // فاضي، وأول حفظة بتمسح النسخة التالفة للأبد ⇒ كل شغل المحل بيروح بلا إنقاذ.
      // (الإنقاذ وفحص الشكل جوه `parseStoredJson` — نقطة واحدة للمسارين.)
      const parsed: AppData = parseStoredJson(raw) as AppData;
      // Band B/U-08: مرآة وصفية — البيانات في قاعدة الهاتف وتتفتح أولاً
      // في loadDataAsync. هنا حالة مؤقتة بإعدادات/تفعيل المرآة وعدّاداتها،
      // وحفظ فاضي فوقها ممنوع في saveData لحد ما القاعدة توصل.
      if (isMirrorMeta(parsed)) {
        mirrorMetaCounts = (parsed as any).counts || {};
        memoryCache = dataFromMirrorMeta(parsed);
        setSessionBaselineExact(memoryCache);
        return memoryCache;
      }
      mirrorMetaCounts = null;
      // البصمة بتتحقق على المحتوى الخام قبل أي تطبيع — التعديل الحقيقي بيبان هنا.
      noteIntegrityIfTampered(parsed);
      const schemaMigrated = needsSchemaMigration(parsed);
      // U-009: المرآة بتعدّي على نفس `normalizeData` الكاملة بتاعة مسار
      // القاعدة (ربط قديم + paid + تواريخ + مرتجع ملغي + متبقي فواتير).
      // كان التطبيع هنا جزئي (إكمال شكل بس لما المخطط مطابق) فالمرآة والقاعدة
      // بيطلّعوا أرقام/روابط مختلفة لنفس البيانات، والتواريخ المستحيلة على
      // مخطط مطابق ما كانتش بتتبلّغ أصلاً (U-042). التطبيع idempotent:
      // اللي اتصلّح واتكتب ما بيتصلّحش تاني، وتقاريره بتتصفّر لوحدها.
      // E999/M-037 (وجه متبقٍّ): التحويل المسبق هنا (قسم مش قائمة ⇒ [])
      // كان بيعدّي على حجر `normalizeData` — القسم التالف يختفي من المرآة
      // بلا نسخة إنقاذ ولا تحذير ولا وقف كتابة، وأول كتابة تلقائية تدهسه.
      // الخام بيروح للتطبيع زي ما هو، والحجر هناك هو نقطة القرار الواحدة
      // لكل المسارات (مرآة/قاعدة/استيراد).
      memoryCache = normalizeData(parsed, { surfaceInvalidDates: false });
      noteNewerSchema(parsed);
      if (schemaMigrated) (memoryCache as any).schemaVersion = SCHEMA_VERSION;
      // الكتابة على القرص مرة واحدة لو التطبيع/الترحيل غيّر المحتوى فعلاً،
      // مختومة على المحتوى الجديد (U-006) وبلا تقديم savedAt/revision.
      // ملف بلا بصمة يفضل بلا بصمة (e302)، وunverified يفضل معلَّم.
      // U-26: بصمة واحدة على المحتوى المطبَّع بتقارن بالبصمة الأصلية —
      // تساويها يعني التطبيع ما غيّرش حاجة، فلا إعادة ختم ولا كتابة مرآة.
      // (كانت مقارنتين canonical كاملتين + ختم تالت.)
      let contentChanged = schemaMigrated;
      let normalizedHash: string | null = null;
      const originalHash = (parsed as any)?.integrityHash;
      try {
        if (originalHash && originalHash !== 'unverified' && !integrityUnverified) {
          normalizedHash = String(originalHash).startsWith(INTEGRITY_V2_PREFIX)
            ? computeIntegrityHashV2(memoryCache)
            : computeIntegrityHash(memoryCache);
          contentChanged = contentChanged || normalizedHash !== originalHash;
        } else {
          contentChanged = contentChanged
            || canonicalJson(parsed) !== canonicalJson(memoryCache);
        }
      } catch { /* مقارنة فاشلة: نكتب احتياطاً لو فيه ترحيل */ }
      // B1/M-037: صفوف محجورة لسه بلا إقرار — القرص ما يتكتبش فوقه تلقائياً
      if (contentChanged && !quarantinePendingAck) {
        memoryCache = normalizedHash
          ? { ...(memoryCache as any), integrityHash: normalizedHash }
          : sealIfWasSealed(memoryCache);
        try {
          localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache));
        } catch (migErr) {
          lastLoadWarning =
            'اتعمل ترحيل لبيانات البرنامج بس **ما قدرناش نحفظه على الجهاز** '
            + '(مساحة أو صلاحية تخزين). الشغل شغال، والترحيل هيتكرر عند كل تشغيل لحد ما الحفظ ينجح — '
            + 'اعمل نسخة احتياطية وافرّغ مساحة على الجهاز.';
          console.error('ترحيل المخطط لم يُحفظ على القرص', migErr);
        }
      }
      startupSealed.add(memoryCache as object);
      setSessionBaselineExact(memoryCache as AppData);
      return memoryCache as AppData;
    }
  } catch (loadErr) {
    // B1/M-041: catch عام كان بيفتح محل فاضي بصمت لو التطبيع رمى لسبب
    // غير تلف JSON. دلوقتي: خام موجود ولسه ما اتعملوش إنقاذ ⇒ إنقاذ +
    // تحذير صريح، ومفيش حفظ تلقائي فوق التالف قبل إقرار/استرجاع.
    if (rawForRescue && !rescuedKeyThisLoad) {
      try { rescueCorruptRaw(rawForRescue); } catch { /* التحذير تحت */ }
    }
    if (!lastIntegrityNotice) {
      lastIntegrityNotice =
        'تعذّر قراءة البيانات المحفوظة (' + String((loadErr as any)?.message || loadErr) + ') — '
        + 'البرنامج فتح فاضي ونسخة الإنقاذ محفوظة على الجهاز. استرجع آخر نسخة احتياطية من الإعدادات.';
    }
    quarantinePendingAck = true;
  }

  const data = getDefaultData();
  memoryCache = data;
  setSessionBaselineExact(data);
  // AGP-192: وصلنا هنا بعد تلف ومعانا مفيش نسخة سليمة — يعني المحل فتح **فاضي**.
  // الرسالة لازم تقول كده، وتقول فين النسخة وإزاي ترجع، بدل ما توهم المستخدم
  // إنه شايف بياناته.
  if (rescuedKeyThisLoad) {
    lastLoadWarning =
      'البيانات المحفوظة على الجهاز كانت تالفة (ملف غير مكتمل)، واتعملت نسخة إنقاذ '
      + 'باسم «' + rescuedKeyThisLoad + '» — البرنامج فتح بمحل فاضي (مفيش عملاء ولا فواتير). '
      + 'البيانات القديمة محفوظة في نسخة الإنقاذ دي ومش هتتمسح؛ استرجعها من '
      + '«الإعدادات ← استيراد نسخة احتياطية» أو من نسخة الإنقاذ.';
    rescuedKeyThisLoad = null;
  }
  return data;
}

/**
 * R38 (طلب المالك): الترحيل كان بيحصل في الذاكرة بس، فالبانر «اتعرّف على N
 * مرتجع ملغي قديم» كان بيطلع في **كل تشغيل**، والملاحظة القديمة تفضل موسومة
 * على القرص للأبد. بقى: لو الترحيل غيّر حاجة، بنكتب النسخة المترحّلة على
 * القرص **مرة واحدة** في نفس التحميل (اللوكال + الهاتف)، والمرة الجاية مفيش
 * ترحيل ⇒ مفيش بانر.
 */
function migrationChangedData(): boolean {
  const canc = lastCancelledReturnMigration;
  const dates = lastDateMigration;
  return Boolean(
    (canc && (canc.cancelled > 0 || canc.cashTags > 0))
    || (dates && dates.normalized.length > 0)
  );
}

/** كتب الترحيل على القرص مرة واحدة. بيرجع true لو حصلت كتابة. */
export async function flushMigrationToDisk(): Promise<boolean> {
  if (!migrationChangedData() || !memoryCache) return false;
  // B1/M-037: لا كتابة تلقائية فوق بيانات فيها صفوف محجورة قبل الإقرار
  if (quarantinePendingAck) return false;
  // U-006: الختم بيتعاد على المحتوى المترحّل (لو كان مختوم)، بلا تقديم
  // savedAt/revision وبلا غسل unverified.
  memoryCache = sealIfWasSealed(memoryCache);
  let ok = true;
  try {
    localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache));
  } catch (migErr) {
    ok = false;
    lastLoadWarning =
      'اتعمل ترحيل لبيانات البرنامج بس **ما قدرناش نحفظه على الجهاز** '
      + '(مساحة أو صلاحية تخزين). الشغل شغال، والترحيل هيتكرر عند كل تشغيل لحد ما الحفظ ينجح.';
    console.error('ترحيل المخطط لم يُحفظ على القرص', migErr);
  }
  try {
    if (isCapacitorNative()) await saveToCapacitorData(memoryCache);
  } catch (migErr) {
    ok = false;
    if (!lastLoadWarning) {
      lastLoadWarning =
        'اتعمل ترحيل لبيانات البرنامج بس **ما قدرناش نحفظه في قاعدة الهاتف**. '
        + 'الشغل شغال على النسخة المحلية، والترحيل هيتكرر عند كل تشغيل لحد ما الحفظ ينجح.';
    }
    console.error('ترحيل المخطط لم يُحفظ في قاعدة الهاتف', migErr);
  }
  if (ok) setSessionBaselineExact(memoryCache);
  return ok;
}

function countRecords(d: AppData): number {
  // B1/M-029: المصروفات (والمرتجعات/المدفوعات) بيانات محل حقيقية — ملف
  // مصروفات بس كان بيتحسب فاضي فيترفض/يندهس كأنه صفر.
  const n = (v: any) => (Array.isArray(v) ? v.length : 0);
  return n(d.customers) + n(d.products) + n(d.invoices)
    + n(d.representatives) + n(d.stockReceipts) + n(d.collections)
    + n(d.openingStockDocs) + n((d as any).expenses)
    + n(d.returns) + n(d.payments)
    + n(d.representativeReturns);
}

/**
 * آخر نتيجة ربط للصفوف القديمة — للعرض في التشخيص وللحراس.
 * الربط بيحصل هنا، في المسار المشترك، فالحاسوب والموبايل بيطبقوا نفس القواعد.
 */
let lastLegacyLink: LegacyLinkReport | null = null;
export function getLastLegacyLinkReport(): LegacyLinkReport | null {
  return lastLegacyLink;
}


/**
 * R31 (A-06): تطبيع تواريخ البيانات القديمة مرة واحدة عند التحميل.
 * العيب المقاس: صف مخزَّن بتاريخ «2026/12/01» كان بيفضل بالصيغة دي لحد ما
 * المستخدم يفتح الصف ويحفظه من الشاشة — وأي مقارنة نصية أو ترتيب بيفشل قبله.
 * الترحيل هنا في المسار المشترك (محلي + SQLite + استيراد)، فبيفضل مرة واحدة.
 */
export interface DateMigrationReport {
  invoices: number; returns: number; collections: number; customerSettlements: number;
  stockReceipts: number; representativeReturns: number; openingStockDocs: number;
  /** الصفوف اللي اتطبَّعت فعلاً — بتراجع من صاحب المحل (مفيش تخمين صامت) */
  normalized: Array<{ label: string; from: string; to: string }>;
  /** صفوف مخزَّنة بتاريخ مستحيل (شهر ١٣، يوم ٤٥، نص) — مينفعش تتصلّح أوتوماتيك، فبتتبلّغ */
  invalid: Array<{ label: string; date: string }>;
}
let lastDateMigration: DateMigrationReport | null = null;
export function getLastDateMigrationReport(): DateMigrationReport | null { return lastDateMigration; }

const DATE_SECTION_LABEL: Record<string, string> = {
  invoices: 'فاتورة', returns: 'مرتجع', collections: 'تحصيل', customerSettlements: 'تسوية عميل',
  stockReceipts: 'استلام', representativeReturns: 'مرتجع مندوب', openingStockDocs: 'بضاعة أول المدة'
};

/**
 * نص التقرير اللي بيتعرض لصاحب المحل عند التحميل.
 * ليه: التواريخ القديمة بالسلاش بتتطبَّع في صمت، ولو الصيغة كانت شهر/يوم
 * هتتقلب والفلوس ما بتتأثرش — فبدل التخمين، بنعرض الصفوف اللي اتغيّرت
 * والصفوف المستحيلة اللي محتاجة تصحيح يدوي.
 */
export function describeDateMigration(rep: DateMigrationReport | null): string | null {
  if (!rep) return null;
  const parts: string[] = [];
  if (rep.normalized.length) {
    const sample = rep.normalized.slice(0, 5).map(r => `${r.label} (${r.from} ← ${r.to})`).join(' · ');
    const more = rep.normalized.length > 5 ? ` و${rep.normalized.length - 5} صف كمان` : '';
    parts.push(`اتصلّحت ${rep.normalized.length} تاريخ قديم عند التحميل (الترتيب بقى مظبوط): ${sample}${more}. راجعهم لو الصيغة القديمة كانت شهر/يوم.`);
  }
  if (rep.invalid.length) {
    const sample = rep.invalid.slice(0, 5).map(r => `${r.label}: «${r.date}» غير صالح`).join(' · ');
    const more = rep.invalid.length > 5 ? ` و${rep.invalid.length - 5} صف كمان` : '';
    parts.push(`فيه ${rep.invalid.length} صف بتاريخ غير صالح محتاج تصحيح يدوي — افتح الصف وصحّح تاريخه: ${sample}${more}.`);
  }
  return parts.length ? parts.join('\n\n') : null;
}

/**
 * A-07 (R37): المرتجع الملغي القديم.
 * الصفوف القديمة كانت بتتوسم في الملاحظات «[ملغي 2026-12-02] السبب» **بلا**
 * `cancelledAt`، فكانت بتتحسب سارية: رصيد العميل بيقل بمبلغ المرتجع، وحذف
 * الفاتورة بيتقفل «عليها ١ مرتجع مسجَّل». الترحيل بيحوّل الوسم لعلم حقيقي
 * مرة واحدة، وبيشيل الوسم من النص. ونفس الحكاية لوسم «[كاش لم يُرَد: N]».
 */
export interface CancelledReturnMigrationReport {
  cancelled: number;
  cashTags: number;
  labels: string[];
}
let lastCancelledReturnMigration: CancelledReturnMigrationReport | null = null;
export function getLastCancelledReturnMigrationReport(): CancelledReturnMigrationReport | null {
  return lastCancelledReturnMigration;
}

// A-07 (المراجع): الوسم ممكن يكون **جوّه** النص مش في أوله
// («بضاعة مكسورة [ملغي 2026-12-02]») — كان بيتجاهل والرصيد يفضل غلط.
const CANCELLED_TAG = /\[ملغي\s*(\d{4}-\d{2}-\d{2})\]\s*/;
const CASH_TAG = /\[كاش لم يُرَد:\s*([0-9.]+)\]\s*/;

function migrateCancelledReturnNotes(d: AppData): AppData {
  const rep: CancelledReturnMigrationReport = { cancelled: 0, cashTags: 0, labels: [] };
  const returns = ((d as any).returns || []).map((r: any) => {
    let notes = String(r?.notes || '');
    let next = r;
    const tag = notes.match(CANCELLED_TAG);
    if (tag && !next.cancelledAt) {
      const reason = notes.replace(CANCELLED_TAG, '').trim();
      next = { ...next, cancelledAt: `${tag[1]}T00:00:00.000Z`, cancelReason: reason || 'ملغي (ترحيل بيانات قديمة)' };
      notes = reason;
      rep.cancelled += 1;
      rep.labels.push(`${next.number || next.id || ''} — أُلغي في ${tag[1]}`);
    }
    if (CASH_TAG.test(notes)) {
      const cash = Number((notes.match(CASH_TAG) as RegExpMatchArray)[1]) || 0;
      next = { ...next, cashRefundOutstanding: cash };
      notes = notes.replace(CASH_TAG, '').trim();
      rep.cashTags += 1;
    }
    // U-31: مرتجع ملغي قديم كاشه المسترد موجود وحالة ردّه غير مسجلة —
    // علم مراجعة صريح عند أول فتح/استيراد، بلا تخمين مستحق أو مردود.
    // الحسم الصريح (مستحق/مردود مسجل) لا يُعلَّم.
    if (next.cancelledAt && Number(next.refundAmount) > 0
      && next.cashRefundOutstanding == null
      && next.cashRefundReturnedAmount == null
      && next.cashRefundReviewNeeded !== false) {
      if (next.cashRefundReviewNeeded !== true) {
        next = { ...next, cashRefundReviewNeeded: true };
        rep.cashTags += 1;
        rep.labels.push(`${next.customerName || next.id || ''} — كاش مرتجع ملغي ${next.refundAmount} يحتاج مراجعة`);
      }
    }
    return next === r ? r : { ...next, notes };
  });
  lastCancelledReturnMigration = rep;
  if (rep.cancelled || rep.cashTags) devInfo('[cancelled-return-migration]', rep);
  return { ...d, returns } as AppData;
}

function normalizeLegacyDates(d: AppData): AppData {
  const rep: DateMigrationReport = {
    invoices: 0, returns: 0, collections: 0, customerSettlements: 0, stockReceipts: 0, representativeReturns: 0, openingStockDocs: 0,
    normalized: [], invalid: []
  };
  const fix = <T extends { date?: string }>(rows: T[] | undefined, key: keyof DateMigrationReport, section: string): T[] =>
    (rows || []).map((row: any) => {
      const raw = row?.date;
      if (raw == null || raw === '') return row; // الفاضي مش ترحيل — بيتفحص عند الحفظ
      const fixed = normalizeDateStr(raw);
      const label = `${DATE_SECTION_LABEL[section] || section} ${row?.number || row?.id || ''}`.trim();
      if (!fixed) {
        (rep.invalid as Array<{ label: string; date: string }>).push({ label, date: String(raw) });
        return row;
      }
      if (fixed !== raw) {
        (rep[key] as number) += 1;
        (rep.normalized as Array<{ label: string; from: string; to: string }>).push({ label, from: String(raw), to: fixed });
        return { ...row, date: fixed };
      }
      return row;
    });
  const out: AppData = {
    ...d,
    invoices: fix(d.invoices, 'invoices', 'invoices'),
    returns: fix((d as any).returns, 'returns', 'returns'),
    collections: fix(d.collections, 'collections', 'collections'),
    customerSettlements: fix((d as any).customerSettlements, 'customerSettlements', 'customerSettlements'),
    stockReceipts: fix((d as any).stockReceipts, 'stockReceipts', 'stockReceipts'),
    representativeReturns: fix((d as any).representativeReturns, 'representativeReturns', 'representativeReturns'),
    openingStockDocs: fix((d as any).openingStockDocs, 'openingStockDocs', 'openingStockDocs')
  };
  lastDateMigration = rep;
  if (rep.normalized.length || rep.invalid.length) devInfo('[date-migration]', rep);
  return out;
}

/**
 * E986 (محاكاة عكسية): بيانات محلية تالفة/معدّلة من برّه كانت بتوصل
 * للشاشات زي ما هي — رصيد افتتاحي Infinity (من 1e999 في JSON) يسمّم كل
 * الأرصدة بـNaN، وعميل/صنف/مندوب بلا اسم يظهر بلا هوية. هنا: أي رقم
 * غير منتهٍ يبقى صفرًا (لا تخمين لقيمة)، والاسم الفارغ ياخد اسمًا
 * وصفيًا ظاهرًا بدل حذف السجل بصمت — السجل يفضل والموظف يسمّيه.
 */
function sanitizeLoadedData(data: AppData): AppData {
  const walk = (x: any, depth: number): any => {
    if (depth > 10 || x === null || x === undefined) return x;
    if (typeof x === 'number') return Number.isFinite(x) ? x : 0;
    if (Array.isArray(x)) return x.map(v => walk(v, depth + 1));
    if (typeof x === 'object') {
      const out: any = {};
      for (const [k, v] of Object.entries(x)) out[k] = walk(v, depth + 1);
      return out;
    }
    return x;
  };
  const clean: AppData = walk(data, 0);
  const nameOr = (rows: any, fallback: string) => (Array.isArray(rows) ? rows : []).map((r: any) =>
    r && typeof r === 'object' && !String(r.name ?? '').trim() ? { ...r, name: fallback } : r);
  clean.customers = nameOr(clean.customers, 'عميل بدون اسم');
  clean.products = nameOr(clean.products, 'صنف بدون اسم');
  clean.representatives = nameOr(clean.representatives, 'مندوب بدون اسم');
  return clean;
}

/**
 * B1/M-037 + M-041: صف تالف (null/مش كائن) أو قسم مش قائمة كان بيعدّي
 * التحميل ويتكتب تاني على القرص، أو يرمي في catch صامت فيفتح محل فاضي.
 * دلوقتي: الصفوف التالفة بتتحجر — الخام كله بيتحفظ في نسخة إنقاذ
 * مجرّدة الأسرار، تحذير صريح بعددها وأقسامها، والبرنامج بيشتغل بالسليم
 * بس. وإعادة الكتابة التلقائية على القرص بتقف لحد إقرار (تجاهل اللافتة
 * أو حفظ صريح من المستخدم أو استيراد) عشان التالف ما يندهسش بصمت.
 * الإنقاذ هنا على **تلف مؤكد** بس (صف/قسم بشكل مستحيل)، مش على أي اختلاف.
 */
export interface QuarantineReport { count: number; sections: string[]; rescueKey: string | null }
let lastQuarantineReport: QuarantineReport | null = null;
let quarantinePendingAck = false;
let lastQuarantineSignature = '';
export function getLastQuarantineReport(): QuarantineReport | null { return lastQuarantineReport; }
export function isQuarantinePendingAck(): boolean { return quarantinePendingAck; }

const DATA_SECTIONS = ['customers', 'representatives', 'products', 'invoices', 'collections',
  'returns', 'stockReceipts', 'representativeReturns', 'payments', 'stockMovements',
  'openingStockDocs', 'inventoryLayers', 'auditLogs', 'expenses', 'customerSettlements', 'requestLedger'] as const;

function quarantineInvalidRows(d: any): any {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return d;
  let count = 0;
  const sections: string[] = [];
  const out: any = { ...d };
  for (const key of DATA_SECTIONS) {
    const v = (d as any)[key];
    if (v === undefined) continue;
    if (!Array.isArray(v)) {
      count += 1; sections.push(key); out[key] = [];
      continue;
    }
    const bad = v.filter((row: any) => !row || typeof row !== 'object' || Array.isArray(row)).length;
    if (bad > 0) {
      count += bad; sections.push(key);
      out[key] = v.filter((row: any) => row && typeof row === 'object' && !Array.isArray(row));
    }
  }
  // E999/M-037: إعدادات/ترخيص بشكل مستحيل (نص/قائمة/رقم) نفس تلف القسم —
  // كان بيتبدّل بالافتراضي بصمت في مسار المرآة فيضيع كود التفعيل/كلمة
  // سر الأرباح بلا إنقاذ. بيتحجر بنفس الطريق، والتطبيع بيكمّل الافتراضي.
  for (const key of ['settings', 'license'] as const) {
    const v = (d as any)[key];
    if (v === undefined) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) {
      count += 1; sections.push(key); out[key] = {};
    }
  }
  if (!count) return d;
  // نفس التلف بالحرف ما يتعملوش نسخة إنقاذ جديدة كل تحميل/تطبيع
  let signature = '';
  try { signature = canonicalJson(d); } catch { signature = String(count) + sections.join(','); }
  let rescueKey: string | null = lastQuarantineReport?.rescueKey || null;
  if (signature !== lastQuarantineSignature) {
    lastQuarantineSignature = signature;
    rescueKey = null;
    try {
      const protectedRaw = scrubCorruptRawText(JSON.stringify(d));
      rescueKey = CORRUPT_RESCUE_PREFIX + new Date().toISOString().replace(/[:.]/g, '-');
      try {
        if (localStorage.getItem(rescueKey) != null) rescueKey = `${rescueKey}-${Math.floor(Math.random() * 1e6)}`;
      } catch { /* ignore */ }
      try { localStorage.setItem(rescueKey, protectedRaw); }
      catch { pruneAuxiliaryBackups(); localStorage.setItem(rescueKey, protectedRaw); }
      const key = rescueKey;
      void protectInternalBackupJson(protectedRaw).then((envelope) => {
        try {
          if (envelope !== protectedRaw && localStorage.getItem(key) === protectedRaw) {
            localStorage.setItem(key, envelope);
          }
        } catch { /* المجرّد الصريح باقي */ }
      }).catch(() => { /* المجرّد الصريح باقي */ });
      lastCorruptRescueKey = rescueKey;
      pruneAuxiliaryBackups(rescueKey);
    } catch { rescueKey = null; }
  }
  lastQuarantineReport = { count, sections, rescueKey };
  quarantinePendingAck = true;
  lastIntegrityNotice =
    `فيه ${count} صف تالف في البيانات المحفوظة (${sections.join('، ')}) — اتحجرت في نسخة إنقاذ`
    + (rescueKey ? ` باسم «${rescueKey}»` : ' (ما قدرناش نكتب نسخة الإنقاذ — فضّي مساحة)')
    + ' والبرنامج شغال بالصفوف السليمة بس. راجع نسختك الاحتياطية قبل ما تعتمد على الأرقام.';
  return out;
}

export function normalizeData(
  d: any,
  options?: { surfaceInvalidDates?: boolean }
): AppData {
  d = quarantineInvalidRows(normalizeImportAliases(d));
  const base = getDefaultData();
  // `deviceState` غلاف ملف التصدير بس (حالة جهاز جانبية) — مش جزء من
  // بيانات المحل المخزَّنة، فما يدخلش القاعدة ولا يفضل يتنسخ في كل حفظة.
  const { deviceState: _exportOnlyDeviceState, ...rest } = (d || {}) as any;
  // E999/M-037: بعد الحجر، أي قسم لسه مش قائمة معناه غايب أصلاً (بيانات
  // قديمة) — بيكمّل فاضي هنا في المسار المشترك، مش تحويل مسبق في مسار
  // المرآة كان بيخفي التلف عن الحجر. `undefined` صريح في الخام كان
  // بيدهس افتراضي الأساس بالانتشار فيوصل للشاشات مش قائمة.
  const section = (k: string) => (Array.isArray(d?.[k]) ? d[k] : []);
  const merged = {
    ...base,
    ...rest,
    customers: section('customers'),
    representatives: section('representatives'),
    products: section('products'),
    invoices: section('invoices'),
    collections: section('collections'),
    customerSettlements: section('customerSettlements'),
    returns: section('returns'),
    stockReceipts: section('stockReceipts'),
    payments: section('payments'),
    auditLogs: section('auditLogs'),
    requestLedger: section('requestLedger').filter((e: any) => e && typeof e.k === 'string' && e.k
      && typeof e.f === 'string').map((e: any) => ({ k: String(e.k), f: String(e.f), at: String(e.at || '') })),
    openingStockDocs: section('openingStockDocs').map((doc: any) => ({
      ...doc,
      lines: doc?.lines || [],
      adjustments: doc?.adjustments || []
    })),
    inventoryLayers: d?.inventoryLayers || [],
    representativeReturns: d?.representativeReturns || [],
    expenses: Array.isArray(d?.expenses) ? d.expenses : [],
    stockMovements: d?.stockMovements || [],
    // E998: شعار بمصدر غير مقبول (javascript:/http:/نص) كان بيعدي الاستيراد
    // ويفضل حي في الإعدادات والتصدير الجاي — يتشال هنا في مسار التحميل
    // المشترك، ونفس قرار pdf.ts (sanitizeLogoSource) بلا قاعدة تانية.
    settings: { ...defaultSettings, ...(d?.settings || {}),
      logo: sanitizeLogoSource(d?.settings?.logo) || undefined },
    license: { ...defaultLicense, ...(d?.license || {}) },
    trialStart: d?.trialStart || base.trialStart,
    // مهم: لو البيانات القديمة مفيهاش الحقل، نسيبه غايب عشان تاخد ١٠ مش ٣٠
    trialPeriodDays: d?.trialPeriodDays
  };
  lastLegacyLink = linkLegacyRows(merged);
  const r = lastLegacyLink;
  if (r.collectionsLinked || r.returnsLinked || r.paymentsLinked || r.collectionsAmbiguous || r.returnsAmbiguous || r.paymentsAmbiguous) {
    devInfo('[legacy-link]', r);
  }
  // R9: مسار SQLite/الهاتف (loadDataAsync) كان ما بينادي الترحيل خالص ⇒ رقمين
  // لنفس العميل (الشاشة غير الخام). الترحيل هنا في المسار المشترك لكل التحميلات.
  // R21c: تزامن المتبقي عند التحميل كمان، عشان ملف قديم ما يفضلش شايل رقم قديم
  // لحد أول حفظة (كان الأثر صفر لأن مفيش شاشة بتقراه، لكن مصدر واحد أنضف).
  // E1011: ملف بلا currentStock/طبقات (مشترك كمبيوتر+هاتف) كان يسيب
  // المخزون undefined وأول بيع بعده مجهول التكلفة — إعادة بناء الرف
  // والطبقات من المستندات هنا في مسار التطبيع المشترك (استيراد+تحميل)،
  // بلا لمس تكلفة أي بيع قديم مختومة.
  // E1040: صنف اتحذف في إصدار قديم ومستنداته/حركاته باقية كان بيخلي
  // تصدير البرنامج نفسه غير قابل للاسترجاع. يُعاد إنشاؤه متوقفًا
  // بنفس معرّفه واسمه اللقطة هنا في مسار التطبيع المشترك (تحميل+
  // استيراد)، ورصيده يتعاد بناؤه من مستنداته في rebuildMissingStock.
  const out = alignRepairedStock(reconcileStockLayers(rebuildMissingStock(repairOrphanProducts(sanitizeLoadedData(syncInvoiceRemaining(migrateLegacyReceiptPayments(migrateLegacyPaidField(normalizeLegacyDates(migrateCancelledReturnNotes(merged))))))).data)));
  // U-042: التاريخ المستحيل بيبقى زي ما هو (مفيش تخمين) بس لازم يوصل
  // للمستخدم على كل مسار تحميل — تقرير المرآة بيتعرض من loadData، وتقرير
  // القاعدة كان بيضيع لأن لافتة التواريخ بتتاخد قبل loadDataAsync. هنا
  // بيتحط في لافتة التحميل اللي الواجهة بتقراها بعد التحميل غير المتزامن.
  if (options?.surfaceInvalidDates !== false
    && lastDateMigration && lastDateMigration.invalid.length && !lastIntegrityNotice) {
    const text = describeDateMigration(lastDateMigration);
    if (text) lastIntegrityNotice = text;
  }
  return out;
}

/**
 * نسخة استرجاع: لا نمسح النسخة الخاسرة، نحفظها تحت مفتاح مؤقت.
 * E975 (عيب ٥): النسخة محمية دائماً (مجرّدة الأسرار + مشفّرة لو
 * Keystore متاح) — كانت كاملة صريحة رغم تعليق بيقول العكس. الاسترجاع
 * على نفس الجهاز بيفكّها في restoreSafetyBackup وبيمر على الاستيراد،
 * والدمج بيحفظ ترخيص/أقفال الجهاز الحالي. نسخة مطابقة لأحدث نسخة
 * استرجاع موجودة ما بتتكررش.
 */
async function keepRecoveryCopy(source: 'local' | 'sqlite', data: AppData): Promise<void> {
  try {
    let complete: string;
    try {
      complete = JSON.stringify(buildCompleteBackup(data));
    } catch {
      const raw: any = { ...(data as any) };
      delete raw.integrityHash;
      complete = JSON.stringify(raw);
    }
    const scrubbed = scrubInternalBackupJson(complete);
    // منع تكرار نفس النسخة كل فتح: أحدث نسخة استرجاع بنفس المحتوى
    // المجرّد تكفي (المقارنة بعد فك الحماية على نفس الجهاز)
    const newest = listRecoveryBackups().find(b => b.kind === 'recovery');
    if (newest) {
      try {
        const existing = await unprotectInternalBackupJson(String(localStorage.getItem(newest.key) || ''));
        if (existing && canonicalJson(JSON.parse(existing)) === canonicalJson(JSON.parse(scrubbed))) return;
      } catch { /* نسخة قديمة غير مقروءة: نكتب الجديدة */ }
    }
    const snapshot = await protectInternalBackupJson(complete);
    const key = `agri-plus-recovery-${source}-${new Date().toISOString()}`;
    try {
      localStorage.setItem(key, snapshot);
    } catch {
      pruneAuxiliaryBackups();
      localStorage.setItem(key, snapshot);
    }
    pruneAuxiliaryBackups(key);
  } catch { /* حصة: النسخة الفائزة هي الأصل، والخاسرة محاولة أخيرة */ }
}

/**
 * الترخيص لا يخضع لقاعدة «الأحدث يفوز»: لو نسخة أقدم هي الوحيدة التي تحمل
 * كوداً موقَّعاً، نحتفظ بكودها ونعيد التحقق منه — وإلا فقد عميل دافع تفعيله
 * بسبب نسخة محلية قديمة.
 */
function preferredLicense(a: AppData, b: AppData): LicenseInfo | undefined {
  if (a?.license?.licenseCode) return a.license;
  if (b?.license?.licenseCode) return b.license;
  return undefined;
}

function timeOf(d: AppData | null | undefined): number {
  const t = d?.savedAt ? Date.parse(d.savedAt) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/**
 * التحقق من الترخيص المخزَّن عند كل إقلاع — الكود الموقَّع هو مصدر الحقيقة.
 * أي ترخيص مكتوب يدوياً أو مستورد من ملف بدون كود موقَّع يُرجَع للتجربة.
 * (هذا يمنع أيضاً ملف استيراد مكتوب فيه activated=true من فتح البرنامج مجاناً)
 */
/**
 * آخر سبب رفض للترخيص — عشان الشاشة تقول «منتهي» ولا «جهاز تاني» ولا «توقيع».
 */
let lastLicenseWarning: string | null = null;
export function getLastLicenseWarning(): string | null {
  return lastLicenseWarning;
}

/** هوية الجهاز الحالية: من الجسر على الحاسوب، وإلا المخزَّنة */
async function currentDeviceId(fallback: string): Promise<string> {
  try {
    const api = (window as any).electronAPI;
    if (api?.getMachineId) {
      const id = await api.getMachineId();
      if (id) return String(id);
    }
  } catch { /* الموبايل أو المتصفح */ }
  // PH-34: على الهاتف لازم هوية **الجهاز الحالي** من `mobileDeviceId`، مش
  // المعرّف المحفوظ جوّه البيانات — وإلا نسخ ملف البيانات لجهاز تاني بياخد الترخيص معاه.
  try {
    if (isCapacitorNative()) {
      const id = await getMobileDeviceId();
      if (id) return String(id);
    }
  } catch { /* فشل قراءة الهوية — نرجع للمحفوظ */ }
  return fallback;
}

/**
 * PH-35: بناخد دالة التحقق كوسيط (الافتراضي هو الحقيقي) عشان الحارس يقدر
 * يشغّل نفس الكود بحالات: تحقق سليم، كود مرفوض، وقراءة فاشلة بترمي استثناء.
 */
export async function enforceLicenseIntegrity(
  data: AppData,
  verify: typeof verifyMobileLicenseCode = verifyMobileLicenseCode
): Promise<AppData> {
  const lic = data.license;
  if (!lic?.activated) return data;
  if (!lic.licenseCode) {
    return { ...data, license: { activated: false, type: 'trial', machineId: lic.machineId || '' } } as AppData;
  }
  try {
    // بنتحقق بهوية الجهاز الحالية المثبَّتة، مش بالمعرّف المحفوظ جوه الملف —
    // وإلا تحديث أو عتاد متغيّر يخلّي كوداً صالحاً يترفض
    const deviceId = await currentDeviceId(lic.machineId || '');
    const res = await verify(lic.licenseCode, deviceId);
    if (!res.valid) {
      // نحتفظ بالكود المخزَّن (للتشخيص) لكن لا نثق به، ونحفظ سبب الرفض
      lastLicenseWarning = res.message;
      return { ...data, license: { activated: false, type: 'trial', machineId: deviceId, licenseCode: lic.licenseCode } } as AppData;
    }
    lastLicenseWarning = null;
    const nextLic = {
      ...lic,
      activated: true,
      type: res.type || lic.type,
      expiresAt: res.expiresAt,
      licenseCode: lic.licenseCode
    };
    // لا تغيير فعلي = نفس الكائن بهويته (لا إعادة ختم ولا كسر كاش)
    if (JSON.stringify(nextLic) === JSON.stringify(lic)) return data;
    return { ...data, license: nextLic } as AppData;
  } catch {
    // PH-35: فشل قراءة/تحقق (ملف تالف، صلاحيات، قراءة فاشلة) مش ترخيص غير صالح.
    // قبل كده كان بيحوّل الحالة لتجربة ويمسح الكود المحفوظ، فيصحى محل دافع
    // نسخة تجريبية بسبب خطأ عابر — والحالة المتدهورة دي كانت بتتحفظ.
    // دلوقتي: الكود وآخر حالة موثوقة بيفضلوا، والمستخدم بيشوف رسالة إعادة محاولة.
    lastLicenseWarning = 'تعذّر التحقق من الترخيص دلوقتي (فشل قراءة). الترخيص المحفوظ ما اتغيّرش — أعد فتح البرنامج، ولو الرسالة فضلت ابعت الرسالة دي للدعم.';
    return data;
  }
}

/**
 * مقارنة نسختين عند الإقلاع: savedAt الأول، وrevision كاسر تعادل (U-009:
 * كتابتين في نفس المللي ثانية بمحتوى مختلف ما يتحسموش بالحظ).
 */
function compareDataVersion(a: AppData, b: AppData): number {
  const byTime = timeOf(a) - timeOf(b);
  if (byTime !== 0) return byTime;
  return (Number((a as any)?.revision) || 0) - (Number((b as any)?.revision) || 0);
}

function sameContent(a: AppData, b: AppData): boolean {
  try { return canonicalJson(a) === canonicalJson(b); } catch { return false; }
}

/**
 * E975 (عيب ٥): مقارنة المرآة المجرّدة بقاعدة كاملة كانت بتطلع «مختلف»
 * كل فتح بسبب الأسرار المجرّدة بس، فنسخة recovery جديدة تتكتب كل مرة.
 * المقارنة هنا على الشكل المجرّد من الطرفين: اختلاف أسرار فقط مش
 * اختلاف بيانات، واختلاف بيانات حقيقي لسه بيبان وبيتحفظ له نسخة.
 */
export function sameContentIgnoringSecrets(a: AppData, b: AppData): boolean {
  // U-26: نفس الكتابة (revision+writeToken) = نفس المحتوى، بلا تجريد
  // ومقارنة canonical كاملة للطرفين عند كل فتح.
  const tokenA = (a as any)?.writeToken;
  const tokenB = (b as any)?.writeToken;
  if (tokenA && tokenA === tokenB
    && (Number((a as any)?.revision) || 0) === (Number((b as any)?.revision) || 0)) {
    return true;
  }
  try {
    const scrubA = JSON.parse(scrubInternalBackupJson(JSON.stringify(a)));
    const scrubB = JSON.parse(scrubInternalBackupJson(JSON.stringify(b)));
    // حقول إصدار/وقت/ختم مش محتوى محل: اختلافها وحده مش خسارة بيانات
    for (const o of [scrubA, scrubB]) {
      delete o.integrityHash;
      delete o.schemaVersion;
      delete o.savedAt;
      delete o.revision;
      // حالة تفعيل مشتقة من فحص الكود كل تحميل — اختلافها وحده مش
      // اختلاف بيانات يستاهل نسخة recovery كل فتح
      if (o.license && typeof o.license === 'object') {
        delete o.license.activated;
        delete o.license.expiresAt;
        delete o.license.machineId;
        delete o.license.type;
      }
    }
    return canonicalJson(scrubA) === canonicalJson(scrubB);
  } catch { return sameContent(a, b); }
}

/**
 * Call once on app start to load from SQLite (Electron/Capacitor).
 * U-009: نداءات متزامنة بتشارك وعد تحميل واحد، والحفظ أثناء التحميل
 * بيترفض في saveData/saveDataToSqlite/flush/import بدل ما يدهس نسخة قاعدة
 * لسه ما وصلتش.
 */
/**
 * E975 (عيب ١): المرآة المجرّدة لو كسبت المقارنة (أحدث) ما تمسحش أسرار
 * القاعدة الكاملة لما تتكتب فوقها — تجزئات القفل/الأرباح وكود الدعوة
 * بترجع من نسخة القاعدة، والترخيص بيعالجه preferredLicense.
 */
function mergeSecretsFromDatabase(winner: AppData, dbData: AppData): AppData {
  const w: any = winner.settings || {};
  const d: any = dbData.settings || {};
  let next: any = null;
  for (const k of ['appLockPinHash', 'profitPassword', 'profitRecoveryHash', 'inviteCode']) {
    if (!w[k] && d[k]) { if (!next) next = { ...w }; next[k] = d[k]; }
  }
  return next ? ({ ...winner, settings: next } as AppData) : winner;
}

export function loadDataAsync(): Promise<AppData> {
  if (loadInFlight) return loadInFlight;
  const run = loadDataAsyncInner();
  loadInFlight = run;
  const clear = () => { if (loadInFlight === run) loadInFlight = null; };
  run.then(clear, clear);
  return run;
}

/**
 * إعادة مراجعة A: زرع شاهد الهوية من مرآة قديمة كاملة قبل فحص الترخيص.
 * فروع «المرآة تكسب» (قاعدة فارغة/مرآة أحدث/لا صف في القاعدة/فشل تحميل)
 * كانت بتروح لـenforceLicenseIntegrity بلا شاهد، فهوية HMAC المتبنّاة
 * تسقط للعتاد رغم إن الكود في البيانات المحمّلة نفسها. الزرع زرع-فقط:
 * مرآة جديدة مجرّدة بلا كود ما تمسحش شاهد القاعدة. نفس ثقة تخزين
 * التطبيق الخاص اللي المرآة عايشة فيه أصلاً، والكود ما بيتنسخش لمكان جديد.
 */
function seedWitnessFromLoaded(data: AppData): void {
  rememberLicenseWitness(data?.license, true);
}

async function loadDataAsyncInner(): Promise<AppData> {
  let local = loadData();
  // AGP-191: هل الحمولة الجاية من قاعدة الهاتف كانت تالفة واتعملت لها نسخة إنقاذ؟
  let nativeRescued = false;
  // AGP-189: أنكور التجربة في Documents بيتحدّث ويتقرأ بعد التحميل وقبل أي حساب
  // لأيام التجربة. من غير السطرين دول `trialAnchorStartMs()` بيفضل null بعد مسح
  // بيانات التطبيق، والتجربة بترجع ٣٠ يوم من الأول.
  try { await hydrateTrialAnchor(new Date(local.trialStart || Date.now()).getTime()); } catch { /* الأنكور مش حرج للفتح */ }

  if (isElectron() && (window as any).electronAPI?.dbLoad) {
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('dbLoad timeout')), 4000); });
      const res: any = await Promise.race([(window as any).electronAPI.dbLoad(), timeout])
        .finally(() => { if (timer) clearTimeout(timer); });
      if (res?.success && res.data) {
        lastLoadWarning = null;
        // PH-12: نفس الفحص على قاعدة SQLite — التعديل من بره بيترصد هنا كمان
        noteIntegrityIfTampered(res.data);
        // U-26: مقارنة revision/savedAt على الخام أولاً — التطبيع
        // للفائز بس، الخاسر ما بيتطبّعش ولا بيتحسب له بصمة تانية.
        const sqliteRaw = res.data;
        rememberLicenseWitness(sqliteRaw.license);
        clearStorageRescue();
        if (countRecords(sqliteRaw) === 0 && countRecords(local) > 0) {
          seedWitnessFromLoaded(local);
          memoryCache = await finalizeAfterLicense(local);
          try { await (window as any).electronAPI.dbSave(withDeviceStateForDesktop(memoryCache), { baselineSavedAt: sessionBaselineSavedAt }); } catch { /* المرآة هي الأصل هنا */ }
          writeMirrorIfChanged(memoryCache);
          setSessionBaselineExact(memoryCache);
          externalChangeNotice = null;
          return memoryCache;
        }
        // مقارنة وقت الحفظ/الإصدار: الأحدث يفوز، والخاسر يُحفظ في نسخة
        // استرجاع لا يُمحى — بما فيه التعادل بمحتوى مختلف (U-009).
        if (compareDataVersion(local, sqliteRaw) > 0) {
          await keepRecoveryCopy('sqlite', sqliteRaw);
          const lic = preferredLicense(sqliteRaw, local);
          if (lic) local = { ...local, license: lic } as AppData;
          local = mergeSecretsFromDatabase(local, sqliteRaw);
          seedWitnessFromLoaded(local);
          memoryCache = await finalizeAfterLicense(local);
          try { await (window as any).electronAPI.dbSave(withDeviceStateForDesktop(memoryCache), { baselineSavedAt: sessionBaselineSavedAt }); } catch { /* المرآة هي الأصل هنا */ }
          writeMirrorIfChanged(memoryCache);
          setSessionBaselineExact(memoryCache);
          externalChangeNotice = null;
          return memoryCache;
        }
        const sqliteData = normalizeData(sqliteRaw);
        if (countRecords(local) > 0 && !sameContentIgnoringSecrets(local, sqliteData)) {
          await keepRecoveryCopy('local', local);
        }
        const lic = preferredLicense(local, sqliteData);
        const sqliteWinner = lic ? ({ ...sqliteData, license: lic } as AppData) : sqliteData;
        seedWitnessFromLoaded(sqliteWinner);
        memoryCache = await finalizeAfterLicense(sqliteWinner);
        writeMirrorIfChanged(memoryCache);
        setSessionBaselineExact(memoryCache);
        externalChangeNotice = null;
        return memoryCache;
      }
      // الرد نفسه فشل (success:false) أو نجح بدون بيانات — ده فشل تحميل،
      // مش سبب للرجوع الصامت لنسخة محلية قديمة
      lastLoadWarning = 'تعذّر تحميل قاعدة البيانات. أنت الآن على نسخة محلية قد تكون أقدم من بيانات القرص.';
    } catch (e) {
      console.error('SQLite load failed, using localStorage', e);
      lastLoadWarning = 'تعذّر تحميل قاعدة البيانات. أنت الآن على نسخة محلية قد تكون أقدم من بيانات القرص.';
    }
  } else if (isCapacitorNative()) {
    // نسخة الهاتف: نفس أسلوب المرونة المُستخدَم مع Electron بالضبط
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('capacitor load timeout')), 4000); });
      const raw = await Promise.race([loadFromCapacitor(), timeout])
        .finally(() => { if (timer) clearTimeout(timer); }) as string | null;
      if (raw) {
        lastLoadWarning = null;
        // AGP-191: حمولة قاعدة الهاتف بتقرا من نفس النقطة — تالفة ⇒ نسخة إنقاذ
        // وتحذير، مش catch عام بيقول «تعذّر تحميل قاعدة البيانات».
        // U-26: تحليل واحد للحمولة — بصمة وتطبيع على نفس الكائن
        // (كانت بتتحلّل ٣ مرات: شكل + بصمة + تطبيع).
        let parsedRaw: any = null;
        try { parsedRaw = parseStoredJson(raw); } catch { nativeRescued = true; }
        if (nativeRescued) {
          throw new Error('corrupt-capacitor-payload');
        }
        noteIntegrityIfTampered(parsedRaw);
        // U-26: مقارنة revision/savedAt على الخام — تطبيع الفائز بس
        rememberLicenseWitness(parsedRaw.license);
        clearStorageRescue();
        const parsed = normalizeData(parsedRaw);
        // Band B/U-08: مرآة وصفية = القاعدة هي الأصل دائماً. مرآة أحدث من
        // القاعدة معناها حفظة ما وصلتش القاعدة — بنفتح على القاعدة ونسمّي
        // ده، وممنوع الحالة المؤقتة الفاضية تكسب وتدهس القاعدة.
        if (mirrorMetaCounts) {
          const metaTotal = Object.values(mirrorMetaCounts).reduce((a, n) => a + (Number(n) || 0), 0);
          if (countRecords(parsed) === 0 && metaTotal > 0) {
            lastLoadWarning = 'قاعدة بيانات الهاتف فاضية لكن آخر حالة معروفة كان فيها بيانات محل — ما دهسناش حاجة. استورد آخر نسخة احتياطية من الإعدادات أو شاشة الإنقاذ.';
            seedWitnessFromLoaded(local);
            memoryCache = local;
            setSessionBaselineExact(memoryCache);
            return memoryCache;
          }
          if (compareDataVersion(local, parsed) > 0) {
            lastLoadWarning = 'آخر حفظة ما تأكدتش في قاعدة الهاتف — البرنامج فتح على آخر نسخة مؤكدة في القاعدة. راجع آخر شغل وسجّله لو ناقص، واعمل نسخة احتياطية.';
          }
          mirrorMetaCounts = null;
          seedWitnessFromLoaded(parsed);
          memoryCache = finalizeWinner(await enforceLicenseIntegrity(parsed));
          try { localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache)); } catch { /* quota */ }
          setSessionBaselineExact(memoryCache);
          externalChangeNotice = null;
          return memoryCache;
        }
        if (countRecords(parsed) === 0 && countRecords(local) > 0) {
          seedWitnessFromLoaded(local);
          memoryCache = await finalizeAfterLicense(local);
          try { await saveToCapacitorData(memoryCache); } catch { /* المرآة هي الأصل هنا */ }
          writeMirrorIfChanged(memoryCache);
          setSessionBaselineExact(memoryCache);
          externalChangeNotice = null;
          return memoryCache;
        }
        if (compareDataVersion(local, parsedRaw) > 0) {
          await keepRecoveryCopy('sqlite', parsedRaw);
          const lic = preferredLicense(parsedRaw, local);
          if (lic) local = { ...local, license: lic } as AppData;
          local = mergeSecretsFromDatabase(local, parsedRaw);
          seedWitnessFromLoaded(local);
          memoryCache = await finalizeAfterLicense(local);
          try { await saveToCapacitorData(memoryCache); } catch { /* المرآة هي الأصل هنا */ }
          writeMirrorIfChanged(memoryCache);
          setSessionBaselineExact(memoryCache);
          externalChangeNotice = null;
          return memoryCache;
        }
        if (countRecords(local) > 0 && !sameContentIgnoringSecrets(local, parsed)) {
          await keepRecoveryCopy('local', local);
        }
        const lic = preferredLicense(local, parsed);
        const parsedWinner = lic ? ({ ...parsed, license: lic } as AppData) : parsed;
        seedWitnessFromLoaded(parsedWinner);
        memoryCache = await finalizeAfterLicense(parsedWinner);
        writeMirrorIfChanged(memoryCache);
        setSessionBaselineExact(memoryCache);
        externalChangeNotice = null;
        return memoryCache;
      } else if (mirrorMetaCounts && Object.values(mirrorMetaCounts).some(n => Number(n) > 0)) {
        lastLoadWarning = 'قاعدة بيانات الهاتف فاضية لكن آخر حالة معروفة كان فيها بيانات محل — ما دهسناش حاجة. استورد آخر نسخة احتياطية من الإعدادات أو شاشة الإنقاذ.';
        seedWitnessFromLoaded(local);
        memoryCache = local;
        setSessionBaselineExact(memoryCache);
        return memoryCache;
      } else if (countRecords(local) > 0) {
        clearStorageRescue();
        // أول تشغيل: توجد بيانات محلية (نادر) لكن لا شيء في قاعدة بيانات
        // الهاتف بعد — ننقلها إليها الآن حتى لا تُفقَد
        seedWitnessFromLoaded(local);
        memoryCache = await finalizeAfterLicense(local);
        try { await saveToCapacitorData(memoryCache); } catch { /* المرآة هي الأصل هنا */ }
        writeMirrorIfChanged(memoryCache);
        setSessionBaselineExact(memoryCache);
        externalChangeNotice = null;
        return memoryCache;
      }
    } catch (e: any) {
      console.error('Capacitor SQLite load failed, using localStorage', e);
      if (isKeystoreDecryptError(e)) {
        // E975 (عيب ٢): حالة إنقاذ صريحة — أساس مجهول، منع دهس/حفظ،
        // ورسالة استيراد التصدير الشامل بتوصل للواجهة زي ما هي.
        noteKeystoreRescue();
        // مرآة قديمة كاملة لسه مصدر شاهد هوية حتى في الإنقاذ (زرع-فقط،
        // ما بيفتحش بيانات ولا بيغيّر حالة الإنقاذ/منع الحفظ)
        seedWitnessFromLoaded(local);
        memoryCache = local;
        return memoryCache;
      }
      if (String(e?.message || '').includes('timeout')) {
        // U-009: القاعدة ما ردّتش في المهلة — ممكن يكون فيها أحدث ما شفناهوش.
        // الأساس بيبقى «مش معروف» فكتابة الهاتف تترفض بدل الدهس، لحد ما
        // تحميل ناجح يضبطه. المرآة المحلية لسه بتتحفظ عادي.
        markCapacitorBaselineUnknown();
      }
      if (!nativeRescued) {
        lastLoadWarning = 'تعذّر تحميل قاعدة البيانات. أنت الآن على نسخة محلية قد تكون أقدم من بيانات القرص.';
      }
    }
  }
  // فشل تحميل القاعدة (أو لا قاعدة أصلاً): المرآة هي المصدر الوحيد هنا
  seedWitnessFromLoaded(local);
  memoryCache = await enforceLicenseIntegrity(local);
  // R38: نفس التثبيت على مسار الهاتف/إلكترون (بيمشي على الحفظ المحمي)
  if (migrationChangedData()) await flushMigrationToDisk();
  setSessionBaselineExact(memoryCache);
  return memoryCache;
}

/**
 * صحة الحفظ: الفشل بيتقال، مش بيتكتب في الكونسول وخلاص.
 *
 * العيب المقيس: `saveData` كانت بترجّع `true` والكتابة الفعلية بتتأجل ١٥٠ مللي،
 * ولو القرص رفض (مساحة، قفل، صلاحية) كان الفشل بيتكتب في الكونسول بس — فصاحب
 * المحل يسجّل فاتورة ويطمن، وبكرة يلاقيها راحت. دلوقتي كل فشل بيتبلّغ للواجهة
 * اللي بتعرضه للمستخدم، والنجاح بيمسح التحذير.
 */
export interface SaveFailure { at: string; message: string; }
let lastSaveFailure: SaveFailure | null = null;
/**
 * AGP-180 + U-004 (N-02): كتابة الهاتف مؤجَّلة ١٥٠ مللي والاستيراد بيستنّاها.
 * كان حفظ تاني خلال المهلة بيستبدل الوعد فالأول ما يتحسمش أبداً، وflush
 * بيلغي المؤقّت بلا حسم — الاستيراد يعلّق للأبد. دلوقتي:
 *  · كل منتظر بيتحسم بنتيجة الكتابة المدمجة اللي شايلة بياناته.
 *  · المؤقّت ما بيتصفّرش مع كل حفظ (سقف ١٥٠ مللي من أول حفظ معلّق)،
 *    فالحفظ المتواصل ما بيجوّعش التأكيد.
 *  · flush بيكتب فوراً وبيحسم المنتظرين بنتيجته.
 *  · النتيجة من الكتابة نفسها، مش من `lastSaveFailure` — فشل قديم غير ذي
 *    صلة ما بيُفشلش استيراداً كتابته نجحت (U-008).
 */
let pendingPhoneWaiters: Array<{ gen: number; resolve: (ok: boolean) => void }> = [];
let pendingPhoneAllowStale = false;
let phoneWriteInFlight = false;
let phoneWriteGeneration = 0;
let lastPhoneWriteOk: boolean | null = null;

function settlePhoneWaiters(ok: boolean, upToGen = Number.POSITIVE_INFINITY): void {
  lastPhoneWriteOk = ok;
  const done = pendingPhoneWaiters.filter(w => w.gen <= upToGen);
  pendingPhoneWaiters = pendingPhoneWaiters.filter(w => w.gen > upToGen);
  for (const w of done) w.resolve(ok);
}

export async function awaitPendingPhoneWrite(): Promise<boolean> {
  if (!pendingPhoneWaiters.length && !phoneWriteInFlight && !saveTimer) {
    return lastPhoneWriteOk ?? true;
  }
  const gen = phoneWriteGeneration;
  return new Promise<boolean>((resolve) => { pendingPhoneWaiters.push({ gen, resolve }); });
}

async function runPendingPhoneWrite(): Promise<boolean> {
  const allowStaleWrite = pendingPhoneAllowStale;
  pendingPhoneAllowStale = false;
  const gen = phoneWriteGeneration;
  phoneWriteInFlight = true;
  try {
    await saveToCapacitorData(memoryCache, { allowStaleWrite });
    noteSaveSuccess();
    settlePhoneWaiters(true, gen);
    return true;
  } catch (e) {
    noteSaveFailure('فشل حفظ قاعدة البيانات على الهاتف: ' + String((e as any)?.message || e));
    settlePhoneWaiters(false, gen);
    return false;
  } finally {
    phoneWriteInFlight = false;
  }
}

function schedulePhoneWrite(options?: { allowStaleWrite?: boolean }): void {
  if (options?.allowStaleWrite) pendingPhoneAllowStale = true;
  phoneWriteGeneration += 1;
  // منتظر ضمني: awaitPendingPhoneWrite لازم يلاقي حاجة يستنّاها حتى لو
  // اتنادى بعد جدولة الحفظ وقبل ما المؤقّت يضرب
  pendingPhoneWaiters.push({ gen: phoneWriteGeneration, resolve: () => { /* حسم جماعي */ } });
  if (!saveTimer) {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void runPendingPhoneWrite();
    }, 150);
  }
}

/** إلغاء كتابة هاتف معلّقة (رجوع استيراد فاشل): المنتظرون يتحسموا بفشل */
function cancelPendingPhoneWrite(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  pendingPhoneAllowStale = false;
  if (pendingPhoneWaiters.length) settlePhoneWaiters(false);
}

let saveFailureHandler: ((failure: SaveFailure) => void) | null = null;

/** الواجهة بتسجّل نفسها هنا عشان تعرض فشل الحفظ للمستخدم */
export function onSaveFailure(handler: ((failure: SaveFailure) => void) | null): void {
  saveFailureHandler = handler;
}
export function getLastSaveFailure(): SaveFailure | null {
  return lastSaveFailure;
}
function noteSaveFailure(message: string): void {
  lastSaveFailure = { at: new Date().toISOString(), message };
  console.error('فشل حفظ:', message);
  try { saveFailureHandler?.(lastSaveFailure); } catch { /* لا نكسر الحفظ بسبب العرض */ }
}
function noteSaveSuccess(): void {
  lastSaveFailure = null;
}

/** وقت آخر حفظ في الذاكرة/القرص — يُستخدم لمنع الكتابة فوق نسخة أحدث */
/**
 * R20 (كسر ٢): `invoice.remaining` حقل مخزَّن بيطلع للمحاسب في نسخة JSON، وكان
 * بيتقادم في مسارين: المرتجع ما بينقصش منه، وتعديل الإجمالي ما بيحدّثهوش.
 * دلوقتي بيتزامن قبل كل كتابة وقبل كل تصدير: total − paid − مرتجعات الفاتورة.
 * (بدل ما يتشال: حراس e153 وe156 بيثبتوا إنه متزامن، والمحاسب بيقراه.)
 */
function syncInvoiceRemaining(data: AppData): AppData {
  const invoices = (data as any).invoices;
  if (!Array.isArray(invoices)) return data;
  // Band B/U-08: فهرس واحد بمرور واحد بدل فلترة التحصيلات/المرتجعات
  // لكل فاتورة (تربيعي). نفس الصيغ من invoicePayments بالحرف.
  const index = buildInvoicePaymentIndex((data as any).collections, (data as any).returns, (data as any).customerSettlements);
  // بند 6: نسخ عند الكتابة — الصف اللي متبقيه ما اتغيّرش يفضل بنفس
  // هويته (مجمّد من الحفظة اللي فاتت)، والمتغيّر بس يتنسخ. تعديل في
  // المكان كان بيكسر هوية الصفوف ويجبر نسخ المحل كله كل حفظة.
  let next: any[] | null = null;
  for (let i = 0; i < invoices.length; i++) {
    const inv = invoices[i];
    if (!inv || !inv.id) continue;
    const remaining = Math.round(invoiceRemainingFromIndex(inv as any, index) * 100) / 100;
    const gap = invoiceOverpaidFromIndex(inv as any, index);
    const overpaidGap = gap > 0.005 ? gap : undefined;
    const zeroPaid = Number((inv as any).paid) !== 0
      && legacyPaidFromIndex(inv as any, index) <= 0.005;
    if (Object.is(inv.remaining, remaining)
      && Object.is((inv as any).overpaidGap, overpaidGap)
      && !zeroPaid) continue;
    if (!next) next = [...invoices];
    const row: any = { ...inv, remaining };
    if (overpaidGap !== undefined) row.overpaidGap = overpaidGap;
    else delete row.overpaidGap;
    if (zeroPaid) row.paid = 0;
    next[i] = row;
  }
  return next ? { ...(data as any), invoices: next } : data;
}

/** D-12: أعلى رقم إصدار اتعمل في **الجلسة دي** (آخر كتابة ناجحة). */
export function getCurrentRevision(): number {
  const fromCache = Number((memoryCache as any)?.revision) || 0;
  return Math.max(fromCache, Number(sessionBaselineRevision) || 0);
}

/** E1031 (بند 11): تدوير التدقيق على **كل** كتابة متجر لا addAudit
 * بس — تصحيحات متكررة في الوضع الآمن كانت بتزوّد التقدير بلا سقف
 * عملي (30 تصحيحًا +10,410) لأن التدقيق مستثنى من النمو. دلوقتي
 * أي حمولة فوق AUDIT_LOG_CAP تترحّل أقدمها لأرشيف محدوّد
 * AUDIT_ARCHIVE_CAP بعدّاد قص صريح، قبل بوابة السقف، فالمجموع
 * محدوّد والتصحيح يفضل شغال. فشل الأرشفة = لا قص صامت. */
function rotateAuditLogs(data: any): any {
  if (!data || !Array.isArray(data.auditLogs) || data.auditLogs.length <= AUDIT_LOG_CAP) return data;
  const excess = data.auditLogs.slice(AUDIT_LOG_CAP);
  try {
    writeAuditArchiveBounded([...excess, ...readAuditArchive()]);
    // سطح جديد: كائن المتصل قد يكون المختوم نفسه، لا يُعدَّل في مكانه
    return { ...data, auditLogs: data.auditLogs.slice(0, AUDIT_LOG_CAP) };
  } catch { return data; /* أرشفة فاشلة: السجل يفضل كاملًا وبوابة النمو تحكم */ }
}

export function saveData(data: AppData, options?: { allowEmpty?: boolean; allowTamperedWrite?: boolean; allowStaleWrite?: boolean; requireLocalMirror?: boolean; allowCeilingGrowth?: boolean }): boolean {
  installStorageListener();
  // E975 (عيب ٢): قرص مشفّر ما بيتفكش — حفظ عادي ممنوع (لا مرآة ولا
  // قاعدة) لحد استيراد/استرجاع متعمَّد allowStaleWrite من شاشة الإنقاذ.
  if (storageRescueState && !options?.allowStaleWrite) {
    noteSaveFailure(storageRescueState.message);
    return false;
  }
  // U-009: القاعدة لسه بتحمّل — الحفظ دلوقتي ممكن يدهس نسخة أحدث ما وصلتش
  if (loadInFlight) {
    noteSaveFailure('البرنامج لسه بيحمّل البيانات من قاعدة البيانات — استنى لحظة وجرّب تاني. مفيش حاجة اتكتبت.');
    return false;
  }
  const previous = memoryCache;
  const incomingCount = countRecords(data);
  const previousCount = previous ? countRecords(previous) : 0;
  // لا تُكتب حالة فارغة فوق بيانات موجودة — إلا بطلب صريح (مسح الكل مثلاً)
  if (!options?.allowEmpty && incomingCount === 0 && previousCount > 0) {
    console.error('رفض الحفظ: الحالة القادمة فارغة والبيانات الحالية غير فارغة. لم يتغيّر شيء.');
    return false;
  }
  // Band B/U-08: مرآة وصفية لسه ما وصلتش بياناتها من القاعدة — حفظ
  // الحالة المؤقتة الفاضية فوق قاعدة فيها محل ممنوع مسمى.
  if (mirrorMetaCounts && !options?.allowEmpty && !options?.allowStaleWrite
    && incomingCount === 0
    && Object.values(mirrorMetaCounts).some(n => Number(n) > 0)) {
    noteSaveFailure('البيانات لسه بتتحمّل من قاعدة الهاتف — الحفظ واقف لحد ما توصل عشان ما يدهسش بيانات المحل. استنى لحظة وجرّب تاني.');
    return false;
  }
  if (!options?.allowStaleWrite) data = rotateAuditLogs(data);
  // Band B/U-08 + E1029 (بند 11): وضع آمن عند سقف الحجم — قراءة/
  // تصدير/أرشفة/حذف/تصحيح بلا نمو شغالين، وأي نمو (فاتورة أو
  // مصروف أو تحصيل أو تعديل كمية أو شعار ضخم) واقف برسالة أرشفة
  // مسماة. الاستيراد/الأرشفة المتعمدة allowStaleWrite بتعدّي:
  // استرجاع نسخة كبيرة ما يتقفلش بالسقف.
  if (!options?.allowStaleWrite && !options?.allowCeilingGrowth && previous) {
    const prevCeiling = getDataCeilingState(previous);
    // ترتيب بلا تقدير زائد: آمن أصلًا يكفيه قياس النمو، وغيره
    // يحتاج تقدير القادم أولًا لقفزة واحدة فوق السقف.
    if (prevCeiling.level === 'safe') {
      if (measureDataGrowth(previous, data).grows) {
        noteSaveFailure(prevCeiling.message + ' التغيير ده ما اتحفظش.');
        return false;
      }
    } else {
      const nextCeiling = getDataCeilingState(data);
      if (nextCeiling.level === 'safe' && measureDataGrowth(previous, data).grows) {
        noteSaveFailure(nextCeiling.message + ' التغيير ده ما اتحفظش.');
        return false;
      }
    }
  }
  // E-08 (r46): «كشف تعديل» بقى «منع تعديل» على المسار اللي بيتبني عليه القرار.
  // البيانات المعلَّمة إنها اتعدّلت من بره ما تتكتبش كحقيقة جديدة.
  if (integrityUnverified && !options?.allowTamperedWrite) {
    const msg = 'الحفظ متوقف — ملف بيانات البرنامج اتغيّر من برّه (مش من البرنامج)، والأرقام اللي على الشاشة مش مضمونة. '
      + 'عشان ترجّع الحفظ: افتح «الإعدادات ← استيراد نسخة احتياطية» واختار آخر نسخة سليمة عندك — '
      + 'الاستيراد شغال عادي وهو اللي بيرجّع الحفظ. مفيش حاجة بتتمسح: البيانات الحالية على الشاشة، '
      + 'ونسخة الإنقاذ والنسخ الاحتياطية محفوظة على الجهاز.';
    noteSaveFailure(msg);
    lastIntegrityNotice = msg;
    return false;
  }
  // R38b: نفس بوابة «الحفظ فوق نسخة أحدث» على مسار localStorage — كانت على
  // الهاتف بس، فالنسخة القديمة كانت بتمسح اللي كتبه حد تاني (فاتورة ١ ⇒ ٠).
  // U-002: الاستعادة/الاستيراد المتعمَّد (allowStaleWrite) بيعدّي **كل**
  // بوابات «الأقدم» التلاتة بقرار المستخدم — كان بيعدّي واحدة بس، فاستعادة
  // أقدم مع كاتب آخر/أساس قديم تترفض رغم القرار. بوابات الفراغ والتلاعب
  // فوق ما بتتخطاش.
  let diskRevision = 0;
  let diskSavedAt = 0;
  let diskToken = '';
  try {
    const rawDisk = localStorage.getItem(STORAGE_KEY);
    if (rawDisk) {
      const diskObj = JSON.parse(rawDisk) || {};
      diskSavedAt = Date.parse(diskObj.savedAt || '') || 0;
      diskRevision = Number(diskObj.revision) || 0;
      diskToken = String(diskObj.writeToken || '');
      if (!options?.allowStaleWrite) {
        const mineSavedAt = Date.now();
        // D-12 (r49): الكاتب اللي معاه **نسخة أقدم** من اللي على القرص ما يكتبش.
        if (diskRevision > sessionBaselineRevision) {
          noteSaveFailure(SAVE_REFUSED_MESSAGE);
          return false;
        }
        const incomingRevision = Number((data as any)?.revision) || 0;
        if (incomingRevision > 0 && diskRevision > incomingRevision) {
          noteSaveFailure(SAVE_REFUSED_MESSAGE);
          return false;
        }
        // B1/M-038: توكن قرص مختلف عن أساسنا = كاتب تاني، حتى لو نفس
        // المللي ونفس revision. (قرص قديم بلا توكن بيعدّي على القواعد
        // اللي فوق، وأول حفظة بتزرع توكن.)
        // مرآة متأخرة (فشل كتابتها والقاعدة هي الأصل) توكنها أقدم من
        // الأساس ووقتها أقدم — دي مش كاتب تاني، دي نسختنا اللي ما اتكتبتش.
        if (diskToken && sessionBaselineToken && diskToken !== sessionBaselineToken
          && diskSavedAt >= sessionBaselineSavedAt) {
          noteSaveFailure(SAVE_REFUSED_MESSAGE);
          return false;
        }
        if (decideSave({ diskSavedAt, baselineSavedAt: sessionBaselineSavedAt, mineSavedAt }) === 'refuse') {
          noteSaveFailure(SAVE_REFUSED_MESSAGE);
          return false;
        }
      }
    }
  } catch { /* قراءة فاشلة: نكمل الحفظ العادي */ }
  // B1/M-052: كائن المتصل ما يتلمسش (savedAt/revision/token) قبل نجاح
  // الكتابة، وmemoryCache/الأساس ما بيتحركوش على كتابة فاشلة. بعد
  // النجاح بس بنرجّع الختم للمتصل عشان عقود المتجر تفضل زي ما هي.
  // بند 6 (الحفظ التفاضلي): الحمولة نسخ-عند-الكتابة لا نسخة عميقة
  // للمحل كله — القسم بنفس هوية المختوم السابق يتشارك كما هو،
  // والمتغيّر يتنسخ سطحياً (قائمة/كائن) وصفوفه المشتركة تفضل بهويتها.
  // الأقسام تتجمّد قبل الختم: هوية المجمّد = محتواه، فبصمة v2 ومكوّنات
  // الحجم وكتل القاعدة تتخزن بالهوية بأمان، وأي تعديل لاحق لازم يبني
  // صفاً/قائمة جديدة (نسخ عند الكتابة في المتجر) لا يعدّل المختوم.
  const sameSection = (k: string) => !!previous
    && (data as any)[k] === (previous as any)[k];
  let payload: any = { ...(data as any) };
  for (const k of Object.keys(payload)) {
    const v = payload[k];
    if (!v || typeof v !== 'object') continue;
    if (sameSection(k)) continue;
    payload[k] = Array.isArray(v) ? [...v] : { ...v };
  }
  // مزامنة المتبقي تعتمد الفواتير/التحصيلات/المرتجعات/التسويات بس:
  // الأربعة بنفس هوية المختوم السابق ⇒ متزامنة أصلاً، لا مسح كامل.
  if (!(sameSection('invoices') && sameSection('collections')
      && sameSection('returns') && sameSection('customerSettlements'))) {
    payload = syncInvoiceRemaining(payload);
  }
  // شفاء فجوة الطبقات يعتمد الأصناف/الطبقات: بنفس الهوية ⇒ مشفيّ أصلاً
  if (!(sameSection('products') && sameSection('inventoryLayers'))) {
    payload = reconcileStockLayers(payload);
  }
  // E998: سطر تدقيق اتكتب بعد آخر حفظة (addAudit بيحفظ لوحده) كان بيتمسح
  // بالحفظة اللي بعدها لو المتصل شايل auditLogs أقدم من الكاش — مقاس:
  // فاتورة فوق المخزون سطر إنشائها ضاع وبقي سطر النقص بس. الاتحاد بالمعرّف
  // بيحفظ سطور الكاش، ما عدا الاستيراد/المسح المتعمدين (استبدال مقصود).
  // بند 6: الاتحاد بس لو فيه سطور كاش غائبة من الحمولة؛ غير كده قائمة
  // الحمولة تفضل بهويتها (كاش البصمة/الكتل).
  if (!options?.allowStaleWrite && !options?.allowEmpty
      && Array.isArray(memoryCache?.auditLogs) && memoryCache.auditLogs.length
      && payload.auditLogs !== memoryCache.auditLogs) {
    const payloadRows: any[] = Array.isArray(payload.auditLogs) ? payload.auditLogs : [];
    const payloadIds = new Set(payloadRows.map((r: any) => String(r?.id || '')).filter(Boolean));
    const payloadRowSet = new Set(payloadRows);
    // سطر كاش أقدم من أقدم سطر في الحمولة وهو عند السقف = سطر
    // رُحّل للأرشيف بالتدوير قصداً — الاتحاد لا يبعثه فيرحّل سطراً
    // ثانياً (مقاس e989: الأرشيف 2 بدل 1). سطر addAudit المتزامن
    // أحدث من الكل فيبقى محفوظاً بالاتحاد.
    const auditTime = (r: any) => Date.parse(String(r?.timestamp || r?.createdAt || '')) || 0;
    const payloadOldest = payloadRows.length
      ? Math.min(...payloadRows.map(auditTime)) : 0;
    const cacheOnly = memoryCache.auditLogs.filter((r: any) => {
      if (payloadRowSet.has(r)) return false;
      const id = String(r?.id || '');
      if (id && payloadIds.has(id)) return false;
      if (payloadRows.length >= AUDIT_LOG_CAP && auditTime(r) <= payloadOldest) return false;
      return true;
    });
    if (cacheOnly.length) {
      payload.auditLogs = [...cacheOnly, ...payloadRows];
      payload = rotateAuditLogs(payload);
    }
  }
  for (const k of Object.keys(payload)) {
    const v = payload[k];
    if (v && typeof v === 'object') freezeDeep(v);
  }
  const nowMs = Date.now();
  payload.savedAt = new Date(
    options?.allowStaleWrite && diskSavedAt >= nowMs ? diskSavedAt + 1 : nowMs
  ).toISOString();
  payload.revision = (Math.max(
    Number(payload.revision) || 0,
    sessionBaselineRevision,
    options?.allowStaleWrite ? diskRevision : 0
  ) + 1);
  payload.writeToken = newWriteToken();
  payload.schemaVersion = preservedSchemaVersion(payload);
  let sealed: any = payload;
  try {
    sealed = integrityUnverified ? { ...payload, integrityHash: 'unverified' } : withIntegrity(payload);
  } catch { sealed = payload; }

  // D-07 (r49): على سطح المكتب، القاعدة بترد **قبل** أي كتابة مرآة.
  // B1/M-024: القاعدة (هاتف/سطح مكتب) هي الأصل والنجاح؛ المرآة المحلية
  // فشلها تحذير لا rollback — كان الفشل بيرجّع الذاكرة للقطة القديمة
  // والكتابة المؤجلة شايلة الجديد للقاعدة، فالحفظة اللي بعدها تدهسه.
  const electronSync = isElectron() && typeof (window as any)?.electronAPI?.dbSaveSync === 'function';
  const electronAsync = isElectron() && !electronSync;
  const nativePhone = isCapacitorNative();
  let dbConfirmed = false;
  if (electronSync) {
    let dbRes: any = null;
    try {
      dbRes = (window as any).electronAPI.dbSaveSync(withDeviceStateForDesktop(sealed), { ...(options || {}), baselineSavedAt: sessionBaselineSavedAt });
    } catch (e) {
      dbRes = { success: false, error: String((e as any)?.message || e) };
    }
    if (!dbRes || dbRes.success === false) {
      const why = String(dbRes?.error || 'سبب غير معروف');
      noteSaveFailure('قاعدة البيانات رفضت الحفظ (' + why + '). مفيش حاجة اتكتبت — لا في القاعدة ولا في النسخة المحلية.');
      return false;
    }
    dbConfirmed = true;
  }
  const dbIsSource = dbConfirmed || electronAsync || nativePhone;

  let localFailed = false;
  try {
    localStorage.setItem(STORAGE_KEY, mirrorJson(sealed));
  } catch (e) {
    localFailed = true;
    noteSaveFailure(dbIsSource
      ? 'تعذّر حفظ النسخة المحلية (مساحة ممتلئة) — الحفظ ماشي على قاعدة البيانات، فضّي مساحة.'
      : 'تعذّر حفظ النسخة المحلية (مساحة التخزين ممتلئة أو مقفولة). البيانات في الذاكرة بس.');
  }
  if (localFailed && (!dbIsSource || options?.requireLocalMirror)) {
    // ويب بلا قاعدة: المرآة هي المخزن الوحيد — فشلها فشل حفظ حقيقي،
    // والكاش/الأساس/كائن المتصل ما اتلمسوش (B1/M-048/M-052).
    return false;
  }
  // نجاح (مرآة، أو قاعدة هي الأصل والمرآة تحذير): الكاش والأساس بيتحركوا
  memoryCache = sealed;
  if (countRecords(sealed) > 0 || options?.allowEmpty) mirrorMetaCounts = null;
  rememberLicenseWitness(sealed.license);
  noteSessionBaseline(sealed);
  externalChangeNotice = null;
  // حفظ صريح بعد تحذير الحجر = إقرار (B1/M-037)
  quarantinePendingAck = false;
  // الختم بيرجع للمتصل بعد النجاح بس
  try {
    (data as any).savedAt = sealed.savedAt;
    (data as any).revision = sealed.revision;
    (data as any).writeToken = sealed.writeToken;
    (data as any).schemaVersion = sealed.schemaVersion;
    if (Array.isArray(sealed.auditLogs)) (data as any).auditLogs = sealed.auditLogs;
  } catch { /* كائن مجمّد: الكاش هو الأصل */ }

  if (electronAsync) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        if (integrityUnverified && !(options as any)?.allowTamperedWrite) {
          const msg = 'الحفظ متوقف — قاعدة البيانات اتغيّرت من برّه. استرجع نسخة سليمة من الإعدادات (مفيش فقد).';
          noteSaveFailure(msg);
          lastIntegrityNotice = msg;
          return false;
        }
        const res = await (window as any).electronAPI.dbSave(withDeviceStateForDesktop(memoryCache), { ...(options || {}), baselineSavedAt: sessionBaselineSavedAt });
        if (res && res.success === false) {
          noteSaveFailure('قاعدة البيانات رفضت الحفظ: ' + String(res.error || 'سبب غير معروف'));
        } else {
          noteSaveSuccess();
        }
      } catch (e) {
        noteSaveFailure('فشل حفظ قاعدة البيانات: ' + String((e as any)?.message || e));
      }
    }, 150);
  } else if (nativePhone) {
    // AGP-180 + U-004: كتابة مؤجَّلة ١٥٠ مللي بمنتظرين ما بيتيتّموش.
    // B1/M-024: بتتجدول دايماً على الهاتف — حتى لو المرآة فشلت، لأن
    // القاعدة هي اللي هتحفظ الشغل، والذاكرة ما رجعتش للقديم فالحفظة
    // اللي بعدها بتبني على الجديد مش بتدهسه.
    schedulePhoneWrite(options);
  }
  return true;
}

/**
 * كتابة حالة إلى قاعدة البيانات قبل لمس النسخة المحلية.
 * لو القاعدة رفضت، الذاكرة ترجع لحالتها السابقة — فلا تصير نسخة محلية
 * فاضية «أحدث» من قاعدة فيها البيانات.
 * U-006: اللي بيتكتب مختوم ومتقدّم (savedAt/revision) — مسح الكل كان
 * بيكتب حالة فارغة ببصمة المصدر على محتوى معدَّل أولاً.
 */
export async function saveDataToSqlite(
  data: AppData,
  options?: { allowEmpty?: boolean; allowTamperedWrite?: boolean; allowStaleWrite?: boolean }
): Promise<boolean> {
  if (storageRescueState && !options?.allowStaleWrite) {
    noteSaveFailure(storageRescueState.message);
    return false;
  }
  // E-08 (r46b): نفس بوابة المسار المحلي — قاعدة معدَّلة ما تتكتبش كحقيقة جديدة.
  if (integrityUnverified && !options?.allowTamperedWrite) {
    const msg = 'الحفظ متوقف — قاعدة البيانات اتغيّرت من برّه، والأرقام اللي على الشاشة مش مضمونة. '
      + 'افتح «الإعدادات ← استيراد نسخة احتياطية» واختار آخر نسخة سليمة — الاستيراد بيرجّع الحفظ. مفيش فقد.';
    noteSaveFailure(msg);
    lastIntegrityNotice = msg;
    return false;
  }
  if (loadInFlight) {
    noteSaveFailure('البرنامج لسه بيحمّل البيانات من قاعدة البيانات — استنى لحظة وجرّب تاني. مفيش حاجة اتكتبت.');
    return false;
  }
  return withSaveLock(async () => {
    const previous = memoryCache;
    const sealed = advanceForWrite(data);
    memoryCache = sealed;
    try {
      if (isElectron()) {
        const res = await (window as any).electronAPI.dbSave(withDeviceStateForDesktop(sealed), { ...(options || {}), baselineSavedAt: sessionBaselineSavedAt });
        if (res && res.success === false) {
          memoryCache = previous;
          console.error('SQLite save refused:', res.error);
          return false;
        }
      } else if (isCapacitorNative()) {
        await saveToCapacitorData(sealed, options);
      }
      setSessionBaselineExact(sealed);
      noteSaveSuccess();
      return true;
    } catch (e) {
      memoryCache = previous;
      console.error('SQLite save failed', e);
      return false;
    }
  });
}

/**
 * تفريغ فوري لقاعدة البيانات — بترجّع نتيجة الجسر الحقيقية (نجح/فشل)
 * حتى تعرف الواجهة إن الحفظ اترفض، بدل ما تفترض النجاح.
 * U-004: بيحسم منتظري كتابة الهاتف المعلّقة بنتيجته بدل ما يلغي مؤقّتها
 * ويعلّقهم. U-006: كاش بصمته مش مطابقة محتواه (تعديل في الذاكرة/rollback)
 * بيتقدّم ويتختم قبل الكتابة، والمرآة بتتزامن معاه. U-009: أثناء التحميل
 * الأول ما بيكتبش فوق قاعدة لسه ما وصلتش.
 */
export async function flushToSqlite(
  options?: { allowEmpty?: boolean; allowTamperedWrite?: boolean; allowStaleWrite?: boolean }
): Promise<boolean> {
  if (!memoryCache) return false;
  if (storageRescueState && !options?.allowStaleWrite) return false;
  if (loadInFlight) return false;
  if (integrityUnverified && !options?.allowTamperedWrite) {
    const msg = 'الحفظ متوقف — قاعدة البيانات اتغيّرت من برّه. استرجع نسخة سليمة من الإعدادات (مفيش فقد).';
    noteSaveFailure(msg);
    lastIntegrityNotice = msg;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (pendingPhoneWaiters.length) settlePhoneWaiters(false);
    return false;
  }
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  return withSaveLock(async () => {
    const previous = memoryCache as AppData;
    const needsAdvance = verifyIntegrity(previous) === 'tampered';
    const toWrite = needsAdvance ? advanceForWrite(previous) : previous;
    try {
      if (isElectron()) {
        const res = await (window as any).electronAPI.dbSave(withDeviceStateForDesktop(toWrite), { ...(options || {}), baselineSavedAt: sessionBaselineSavedAt });
        if (res && res.success === false) {
          console.error('SQLite flush refused:', res.error);
          if (pendingPhoneWaiters.length) settlePhoneWaiters(false);
          return false;
        }
      } else if (isCapacitorNative()) {
        await saveToCapacitorData(toWrite, options);
      }
      memoryCache = toWrite;
      if (needsAdvance) {
        try { localStorage.setItem(STORAGE_KEY, mirrorJson(toWrite)); } catch { /* القاعدة هي الأصل هنا */ }
        setSessionBaselineExact(toWrite);
      }
      noteSaveSuccess();
      if (pendingPhoneWaiters.length) settlePhoneWaiters(true);
      else lastPhoneWriteOk = true;
      return true;
    } catch (e) {
      // فشل التفريغ عند الإغلاق لا يجوز أن يُسقط التطبيق — النسخة المحلية موجودة
      console.error('flush failed', e);
      if (pendingPhoneWaiters.length) settlePhoneWaiters(false);
      return false;
    }
  });
}

/** B1/M-049: سقف سجل التدقيق — الأقدم بيترحّل لأرشيف قبل أي قص */
export const AUDIT_LOG_CAP = 5000;
export const AUDIT_ARCHIVE_KEY = 'agri-plus-audit-archive';
/**
 * E999/M-049 (وجه متبقٍّ): الأرشيف نفسه كان بلا سقف — بيكبر في
 * localStorage للأبد وينافس مرآة البيانات على الحصة، ويسافر كاملاً في
 * كل تصدير شامل. دلوقتي الأرشيف محدوّد بأحدث `AUDIT_ARCHIVE_CAP` سطر،
 * وأي قص فوقه بيتسجّل بعدّاد صريح (`droppedCount` + أحدث تاريخ اتقص)
 * محفوظ **في نفس حمولة الأرشيف** (كتابة واحدة ذرّية: مفيش قص بلا سجل
 * ولا سجل بلا قص) وبيسافر في `deviceState` مع التصدير الشامل.
 * الشكل القديم (قائمة صريحة) بيُقرأ زي ما هو بعدّاد صفر.
 */
export const AUDIT_ARCHIVE_CAP = 2000;
export interface AuditArchiveState {
  entries: any[];
  /** كم سطر أرشيف اتقص فوق السقف لحد دلوقتي (تراكمي، ما بينقصش) */
  droppedCount: number;
  /** طابع أحدث سطر اتقص — حدود اللي راح معروفة مش مجهولة */
  droppedThrough: string | null;
  lastDroppedAt: string | null;
}
export function readAuditArchiveState(): AuditArchiveState {
  const empty: AuditArchiveState = { entries: [], droppedCount: 0, droppedThrough: null, lastDroppedAt: null };
  try {
    const raw = JSON.parse(localStorage.getItem(AUDIT_ARCHIVE_KEY) || '[]');
    if (Array.isArray(raw)) return { ...empty, entries: raw };
    if (raw && typeof raw === 'object') {
      return {
        entries: Array.isArray(raw.entries) ? raw.entries : [],
        droppedCount: Math.max(0, Math.floor(Number(raw.droppedCount) || 0)),
        droppedThrough: typeof raw.droppedThrough === 'string' ? raw.droppedThrough : null,
        lastDroppedAt: typeof raw.lastDroppedAt === 'string' ? raw.lastDroppedAt : null
      };
    }
    return empty;
  } catch { return empty; }
}
export function readAuditArchive(): any[] {
  return readAuditArchiveState().entries;
}

/** الأحدث الأول بطابع السطر؛ بلا طابع = الأقدم (بيتقص الأول)، والتعادل بترتيب الدخول */
function sortAuditNewestFirst(entries: any[]): any[] {
  return entries
    .map((e, i) => ({ e, i, t: Date.parse(String(e?.timestamp || '')) || 0 }))
    .sort((a, b) => (b.t - a.t) || (a.i - b.i))
    .map(x => x.e);
}

/**
 * كتابة الأرشيف محدوّداً بالسقف في كتابة واحدة. بيرمي لو التخزين رفض
 * (المتصل بيقرر: `addAudit` ما بيقصّش السجل الأساسي وقتها).
 * `droppedFloor` = أرضية عدّاد جاية من ملف مستورد — العدّاد ما بينزلش.
 */
export function writeAuditArchiveBounded(
  entries: any[], droppedFloor = 0, droppedThroughFloor?: string | null, cap: number = AUDIT_ARCHIVE_CAP
): AuditArchiveState {
  const prev = readAuditArchiveState();
  // E1031: تدوير متكرر لنفس السطور (اتحاد كاش/حمولة) ما يضخّمش
  // الأرشيف ولا عدّاد القص — الهوية بالمعرّف، والأحدث يكسب.
  const seenIds = new Set<string>();
  const unique = entries.filter(e => {
    if (!e || typeof e !== 'object') return false;
    const id = String((e as any).id || '');
    if (!id) return true;
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });
  const sorted = sortAuditNewestFirst(unique);
  const kept = cap > 0 ? sorted.slice(0, cap) : sorted;
  const droppedNow = cap > 0 ? sorted.slice(cap) : [];
  // أفق القص ما بيرجعش لورا: الأكبر بين المحلي والمستورد واللي اتقص دلوقتي
  const horizons = [prev.droppedThrough, droppedThroughFloor,
    droppedNow.length ? String(droppedNow[0]?.timestamp || '') : null]
    .filter((h): h is string => Boolean(h))
    .sort((a, b) => (Date.parse(a) || 0) - (Date.parse(b) || 0));
  const state: AuditArchiveState = {
    entries: kept,
    droppedCount: Math.max(prev.droppedCount, Math.floor(Number(droppedFloor) || 0)) + droppedNow.length,
    droppedThrough: horizons.length ? horizons[horizons.length - 1] : null,
    lastDroppedAt: droppedNow.length ? new Date().toISOString() : prev.lastDroppedAt
  };
  localStorage.setItem(AUDIT_ARCHIVE_KEY, JSON.stringify(state));
  return state;
}

export function addAudit(
  action: string,
  entity: string,
  entityId: string,
  details: string,
  meta?: { amount?: number | null; party?: string; direction?: 'in' | 'out'; effectDate?: string }
): boolean {
  // بند 6: نسخ عند الكتابة — قائمة تدقيق جديدة، المختومة لا تُعدَّل
  const loaded = loadData();
  const data: any = { ...(loaded as any) };
  data.auditLogs = [{

    id: generateId(),
    action,
    entity,
    entityId,
    details,
    timestamp: new Date().toISOString(),
    // A-21: المبلغ والطرف والاتجاه — عشان السجل ينفع مطابقة فلوس
    amount: meta?.amount != null ? Number(meta.amount) : null,
    party: meta?.party,
    direction: meta?.direction,
    // A-12: تاريخ الأثر (تاريخ الحركة نفسها) جنب وقت التسجيل
    ...(meta?.effectDate ? { effectDate: String(meta.effectDate) } : {})
  }, ...(Array.isArray(loaded.auditLogs) ? loaded.auditLogs : [])];
  // B1/M-049: السجل كان بيكبر بلا حد فيضخّم كل حفظة/نسخة. فوق السقف:
  // الأقدم بيترحّل للأرشيف الأول (وبيسافر في deviceState مع التصدير
  // الشامل)، ولو الأرشفة فشلت مفيش قص — الفقد الصامت ممنوع.
  if (data.auditLogs.length > AUDIT_LOG_CAP) {
    const excess = data.auditLogs.slice(AUDIT_LOG_CAP);
    try {
      // E999/M-049: الأرشيف نفسه محدوّد — القص فوق سقفه بعدّاد صريح
      // في نفس الكتابة، مش نمو بلا حد في localStorage.
      writeAuditArchiveBounded([...excess, ...readAuditArchive()]);
      data.auditLogs = data.auditLogs.slice(0, AUDIT_LOG_CAP);
    } catch { /* أرشفة فاشلة: السجل يفضل كاملاً */ }
  }
  // U-020: كتابة التدقيق نفسها بتتفحص — النجاح مش مفترض
  return saveData(data);
}

/**
 * النسخة الاحتياطية الشاملة (قرار المالك ١٦ ديسمبر ٢٠٢٦)
 * =======================================================
 * «عملية التصدير والاستيراد تشمل كل كبير وصغير في البرنامج، تشمل كل حرف
 * كل صورة، وتشمل كود التفعيل أيضاً» — ده بيقلب سياسة التجريد القديمة
 * (E16/AGP-228) اللي كانت بتشيل كود التفعيل ومعرّف الجهاز وكلمة مرور
 * الأرباح وتجزئة قفل البرنامج وكود الدعوة من كل نسخة.
 *
 * الملف دلوقتي بيحمل:
 *  ١) كل `AppData` بالحرف: الأقسام الـ١٣، الإعدادات كلها (الشعار data URL
 *     زي ما هو)، الترخيص بكوده ومعرّف جهازه، بداية التجربة ومدتها،
 *     وسجل التدقيق بلا كنس أي قيمة منه.
 *  ٢) `deviceState`: حالة الجهاز اللي عايشة برّه AppData (الوضع الليلي،
 *     سجل الأخطاء، علامة الساعة، أنكور التجربة، عدّاد نقلات الترخيص،
 *     محاولات القفل، أعلى إصدار تحديث اتشاف، كود الدعوة المحلي).
 *
 * ⚠️ خطر مشاركة صريح: الملف ده بقى **مفتاح المحل كله** — اللي يوصله يقدر
 * يقرأ كل البيانات ويحاول تفعيل الكود على جهازه (بحد النقلات وموافقة
 * النقل). مايتبعتش واتساب ولا يتحط في مكان عام؛ يتحفظ زي كلمة السر.
 *
 * اللي **مش** بيتنقل عمداً (وإلا بطلت قواعد الترخيص نفسها):
 *  - هوية الجهاز وملفاتها ومفتاح توقيعها (Documents + Keystore): نقلها
 *    بيخلي أي تليفون هو «الجهاز الأصلي» وبيفتح الترخيص بلا نقلة محسوبة.
 *  - إشارة سلامة الهوية وكاش التحديث (آخر فحص/بيان/إشعارات): حالة جهاز
 *    عابرة، واستيرادها ممكن يخفي تحذيراً أو يرجّع بيان تحديث قديم.
 *  - نسخ الأمان/الإنقاذ نفسها وسجلّات الجلسة في الذاكرة: مش بيانات محل.
 */
export interface ExportDeviceState {
  darkMode?: string | null;
  darkDefaultV175?: string | null;
  inviteCodeLocal?: string | null;
  errorLog?: unknown[];
  integrityLogged?: Record<string, unknown>;
  clockMark?: { lastSeenAt: number; consumedDays: number; rollbackMs: number };
  trialAnchor?: { firstSeenAt: number; lastSeenAt: number };
  licenseTransfers?: Record<string, number>;
  lockAttempts?: { fails: number; lockedUntil: number };
  /** U-14/U-01: محاولات أرباح + تواريخ كود المطوّر — دمج بالأشد/الاتحاد بس */
  profitAttempts?: { fails: number; lockedUntil: number; devUsedDates: string[] };
  updateHighestSeen?: number;
  /** U-014: بصمات رموز نقل مستعملة — الاستيراد اتحاد بس، ما بيحييش رمزًا */
  licenseTransferTokensUsed?: string[];
  /** U-014: شاهد تعطيل بعد نقل — الاستيراد ما بيلغيهوش */
  licenseTransferredOut?: { codeKey: string; tokenHash: string; transferCount: number; at: number } | null;
  /** U-049: علامة قفل (أثر بلا تجزئة) */
  lockMarker?: { enabled: boolean; pinFingerprint: string; at: number } | null;
  /** U-017: أرضية وقت موثوقة من بيان موقّع */
  trustedTimeFloor?: number;
  /** B1/M-049: أرشيف سجل التدقيق المرحّل فوق السقف (محدوّد بأحدث AUDIT_ARCHIVE_CAP) */
  auditArchive?: unknown[];
  /** E999/M-049: كم سطر أرشيف اتقص فوق سقف الأرشيف — الفقد مسجّل ويسافر */
  auditArchiveDropped?: number;
  /** E999/M-049: طابع أحدث سطر أرشيف اتقص (أفق الاحتفاظ) */
  auditArchiveDroppedThrough?: string | null;
  /** B1/M-050: فئات مصروفات مخصصة بلا مصروف مسجل بعد */
  expenseCustomCategories?: string[];
  /** Band B/U-07: مراسي DAYS<n> — دمج بالأقدم ولا تتجاوز الآن */
  daysAnchors?: Record<string, number>;
  /** Band B/U-22: حالة الإعلانات (كاش موقّع/مقروء/آخر فحص/مسموع) */
  announcements?: Record<string, string | null>;
  /** Band B/U-22: حالة التحديث (تأجيل/رفض/تنبيه/جدولة/بيان/معلّق) */
  updateState?: Record<string, string | null>;
  /** Band B/U-22: مفاتيح نسخ الإنقاذ/الأمان الموجودة وقت النسخ */
  rescueKeys?: string[];
  /**
   * Band B/U-06/U-22: كل حرف في التخزين المحلي حرفياً. الاستثناءات
   * المسماة بس: مرآة البيانات نفسها (البيانات في الحمولة)، هوية
   * العتاد/مفتاح الجهاز (نقلها يبطل قواعد الترخيص)، ومسودة الفاتورة
   * العابرة + مفتاحها (DEVICE_LOCAL_TRANSIENT_KEYS — خاصة بالجهاز،
   * لا تسافر ولا تُمسح بالاستيراد). مفتاح Keystore نفسه غير قابل
   * للتصدير أصلاً، وAPK التحديث العابر مش حالة.
   */
  rawLocalStorage?: Record<string, string>;
  /** Band B/U-22: محتوى ملفات نسخ الأمان نفسها (مش الفهرس بس) */
  safetyFiles?: Array<{ key: string; kind: string; at: string; file: string; content: string }>;
  /** E1033: محتوى نسخ الإنقاذ/الأمان المحلية نفسها (لا أسماءها فقط) */
  localSnapshots?: Array<{ key: string; content: string }>;
  /** E1033: حقول deviceState مستقبلية مجهولة تسافر وترجع كما هي */
  [extra: string]: unknown;
}

/**
 * مسودة فاتورة غير محفوظة + مفتاح تشفيرها الاحتياطي: حالة عابرة
 * خاصة بالجهاز ده بس (زي APK التحديث العابر) — قرار صريح: المسودة
 * **مش في التصدير الشامل** ولا نسخة تلقائية/أمان، والاستيراد ما
 * بيمسحهاش ولا بيدهسها بمسودة ملف أقدم/أحدث. هي شغل لسه ما بقاش
 * فاتورة، ومفتاحها مربوط بالجهاز؛ نقلها بيكسر وعد «لكل جهاز».
 */
export const DEVICE_LOCAL_TRANSIENT_KEYS = [
  'agri-plus-invoice-draft-v1', 'agri-plus-invoice-draft-key-v1'
] as const;

export const DEVICE_STATE_NAMED_EXCEPTIONS = [
  'agri-plus-data', // البيانات نفسها في حمولة النسخة
  'agri-device-id', 'agri-device-key', 'agri-identity-integrity', // هوية عتاد
  ...DEVICE_LOCAL_TRANSIENT_KEYS // مسودة عابرة خاصة بالجهاز (فوق)
] as const;

const ANNOUNCE_STATE_KEYS = [
  'agri-announcements-cache', 'agri-announcements-read',
  'agri-announcements-last-check', 'agriplus-notification-sounded-v1'
];
const UPDATE_STATE_KEYS = [
  'agri-update-auto-check', 'agri-update-last-check', 'agri-update-schedule-v1',
  'agri-update-last-manifest', 'agri-update-notified', 'agri-update-snoozed',
  'agri-update-pending', 'agri-update-dismissed',
  'agriplus-notification-update-seen-v1', 'agri-update-verified-meta',
  'agri-update-highest-seen'
];
/** مفاتيح ما ينفعش الاستيراد يرجّعها لورا — دمج بالأشد/الأقدم/الأكبر */
const ANTI_ROLLBACK_KEYS = new Set([
  'agri-plus-days-activation', 'agri-trial-anchor', 'agri-plus-clock-mark',
  'agri-lock-attempts', 'agri-plus-license-transfers',
  'agri-license-transfer-used', 'agri-license-transferred-out',
  'agri-update-highest-seen', 'agri-trusted-time-floor', 'agri-lock-marker',
  // إصلاح المراجع (عيب ٢): مفاتيح بتندمج بالأشد/الاتحاد فوق، فالاستعادة
  // الخام الحرفية في آخر applyDeviceState ممنوعة تدهسها أو تمسحها
  // بغيابها من ملف أقدم — ده كان بيصفّر قفل محاولات الأرباح ويُحيي
  // كود مطوّر مستعمل، ويدهس اتحاد فئات المصروفات وأرشيف التدقيق
  // وفهرس نسخ الأمان. الدمج نفسه بيُعاد بعد الخام (تحت) وبيقرأ
  // الحقل الصريح أو الخام المستورد، فالاسترجاع على جهاز نظيف شغال.
  'agri-profit-attempts', 'agri-plus-audit-archive',
  'agri-expense-custom-categories', 'agri-safety-index-v2'
]);

function readLocalJson(key: string): any {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch { return undefined; }
}
function readLocalRaw(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** EXP-01: حمولة حفظ سطح المكتب تحمل deviceState للعملية الرئيسية (تتخزن في
 * meta عندها) عشان النسخة اليومية من main تضمها + بصمة شاملة. الحالة مش
 * جزء من AppData ولا المرآة — غلاف نقل للحفظة بس، وnormalizeData بيشيلها
 * عند التحميل. آخر حالة محفوظة مع آخر حفظة هي اللي في اليومية. */
function withDeviceStateForDesktop<T>(data: T): T {
  try { return { ...(data as any), deviceState: collectDeviceState() }; }
  catch { return data; }
}

/** حالة الجهاز الجانبية من الكاشات المتزامنة (الملفات بتتدمج في المسار غير المتزامن) */
export function collectDeviceState(opts?: { includeSnapshotContent?: boolean }): ExportDeviceState {
  const ds: ExportDeviceState = {};
  ds.darkMode = readLocalRaw('darkMode');
  ds.darkDefaultV175 = readLocalRaw('agri-dark-default-v175');
  ds.inviteCodeLocal = readLocalRaw('agp-invite-code');
  const errors = readLocalJson('agri-plus-error-log');
  if (Array.isArray(errors)) ds.errorLog = errors;
  const integrity = readLocalJson('agri-integrity-logged');
  if (integrity && typeof integrity === 'object' && !Array.isArray(integrity)) ds.integrityLogged = integrity;
  const clock = readLocalJson(CLOCK_MARK_KEY);
  if (clock && typeof clock === 'object') {
    ds.clockMark = {
      lastSeenAt: Number(clock.lastSeenAt) || 0,
      consumedDays: Number(clock.consumedDays) || 0,
      rollbackMs: Number(clock.rollbackMs) || 0
    };
  }
  const anchor = readLocalJson('agri-trial-anchor');
  if (anchor && Number(anchor.firstSeenAt) > 0) {
    ds.trialAnchor = {
      firstSeenAt: Number(anchor.firstSeenAt),
      lastSeenAt: Math.max(Number(anchor.firstSeenAt), Number(anchor.lastSeenAt) || 0)
    };
  }
  const transfers = readLocalJson('agri-plus-license-transfers');
  if (transfers && typeof transfers === 'object' && !Array.isArray(transfers)) {
    ds.licenseTransfers = {};
    for (const [k, v] of Object.entries(transfers)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) ds.licenseTransfers[k] = Math.floor(n);
    }
  }
  const attempts = readLocalJson('agri-lock-attempts');
  if (attempts && typeof attempts === 'object') {
    ds.lockAttempts = { fails: Number(attempts.fails) || 0, lockedUntil: Number(attempts.lockedUntil) || 0 };
  }
  // U-14/U-01: حالة محاولات الأرباح وتواريخ كود المطوّر تسافر مع الشامل
  ds.profitAttempts = readProfitAttemptState();
  const highest = Number(readLocalRaw('agri-update-highest-seen'));
  if (Number.isFinite(highest) && highest > 0) ds.updateHighestSeen = highest;
  const usedTokens = readLocalJson('agri-license-transfer-used');
  if (Array.isArray(usedTokens)) ds.licenseTransferTokensUsed = usedTokens.filter((h: any) => typeof h === 'string');
  const transferredOut = readLocalJson('agri-license-transferred-out');
  if (transferredOut?.codeKey && !transferredOut.cleared) ds.licenseTransferredOut = transferredOut;
  const lockMarker = readLocalJson('agri-lock-marker');
  if (lockMarker && typeof lockMarker.enabled === 'boolean') ds.lockMarker = lockMarker;
  const floor = Number(readLocalRaw('agri-trusted-time-floor'));
  if (Number.isFinite(floor) && floor > 0) ds.trustedTimeFloor = floor;
  // E1033 (المالك: كل حرف): التصدير لا يقص الأرشيف ولا يقلّم المحلي —
  // كل سطر موجود يسافر كما هو. سقف الاحتفاظ يخص تدوير addAudit وحده.
  const auditState = readAuditArchiveState();
  if (auditState.entries.length) ds.auditArchive = auditState.entries;
  if (auditState.droppedCount > 0) {
    ds.auditArchiveDropped = auditState.droppedCount;
    ds.auditArchiveDroppedThrough = auditState.droppedThrough;
  }
  // B1/M-050: الفئات المخصصة غير المستعملة تسافر مع التصدير الشامل
  const expenseCats = readLocalJson('agri-expense-custom-categories');
  if (Array.isArray(expenseCats)) {
    ds.expenseCustomCategories = expenseCats.filter((c: any) => typeof c === 'string' && c.trim());
  }
  // Band B/U-07: مرساة DAYS من الكاش (الملف بيندمج في المسار غير المتزامن)
  const days = readLocalJson('agri-plus-days-activation');
  if (days && typeof days === 'object' && !Array.isArray(days)) {
    ds.daysAnchors = {};
    for (const [k, v] of Object.entries(days)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) ds.daysAnchors[k] = n;
    }
  }
  // Band B/U-22: إعلانات/تحديث/إنقاذ صراحة + كل التخزين المحلي حرفياً
  ds.announcements = {};
  for (const k of ANNOUNCE_STATE_KEYS) ds.announcements[k] = readLocalRaw(k);
  ds.updateState = {};
  for (const k of UPDATE_STATE_KEYS) ds.updateState[k] = readLocalRaw(k);
  ds.rawLocalStorage = {};
  ds.rescueKeys = [];
  const snapshotCandidates: { key: string; content: string }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      // الاستثناءات المسماة ومنها مسودة الفاتورة العابرة ومفتاحها:
      // ما بتتجمعش في أي نسخة شاملة/تلقائية/أمان أصلاً.
      if (!k || (DEVICE_STATE_NAMED_EXCEPTIONS as readonly string[]).includes(k)) continue;
      const v = localStorage.getItem(k);
      // محتوى نسخ إنقاذ/أمان قديمة ما بيتداخلش جوه كل نسخة جديدة
      // (نمو متكرر) — مفاتيحها ومؤشراتها بتسافر، ومحتوى نسخ الأمان
      // الملفية بيسافر صراحة في safetyFiles.
      const isSnapshotContent = /^agri-plus-(pre-import|pre-wipe|recovery|pre-update|data-corrupt)-/.test(k)
        && !k.endsWith('-latest');
      if (v != null && !isSnapshotContent) ds.rawLocalStorage[k] = v;
      if (v != null && isSnapshotContent) {
        snapshotCandidates.push({ key: k, content: v });
      }
      if (/^agri-plus-(pre-import|pre-wipe|recovery|pre-update|data-corrupt)-/.test(k)) {
        ds.rescueKeys.push(k);
      }
    }
  } catch { /* تخزين مقفول: الحقول الصريحة فوق هي اللي وصلت */ }
  // E1037: محتوى نسخ الإنقاذ بيسافر بس بسقف ميزانية النسخ المساعدة
  // نفسها، الأحدث أولاً — بلا سقف كل نسخة شاملة/قبل-تحديث بتبلع اللي
  // قبلها ويتضاعف الحجم كل مرة لحد ما يخنق التخزين. المفاتيح كلها
  // بتسافر في rescueKeys مهما كان.
  {
    let used = 0;
    // نسخة داخلية (قبل تحديث/أمان) ما تبلعش محتوى نسخ تانية أصلاً
    const newestFirst = opts?.includeSnapshotContent === false ? []
      : snapshotCandidates.sort((a, b) => (a.key < b.key ? 1 : -1));
    for (const snap of newestFirst) {
      if (used + snap.content.length > AUX_BACKUP_BUDGET_BYTES) continue;
      used += snap.content.length;
      (ds.localSnapshots ||= []).push(snap);
    }
  }
  const extra = readLocalJson('agri-device-state-extra');
  if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
    for (const [k, v] of Object.entries(extra)) if (!(k in ds)) (ds as any)[k] = v;
  }
  return ds;
}

/**
 * تطبيق حالة جهاز مستوردة — بعد نجاح حفظ البيانات بس.
 * قواعد الدمج اللي ماينفعش الاستيراد يكسرها:
 *  - علامة الساعة وأنکّور التجربة وعدّاد النقلات ومحاولات القفل وأعلى
 *    إصدار تحديث: **الأشد/الأكبر بس** (مفيش تصفير ولا ترجيع بالاستيراد).
 *  - الباقي (وضع ليلي/سجل أخطاء/كود دعوة محلي) بيترجع زي ما في الملف.
 */
export async function applyDeviceState(ds: any, opts?: { preserveKeys?: string[] }): Promise<void> {
  if (!ds || typeof ds !== 'object' || Array.isArray(ds)) return;
  const setRaw = (key: string, value: unknown) => {
    try {
      if (value === null || value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, String(value));
    } catch { /* تخزين مقفول: البيانات نفسها اتحفظت خلاص */ }
  };
  if ('darkMode' in ds) setRaw('darkMode', ds.darkMode);
  if ('darkDefaultV175' in ds) setRaw('agri-dark-default-v175', ds.darkDefaultV175);
  if ('inviteCodeLocal' in ds) setRaw('agp-invite-code', ds.inviteCodeLocal);
  if (Array.isArray(ds.errorLog)) setRaw('agri-plus-error-log', JSON.stringify(ds.errorLog));
  if (ds.integrityLogged && typeof ds.integrityLogged === 'object' && !Array.isArray(ds.integrityLogged)) {
    setRaw('agri-integrity-logged', JSON.stringify(ds.integrityLogged));
  }
  if (ds.clockMark && typeof ds.clockMark === 'object') {
    const cur = readClockMark();
    writeClockMark({
      lastSeenAt: Math.max(cur.lastSeenAt, Number(ds.clockMark.lastSeenAt) || 0),
      consumedDays: Math.max(cur.consumedDays, Number(ds.clockMark.consumedDays) || 0),
      rollbackMs: Math.max(cur.rollbackMs, Number(ds.clockMark.rollbackMs) || 0)
    });
  }
  if (ds.lockAttempts && typeof ds.lockAttempts === 'object') {
    // B3/M-072: الدمج بالأشد في كل المرايا (vault + مختوم)، مش الكاش بس
    try { await mergeLockAttempts(ds.lockAttempts); } catch { /* الكاش اتكتب في الدمج */ }
  }
  if (ds.profitAttempts && typeof ds.profitAttempts === 'object') {
    // U-14/U-01: بالأشد/الاتحاد — نسخة أقدم ما تصفّرش محاولات ولا تحيي كود مطوّر
    try { mergeProfitAttemptState(ds.profitAttempts); } catch { /* الحالة المحلية زي ما هي */ }
  }
  const highest = Number(ds.updateHighestSeen);
  if (Number.isFinite(highest) && highest > 0) {
    const cur = Number(readLocalRaw('agri-update-highest-seen')) || 0;
    if (highest > cur) setRaw('agri-update-highest-seen', String(highest));
  }
  try { await mergeTrialAnchor(ds.trialAnchor); } catch { /* الأنكور مش حرج للاستيراد */ }
  try { await mergeTransferLedgerCounts(ds.licenseTransfers); } catch { /* العدّاد المحلي ما بينزلش */ }
  // U-014/U-017/U-049: دمج بالأشد/الاتحاد بس — استيراد نسخة أقدم ما بيحييش
  // رمز نقل مستعمل ولا بيلغي شاهد تعطيل ولا بينزّل أرضية الوقت
  try { await mergeUsedTransferTokens(ds.licenseTransferTokensUsed); } catch { /* ignore */ }
  try { await mergeTransferredOut(ds.licenseTransferredOut); } catch { /* ignore */ }
  const importedFloor = Number(ds.trustedTimeFloor);
  if (Number.isFinite(importedFloor) && importedFloor > 0) {
    const curFloor = Number(readLocalRaw('agri-trusted-time-floor')) || 0;
    if (importedFloor > curFloor) setRaw('agri-trusted-time-floor', String(importedFloor));
  }
  if ((Array.isArray(ds.auditArchive) && ds.auditArchive.length)
    || Number(ds.auditArchiveDropped) > 0) {
    // اتحاد بالمعرّف — استيراد أقدم ما يمسحش أرشيف أحدث. E999/M-049:
    // الاتحاد نفسه محدوّد بسقف الأرشيف، وعدّاد القص بيندمج بالأكبر
    // (إعادة استيراد نفس الملف ما تضخّمش العدّاد) + أي قص جديد من
    // الاتحاد. سطور مستوردة عند/قبل أفق قص سابق ومش موجودة محلياً
    // ما بترجعش للحياة عشان تتقص وتتعدّ تاني — الأفق نفسه هو السجل.
    const curState = readAuditArchiveState();
    const seen = new Set(curState.entries.map((r: any) => String(r?.id || '')));
    const horizon = Date.parse(String(curState.droppedThrough || '')) || 0;
    const incoming = (Array.isArray(ds.auditArchive) ? ds.auditArchive : [])
      .filter((r: any) => r && typeof r === 'object' && !seen.has(String(r.id || '')))
      .filter((r: any) => {
        const t = Date.parse(String(r?.timestamp || '')) || 0;
        return !(horizon > 0 && t > 0 && t <= horizon);
      });
    try {
      writeAuditArchiveBounded(
        [...curState.entries, ...incoming],
        Number(ds.auditArchiveDropped) || 0,
        typeof ds.auditArchiveDroppedThrough === 'string' ? ds.auditArchiveDroppedThrough : null, 0
      );
    } catch { /* تخزين مقفول: الأرشيف المحلي زي ما هو، والملف شايل سجله */ }
  }
  if (Array.isArray(ds.expenseCustomCategories)) {
    const curCats = readLocalJson('agri-expense-custom-categories');
    const union = [...new Set([
      ...(Array.isArray(curCats) ? curCats : []),
      ...ds.expenseCustomCategories
    ].filter((c: any) => typeof c === 'string' && c.trim()).map((c: string) => c.trim()))];
    setRaw('agri-expense-custom-categories', JSON.stringify(union));
  }
  if (ds.lockMarker && typeof ds.lockMarker.enabled === 'boolean' && ds.lockMarker.enabled) {
    const curMarker = readLocalJson('agri-lock-marker');
    if (!curMarker?.enabled) setRaw('agri-lock-marker', JSON.stringify(ds.lockMarker));
  }
  // Band B/U-07: مرساة DAYS بالأقدم ولا تتجاوز الآن — من الحقل الصريح
  // أو من التخزين الخام في ملف أقدم من الحقل.
  {
    let days = ds.daysAnchors;
    if (!days && typeof ds.rawLocalStorage?.['agri-plus-days-activation'] === 'string') {
      try { days = JSON.parse(ds.rawLocalStorage['agri-plus-days-activation']); } catch { days = null; }
    }
    if (days) { try { await mergeDaysAnchors(days); } catch { /* الكاش في الدمج */ } }
  }
  // Band B/U-22: إعلانات/تحديث صراحة لو الملف بلا تخزين خام
  if (!ds.rawLocalStorage) {
    for (const group of [ds.announcements, ds.updateState]) {
      if (group && typeof group === 'object') {
        for (const [k, v] of Object.entries(group)) {
          if (!ANTI_ROLLBACK_KEYS.has(k)) setRaw(k, v);
        }
      }
    }
  }
  // Band B/U-06/U-22: التخزين الخام حرفياً — استبدال كامل ما عدا
  // الاستثناءات المسماة ومفاتيح ضد الرجوع (اتدمجت بالأشد فوق) ونسخة
  // أمان ما قبل الاستيراد الحالي (طريق الرجوع من الاستيراد نفسه).
  if (ds.rawLocalStorage && typeof ds.rawLocalStorage === 'object'
    && !Array.isArray(ds.rawLocalStorage)) {
    const preserve = new Set(opts?.preserveKeys || []);
    const incomingKeys = new Set(Object.keys(ds.rawLocalStorage));
    try {
      const currentKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) currentKeys.push(k);
      }
      for (const k of currentKeys) {
        // نسخ أمان الجهاز الحالي ما تتمسحش باستيراد — طريق الرجوع يفضل
        if (/^agri-plus-(pre-import|pre-wipe)-/.test(k) || k === SAFETY_INDEX_KEY) continue;
        if (incomingKeys.has(k) || preserve.has(k) || ANTI_ROLLBACK_KEYS.has(k)
          || (DEVICE_STATE_NAMED_EXCEPTIONS as readonly string[]).includes(k)) continue;
        try { localStorage.removeItem(k); } catch { /* ignore */ }
      }
    } catch { /* تخزين مقفول */ }
    for (const [k, v] of Object.entries(ds.rawLocalStorage)) {
      if (ANTI_ROLLBACK_KEYS.has(k) || preserve.has(k)
        || (DEVICE_STATE_NAMED_EXCEPTIONS as readonly string[]).includes(k)) continue;
      if (typeof v === 'string') setRaw(k, v);
    }
  }
  // إصلاح المراجع (عيب ٢): الدمج بالأشد/الاتحاد هو الكلمة الأخيرة
  // بعد الاستعادة الخام — مش قبلها بس. المفاتيح دي محمية من الدهس/
  // الحذف الخام (ANTI_ROLLBACK_KEYS) والمسودة مستثناة أصلاً، وهنا
  // بنعيد الدمج من الحقل الصريح أو من خام الملف نفسه (ملف أقدم بلا
  // حقل صريح لسه بيرجع على جهاز نظيف، وملف أقدم ما بيضعّفش الحالي):
  // محاولات أرباح/تواريخ كود مطوّر بالأشد، فئات مصروفات وأرشيف
  // تدقيق بالاتحاد.
  {
    // الحقل الصريح وخام الملف الاتنين بيندمجوا بالأشد — ولا واحد فيهم
    // بيدهس التاني ولا الحالي (الدمج نفسه max/اتحاد فتكراره آمن).
    const attemptSources: any[] = [];
    if (ds.profitAttempts && typeof ds.profitAttempts === 'object') attemptSources.push(ds.profitAttempts);
    if (typeof ds.rawLocalStorage?.['agri-profit-attempts'] === 'string') {
      try {
        const rawAttempts = JSON.parse(ds.rawLocalStorage['agri-profit-attempts']);
        if (rawAttempts && typeof rawAttempts === 'object') attemptSources.push(rawAttempts);
      } catch { /* خام تالف: الصريح والحالي زي ما هم */ }
    }
    for (const src of attemptSources) {
      try { mergeProfitAttemptState(src); } catch { /* الحالة المحلية زي ما هي */ }
    }
    const incomingCats: any[] = [
      ...(Array.isArray(ds.expenseCustomCategories) ? ds.expenseCustomCategories : [])
    ];
    if (typeof ds.rawLocalStorage?.['agri-expense-custom-categories'] === 'string') {
      try {
        const rawCats = JSON.parse(ds.rawLocalStorage['agri-expense-custom-categories']);
        if (Array.isArray(rawCats)) incomingCats.push(...rawCats);
      } catch { /* خام تالف: الصريح والحالي زي ما هم */ }
    }
    if (incomingCats.length) {
      const curCats = readLocalJson('agri-expense-custom-categories');
      const union = [...new Set([
        ...(Array.isArray(curCats) ? curCats : []),
        ...incomingCats
      ].filter((c: any) => typeof c === 'string' && c.trim()).map((c: string) => c.trim()))];
      setRaw('agri-expense-custom-categories', JSON.stringify(union));
    }
    const incomingArchive: any[] = Array.isArray(ds.auditArchive) ? [...ds.auditArchive] : [];
    let incomingDropped = Number(ds.auditArchiveDropped) || 0;
    let incomingHorizon: string | null =
      typeof ds.auditArchiveDroppedThrough === 'string' ? ds.auditArchiveDroppedThrough : null;
    if (typeof ds.rawLocalStorage?.[AUDIT_ARCHIVE_KEY] === 'string') {
      try {
        const rawArchive = JSON.parse(ds.rawLocalStorage[AUDIT_ARCHIVE_KEY]);
        if (Array.isArray(rawArchive)) incomingArchive.push(...rawArchive);
        else if (rawArchive && typeof rawArchive === 'object') {
          if (Array.isArray(rawArchive.entries)) incomingArchive.push(...rawArchive.entries);
          incomingDropped = Math.max(incomingDropped, Number(rawArchive.droppedCount) || 0);
          if (typeof rawArchive.droppedThrough === 'string'
            && (!incomingHorizon
              || (Date.parse(rawArchive.droppedThrough) || 0) > (Date.parse(incomingHorizon) || 0))) {
            incomingHorizon = rawArchive.droppedThrough;
          }
        }
      } catch { /* خام تالف: الصريح والحالي زي ما هم */ }
    }
    if (incomingArchive.length || incomingDropped > 0) {
      const curState = readAuditArchiveState();
      const seen = new Set(curState.entries.map((r: any) => String(r?.id || '')));
      const horizon = Date.parse(String(curState.droppedThrough || '')) || 0;
      const incoming = incomingArchive
        .filter((r: any) => r && typeof r === 'object' && !seen.has(String(r.id || '')))
        .filter((r: any) => {
          const t = Date.parse(String(r?.timestamp || '')) || 0;
          return !(horizon > 0 && t > 0 && t <= horizon);
        });
      try {
        writeAuditArchiveBounded([...curState.entries, ...incoming], incomingDropped, incomingHorizon, 0);
      } catch { /* تخزين مقفول: الأرشيف المحلي زي ما هو */ }
    }
  }
  // E1033: محتوى نسخ الإنقاذ المحلية يرجع بمفاتيحه (المحفوظ الحالي لا يُدهس)
  if (Array.isArray(ds.localSnapshots)) {
    for (const snap of ds.localSnapshots) {
      if (!snap || typeof snap.content !== 'string') continue;
      if (!/^agri-plus-(pre-import|pre-wipe|recovery|pre-update|data-corrupt)-/.test(String(snap.key))) continue;
      if ((opts?.preserveKeys || []).includes(String(snap.key))) continue;
      try {
        if (localStorage.getItem(String(snap.key)) == null) {
          localStorage.setItem(String(snap.key), snap.content);
        }
      } catch { /* حصة: البيانات نفسها اتحفظت */ }
    }
  }
  // E1033: حقول deviceState مجهولة تُحفظ وترجع في التصدير الجاي
  {
    const known = new Set(['darkMode','darkDefaultV175','inviteCodeLocal','errorLog','integrityLogged','clockMark','trialAnchor','licenseTransfers','lockAttempts','profitAttempts','updateHighestSeen','licenseTransferTokensUsed','licenseTransferredOut','lockMarker','trustedTimeFloor','auditArchive','auditArchiveDropped','auditArchiveDroppedThrough','expenseCustomCategories','daysAnchors','announcements','updateState','rescueKeys','rawLocalStorage','safetyFiles','localSnapshots']);
    const extra: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(ds)) if (!known.has(k)) extra[k] = v;
    if (Object.keys(extra).length) setRaw('agri-device-state-extra', JSON.stringify(extra));
  }
  // Band B/U-22: ملفات نسخ الأمان المستوردة بتتكتب وبتتدمج في الفهرس
  // مع نسخة ما قبل الاستيراد الحالي (المحفوظة) — لا دهس ولا يتامى.
  if (Array.isArray(ds.safetyFiles) && ds.safetyFiles.length) {
    try {
      const currentIndex = readSafetyIndex();
      const known = new Set(currentIndex.map(e => e.key));
      const merged = [...currentIndex];
      for (const f of ds.safetyFiles) {
        if (!f || typeof f.content !== 'string' || !f.file || !f.key) continue;
        if (!/^agri-safety\/[A-Za-z0-9._-]+$/.test(String(f.file))) continue;
        await safetyBackupIo.writeDataFileParts(String(f.file), boundParts([f.content]));
        if (!known.has(String(f.key))) {
          merged.push({
            key: String(f.key),
            kind: f.kind === 'pre-wipe' ? 'pre-wipe' : 'pre-import',
            at: String(f.at || ''), bytes: f.content.length, file: String(f.file)
          });
          known.add(String(f.key));
        }
      }
      writeSafetyIndex(merged);
    } catch { /* ملفات أمان مستوردة تعذّرت: البيانات نفسها اتحفظت */ }
  }
}

/** نسخة كاملة مختومة ببصمة على محتواها الكامل (P-001: الختم على اللي بيتصدّر فعلاً) */
export function buildCompleteBackup(data: AppData, deviceState?: ExportDeviceState): AppData {
  // بلا نسخة عميقة للمحل كله: أقسام مشتركة بالمرجع، وsyncInvoiceRemaining
  // بينسخ صف الفاتورة المتغيّر متبقيه بس (بند 6).
  const copy: any = syncInvoiceRemaining({ ...(data as any) });
  copy.deviceState = deviceState ?? collectDeviceState();
  delete copy.integrityHash;
  // التصدير يختم بالصيغة القديمة الكاملة: ملف المالك ممكن يستورده إصدار
  // أقدم لا يعرف الشجرية v2 فيرفضه كمعدَّل. التصدير نادر، كلفته مقبولة.
  return withIntegrityLegacy(copy) as AppData;
}

/** نفس النسخة الكاملة، بس عدّاد النقلات وأنکّور التجربة من ملفات Documents كمان (مش الكاش بس) */
export async function buildCompleteBackupAsync(data: AppData, opts?: { includeSafetyFiles?: boolean; includeSnapshotContent?: boolean }): Promise<AppData> {
  const ds = collectDeviceState({ includeSnapshotContent: opts?.includeSnapshotContent });
  try { ds.licenseTransfers = await readTransferLedgerCounts(); } catch { /* الكاش كفاية */ }
  try {
    const anchor = await readTrialAnchor();
    if (anchor) ds.trialAnchor = anchor;
  } catch { /* الكاش كفاية */ }
  try { ds.licenseTransferTokensUsed = await readUsedTransferTokenHashes(); } catch { /* الكاش كفاية */ }
  try {
    const out = await readTransferredOut();
    if (out && !out.cleared) ds.licenseTransferredOut = out;
  } catch { /* الكاش كفاية */ }
  // B3/M-072: محاولات القفل الأشد من كل المرايا (vault/مختوم)، مش
  // localStorage بس — مسح الكاش ما يضعّفش اللي بيتصدّر. تجزئة PIN
  // نفسها في الإعدادات وبتسافر مع الشامل زي ما هي.
  try { ds.lockAttempts = await mergeLockAttempts(ds.lockAttempts); } catch { /* الكاش كفاية */ }
  // Band B/U-07: مراسي DAYS من ملف Documents كمان (الأقدم بين الكاش والملف)
  try {
    const fileDays = await readDaysAnchors();
    const merged: Record<string, number> = { ...(ds.daysAnchors || {}) };
    for (const [k, v] of Object.entries(fileDays)) {
      merged[k] = merged[k] ? Math.min(merged[k], v) : v;
    }
    ds.daysAnchors = merged;
    if (ds.rawLocalStorage) ds.rawLocalStorage['agri-plus-days-activation'] = JSON.stringify(merged);
  } catch { /* الكاش كفاية */ }
  // Band B/U-22: ملفات نسخ الأمان بتسافر بمحتواها — استرجاع على جهاز
  // نظيف يرجّع نسخ الأمان نفسها. نسخة الأمان نفسها بتستثنيها عشان
  // ما تتضاعفش متداخلة كل مرة.
  if (opts?.includeSafetyFiles !== false) {
    try {
      const files: NonNullable<ExportDeviceState['safetyFiles']> = [];
      for (const entry of readSafetyIndex()) {
        const content = await safetyBackupIo.readDataFile(entry.file).catch(() => null);
        if (typeof content === 'string' && content) {
          files.push({ key: entry.key, kind: entry.kind, at: entry.at, file: entry.file, content });
        }
      }
      if (files.length) ds.safetyFiles = files;
    } catch { /* فهرس/ملفات غير متاحة في بيئة الاختبار */ }
  }
  return buildCompleteBackup(data, ds);
}

/**
 * @deprecated الاسم القديم من سياسة التجريد (E16) — المالك قلب السياسة
 * ١٦ ديسمبر ٢٠٢٦ للشمول الكامل. الاسم باقي عشان مستدعين/حراس قدام
 * ما يكسروش الدمج، لكنه بيبني **النسخة الكاملة** زي buildCompleteBackup.
 */
export function stripSecretsForExport(data: AppData): AppData {
  return buildCompleteBackup(data);
}

/**
 * M-056 (قرار المالك ١٨ ديسمبر ٢٠٢٦): انتهاء الترخيص/التجربة **لا يقفل
 * التصدير** — بيانات العميل مش محبوسة. قفل استخدام البرنامج نفسه يفضل
 * زي ما هو في مساراته، واستيراد الإنقاذ شغال.
 */
export function assertExportAllowed(): void {
  // التصدير مفتوح دائمًا بقرار المالك؛ الدالة باقية لنقطة فحص واحدة.
}

export function exportToJSON(): string {
  assertExportAllowed();
  // مضغوط بلا تزيين: التزيين كان بيضخّم نسخة 50 ألف فاتورة لحد الرفض
  return JSON.stringify(buildCompleteBackup(loadData()));
}

/** PDF-12: نفس النسخة الكاملة على أجزاء، بلا نص كامل واحد */
export function exportToJSONParts(): string[] {
  assertExportAllowed();
  return stringifyJsonParts(buildCompleteBackup(loadData()));
}

/**
 * Band B/U-06: الأنماط الثلاثة على نفس الحمولة الكاملة حرفياً.
 * plain مضغوط مقطّع، encrypted بكلمة سر البرنامج المكتوبة والمتحقق
 * منها ضد تجزئة الإعدادات، auto بكلمة سر البرنامج (تجزئتها) بلا تدخل.
 * بلا كلمة برنامج: المشفر/التلقائي رفض مسمى — مفيش صريح بديل أبداً.
 */
/**
 * PDF-12: التصدير على أجزاء — الحمولة الكاملة حرفيًا (بصمتها وحالة
 * الجهاز وكل قسم) بتتسلسل أجزاء ≤256 ألف حرف وتدخل الغلاف بلا نص
 * كامل واحد. المستهلك بيكتب الأجزاء في الملف/Blob ويرميها.
 */
export async function exportBackupFileParts(
  kind: BackupKind | 'plain-json',
  opts?: { password?: string; data?: AppData }
): Promise<string[]> {
  assertExportAllowed();
  const data = opts?.data || loadData();
  const complete = await buildCompleteBackupAsync(data);
  const innerParts = stringifyJsonParts(complete);
  if (kind === 'plain-json') return innerParts;
  const profitHash = String((data as any)?.settings?.profitPassword || '');
  if (kind === 'encrypted') {
    if (!profitHash) {
      throw new BackupEnvelopeError('no-program-password',
        'مفيش كلمة سر للبرنامج (كلمة مرور الأرباح) — النسخة المشفرة بتترفض بدل ما تتكتب صريحة. عيّن كلمة مرور الأرباح الأول من صفحة الأرباح.');
    }
    if (!opts?.password) {
      throw new BackupEnvelopeError('password-required', 'اكتب كلمة سر البرنامج عشان النسخة المشفرة تتعمل.');
    }
    const check = await verifyPassword(opts.password, profitHash);
    if (!check.ok) {
      throw new BackupEnvelopeError('bad-password', 'كلمة سر البرنامج غلط — النسخة المشفرة ما اتعملتش.');
    }
  }
  return encodeBackupEnvelopeParts(innerParts, { kind, password: opts?.password, profitHash });
}

export async function exportBackupFile(
  kind: BackupKind | 'plain-json',
  opts?: { password?: string; data?: AppData }
): Promise<string> {
  return (await exportBackupFileParts(kind, opts)).join('');
}

export async function exportToJSONAsync(): Promise<string> {
  assertExportAllowed();
  if (isElectron()) {
    const res = await (window as any).electronAPI.dbExportJson();
    if (res?.success && res.data) {
      // EXP-01: تصدير سطح المكتب اليدوي كان بيرجع تفريغ القاعدة الخام —
      // بلا حالة جهاز وبلا بصمة شاملة، فملف الكمبيوتر أضعف من ملف الهاتف.
      // بيعدّي على نفس بناء النسخة الكاملة (كل حرف وصورة وكود تفعيل +
      // deviceState + بصمة على المحتوى كله) زي الهاتف بالحرف.
      try {
        const parsed = JSON.parse(res.data);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return JSON.stringify(await buildCompleteBackupAsync(parsed));
        }
      } catch { /* تفريغ غير مقروء: يرجع زي ما هو والاستيراد هيرفضه برسالة */ }
      return res.data;
    }
  }
  return JSON.stringify(await buildCompleteBackupAsync(loadData()));
}

/** PDF-12: نسخة التقارير/اليدوي على أجزاء — نفس الحمولة والبصمة */
export async function exportToJSONAsyncParts(): Promise<string[]> {
  assertExportAllowed();
  if (isElectron()) {
    const res = await (window as any).electronAPI.dbExportJson();
    if (res?.success && res.data) {
      try {
        const parsed = JSON.parse(res.data);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return stringifyJsonParts(await buildCompleteBackupAsync(parsed));
        }
      } catch { /* تفريغ غير مقروء: يرجع زي ما هو والاستيراد هيرفضه برسالة */ }
      return [res.data];
    }
  }
  return stringifyJsonParts(await buildCompleteBackupAsync(loadData()));
}

/**
 * نسخة أمان قبل أي عملية تدميرية (استيراد أو مسح كامل).
 * النسخة شرط، مش محاولة: لو الكتابة المحلية أو ملف سطح المكتب فشلت،
 * العملية كلها تتوقف — وإلا ينفّذ المستخدم حذفاً بلا أي نسخة.
 */
/** نقطة واحدة لكتابة النسخة — تسمح للاختبار بمحاكاة فشل القرص */
export const safetyBackupIo = {
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
  removeItem: (key: string) => localStorage.removeItem(key),
  getItem: (key: string) => localStorage.getItem(key),
  keys: (): string[] => {
    const out: string[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) out.push(k);
      }
    } catch { /* التخزين مقفول */ }
    return out;
  },
  writeFile: async (filePath: string, data: string) => {
    const api = (window as any).electronAPI;
    return api.writeFile(filePath, data);
  },
  appendFile: async (filePath: string, data: string) => {
    const api = (window as any).electronAPI;
    if (!api?.appendFile) throw new Error('appendFile غير متاح');
    return api.appendFile(filePath, data);
  },
  /** E1029: ملف سطح المكتب بالأجزاء write+append، وفشل يمسح الجزئي */
  writeFileParts: async (filePath: string, parts: string[]) => {
    const bounded = boundParts(parts);
    const first = await safetyBackupIo.writeFile(filePath, bounded[0] ?? '');
    if (first && first.success === false) return first;
    try {
      for (let i = 1; i < bounded.length; i++) {
        const res = await safetyBackupIo.appendFile(filePath, bounded[i]);
        if (res && res.success === false) throw new Error(res.error || 'append failed');
      }
    } catch (e) {
      // ملف جزئي ما يفضلش يبان نسخة كاملة
      try { await (window as any).electronAPI?.deleteFile?.(filePath); } catch { /* ignore */ }
      throw e;
    }
    return { success: true };
  },
  // Band B/U-02: ملف خاص في Directory.Data على الهاتف — مش localStorage
  writeDataFile: async (name: string, data: string): Promise<void> => {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    await Filesystem.writeFile({ path: name, data, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
  },
  appendDataFile: async (name: string, data: string): Promise<void> => {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    await (Filesystem as any).appendFile({ path: name, data, directory: Directory.Data, encoding: Encoding.UTF8 });
  },
  /** E1029: ملف نسخة الأمان على الهاتف بالأجزاء، وفشل يمسح الجزئي */
  writeDataFileParts: async (name: string, parts: string[]): Promise<void> => {
    const bounded = boundParts(parts);
    try {
      await safetyBackupIo.writeDataFile(name, bounded[0] ?? '');
      for (let i = 1; i < bounded.length; i++) {
        await safetyBackupIo.appendDataFile(name, bounded[i]);
      }
    } catch (e) {
      await safetyBackupIo.deleteDataFile(name).catch(() => {});
      throw e;
    }
  },
  readDataFile: async (name: string): Promise<string | null> => {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const r: any = await Filesystem.readFile({ path: name, directory: Directory.Data, encoding: Encoding.UTF8 });
    return typeof r?.data === 'string' ? r.data : null;
  },
  deleteDataFile: async (name: string): Promise<void> => {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    await Filesystem.deleteFile({ path: name, directory: Directory.Data });
  }
};

/** فهرس نسخ الأمان الملفية — بيانات وصفية بس في localStorage */
export const SAFETY_INDEX_KEY = 'agri-safety-index-v2';
export interface SafetyIndexEntry {
  key: string; kind: 'pre-import' | 'pre-wipe'; at: string; bytes: number; file: string;
}
function readSafetyIndex(): SafetyIndexEntry[] {
  try {
    const raw = JSON.parse(safetyBackupIo.getItem(SAFETY_INDEX_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter(e => e && e.key && e.file) : [];
  } catch { return []; }
}
function writeSafetyIndex(entries: SafetyIndexEntry[]): void {
  safetyBackupIo.setItem(SAFETY_INDEX_KEY, JSON.stringify(entries));
}

/**
 * D-09 (r42): سقف للنسخ الأمان على الجهاز.
 * العيب المقاس: كل استيراد/مسح بيكتب مفتاح `agri-plus-<kind>-<stamp>` + مفتاح
 * `latest`، وبعد ٦ عمليات بقى عندنا ٦+٦ مفتاح بلا أي تقليم — مساحة الـlocalStorage
 * بتخلص شوية شوية، والحفظ نفسه بيبدأ يفشل بـ«مساحة غير كافية».
 * السقف: آخر ١٠ نسخ لكل نوع. الأقدم بيتشال، والمؤشر `latest` بيفضل بيشاور على
 * الأحدث. الترتيب نصّي على الاسم = ترتيب زمني (الاسم فيه طابع ISO).
 */
export const MAX_SAFETY_BACKUPS = 10;
/**
 * AGP-088 (r56): نسخ الأمان (قبل الاستيراد وقبل المسح) كانت بتتخزن في
 * localStorage — نفس الحصة اللي فيها قاعدة البيانات نفسها على الهاتف (٥ ميجا
 * تقريباً). عشر نسخ × كل البيانات = الحفظ نفسه يقع بمساحة ممتلئة.
 * القرار: سقف **بالحجم** لكل نوع فوق سقف العدد، وأصغر على الهاتف، والأقدم
 * بيتشال الأول. الرقم مقاس على حجم قاعدة نموذجية (٢٠٠ عميل ≈ ٢٥٠ ك.ب/نسخة).
 */
export const SAFETY_BACKUP_BUDGET_BYTES = 4 * 1024 * 1024;
export const SAFETY_BACKUP_BUDGET_BYTES_MOBILE = 1200 * 1024;

export interface SafetyBackupInfo {
  key: string;
  kind: 'pre-import' | 'pre-wipe';
  at: string;
  bytes: number;
}


/**
 * X-01 (r49): مطابقة **حذرة** بالاسم عند الاستيراد.
 * المعرّفات الشاردة (فاتورة بتشاور على عميل مش موجود) بتنتج من الترابط
 * موبايل↔كمبيوتر، والاستيراد كان بياخد المعرّف كما هو ⇒ الصف يختفي من الكشوف.
 * القاعدة: المعرّف موجود ⇒ مايتغيّرش أبداً (البيانات السليمة ما تتلمسش).
 * المعرّف مش موجود والاسم بيطابق **واحد بالظبط** ⇒ يتصلّح للمعرّف الصح.
 * الاسم بيطابق أكتر من واحد أو مفيش ⇒ يتساب زي ما هو، والوسم في الشاشة بيوضّح.
 */
export function remapOrphanIds(data: any): { fixedCustomers: number; fixedReps: number } {
  const norm = (v: any) => String(v || '').trim().replace(/\s+/g, ' ');
  const pick = (list: any[], id: string | undefined, name: string | undefined): string | undefined => {
    if (id && list.some((x: any) => x.id === id)) return id;
    const wanted = norm(name);
    if (!wanted) return id;
    const matches = list.filter((x: any) => norm(x.name) === wanted);
    return matches.length === 1 ? matches[0].id : id;
  };
  const customers = data.customers || [];
  const reps = data.representatives || [];
  let fixedCustomers = 0;
  let fixedReps = 0;
  // نسخ-عند-الكتابة: أقسام غائبة من الملف تُملأ بقوائم حية، فالصف
  // المُصلَح يُنسخ والقائمة تُبدَّل على سطح sanitized فقط.
  const fixC = (key: string) => {
    const rows: any[] | undefined = data[key];
    let out: any[] | null = null;
    (rows || []).forEach((row: any, i: number) => {
      if (!row) return;
      const next = pick(customers, row.customerId, row.customerName);
      if (next && next !== row.customerId) {
        if (!out) out = (rows as any[]).slice();
        out[i] = { ...row, customerId: next };
        fixedCustomers += 1;
      }
    });
    if (out) data[key] = out;
  };
  const fixR = (key: string) => {
    const rows: any[] | undefined = data[key];
    let out: any[] | null = null;
    (rows || []).forEach((row: any, i: number) => {
      if (!row) return;
      const next = pick(reps, row.representativeId, row.representativeName);
      if (next && next !== row.representativeId) {
        if (!out) out = (rows as any[]).slice();
        out[i] = { ...row, representativeId: next };
        fixedReps += 1;
      }
    });
    if (out) data[key] = out;
  };
  fixC('invoices'); fixC('returns'); fixC('collections'); fixC('customerSettlements');
  fixR('stockReceipts'); fixR('representativeReturns'); fixR('payments');
  return { fixedCustomers, fixedReps };
}

function safetyBackupKeys(kind: 'pre-import' | 'pre-wipe'): string[] {
  const prefix = `agri-plus-${kind}-`;
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefix) && k !== `${prefix}latest` && !isChunkKey(k)) keys.push(k);
  }
  keys.sort();
  return keys;
}

function safetyBackupBudget(): number {
  return isCapacitorNative() ? SAFETY_BACKUP_BUDGET_BYTES_MOBILE : SAFETY_BACKUP_BUDGET_BYTES;
}

export function pruneSafetyBackups(kind: 'pre-import' | 'pre-wipe'): string[] {
  const removed: string[] = [];
  // نسخ ملفية: سقف عدد، والأقدم ملفه بيتمسح (آخر نسخة ما بتتمسحش)
  const index = readSafetyIndex();
  const mine = index.filter(e => e.kind === kind).sort((a, b) => (a.key < b.key ? -1 : 1));
  const excess = mine.slice(0, Math.max(0, mine.length - MAX_SAFETY_BACKUPS));
  if (excess.length) {
    const dropKeys = new Set(excess.map(e => e.key));
    writeSafetyIndex(index.filter(e => !dropKeys.has(e.key)));
    for (const e of excess) {
      removed.push(e.key);
      void safetyBackupIo.deleteDataFile(e.file).catch(() => { /* ملف يتيم بلا فهرس */ });
    }
  }
  // نسخ قديمة في localStorage: نفس سقف العدد/الحجم القائم
  const keys = safetyBackupKeys(kind).filter(k => !index.some(e => e.key === k));
  const drop = (k: string) => { deleteChunkedLocal(safetyBackupIo, k); removed.push(k); };
  for (let i = 0; i < keys.length - MAX_SAFETY_BACKUPS; i++) drop(keys[i]);
  const left = safetyBackupKeys(kind).filter(k => !index.some(e => e.key === k));
  let total = left.reduce((sum, k) => sum + chunkedLocalBytes(safetyBackupIo, k), 0);
  const budget = safetyBackupBudget();
  let remaining = left.length;
  for (const k of left) {
    if (total <= budget || remaining <= 1) break;
    total -= chunkedLocalBytes(safetyBackupIo, k);
    drop(k);
    remaining -= 1;
  }
  return removed;
}

/** قايمة نسخ الأمان (ملفية + قديمة) للاسترجاع */
export function listSafetyBackups(): SafetyBackupInfo[] {
  const out: SafetyBackupInfo[] = [];
  const indexed = new Set<string>();
  for (const e of readSafetyIndex()) {
    indexed.add(e.key);
    out.push({ key: e.key, kind: e.kind, at: e.at, bytes: e.bytes });
  }
  for (const kind of ['pre-import', 'pre-wipe'] as const) {
    for (const key of safetyBackupKeys(kind)) {
      if (indexed.has(key)) continue;
      const iso = key.slice(`agri-plus-${kind}-`.length)
        .replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, '$1-$2-$3T$4:$5:$6.$7Z');
      out.push({ key, kind, at: iso, bytes: chunkedLocalBytes(safetyBackupIo, key) });
    }
  }
  return out.sort((a, b) => (a.key < b.key ? 1 : -1));
}

/**
 * AGP-088: استرجاع نسخة أمان. بتمر على **نفس** مسار الاستيراد (بفحوصاته
 * وقواعد الرفض)، فمفيش مسار كتابة تاني بيتخطى الحراس.
 */
export async function restoreSafetyBackup(
  key: string,
  opts?: { password?: string; acknowledgeLocks?: boolean }
): Promise<{ success: boolean; message: string; summary?: any; needsPassword?: boolean; needsAcknowledgement?: boolean; lockChanges?: string[] }> {
  const isSafety = /^agri-plus-(pre-import|pre-wipe)-/.test(key)
    && !key.endsWith('-latest');
  const isAux = auxBackupKind(key) !== null;
  if (!isSafety && !isAux) {
    return { success: false, message: 'النسخة المطلوبة مش من نسخ الأمان' };
  }
  let stored: string | null = null;
  const entry = readSafetyIndex().find(e => e.key === key);
  if (entry) {
    try { stored = await safetyBackupIo.readDataFile(entry.file); } catch { stored = null; }
    if (!stored) return { success: false, message: 'ملف نسخة الأمان مش موجود على الجهاز' };
  } else {
    stored = readChunkedLocal(safetyBackupIo, key);
    if (!stored) return { success: false, message: 'النسخة دي مش موجودة على الجهاز' };
  }
  // Band B/U-30: معاينة الأقفال قبل الاسترجاع — كل قفل هيتبدّل/يتشال
  // باسمه، حتى لو الاسترجاع من نسخة أمان داخلية.
  if (!opts?.acknowledgeLocks) {
    try {
      const decoded = await decodeImportText(stored, opts?.password);
      // حالة إعلانات/تحديث ودمج DAYS بالأقدم مش أقفال تستاهل إقراراً
      // لوحدها — الإقرار لأقفال حقيقية هتتبدّل/تتشال.
      const lockChanges = describeLockChanges(decoded.data, loadData())
        .filter(l => !l.startsWith('حالة الإعلانات') && !l.startsWith('مرساة مدة'));
      if (lockChanges.length) {
        return {
          success: false, needsAcknowledgement: true, lockChanges,
          message: 'استرجاع النسخة دي هيبدّل الأقفال دي:\n' + lockChanges.map(l => '• ' + l).join('\n')
        };
      }
    } catch (e: any) {
      if (e instanceof BackupEnvelopeError && e.code === 'password-required') {
        return { success: false, needsPassword: true, message: e.message };
      }
      if (e instanceof BackupEnvelopeError) return { success: false, message: e.message };
      // نسخة داخلية قديمة بمفتاح جهاز: مسار الفك تحت بيحكم
    }
  }
  return importFromJSON(stored, {
    acknowledgeMissing: true, password: opts?.password, acknowledgeLocks: true
  });
}

export async function writeSafetyBackup(
  kind: 'pre-import' | 'pre-wipe',
  data: AppData,
  opts?: { fallbackProfitHash?: string }
): Promise<{ ok: boolean; message?: string; key?: string }> {
  // جهاز نظيف فاضي: مفيش حاجة تتحمي، ونسخة أمان فاضية مش لازم تقفل
  // استيراد الإنقاذ عشان مفيش كلمة سر ولا Keystore لسه.
  const recordCount = ['customers', 'products', 'invoices', 'collections', 'returns',
    'stockReceipts', 'representativeReturns', 'payments', 'expenses', 'customerSettlements']
    .reduce((a, k) => a + (Array.isArray((data as any)?.[k]) ? (data as any)[k].length : 0), 0);
  if (recordCount === 0 && !(data as any)?.license?.licenseCode
    && !(data as any)?.settings?.profitPassword) {
    return { ok: true, key: '' };
  }
  /**
   * Band B/U-02/U-24: نسخة الأمان ملف خاص مش localStorage، مشفرة بكلمة
   * سر البرنامج (نمط auto) لو معيّنة، وإلا بمفتاح Keystore على الهاتف.
   * فشل التشفير على الهاتف = رفض العملية كلها — مفيش صريح بديل أبداً،
   * ومفيش نسخة أمان بتنافس مرآة البيانات على حصة 5MB.
   */
  const complete = await buildCompleteBackupAsync(data, { includeSafetyFiles: false, includeSnapshotContent: false });
  // PDF-12: أجزاء بدل نص كامل — الغلاف بيبتلعها مباشرة، والنص الكامل
  // بيتجمع بس في طرق التشفير الداخلي اللي واجهتها نصية أصلًا.
  const innerParts = stringifyJsonParts(complete);
  // الحالية بلا كلمة سر والملف الجاي بيها: نسخة الأمان بتتشفر بكلمة
  // سر الملف (استرجاعها بيطلبها) بدل رفض الاستيراد أو كتابة صريحة.
  let profitHash = String((data as any)?.settings?.profitPassword || '')
    || String(opts?.fallbackProfitHash || '');
  // افتراضية قديمة = مفيش كلمة سر برنامج: نسخة الأمان بتروح لمفتاح
  // الجهاز (Keystore/داخلي) زي غياب الكلمة، مش auto بكلمة معروفة
  // ومش رفض يقفل الاستيراد/المسح — ومفيش صريح في أي طريق.
  if (profitHash && await isDefaultPassword(profitHash)) profitHash = '';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const key = `agri-plus-${kind}-${stamp}`;
  // E1029 (بند 12): اللقطة أجزاء من أولها لآخرها — مفيش join لنص
  // كامل ولا نداء كتابة واحد شايل النسخة كلها في أي طريق.
  let snapshotParts: string[];
  try {
    if (profitHash) {
      snapshotParts = await encodeBackupEnvelopeParts(innerParts, { kind: 'auto', profitHash });
    } else if (isCapacitorNative()) {
      const encrypted = await encryptTextPartsAtRest(innerParts).catch(() => null);
      if (!encrypted) {
        return { ok: false, message: 'تعذّر تشفير نسخة الأمان على الهاتف (حفظ قاعدة الجهاز) — العملية وقفت بدل ما تتكتب نسخة صريحة. عيّن كلمة مرور الأرباح أو جرّب تاني. لم يتم تنفيذ العملية.' };
      }
      snapshotParts = encrypted;
    } else {
      // ويب/سطح مكتب بلا كلمة برنامج: حماية داخلية مجرّدة+مشفّرة لو متاح
      snapshotParts = await protectInternalBackupParts(complete);
    }
  } catch (e: any) {
    return { ok: false, message: 'تعذّر تجهيز نسخة الأمان المشفرة: ' + String(e?.message || e) + ' لم يتم تنفيذ العملية.' };
  }
  if (isCapacitorNative()) {
    const file = `agri-safety/${kind}-${stamp}.json`;
    try {
      await safetyBackupIo.writeDataFileParts(file, snapshotParts);
      const index = readSafetyIndex();
      index.push({ key, kind, at: new Date().toISOString(), bytes: snapshotParts.reduce((a, x) => a + x.length, 0), file });
      writeSafetyIndex(index);
      safetyBackupIo.setItem(`agri-plus-${kind}-latest`, key);
      pruneSafetyBackups(kind);
      pruneAuxiliaryBackups();
    } catch {
      // ملف الأمان تعذّر (نظام ملفات/مساحة): اللقطة المشفرة نفسها
      // بتتحفظ في التخزين المحلي كطريق أخير بدل قفل الإنقاذ/الاستيراد.
      try {
        writeChunkedLocal(safetyBackupIo, key, snapshotParts);
        safetyBackupIo.setItem(`agri-plus-${kind}-latest`, key);
        pruneSafetyBackups(kind);
        return { ok: true, key };
      } catch {
        return { ok: false, message: 'تعذّر كتابة ملف نسخة الأمان على الجهاز (مساحة غير كافية؟). لم يتم تنفيذ العملية.' };
      }
    }
    return { ok: true, key };
  }
  try {
    writeChunkedLocal(safetyBackupIo, key, snapshotParts);
    safetyBackupIo.setItem(`agri-plus-${kind}-latest`, key);
    pruneSafetyBackups(kind);
    pruneAuxiliaryBackups();
  } catch {
    return { ok: false, message: 'تعذّر أخذ نسخة احتياطية على الجهاز (مساحة غير كافية؟). لم يتم تنفيذ العملية.' };
  }
  if (isElectron()) {
    try {
      const api = (window as any).electronAPI;
      const dir = await api.getUserDataPath?.();
      if (!dir || !api.writeFile) {
        return { ok: false, message: 'تعذّر تحديد مجلد بيانات البرنامج لكتابة النسخة. لم يتم تنفيذ العملية.' };
      }
      const res = await safetyBackupIo.writeFileParts(`${dir}/agri-plus-${kind}-${stamp}.json`, snapshotParts);
      if (res && res.success === false) {
        return { ok: false, message: 'تعذّر كتابة ملف النسخة الاحتياطية. لم يتم تنفيذ العملية.' };
      }
    } catch {
      return { ok: false, message: 'تعذّر كتابة ملف النسخة الاحتياطية. لم يتم تنفيذ العملية.' };
    }
  }
  return { ok: true, key };
}

// R11: خريطة التسمية العربية لأقسام الاستيراد — مصدر واحد للنص والرسالة
export const IMPORT_SECTION_LABELS: Record<string, string> = {
  customers: 'عملاء', products: 'أصناف', invoices: 'فواتير', representatives: 'مندوبين',
  collections: 'تحصيلات', returns: 'مرتجعات', stockReceipts: 'استلامات',
  payments: 'مدفوعات', stockMovements: 'حركات مخزون',
  inventoryLayers: 'طبقات المخزون', openingStockDocs: 'مستندات أول المدة',
  // R27 (D-05): القسمين دول كانوا بره العدّ، فملف من غيرهم كان بيتستورد
  // «بنجاح» ويمسحهم بصمت (مرتجعات المندوبين + سجل التعديلات).
  representativeReturns: 'مرتجعات المندوبين', auditLogs: 'سجل التعديلات',
  // B1/M-029: المصروفات كانت بره العدّ والمعاينة — ملف مصروفات بس يترفض فاضي
  expenses: 'مصروفات',
  // 1.7.51: تسويات العملاء في العدّ والمعاينة زي أي قسم فلوس
  customerSettlements: 'تسويات العملاء',
  // E1033-Residual: سجل منع التكرار قسم محفوظ بيسافر ويتعدّ
  requestLedger: 'سجل منع التكرار'
};

export interface ImportCounts {
  customers: number; products: number; invoices: number; representatives: number;
  collections: number; returns: number; stockReceipts: number; payments: number;
  stockMovements: number;
  // R10: الطبقات ومستندات أول المدة كانت بره العدّ، فنص التأكيد ماكانش بيذكرها
  // وقيمة المخزون تقع لصفر بعد استيراد ملف بلا طبقات من غير ما حد ينتبه.
  inventoryLayers: number; openingStockDocs: number;
  representativeReturns: number; auditLogs: number; expenses: number;
  customerSettlements: number; requestLedger: number;
}

function countImport(d: any): ImportCounts {
  return {
    customers: d.customers?.length || 0,
    products: d.products?.length || 0,
    invoices: d.invoices?.length || 0,
    representatives: d.representatives?.length || 0,
    collections: d.collections?.length || 0,
    returns: d.returns?.length || 0,
    stockReceipts: d.stockReceipts?.length || 0,
    payments: d.payments?.length || 0,
    stockMovements: d.stockMovements?.length || 0,
    inventoryLayers: d.inventoryLayers?.length || 0,
    openingStockDocs: d.openingStockDocs?.length || 0,
    representativeReturns: d.representativeReturns?.length || 0,
    auditLogs: d.auditLogs?.length || 0,
    expenses: d.expenses?.length || 0,
    customerSettlements: d.customerSettlements?.length || 0,
    requestLedger: d.requestLedger?.length || 0
  };
}

function totalCount(c: ImportCounts): number {
  return Object.values(c).reduce((s, n) => s + n, 0);
}

/**
 * Band B/U-30: كل قفل هيتبدّل أو يتشال بالاستيراد باسمه قبل التأكيد —
 * بغض النظر فيه كود تفعيل ولا لأ. الاستبدال نفسه شمول المالك، بس
 * ما يحصلش صامتاً. القيم نفسها ما بتتعرضش أبداً.
 */
export function describeLockChanges(incoming: any, current: any): string[] {
  const out: string[] = [];
  const curS = current?.settings || {};
  const inS = incoming?.settings;
  const hasSettings = inS && typeof inS === 'object' && !Array.isArray(inS);
  const lockField = (label: string, curVal: any, inVal: any, present: boolean) => {
    const cur = String(curVal || '');
    if (!present) return;
    const inc = String(inVal || '');
    if (cur && !inc) out.push(`${label}: هيتشال (الملف بلا ${label})`);
    else if (!cur && inc) out.push(`${label}: هيتضاف من الملف`);
    else if (cur && inc && cur !== inc) out.push(`${label}: هيتبدّل باللي في الملف`);
  };
  if (hasSettings) {
    // ملف شامل: غياب حقل قفل = إزالته، ولازم يتسمى في المعاينة
    const complete = Boolean(incoming?.deviceState
      && typeof incoming.deviceState === 'object'
      && Object.keys(incoming.deviceState).length > 0);
    lockField('كلمة مرور الأرباح', curS.profitPassword, inS.profitPassword, complete || 'profitPassword' in inS);
    lockField('الرقم السري لقفل البرنامج', curS.appLockPinHash, inS.appLockPinHash, complete || 'appLockPinHash' in inS);
    lockField('كود الدعوة', curS.inviteCode, inS.inviteCode, complete || 'inviteCode' in inS);
    const curBio = curS.biometricLockEnabled === true;
    if ('biometricLockEnabled' in inS && (inS.biometricLockEnabled === true) !== curBio) {
      out.push(inS.biometricLockEnabled === true
        ? 'قفل البصمة/قفل الشاشة: هيتفعّل من الملف'
        : 'قفل البصمة/قفل الشاشة: هيتعطّل (الملف معطّله)');
    }
  } else if (incoming && 'settings' in incoming) {
    out.push('الإعدادات كلها (ومنها الأقفال): الملف بلا إعدادات سليمة');
  }
  const curLic = current?.license || {};
  const inLic = incoming?.license;
  if (inLic && typeof inLic === 'object' && !Array.isArray(inLic)) {
    const curCode = String(curLic.licenseCode || '');
    const inCode = String(inLic.licenseCode || '');
    if (curLic.activated) {
      out.push(inCode && inCode !== curCode
        ? 'كود التفعيل: تفعيل الجهاز الحالي هيفضل زي ما هو، وكود الملف هيتحفظ معلّقاً'
        : 'كود التفعيل: تفعيل الجهاز الحالي هيفضل زي ما هو');
    } else if (inCode && inCode !== curCode) {
      out.push('كود التفعيل: هييجي من الملف (التفعيل التلقائي بس لو الكود بتاع الجهاز ده)');
    } else if (!inCode && curCode) {
      out.push('كود التفعيل: الملف بلا كود — كود الجهاز الحالي هيفضل');
    }
  }
  const ds = incoming?.deviceState;
  if (ds && typeof ds === 'object') {
    if (ds.daysAnchors && Object.keys(ds.daysAnchors).length) {
      out.push('مرساة مدة التفعيل (DAYS): هتندمج بالأقدم — المدة ما بتتجددش بالاستيراد');
    }
    if (ds.lockAttempts && (Number(ds.lockAttempts.fails) > 0 || Number(ds.lockAttempts.lockedUntil) > 0)) {
      out.push('محاولات قفل البرنامج: هتندمج بالأشد (ما بتتصفّرش بالاستيراد)');
    }
    if (ds.lockMarker?.enabled) out.push('علامة قفل البرنامج: هتيجي من الملف');
    if (ds.rawLocalStorage && typeof ds.rawLocalStorage === 'object') {
      out.push('حالة الإعلانات والتحديث والإنقاذ: هتستبدل باللي في الملف');
    }
  }
  return out;
}

export interface ImportPreview {
  success: boolean; message: string; incoming?: ImportCounts; current?: ImportCounts;
  problems?: ImportProblem[]; present?: string[]; hasLicenseCode?: boolean;
  hasDeviceState?: boolean; lockChanges?: string[]; ceilingMessage?: string; warnings?: string[];
  unsigned?: boolean; kind?: string; needsPassword?: boolean;
  /** E1040: أصناف محذوفة مستنداتها باقية — هتتعاد إنشاؤها متوقفة */
  repairedProducts?: RepairedProduct[];
}

/** تحذيرات استيراد قبل الحفظ: مخزون ناقص/متناقض/سالب وتواريخ مستقبلية (PH-02/07/16، PDF-2/3/9) */
export function importDataWarnings(incoming: any): string[] {
  const warnings: string[] = [];
  const products = Array.isArray(incoming?.products) ? incoming.products : [];
  const layers = Array.isArray(incoming?.inventoryLayers) ? incoming.inventoryLayers : [];
  const layerQty = new Map<string, number>();
  for (const l of layers) layerQty.set(String(l.productId), (layerQty.get(String(l.productId)) || 0) + (Number(l.quantity) || 0));
  const noStock = products.filter((p: any) => p.currentStock == null);
  const negative = products.filter((p: any) => Number(p.currentStock) < -0.00001);
  const noLayers = products.filter((p: any) => Number(p.currentStock) > 0.00001
    && (layerQty.get(String(p.id)) || 0) < Number(p.currentStock) - 0.00001);
  const surplus = products.filter((p: any) => p.currentStock != null
    && (layerQty.get(String(p.id)) || 0) > Math.max(0, Number(p.currentStock)) + 0.00001);
  const names = (rows: any[]) => rows.slice(0, 12).map((p: any) => p.name || p.id).join('، ')
    + (rows.length > 12 ? ` وكمان ${rows.length - 12}` : '');
  const layerValue = new Map<string, number>();
  for (const l of layers) if (!l.costUnknown) layerValue.set(String(l.productId), (layerValue.get(String(l.productId)) || 0) + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0));
  const detail = (rows: any[], kind: 'gap' | 'surplus') => rows.slice(0, 12).map((p: any) => {
    const q = layerQty.get(String(p.id)) || 0; const stock = Math.max(0, Number(p.currentStock) || 0);
    const diff = kind === 'gap' ? stock - q : q - stock;
    return `${p.name || p.id}: رصيد ${stock}، طبقات ${q}، فرق ${Math.round(diff * 100) / 100} وحدة، قيمة طبقات معروفة ${Math.round((layerValue.get(String(p.id)) || 0) * 100) / 100}`;
  }).join('؛ ') + (rows.length > 12 ? `؛ وكمان ${rows.length - 12}` : '');
  if (noStock.length) warnings.push(`${noStock.length} صنف بلا رصيد مسجل (${names(noStock)}) — هيتعاد بناء رصيده وطبقاته من المستندات، واللي ما يتبنيش قيمته هتظهر «غير معروفة» مش صفر.`);
  if (noLayers.length) warnings.push(`${noLayers.length} صنف رصيده أكبر من طبقاته (${detail(noLayers, 'gap')}) — الموثّق بالمستندات هيتبني، والباقي طبقة مجهولة صريحة قابلة لتصحيح التكلفة، مش قيمة صفر صامتة.`);
  if (surplus.length) warnings.push(`${surplus.length} صنف طبقاته أكبر من رصيده (${detail(surplus, 'surplus')}) — الزيادة مش هتدخل قيمة المخزون ومحتاجة جرد/قرار، ومش هتتقص صامتًا.`);
  if (negative.length) warnings.push(`${negative.length} صنف رصيده سالب (${names(negative)}) — هيتوسم «محتاج جرد».`);
  const today = localDateString(); // تاريخ محلي لا UTC (E130)
  let future = 0;
  for (const section of ['invoices', 'collections', 'returns', 'expenses', 'customerSettlements', 'stockReceipts', 'representativeReturns', 'payments']) {
    for (const row of incoming?.[section] || []) if (String(row?.date || '') > today) future++;
  }
  if (future) warnings.push(`${future} مستند بتاريخ بعد النهارده — هيتستورد بتاريخه وهيأثر على الرصيد والتقارير من دلوقتي.`);
  const repairedLinks = Number((incoming as any)?.__settlementLinksRepaired) || 0;
  if (repairedLinks) warnings.push(`${repairedLinks} تسوية كان ربطها بفاتورة غلط (عميل تاني أو تاريخ قبل الفاتورة أو رقم غير مطابق) — الربط اتشال/اتصحح والتسوية بمبلغها وعميلها كما هي.`);
  return warnings;
}

/** معاينة على بيانات محلّلة مرة واحدة — بلا إعادة تحليل */
export function previewImportData(incoming: any): ImportPreview {
  incoming = normalizeImportAliases(incoming);
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return { success: false, message: 'ملف غير صالح' };
  }
  if (incoming.customers !== undefined && !Array.isArray(incoming.customers)) {
    return { success: false, message: 'ملف غير صالح: قائمة العملاء مش قائمة' };
  }
  const arrayFields = ['products', 'invoices', 'representatives', 'collections', 'returns',
    'stockReceipts', 'payments', 'stockMovements', 'inventoryLayers', 'representativeReturns', 'auditLogs',
    'expenses', 'openingStockDocs', 'customerSettlements', 'requestLedger'];
  for (const f of arrayFields) {
    if (incoming[f] != null && !Array.isArray(incoming[f])) {
      return { success: false, message: `ملف غير صالح: قسم ${sectionLabelAr(f)} مش قائمة` };
    }
  }
  const integrity = verifyIntegrity(incoming);
  if (integrity === 'tampered' || integrity === 'unverified') {
    return { success: false, message: 'الملف اتعدّل بعد ما اتصدّر (بصمة التحقق مش مطابقة) — مش هيتستورد. استخدم ملف التصدير الأصلي من البرنامج.' };
  }
  // E1040: البصمة اتفحصت على الملف كما هو أولًا، وبعدها الصنف
  // المحذوف اللي مستنداته باقية يتعاد إنشاؤه متوقفًا بدل رفض
  // الملف كله (11 حركة على صنف مفقود كانت بترفض النسخة كلها).
  // قسم الأصناف غائب = الحالي يفضل، والإصلاح بيتحسب عليه تحت.
  const repair = Array.isArray(incoming.products)
    ? repairOrphanProducts(incoming) : { data: incoming, repaired: [] as RepairedProduct[] };
  const effective = repair.data;
  const problems = validateImportData(effective);
  if (problems.length) {
    return { success: false, message: describeImportProblems(problems), problems };
  }
  const currentData = loadData();
  // الحكم على الناتج النهائي بعد الدمج: قسم غائب في الملف يفضل من
  // الحالي، فمرجع يتيم ممكن ييجي من الحالي نفسه (حركات حالية على
  // صنف محذوف وملف فيه أصناف بلا حركات) — الإعلان في المعاينة
  // قبل الحفظ، لا في النتيجة بس.
  const mergedView: any = { ...incoming };
  for (const key of ['customers', 'representatives', 'products', 'invoices', 'collections',
    'returns', 'stockReceipts', 'representativeReturns', 'payments', 'stockMovements',
    'openingStockDocs', 'inventoryLayers', 'auditLogs', 'expenses',
    'customerSettlements', 'requestLedger']) {
    if (!Array.isArray(mergedView[key])) mergedView[key] = (currentData as any)[key] || [];
  }
  const mergedRepair = repairOrphanProducts(mergedView);
  const repairedProducts = [...repair.repaired];
  for (const r of mergedRepair.repaired) {
    if (!repairedProducts.some(x => x.id === r.id)) repairedProducts.push(r);
  }
  const present = Object.keys(countImport({})).filter(k => Array.isArray((incoming as any)[k]));
  const ceiling = getDataCeilingState(effective);
  const warnings = importDataWarnings(effective);
  if (repairedProducts.length) {
    // رصيد مُعاد بناؤه لا يطابق دفتر الحركات يُسمّى فرقه قبل الحفظ
    const rebuilt = alignRepairedStock(rebuildMissingStock(mergedRepair.data));
    const refs = collectProductRefs(mergedView);
    for (const r of repairedProducts) {
      const info = refs.get(r.id);
      const stock = Number((rebuilt.products || [])
        .find((p: any) => String(p.id) === r.id)?.currentStock);
      if (info?.hasMovements && Number.isFinite(stock)
        && Math.abs(stock - info.movementNet) > 0.00001) {
        warnings.push(`رصيد «${r.name}» المُعاد بناؤه من مستنداته ${stock}، `
          + `وصافي حركات مخزونه ${info.movementNet} — الفرق ${Math.round((stock - info.movementNet) * 100) / 100} وحدة، راجعه بجرد.`);
      }
    }
    warnings.unshift(describeRepairedProducts(repairedProducts));
  }
  const incomingCounts = countImport(effective);
  incomingCounts.products += repairedProducts
    .filter(r => !(effective.products || []).some((p: any) => String(p.id) === r.id)).length;
  return {
    success: true, message: '', incoming: incomingCounts,
    current: countImport(currentData), present,
    hasLicenseCode: Boolean(String(incoming.license?.licenseCode || '').trim()),
    hasDeviceState: Boolean(incoming.deviceState && typeof incoming.deviceState === 'object'),
    lockChanges: describeLockChanges(incoming, currentData),
    warnings,
    repairedProducts,
    ceilingMessage: ceiling.level === 'ok' ? '' : ceiling.message,
    unsigned: integrity === 'unsigned'
  };
}

/**
 * Band B/U-02: فك نص ملف الاستيراد مرة واحدة — غلاف مضغوط/مشفر جديد،
 * أو ظرف جهاز داخلي قديم، أو JSON صريح قديم. بيرمي رسالة مسماة.
 */
export async function decodeImportText(
  text: string,
  password?: string
): Promise<{ data: any; kind: string }> {
  const trimmed = String(text || '').trim();
  if (isBackupEnvelope(trimmed)) {
    const decoded = await decodeBackupEnvelope(trimmed, password);
    let data: any;
    try { data = JSON.parse(decoded.innerJson); } catch {
      throw new BackupEnvelopeError('not-json', 'حمولة النسخة مش بيانات مقروءة. لم يتم استبدال شيء.');
    }
    return { data, kind: decoded.header.kind };
  }
  if (isEncryptedEnvelope(trimmed)) {
    const decrypted = await decryptTextAtRest(trimmed);
    if (!decrypted) {
      throw new BackupEnvelopeError('device-key',
        'الملف ده نسخة داخلية مشفّرة بمفتاح جهاز تاني أو مفتاح ضاع ومش بتتفك هنا. استخدم ملف التصدير الشامل اللي عملته من الإعدادات.');
    }
    return { data: JSON.parse(decrypted), kind: 'device-internal' };
  }
  try {
    return { data: JSON.parse(trimmed), kind: 'plain-json' };
  } catch {
    throw new BackupEnvelopeError('not-json',
      'الملف مش ملف نسخة صالح (مش مقروء أو مقطوع). جرّب ملف التصدير اللي البرنامج بيعمله. لم يتم استبدال شيء.');
  }
}

export async function previewImportText(text: string, password?: string): Promise<ImportPreview & { data?: any }> {
  try {
    const decoded = await decodeImportText(text, password);
    const preview = previewImportData(decoded.data);
    return { ...preview, kind: decoded.kind, data: preview.success ? decoded.data : undefined };
  } catch (e: any) {
    // أخطاء الغلاف رسائلها عربية مسماة؛ أي استثناء تاني (شكل تالف
    // غير متوقع) ما يتعرضش خاماً بالإنجليزي — رفض مسمى بالعربي.
    return {
      success: false,
      message: e instanceof BackupEnvelopeError
        ? e.message
        : 'الملف مش ملف نسخة صالح (شكل البيانات تالف). لم يتم استبدال شيء.',
      needsPassword: e instanceof BackupEnvelopeError && e.code === 'password-required'
    };
  }
}

/** يقرأ الملف ويتحقق من شكله ويعرض أرقامه وأرقام البيانات الحالية قبل أي استبدال */
export function previewImportFromJSON(json: string): ImportPreview {
  if (isBackupEnvelope(json) || isEncryptedEnvelope(String(json || '').trim())) {
    return { success: false, message: 'النسخة دي مضغوطة/مشفرة — معاينتها من مسار الاستيراد في الإعدادات (بيطلب كلمة سر البرنامج لو مشفرة).' };
  }
  try {
    return previewImportData(JSON.parse(json));
  } catch {
    return { success: false, message: 'الملف مش ملف نسخة صالح (مش JSON مقروء). جرّب ملف التصدير اللي البرنامج بيعمله.' };
  }
}

/** نص التأكيد قبل الاستيراد: كل قسم بالعربي، وكل قفل باسمه */
export function describeImportPreview(
  incoming: ImportCounts, current: ImportCounts, present?: string[],
  lockChanges?: string[], ceilingMessage?: string, warnings?: string[]
): string {
  const label = IMPORT_SECTION_LABELS as Record<keyof ImportCounts, string>;
  const keys = Object.keys(label) as Array<keyof ImportCounts>;
  const lines = keys.map(k => {
    const inFile = present ? present.includes(k) : true;
    if (!inFile) {
      return current[k] > 0
        ? `• ${label[k]}: غير موجود في الملف — هيفضل زي ما هو عندك (${current[k]})، مش هيتمسح`
        : `• ${label[k]}: غير موجود في الملف — ومفيش عندك حاجة منه، فمفيش حاجة تتأثر`;
    }
    return `• ${label[k]}: في الملف ${incoming[k]} — عندك حالياً ${current[k]}`;
  });
  const kept = present ? keys.filter(k => !present.includes(k) && current[k] > 0).length : 0;
  return 'الأقسام الموجودة في الملف هتستبدل اللي عندك، والغائبة هتفضل زي ما هي:\n' + lines.join('\n') +
    (kept ? `\n\nℹ️ ${kept} قسم مش موجود في الملف — هيفضل زي ما هو عندك (مش هيتشال).` : '') +
    (lockChanges && lockChanges.length
      ? '\n\n🔐 الأقفال اللي هتتغيّر بالاستيراد:\n' + lockChanges.map(l => '• ' + l).join('\n')
      : '') +
    (ceilingMessage ? '\n\n⚠️ ' + ceilingMessage : '') +
    (warnings && warnings.length ? '\n\n⚠️ تنبيهات على بيانات الملف:\n' + warnings.map(w => '• ' + w).join('\n') : '') +
    '\n\nهنأخذ نسخة أمان مشفرة قبل الاستيراد. هل تريد المتابعة؟';
}

/** الأقسام اللي الملف ما بيحتويهاش وعند المستخدم بيانات فيها — لازم إقرار صريح */
export function missingSectionsWithData(incoming: ImportCounts, current: ImportCounts, present: string[]): Array<keyof ImportCounts> {
  const keys = Object.keys(incoming) as Array<keyof ImportCounts>;
  return keys.filter(k => !present.includes(k) && current[k] > 0);
}

/**
 * استيراد نسخة احتياطية — لا يمسح شيئاً قبل:
 * 1) التحقق من شكل الملف وأرقامه، 2) أخذ نسخة من البيانات الحالية،
 * 3) رفض الملف الفارغ إلا بطلب صريح، 4) الترخيص بيتنقل بكوده لكن التفعيل
 *    بيتحقق على الجهاز ده (resolveImportedLicense) — مفيش تبنّي صامت.
 */
/**
 * R18: إشعار المتجر بالبيانات المستوردة بعد نجاح الحفظ — بدل ما الشاشة تنقذ
 * الموقف بـ`reload` (هشّ: أول حفظة عادية بترجّع القرص للبيانات القديمة).
 */
let importAppliedHandler: ((d: AppData) => void) | null = null;
export function onDataImported(cb: (d: AppData) => void): void {
  importAppliedHandler = cb;
}


/**
 * ترخيص ملف الاستيراد (شمول المالك + قاعدة الترخيص القائمة):
 *  - الكود بيتنقل ويتحفظ في كل الحالات — الشمول في النسخة مش مشروط.
 *  - التفعيل التلقائي بس لو الكود اتحقق (توقيع + منتج + صلاحية) على
 *    **هوية الجهاز ده** — استرجاع على نفس التليفون بيفتح على طول.
 *  - كود جهاز تاني/منتهي/توقيعه غلط: بيتحفظ غير مفعَّل، والتفعيل بيتم
 *    صراحة من الإعدادات بمسار النقل القائم (موافقة + عدّاد نقلات بحدّه،
 *    والاستيراد نفسه ما بيحسبش نقلة ولا بيصفّر العدّاد).
 *  - ملف قديم بلا كود (سياسة التجريد) أو activated بلا كود: ترخيص الجهاز
 *    الحالي يفضل زي ما هو — مفيش فتح مجاني بكتابة activated=true.
 */
export async function resolveImportedLicense(
  incomingLicense: any,
  current: AppData,
  // PH-35: مِفصل اختبار بس — الافتراضي هو المتحقق الحقيقي بمفاتيح الشجرة
  verify: typeof verifyMobileLicenseCode = verifyMobileLicenseCode
): Promise<{ license: LicenseInfo; note: string }> {
  const currentLicense = { ...(current.license || defaultLicense) };
  // E1033: كل حرف في ترخيص الملف يبقى — حقول مجهولة وكود معلّق لا يضيعان
  const incomingExtra: Record<string, unknown> = {};
  if (incomingLicense && typeof incomingLicense === 'object' && !Array.isArray(incomingLicense)) {
    for (const [k, v] of Object.entries(incomingLicense)) {
      if (!(k in currentLicense) && v !== undefined) incomingExtra[k] = v;
    }
  }
  const incomingPending = String((incomingLicense as any)?.pendingLicenseCode || '').trim();
  if (!incomingLicense || typeof incomingLicense !== 'object' || Array.isArray(incomingLicense)) {
    return { license: currentLicense, note: '' };
  }
  const code = String(incomingLicense.licenseCode || '').trim();
  // Band B (قاعدة المالك): الاستيراد الكامل بيبدّل كل حاجة ما عدا تفعيل
  // الجهاز الحالي لو موجود — التفعيل الحالي يفضل، وكود الملف المختلف
  // بيتحفظ معلّقاً. مفيش تفعيل حالي = تفعيل الملف هو اللي بييجي.
  if (currentLicense.activated && code
    && code !== String(currentLicense.licenseCode || '').trim()) {
    return {
      license: { ...incomingExtra, ...currentLicense, pendingLicenseCode: code },
      note: 'تفعيل الجهاز الحالي فضل زي ما هو، وكود التفعيل اللي في الملف اتحفظ معلّقاً — للتفعيل بيه: الإعدادات ← الترخيص ← «استعمال الكود المعلّق» (بيتحسب نقلة).'
    };
  }
  // B1/M-027 + M-036: الاستيراد ما يلغيش تفعيل الجهاز الحالي أبداً —
  // لا بكود غير صالح، ولا بملف غير مفعَّل بلا كود، ولا بفشل تحقق.
  // الكود المستورد اللي ما اتفعّلش بيتحفظ معلّقاً للتفعيل الصريح من
  // الإعدادات (مسار النقل بعدّاده)، بلا تغيير machineId/انتهاء الحالي.
  if (!code) {
    if (incomingLicense.activated) {
      return { license: { ...incomingExtra, ...currentLicense, ...(incomingPending ? { pendingLicenseCode: incomingPending } : {}) }, note: 'الملف بيقول «مفعَّل» بلا كود تفعيل، فترخيص الجهاز الحالي فضل زي ما هو (مفيش تفعيل بلا كود موقَّع).' };
    }
    // ملف غير مفعَّل بلا كود: ترخيص الجهاز يفضل زي ما هو (كان بيستبدله
    // فيلغي تفعيل محل دافع بمجرد استيراد نسخة تجريبية/مجرّدة)
    return {
      license: { ...incomingExtra, ...currentLicense, ...(incomingPending ? { pendingLicenseCode: incomingPending } : {}) },
      note: currentLicense.activated ? 'الملف بلا كود تفعيل — تفعيل الجهاز الحالي فضل زي ما هو.' : ''
    };
  }
  const pendingNote = (why: string) =>
    'كود التفعيل اللي في الملف اتحفظ معلّقاً ومش مفعَّل تلقائياً (' + why + ')'
    + (currentLicense.activated ? ' — تفعيل الجهاز الحالي ما اتغيّرش.' : '.')
    + ' للتفعيل: الإعدادات ← الترخيص ← «استعمال الكود المعلّق» — النقل هيتحسب على حد النقلات زي أي نقل.';
  try {
    const deviceId = await currentDeviceId(currentLicense.machineId || String(incomingLicense.machineId || ''));
    const res = await verify(code, deviceId);
    if (res.valid) {
      return {
        license: {
          ...incomingLicense,
          activated: true,
          type: (res.type || incomingLicense.type || 'trial') as LicenseInfo['type'],
          machineId: res.payload?.machineId || String(incomingLicense.machineId || '') || deviceId,
          expiresAt: res.expiresAt ?? incomingLicense.expiresAt,
          activatedAt: incomingLicense.activatedAt,
          licenseCode: code
        },
        note: 'كود التفعيل اللي في الملف اتحقق على الجهاز ده، والترخيص مفعَّل.'
      };
    }
    // كود غير صالح على الجهاز ده (جهاز تاني/منتهي/توقيع): الحالي يفضل،
    // والمستورد معلّق. لو مفيش تفعيل حالي أصلاً، الكود بيتحفظ في مكانه
    // المعتاد غير مفعَّل زي قبل كده (استرجاع على جهاز جديد).
    if (currentLicense.activated || currentLicense.licenseCode) {
      return {
        license: { ...incomingExtra, ...currentLicense, pendingLicenseCode: code },
        note: pendingNote(res.message)
      };
    }
    return {
      license: {
        ...incomingLicense,
        activated: false,
        type: incomingLicense.type === 'yearly' ? 'yearly' : incomingLicense.type === 'permanent' ? 'permanent' : 'trial',
        machineId: String(incomingLicense.machineId || ''),
        expiresAt: incomingLicense.expiresAt,
        activatedAt: incomingLicense.activatedAt,
        licenseCode: code
      },
      note: pendingNote(res.message)
    };
  } catch {
    if (currentLicense.activated || currentLicense.licenseCode) {
      return {
        license: { ...incomingExtra, ...currentLicense, pendingLicenseCode: code },
        note: pendingNote('تعذّر التحقق دلوقتي')
      };
    }
    return {
      license: {
        ...incomingLicense,
        activated: false,
        type: incomingLicense.type === 'yearly' ? 'yearly' : incomingLicense.type === 'permanent' ? 'permanent' : 'trial',
        machineId: String(incomingLicense.machineId || ''),
        expiresAt: incomingLicense.expiresAt,
        activatedAt: incomingLicense.activatedAt,
        licenseCode: code
      },
      note: pendingNote('تعذّر التحقق دلوقتي')
    };
  }
}

export interface ImportOptions {
  allowEmpty?: boolean;
  acknowledgeMissing?: boolean;
  /** كلمة سر البرنامج لنسخة مشفرة/تلقائية */
  password?: string;
  /** إقرار معاينة الأقفال (الواجهة عرضتها) */
  acknowledgeLocks?: boolean;
}
export interface ImportResult {
  success: boolean; message: string; summary?: any; backupKey?: string;
  needsAcknowledgement?: boolean; needsPassword?: boolean; lockChanges?: string[];
}

export async function importFromJSON(json: string, options?: ImportOptions): Promise<ImportResult> {
  try {
    // Band B/U-02: فك مرة واحدة (غلاف مضغوط/مشفر أو JSON قديم) وبعدها
    // نفس كائن البيانات بيعدّي على المعاينة والتحقق والحفظ — مفيش
    // إعادة تحليل لكل خطوة.
    const decoded = await decodeImportText(json, options?.password);
    return await importFromData(decoded.data, options);
  } catch (e: any) {
    if (e instanceof BackupEnvelopeError) {
      return {
        success: false, message: e.message,
        needsPassword: e.code === 'password-required'
      };
    }
    return { success: false, message: 'الملف مش ملف نسخة صالح (مش مقروء). جرّب ملف التصدير اللي البرنامج بيعمله. لم يتم استبدال شيء.' };
  }
}

function sanitizedInvoicesNumbers(incoming: any, normalized: any): string[] {
  const rows = Array.isArray(normalized?.invoices) ? normalized.invoices
    : Array.isArray(incoming?.invoices) ? incoming.invoices : [];
  return rows.map((i: any) => String(i?.number || ''));
}

let importInFlight = false;
export async function importFromData(incomingRaw: any, options?: ImportOptions): Promise<ImportResult> {
  // E1033: استيرادان متزامنان (ضغطة مزدوجة/أرشفة+استيراد) كانا بيعدّوا
  // مع بعض، والتاني بيكتب نسخة أمان «قبل الاستيراد» فيها البيانات
  // المستوردة نفسها فتضيع نسخة الرجوع الحقيقية. واحد بس بيشتغل،
  // والتاني بيترفض صريحًا بلا ما يلمس حاجة.
  if (importInFlight) {
    return { success: false, message: 'فيه استيراد شغال دلوقتي — استنى لما يخلص وجرّب تاني. لم يتم استبدال شيء.' };
  }
  importInFlight = true;
  try {
    return await importFromDataInner(incomingRaw, options);
  } finally {
    importInFlight = false;
  }
}

async function importFromDataInner(incomingRaw: any, options?: ImportOptions): Promise<ImportResult> {
  incomingRaw = normalizeImportAliases(incomingRaw);
  try {
    if (loadInFlight) {
      return { success: false, message: 'البرنامج لسه بيحمّل البيانات من قاعدة البيانات — استنى لحظة وجرّب الاستيراد تاني. لم يتم استبدال شيء.' };
    }
    const preview = previewImportData(incomingRaw);
    if (!preview.success) return { success: false, message: preview.message };
    const missing = missingSectionsWithData(preview.incoming!, preview.current!, preview.present || []);
    if (missing.length && !options?.acknowledgeMissing) {
      return {
        success: false,
        needsAcknowledgement: true,
        message: 'الملف مش بيحتوي على: ' + missing.map(k => IMPORT_SECTION_LABELS[k as string] || sectionLabelAr(k as string)).join('، ')
          + ' — الأقسام دي هتفضل زي ما هي عندك ومش هتتمسح. محتاج تأكيد إن ده مقصود قبل الاستيراد.'
      };
    }
    // Band B/U-30: المعاينة بتسمّي كل قفل هيتبدّل/يتشال، والواجهة بتقرّ
    // قبل النداء. القلب نفسه بيوقف بلا إقرار لو قفل موجود هيتشال/يضعف
    // (الخطر الصامت)، والإضافة/التبديل بيتسمّوا في المعاينة والنتيجة.
    const lockRemoval = (preview.lockChanges || []).some(l =>
      l.includes('هيتشال') || l.includes('هيتعطّل'));
    if (lockRemoval && !options?.acknowledgeLocks && !options?.acknowledgeMissing) {
      return {
        success: false, needsAcknowledgement: true, lockChanges: preview.lockChanges,
        message: 'الاستيراد هيبدّل الأقفال دي:\n' + (preview.lockChanges || []).map(l => '• ' + l).join('\n')
          + '\nمحتاج تأكيد قبل الاستيراد.'
      };
    }
    const incoming = normalizeImportAmounts(incomingRaw) as AppData;
    const unsignedWarning = preview.unsigned === true;
    const counts = preview.incoming!;
    if (totalCount(counts) === 0 && !options?.allowEmpty) {
      return { success: false, message: 'الملف لا يحتوي أي بيانات (صفر عملاء وصفر فواتير). لم يتم استبدال شيء.' };
    }

    // نسخة من البيانات الحالية قبل الاستبدال — شرط لتنفيذ الاستيراد
    const backup = await writeSafetyBackup('pre-import', loadData(), {
      fallbackProfitHash: String((incoming as any)?.settings?.profitPassword || '')
    });
    if (!backup.ok) {
      return { success: false, message: backup.message || 'تعذّر أخذ نسخة احتياطية قبل الاستيراد. لم يتم الاستيراد.' };
    }
    const backupKey = backup.key;

    // الشمول (قرار المالك): الإعدادات والتجربة والترخيص من الملف زي ما هي —
    // الاستثناء الوحيد قاعدة التفعيل: الكود بيتنقل دايماً، والتفعيل التلقائي
    // بس بعد تحقق على هوية الجهاز ده (resolveImportedLicense).
    const current = loadData();
    const incomingDeviceState = (incoming as any).deviceState;
    const normalizedIncoming = normalizeData(incoming);
    // D-05 (المراجع): ملف ناقص قسم كان بيمسح القسم عندنا بصمت (مرتجع المندوبين
    // والتدقيق ١⇒٠) والرسالة «تم الاستيراد بنجاح» بلا ما تسمّي اللي اتمسح.
    // القاعدة: قسم غايب في الملف ميتلمسش — يفضل زي ما هو.
    const IMPORT_SECTIONS = [
      'customers', 'representatives', 'products', 'invoices', 'collections', 'returns',
      'stockReceipts', 'representativeReturns', 'payments', 'stockMovements',
      'openingStockDocs', 'inventoryLayers', 'auditLogs', 'expenses', 'customerSettlements', 'requestLedger'
    ] as const;
    const keptSections: string[] = [];
    for (const key of IMPORT_SECTIONS) {
      if (!Array.isArray((incoming as any)[key])) {
        (normalizedIncoming as any)[key] = (current as any)[key] || [];
        keptSections.push(key);
      }
    }
    // E1033-Residual: سجل منع التكرار بيندمج بالاتحاد لا الاستبدال —
    // استيراد نسخة أقدم ما يبعثش نموذجًا اتنفّذ بعدها واتحذف صفه،
    // وشواهد الملف نفسه بتفضل حاجبة على الجهاز الجديد.
    {
      const byKey = new Map<string, any>();
      for (const e of ((current as any).requestLedger || [])) if (e?.k) byKey.set(String(e.k), e);
      for (const e of ((normalizedIncoming as any).requestLedger || [])) if (e?.k) byKey.set(String(e.k), e);
      (normalizedIncoming as any).requestLedger = [...byKey.values()];
    }
    const resolvedLicense = await resolveImportedLicense((incoming as any).license, current);
    // Band B (قاعدة المالك): ملف شامل (فيه حالة جهاز) بيبدّل كل حاجة
    // حرفياً ما عدا تفعيل الجهاز الحالي لو موجود. ملف قديم جزئي بلا
    // حالة جهاز: الحقول الغائبة بتتكمّل من الحالي عشان ما تتمسحش بصمت.
    const isCompleteFile = Boolean(incomingDeviceState
      && typeof incomingDeviceState === 'object'
      && Object.keys(incomingDeviceState).length > 0);
    const incomingSettings = (incoming as any).settings;
    const settingsPresent = incomingSettings && typeof incomingSettings === 'object'
      && !Array.isArray(incomingSettings);
    const mergedSettings: any = {
      ...(isCompleteFile && settingsPresent ? {} : ((current.settings || {}) as any)),
      ...(settingsPresent
        ? Object.fromEntries(Object.entries(incomingSettings).filter(([, v]) => v !== undefined))
        : {}),
      logo: sanitizeLogoSource(
        settingsPresent && incomingSettings.logo !== undefined
          ? incomingSettings.logo
          : (isCompleteFile ? undefined : current.settings?.logo)) || undefined
    };
    if (isCompleteFile && settingsPresent) {
      // إعدادات الملف حرفياً — الغائب فيها غائب، مش مكمّل من الجهاز
      for (const k of Object.keys(defaultSettings)) {
        if (!(k in mergedSettings)) mergedSettings[k] = (defaultSettings as any)[k];
      }
      if (!('profitPassword' in incomingSettings)) mergedSettings.profitPassword = '';
    }
    // ملف بلا كلمة أرباح/اسم محل ما يمسحش اللي على الجهاز (PDF-5): الغائب
    // أو الفاضي في الملف مش قرار مسح، والموجود في الملف بيتبدّل حرفيًا.
    if (!String(mergedSettings.profitPassword || '') && String((current.settings as any)?.profitPassword || '')) {
      mergedSettings.profitPassword = (current.settings as any).profitPassword;
      // الزوج معًا: تجزئة استرجاع الملف لكلمة الملف، فمع كلمة الجهاز
      // المحفوظة تبقى تجزئة الجهاز أو تُحذف — لا زوج غير متطابق.
      if ((current.settings as any)?.profitRecoveryHash) {
        mergedSettings.profitRecoveryHash = (current.settings as any).profitRecoveryHash;
      } else delete mergedSettings.profitRecoveryHash;
    }
    if (!String(mergedSettings.name || '').trim() && String((current.settings as any)?.name || '').trim()) {
      mergedSettings.name = (current.settings as any).name;
    }
    // Band B/U-42: عدّاد أرقام الفواتير ما بينزلش بالاستيراد، وصيغ
    // قديمة في الفواتير/التدقيق بتدخل الأرضية عشان رقم جديد ما يتصدرش
    // بجانب قديم بنفس التسلسل.
    {
      const floor = invoiceSeqFloorByDay([
        ...((sanitizedInvoicesNumbers(incoming, normalizedIncoming))),
        ...(((incoming as any).auditLogs || []).map((a: any) => a?.details))
      ]);
      const counters: Record<string, number> = {
        ...(((current.settings as any)?.invoiceSeq || {}) as Record<string, number>),
        ...((mergedSettings.invoiceSeq || {}) as Record<string, number>)
      };
      for (const [day, seq] of Object.entries(floor)) {
        counters[day] = Math.max(Number(counters[day]) || 0, seq);
      }
      // الحالي والمستورد: الأكبر لكل يوم
      for (const src of [(current.settings as any)?.invoiceSeq, mergedSettings.invoiceSeq]) {
        if (src && typeof src === 'object') {
          for (const [day, seq] of Object.entries(src)) {
            counters[day] = Math.max(Number(counters[day]) || 0, Number(seq) || 0);
          }
        }
      }
      if (Object.keys(counters).length) mergedSettings.invoiceSeq = counters;
    }
    let sanitized: AppData = {
      ...normalizedIncoming,
      license: resolvedLicense.license,
      // ملف شامل: بداية التجربة ومدتها من الملف حرفياً، والأنكور وعلامة
      // الساعة ومرساة DAYS بيندمجوا بالأقدم/الأشد فمفيش تجديد بالاستيراد.
      // ملف قديم جزئي: تجربة الجهاز الحالي تفضل.
      // بداية التجربة بالأقدم بين الجهاز والملف — الاستيراد ما بيجدّدش
      // تجربة أبداً، ومدتها بالأقصر لنفس السبب.
      trialStart: (() => {
        const cur = Date.parse(String(current.trialStart || '')) || 0;
        const inc = Date.parse(String((incoming as any).trialStart || '')) || 0;
        if (isCompleteFile && inc && (!cur || inc < cur)) return (incoming as any).trialStart;
        return current.trialStart;
      })(),
      trialPeriodDays: isCompleteFile && (incoming as any).trialPeriodDays !== undefined
        && current.trialPeriodDays !== undefined
        ? Math.min(Number(current.trialPeriodDays) || 0, Number((incoming as any).trialPeriodDays) || 0)
          || current.trialPeriodDays
        : current.trialPeriodDays,
      settings: mergedSettings,
      savedAt: undefined
    };
    delete (sanitized as any).deviceState;
    // E1040: بعد دمج الأقسام الغائبة مع الحالي، أي مرجع لصنف مش
    // موجود في الناتج النهائي (استيراد جزئي بلا أصناف) يتعاد
    // إنشاؤه متوقفًا قبل أي كتابة — لا يتيم يدخل القاعدة.
    const postRepair = repairOrphanProducts(sanitized as any);
    if (postRepair.repaired.length) {
      sanitized = alignRepairedStock(reconcileStockLayers(rebuildMissingStock(postRepair.data))) as AppData;
    }
    const repairedAll: RepairedProduct[] = [...(preview.repairedProducts || [])];
    for (const r of postRepair.repaired) {
      if (!repairedAll.some(x => x.id === r.id)) repairedAll.push(r);
    }
    // E94: قاعدة البيانات الأول. قبل كده كان التخزين المحلي بيتكتب الأول،
    // ونداء قاعدة البيانات بيتبعت من غير انتظار وبـ catch(() => {}) —
    // يعني لو القاعدة رفضت الملف، البرنامج كان بيقول «تم الاستيراد بنجاح»
    // والبيانات في القاعدة ناقصة. دلوقتي: فشل القاعدة = فشل الاستيراد،
    // ورسالة بتقول السبب، والتخزين المحلي مااتلمسش.
    // X-01: مطابقة حذرة بالاسم قبل أي كتابة (المعرّف الموجود مايتغيّرش)
    let idFix = { fixedCustomers: 0, fixedReps: 0 };
    try { idFix = remapOrphanIds(sanitized as any); } catch { /* ما يوقفش الاستيراد */ }
    // U-008: لقطة الرجوع قبل أي كتابة — المرآة والكاش والأساس. كان فشل
    // تأكيد الهاتف بيرجّع الكاش بس والمرآة فضلت بالمستورد، فإعادة التشغيل
    // تطلّع المستورد والرسالة بتقول «بياناتك زي ما هي» كذباً.
    const cacheBeforeImport = memoryCache;
    const mirrorBeforeImport = (() => {
      try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
    })();
    const baselineBeforeImport = {
      savedAt: sessionBaselineSavedAt, revision: sessionBaselineRevision,
      token: sessionBaselineToken
    };
    const wasUnverified = integrityUnverified;
    const rollbackImport = async (mirrorAfterImport: string | null): Promise<boolean> => {
      // تعديل أحدث وصل المرآة بعد الاستيراد: ما نمسحوش بالرجوع
      let mirrorNow: string | null = null;
      try { mirrorNow = localStorage.getItem(STORAGE_KEY); } catch { /* ignore */ }
      const intervening = mirrorAfterImport !== null && mirrorNow !== mirrorAfterImport;
      if (intervening) return false;
      try {
        if (mirrorBeforeImport == null) localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, mirrorBeforeImport);
      } catch { return false; }
      if (cacheBeforeImport) memoryCache = cacheBeforeImport;
      sessionBaselineSavedAt = baselineBeforeImport.savedAt;
      sessionBaselineRevision = baselineBeforeImport.revision;
      sessionBaselineToken = baselineBeforeImport.token;
      if (wasUnverified) integrityUnverified = true;
      return true;
    };
    let electronDbImported = false;
    if (isElectron()) {
      let dbRes: any = null;
      try {
        dbRes = await (window as any).electronAPI.dbImportJson(JSON.stringify(sanitized));
      } catch (err: any) {
        return { success: false, message: 'فشل حفظ البيانات في قاعدة البيانات: ' + (err?.message || 'خطأ غير معروف') + ' — بياناتك الحالية مااتغيّرتش.' };
      }
      if (!dbRes || dbRes.success === false) {
        return { success: false, message: 'فشل حفظ البيانات في قاعدة البيانات: ' + (dbRes?.message || 'القاعدة مااتأكدتش من الحفظ') + ' — بياناتك الحالية مااتغيّرتش.' };
      }
      electronDbImported = true;
    }

    // D-03 (المراجع): العلم unverified كان بيفضل للأبد حتى بعد استيراد نسخة سليمة.
    // الملف عدّى التحقق فوق ⇒ بنصفّر العلم قبل الختم عشان البيانات الجديدة تتختم صح.
    clearIntegrityUnverified();
    const savedImport = saveData(sanitized, { allowEmpty: true, allowStaleWrite: true, requireLocalMirror: true });
    const mirrorAfterImport = (() => {
      try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
    })();
    if (savedImport && isCapacitorNative()) {
      // AGP-180: على الهاتف الكتابة مؤجَّلة — ما نعلنش نجاح قبل تأكيدها
      const phoneOk = await awaitPendingPhoneWrite();
      if (!phoneOk) {
        const rolledBack = await rollbackImport(mirrorAfterImport);
        return {
          success: false,
          message: rolledBack
            ? 'الملف اتقرا صح لكن قاعدة البيانات على الهاتف ما أكدتش الحفظ، فرجعنا النسخة المحلية للي كانت قبل الاستيراد. بياناتك الحالية زي ما هي — جرّب تاني.'
            : 'الملف اتقرا صح لكن قاعدة البيانات على الهاتف ما أكدتش الحفظ، والنسخة المحلية فيها تعديل أحدث من الاستيراد فسبناها زي ما هي عشان ما يضيعش. ما تقفلش البرنامج، وجرّب الحفظ/الاستيراد تاني.',
          summary: counts
        };
      }
    }
    if (!savedImport) {
      // كتابة هاتف معلّقة من محاولة الاستيراد دي ما تتنفذش بعد الفشل
      cancelPendingPhoneWrite();
      let dbRolledBack = true;
      if (electronDbImported && cacheBeforeImport) {
        // قاعدة إلكترون خدت المستورد خلاص والمرآة فشلت: نرجّع القاعدة
        // للبيانات اللي قبل الاستيراد بدل ما الطرفين يختلفوا بصمت
        try {
          const rb = await (window as any).electronAPI.dbImportJson(JSON.stringify(cacheBeforeImport));
          dbRolledBack = !(rb && rb.success === false);
        } catch { dbRolledBack = false; }
      }
      const rolledBack = await rollbackImport(mirrorAfterImport);
      return {
        success: false,
        message: rolledBack && dbRolledBack
          ? 'الملف اتقرا صح لكن مااتحفظش على الجهاز (مساحة ممتلئة أو تخزين مقفول)، ورجعنا كل حاجة للي كانت قبل الاستيراد. بياناتك الحالية زي ما هي — فضّي مساحة وجرّب تاني.'
          : 'الملف اتقرا صح لكن الحفظ ما اكتملش والرجوع الكامل ما نجحش — قاعدة البيانات والنسخة المحلية ممكن يكونوا مختلفين دلوقتي. اقفل البرنامج وافتحه، وراجع بياناتك، وعندك نسخة أمان قبل الاستيراد في الإعدادات.',
        summary: counts
      };
    }
    // U-004/U-008: حفظ متداخل أثناء انتظار تأكيد الهاتف كان يكتب لقطة
    // ما قبل الاستيراد فوق المستورد في المرآة/القاعدة، فيضيع المستورد عند
    // إعادة التشغيل رغم رسالة النجاح. قبل إعلان النجاح: لو المرآة اختلفت
    // عن المستورد، ادمج الإضافات الجديدة أثناء الاستيراد (معرّفات لم تكن
    // قبل الاستيراد ولا في الملف) فوق المستورد وأعد الحفظ والتأكيد، فلا
    // يضيع المستورد ولا الإضافة المتداخلة.
    {
      let mirrorNow: string | null = null;
      try { mirrorNow = localStorage.getItem(STORAGE_KEY); } catch { /* ignore */ }
      if (mirrorNow && mirrorNow !== mirrorAfterImport
        && !mirrorNow.startsWith(`{"${MIRROR_META_MARKER}"`)) {
        try {
          const intervening = JSON.parse(mirrorNow) as AppData;
          const merged: any = { ...sanitized };
          let added = 0;
          for (const key of IMPORT_SECTIONS) {
            const beforeIds = new Set(((cacheBeforeImport as any)?.[key] || []).map((x: any) => x?.id));
            const importedIds = new Set((merged[key] || []).map((x: any) => x?.id));
            const extras = ((intervening as any)[key] || []).filter((x: any) =>
              x?.id && !beforeIds.has(x.id) && !importedIds.has(x.id));
            if (extras.length) { merged[key] = [...(merged[key] || []), ...extras]; added += extras.length; }
          }
          const reSaved = saveData(merged, { allowEmpty: true, allowStaleWrite: true, requireLocalMirror: true });
          const reOk = reSaved && (!isCapacitorNative() || await awaitPendingPhoneWrite());
          if (!reOk) {
            return {
              success: false,
              message: 'الاستيراد وصل لكن حفظًا متداخلًا أثناءه منع تأكيد النتيجة النهائية على الجهاز. ما تقفلش البرنامج، وعندك نسخة أمان قبل الاستيراد في الإعدادات — جرّب الاستيراد تاني.',
              summary: counts
            };
          }
          sanitized = merged;
          if (added) counts.customers = (sanitized.customers || []).length;
        } catch {
          return {
            success: false,
            message: 'الاستيراد وصل لكن النسخة المحلية تغيّرت أثناءه بشكل ما قدرناش نتحقق منه. ما تقفلش البرنامج، وعندك نسخة أمان قبل الاستيراد في الإعدادات.',
            summary: counts
          };
        }
      }
    }
    // حالة الجهاز الجانبية بتتطبق بعد تأكيد حفظ البيانات بس — فشل الحفظ
    // ما يبدّلش وضع ليلي/سجل أخطاء فوق بيانات ما اتستوردتش.
    await applyDeviceState(incomingDeviceState, {
      preserveKeys: [backupKey, SAFETY_INDEX_KEY,
        'agri-plus-pre-import-latest', 'agri-plus-pre-wipe-latest'].filter(Boolean) as string[]
    });
    // EXP-01: حالة الجهاز المدموجة (بالأشد) توصل meta سطح المكتب فورًا،
    // وإلا يومية بكرة تحمل حالة ما قبل الاستيراد. flush بيكتب نفس البيانات
    // المحفوظة + deviceState الحالية بعد الدمج.
    if (isElectron()) {
      try { await flushToSqlite({ allowEmpty: true, allowStaleWrite: true }); } catch { /* الحفظة الجاية هتبعتها */ }
    }
    // كود دعوة الإعدادات هو الأصل؛ النسخة المحلية بتتزامن معاه لو الملف
    // الشامل مفيهوش deviceState (ملف قديم/يومية بحالة فارغة صريحة) عشان
    // الشاشتين ما يختلفوش.
    const hasDeviceState = incomingDeviceState && typeof incomingDeviceState === 'object'
      && Object.keys(incomingDeviceState).length > 0;
    if (!hasDeviceState && sanitized.settings?.inviteCode) {
      try { localStorage.setItem('agp-invite-code', String(sanitized.settings.inviteCode)); } catch { /* ignore */ }
    }
    // E975: استيراد ناجح = خروج من حالة إنقاذ فقد المفتاح، وشاهد
    // الهوية بيتبع بيانات الملف الكاملة المستوردة
    clearStorageRescue();
    rememberLicenseWitness(sanitized.license);
    // R18: المتجر ياخد البيانات المستوردة فورًا (نفس اللي على القرص)
    try { importAppliedHandler?.(memoryCache || sanitized); } catch { /* لا يمنع نجاح الاستيراد */ }
    return {
      success: true,
      message: (unsignedWarning
        ? 'تم الاستيراد بنجاح — الملف بلا بصمة تحقق: اتأكد إنه من مصدرك.'
        : 'تم الاستيراد بنجاح')
        + (keptSections.length
          ? ` — أقسام مش موجودة في الملف سابت زي ما هي: ${keptSections.map(k => IMPORT_SECTION_LABELS[k] || sectionLabelAr(k)).join('، ')}.`
          : '')
        + (repairedAll.length ? '\n' + describeRepairedProducts(repairedAll) : '')
        + (resolvedLicense.note ? '\n' + resolvedLicense.note : ''),
      summary: counts, backupKey
    };
  } catch (e: any) {
    return { success: false, message: 'الملف مش ملف نسخة صالح (مش JSON مقروء). جرّب ملف التصدير اللي البرنامج بيعمله.' };
  }
}

// ── حماية من ترجيع ساعة الجهاز ─────────────────────────────────────────
// لو المستخدم رجّع تاريخ الجهاز، الحساب القديم كان بيطلّع أيام زيادة للتجربة
// (مقاس: تجربة بدأت يوم ١١ + رجّعت الساعة ٥ أيام ⇒ daysLeft=4 وlicenseValid=true).
// الحل: بنسجّل أقصى وقت شفناه + أقصى أيام استُهلكت، والأيام المستهلكة بتاخد
// الأكبر — فالساعة لما ترجع لورا الأيام ما تزيدش والصلاحية ما ترجعش.
const CLOCK_MARK_KEY = 'agri-plus-clock-mark';
const CLOCK_TOLERANCE_MS = 6 * 60 * 60 * 1000; // تسامح ٦ ساعات (توقيت شبكة/سفر)
const DAY_MS = 1000 * 60 * 60 * 24;

export interface ClockMark { lastSeenAt: number; consumedDays: number; rollbackMs: number; }

function readClockMark(): ClockMark {
  try {
    const raw = (globalThis as any).localStorage?.getItem(CLOCK_MARK_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p.lastSeenAt === 'number') {
        return { lastSeenAt: p.lastSeenAt, consumedDays: p.consumedDays || 0, rollbackMs: p.rollbackMs || 0 };
      }
    }
  } catch { /* علامة تالفة = نبدأ من جديد */ }
  return { lastSeenAt: 0, consumedDays: 0, rollbackMs: 0 };
}

export function getClockMark(): ClockMark { return readClockMark(); }

function writeClockMark(m: ClockMark) {
  try { (globalThis as any).localStorage?.setItem(CLOCK_MARK_KEY, JSON.stringify(m)); } catch { /* مساحة ممتلئة */ }
}

/** يسجّل الوقت الحالي وأقصى استهلاك ويرجّع العلامة المحدَّثة. */
export function noteClockObservation(trialStartMs: number, now: number = Date.now()): ClockMark {
  const prev = readClockMark();
  // ساعة مستقبلية غلط (+60 يوم) ثم تصحيحها كانت تقفل التجربة فورًا:
  // علامة أبعد من يوم فوق دلوقتي وبلا أرضية موثوقة تسندها تُسحب ليوم
  // واحد (نفس سقف الأنكور PH-14)، فالترجيع المحسوب ≤ يوم لا 60.
  const trustedFloor = Number((globalThis as any).localStorage?.getItem('agri-trusted-time-floor')) || 0;
  const prevSeen = prev.lastSeenAt > now + DAY_MS && trustedFloor < prev.lastSeenAt
    ? now + DAY_MS : prev.lastSeenAt;
  const rolledBack = prevSeen > 0 && now + CLOCK_TOLERANCE_MS < prevSeen;
  const rollbackMs = rolledBack ? Math.max(Math.min(prev.rollbackMs, DAY_MS), prevSeen - now) : Math.min(prev.rollbackMs, DAY_MS);
  const effectiveNow = Math.max(now, prevSeen);
  const daysFromClock = Math.floor((effectiveNow - trialStartMs) / DAY_MS);
  const consumedDays = Math.max(prev.consumedDays, daysFromClock, Math.floor(rollbackMs / DAY_MS));
  const next: ClockMark = { lastSeenAt: effectiveNow, consumedDays, rollbackMs };
  if (next.lastSeenAt !== prev.lastSeenAt || next.consumedDays !== prev.consumedDays) writeClockMark(next);
  return next;
}

export function getTrialDaysLeft(): number {
  const data = memoryCache || loadData();
  if (data.license?.activated) {
    if (data.license.type === 'yearly' && data.license.expiresAt) {
      // U-017: الحكم على الساعة الرتيبة — ترجيع ساعة الجهاز ما بيحييش منتهياً
      const ms = new Date(data.license.expiresAt).getTime() - monotonicNowMs();
      if (ms <= 0) return 0; // منتهي
      return Math.max(1, Math.ceil(ms / (1000 * 60 * 60 * 24)));
    }
    return 999; // دائم
  }
  // D-13/D-14 (المراجع): بيانات قديمة بلا `trialPeriodDays` كانت بتاخد ١٠ —
  // وعميل `trialStart` بتاعه من ٤٠ يوم بيتقفل عليه البرنامج فوراً بعد التحديث.
  // القاعدة: الحقل الناقص = المدة الافتراضية **٣٠**، والحساب من `trialStart`.
  const TRIAL_PERIOD_DAYS = data.trialPeriodDays ?? 30;
  // AGP-189 (r59): البداية = الأقدم بين trialStart في الملف والأنكور (الملف قابل للتحرير)
  const recordedStart = new Date(data.trialStart || new Date().toISOString()).getTime();
  const anchorStart = trialAnchorStartMs();
  const start = anchorStart && anchorStart > 0 && anchorStart < recordedStart ? anchorStart : recordedStart;
  const mark = noteClockObservation(start);
  const left = TRIAL_PERIOD_DAYS - mark.consumedDays;
  return Math.max(0, left);
}

/**
 * U-16: موعد انتهاء الترخيص/التجربة بالمللي — نفس بداية التجربة
 * الفعلية (الأقدم بين الملف والأنكور) اللي getTrialDaysLeft بيحسب بيها،
 * فالتحذير قبل ساعة والقفل في الموعد ما يفترقوش عن الحكم نفسه.
 */
export function getLicenseExpiryMs(): number | null {
  const data = memoryCache || loadData();
  const recordedStart = new Date(data.trialStart || new Date().toISOString()).getTime();
  const anchorStart = trialAnchorStartMs();
  const start = anchorStart && anchorStart > 0 && anchorStart < recordedStart ? anchorStart : recordedStart;
  return licenseExpiryMs({
    license: data.license, trialStart: data.trialStart,
    trialPeriodDays: data.trialPeriodDays, trialStartMs: start
  });
}

export function isLicenseValid(): boolean {
  const data = memoryCache || loadData();
  if (data.license?.activated) {
    if (data.license.type === 'yearly' && data.license.expiresAt) {
      return new Date(data.license.expiresAt).getTime() > monotonicNowMs();
    }
    // permanent أو نوع غير سنوي
    return true;
  }
  return getTrialDaysLeft() > 0;
}

export function getStorageMode(): 'sqlite' | 'capacitor-sqlite' | 'localStorage' {
  if (isElectron()) return 'sqlite';
  if (isCapacitorNative()) return 'capacitor-sqlite';
  return 'localStorage';
}
