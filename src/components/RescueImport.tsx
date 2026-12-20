import React, { useState } from 'react';
import { AlertTriangle, Loader2, Upload } from 'lucide-react';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { isCapacitorNative } from '../db/capacitorDb';
import {
  importFromJSON, previewImportFromJSON, IMPORT_SECTION_LABELS,
  listRecoveryBackups, listSafetyBackups, restoreSafetyBackup
} from '../db/storage';
import { isEncryptedEnvelope, decryptTextAtRest } from '../lib/atRestCrypto';
import { importFileTooLarge, importTooLargeMessage } from '../db/importValidation';
import { appConfirm } from '../lib/dialogs';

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
    let json = rawJson;
    if (isEncryptedEnvelope(json.trim())) {
      const decrypted = await decryptTextAtRest(json.trim());
      if (!decrypted) {
        setError('الملف ده نسخة داخلية مشفّرة بمفتاح جهاز تاني أو مفتاح ضاع ومش بتتفك هنا. استخدم ملف التصدير الشامل اليدوي اللي عملته من الإعدادات.');
        return;
      }
      json = decrypted;
    }
    const preview = previewImportFromJSON(json);
    if (!preview.success || !preview.incoming || !preview.current) {
      setError(preview.message || 'الملف مش نسخة احتياطية صالحة.');
      return;
    }
    // تأكيد بأعداد الملف بس — مفيش بيانات/أعداد محل حالية بتتعرض في الإنقاذ
    const lines = Object.entries(IMPORT_SECTION_LABELS)
      .filter(([k]) => !preview.present || preview.present.includes(k))
      .map(([k, label]) => `• ${label}: ${(preview.incoming as any)[k] ?? 0}`);
    const ok = appConfirm(
      'الملف اللي اخترته فيه:\n' + lines.join('\n')
      + '\n\nالاستيراد هيبدّل بيانات الجهاز باللي في الملف. تكمل؟'
    );
    if (!ok) return;
    setBusy(true);
    try {
      const result = await importFromJSON(json, { acknowledgeMissing: true });
      if (result.success) {
        setDone('تم الاستيراد بنجاح — البرنامج هيعيد التحميل دلوقتي.');
        setTimeout(() => { try { window.location.reload(); } catch { /* بيئة اختبار */ } }, 600);
      } else {
        setError(result.message);
      }
    } catch (e: any) {
      setError('تعذّر الاستيراد: ' + (e?.message || 'خطأ غير معروف'));
    } finally {
      setBusy(false);
    }
  };

  const pickMobile = async () => {
    setError('');
    try {
      const result = await FilePicker.pickFiles({ types: ['application/json'], readData: true, limit: 1 });
      const file = result.files?.[0];
      if (!file?.data) { setError('لم يتم اختيار أي ملف'); return; }
      if (typeof (file as any).size === 'number' && importFileTooLarge((file as any).size)) {
        setError(importTooLargeMessage((file as any).size));
        return;
      }
      const binary = atob(file.data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      await runImport(new TextDecoder('utf-8').decode(bytes));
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
      const res = await restoreSafetyBackup(key);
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
