/**
 * قاعدة بيانات حقيقية لنسخة الهاتف — عبر Capacitor SQLite
 * ===========================================================
 * تُستخدم فقط عند تشغيل التطبيق كتطبيق أندرويد حقيقي. القرار التصميمي
 * المتعمَّد: بدل إعادة بناء نفس البنية العلائقية المعقّدة لقاعدة بيانات سطح
 * المكتب (15 جدولاً مترابطاً)، نخزّن البيانات كاملة كـ"صف واحد" في جدول
 * SQLite واحد بسيط يحتوي نص JSON — لأن كل منطق الفلترة والحسابات في التطبيق
 * يتم بالفعل داخل JavaScript، فلا حاجة فعلية لتطبيع العلائقي على الهاتف.
 */
import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { decideSave, SAVE_REFUSED_MESSAGE } from '../lib/saveBaseline';
import { encryptTextAtRest, readStoredText, isEncryptedEnvelope, noteEncryptionUnavailable, clearEncryptionWarning } from '../lib/atRestCrypto';
import { withIntegrity, isDeepFrozen } from '../lib/dataIntegrity';

/**
 * E975 (عيب ٢): فك blob القاعدة فشل (مفتاح Keystore ضاع/اتغيّر أو النص
 * معدَّل) — حالة إنقاذ صريحة مميزة عن أي فشل تحميل عام. الرسالة بتوجّه
 * لاستيراد التصدير الشامل اليدوي، والأساس بيبقى مجهولاً، وأي حفظ عادي
 * فوق القرص المشفّر ممنوع لحد استيراد/استرجاع متعمَّد (allowStaleWrite).
 */
export const KEYSTORE_DECRYPT_FAILED_CODE = 'keystore-decrypt-failed';
export const KEYSTORE_DECRYPT_FAILED_MESSAGE =
  'قاعدة بيانات الهاتف مشفّرة بمفتاح الجهاز ومش بتتفك (مفتاح Keystore ضاع أو اتغيّر). '
  + 'البيانات المشفّرة على القرص ما اتلمستش ومش هتتدهس بحفظ جديد. '
  + 'للإنقاذ: استورد آخر ملف تصدير شامل عملته من الإعدادات (الملف الكامل اللي فيه كود التفعيل) '
  + 'من شاشة الإنقاذ، أو استرجع نسخة أمان من على الجهاز لو موجودة.';
export class KeystoreDecryptError extends Error {
  code = KEYSTORE_DECRYPT_FAILED_CODE;
  constructor() { super(KEYSTORE_DECRYPT_FAILED_MESSAGE); this.name = 'KeystoreDecryptError'; }
}
export function isKeystoreDecryptError(e: any): boolean {
  return !!e && (e.code === KEYSTORE_DECRYPT_FAILED_CODE
    || String(e.message || '').includes('مش بتتفك'));
}

/** blob على القرص ما بيتفكش في الجلسة دي — الحفظ العادي ممنوع فوقه */
let undecryptableBlobOnDisk = false;
export function hasUndecryptableBlobOnDisk(): boolean { return undecryptableBlobOnDisk; }
/** للحراس/بعد استيراد ناجح بيكتب blob جديد بمفتاح حالي */
export function clearUndecryptableBlobFlag(): void { undecryptableBlobOnDisk = false; }

const DB_NAME = 'agriplus';
/**
 * U-042: رقم إصدار **جدول** SQLite (مش مخطط البيانات). الجدول صف واحد
 * (id/json_blob/updated_at) وشكله ما اتغيّرش، فالرقم ثابت ١ عن قصد:
 * رفع رقم إصدار البلجن بلا عبارات ترقية موثّقة على جهاز حقيقي ممكن يرفض
 * فتح قواعد موجودة عند العملاء. ترحيل شكل البيانات نفسه معلَّم بـ
 * `schemaVersion` جوّه الـJSON (storage.SCHEMA_VERSION)، وأي عمود ناقص في
 * الجدول بيتصلّح تحت بـPRAGMA + ALTER قبل أول قراءة/كتابة. رفع الرقم ده
 * محتاج تجربة ترقية على جهاز بقاعدة v1 موجودة أولاً.
 */
export const CAPACITOR_DB_VERSION = 1;
let sqliteConn: SQLiteConnection | null = null;
let dbConn: SQLiteDBConnection | null = null;
/** U-040: وعد فتح واحد مشترك — نداءات متزامنة ما تفتحش كذا اتصال */
let connectionPromise: Promise<SQLiteDBConnection> | null = null;
/**
 * R38: savedAt بتاع النسخة اللي الجلسة دي فتحتها (أو آخر كتابة ناجحة ليها).
 * ده اللي بنقارن بيه القرص — مش وقت الحفظ الجديد، اللي بيكون أحدث دايماً
 * فبيخلي الحماية ما تشتغلش أبداً (العيب اللي قاسه المراجع).
 */
let sessionBaselineSavedAt = 0;
/** الأساس جاي من كتابة ناجحة لينا ⇒ تحميل متأخر ما يرجّعوش لورا (U-009) */
let baselineFromSave = false;
/**
 * B1/M-038: توكن كتابة فريد لكل حفظة. savedAt بالمللي ثانية ما بيفرّقش
 * كاتبين في نفس المللي (الثاني كان بيدهس الأول بصمت) — الشرط الذري في
 * SQL بقى على التوكن: القرص لازم يكون توكن الأساس اللي فتحناه/آخر كتابة
 * لينا، وأي توكن تاني = كاتب تاني ⇒ رفض، مهما تطابق الوقت.
 */
let sessionBaselineToken = '';
/** E1035: آخر revision/token مكتوب أو محمّل — حمولة أقدم تُرفض */
let lastWrittenRevision = 0;
let lastWrittenToken = '';
export function getSessionBaselineToken(): string { return sessionBaselineToken; }
export function newWriteToken(): string {
  try {
    const c: any = (globalThis as any).crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  } catch { /* بديل تحت */ }
  return `w-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e12).toString(36)}`;
}
/** للاختبار/التشخيص: إيه الأساس الحالي */
export function getSessionBaseline(): number { return sessionBaselineSavedAt; }
/** للاختبار: تسجيل الأساس كأن الجلسة فتحت النسخة دي */
export function setSessionBaseline(savedAt: string | number | null | undefined, token?: string): void {
  sessionBaselineSavedAt = typeof savedAt === 'number'
    ? savedAt
    : (Date.parse(String(savedAt || '')) || 0);
  if (token !== undefined) sessionBaselineToken = String(token || '');
  baselineFromSave = false;
}
/**
 * U-009: تحميل القاعدة علّق/انتهت مهلته — الأساس بقى «مش معروف»، فأي كتابة
 * على قاعدة فيها نسخة تترفض (decideSave بلا أساس) بدل ما تدهس أحدث ما
 * شفناهوش. بيتصلّح بأول تحميل ناجح بعده.
 */
export function markCapacitorBaselineUnknown(): void {
  if (!baselineFromSave) { sessionBaselineSavedAt = 0; sessionBaselineToken = ''; }
}

/** نقطة حقن واحدة للاتصال — الحراس بتحاكي قرصاً مشفّراً/مفتاحاً ضائعاً */
export const capacitorDbIo = {
  getConnection: (): Promise<SQLiteDBConnection> => getConnection()
};

export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

async function openConnection(): Promise<SQLiteDBConnection> {
  if (!sqliteConn) sqliteConn = new SQLiteConnection(CapacitorSQLite);

  const consistency = (await sqliteConn.checkConnectionsConsistency()).result;
  const alreadyOpen = (await sqliteConn.isConnection(DB_NAME, false)).result;

  let conn: SQLiteDBConnection;
  if (alreadyOpen && consistency) {
    conn = await sqliteConn.retrieveConnection(DB_NAME, false);
  } else {
    // U-016: الاتصال نفسه بلا SQLCipher (ترحيل قاعدة عميل موجودة لتشفير
    // SQLCipher بلا تجربة جهاز مخاطرة فقد)، لكن الـblob اللي بيتحط فيه
    // مشفّر AES-GCM بمفتاح Keystore قبل ما يوصل هنا (saveToCapacitor) —
    // فملف القاعدة على القرص مش مقروء صريحاً. النص الصريح القديم بيتقرأ
    // ويترحّل مشفّراً مع أول حفظة.
    conn = await sqliteConn.createConnection(DB_NAME, false, 'no-encryption', CAPACITOR_DB_VERSION, false);
  }

  await conn.open();
  await conn.execute(`
    CREATE TABLE IF NOT EXISTS app_data (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      json_blob TEXT NOT NULL,
      updated_at TEXT,
      write_token TEXT
    );
  `);
  // Band B/U-08: حفظ تفاضلي بالأقسام — قسم اتغيّر بس هو اللي يتشفّر ويتكتب
  try {
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS app_sections (
        section TEXT PRIMARY KEY,
        json_blob TEXT NOT NULL,
        updated_at TEXT,
        write_token TEXT,
        section_hash TEXT
      );
    `);
  } catch { /* قاعدة قديمة/بلجن: المسار القديم صف واحد يفضل شغال */ }
  // U-042: جدول قديم ناقص عمود (شكل ما قبل updated_at مثلاً) بيتصلّح هنا
  // بدل ما كل قراءة/كتابة تقع على عمود مش موجود.
  try {
    const info = await conn.query('PRAGMA table_info(app_data);');
    const cols = new Set((info.values || []).map((r: any) => String(r.name || '')));
    if (cols.size && !cols.has('json_blob')) {
      await conn.execute('ALTER TABLE app_data ADD COLUMN json_blob TEXT;');
    }
    if (cols.size && !cols.has('updated_at')) {
      await conn.execute('ALTER TABLE app_data ADD COLUMN updated_at TEXT;');
    }
    // B1/M-038: عمود توكن الكتابة لجداول ما قبل التوكن
    if (cols.size && !cols.has('write_token')) {
      await conn.execute('ALTER TABLE app_data ADD COLUMN write_token TEXT;');
    }
  } catch { /* PRAGMA مش متاح: CREATE TABLE فوق هو الضمان الأساسي */ }
  return conn;
}

function getConnection(): Promise<SQLiteDBConnection> {
  if (dbConn) return Promise.resolve(dbConn);
  if (!connectionPromise) {
    connectionPromise = openConnection()
      .then((conn) => { dbConn = conn; return conn; })
      .catch((e) => {
        // فشل الفتح ما يسمّمش المحاولات الجاية — الوعد بيتصفّر للتجربة تاني
        connectionPromise = null;
        dbConn = null;
        throw e;
      });
  }
  return connectionPromise;
}

/**
 * Band B/U-08: حفظ تفاضلي بالأقسام.
 * كل قسم بيانات صف مستقل مشفّر بمفتاح الجهاز، وصف meta فيه باقي الحقول
 * (إعدادات/ترخيص/تجربة/ختم/توكن). الحفظة بتكتب الأقسام المتغيّرة بس
 * (بمقارنة بصمة سريعة) داخل معاملة واحدة وmeta آخر حاجة = نقطة الالتزام.
 * الصف القديم الواحد (app_data) لسه بيتقرأ للترحيل وبيفضل مرجع رجوع،
 * بس التحميل بيقدّم الأقسام لو meta موجودة.
 */
export const SECTION_KEYS = [
  'customers', 'representatives', 'products', 'invoices', 'collections',
  'returns', 'stockReceipts', 'representativeReturns', 'payments',
  'stockMovements', 'openingStockDocs', 'inventoryLayers', 'auditLogs', 'expenses',
  'customerSettlements', 'requestLedger'
] as const;
const META_SECTION = '__meta__';

export interface DifferentialSaveStats {
  changedSections: string[];
  totalSections: number;
  bytesWritten: number;
  /** بند 6: بايتات نصوص الأقسام اللي اتسلسلت فعلاً في الحفظة دي */
  serializedBytes: number;
  /** أقسام/كتل بصمتها من الكاش بالهوية بلا تسلسل */
  cachedSections: number;
}
let lastDifferentialStats: DifferentialSaveStats | null = null;
export function getLastDifferentialSaveStats(): DifferentialSaveStats | null {
  return lastDifferentialStats;
}

/** بصمة سريعة مزدوجة لكشف تغيّر قسم — مش بصمة أمان (دي في integrityHash) */
function sectionHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${text.length}:${h1.toString(16)}:${h2.toString(16)}`;
}

async function ensureSectionsTable(conn: any): Promise<boolean> {
  try {
    await conn.execute(`CREATE TABLE IF NOT EXISTS app_sections (
      section TEXT PRIMARY KEY, json_blob TEXT NOT NULL,
      updated_at TEXT, write_token TEXT, section_hash TEXT);`);
    return true;
  } catch { return false; }
}

async function readSectionRows(conn: any): Promise<any[] | null> {
  try {
    const res = await conn.query(
      'SELECT section, json_blob, updated_at, write_token, section_hash FROM app_sections;');
    return Array.isArray(res?.values) ? res.values : [];
  } catch { return null; }
}

/**
 * بند 6: بوابة الحفظ ومقارنة البصمات تحتاج البيانات الوصفية بس —
 * سحب json_blob لكل قسم في كل حفظة كان بيقرأ المحل كله من SQLite
 * عشان يكتب قسماً واحداً. التحميل وحده يقرأ النصوص.
 */
async function readSectionMetaRows(conn: any): Promise<any[] | null> {
  try {
    const res = await conn.query(
      'SELECT section, updated_at, write_token, section_hash FROM app_sections;');
    return Array.isArray(res?.values) ? res.values : [];
  } catch { return null; }
}

/**
 * بند 6: كاش بصمة كتلة/قسم بهوية صفوفه. الصفوف المختومة مجمّدة،
 * فهوية الصف = محتواه؛ نفس الصفوف بنفس الترتيب ⇒ نفس النص ونفس
 * البصمة بلا تسلسل. صف اتعدّل في مكانه قبل التجميد صفوفه جديدة
 * الهوية أو القائمة جديدة، فيفشل التحقق ويتسلسل طازجاً.
 */
const sectionHashCache = new Map<string, { refs: any[]; hash: string }>();
function rowsAllFrozen(rows: any[]): boolean {
  for (const r of rows) if (r && typeof r === 'object' && !isDeepFrozen(r)) return false;
  return true;
}
function cachedSectionHash(name: string, rows: any[]): string | null {
  // صف غير مجمّد قد يتعدّل في مكانه بهوية ثابتة — لا كاش له أبداً
  if (!rowsAllFrozen(rows)) return null;
  const hit = sectionHashCache.get(name);
  if (!hit || hit.refs.length !== rows.length) return null;
  for (let i = 0; i < rows.length; i++) {
    if (hit.refs[i] !== rows[i]) return null;
  }
  return hit.hash;
}
function rememberSectionHash(name: string, rows: any[], hash: string): void {
  if (!rowsAllFrozen(rows)) { sectionHashCache.delete(name); return; }
  sectionHashCache.set(name, { refs: [...rows], hash });
}

/** تحميل من الأقسام — null لو مفيش meta (قاعدة قديمة/فاضية) */
async function loadFromSections(conn: any): Promise<string | null> {
  const rows = await readSectionRows(conn);
  if (!rows || !rows.length) return null;
  const metaRow = rows.find(r => r.section === META_SECTION);
  if (!metaRow?.json_blob) return null;
  const metaPlain = await readStoredText(String(metaRow.json_blob));
  if (metaPlain == null) {
    undecryptableBlobOnDisk = true;
    markCapacitorBaselineUnknown();
    throw new KeystoreDecryptError();
  }
  let meta: any;
  try { meta = JSON.parse(metaPlain); } catch { return null; }
  const data: any = { ...(meta.rest || {}) };
  const shardCounts: Record<string, number> = data.__sectionShards || {};
  delete data.__sectionShards;
  const readRow = async (row: any): Promise<any[]> => {
    const plain = await readStoredText(String(row.json_blob));
    if (plain == null) {
      undecryptableBlobOnDisk = true;
      markCapacitorBaselineUnknown();
      throw new KeystoreDecryptError();
    }
    if (row.section_hash && sectionHash(plain) !== String(row.section_hash)) {
      throw new Error('قسم بيانات في قاعدة الهاتف بصمته مش مطابقة (كتابة اتقطعت أو تعديل من برّه) — استرجع نسخة أمان أو استورد آخر نسخة احتياطية. لم يتم دهس أي حاجة.');
    }
    try { return JSON.parse(plain); } catch {
      throw new Error('قسم بيانات في قاعدة الهاتف مش مقروء — استرجع نسخة أمان أو استورد آخر نسخة احتياطية.');
    }
  };
  for (const key of SECTION_KEYS) {
    const shards = Number(shardCounts[key]) || 0;
    if (shards > 0) {
      // أقسام كبيرة متقسمة كتل 2000 صف — التجميع بنفس الترتيب بالظبط
      const all: any[] = [];
      for (let i = 0; i < shards; i++) {
        const row = rows.find(r => r.section === `${key}@${i}`);
        if (!row?.json_blob) {
          throw new Error('كتلة بيانات في قاعدة الهاتف ناقصة — استرجع نسخة أمان أو استورد آخر نسخة احتياطية.');
        }
        all.push(...await readRow(row));
      }
      data[key] = all;
      continue;
    }
    const row = rows.find(r => r.section === key);
    // قسم غائب يفضل غائب — إضافته فاضياً تكسر بصمة السلامة كل تحميل
    if (!row?.json_blob) continue;
    data[key] = await readRow(row);
  }
  undecryptableBlobOnDisk = false;
  const diskAt = Date.parse(data.savedAt || '') || 0;
  const updatedAt = Date.parse(String(metaRow.updated_at || '')) || 0;
  const loadedBaseline = Math.max(diskAt, updatedAt);
  if (!baselineFromSave || loadedBaseline > sessionBaselineSavedAt) {
    sessionBaselineSavedAt = loadedBaseline;
    sessionBaselineToken = String(data.writeToken || metaRow.write_token || '');
    lastWrittenRevision = Number(data.revision) || 0;
    lastWrittenToken = sessionBaselineToken;
    baselineFromSave = false;
  }
  return JSON.stringify(data);
}

async function encryptSection(plain: string): Promise<string> {
  const encrypted = await encryptTextAtRest(plain).catch(() => null);
  if (encrypted) { clearEncryptionWarning(); return encrypted; }
  // U-24: قاعدة داخلية بتكمل بتحذير ثابت مسجل — مش صمت ومش فقد شغل
  noteEncryptionUnavailable('phone-db');
  return plain;
}

export async function loadFromCapacitor(): Promise<string | null> {
  const conn = await capacitorDbIo.getConnection();
  // Band B/U-08: الأقسام أولاً (meta = نقطة الالتزام)، والصف القديم ترحيل/رجوع
  const fromSections = await loadFromSections(conn);
  if (fromSections) return fromSections;
  const res = await conn.query('SELECT json_blob, updated_at FROM app_data WHERE id = 1;');
  if (res.values && res.values.length > 0 && res.values[0].json_blob) {
    const storedBlob = res.values[0].json_blob as string;
    // U-016: فك تشفير الـblob؛ صريح قديم بيعدّي (ترحيل). مشفّر ومفتاحه مش
    // موجود (جهاز/توقيع تاني) ⇒ خطأ صريح بدل بيانات فاضية صامتة.
    const blob = await readStoredText(storedBlob);
    if (blob == null) {
      // E975 (عيب ٢): أساس مجهول + منع دهس + خطأ مميز يوصل لشاشة إنقاذ
      // صريحة — مش catch عام بيخفي الرسالة ويسيب حفظاً مرفوضاً للأبد.
      undecryptableBlobOnDisk = true;
      markCapacitorBaselineUnknown();
      throw new KeystoreDecryptError();
    }
    undecryptableBlobOnDisk = false;
    // الأساس = النسخة اللي فتحناها. أي كتابة من جلسة تانية بعد كده بتبان.
    // updated_at عند الكتابات القديمة كان وقت الكتابة نفسه (أحدث من savedAt
    // بمللي ثواني)، فالأساس بياخد الأكبر عشان شرط الـUPDATE المشروط ما
    // يرفضش أول حفظة من نفس الجلسة. تحميل متأخر بعد كتابة ناجحة لينا ما
    // يرجّعش الأساس لورا (U-009).
    let diskAt = 0;
    let diskToken = '';
    let diskRevision = 0;
    try {
      const parsedBlob = JSON.parse(blob) || {};
      diskAt = Date.parse(parsedBlob.savedAt || '') || 0;
      diskToken = String(parsedBlob.writeToken || '');
      diskRevision = Number(parsedBlob.revision) || 0;
    } catch { diskAt = 0; }
    const updatedAt = Date.parse(String(res.values[0].updated_at || '')) || 0;
    const loadedBaseline = Math.max(diskAt, updatedAt);
    if (!baselineFromSave || loadedBaseline > sessionBaselineSavedAt) {
      sessionBaselineSavedAt = loadedBaseline;
      // B1/M-025: blob قديم بلا savedAt وبلا updated_at: الأساس صفر لكن
      // التوكن فاضي معروف — أول حفظة بتختم savedAt/توكن (تحت) وبتحدّث
      // الأساس، فالجلسة ما تتقفلش. ولو updated_at موجود فهو الأساس.
      sessionBaselineToken = diskToken;
      lastWrittenRevision = diskRevision;
      lastWrittenToken = diskToken;
      baselineFromSave = false;
    }
    return blob;
  }
  // قاعدة فاضية: الأساس صفر معروف (أي نسخة تظهر بعد كده من كاتب تاني)
  undecryptableBlobOnDisk = false;
  if (!baselineFromSave) { sessionBaselineSavedAt = 0; sessionBaselineToken = ''; }
  return null;
}

export async function saveToCapacitor(
  jsonStr: string,
  options?: { allowStaleWrite?: boolean }
): Promise<void> {
  let parsed: any = null;
  try { parsed = JSON.parse(jsonStr); } catch { parsed = null; }
  return saveToCapacitorData(parsed, options, jsonStr);
}

/**
 * بند 6: الحفظ بالكائن المختوم مباشرة — بلا تسلسل المحل كله نصاً ثم
 * تحليله تاني هنا. النص الكامل لا يُبنى إلا في مسار الرجوع القديم
 * (صف واحد) لو جدول الأقسام فشل.
 */
/**
 * E1035 (مقيس بقاعدة SQLite حقيقية وتأخير meta): حفظتان متزامنتان
 * على الأقسام كانتا بتتداخلان، وmeta الحفظة الأقدم لو وصلت أخيرًا
 * بترجع بالبيانات لورا بصمت والحفظة الأحدث تضيع رغم نجاح الاثنين
 * (مسار الهاتف المؤجل برّه قفل saveDataToSqlite). التسلسل هنا في
 * أعمق طبقة بيغطي كل المستدعين: حفظة واحدة في المرة، بترتيب النداء.
 * وحمولة أقدم revision من آخر مكتوب تُرفض صراحة (إلا استيراد/استرجاع
 * متعمّد allowStaleWrite) بدل دهس الأحدث.
 */
let capacitorSaveTail: Promise<unknown> = Promise.resolve();
export function saveToCapacitorData(
  payloadInput: any,
  options?: { allowStaleWrite?: boolean },
  jsonStrInput?: string
): Promise<void> {
  const run = capacitorSaveTail.then(
    () => saveToCapacitorDataInner(payloadInput, options, jsonStrInput));
  capacitorSaveTail = run.then(() => undefined, () => undefined);
  return run;
}

async function saveToCapacitorDataInner(
  payloadInput: any,
  options?: { allowStaleWrite?: boolean },
  jsonStrInput?: string
): Promise<void> {
  let jsonStr = jsonStrInput || '';
  const conn = await capacitorDbIo.getConnection();
  // B1/M-025: حمولة بلا savedAt (بيانات قديمة بعد ترقية، أو كتابة ترحيل/
  // فائز من التحميل) كانت بتتكتب بـupdated_at=دلوقتي والأساس يفضل صفر،
  // فالحفظة اللي بعدها تترفض والجلسة كلها تتقفل. دلوقتي الحمولة بتتختم
  // هنا (savedAt + توكن + إعادة بصمة لو كانت مختومة) والأساس بيتحدّث
  // بعد النجاح زي أي حفظة.
  let payload: any = payloadInput;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    if (Object.isFrozen(payload)) payload = { ...payload };
    let stamped = false;
    if (!(Date.parse(payload.savedAt || '') > 0)) {
      payload.savedAt = new Date().toISOString();
      payload.revision = (Number(payload.revision) || 0) + 1;
      stamped = true;
    }
    if (!String(payload.writeToken || '')) {
      payload.writeToken = newWriteToken();
      stamped = true;
    }
    if (stamped) {
      if (payload.integrityHash && payload.integrityHash !== 'unverified') {
        try { payload = withIntegrity(payload); } catch { /* الختم اختياري هنا */ }
      }
      jsonStr = '';
    }
  }
  const mineSavedAt = payload ? (Date.parse(payload.savedAt || '') || 0) : 0;
  const mineToken = payload ? String(payload.writeToken || '') : '';
  const mineRevision = payload ? (Number(payload.revision) || 0) : 0;
  // E1035: حمولة أقدم من آخر مكتوب في الجلسة (لقطة مؤجلة وصلت بعد
  // حفظة أحدث) ما تدهسش الأحدث — رفض صريح، والاستيراد المتعمّد بس يعدّي.
  // E1037: نفس revision بتوكن جديد وأساس الجلسة هو آخر مكتوب =
  // حفظة تسلسلية مشروعة من مستدعٍ ما زوّدش revision (مسار مباشر) —
  // بتتختم للأمام هنا في أعمق طبقة بدل رفض يقفل الجلسة. نفس
  // revision بأساس مختلف = كاتب تاني/لقطة قديمة وتترفض زي ما هي.
  if (!options?.allowStaleWrite && mineRevision > 0 && lastWrittenRevision > 0
    && mineRevision === lastWrittenRevision && mineToken !== lastWrittenToken
    && sessionBaselineToken === lastWrittenToken && payload
    && typeof payload === 'object') {
    payload.revision = lastWrittenRevision + 1;
    if (payload.integrityHash && payload.integrityHash !== 'unverified') {
      try { payload = withIntegrity(payload); } catch { /* الختم اختياري هنا */ }
    }
    jsonStr = '';
  }
  const effectiveRevision = payload ? (Number(payload.revision) || 0) : mineRevision;
  // إعادة كتابة حمولتنا الأخيرة نفسها (flush) بتوكنها: نجاح بلا دهس
  if (!options?.allowStaleWrite && effectiveRevision > 0 && lastWrittenRevision > 0
    && mineToken !== lastWrittenToken
    && (effectiveRevision < lastWrittenRevision
      || effectiveRevision === lastWrittenRevision)) {
    throw new Error(SAVE_REFUSED_MESSAGE);
  }
  const noteWritten = () => {
    // استبدال متعمّد (استيراد/استرجاع) هو الأساس الجديد حتى لو
    // revisionه أقل — وإلا كل حفظة عادية بعده تُرفض للأبد.
    if (options?.allowStaleWrite) lastWrittenRevision = effectiveRevision;
    else if (effectiveRevision > 0) lastWrittenRevision = Math.max(lastWrittenRevision, effectiveRevision);
    if (mineToken) lastWrittenToken = mineToken;
  };
  // PH-05: ما نكتبش فوق نسخة أحدث على القرص. قبل كده أي كتابة من الذاكرة كانت
  // بتطمس ما كتبه جهاز/جلسة تانية، وكان ممكن تضيع آخر شغل.
  // U-002: الاستعادة/الاستيراد المتعمَّد (allowStaleWrite) بيعدّي البوابة دي
  // كمان — كانت بوابة واحدة بس بتحترمه فالاستعادة تترفض رغم قرار المستخدم.
  if (!options?.allowStaleWrite) {
    // E975 (عيب ٢): blob مشفّر ما بيتفكش على القرص — الحفظ العادي ممنوع
    // فوقه مهما كان الأساس/updated_at. الخروج الوحيد استيراد/استرجاع
    // متعمَّد (allowStaleWrite) من شاشة الإنقاذ.
    if (undecryptableBlobOnDisk) throw new KeystoreDecryptError();
    try {
      // Band B/U-08: لو الأقسام موجودة فـmeta هي القرص الحالي، والصف
      // القديم مرجع ترحيل قديم ما يتحسبش كاتباً تانياً.
      const sectionRowsGate = await readSectionMetaRows(conn);
      const metaGate = sectionRowsGate?.find((r: any) => r.section === META_SECTION);
      if (metaGate) {
        const diskToken = String(metaGate.write_token || '');
        if (mineToken && diskToken === mineToken) {
          sessionBaselineSavedAt = mineSavedAt;
          sessionBaselineToken = mineToken;
          baselineFromSave = true;
          noteWritten();
          return;
        }
        if (diskToken && diskToken !== sessionBaselineToken) {
          throw new Error(SAVE_REFUSED_MESSAGE);
        }
        const diskSavedAt = Date.parse(String(metaGate.updated_at || '')) || 0;
        if (decideSave({ diskSavedAt, baselineSavedAt: sessionBaselineSavedAt, mineSavedAt }) === 'refuse') {
          throw new Error(SAVE_REFUSED_MESSAGE);
        }
      } else {
      const cur = await conn.query('SELECT json_blob, write_token FROM app_data WHERE id = 1;');
      const onDiskStored = cur.values && cur.values.length ? String(cur.values[0].json_blob || '') : '';
      const onDisk = onDiskStored ? (await readStoredText(onDiskStored)) || '' : '';
      if (onDiskStored && isEncryptedEnvelope(onDiskStored) && !onDisk) {
        undecryptableBlobOnDisk = true;
        markCapacitorBaselineUnknown();
        throw new KeystoreDecryptError();
      }
      if (onDisk) {
        const diskObj = JSON.parse(onDisk) || {};
        const diskSavedAt = Date.parse(diskObj.savedAt || '') || 0;
        const diskToken = String(cur.values?.[0]?.write_token || diskObj.writeToken || '');
        // إعادة كتابة نفس الحمولة (flush بعد حفظة مجدولة): توكننا على
        // القرص أصلاً ⇒ نجاح بلا دهس، والأساس بيبقى الحمولة دي.
        if (mineToken && diskToken === mineToken) {
          sessionBaselineSavedAt = mineSavedAt;
          sessionBaselineToken = mineToken;
          baselineFromSave = true;
          noteWritten();
          return;
        }
        // B1/M-038: توكن قرص مختلف عن أساسنا = كاتب تاني كتب بعدنا،
        // حتى لو savedAt نفس المللي ثانية بالحرف.
        if (diskToken && diskToken !== sessionBaselineToken) {
          throw new Error(SAVE_REFUSED_MESSAGE);
        }
        if (decideSave({ diskSavedAt, baselineSavedAt: sessionBaselineSavedAt, mineSavedAt }) === 'refuse') {
          throw new Error(SAVE_REFUSED_MESSAGE);
        }
      }
      }
    } catch (e: any) {
      if (String(e?.message || '').includes('أحدث') || isKeystoreDecryptError(e)) throw e;
      /* قراءة فاشلة: الـUPDATE المشروط تحت هو الحارس الذري */
    }
  }
  // updated_at بيحمل savedAt بتاع الـblob نفسه (مش وقت الكتابة) عشان شرط
  // الـUPDATE يقارن نفس الرقم اللي الأساس مبني عليه.
  const updatedAtIso = mineSavedAt > 0 ? new Date(mineSavedAt).toISOString() : new Date().toISOString();
  // Band B/U-08: كتابة تفاضلية — الأقسام المتغيّرة بس تتشفّر وتتكتب.
  if (payload && typeof payload === 'object' && await ensureSectionsTable(conn)) {
    try {
      const existing = await readSectionMetaRows(conn) || [];
      const existingHash = new Map(existing.map((r: any) => [String(r.section), String(r.section_hash || '')]));
      const rest: any = {};
      for (const [k, v] of Object.entries(payload)) {
        if (!(SECTION_KEYS as readonly string[]).includes(k)) rest[k] = v;
      }
      const writes: Array<{ section: string; stored: string; hash: string }> = [];
      const deletes: string[] = [];
      let bytesWritten = 0;
      let serializedBytes = 0;
      let cachedSections = 0;
      const shardCounts: Record<string, number> = {};
      const SHARD_ROWS = 2000;
      for (const key of SECTION_KEYS) {
        if (!(key in payload)) {
          // غائب في الحمولة: صفوفه القديمة تتمسح ويبقى غائباً
          if (existingHash.has(key)) deletes.push(key);
          for (const name of existingHash.keys()) {
            if (new RegExp(`^${key}@\\d+$`).test(name)) deletes.push(name);
          }
          continue;
        }
        const rowsArr: any[] = Array.isArray(payload[key]) ? payload[key] : [];
        if (rowsArr.length > SHARD_ROWS) {
          // قسم كبير: كتل 2000 صف، تعديل فاتورة يكتب كتلتها بس
          const shards = Math.ceil(rowsArr.length / SHARD_ROWS);
          shardCounts[key] = shards;
          for (let i = 0; i < shards; i++) {
            const shardRows = rowsArr.slice(i * SHARD_ROWS, (i + 1) * SHARD_ROWS);
            const name = `${key}@${i}`;
            const knownHash = cachedSectionHash(name, shardRows);
            if (knownHash && existingHash.get(name) === knownHash) {
              cachedSections++;
              continue;
            }
            const plain = JSON.stringify(shardRows);
            serializedBytes += plain.length;
            const hash = sectionHash(plain);
            rememberSectionHash(name, shardRows, hash);
            if (existingHash.get(name) === hash) continue;
            const stored = await encryptSection(plain);
            writes.push({ section: name, stored, hash });
            bytesWritten += stored.length;
          }
          if (existingHash.has(key)) deletes.push(key);
          for (const name of existingHash.keys()) {
            const m = new RegExp(`^${key}@(\\d+)$`).exec(name);
            if (m && Number(m[1]) >= shards) deletes.push(name);
          }
          continue;
        }
        for (const name of existingHash.keys()) {
          if (new RegExp(`^${key}@\\d+$`).test(name)) deletes.push(name);
        }
        const knownHash = cachedSectionHash(key, rowsArr);
        if (knownHash && existingHash.get(key) === knownHash) {
          cachedSections++;
          continue;
        }
        const plain = JSON.stringify(rowsArr);
        serializedBytes += plain.length;
        const hash = sectionHash(plain);
        rememberSectionHash(key, rowsArr, hash);
        if (existingHash.get(key) === hash) continue;
        const stored = await encryptSection(plain);
        writes.push({ section: key, stored, hash });
        bytesWritten += stored.length;
      }
      if (Object.keys(shardCounts).length) rest.__sectionShards = shardCounts;
      const metaPlain = JSON.stringify({ rest });
      serializedBytes += metaPlain.length;
      const metaHash = sectionHash(metaPlain);
      if (existingHash.get(META_SECTION) !== metaHash || writes.length) {
        const stored = await encryptSection(metaPlain);
        writes.push({ section: META_SECTION, stored, hash: metaHash });
        bytesWritten += stored.length;
      }
      const begin = async () => {
        if (typeof (conn as any).beginTransaction === 'function') await (conn as any).beginTransaction();
        else await conn.execute('BEGIN TRANSACTION;');
      };
      const commit = async () => {
        if (typeof (conn as any).commitTransaction === 'function') await (conn as any).commitTransaction();
        else await conn.execute('COMMIT;');
      };
      const rollback = async () => {
        try {
          if (typeof (conn as any).rollbackTransaction === 'function') await (conn as any).rollbackTransaction();
          else await conn.execute('ROLLBACK;');
        } catch { /* ignore */ }
      };
      await begin();
      try {
        for (const name of deletes) {
          await (conn as any).run('DELETE FROM app_sections WHERE section = ?;', [name], false);
        }
        for (const w of writes) {
          await (conn as any).run(
            `INSERT INTO app_sections (section, json_blob, updated_at, write_token, section_hash)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(section) DO UPDATE SET json_blob = excluded.json_blob,
               updated_at = excluded.updated_at, write_token = excluded.write_token,
               section_hash = excluded.section_hash;`,
            [w.section, w.stored, updatedAtIso, mineToken, w.hash], false);
        }
        await commit();
      } catch (e) { await rollback(); throw e; }
      // تحقق بعد الكتابة (مواصفة الحفظ التفاضلي S5): قراءة وصفية
      // رخيصة بلا blobs — كل قسم مكتوب بصمته وتوكنه على القرص،
      // وكل محذوف غائب. اختلاف = فشل حفظ صريح يوصل للمستخدم،
      // لا نجاح صامت. الأساس يتبع القرص (توكننا) قبل الرمي حتى
      // لا تُقفل الحفظات التالية، والذاكرة ترجع في persist.
      try {
        const backRows = await readSectionMetaRows(conn);
        const back = new Map((backRows || []).map((r: any) => [String(r.section), r]));
        for (const w of writes) {
          const r: any = back.get(w.section);
          if (!r || String(r.section_hash || '') !== w.hash
            || String(r.write_token || '') !== mineToken) {
            throw new Error('post-write-verify:' + w.section);
          }
        }
        for (const name of deletes) {
          if (back.has(name)) throw new Error('post-write-verify:delete:' + name);
        }
      } catch (e: any) {
        sessionBaselineSavedAt = mineSavedAt;
        sessionBaselineToken = mineToken;
        baselineFromSave = true;
        const err = new Error('الحفظ ما اتأكدش على قاعدة الهاتف (التحقق بعد الكتابة اختلف) — اقفل البرنامج وافتحه وراجع آخر عملية قبل ما تكمل شغل.');
        (err as any).postWriteVerifyFailed = true;
        throw err;
      }
      lastDifferentialStats = {
        changedSections: writes.map(w => w.section),
        totalSections: SECTION_KEYS.length + 1,
        bytesWritten,
        serializedBytes,
        cachedSections
      };
      sessionBaselineSavedAt = mineSavedAt;
      sessionBaselineToken = mineToken;
      baselineFromSave = true;
      noteWritten();
      undecryptableBlobOnDisk = false;
      return;
    } catch (e: any) {
      if (isKeystoreDecryptError(e) || e?.postWriteVerifyFailed) throw e;
      // فشل الأقسام (بلجن/جدول): المسار القديم صف واحد تحت هو البديل،
      // والمعاملة رجّعت أي كتابة جزئية.
    }
  }
  // U-016: اللي بيتحط على القرص مشفّر بمفتاح Keystore لو متاح؛ لو مش متاح
  // (بلجن قديم/ويب) بنكتب صريحاً بدل ما نرفض الحفظ ونضيّع شغل المحل.
  if (!jsonStr) jsonStr = JSON.stringify(payload);
  const storedJson = (await encryptTextAtRest(jsonStr).catch(() => null)) || jsonStr;
  let res: any;
  if (options?.allowStaleWrite) {
    res = await conn.run(
      `INSERT INTO app_data (id, json_blob, updated_at, write_token) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET json_blob = excluded.json_blob, updated_at = excluded.updated_at, write_token = excluded.write_token;`,
      [storedJson, updatedAtIso, mineToken]
    );
  } else {
    // U-040 + B1/M-038: فحص-وكتابة ذري في جملة واحدة على **التوكن**:
    // القرص بلا توكن (قديم) وupdated_at مش أحدث من أساسنا، أو توكنه هو
    // توكن أساسنا بالحرف. شرط «updated_at = وقت حفظتنا» اتشال — كان
    // بيخلي كاتب تاني في نفس المللي يدهس الأول.
    const baselineIso = sessionBaselineSavedAt > 0
      ? new Date(sessionBaselineSavedAt).toISOString() : '';
    res = await conn.run(
      `INSERT INTO app_data (id, json_blob, updated_at, write_token) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET json_blob = excluded.json_blob, updated_at = excluded.updated_at, write_token = excluded.write_token
       WHERE (app_data.write_token IS NOT NULL AND app_data.write_token <> '' AND app_data.write_token = ?)
          OR ((app_data.write_token IS NULL OR app_data.write_token = '')
              AND (app_data.updated_at IS NULL OR app_data.updated_at = ''
                   OR app_data.updated_at <= ?));`,
      [storedJson, updatedAtIso, mineToken, sessionBaselineToken, baselineIso]
    );
    const changes = res?.changes?.changes;
    if (typeof changes === 'number' && changes === 0) {
      throw new Error(SAVE_REFUSED_MESSAGE);
    }
    if (typeof changes !== 'number') {
      // بلجن ما بيبلّغش عدد الصفوف: نتأكد بالقراءة إن اللي على القرص بتاعنا
      try {
        const back = await conn.query('SELECT json_blob FROM app_data WHERE id = 1;');
        const onDiskStored = back.values && back.values.length ? String(back.values[0].json_blob || '') : '';
        const onDisk = onDiskStored ? (await readStoredText(onDiskStored)) || '' : '';
        if (onDisk && onDisk !== jsonStr) throw new Error(SAVE_REFUSED_MESSAGE);
      } catch (e: any) {
        if (String(e?.message || '').includes('أحدث')) throw e;
        /* قراءة تأكيد فاشلة: الكتابة نفسها نجحت */
      }
    }
  }
  // الكتابة نجحت (استيراد إنقاذ متعمَّد كتب blob جديداً بمفتاح حالي) ⇒
  // حالة «ما بيتفكش» انتهت، والأساس بقى النسخة دي
  undecryptableBlobOnDisk = false;
  if (mineSavedAt > 0) {
    sessionBaselineSavedAt = mineSavedAt;
    sessionBaselineToken = mineToken;
    baselineFromSave = true;
  }
  noteWritten();
}
