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
import { encryptTextAtRest, readStoredText, isEncryptedEnvelope } from '../lib/atRestCrypto';
import { withIntegrity } from '../lib/dataIntegrity';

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

export async function loadFromCapacitor(): Promise<string | null> {
  const conn = await capacitorDbIo.getConnection();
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
    try {
      const parsedBlob = JSON.parse(blob) || {};
      diskAt = Date.parse(parsedBlob.savedAt || '') || 0;
      diskToken = String(parsedBlob.writeToken || '');
    } catch { diskAt = 0; }
    const updatedAt = Date.parse(String(res.values[0].updated_at || '')) || 0;
    const loadedBaseline = Math.max(diskAt, updatedAt);
    if (!baselineFromSave || loadedBaseline > sessionBaselineSavedAt) {
      sessionBaselineSavedAt = loadedBaseline;
      // B1/M-025: blob قديم بلا savedAt وبلا updated_at: الأساس صفر لكن
      // التوكن فاضي معروف — أول حفظة بتختم savedAt/توكن (تحت) وبتحدّث
      // الأساس، فالجلسة ما تتقفلش. ولو updated_at موجود فهو الأساس.
      sessionBaselineToken = diskToken;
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
  const conn = await capacitorDbIo.getConnection();
  // B1/M-025: حمولة بلا savedAt (بيانات قديمة بعد ترقية، أو كتابة ترحيل/
  // فائز من التحميل) كانت بتتكتب بـupdated_at=دلوقتي والأساس يفضل صفر،
  // فالحفظة اللي بعدها تترفض والجلسة كلها تتقفل. دلوقتي الحمولة بتتختم
  // هنا (savedAt + توكن + إعادة بصمة لو كانت مختومة) والأساس بيتحدّث
  // بعد النجاح زي أي حفظة.
  let payload: any = null;
  try { payload = JSON.parse(jsonStr); } catch { payload = null; }
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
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
      jsonStr = JSON.stringify(payload);
    }
  }
  const mineSavedAt = payload ? (Date.parse(payload.savedAt || '') || 0) : 0;
  const mineToken = payload ? String(payload.writeToken || '') : '';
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
    } catch (e: any) {
      if (String(e?.message || '').includes('أحدث') || isKeystoreDecryptError(e)) throw e;
      /* قراءة فاشلة: الـUPDATE المشروط تحت هو الحارس الذري */
    }
  }
  // updated_at بيحمل savedAt بتاع الـblob نفسه (مش وقت الكتابة) عشان شرط
  // الـUPDATE يقارن نفس الرقم اللي الأساس مبني عليه.
  const updatedAtIso = mineSavedAt > 0 ? new Date(mineSavedAt).toISOString() : new Date().toISOString();
  // U-016: اللي بيتحط على القرص مشفّر بمفتاح Keystore لو متاح؛ لو مش متاح
  // (بلجن قديم/ويب) بنكتب صريحاً بدل ما نرفض الحفظ ونضيّع شغل المحل.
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
}
