/**
 * تصدير ملف (نسخة احتياطية JSON) على الهاتف
 * ==============================================
 * أسلوب "<a download>" غير موثوق داخل WebView أندرويد. البديل الرسمي
 * والموثوق في Capacitor: كتابة الملف فعلياً عبر Filesystem، ثم فتح قائمة
 * "مشاركة" أندرويد الأصلية ليختار المستخدم أين يحفظه.
 */
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { sanitizeExportFilename, writeAndShareExportFile } from './shareIo';
import { encodeBackupEnvelopeParts, verifyBackupEnvelopeIntegrity, BackupEnvelopeError } from './backupEnvelope';

/** مجلد التصدير على الهاتف — لازم يطابق جذر الـFileProvider في file_paths.xml */
export const EXPORT_DIR = 'AgriPlus';

export async function exportBackupMobile(
  jsonStr: string,
  filename: string
): Promise<{ success: boolean; canceled?: boolean; message?: string }> {
  // AGP-177: جوه مجلد التطبيق، مش جذر المستندات العام — الجذر المعلَن للـ
  // FileProvider هو Documents/AgriPlus/ بس، فالمشاركة بتشتغل من غير ما
  // نفتح باقي المستندات على الجهاز.
  // E974: لو كتابة المستندات اترفضت بقيود تخزين أندرويد، المسار المركزي
  // بيقع على كاش التطبيق shared/ المعلَن هو كمان ويشارك من هناك، والاسم
  // بيتعقّم مركزيًا، وإلغاء قائمة المشاركة بيرجع canceled مش فشل.
  const res = await writeAndShareExportFile({
    filename,
    fallbackFilename: 'agri-plus-backup.json',
    data: jsonStr,
    encoding: Encoding.UTF8,
    preferDocuments: true,
    title: 'نسخة احتياطية — Agri Plus',
    text: 'نسخة احتياطية من بيانات البرنامج',
    dialogTitle: 'احفظ أو شارك النسخة الاحتياطية'
  });
  return { success: res.success, canceled: res.canceled, message: res.message };
}

/** PDF-12: نفس تصدير الهاتف على أجزاء — كتابة متتابعة بلا نص كامل */
export async function exportBackupMobileParts(
  parts: string[],
  filename: string
): Promise<{ success: boolean; canceled?: boolean; message?: string }> {
  const res = await writeAndShareExportFile({
    filename,
    fallbackFilename: 'agri-plus-backup.json',
    dataParts: parts,
    encoding: Encoding.UTF8,
    preferDocuments: true,
    title: 'نسخة احتياطية — Agri Plus',
    text: 'نسخة احتياطية من بيانات البرنامج',
    dialogTitle: 'احفظ أو شارك النسخة الاحتياطية'
  });
  return { success: res.success, canceled: res.canceled, message: res.message };
}

/**
 * نسخة احتياطية تلقائية يومية صامتة — بلا أي تدخل من المستخدم، بخلاف
 * exportBackupMobile أعلاه الذي يفتح قائمة المشاركة في كل مرة. تُحفَظ داخل
 * مجلد فرعي ثابت وسهل الوصول (Documents/AgriPlus-Backups)، ويُحتفَظ فقط
 * بآخر 14 نسخة (نفس سياسة النسخ الاحتياطي التلقائي في نسخة سطح المكتب) حتى
 * لا تتراكم الملفات بلا حدود.
 *
 * ⚠️ حدود حقيقية يجب معرفتها: أندرويد لا يسمح لأي تطبيق باختيار مجلد عشوائي
 * مرة واحدة ثم الكتابة فيه لاحقاً تلقائياً بدون تدخل المستخدم في كل مرة —
 * هذا قيد أمني من النظام نفسه. لذلك هذا الموقع الثابت هو الحل العملي
 * الموثوق؛ للتصدير اليدوي إلى أي مكان تختاره، استخدم exportBackupMobile
 * (زر "تصدير JSON" في الإعدادات) الذي يفتح لك قائمة الاختيار في كل مرة.
 */
/** هل يجب أخذ نسخة تلقائية اليوم؟ (مفعَّلة، ولم تُؤخذ اليوم بعد) */
/**
 * نقطة واحدة لعمليات الملفات على الهاتف — تسمح للاختبار بتشغيل نفس الدالة
 * الحقيقية بلا جهاز، بدل فحص النص.
 */
export const mobileBackupFs = {
  writeFile: (o: any) => Filesystem.writeFile(o),
  appendFile: (o: any) => (Filesystem as any).appendFile(o),
  readFile: (o: any) => Filesystem.readFile(o),
  readdir: (o: any) => Filesystem.readdir(o),
  deleteFile: (o: any) => Filesystem.deleteFile(o),
  rename: (o: any) => (Filesystem as any).rename(o)
};

export function shouldRunMobileBackup(
  settings: { mobileAutoBackupEnabled?: boolean; lastMobileBackupDate?: string;
    lastMobileBackupPasswordHash?: string } | undefined,
  todayStr: string,
  profitHash?: string
): boolean {
  if (!settings) return false;
  if (settings.mobileAutoBackupEnabled === false) return false;
  if (settings.lastMobileBackupDate !== todayStr) return true;
  // E1029 (بند 15): نسخة اليوم اتعملت بكلمة أرباح تانية (أو نسخة
  // قديمة بلا تجزئة مسجلة فمش معروف اتشفرت بإيه) — تتعاد بالحالية
  // وتستبدلها، بدل ما تفضل نسخة اليوم مشفرة بكلمة اتغيّرت.
  return String(settings.lastMobileBackupPasswordHash || '') !== String(profitHash || '');
}

export interface AutoBackupResult { ok: boolean; message?: string; plainWithoutPassword?: boolean }

export const DAILY_PLAIN_NOTICE =
  'النسخة اليومية اتحفظت عادية من غير كلمة مرور، لأن مفيش كلمة مرور أرباح معيّنة. أي حد يوصل للملف يقدر يقرأ بيانات المحل كلها. عيّن كلمة مرور الأرباح من صفحة الأرباح عشان النسخ الجاية تتشفر بيها.';

/**
 * Band B/U-06+U-24: النسخة التلقائية شاملة حرفياً (تفعيل/كلمات سر/
 * مرساة DAYS/إعدادات/حالة إعلانات وتحديثات وإنقاذ) وقابلة للنقل
 * لجهاز نظيف. بكلمة سر البرنامج: مشفرة بيها، وفشل التشفير بلا ملف
 * صريح أبداً. بلا كلمة سر (قرار المالك 2026-12-31): تُحفظ عادية
 * كاملة بنفس الحمولة، مع تنبيه مرة واحدة يوضح ذلك للعميل.
 */
export async function autoBackupMobileIfNeeded(
  completeParts: string | string[], todayStr: string, profitHash?: string
): Promise<AutoBackupResult> {
  const filename = `AgriPlus-Backups/${sanitizeExportFilename(`backup-${todayStr}.json`, 'backup.json')}`;
  const plain = !profitHash;
  let storedParts: string[];
  try {
    // PDF-12: الحمولة والغلاف على أجزاء، والكتابة متتابعة
    storedParts = await encodeBackupEnvelopeParts(
      Array.isArray(completeParts) ? completeParts : [completeParts],
      { kind: plain ? 'plain' : 'auto', profitHash });
  } catch (e: any) {
    return {
      ok: false,
      message: e instanceof BackupEnvelopeError ? e.message
        : 'النسخة اليومية ما اتعملتش: التشفير فشل، وما اتكتبش أي ملف صريح.'
    };
  }
  // E1029 (بند 15): كتابة ذرية — ملف مؤقت بالأجزاء، تحقق كامل
  // عليه، وبعدين إعادة تسمية للاسم النهائي. فشل إلحاق في النص كان
  // بيسيب ملفًا جزئيًا باسم نسخة اليوم يبدو نسخة وهو تالف، رغم
  // رسالة «ما اتحفظتش». دلوقتي أي فشل يمسح المؤقت، والنهائي يا
  // النسخة القديمة السليمة يا مفيش — عمره ما يكون جزئيًا.
  const tempFilename = filename + '.tmp';
  const cleanupTemp = async () => {
    await mobileBackupFs.deleteFile({ path: tempFilename, directory: Directory.Documents }).catch(() => {});
  };
  try {
    await mobileBackupFs.writeFile({
      path: tempFilename, data: storedParts[0] ?? '', directory: Directory.Documents,
      encoding: Encoding.UTF8, recursive: true
    });
    for (let i = 1; i < storedParts.length; i++) {
      if (!storedParts[i]) continue;
      await mobileBackupFs.appendFile({
        path: tempFilename, data: storedParts[i], directory: Directory.Documents,
        encoding: Encoding.UTF8
      });
    }
    const check = await mobileBackupFs.readFile({
      path: tempFilename, directory: Directory.Documents, encoding: Encoding.UTF8
    });
    const written = typeof check.data === 'string' ? check.data : String((check as any).data ?? '');
    const expectedLength = storedParts.reduce((a, x) => a + x.length, 0);
    const contentOk = await verifyBackupEnvelopeIntegrity(written);
    if (written.length !== expectedLength
      || !written.startsWith((storedParts[0] || '').slice(0, 200))
      || !contentOk) {
      await cleanupTemp();
      return { ok: false, message: 'النسخة اليومية اتكتبت ناقصة/تالفة واتمسحت — راجع مساحة الجهاز.' };
    }
    try {
      await mobileBackupFs.rename({
        from: tempFilename, to: filename,
        directory: Directory.Documents, toDirectory: Directory.Documents
      });
    } catch {
      // إعادة تسمية فوق ملف موجود ممكن تترفض على بعض الأنظمة:
      // المؤقت متحقَّق كاملًا خلاص، فنشيل القديم ونعيد التسمية.
      await mobileBackupFs.deleteFile({ path: filename, directory: Directory.Documents }).catch(() => {});
      await mobileBackupFs.rename({
        from: tempFilename, to: filename,
        directory: Directory.Documents, toDirectory: Directory.Documents
      });
    }
    try {
      const list = await mobileBackupFs.readdir({ path: 'AgriPlus-Backups', directory: Directory.Documents });
      const backups = list.files
        .filter((f: any) => f.name.startsWith('backup-') && f.name.endsWith('.json'))
        .sort((a: any, b: any) => a.name.localeCompare(b.name));
      const excess = backups.length - 14;
      if (excess > 0) {
        for (const old of backups.slice(0, excess)) {
          await mobileBackupFs.deleteFile({ path: `AgriPlus-Backups/${old.name}`, directory: Directory.Documents });
        }
      }
      // مؤقتات يتيمة من انقطاع كهربا في نص كتابة قديمة ما تتراكمش
      for (const f of list.files) {
        if (String(f.name).endsWith('.json.tmp')) {
          await mobileBackupFs.deleteFile({ path: `AgriPlus-Backups/${f.name}`, directory: Directory.Documents }).catch(() => {});
        }
      }
    } catch { /* تنظيف مش حرج */ }
    return { ok: true, plainWithoutPassword: plain, message: plain ? DAILY_PLAIN_NOTICE : undefined };
  } catch {
    await cleanupTemp();
    return { ok: false, message: 'النسخة اليومية ما اتحفظتش — راجع إذن التخزين ومساحة الجهاز.' };
  }
}
/**
 * E1038/D2: كتابة ملف الأرشيف على الهاتف مع **قراءة راجعة وتحقق**
 * قبل ما أي فاتورة تتمسح — عبر المسار المركزي writeAndShareExportFile
 * (كتابة بالأجزاء، قراءة من القرص، تحقق أعداد/إجماليات/بصمة، وبعد
 * النجاح بس المشاركة). فشل التحقق = لا مشاركة ورسالة مسمّاة،
 * والمستدعي ما يحذفش حاجة. إلغاء المشاركة = لا حذف رغم وجود ملف
 * متحقق منه على الجهاز.
 */
export async function writeArchiveFileVerified(
  parts: string[],
  filename: string,
  verify: (text: string) => { ok: boolean; message?: string } | boolean
): Promise<{ success: boolean; canceled?: boolean; verified?: boolean;
  message?: string; location?: 'documents' | 'cache' }> {
  const res = await writeAndShareExportFile({
    filename,
    fallbackFilename: 'agri-plus-archive.json',
    dataParts: parts,
    encoding: Encoding.UTF8,
    preferDocuments: true,
    title: 'أرشيف فواتير مسددة — Agri Plus',
    text: 'أرشيف فواتير مسددة قبل ثلاث سنوات',
    dialogTitle: 'احفظ أو شارك ملف الأرشيف',
    verifyReadBack: verify
  });
  return { success: res.success, canceled: res.canceled, verified: res.verified,
    message: res.message, location: res.location };
}
