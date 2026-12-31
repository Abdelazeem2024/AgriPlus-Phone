/**
 * حفظ ملف على الجهاز — مسار واحد للكمبيوتر والهاتف.
 *
 * PH-24/S2: تصدير JSON وExcel في التقارير كان بيعمل تنزيل متصفح
 * (`<a download>` و`XLSX.writeFile`)، وده غير موثوق داخل WebView أندرويد —
 * نفس السبب اللي خلّى زرار النسخة في الإعدادات يستخدم Filesystem + Share.
 * الدالة دي بتوحّد المسار: على الهاتف كتابة حقيقية + قائمة مشاركة أندرويد،
 * وعلى الكمبيوتر تنزيل عادي.
 *
 * E974: الاسم بيعدّي على التعقيم المركزي في shareIo قبل أي مسار، فاسم جاي
 * من رقم مستند أو اسم مندوب فيه `../` مايقدرش يطلع برّه shared/ على الهاتف
 * ولا يبقى مسارًا في تنزيل الكمبيوتر. وإلغاء المشاركة بيرجع `canceled`
 * عشان الشاشة ماتعرضوش كفشل.
 */
import { isCapacitorNative } from '../db/capacitorDb';
import { Encoding } from '@capacitor/filesystem';
import { sanitizeExportFilename, writeAndShareExportFile } from './shareIo';

export async function saveFileOnDevice(
  filename: string,
  data: string,
  opts?: { base64?: boolean; mime?: string; title?: string; dialogTitle?: string }
): Promise<{ success: boolean; canceled?: boolean; message?: string }> {
  const safeFilename = sanitizeExportFilename(filename);
  if (isCapacitorNative()) {
    // AGP-177 (r56): الكتابة في جذر الكاش ماكانتش جوّه أي جذر معلَن للـ
    // FileProvider ⇒ المشاركة بتفشل. المكان المعلَن: shared/ جوّه الكاش،
    // والكتابة والمشاركة والإلغاء كلهم من المسار المركزي في shareIo.
    const res = await writeAndShareExportFile({
      filename: safeFilename,
      data,
      ...(opts?.base64 ? {} : { encoding: Encoding.UTF8 }),
      title: opts?.title || safeFilename,
      dialogTitle: opts?.dialogTitle
    });
    return { success: res.success, canceled: res.canceled, message: res.message };
  }
  try {
    const blob = opts?.base64
      ? await (await fetch(`data:${opts?.mime || 'application/octet-stream'};base64,${data}`)).blob()
      : new Blob([data], { type: opts?.mime || 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeFilename;
    a.click();
    URL.revokeObjectURL(url);
    return { success: true };
  } catch (e: any) {
    return { success: false, message: e?.message || 'تعذّر حفظ الملف' };
  }
}

/** PDF-12: حفظ ملف كبير على أجزاء — Blob بالأجزاء على الويب، وكتابة
 * متتابعة (write+append) على الهاتف، بلا نص كامل واحد. */
export async function saveFilePartsOnDevice(
  filename: string,
  parts: string[],
  opts?: { mime?: string; title?: string; dialogTitle?: string }
): Promise<{ success: boolean; canceled?: boolean; message?: string }> {
  const safeFilename = sanitizeExportFilename(filename);
  if (isCapacitorNative()) {
    const res = await writeAndShareExportFile({
      filename: safeFilename,
      dataParts: parts,
      encoding: Encoding.UTF8,
      title: opts?.title || safeFilename,
      dialogTitle: opts?.dialogTitle
    });
    return { success: res.success, canceled: res.canceled, message: res.message };
  }
  try {
    const blob = new Blob(parts, { type: opts?.mime || 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeFilename;
    a.click();
    URL.revokeObjectURL(url);
    return { success: true };
  } catch (e: any) {
    return { success: false, message: e?.message || 'تعذّر حفظ الملف' };
  }
}
