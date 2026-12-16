/**
 * تصدير ملف (نسخة احتياطية JSON) على الهاتف
 * ==============================================
 * أسلوب "<a download>" غير موثوق داخل WebView أندرويد. البديل الرسمي
 * والموثوق في Capacitor: كتابة الملف فعلياً عبر Filesystem، ثم فتح قائمة
 * "مشاركة" أندرويد الأصلية ليختار المستخدم أين يحفظه.
 */
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { verifyBackupJson } from './backupVerify';
import { sanitizeExportFilename, writeAndShareExportFile } from './shareIo';
import { scrubInternalBackupJson, encryptTextAtRest, readStoredText } from './atRestCrypto';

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
  readFile: (o: any) => Filesystem.readFile(o),
  readdir: (o: any) => Filesystem.readdir(o),
  deleteFile: (o: any) => Filesystem.deleteFile(o)
};

export function shouldRunMobileBackup(
  settings: { mobileAutoBackupEnabled?: boolean; lastMobileBackupDate?: string } | undefined,
  todayStr: string
): boolean {
  if (!settings) return false;
  if (settings.mobileAutoBackupEnabled === false) return false;
  return settings.lastMobileBackupDate !== todayStr;
}

export async function autoBackupMobileIfNeeded(jsonStr: string, todayStr: string): Promise<boolean> {
  try {
    const filename = `AgriPlus-Backups/${sanitizeExportFilename(`backup-${todayStr}.json`, 'backup.json')}`;
    // U-079/U-016: النسخة اليومية الداخلية مجرّدة الأسرار (بلا كود تفعيل/
    // تجزئات/كود دعوة) ومشفّرة بمفتاح Keystore لو متاح — مش نسخة صريحة
    // كاملة في Documents العام. التصدير الشامل اليدوي بطلب المالك بيبقى
    // كاملاً وهو نسخة الإنقاذ برّه الجهاز؛ اليومية للاسترجاع على نفس الجهاز.
    const scrubbed = scrubInternalBackupJson(jsonStr);
    const stored = (await encryptTextAtRest(scrubbed).catch(() => null)) || scrubbed;
    await mobileBackupFs.writeFile({
      path: filename,
      data: stored,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true
    });

    // E57: اقرأ النسخة بعد كتابتها وتأكد إنها ترجع تُحمَّل
    const check = await mobileBackupFs.readFile({ path: filename, directory: Directory.Documents, encoding: Encoding.UTF8 });
    const written = typeof check.data === 'string' ? check.data : String((check as any).data ?? '');
    const plain = await readStoredText(written);
    if (plain == null) return false;
    const verified = verifyBackupJson(plain);
    if (!verified.ok) return false;

    // تنظيف: احتفظ فقط بآخر 14 نسخة
    try {
      const list = await mobileBackupFs.readdir({ path: 'AgriPlus-Backups', directory: Directory.Documents });
      const backups = list.files
        .filter(f => f.name.startsWith('backup-') && f.name.endsWith('.json'))
        .sort((a, b) => a.name.localeCompare(b.name)); // الأقدم أولاً بحكم صيغة التاريخ YYYY-MM-DD
      const excess = backups.length - 14;
      if (excess > 0) {
        for (const old of backups.slice(0, excess)) {
          await mobileBackupFs.deleteFile({ path: `AgriPlus-Backups/${old.name}`, directory: Directory.Documents });
        }
      }
    } catch {
      // تجاهل أخطاء التنظيف — ليست حرجة، النسخة الجديدة نفسها نجحت بالفعل
    }

    return true;
  } catch {
    return false;
  }
}
