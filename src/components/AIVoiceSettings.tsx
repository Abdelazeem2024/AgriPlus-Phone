import { useEffect, useState } from 'react';
import { Mic, Download, CheckCircle2 } from 'lucide-react';
import { appAlert } from '../lib/dialogs';
import { tryBeginInFlight, endInFlight } from '../lib/duplicateWrite';

interface VoiceStatus {
  modelReady: boolean;
  binaryReady: boolean;
  voiceDir: string;
  modelSizeApprox: number;
}

/**
 * قسم إعدادات الإدخال الصوتي — الملف التنفيذي وملفاته المرافقة مُضمَّنة
 * تلقائياً داخل حزمة التثبيت (extraResources)، فلا حاجة لأي خطوة يدوية
 * لها. المتبقي فقط تحميل ملف النموذج (75 ميجا) عند أول استخدام.
 */
export default function AIVoiceSettings() {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);

  const refresh = () => {
    const api = (window as any).electronAPI;
    if (api?.aiVoiceStatus) api.aiVoiceStatus().then(setStatus);
  };

  useEffect(() => {
    refresh();
    const api = (window as any).electronAPI;
    if (api?.onAiVoiceDownloadProgress) {
      api.onAiVoiceDownloadProgress((received: number, total: number) => {
        setProgress(total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0);
      });
    }
  }, []);

  // E101: القسم مايظهرش غير لما الميزة موجودة فعلاً في البناء ده.
  // قبل كده كان بيكفي وجود electronAPI: البناء اللي مفيهوش معالجات الصوت
  // (زي اللي بيتسلّم كـ«بلوكات تتلزق يدوياً») كان بيعرض القسم بزرار تحميل
  // مايعملش أي حاجة — صاحبه يدوس عليه عشر مرات ويفتكر البرنامج باظ.
  const api = (window as any).electronAPI;
  if (!api || !api.aiVoiceStatus) return null;

  const handleDownloadModel = async () => {
    const api = (window as any).electronAPI;
    if (!api?.aiVoiceDownloadModel) return;
    if (!tryBeginInFlight('ai-voice-download')) return;
    setDownloading(true);
    setProgress(0);
    try {
      const res = await api.aiVoiceDownloadModel();
      if (res?.success) {
        appAlert('تم تحميل نموذج الصوت.');
      } else {
        appAlert('تعذّر تحميل نموذج الصوت: ' + (res?.error || 'خطأ غير معروف') + '\nتأكد من اتصال الإنترنت وحاول مرة أخرى.');
      }
    } catch (e: any) {
      appAlert('تعذّر تحميل نموذج الصوت: ' + (e?.message || 'خطأ غير معروف'));
    } finally {
      setDownloading(false);
      endInFlight('ai-voice-download');
      refresh();
    }
  };

  const voiceReady = !!status?.modelReady && !!status?.binaryReady;

  return (
    <div className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700 space-y-4">
      <h3 className="font-bold flex items-center gap-2">
        <Mic className="w-5 h-5 text-secondary" /> الإدخال الصوتي للمساعد الذكي
      </h3>

      <div className={`flex items-center gap-2 text-sm px-3 py-2 rounded-xl ${voiceReady ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300' : 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300'}`}>
        {voiceReady ? <CheckCircle2 className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        {voiceReady ? 'الإدخال الصوتي جاهز' : 'حمّل نموذج الصوت'}
      </div>

      {!status?.binaryReady && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          ⚠️ ملفات الصوت غير موجودة — تواصل مع الدعم.
        </p>
      )}

      <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold">
            نموذج فهم الصوت (75 ميجا تقريباً)
            {status?.modelReady && <span className="text-emerald-600 dark:text-emerald-400 mr-2 text-xs">✓ مُحمَّل</span>}
          </p>
          {!status?.modelReady && (
            <button
              onClick={handleDownloadModel}
              disabled={downloading}
              className="flex items-center gap-2 bg-secondary text-white px-4 py-2 rounded-xl text-xs hover:bg-emerald-600 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> {downloading ? `جارٍ التحميل... ${progress}%` : 'تحميل تلقائي الآن'}
            </button>
          )}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          خطوة واحدة أخيرة متبقية: تحميل النموذج مرة واحدة.
        </p>
        {downloading && (
          <div className="w-full h-2 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
            <div className="h-full bg-secondary transition-all" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}
