import type {
  Customer, Representative, Product, Invoice, Collection, Return,
  StockReceipt, Payment, StockMovement, RepresentativeReturn,
  CompanySettings, LicenseInfo, AuditLog, InventoryLayer, OpeningStockDoc, Expense
} from '../types';
import { decideSave, SAVE_REFUSED_MESSAGE } from '../lib/saveBaseline';
import { generateId, normalizeDateStr } from '../lib/utils';
import { migrateLegacyPaidField, invoicePaidTotal, invoiceRemaining, legacyPaidOnInvoice, invoiceOverpaid } from '../lib/invoicePayments';
import { migrateLegacyReceiptPayments } from '../lib/receiptPayments';
import { isCapacitorNative, loadFromCapacitor, saveToCapacitor, markCapacitorBaselineUnknown, isKeystoreDecryptError, KEYSTORE_DECRYPT_FAILED_MESSAGE, newWriteToken, getSessionBaseline as getCapacitorBaseline, getSessionBaselineToken as getCapacitorBaselineToken } from './capacitorDb';
import { getMobileDeviceId, rememberLicenseWitness } from '../lib/mobileDeviceId';
import { withIntegrity, verifyIntegrity, canonicalJson } from '../lib/dataIntegrity';
import { linkLegacyRows, type LegacyLinkReport } from '../lib/legacyLink';
import { verifyMobileLicenseCode, readTransferLedgerCounts, mergeTransferLedgerCounts } from '../lib/mobileLicense';
import { mergeUsedTransferTokens, mergeTransferredOut, readUsedTransferTokenHashes, readTransferredOut } from '../lib/licenseTransfer';
// AGP-189 (r59): أنكور بداية التجربة — مصدر تاني أقدم من trialStart في الملف
import { trialAnchorStartMs, hydrateTrialAnchor, readTrialAnchor, mergeTrialAnchor, monotonicNowMs } from '../lib/trialAnchor';
import { validateImportData, describeImportProblems, normalizeImportAmounts, type ImportProblem } from './importValidation';
import { scrubInternalBackupJson, isEncryptedEnvelope, decryptTextAtRest, protectInternalBackupJson, unprotectInternalBackupJson, scrubCorruptRawText } from '../lib/atRestCrypto';
import { mergeLockAttempts } from '../lib/appLock';
import { sanitizeLogoSource } from '../lib/imageSources';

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
 * U-016/U-079: مرآة localStorage على الهاتف بلا أسرار (كود التفعيل/تجزئات
 * القفل والأرباح/كود الدعوة) — النسخة الكاملة المشفّرة في قاعدة SQLite هي
 * الأصل، والمرآة للفتح السريع والإنقاذ. على الويب/سطح المكتب المرآة ممكن
 * تكون النسخة الوحيدة فبتفضل كاملة. حالة التفعيل بتفضل في المرآة فالفتح
 * ما يقفلش، والأسرار بترجع من القاعدة مع التحميل غير المتزامن.
 * حد موثّق (إعادة مراجعة B): بيانات المحل نفسها صريحة في مرآة الهاتف
 * (بلا أسرار) داخل تخزين التطبيق الخاص — هي مسار الفتح المتزامن والإنقاذ
 * عند فشل القاعدة/فقد مفتاح Keystore، وتشفيرها بمفتاح الجهاز كان هيقفل
 * طريق الإنقاذ ده. النسخ الداخلية (قبل استيراد/مسح/تحديث/recovery/يومية)
 * مجرّدة+مشفّرة؛ المرآة وحدها الصريحة، وقبولها قرار مالك موثّق هنا.
 */
function mirrorJson(data: unknown): string {
  const json = JSON.stringify(data);
  return isCapacitorNative() ? scrubInternalBackupJson(json) : json;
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
  return sealForNewWrite(syncInvoiceRemaining(out)) as AppData;
}

/** نسخة الفائز عند التحميل: مخطط معلَّم + ختم معاد، بلا تقديم وقت/إصدار */
function finalizeWinner(data: AppData): AppData {
  noteNewerSchema(data);
  return sealIfWasSealed({ ...(data as any), schemaVersion: preservedSchemaVersion(data) }) as AppData;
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
      if (k && k.startsWith(CORRUPT_RESCUE_PREFIX)) keys.push(k);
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
      const kind = auxBackupKind(k);
      if (!kind) continue;
      out.push({
        key: k, kind, at: auxBackupAt(k, kind),
        bytes: String(localStorage.getItem(k) || '').length
      });
    }
  } catch { /* تخزين مقفول */ }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : (a.key < b.key ? 1 : -1)));
}

/** تقليم نسخ الاسترجاع/الإنقاذ/ما قبل التحديث: عدد ثم حجم، الأقدم أولاً */
export function pruneAuxiliaryBackups(keepKey?: string): string[] {
  const removed: string[] = [];
  const drop = (key: string) => {
    try { localStorage.removeItem(key); removed.push(key); } catch { /* ignore */ }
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
      let contentChanged = schemaMigrated;
      try {
        contentChanged = contentChanged
          || canonicalJson(parsed) !== canonicalJson(memoryCache);
      } catch { /* مقارنة فاشلة: نكتب احتياطاً لو فيه ترحيل */ }
      // B1/M-037: صفوف محجورة لسه بلا إقرار — القرص ما يتكتبش فوقه تلقائياً
      if (contentChanged && !quarantinePendingAck) {
        memoryCache = sealIfWasSealed(memoryCache);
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
      setSessionBaselineExact(memoryCache);
      return memoryCache;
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
    if (isCapacitorNative()) await saveToCapacitor(JSON.stringify(memoryCache));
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
  return (d.customers?.length || 0) + (d.products?.length || 0) + (d.invoices?.length || 0)
    + (d.representatives?.length || 0) + (d.stockReceipts?.length || 0) + (d.collections?.length || 0)
    + (d.openingStockDocs?.length || 0) + ((d as any).expenses?.length || 0)
    + (d.returns?.length || 0) + (d.payments?.length || 0)
    + (d.representativeReturns?.length || 0);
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
  invoices: number; returns: number; collections: number;
  stockReceipts: number; representativeReturns: number; openingStockDocs: number;
  /** الصفوف اللي اتطبَّعت فعلاً — بتراجع من صاحب المحل (مفيش تخمين صامت) */
  normalized: Array<{ label: string; from: string; to: string }>;
  /** صفوف مخزَّنة بتاريخ مستحيل (شهر ١٣، يوم ٤٥، نص) — مينفعش تتصلّح أوتوماتيك، فبتتبلّغ */
  invalid: Array<{ label: string; date: string }>;
}
let lastDateMigration: DateMigrationReport | null = null;
export function getLastDateMigrationReport(): DateMigrationReport | null { return lastDateMigration; }

const DATE_SECTION_LABEL: Record<string, string> = {
  invoices: 'فاتورة', returns: 'مرتجع', collections: 'تحصيل',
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
    return next === r ? r : { ...next, notes };
  });
  lastCancelledReturnMigration = rep;
  if (rep.cancelled || rep.cashTags) devInfo('[cancelled-return-migration]', rep);
  return { ...d, returns } as AppData;
}

function normalizeLegacyDates(d: AppData): AppData {
  const rep: DateMigrationReport = {
    invoices: 0, returns: 0, collections: 0, stockReceipts: 0, representativeReturns: 0, openingStockDocs: 0,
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
  'openingStockDocs', 'inventoryLayers', 'auditLogs', 'expenses'] as const;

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
  d = quarantineInvalidRows(d);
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
    returns: section('returns'),
    stockReceipts: section('stockReceipts'),
    payments: section('payments'),
    auditLogs: section('auditLogs'),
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
  const out = sanitizeLoadedData(syncInvoiceRemaining(migrateLegacyReceiptPayments(migrateLegacyPaidField(normalizeLegacyDates(migrateCancelledReturnNotes(merged))))));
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
    data.license = { activated: false, type: 'trial', machineId: lic.machineId || '' };
    return data;
  }
  try {
    // بنتحقق بهوية الجهاز الحالية المثبَّتة، مش بالمعرّف المحفوظ جوه الملف —
    // وإلا تحديث أو عتاد متغيّر يخلّي كوداً صالحاً يترفض
    const deviceId = await currentDeviceId(lic.machineId || '');
    const res = await verify(lic.licenseCode, deviceId);
    if (!res.valid) {
      // نحتفظ بالكود المخزَّن (للتشخيص) لكن لا نثق به، ونحفظ سبب الرفض
      lastLicenseWarning = res.message;
      data.license = { activated: false, type: 'trial', machineId: deviceId, licenseCode: lic.licenseCode };
      return data;
    }
    lastLicenseWarning = null;
    data.license = {
      ...lic,
      activated: true,
      type: res.type || lic.type,
      expiresAt: res.expiresAt,
      licenseCode: lic.licenseCode
    };
  } catch {
    // PH-35: فشل قراءة/تحقق (ملف تالف، صلاحيات، قراءة فاشلة) مش ترخيص غير صالح.
    // قبل كده كان بيحوّل الحالة لتجربة ويمسح الكود المحفوظ، فيصحى محل دافع
    // نسخة تجريبية بسبب خطأ عابر — والحالة المتدهورة دي كانت بتتحفظ.
    // دلوقتي: الكود وآخر حالة موثوقة بيفضلوا، والمستخدم بيشوف رسالة إعادة محاولة.
    lastLicenseWarning = 'تعذّر التحقق من الترخيص دلوقتي (فشل قراءة). الترخيص المحفوظ ما اتغيّرش — أعد فتح البرنامج، ولو الرسالة فضلت ابعت الرسالة دي للدعم.';
    data.license = { ...lic, licenseCode: lic.licenseCode };
  }
  return data;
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
function sameContentIgnoringSecrets(a: AppData, b: AppData): boolean {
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
function mergeSecretsFromDatabase(winner: AppData, dbData: AppData): void {
  const w: any = winner.settings || {};
  const d: any = dbData.settings || {};
  for (const k of ['appLockPinHash', 'profitPassword', 'inviteCode']) {
    if (!w[k] && d[k]) w[k] = d[k];
  }
  winner.settings = w;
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
  const local = loadData();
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
        const sqliteData = normalizeData(res.data);
        // E975: شاهد الهوية من بيانات القاعدة الكاملة في الذاكرة، مش المرآة
        rememberLicenseWitness(sqliteData.license);
        clearStorageRescue();
        // قاعدة البيانات فاضية والنسخة المحلية فيها بيانات → المحلية هي الأحدث
        if (countRecords(sqliteData) === 0 && countRecords(local) > 0) {
          seedWitnessFromLoaded(local);
          memoryCache = finalizeWinner(await enforceLicenseIntegrity(local));
          try { await (window as any).electronAPI.dbSave(withDeviceStateForDesktop(memoryCache), { baselineSavedAt: sessionBaselineSavedAt }); } catch { /* المرآة هي الأصل هنا */ }
          try { localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache)); } catch { /* quota */ }
          setSessionBaselineExact(memoryCache);
          externalChangeNotice = null;
          return memoryCache;
        }
        // مقارنة وقت الحفظ/الإصدار: الأحدث يفوز، والخاسر يُحفظ في نسخة
        // استرجاع لا يُمحى — بما فيه التعادل بمحتوى مختلف (U-009).
        if (compareDataVersion(local, sqliteData) > 0) {
          await keepRecoveryCopy('sqlite', sqliteData);
          const lic = preferredLicense(sqliteData, local);
          if (lic) local.license = lic;
          mergeSecretsFromDatabase(local, sqliteData);
          seedWitnessFromLoaded(local);
          memoryCache = finalizeWinner(await enforceLicenseIntegrity(local));
          try { await (window as any).electronAPI.dbSave(withDeviceStateForDesktop(memoryCache), { baselineSavedAt: sessionBaselineSavedAt }); } catch { /* المرآة هي الأصل هنا */ }
          try { localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache)); } catch { /* quota */ }
          setSessionBaselineExact(memoryCache);
          externalChangeNotice = null;
          return memoryCache;
        }
        if (countRecords(local) > 0 && !sameContentIgnoringSecrets(local, sqliteData)) {
          await keepRecoveryCopy('local', local);
        }
        const lic = preferredLicense(local, sqliteData);
        if (lic) sqliteData.license = lic;
        seedWitnessFromLoaded(sqliteData);
        memoryCache = finalizeWinner(await enforceLicenseIntegrity(sqliteData));
        try { localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache)); } catch { /* quota */ }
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
        let nativeCorrupt = false;
        try { parseStoredJson(raw); } catch { nativeCorrupt = true; }
        if (nativeCorrupt) {
          nativeRescued = true;
          throw new Error('corrupt-capacitor-payload');
        }
        // PH-12: ونفس الفحص على مسار الهاتف (Capacitor)
        try { noteIntegrityIfTampered(JSON.parse(raw)); } catch { /* ملف تالف: مسار التحميل بيتعامل معاه */ }
        const parsed = normalizeData(JSON.parse(raw));
        // E975 (عيب ١): شاهد ترحيل الهوية من قاعدة الهاتف المفكوكة في
        // الذاكرة قبل أي فحص هوية/ترخيص — المرآة المجرّدة مش مصدره.
        rememberLicenseWitness(parsed.license);
        clearStorageRescue();
        if (countRecords(parsed) === 0 && countRecords(local) > 0) {
          seedWitnessFromLoaded(local);
          memoryCache = finalizeWinner(await enforceLicenseIntegrity(local));
          try { await saveToCapacitor(JSON.stringify(memoryCache)); } catch { /* المرآة هي الأصل هنا */ }
          try { localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache)); } catch { /* quota */ }
          setSessionBaselineExact(memoryCache);
          externalChangeNotice = null;
          return memoryCache;
        }
        if (compareDataVersion(local, parsed) > 0) {
          await keepRecoveryCopy('sqlite', parsed);
          const lic = preferredLicense(parsed, local);
          if (lic) local.license = lic;
          mergeSecretsFromDatabase(local, parsed);
          seedWitnessFromLoaded(local);
          memoryCache = finalizeWinner(await enforceLicenseIntegrity(local));
          try { await saveToCapacitor(JSON.stringify(memoryCache)); } catch { /* المرآة هي الأصل هنا */ }
          try { localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache)); } catch { /* quota */ }
          setSessionBaselineExact(memoryCache);
          externalChangeNotice = null;
          return memoryCache;
        }
        if (countRecords(local) > 0 && !sameContentIgnoringSecrets(local, parsed)) {
          await keepRecoveryCopy('local', local);
        }
        const lic = preferredLicense(local, parsed);
        if (lic) parsed.license = lic;
        seedWitnessFromLoaded(parsed);
        memoryCache = finalizeWinner(await enforceLicenseIntegrity(parsed));
        try { localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache)); } catch { /* quota */ }
        setSessionBaselineExact(memoryCache);
        externalChangeNotice = null;
        return memoryCache;
      } else if (countRecords(local) > 0) {
        clearStorageRescue();
        // أول تشغيل: توجد بيانات محلية (نادر) لكن لا شيء في قاعدة بيانات
        // الهاتف بعد — ننقلها إليها الآن حتى لا تُفقَد
        seedWitnessFromLoaded(local);
        memoryCache = finalizeWinner(await enforceLicenseIntegrity(local));
        try { await saveToCapacitor(JSON.stringify(memoryCache)); } catch { /* المرآة هي الأصل هنا */ }
        try { localStorage.setItem(STORAGE_KEY, mirrorJson(memoryCache)); } catch { /* quota */ }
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
    await saveToCapacitor(JSON.stringify(memoryCache), { allowStaleWrite });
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
  for (const inv of invoices) {
    if (!inv || !inv.id) continue;
    // R25: مصدر واحد للحساب — `invoiceRemaining` (مدفوع من التحصيلات + مرتجعات
    // سارية). قبل كده كان الحساب مكرّر هنا، والدالة كانت ميتة وبتحسب بلا مرتجعات.
    inv.remaining = Math.round(
      invoiceRemaining(inv as any, (data as any).collections, (data as any).returns) * 100
    ) / 100;
    // M-022: overpaidGap مرآة توافق بس — بيتحسب من المصدر الواحد قبل كل
    // كتابة/تصدير، فمرتجع بعد سداد كامل يظهر في الملف زي الشاشة.
    const gap = invoiceOverpaid(inv as any, (data as any).collections, (data as any).returns);
    if (gap > 0.005) (inv as any).overpaidGap = gap; else delete (inv as any).overpaidGap;
    // AGP-102 (P-050 / U-053): `paid` مايفضلش رقمًا مضلّلًا في أي كتابة أو تصدير.
    // المرآة الموثقة/المرحّلة بتتصفّر، لكن مبلغ قديم مستقل لسه ما اترحّلش
    // مايتمسحش بصمت (كان بيضيع) — بيبقى لحد ما migrateLegacyPaidField
    // يحوّله صف تحصيل، وremaining بيحسبه في الحالتين.
    if (Number((inv as any).paid) !== 0
      && legacyPaidOnInvoice(inv as any, (data as any).collections) <= 0.005) {
      (inv as any).paid = 0;
    }
  }
  return data;
}

/** D-12: أعلى رقم إصدار اتعمل في **الجلسة دي** (آخر كتابة ناجحة). */
export function getCurrentRevision(): number {
  const fromCache = Number((memoryCache as any)?.revision) || 0;
  return Math.max(fromCache, Number(sessionBaselineRevision) || 0);
}

export function saveData(data: AppData, options?: { allowEmpty?: boolean; allowTamperedWrite?: boolean; allowStaleWrite?: boolean; requireLocalMirror?: boolean }): boolean {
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
  // B1/M-052: الحمولة بتتنسخ قبل أي ختم — كائن المتصل ما يتلمسش
  // (savedAt/revision/token) قبل نجاح الكتابة، وmemoryCache/الأساس ما
  // بيتحركوش على كتابة فاشلة. بعد النجاح بس بنرجّع الختم للمتصل عشان
  // عقود المتجر (revision الحالي) تفضل زي ما هي.
  let payload: any;
  try {
    payload = typeof (globalThis as any).structuredClone === 'function'
      ? (globalThis as any).structuredClone(data)
      : JSON.parse(JSON.stringify(data));
  } catch {
    try { payload = JSON.parse(JSON.stringify(data)); }
    catch { payload = { ...(data as any) }; }
  }
  syncInvoiceRemaining(payload);
  // E998: سطر تدقيق اتكتب بعد آخر حفظة (addAudit بيحفظ لوحده) كان بيتمسح
  // بالحفظة اللي بعدها لو المتصل شايل auditLogs أقدم من الكاش — مقاس:
  // فاتورة فوق المخزون سطر إنشائها ضاع وبقي سطر النقص بس. الاتحاد بالمعرّف
  // بيحفظ سطور الكاش، ما عدا الاستيراد/المسح المتعمدين (استبدال مقصود).
  if (!options?.allowStaleWrite && !options?.allowEmpty
      && Array.isArray(memoryCache?.auditLogs) && memoryCache.auditLogs.length) {
    const seen = new Set<string>();
    const union: any[] = [];
    for (const row of [...memoryCache.auditLogs, ...(Array.isArray(payload.auditLogs) ? payload.auditLogs : [])]) {
      const id = String(row?.id || '');
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      union.push(row);
    }
    payload.auditLogs = union;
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
        await saveToCapacitor(JSON.stringify(sealed), options);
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
        await saveToCapacitor(JSON.stringify(toWrite), options);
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
  entries: any[], droppedFloor = 0, droppedThroughFloor?: string | null
): AuditArchiveState {
  const prev = readAuditArchiveState();
  const sorted = sortAuditNewestFirst(entries.filter(e => e && typeof e === 'object'));
  const kept = sorted.slice(0, AUDIT_ARCHIVE_CAP);
  const droppedNow = sorted.slice(AUDIT_ARCHIVE_CAP);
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
  const data = loadData();
  if (!Array.isArray(data.auditLogs)) data.auditLogs = [];
  data.auditLogs.unshift({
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
  });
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
}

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
export function collectDeviceState(): ExportDeviceState {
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
  // E999/M-049: أرشيف قديم فوق السقف (قبل الحد) بيتقلّم عند أول تصدير —
  // القرص والملف الاتنين محدوّدين، والقص بعدّاده. لو الكتابة فشلت
  // (حصة) الملف لسه شايل المحدوّد + العدّاد، فالفقد مش صامت.
  let auditState = readAuditArchiveState();
  if (auditState.entries.length > AUDIT_ARCHIVE_CAP) {
    try {
      auditState = writeAuditArchiveBounded(auditState.entries);
    } catch {
      const sorted = sortAuditNewestFirst(auditState.entries);
      auditState = {
        entries: sorted.slice(0, AUDIT_ARCHIVE_CAP),
        droppedCount: auditState.droppedCount + (sorted.length - AUDIT_ARCHIVE_CAP),
        droppedThrough: String(sorted[AUDIT_ARCHIVE_CAP]?.timestamp || '') || auditState.droppedThrough,
        lastDroppedAt: auditState.lastDroppedAt
      };
    }
  }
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
  return ds;
}

/**
 * تطبيق حالة جهاز مستوردة — بعد نجاح حفظ البيانات بس.
 * قواعد الدمج اللي ماينفعش الاستيراد يكسرها:
 *  - علامة الساعة وأنکّور التجربة وعدّاد النقلات ومحاولات القفل وأعلى
 *    إصدار تحديث: **الأشد/الأكبر بس** (مفيش تصفير ولا ترجيع بالاستيراد).
 *  - الباقي (وضع ليلي/سجل أخطاء/كود دعوة محلي) بيترجع زي ما في الملف.
 */
export async function applyDeviceState(ds: any): Promise<void> {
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
  if (Array.isArray(ds.errorLog)) setRaw('agri-plus-error-log', JSON.stringify(ds.errorLog.slice(0, 200)));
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
        typeof ds.auditArchiveDroppedThrough === 'string' ? ds.auditArchiveDroppedThrough : null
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
}

/** نسخة كاملة مختومة ببصمة على محتواها الكامل (P-001: الختم على اللي بيتصدّر فعلاً) */
export function buildCompleteBackup(data: AppData, deviceState?: ExportDeviceState): AppData {
  const copy: any = syncInvoiceRemaining(JSON.parse(JSON.stringify(data)));
  copy.deviceState = deviceState ?? collectDeviceState();
  delete copy.integrityHash;
  return withIntegrity(copy) as AppData;
}

/** نفس النسخة الكاملة، بس عدّاد النقلات وأنکّور التجربة من ملفات Documents كمان (مش الكاش بس) */
export async function buildCompleteBackupAsync(data: AppData): Promise<AppData> {
  const ds = collectDeviceState();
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
  return JSON.stringify(buildCompleteBackup(loadData()), null, 2);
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
          return JSON.stringify(await buildCompleteBackupAsync(parsed), null, 2);
        }
      } catch { /* تفريغ غير مقروء: يرجع زي ما هو والاستيراد هيرفضه برسالة */ }
      return res.data;
    }
  }
  return JSON.stringify(await buildCompleteBackupAsync(loadData()), null, 2);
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
  // AGP-088: النسخ بتتقرا للاسترجاع — نفس المخزن اللي بتتكتب فيه
  getItem: (key: string) => localStorage.getItem(key),
  writeFile: async (filePath: string, data: string) => {
    const api = (window as any).electronAPI;
    return api.writeFile(filePath, data);
  }
};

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
  const fixC = (rows: any[] | undefined) => {
    for (const row of rows || []) {
      if (!row) continue;
      const next = pick(customers, row.customerId, row.customerName);
      if (next && next !== row.customerId) { row.customerId = next; fixedCustomers += 1; }
    }
  };
  const fixR = (rows: any[] | undefined) => {
    for (const row of rows || []) {
      if (!row) continue;
      const next = pick(reps, row.representativeId, row.representativeName);
      if (next && next !== row.representativeId) { row.representativeId = next; fixedReps += 1; }
    }
  };
  fixC(data.invoices); fixC(data.returns); fixC(data.collections);
  fixR(data.stockReceipts); fixR(data.representativeReturns); fixR(data.payments);
  return { fixedCustomers, fixedReps };
}

function safetyBackupKeys(kind: 'pre-import' | 'pre-wipe'): string[] {
  const prefix = `agri-plus-${kind}-`;
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefix) && k !== `${prefix}latest`) keys.push(k);
  }
  keys.sort();
  return keys;
}

function safetyBackupBudget(): number {
  return isCapacitorNative() ? SAFETY_BACKUP_BUDGET_BYTES_MOBILE : SAFETY_BACKUP_BUDGET_BYTES;
}

export function pruneSafetyBackups(kind: 'pre-import' | 'pre-wipe'): string[] {
  const keys = safetyBackupKeys(kind);
  const removed: string[] = [];
  const drop = (k: string) => { safetyBackupIo.removeItem(k); removed.push(k); };
  // سقف العدد
  for (let i = 0; i < keys.length - MAX_SAFETY_BACKUPS; i++) drop(keys[i]);
  // سقف الحجم: الأقدم الأول لحد ما الإجمالي يدخل في الميزانية (ومايتشالش آخر نسخة)
  const left = safetyBackupKeys(kind);
  let total = left.reduce((sum, k) => sum + String(safetyBackupIo.getItem(k) || '').length, 0);
  const budget = safetyBackupBudget();
  // B1/M-051: الباقي الفعلي بيتتبع هنا — removed بيشمل محذوف سقف العدد
  // فطرحه من left كان بيوقف تقليم الحجم بدري فوق الميزانية.
  let remaining = left.length;
  for (const k of left) {
    if (total <= budget || remaining <= 1) break;
    total -= String(safetyBackupIo.getItem(k) || '').length;
    drop(k);
    remaining -= 1;
  }
  return removed;
}

/** AGP-088: قايمة نسخ الأمان الموجودة على الجهاز (للاسترجاع) */
export function listSafetyBackups(): SafetyBackupInfo[] {
  const out: SafetyBackupInfo[] = [];
  for (const kind of ['pre-import', 'pre-wipe'] as const) {
    for (const key of safetyBackupKeys(kind)) {
      const raw = String(safetyBackupIo.getItem(key) || '');
      const stamp = key.slice(`agri-plus-${kind}-`.length).replace(/-/g, (m, i) => m);
      // الاسم ISO بطوابع مفصولة بشرطة ⇒ نرجّعه لصيغة تاريخ مقروءة
      const iso = key.slice(`agri-plus-${kind}-`.length)
        .replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, '$1-$2-$3T$4:$5:$6.$7Z');
      out.push({ key, kind, at: iso, bytes: raw.length });
      void stamp;
    }
  }
  return out.sort((a, b) => (a.key < b.key ? 1 : -1));
}

/**
 * AGP-088: استرجاع نسخة أمان. بتمر على **نفس** مسار الاستيراد (بفحوصاته
 * وقواعد الرفض)، فمفيش مسار كتابة تاني بيتخطى الحراس.
 */
export async function restoreSafetyBackup(key: string): Promise<{ success: boolean; message: string; summary?: any }> {
  // U-039: نسخ الاسترجاع/الإنقاذ/ما قبل التحديث ليها طريق استرجاع من هنا
  // كمان، على نفس مسار الاستيراد بفحوصاته. مؤشرات `latest` مش نسخ.
  const isSafety = /^agri-plus-(pre-import|pre-wipe)-/.test(key)
    && !key.endsWith('-latest');
  const isAux = auxBackupKind(key) !== null;
  if (!isSafety && !isAux) {
    return { success: false, message: 'النسخة المطلوبة مش من نسخ الأمان' };
  }
  const stored = safetyBackupIo.getItem(key);
  if (!stored) return { success: false, message: 'النسخة دي مش موجودة على الجهاز' };
  // E975 (عيب ٥): نسخ recovery/corrupt محمية (مجرّدة+مشفّرة) — فكّها
  // على نفس الجهاز الأول؛ نسخة قديمة صريحة بتعدّي، ومشفّرة بمفتاح ضاع
  // بتترفض برسالة صريحة توجّه للتصدير الشامل.
  const raw = await unprotectInternalBackupJson(stored);
  if (raw == null) {
    return { success: false, message: 'النسخة دي مشفّرة بمفتاح جهاز ضاع ومش بتتفك هنا — استورد ملف التصدير الشامل اليدوي بدلها.' };
  }
  // نسخة إنقاذ تالفة أصلاً: الاستيراد هيرفضها بفحوصاته ورسالته — مفيش
  // مسار جانبي بيكتب خام تالف فوق البيانات.
  return importFromJSON(raw, { acknowledgeMissing: true });
}

export async function writeSafetyBackup(
  kind: 'pre-import' | 'pre-wipe',
  data: AppData
): Promise<{ ok: boolean; message?: string; key?: string }> {
  // U-079 + إعادة مراجعة B: نسخة الأمان الداخلية (قبل استيراد/قبل مسح)
  // محمية زي باقي النسخ الداخلية: مجرّدة الأسرار ومشفّرة بمفتاح Keystore
  // لو متاح (protectInternalBackupJson) — كانت على الهاتف مجرّدة بس وبيانات
  // المحل صريحة في localStorage. الاسترجاع بيفك بـunprotectInternalBackupJson
  // في restoreSafetyBackup (ونسخة قديمة صريحة بتعدّي)، والدمج عند الاستيراد
  // بيحفظ ترخيص/أقفال الجهاز الحالي لأن المجرّد ما فيهوش أسرار. التصدير
  // الشامل اليدوي بطلب المالك هو اللي بيحمل كود التفعيل، مش النسخ الداخلية.
  // بلا Keystore (سطح مكتب/ويب) الحماية تجريد بس — مفيش مفتاح جهاز هناك.
  const completeSnapshot = JSON.stringify(buildCompleteBackup(data), null, 2);
  const snapshot = await protectInternalBackupJson(completeSnapshot);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const key = `agri-plus-${kind}-${stamp}`;
  try {
    safetyBackupIo.setItem(key, snapshot);
    safetyBackupIo.setItem(`agri-plus-${kind}-latest`, key);
    pruneSafetyBackups(kind);
    // U-039: كل النسخ بتتنافس على حصة واحدة — تقليم المساعدة مع كل نسخة أمان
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
      const res = await safetyBackupIo.writeFile(`${dir}/agri-plus-${kind}-${stamp}.json`, snapshot);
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
  inventoryLayers: 'طبقات تكلفة المخزون', openingStockDocs: 'مستندات أول المدة',
  // R27 (D-05): القسمين دول كانوا بره العدّ، فملف من غيرهم كان بيتستورد
  // «بنجاح» ويمسحهم بصمت (مرتجعات المندوبين + سجل التعديلات).
  representativeReturns: 'مرتجعات المندوبين', auditLogs: 'سجل التعديلات',
  // B1/M-029: المصروفات كانت بره العدّ والمعاينة — ملف مصروفات بس يترفض فاضي
  expenses: 'مصروفات'
};

export interface ImportCounts {
  customers: number; products: number; invoices: number; representatives: number;
  collections: number; returns: number; stockReceipts: number; payments: number;
  stockMovements: number;
  // R10: الطبقات ومستندات أول المدة كانت بره العدّ، فنص التأكيد ماكانش بيذكرها
  // وقيمة المخزون تقع لصفر بعد استيراد ملف بلا طبقات من غير ما حد ينتبه.
  inventoryLayers: number; openingStockDocs: number;
  representativeReturns: number; auditLogs: number; expenses: number;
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
    expenses: d.expenses?.length || 0
  };
}

function totalCount(c: ImportCounts): number {
  return Object.values(c).reduce((s, n) => s + n, 0);
}

/** يقرأ الملف ويتحقق من شكله ويعرض أرقامه وأرقام البيانات الحالية قبل أي استبدال */
export function previewImportFromJSON(json: string): { success: boolean; message: string; incoming?: ImportCounts; current?: ImportCounts; problems?: ImportProblem[]; present?: string[]; hasLicenseCode?: boolean; hasDeviceState?: boolean } {
  try {
    const incoming = JSON.parse(json);
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return { success: false, message: 'ملف غير صالح' };
    }
    // B1/M-029: عملاء غائبون = يفضلوا زي ما هما؛ الحاضر الغلط مرفوض
    if (incoming.customers !== undefined && !Array.isArray(incoming.customers)) {
      return { success: false, message: 'ملف غير صالح: قائمة العملاء مش قائمة' };
    }
    const arrayFields = ['products', 'invoices', 'representatives', 'collections', 'returns',
      'stockReceipts', 'payments', 'stockMovements', 'inventoryLayers', 'representativeReturns', 'auditLogs',
      'expenses', 'openingStockDocs'];
    for (const f of arrayFields) {
      if (incoming[f] != null && !Array.isArray(incoming[f])) {
        return { success: false, message: `ملف غير صالح: الحقل ${f} ليس قائمة` };
      }
    }
    // E93: الشكل مش كفاية — البنود والأرقام جوّه الصفوف لازم تتحقق قبل أي كتابة.
    const problems = validateImportData(incoming);
    if (problems.length) {
      return { success: false, message: describeImportProblems(problems), problems };
    }
    const current = countImport(loadData());
    // E109: الأقسام اللي الملف **فيهاش** لازم تتعرف باسمها — الغياب مش صفر
    const present = Object.keys(countImport({})).filter(k => Array.isArray((incoming as any)[k]));
    return {
      success: true, message: '', incoming: countImport(incoming), current, present,
      // النسخة الشاملة بتحمل كود تفعيل — المعاينة لازم تقول كده قبل التأكيد
      hasLicenseCode: Boolean(String(incoming.license?.licenseCode || '').trim()),
      hasDeviceState: Boolean(incoming.deviceState && typeof incoming.deviceState === 'object')
    };
  } catch (e: any) {
    return { success: false, message: 'الملف مش ملف نسخة صالح (مش JSON مقروء). جرّب ملف التصدير اللي البرنامج بيعمله.' };
  }
}


/** نص التأكيد قبل الاستيراد: كل قسم بالاسم، الملف مقابل البيانات الحالية */
export function describeImportPreview(incoming: ImportCounts, current: ImportCounts, present?: string[]): string {
  const label = IMPORT_SECTION_LABELS as Record<keyof ImportCounts, string>;
  const keys = Object.keys(label) as Array<keyof ImportCounts>;
  // E109: قسم مش موجود في الملف مش معناه صفر — معناه إن اللي عندك هيتمسح.
  // قبل كده كان بيتشال من القائمة خالص، فالمستخدم يشوف تأكيد نضيف ويفقد قسم كامل.
  const lines = keys.map(k => {
    const inFile = present ? present.includes(k) : true;
    if (!inFile) {
      // AGP-087 (r53): النص كان بيقول «هيتمسح» والاستيراد **بيحتفظ** بالقسم
      // (D-05). المستخدم كان بيوافق على حذف مش بيحصل، أو يخاف يخسر بيانات مش
      // بتتخسر. النص بقى يقول الحقيقة: القسم هيفضل زي ما هو.
      return current[k] > 0
        ? `• ${label[k]}: غير موجود في الملف — هيفضل زي ما هو عندك (${current[k]})، مش هيتمسح`
        : `• ${label[k]}: غير موجود في الملف — ومفيش عندك حاجة منه، فمفيش حاجة تتأثر`;
    }
    return `• ${label[k]}: في الملف ${incoming[k]} — عندك حالياً ${current[k]}`;
  });
  const kept = present ? keys.filter(k => !present.includes(k) && current[k] > 0).length : 0;
  // B1/M-026/M-047: العنوان بيوصف اللي بيحصل فعلاً — الموجود بيستبدل،
  // والغائب بيفضل (D-05)، مش «استبدال بالكامل» الكاذب.
  return 'الأقسام الموجودة في الملف هتستبدل اللي عندك، والغائبة هتفضل زي ما هي:\n' + lines.join('\n') +
    (kept ? `\n\nℹ️ ${kept} قسم مش موجود في الملف — هيفضل زي ما هو عندك (مش هيتشال).` : '') +
    '\n\nهنأخذ نسخة احتياطية تلقائية قبل الاستيراد. هل تريد المتابعة؟';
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
  if (!incomingLicense || typeof incomingLicense !== 'object' || Array.isArray(incomingLicense)) {
    return { license: currentLicense, note: '' };
  }
  const code = String(incomingLicense.licenseCode || '').trim();
  // B1/M-027 + M-036: الاستيراد ما يلغيش تفعيل الجهاز الحالي أبداً —
  // لا بكود غير صالح، ولا بملف غير مفعَّل بلا كود، ولا بفشل تحقق.
  // الكود المستورد اللي ما اتفعّلش بيتحفظ معلّقاً للتفعيل الصريح من
  // الإعدادات (مسار النقل بعدّاده)، بلا تغيير machineId/انتهاء الحالي.
  if (!code) {
    if (incomingLicense.activated) {
      return { license: currentLicense, note: 'الملف بيقول «مفعَّل» بلا كود تفعيل، فترخيص الجهاز الحالي فضل زي ما هو (مفيش تفعيل بلا كود موقَّع).' };
    }
    // ملف غير مفعَّل بلا كود: ترخيص الجهاز يفضل زي ما هو (كان بيستبدله
    // فيلغي تفعيل محل دافع بمجرد استيراد نسخة تجريبية/مجرّدة)
    return {
      license: currentLicense,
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
        license: { ...currentLicense, pendingLicenseCode: code },
        note: pendingNote(res.message)
      };
    }
    return {
      license: {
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
        license: { ...currentLicense, pendingLicenseCode: code },
        note: pendingNote('تعذّر التحقق دلوقتي')
      };
    }
    return {
      license: {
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

export async function importFromJSON(json: string, options?: { allowEmpty?: boolean; acknowledgeMissing?: boolean }): Promise<{ success: boolean; message: string; summary?: any; backupKey?: string; needsAcknowledgement?: boolean }> {
  try {
    // U-016/U-079: النسخة اليومية الداخلية مشفّرة بمفتاح الجهاز — بتتفك هنا
    // على نفس الجهاز بس. على جهاز تاني الفك بيفشل برسالة صريحة، والإنقاذ
    // الحقيقي هو التصدير الشامل اليدوي.
    if (isEncryptedEnvelope(json.trim())) {
      const decrypted = await decryptTextAtRest(json.trim());
      if (!decrypted) {
        return { success: false, message: 'الملف ده نسخة داخلية مشفّرة بمفتاح جهاز تاني ومش بتتفك هنا. استخدم ملف التصدير الشامل اللي عملته من الإعدادات.' };
      }
      json = decrypted;
    }
    // U-009: الاستيراد أثناء تحميل القاعدة الأول ممكن يدهس/يتدهس — يستنى
    if (loadInFlight) {
      return { success: false, message: 'البرنامج لسه بيحمّل البيانات من قاعدة البيانات — استنى لحظة وجرّب الاستيراد تاني. لم يتم استبدال شيء.' };
    }
    const preview = previewImportFromJSON(json);
    if (!preview.success) return { success: false, message: preview.message };
    // E93: تحقق تاني وقت الاستيراد نفسه — لو حد نادى importFromJSON من غير المعاينة
    // الملف السيئ مايتكتبش. وبعدها الأرقام المكتوبة كنص بتتحوّل لأرقام قبل الحفظ.
    // E109: ملف ناقص أقسام وعند المستخدم بيانات فيها = تدمير صامت. مايتنفذش
    // غير بإقرار صريح، والرسالة بتسمّي كل قسم ونعدّه.
    const missing = missingSectionsWithData(preview.incoming!, preview.current!, preview.present || []);
    if (missing.length && !options?.acknowledgeMissing) {
      return {
        success: false,
        needsAcknowledgement: true,
        // R11: كانت بتطبع المفتاح الإنجليزي (inventoryLayers) — بنطبع الاسم العربي
        // AGP-087 (r57): النص كان بيقول «واللي عندك فيهم هيتمسح» — والاستيراد
        // **بيحتفظ** بالقسم زي ما هو (D-05). المقاس على r56: ملف ناقص «سجل
        // التعديلات» وعند المستخدم بيانات فيه ⇒ التحذير يقول هيتمسح وهو مش بيتمسح.
        // النص بقى يوصف السلوك الحقيقي، والإقرار بيتطلب برضه (عشان اللي مش قاصد).
        message: 'الملف مش بيحتوي على: ' + missing.map(k => IMPORT_SECTION_LABELS[k as string] || k).join('، ')
          + ' — الأقسام دي هتفضل زي ما هي عندك ومش هتتمسح. محتاج تأكيد إن ده مقصود قبل الاستيراد.'
      };
    }
    const incoming = normalizeImportAmounts(JSON.parse(json)) as AppData;
    // D-16 (قرار المالك): الملف اللي فيه بصمة ⇒ نتحقق منها ونرفض لو مش مطابقة.
    // ملف قديم بلا بصمة ⇒ يعدّي **بتحذير** (مش رفض).
    let unsignedWarning = false;
    {
      const state = verifyIntegrity(incoming as any);
      if (state === 'tampered') {
        return {
          success: false,
          message: 'الملف اتعدّل بعد ما اتصدّر — مش هيتستورد. لو الملف من نسخة أقدم، استخدم ملف .agpbackup.'
        };
      }
      if (state === 'unsigned') unsignedWarning = true;
    }
    const problems = validateImportData(incoming);
    if (problems.length) return { success: false, message: describeImportProblems(problems) };
    const counts = preview.incoming!;
    if (totalCount(counts) === 0 && !options?.allowEmpty) {
      return { success: false, message: 'الملف لا يحتوي أي بيانات (صفر عملاء وصفر فواتير). لم يتم استبدال شيء.' };
    }

    // نسخة من البيانات الحالية قبل الاستبدال — شرط لتنفيذ الاستيراد
    const backup = await writeSafetyBackup('pre-import', loadData());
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
      'openingStockDocs', 'inventoryLayers', 'auditLogs', 'expenses'
    ] as const;
    const keptSections: string[] = [];
    for (const key of IMPORT_SECTIONS) {
      if (!Array.isArray((incoming as any)[key])) {
        (normalizedIncoming as any)[key] = (current as any)[key] || [];
        keptSections.push(key);
      }
    }
    const resolvedLicense = await resolveImportedLicense((incoming as any).license, current);
    let sanitized: AppData = {
      ...normalizedIncoming,
      license: resolvedLicense.license,
      // بداية التجربة ومدتها **في الملف الشامل**، لكن تجربة الجهاز المستقبِل
      // ما بتتغيرش بالاستيراد في أي اتجاه (قاعدة قائمة زي عدّاد النقلات):
      // ملف قديم ما يقفلش جهازاً جديداً، وملف جديد ما يمدّدش تجربة قديمة.
      // الأنكور وعلامة الساعة بيندمجوا بالأشد في applyDeviceState.
      trialStart: current.trialStart,
      trialPeriodDays: current.trialPeriodDays,
      settings: {
        // AGP-087/U-038: ملف بلا settings أو ناقص حقول — الغايب بيتكمّل من
        // إعدادات الجهاز الحالي، والحاضر صراحةً في الملف يكسب ولو فارغاً.
        // الحاضر بيشمل كلمة مرور الأرباح وتجزئة قفل البرنامج والبصمة وكود
        // الدعوة (شمول المالك) — استيراد ملف حد تاني بيبدّل أقفالك لأقفاله.
        ...((current.settings || {}) as any),
        ...(Array.isArray((incoming as any).settings) || (incoming as any).settings == null
          ? {}
          : Object.fromEntries(Object.entries((incoming as any).settings)
            .filter(([, v]) => v !== undefined))),
        // E998: إعدادات الملف الخام كانت بتتخطى تطبيع الشعار — مصدر غير
        // مقبول يتشال، مش يفضل حي بعد الاستيراد
        logo: sanitizeLogoSource(
          (incoming as any).settings && !Array.isArray((incoming as any).settings)
            && (incoming as any).settings.logo !== undefined
            ? (incoming as any).settings.logo
            : current.settings?.logo) || undefined
      },
      savedAt: undefined
    };
    delete (sanitized as any).deviceState;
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
      if (mirrorNow && mirrorNow !== mirrorAfterImport) {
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
    await applyDeviceState(incomingDeviceState);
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
    try { importAppliedHandler?.(sanitized); } catch { /* لا يمنع نجاح الاستيراد */ }
    return {
      success: true,
      message: (unsignedWarning
        ? 'تم الاستيراد بنجاح — الملف بلا بصمة تحقق: اتأكد إنه من مصدرك.'
        : 'تم الاستيراد بنجاح')
        + (keptSections.length
          ? ` — أقسام مش موجودة في الملف سابت زي ما هي: ${keptSections.join('، ')}.`
          : '')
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
  // أقصى ترجيع (مش مجموع): لو الساعة فضلت ورا، النداء التالي ما يضاعفش العقوبة
  const rolledBack = prev.lastSeenAt > 0 && now + CLOCK_TOLERANCE_MS < prev.lastSeenAt;
  const rollbackMs = rolledBack ? Math.max(prev.rollbackMs, prev.lastSeenAt - now) : prev.rollbackMs;
  const effectiveNow = Math.max(now, prev.lastSeenAt);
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
