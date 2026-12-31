/**
 * AGP-095: نسخة بيانات قبل أي تحديث — مسار مستقل عن مسار التخزين.
 *
 * العيب المقاس: مسار التحديث (appUpdate.ts) ما كانش فيه أي نسخة بيانات —
 * التطبيق بيتثبت فوق نفسه، ولو حصل حاجة (تثبيت ناقص، مساحة، فشل ترحيل) مفيش
 * أي مرجع للبيانات اللي كانت على الجهاز قبل التحديث.
 *
 * القواعد هنا:
 *  ١) النسخة بتتاخد من البيانات الحالية في الذاكرة (اللي الشاشة معاها)، مش
 *     بإعادة قراءة من التخزين — عشان ما نقعش في نفس مشاكل وقت التحميل.
 *  ٢) E975 (عيب ٥): النسخة بتتبني شاملة من البيانات الحالية وبعدين
 *     بتتحمي قبل ما تتكتب: مجرّدة الأسرار (كود تفعيل/تجزئات PIN
 *     وأرباح/دعوة) ومشفّرة بمفتاح Keystore لو متاح — نسخة داخلية على
 *     الجهاز مش ملف تصدير. الاسترجاع على نفس الجهاز بيفكّها وبيمر على
 *     الاستيراد، والدمج بيحفظ ترخيص/أقفال الجهاز الحالي. تصدير المالك
 *     اليدوي الشامل بيبقى كاملاً حساساً زي ما هو وبرّه المسار ده.
 *  ٣) مكانين: مفتاح في localStorage + ملف في مساحة التطبيق الخاصة على الهاتف
 *     (Directory.Data). الملف بيفضل بعد التحديث حتى لو مفتاح التخزين اتمسح.
 *  ٤) سقف ٥ نسخ — الأقدم بيتشال، عشان مساحة الجهاز ما تتاكلش.
 *  ٥) U-039: نسخ **الملفات** في Directory.Data كانت بلا سرد ولا تقليم ولا
 *     استرجاع — بتتراكم للأبد، ولو مفاتيح localStorage اتمسحت بقت يتيمة
 *     لا تُسترجع. دلوقتي: سرد/تقليم (٥) /قراءة للاسترجاع عبر مسار الاستيراد
 *     نفسه بمعاينته وبصمته/حذف صريح، وكلها من الإعدادات.
 */
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Capacitor } from '@capacitor/core';
import { buildCompleteBackupAsync, importFromJSON } from '../db/storage';
import { protectInternalBackupParts, unprotectInternalBackupJson } from './atRestCrypto';
import { writeChunkedLocal, readChunkedLocalParts, deleteChunkedLocal, isChunkKey, boundParts } from './chunkedLocalBackup';

export const UPDATE_BACKUP_PREFIX = 'agri-plus-pre-update-';
export const MAX_UPDATE_BACKUPS = 5;

export interface UpdateBackupResult { ok: boolean; message?: string; key?: string }

/** نقطة واحدة للكتابة — الحارس بيحلّ بديلاً في الذاكرة بدلها */
export const updateBackupIo: any = {
  /** للحارس: اشتراط المكانين حتى خارج الهاتف */
  requireBoth: false,
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
  getItem: (key: string) => localStorage.getItem(key),
  removeItem: (key: string) => localStorage.removeItem(key),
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
  writeFile: async (name: string, data: string) => {
    return Filesystem.writeFile({ path: name, data, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
  },
  appendFile: async (name: string, data: string) => {
    return (Filesystem as any).appendFile({ path: name, data, directory: Directory.Data, encoding: Encoding.UTF8 });
  },
  /** E1029: ملف ما قبل التحديث بالأجزاء، وفشل يمسح الجزئي */
  writeFileParts: async (name: string, parts: string[]) => {
    const bounded = boundParts(parts);
    try {
      await updateBackupIo.writeFile(name, bounded[0] ?? '');
      for (let i = 1; i < bounded.length; i++) await updateBackupIo.appendFile(name, bounded[i]);
    } catch (e) {
      try { await updateBackupIo.deleteFile(name); } catch { /* ignore */ }
      throw e;
    }
  },
  readFile: async (name: string) => {
    const r: any = await Filesystem.readFile({ path: name, directory: Directory.Data, encoding: Encoding.UTF8 });
    return typeof r?.data === 'string' ? r.data : '';
  },
  listFiles: async (): Promise<string[]> => {
    const r: any = await Filesystem.readdir({ path: '', directory: Directory.Data });
    return (r?.files || []).map((f: any) => String(f?.name || f));
  },
  deleteFile: async (name: string) => Filesystem.deleteFile({ path: name, directory: Directory.Data }),
  /** U-039: حجم الملف من stat — سرد النسخ ما يقراش كل نسخة كاملة في الذاكرة */
  statFile: async (name: string): Promise<number> => {
    const r: any = await Filesystem.stat({ path: name, directory: Directory.Data });
    return Number(r?.size) || 0;
  }
};

/** U-046: تقليم ملفات نسخ ما قبل التحديث في Data — كانت بتتراكم بلا سقف */
export async function pruneUpdateBackupFiles(): Promise<string[]> {
  try {
    const names = (await updateBackupIo.listFiles())
      .filter((n: string) => n.startsWith(UPDATE_BACKUP_PREFIX) && n.endsWith('.json'))
      .sort();
    const removed: string[] = [];
    for (const name of names.slice(0, Math.max(0, names.length - MAX_UPDATE_BACKUPS))) {
      try { await updateBackupIo.deleteFile(name); removed.push(name); } catch { /* ignore */ }
    }
    return removed;
  } catch { return []; }
}

/** آخر ٥ نسخ تحديث بس — الأقدم بيتشال أولاً (الاسم فيه طابع ISO) */
export function pruneUpdateBackups(): string[] {
  const keys = updateBackupIo.keys()
    .filter((k: string) => k.startsWith(UPDATE_BACKUP_PREFIX) && k !== `${UPDATE_BACKUP_PREFIX}latest` && !isChunkKey(k))
    .sort();
  const extra = keys.length - MAX_UPDATE_BACKUPS;
  const removed: string[] = [];
  for (let i = 0; i < extra; i++) {
    try { deleteChunkedLocal(updateBackupIo, keys[i]); removed.push(keys[i]); } catch { /* ignore */ }
  }
  return removed;
}

/**
 * نسخة أمان قبل التثبيت. `ok:false` معناها: **مافيش نسخة** — والمستدعي
 * (مسار التحديث) بيوقف التثبيت، مش بيكمّل بلا نسخة.
 */
export async function writePreUpdateBackup(data: any): Promise<UpdateBackupResult> {
  // E1029 (بند 12): أجزاء حقيقية — لا JSON كامل مزيّن ولا نداء
  // كتابة واحد شايل 706 ألف حرف زي ما اتقاس.
  let snapshotParts: string[];
  try {
    const complete = await buildCompleteBackupAsync(data, { includeSafetyFiles: false, includeSnapshotContent: false });
    snapshotParts = await protectInternalBackupParts(complete);
  } catch {
    return { ok: false, message: 'تعذّر تجهيز نسخة البيانات (تحويلها لنص فشل)' };
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const key = `${UPDATE_BACKUP_PREFIX}${stamp}`;

  // B1/M-042: التقليم **قبل** الكتابة — النسخ القديمة كانت بتنافس
  // الجديدة على حصة localStorage فالجديدة تفشل والقديمة تفضل.
  // بنقلّم لحد MAX-1 عشان الجديدة تدخل ضمن السقف، وملفات Data زيها.
  try {
    const keys = updateBackupIo.keys()
      .filter((k: string) => k.startsWith(UPDATE_BACKUP_PREFIX) && k !== `${UPDATE_BACKUP_PREFIX}latest` && !isChunkKey(k))
      .sort();
    for (const old of keys.slice(0, Math.max(0, keys.length - (MAX_UPDATE_BACKUPS - 1)))) {
      try { deleteChunkedLocal(updateBackupIo, old); } catch { /* ignore */ }
    }
  } catch { /* التقليم المسبق مش شرط للكتابة */ }
  try {
    const names = (await updateBackupIo.listFiles())
      .filter((n: string) => n.startsWith(UPDATE_BACKUP_PREFIX) && n.endsWith('.json'))
      .sort();
    for (const old of names.slice(0, Math.max(0, names.length - (MAX_UPDATE_BACKUPS - 1)))) {
      try { await updateBackupIo.deleteFile(old); } catch { /* ignore */ }
    }
  } catch { /* مفيش ملفات/بلا مساحة تطبيق */ }
  // U-046: كتابة + قراءة تحقق حرف بحرف في كل مكان — «اتكتبت» بلا قراءة مش إثبات
  let localOk = false;
  try {
    writeChunkedLocal(updateBackupIo, key, snapshotParts);
    updateBackupIo.setItem(`${UPDATE_BACKUP_PREFIX}latest`, key);
    const back = readChunkedLocalParts(updateBackupIo, key);
    const bounded = boundParts(snapshotParts);
    localOk = !!back && back.length === bounded.length
      && back.every((part, i) => part === bounded[i]);
    if (localOk) pruneUpdateBackups();
  } catch { localOk = false; }

  const native = (() => { try { return Capacitor.isNativePlatform(); } catch { return false; } })();
  let fileOk = false;
  try {
    await updateBackupIo.writeFileParts(`${key}.json`, snapshotParts);
    // على الهاتف القراءة الراجعة شرط؛ خارج الهاتف (معاينة/حارس بلا مساحة تطبيق)
    // الكتابة المحقونة الناجحة تكفي لأن التثبيت نفسه هاتفي فقط.
    if (native || updateBackupIo.requireBoth) {
      const back = String(await updateBackupIo.readFile(`${key}.json`));
      const bounded = boundParts(snapshotParts);
      let offset = 0;
      fileOk = back.length === bounded.reduce((a, x) => a + x.length, 0)
        && bounded.every((part) => {
          const same = back.slice(offset, offset + part.length) === part;
          offset += part.length;
          return same;
        });
    } else fileOk = true;
    if (fileOk) await pruneUpdateBackupFiles();
  } catch { fileOk = false; }

  // على الهاتف المكانان شرط (واحد منهم ممكن يضيع مع التحديث/مسح البيانات)
  if ((native || updateBackupIo.requireBoth) ? !(localOk && fileOk) : !(localOk || fileOk)) {
    return { ok: false, key, message: `تعذّر حفظ نسخة البيانات كاملة (محلي: ${localOk ? 'تمام' : 'فشل'}، ملف: ${fileOk ? 'تمام' : 'فشل'}) — التثبيت متوقف` };
  }
  return { ok: true, key };
}

export interface UpdateBackupFileInfo { name: string; at: string; bytes: number }

/** سرد ملفات نسخ ما قبل التحديث (الأحدث أولاً) — واجهة الاسترجاع في الإعدادات */
export async function listUpdateBackupFiles(): Promise<UpdateBackupFileInfo[]> {
  try {
    const names = (await updateBackupIo.listFiles())
      .filter((n: string) => n.startsWith(UPDATE_BACKUP_PREFIX) && n.endsWith('.json'))
      .sort().reverse();
    const out: UpdateBackupFileInfo[] = [];
    for (const name of names) {
      let bytes = 0;
      try { bytes = await updateBackupIo.statFile(name); } catch { /* */ }
      if (!bytes) {
        try { bytes = String(await updateBackupIo.readFile(name)).length; } catch { /* */ }
      }
      const stamp = name.slice(UPDATE_BACKUP_PREFIX.length, -'.json'.length);
      out.push({ name, at: stamp.replace(/-(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z'), bytes });
    }
    return out;
  } catch { return []; }
}

export async function readUpdateBackupFile(name: string): Promise<string | null> {
  if (!name.startsWith(UPDATE_BACKUP_PREFIX) || !name.endsWith('.json') || name.includes('/')) return null;
  try {
    const raw = await updateBackupIo.readFile(name);
    if (!raw) return null;
    // E975: فك الحماية على نفس الجهاز؛ نسخة قديمة صريحة بتعدّي زي ما هي،
    // ومشفّرة بمفتاح ضاع بترجع null برسالة الاسترجاع الصريحة تحت
    return await unprotectInternalBackupJson(String(raw));
  } catch { return null; }
}

export async function deleteUpdateBackupFile(name: string): Promise<boolean> {
  if (!name.startsWith(UPDATE_BACKUP_PREFIX) || !name.endsWith('.json') || name.includes('/')) return false;
  try { await updateBackupIo.deleteFile(name); return true; } catch { return false; }
}

/** استرجاع نسخة ملف ما قبل تحديث على مسار الاستيراد نفسه بفحوصاته وبصمته (U-039) */
export async function restoreUpdateBackupFile(name: string): Promise<{ success: boolean; message: string; summary?: any }> {
  const raw = await readUpdateBackupFile(name);
  if (!raw) return { success: false, message: 'النسخة دي مش موجودة على الجهاز، أو مشفّرة بمفتاح جهاز ضاع ومش بتتفك — استورد ملف التصدير الشامل اليدوي بدلها' };
  return importFromJSON(raw, { acknowledgeMissing: true });
}
