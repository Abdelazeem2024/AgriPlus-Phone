/**
 * AGP-177: نقطة واحدة لكتابة ملف للتصدير ومشاركته.
 *
 * الكود كان بينادي `Filesystem.writeFile` و`Share.share` مباشرة من كل شاشة،
 * فماكانش فيه مكان تقيس منه الحارس المسار الفعلي اللي بيتكتب ولا الـURI اللي
 * بيتشارك. كل نداءات التصدير بقت من هنا، والحارس بيبدّل الحدود دي بس
 * (نفس نمط `mobileBackupFs` و`updateInstallerIo`).
 *
 * E974: نفس النقطة بقت مسؤولة كمان عن ثلاث قواعد كانت متكررة أو ناقصة:
 *  1) تعقيم اسم ملف الحفظ/التصدير مركزيًا، فلا `../` ولا مسار مطلق ولا
 *     اسم محجوز يقدر يطلع بالملف برّه مجلد التصدير المعلَن.
 *  2) لو كتابة Documents/AgriPlus/ اترفضت بسبب قيود التخزين، السقوط
 *     التلقائي إلى كاش التطبيق shared/ — والاتنين جذور FileProvider معلَنة
 *     في file_paths.xml — من غير أي خطوة زيادة على صاحب المحل.
 *  3) إلغاء قائمة المشاركة قرار مستخدم، بيرجع `canceled: true` ومش فشل.
 */
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export const shareIo = {
  writeFile: (o: { path: string; data: string; directory: Directory; encoding?: Encoding; recursive?: boolean }) =>
    Filesystem.writeFile(o as any),
  // PDF-12: كتابة بالأجزاء — أول جزء writeFile والباقي appendFile،
  // فملف النسخة الكبيرة ما بيقعدش نصًا كاملًا واحدًا في الذاكرة.
  appendFile: (o: { path: string; data: string; directory: Directory; encoding?: Encoding }) =>
    (Filesystem as any).appendFile(o),
  deleteFile: (o: { path: string; directory: Directory }) =>
    (Filesystem as any).deleteFile(o),
  readFile: (o: { path: string; directory: Directory; encoding?: Encoding }) =>
    Filesystem.readFile(o as any),
  share: (o: { url?: string; title?: string; text?: string; dialogTitle?: string }) => Share.share(o)
};

/** مجلد التصدير داخل Documents — لازم يطابق جذر الـFileProvider المعلَن. */
export const EXPORT_DOCUMENTS_DIR = 'AgriPlus';
/** مجلد التصدير البديل داخل كاش التطبيق — جذر FileProvider المعلَن التاني. */
export const EXPORT_CACHE_DIR = 'shared';

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_FILENAME_CHARS = 120;

function cleanFilenamePart(value: unknown): string {
  const raw = String(value ?? '').normalize('NFC').trim();
  // الاسم بس، مهما كان اللي جاي: مسار POSIX أو ويندوز أو `../` متكررة.
  const basename = raw.split(/[\\/]+/).filter(Boolean).pop() ?? '';
  const invalid = new Set(['<', '>', ':', '"', '|', '?', '*']);
  const withoutInvalid = Array.from(basename, ch => {
    const code = ch.codePointAt(0) ?? 0;
    return code <= 31 || code === 127 || invalid.has(ch) ? '-' : ch;
  }).join('');
  return withoutInvalid
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .trim();
}

/**
 * اسم ملف آمن للحفظ/التصدير على الهاتف والكمبيوتر.
 *
 * بيحتفظ بالعربي والامتداد، وبيشيل أي مكوّن مسار قبل ما الاسم يتلزق في
 * `AgriPlus/` أو `shared/` أو يتحط في `a.download`. الاسم الفاضي أو النقطي
 * بس بيقع على البديل، والبديل نفسه بيعدّي على نفس التنضيف.
 */
export function sanitizeExportFilename(filename: unknown, fallback = 'agri-plus-export'): string {
  const cleaned = cleanFilenamePart(filename) || cleanFilenamePart(fallback) || 'agri-plus-export';
  const dot = cleaned.lastIndexOf('.');
  const hasExtension = dot > 0 && dot < cleaned.length - 1;
  let stem = hasExtension ? cleaned.slice(0, dot) : cleaned;
  const extension = hasExtension ? cleaned.slice(dot) : '';
  stem = stem.replace(/[. ]+$/, '').trim() || 'agri-plus-export';
  if (WINDOWS_RESERVED.test(stem)) stem = `_${stem}`;

  const chars = Array.from(stem);
  const extensionChars = Array.from(extension);
  if (chars.length + extensionChars.length > MAX_FILENAME_CHARS) {
    const keep = Math.max(1, MAX_FILENAME_CHARS - extensionChars.length);
    stem = chars.slice(0, keep).join('').replace(/[. ]+$/, '').trim() || 'agri-plus-export';
  }
  return `${stem}${extension}`;
}

/** إلغاء قائمة مشاركة أندرويد — قرار مستخدم، مش خطأ يستاهل تنبيه فشل. */
export function isShareCanceled(error: unknown): boolean {
  const e: any = error as any;
  return /cancel/i.test(String(e?.message || e || ''));
}

export interface ExportShareResult {
  success: boolean;
  canceled?: boolean;
  /** E1038/D2: الملف اتقرأ راجعًا من القرص وعدّى التحقق قبل المشاركة */
  verified?: boolean;
  message?: string;
  filename: string;
  location?: 'documents' | 'cache';
}

/**
 * كتابة ملف تصدير ومشاركته من مكان واحد.
 *
 * `preferDocuments` للنسخة الاحتياطية والتقارير: المحاولة الأولى
 * Documents/AgriPlus/ عشان الملف يفضل في مكان يقدر صاحب المحل يوصله، ولو
 * الكتابة نفسها اترفضت (قيود تخزين أندرويد الحديث) بنكتب في كاش التطبيق
 * shared/ ونفتح المشاركة من هناك. السقوط على فشل **الكتابة** بس: لو الملف
 * اتكتب وقائمة المشاركة اتلغت أو فشلت، مفيش نسخة تانية ولا قائمة تانية.
 */
export async function writeAndShareExportFile(opts: {
  filename: string;
  data?: string;
  /** PDF-12: أجزاء الملف بالترتيب — بديل data للملفات الكبيرة */
  dataParts?: string[];
  encoding?: Encoding;
  title?: string;
  text?: string;
  dialogTitle?: string;
  preferDocuments?: boolean;
  fallbackFilename?: string;
  /**
   * E1038/D2: تحقق قراءة راجعة — بعد الكتابة الملف بيتقرأ من القرص
   * ويعدّي على الدالة دي، والمشاركة ما تتفتحش إلا بعد نجاحها.
   * فشلها يمسح الملف ويجرّب الموقع البديل، ولو فشل الكل يرجع
   * success=false برسالة التحقق (المستدعي ما يحذفش على أساسه).
   */
  verifyReadBack?: (text: string) => { ok: boolean; message?: string } | boolean;
}): Promise<ExportShareResult> {
  const filename = sanitizeExportFilename(opts.filename, opts.fallbackFilename);
  const attempts = opts.preferDocuments
    ? [
        { location: 'documents' as const, directory: Directory.Documents, path: `${EXPORT_DOCUMENTS_DIR}/${filename}` },
        { location: 'cache' as const, directory: Directory.Cache, path: `${EXPORT_CACHE_DIR}/${filename}` }
      ]
    : [{ location: 'cache' as const, directory: Directory.Cache, path: `${EXPORT_CACHE_DIR}/${filename}` }];

  const parts = opts.dataParts && opts.dataParts.length ? opts.dataParts : [opts.data ?? ''];
  let written: { uri: string } | null = null;
  let location: ExportShareResult['location'];
  let lastWriteError: any = null;
  let verifyError: string | null = null;
  for (const attempt of attempts) {
    try {
      written = await shareIo.writeFile({
        path: attempt.path,
        data: parts[0],
        directory: attempt.directory,
        recursive: true,
        ...(opts.encoding ? { encoding: opts.encoding } : {})
      });
      for (let i = 1; i < parts.length; i++) {
        if (!parts[i]) continue;
        await shareIo.appendFile({
          path: attempt.path,
          data: parts[i],
          directory: attempt.directory,
          ...(opts.encoding ? { encoding: opts.encoding } : {})
        });
      }
      if (opts.verifyReadBack) {
        let text: string;
        try {
          const back = await shareIo.readFile({
            path: attempt.path, directory: attempt.directory,
            ...(opts.encoding ? { encoding: opts.encoding } : {})
          });
          text = typeof back.data === 'string' ? back.data : String((back as any).data ?? '');
        } catch (e: any) {
          // E1038b: فشل القراءة الراجعة نفسه لازم رسالة مسمّاة
          // «لم يتم حذف أي فاتورة» وverified=false، مش خطأ كتابة عام.
          verifyError = 'قراءة ملف الأرشيف راجعًا من الجهاز فشلت (' + (e?.message || e) + ')';
          try { await shareIo.deleteFile({ path: attempt.path, directory: attempt.directory }); } catch { /* اتمسح */ }
          written = null;
          continue;
        }
        const verdict = opts.verifyReadBack(text);
        const ok = verdict === true || (typeof verdict === 'object' && verdict.ok);
        if (!ok) {
          verifyError = (typeof verdict === 'object' && verdict.message) || 'المحتوى مش مطابق';
          try { await shareIo.deleteFile({ path: attempt.path, directory: attempt.directory }); } catch { /* اتمسح */ }
          written = null;
          continue;
        }
      }
      location = attempt.location;
      break;
    } catch (e: any) {
      lastWriteError = e;
      written = null;
      // ملف جزئي من محاولة فاشلة ما يفضلش يبان كنسخة كاملة
      try { await shareIo.deleteFile({ path: attempt.path, directory: attempt.directory }); } catch { /* لا ملف أصلًا */ }
    }
  }
  if (!written) {
    return {
      success: false,
      filename,
      ...(verifyError ? { verified: false } : {}),
      message: verifyError
        ? 'ملف الأرشيف اتكتب لكن التحقق منه فشل: ' + verifyError + ' — لم يتم حذف أي فاتورة.'
        : lastWriteError?.message || 'تعذّر كتابة ملف التصدير على الجهاز'
    };
  }
  const verified = opts.verifyReadBack ? true : undefined;

  try {
    await shareIo.share({
      url: written.uri,
      title: opts.title || filename,
      text: opts.text,
      dialogTitle: opts.dialogTitle
    });
    return { success: true, filename, location, verified };
  } catch (e: any) {
    if (isShareCanceled(e)) return { success: false, canceled: true, filename, location, verified };
    return {
      success: false,
      filename,
      location,
      verified,
      message: e?.message || 'تعذّر فتح قائمة مشاركة ملف التصدير'
    };
  }
}
