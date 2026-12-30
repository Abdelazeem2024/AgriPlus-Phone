import React, { useState } from 'react';
import { AlertTriangle, Loader2, Upload } from 'lucide-react';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { isCapacitorNative } from '../db/capacitorDb';
import {
  importFromData, previewImportText, IMPORT_SECTION_LABELS,
  listRecoveryBackups, listSafetyBackups, restoreSafetyBackup
} from '../db/storage';
import { backupEnvelopeNeedsPassword } from '../lib/backupEnvelope';
import { Filesystem, Encoding } from '@capacitor/filesystem';
import { importFileTooLarge, importTooLargeMessage } from '../db/importValidation';
import { appConfirm, appPromptPassword } from '../lib/dialogs';

/**
 * E975 (عيبا ١ و٢): شاشة إنقاذ مقيدة — استيراد/استرجاع بس.
 * ما بتعرضش أي بيانات محل (لا عملاء ولا أرقام شغل)، وما بتفتحش
 * التطبيق: نجاح الاستيراد بيعيد تحميل البرنامج من الأول فبوابة القفل
 * والتحميل بيشتغلوا على البيانات المستوردة بطبيعتهم.
 * بتظهر بس بعد فشل تحميل مؤكد (بوابة القفل/بوابة الترخيص بيقرروا).
 */
export default function RescueImport({ message, onRetryLoad }: {
  message: string;
  onRetryLoad?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const runImport = async (rawJson: string) => {
    setError(''); setDone('');
    if (importFileTooLarge(rawJson.length)) {
      setError(importTooLargeMessage(rawJson.length));
      return;
    }
    let password: string | undefined;
    if (backupEnvelopeNeedsPassword(rawJson)) {
      const entered = await appPromptPassword('النسخة دي مشفرة بكلمة سر البرنامج. اكتبها:');
      if (entered == null) return;
      password = entered;
    }
    let preview = await previewImportText(rawJson, password);
    if (!preview.success && preview.needsPassword) {
      const entered = await appPromptPassword('النسخة دي مشفرة بكلمة سر البرنامج. اكتبها:');
      if (entered == null) return;
      preview = await previewImportText(rawJson, entered);
    }
    if (!preview.success || !preview.incoming) {
      setError(preview.message || 'الملف مش نسخة احتياطية صالحة.');
      return;
    }
    // تأكيد بأعداد الملف وأسماء الأقفال بس — مفيش بيانات/أعداد محل حالية
    const lines = Object.entries(IMPORT_SECTION_LABELS)
      .filter(([k]) => !preview.present || preview.present.includes(k))
      .map(([k, label]) => `• ${label}: ${(preview.incoming as any)[k] ?? 0}`);
    const lockLines = preview.lockChanges?.length
      ? '\n\nالأقفال اللي هتتبدّل:\n' + preview.lockChanges.map(l => '• ' + l).join('\n')
      : '';
    const warnLines = preview.warnings?.length
      ? '\n\nتنبيهات على بيانات الملف:\n' + preview.warnings.map(w => '• ' + w).join('\n') : '';
    const ok = appConfirm(
      'الملف اللي اخترته فيه:\n' + lines.join('\n') + lockLines + warnLines
      + '\n\nالاستيراد هيبدّل بيانات الجهاز باللي في الملف. تكمل؟'
    );
    if (!ok) return;
    setBusy(true);
    try {
      const result = await importFromData(preview.data, {
        acknowledgeMissing: true, acknowledgeLocks: true
      });
      if (result.success) {
        setDone('تم الاستيراد بنجاح — البرنامج هيعيد التحميل دلوقتي.');
        setTimeout(() => { try { window.location.reload(); } catch { /* بيئة اختبار */ } }, 600);
      } else setError(result.message);
    } catch (e: any) {
      setError('تعذّر الاستيراد: ' + (e?.message || 'خطأ غير معروف'));
    } finally { setBusy(false); }
  };

  const pickMobile = async () => {
    setError('');
    try {
      // الحجم قبل القراءة — ملف ضخم أجنبي بيترفض بلا تحميل
      const result = await FilePicker.pickFiles({ types: ['application/json'], readData: false, limit: 1 });
      const file: any = result.files?.[0];
      if (!file) { setError('لم يتم اختيار أي ملف'); return; }
      if (typeof file.size === 'number' && importFileTooLarge(file.size)) {
        setError(importTooLargeMessage(file.size));
        return;
      }
      let jsonStr: string;
      if (file.path) {
        const read = await Filesystem.readFile({ path: file.path, encoding: Encoding.UTF8 });
        jsonStr = typeof read.data === 'string' ? read.data : String((read as any).data ?? '');
      } else if (file.data) {
        const binary = atob(file.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        jsonStr = new TextDecoder('utf-8').decode(bytes);
      } else {
        setError('تعذّر قراءة الملف المختار من مكانه — جرّب تنقله لمجلد المستندات وتختاره تاني.');
        return;
      }
      await runImport(jsonStr);
    } catch (e: any) {
      if (e?.message?.includes('cancel')) return;
      setError('تعذّر اختيار الملف: ' + (e?.message || 'خطأ غير معروف'));
    }
  };

  const pickWeb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (importFileTooLarge(file.size)) { setError(importTooLargeMessage(file.size)); return; }
    const reader = new FileReader();
    reader.onload = () => { void runImport(String(reader.result || '')); };
    reader.readAsText(file);
  };

  const onDevice = [
    ...listSafetyBackups().map(b => ({ key: b.key, label: b.kind === 'pre-import' ? 'نسخة أمان قبل استيراد' : 'نسخة أمان قبل مسح', at: b.at })),
    ...listRecoveryBackups()
      .filter(b => b.kind !== 'corrupt')
      .map(b => ({ key: b.key, label: b.kind === 'pre-update' ? 'نسخة قبل تحديث' : 'نسخة استرجاع', at: b.at }))
  ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 5);

  const restoreOnDevice = async (key: string) => {
    setError(''); setDone('');
    if (!appConfirm('استرجاع النسخة دي؟ بيانات الجهاز هتتبدّل باللي فيها.')) return;
    setBusy(true);
    try {
      let res: any = await restoreSafetyBackup(key);
      if (!res.success && res.needsPassword) {
        const entered = await appPromptPassword('النسخة دي مشفرة بكلمة سر البرنامج. اكتبها:');
        if (entered == null) { setBusy(false); return; }
        res = await restoreSafetyBackup(key, { password: entered });
      }
      if (!res.success && res.needsAcknowledgement && res.lockChanges?.length) {
        if (!appConfirm('الاسترجاع هيبدّل الأقفال دي:\n' + res.lockChanges.map((l: string) => '• ' + l).join('\n'))) {
          setBusy(false); return;
        }
        res = await restoreSafetyBackup(key, { acknowledgeLocks: true });
      }
      if (res.success) {
        setDone('تم الاسترجاع بنجاح — البرنامج هيعيد التحميل دلوقتي.');
        setTimeout(() => { try { window.location.reload(); } catch { /* بيئة اختبار */ } }, 600);
      } else {
        setError(res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-primary flex flex-col items-center justify-center gap-5 text-white px-6" data-testid="rescue-import-screen">
      <div className="w-20 h-20 rounded-3xl bg-white/10 flex items-center justify-center">
        {busy ? <Loader2 className="w-9 h-9 animate-spin" /> : <AlertTriangle className="w-9 h-9 text-amber-400" />}
      </div>
      <div className="text-center max-w-sm space-y-2">
        <h2 className="font-bold text-lg">إنقاذ البيانات</h2>
        <p className="text-sm text-slate-200 leading-6">{message}</p>
        <p className="text-xs text-slate-300 leading-5">
          الشاشة دي للاستيراد والاسترجاع بس — مش هتفتح بيانات المحل.
          استورد آخر ملف تصدير شامل عملته من الإعدادات.
        </p>
        {error && <p className="text-xs text-amber-300 leading-5" data-testid="rescue-error">{error}</p>}
        {done && <p className="text-xs text-emerald-300 leading-5">{done}</p>}
      </div>
      <div className="w-full max-w-xs space-y-2">
        {isCapacitorNative() ? (
          <button
            onClick={() => void pickMobile()}
            disabled={busy}
            data-testid="rescue-import-file"
            className="w-full bg-secondary text-white px-6 py-2.5 rounded-xl text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Upload className="w-4 h-4" /> استيراد ملف التصدير الشامل
          </button>
        ) : (
          <label className="w-full bg-secondary text-white px-6 py-2.5 rounded-xl text-sm font-medium flex items-center justify-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" /> استيراد ملف التصدير الشامل
            <input type="file" accept=".json" onChange={pickWeb} className="hidden" data-testid="rescue-import-file" />
          </label>
        )}
        {onDevice.map(b => (
          <button
            key={b.key}
            onClick={() => void restoreOnDevice(b.key)}
            disabled={busy}
            data-testid="rescue-restore-on-device"
            className="w-full bg-white/10 text-white px-4 py-2 rounded-xl text-xs disabled:opacity-50"
          >
            استرجاع: {b.label} · {String(b.at).replace('T', ' ').replace('Z', '').slice(0, 16)}
          </button>
        ))}
        {onRetryLoad && (
          <button
            onClick={onRetryLoad}
            disabled={busy}
            data-testid="rescue-retry-load"
            className="w-full bg-white/10 text-white px-6 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50"
          >
            إعادة محاولة تحميل قاعدة البيانات
          </button>
        )}
      </div>
    </div>
  );
}
