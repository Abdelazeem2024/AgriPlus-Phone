import { useState, useEffect, useMemo } from 'react';
import { useApp } from '../store/AppContext';
import { licenseBadge } from '../lib/licenseDisplay';
import { isEncryptedEnvelope, decryptTextAtRest } from '../lib/atRestCrypto';
import { exportToJSONAsync, importFromJSON, previewImportFromJSON, describeImportPreview, getStorageMode, getLastLegacyLinkReport, getLastLicenseWarning, getClockMark, listCorruptRescueKeys, flushToSqlite } from '../db/storage';
import { verifyIntegrity } from '../lib/dataIntegrity';
import { importFileTooLarge, importTooLargeMessage } from '../db/importValidation';
import { buildDiagnostics } from '../lib/errorLog';
import { isCapacitorNative } from '../db/capacitorDb';
import { exportBackupMobile } from '../lib/mobileExport';
import { saveFileOnDevice } from '../lib/saveFile';
import { sanitizeExportFilename } from '../lib/shareIo';
import { getMobileDeviceId } from '../lib/mobileDeviceId';
import { hashPin, isValidPin, describePinProblem, verifyPin, writeLockMarker } from '../lib/appLock';
import { UPDATE_PRIVACY_NOTICE, autoUpdateCheckEnabled, setAutoUpdateCheckEnabled } from '../lib/appUpdate';
import { listUnknownCostIssues } from '../lib/unknownCostFix';
import { writePreUpdateBackup, listUpdateBackupFiles, readUpdateBackupFile, deleteUpdateBackupFile, type UpdateBackupFileInfo } from '../lib/updateSafety';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { Download, Upload, Save, Key, Image as ImageIcon, Trash2 } from 'lucide-react';
import { appAlert, appConfirm } from '../lib/dialogs';
import { localDateString } from '../lib/utils';
import AIVoiceSettings from '../components/AIVoiceSettings';

export default function Settings() {
  const { data, updateSettings, clearAllData, activateLicenseSecure, deactivateLicense, issueLicenseTransfer, redeemLicenseTransfer, correctUnknownCost, trialDaysLeft, licenseValid, recordIntegritySignal, safetyBackups, restoreSafetyBackup } = useApp();
  const [form, setForm] = useState(data.settings);
  const [machineId, setMachineId] = useState('');
  const [deviceIdError, setDeviceIdError] = useState(false);
  // كشف التلاعب الخفيف: نصوص تنبيه للمستخدم (مفيش قفل ولا منع تفعيل)
  const [integrityNotes, setIntegrityNotes] = useState<string[]>([]);
  const [licenseCode, setLicenseCode] = useState('');
  const [wipePassword, setWipePassword] = useState('');
  // PH-21: رقم سري بديل لقفل البرنامج
  const [lockPin, setLockPin] = useState('');
  const [currentLockPin, setCurrentLockPin] = useState('');
  const [wipeConfirmWord, setWipeConfirmWord] = useState('');
  const [msg, setMsg] = useState('');
  const [exporting, setExporting] = useState(false);
  const [, setRescueRefresh] = useState(0);
  // U-039: نسخ ملفات ما قبل التحديث في مجلد التطبيق — كانت بلا سرد/استرجاع
  const [updateBackupFiles, setUpdateBackupFiles] = useState<UpdateBackupFileInfo[]>([]);
  useEffect(() => {
    let alive = true;
    listUpdateBackupFiles().then(f => { if (alive) setUpdateBackupFiles(f); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateMsg, setUpdateMsg] = useState('');
  // AGP-093: التحديث واقف على إذن التثبيت ⇒ زرار بيفتح إعدادات النظام
  const [updateNeedsPermission, setUpdateNeedsPermission] = useState(false);
  // AGP-092: رقم الإصدار المعروض — المستخدم يقدر يتخطاه فيقفل إشعاره
  const [updateVersion, setUpdateVersion] = useState<number | null>(null);
  // U-081: فحص تحديث تلقائي — قرار مالك صريح
  const [autoUpdateCheck, setAutoUpdateCheck] = useState(() => autoUpdateCheckEnabled());
  // U-014: رمز نقل الترخيص الموقّع
  const [transferToken, setTransferToken] = useState('');
  const [redeemToken, setRedeemToken] = useState('');
  // U-023/029/098: تصحيح تكلفة مجهولة قديمة
  const [unknownFixId, setUnknownFixId] = useState('');
  const [unknownFixCost, setUnknownFixCost] = useState('');
  const [unknownFixRatio, setUnknownFixRatio] = useState('');
  const [unknownFixSource, setUnknownFixSource] = useState('');
  const unknownCostIssues = useMemo(() => listUnknownCostIssues(data), [data]);

  /**
   * المسار الكامل من الشاشة: فحص ⇒ تنزيل ⇒ تحقق (حجم/بصمة) ⇒ شاشة موافقة النظام.
   * قبل كده الفحص كان بيمشي بـautoInstall:false ومفيش أي حاجة بتعمل الضغطة اللي
   * بعديه، فالتحديث كان بيقف عند «فيه تحديث».
   */
  const downloadAndInstallUpdate = async () => {
    setUpdateBusy(true);
    setUpdateMsg('بيفحص التحديث...');
    setUpdateNeedsPermission(false);
    setUpdateVersion(null);
    try {
      const au: any = await import('../lib/appUpdate');
      // AGP-095: نسخة البيانات قبل أي تثبيت. المسار بيوقف التثبيت لو النسخة
      // مأخدتش، فبنوصّل الكاتب بالبيانات الحالية من الذاكرة (مش من التخزين).
      // U-046: تفريغ الحفظ المنتظَر على القرص الأول، بعدين نسخة من أحدث حالة
      au.setUpdateSafetyWriter(async () => {
        await flushToSqlite().catch(() => false);
        return writePreUpdateBackup(data);
      });
      // U-045/U-011: نفس قفل الفحص الواحد + تقدّم تنزيل معروض بلا تعقيد
      const res = await au.runManualUpdateCheck({
        currentVersionCode: au.currentVersionCode(),
        onProgress: (got: number, total: number) => {
          const pct = total > 0 ? Math.floor((got / total) * 100) : 0;
          setUpdateMsg(`بينزّل التحديث... ${pct}%`);
        }
      });
      // offline معناه السيرفر/الشبكة مش سليمة — مش «مفيش تحديث». الرسالة لازم تفرّق.
      if (res.state === 'manifest-404') {
        // 404 حالة صريحة مش «شبكة واقعة»: قناة التحديث لسه مش منشورة.
        setUpdateMsg('قناة التحديث غير منشورة بعد (404) — بيان التحديث مش موجود على GitHub. ده مش معناه إن مفيش تحديث؛ النشر لسه ما حصلش.');
        setUpdateBusy(false);
        return;
      }
      if ((res as any).offline) {
        setUpdateMsg('تعذّر الفحص: السيرفر أو الشبكة مش متاحين دلوقتي. هيتم إعادة المحاولة — مش معنى إن مفيش تحديث.');
        setUpdateBusy(false);
        return;
      }
      // AGP-093 / AGP-095: كل حالة ليها رسالتها وزرارها — مفيش «فيه تحديث»
      // بلا خطوة تالية، ومفيش تثبيت بلا نسخة بيانات.
      setUpdateNeedsPermission(!!(res as any).needsPermission);
      setUpdateVersion(res.manifest ? res.manifest.versionCode : null);
      const map: Record<string, string> = {
        disabled: 'التحديث مش متظبّط على الجهاز ده (مفتاح التحديث العام مش موجود).',
        none: 'مفيش تحديث جديد.',
        available: (res as any).needsPermission
          ? 'فيه تحديث، بس محتاج إذن «تثبيت تطبيقات غير معروفة» من إعدادات النظام.'
          : (res as any).backupFailed
            ? 'التثبيت اتوقف: ' + (res.reason || 'نسخة البيانات قبل التحديث مأخدتش')
            : 'فيه تحديث، بس التثبيت ما اتبدأش. جرّب تاني.',
        rejected: 'التحديث اترفض: ' + (res.reason || 'سبب غير معروف'),
        'installed-pending': 'فتحت شاشة النظام للتأكيد — كمّل التثبيت من هناك.'
      };
      setUpdateMsg(map[res.state] || res.state);
    } catch (e: any) {
      setUpdateMsg('تعذّر التحديث: ' + String(e?.message || e));
    } finally {
      setUpdateBusy(false);
    }
  };

  /** AGP-093: فتح شاشة «تثبيت تطبيقات غير معروفة» — الدالة كانت بلا أي مستدعي */
  const openInstallPermission = async () => {
    try {
      const au: any = await import('../lib/appUpdate');
      const r = await au.openInstallSettings();
      setUpdateMsg(r.ok
        ? 'فتحت إعدادات التثبيت. اسمح للبرنامج بـ«تثبيت تطبيقات غير معروفة»، وبعدين اضغط «تنزيل وتثبيت التحديث» تاني.'
        : 'تعذّر فتح إعدادات التثبيت: ' + (r.reason || 'سبب غير معروف'));
    } catch (e: any) {
      setUpdateMsg('تعذّر فتح إعدادات التثبيت: ' + String(e?.message || e));
    }
  };

  /** U-043 «لاحقًا»: تأجيل الإشعار أسبوع، مش تخطي نهائي */
  const snoozeUpdateVersion = async () => {
    if (!updateVersion) return;
    const au: any = await import('../lib/appUpdate');
    au.snoozeVersion(updateVersion);
    setUpdateMsg('تمام، هنفكّرك بالتحديث بعد أسبوع. وتقدر تحدّث يدويًا من هنا في أي وقت.');
    setUpdateVersion(null);
    setUpdateNeedsPermission(false);
  };

  /** AGP-092: تخطي إصدار — بيقفل إشعاره، ولسه ممكن ترجع تحدّث يدوياً */
  const skipUpdateVersion = async () => {
    if (!updateVersion) return;
    const au: any = await import('../lib/appUpdate');
    au.dismissVersion(updateVersion);
    setUpdateMsg(`اتسجّل إنك تخطيت الإصدار ده (${updateVersion}) — مش هيطلعلك إشعار ليه تاني.`);
    setUpdateVersion(null);
    setUpdateNeedsPermission(false);
  };

  const loadDeviceId = () => {
    setDeviceIdError(false);
    if (window.electronAPI) {
      window.electronAPI.getMachineId().then(setMachineId).catch(() => setDeviceIdError(true));
    } else if (isCapacitorNative()) {
      // نسخة الهاتف: معرّف جهاز ثابت حقيقي، وليس رقماً عشوائياً كوضع
      // المعاينة العادية في المتصفح — هذا هو المعرّف الذي يُعطيه صاحب المحل
      // للبائع لتوليد كود التفعيل الخاص بجهازه
      // لو بلجن الجهاز رمى (مش متاح)، ما نسيبش الخانة فاضية بلا تفسير:
      // نعرض رسالة واضحة وزرار إعادة محاولة، وإلا العميل ما يقدرش يفعّل.
      getMobileDeviceId().then(id => { setMachineId(id); setDeviceIdError(false); })
        .catch(() => setDeviceIdError(true));
    } else {
      setMachineId('WEB-DEMO-' + Math.random().toString(36).slice(2, 10).toUpperCase());
    }
  };

  useEffect(() => { loadDeviceId(); }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const au: any = await import('../lib/appUpdate');
        const ig: any = await import('../lib/integrity');
        const mark = getClockMark();
        // AGP-187: هوية الجهاز لو اترفضت (ملف مش موقّع) بتظهر هنا كإشارة نزاهة
        const identitySig = (await import('../lib/mobileDeviceId')).getIdentityIntegritySignal();
        const sigs = ig.integritySignals({
          currentVersionCode: au.currentVersionCode(),
          manifest: au.lastKnownManifest(),
          trialStart: (data as any).trialStart,
          firstSeenAt: mark.lastSeenAt,
          identityUntrusted: !!identitySig?.untrusted,
          identityMessage: identitySig?.message
        });
        if (!alive) return;
        setIntegrityNotes(sigs.map((x: any) => x.message));
        // تسجيل في التدقيق مرة واحدة في اليوم لكل نوع — تنبيه بس، مفيش أي منع
        for (const x of sigs) recordIntegritySignal(x.kind, x.message);
      } catch { /* الكشف الخفيف مايكسرش الشاشة */ }
    })();
    return () => { alive = false; };
  }, []);

  const handleSave = () => {
    updateSettings({ name: form.name, phone: form.phone, address: form.address, currency: form.currency, logo: form.logo });
    setMsg('تم حفظ الإعدادات');
    setTimeout(() => setMsg(''), 2000);
  };

  const handlePickLogo = async () => {
    if (isCapacitorNative()) {
      // على الهاتف: نستخدم مكوّن الكاميرا الرسمي والمُختبَر جيداً (وليس
      // <input type="file"> العادي، الذي له نفس مشاكل الموثوقية التي
      // واجهناها مع استيراد ملفات JSON على WebView أندرويد)
      try {
        // U-047: منتقي ملفات النظام بلا إذن كاميرا/تخزين عام
        const result = await FilePicker.pickFiles({ types: ['image/*'], readData: true, limit: 1 });
        const file: any = result.files?.[0];
        if (file?.data) setForm({ ...form, logo: `data:${file.mimeType || 'image/png'};base64,${file.data}` });
      } catch (e: any) {
        if (e?.message?.toLowerCase().includes('cancel')) return; // المستخدم ألغى — ليس خطأً
        appAlert('تعذّر اختيار الشعار: ' + (e?.message || 'خطأ غير معروف'));
      }
      return;
    }
    // سطح المكتب: عنصر اختيار ملف عادي (يعمل بشكل طبيعي تماماً هنا)
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => setForm({ ...form, logo: reader.result as string });
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const handleRemoveLogo = () => setForm({ ...form, logo: undefined });

  const handleExport = async () => {
    try {
      const json = await exportToJSONAsync();
      const filename = sanitizeExportFilename(`agri-plus-backup-${localDateString()}.json`, 'agri-plus-backup.json');

      if (isCapacitorNative()) {
        // على الهاتف: أسلوب "<a download>" غير موثوق داخل WebView أندرويد —
        // نستخدم بدلاً منه كتابة ملف حقيقية + قائمة المشاركة الأصلية لأندرويد.
        // E974: إلغاء قائمة المشاركة قرار مستخدم ومش بيطلع تنبيه فشل.
        setExporting(true);
        try {
          const res = await exportBackupMobile(json, filename);
          if (!res.success && !res.canceled) {
            appAlert('تعذّر تصدير النسخة الاحتياطية: ' + (res.message || 'خطأ غير معروف'));
          }
        } finally {
          setExporting(false);
        }
        return;
      }

      // سطح المكتب / المتصفح: نفس الأسلوب المعتاد، والاسم معقّم مركزيًا.
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      appAlert('تعذّر تصدير النسخة الاحتياطية: ' + (e?.message || 'خطأ غير معروف'));
    }
  };
  /**
   * U-038: المعاينة كانت بتقول «صالح» من غير فحص بصمة، وبعد التأكيد
   * الاستيراد بيرفض الملف المعدَّل — وعد كاذب. هنا البصمة بتتفحص قبل
   * المعاينة أصلاً. وكمان: settings حاضرة ناقصة في ملف **بلا بصمة**
   * كانت بتتبني من الافتراضي فتُصفّر الشعار/الهاتف/العملة؛ الحقول
   * الغائبة بتتكمّل من إعدادات الجهاز الحالية (الصريح في الملف بيكسب).
   * الملف الموقّع ما بيتلمسش — أي تعديل بيكسر بصمته؛ إكمال إعداداته
   * الناقصة لازم يتم في storage بعد التحقق (طلب للمنسق).
   */
  const prepareImportJson = (json: string): { json: string; unsigned: boolean; error?: string } => {
    let parsed: any;
    try { parsed = JSON.parse(json); } catch { return { json, unsigned: false }; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { json, unsigned: false };
    const state = verifyIntegrity(parsed);
    if (state === 'tampered' || state === 'unverified') {
      return { json, unsigned: false, error: 'الملف اتعدّل بعد ما اتصدّر (بصمة التحقق مش مطابقة) — مش هيتستورد. استخدم ملف التصدير الأصلي من البرنامج.' };
    }
    if (state === 'unsigned') {
      const incoming = parsed.settings;
      if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
        const current: any = data.settings || {};
        const filled = { ...incoming };
        for (const key of ['name', 'phone', 'address', 'currency', 'logo']) {
          if (filled[key] === undefined && current[key] !== undefined) filled[key] = current[key];
        }
        parsed = { ...parsed, settings: filled };
        return { json: JSON.stringify(parsed), unsigned: true };
      }
      return { json, unsigned: true };
    }
    return { json, unsigned: false };
  };

  const runImportFlow = async (rawJson: string) => {
    // U-010: حد حجم قبل أي تحليل/معاينة
    if (importFileTooLarge(rawJson.length)) {
      appAlert(importTooLargeMessage(rawJson.length));
      return;
    }
    // U-016: نسخة يومية داخلية مشفّرة بمفتاح الجهاز — فكّها قبل المعاينة
    if (isEncryptedEnvelope(rawJson.trim())) {
      const decrypted = await decryptTextAtRest(rawJson.trim());
      if (!decrypted) {
        appAlert('الملف ده نسخة داخلية مشفّرة بمفتاح جهاز تاني ومش بتتفك هنا. استخدم ملف التصدير الشامل اللي عملته من الإعدادات.');
        return;
      }
      rawJson = decrypted;
    }
    const prepared = prepareImportJson(rawJson);
    if (prepared.error) {
      appAlert(prepared.error);
      return;
    }
    const preview = previewImportFromJSON(prepared.json);
    if (!preview.success) {
      appAlert(preview.message);
      return;
    }
    const inc = preview.incoming!;
    const cur = preview.current!;
    const unsignedNote = prepared.unsigned
      ? '\n\n⚠️ الملف بلا بصمة تحقق (نسخة قديمة أو معدَّلة يدوياً) — اتأكد إنه من مصدرك قبل الموافقة.'
      : '';
    const licenseNote = preview.hasLicenseCode
      ? '\n\n🔑 الملف ده شامل كود تفعيل وإعدادات الأقفال: الكود هيتحفظ، والتفعيل التلقائي بس لو الكود بتاع الجهاز ده — لو بتاع جهاز تاني هتفعّله بنفسك من الإعدادات وبيتحسب نقلة.'
      : '';
    const ok = appConfirm(describeImportPreview(inc, cur, preview.present) + licenseNote + unsignedNote);
    if (!ok) return;
    const result = await importFromJSON(prepared.json, { acknowledgeMissing: true });
    if (result.success) {
      appAlert(`${result.message}\nعملاء: ${result.summary?.customers}\nأصناف: ${result.summary?.products}`);
      window.location.reload();
    } else {
      appAlert(result.message);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isCapacitorNative()) return; // نسخة الهاتف تستخدم handleImportMobile بدلاً من هذا (زر منفصل)
    const file = e.target.files?.[0];
    if (!file) return;
    if (importFileTooLarge(file.size)) {
      appAlert(importTooLargeMessage(file.size));
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      // اعرض أرقام الملف وأرقام بياناتك قبل أي استبدال — لا استبدال أعمى
      await runImportFlow(reader.result as string);
    };
    reader.readAsText(file);
  };

  const handleImportMobile = async () => {
    // على الهاتف: <input type="file"> غير موثوق داخل WebView أندرويد (قد لا
    // يفتح أي شيء إطلاقاً على بعض الأجهزة — مشكلة موثَّقة رسمياً في مستودع
    // Capacitor). البديل الموثوق: مكوّن اختيار ملفات مخصص لأندرويد/iOS
    try {
      const result = await FilePicker.pickFiles({ types: ['application/json'], readData: true, limit: 1 });
      const file = result.files?.[0];
      if (!file?.data) {
        appAlert('لم يتم اختيار أي ملف');
        return;
      }
      if (typeof (file as any).size === 'number' && importFileTooLarge((file as any).size)) {
        appAlert(importTooLargeMessage((file as any).size));
        return;
      }
      // data تصل كـ Base64 (بسبب readData: true) — نفكّها لنص JSON عادي UTF-8
      // بأمان (لأن الملف يحتوي نصاً عربياً) عبر تحويل البايتات الخام أولاً
      const binary = atob(file.data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const jsonStr = new TextDecoder('utf-8').decode(bytes);
      await runImportFlow(jsonStr);
    } catch (e: any) {
      if (e?.message?.includes('cancel')) return; // المستخدم ألغى الاختيار — ليس خطأً
      appAlert('تعذّر استيراد الملف: ' + (e?.message || 'خطأ غير معروف'));
    }
  };

  // إلغاء التفعيل: مسار صريح (مش حفظ بكود فاضي). بيطلب تأكيد، وبيمسح
  // سجل التفعيل وصف الترخيص، ويسيب معرّف الجهاز زي ما هو.
  const handleClearActivation = async () => {
    if (!window.confirm('إلغاء التفعيل على هذا الجهاز؟ البرنامج هيرجع لوضع التجربة، وتقدر تفعّله تاني بنفس الكود.')) return;
    try {
      const api = (window as any).electronAPI;
      if (api?.licenseClear) {
        const res = await api.licenseClear();
        appAlert(res?.success ? 'تم إلغاء التفعيل على هذا الجهاز.' : (res?.message || 'تعذّر إلغاء التفعيل'));
        return;
      }
      // U-014: إلغاء التفعيل على الهاتف نفسه — بيمسح التفعيل والكود ويسيب
      // الهوية وعدّاد النقلات والتجربة (مش طريق تصفير)
      const res = deactivateLicense();
      appAlert(res.message);
    } catch (e: any) {
      appAlert('تعذّر إلغاء التفعيل: ' + (e?.message || 'خطأ غير معروف'));
    }
  };

  const handleActivate = async () => {
    if (!licenseCode.trim()) {
      appAlert('أدخل كود التفعيل');
      return;
    }
    const result = await activateLicenseSecure(licenseCode, machineId);
    if (result.ok) {
      setMsg(result.message || 'تم التفعيل بنجاح!');
      setLicenseCode('');
    } else {
      appAlert(result.message || 'كود التفعيل غير صحيح');
    }
  };

  return (
    <div className="space-y-8 max-w-2xl">
      {/* كشف التلاعب الخفيف: تنبيه بس — البرنامج شغال والتفعيل مفتوح */}
      {integrityNotes.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-2xl p-4 space-y-1">
          <p className="text-sm font-bold text-amber-800 dark:text-amber-300">ملاحظة على ملفات البرنامج</p>
          {integrityNotes.map((note, i) => (
            <p key={i} className="text-xs text-amber-700 dark:text-amber-200">{note}</p>
          ))}
          <p className="text-xs text-amber-700 dark:text-amber-200">ده تنبيه بس — البرنامج شغال عادي والتفعيل مفتوح.</p>
        </div>
      )}

      {/* مدخل التحديث: تنزيل + تحقق أوتوماتيك، والتثبيت بموافقة النظام */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 space-y-2">
        <p className="text-sm font-bold">تحديث البرنامج</p>
        {/* U-081: بيان خصوصية صريح — إيه اللي بيصل GitHub بالظبط */}
        <p data-testid="update-privacy-notice" className="text-xs text-slate-500 dark:text-slate-400">{UPDATE_PRIVACY_NOTICE}</p>
        {isCapacitorNative() && (
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-sm font-medium">فحص التحديث التلقائي (مرة يوميًا)</span>
            <input
              type="checkbox"
              data-testid="auto-update-check-toggle"
              checked={autoUpdateCheck}
              onChange={e => { setAutoUpdateCheck(e.target.checked); setAutoUpdateCheckEnabled(e.target.checked); }}
              className="w-5 h-5 accent-secondary shrink-0"
            />
          </label>
        )}
        {!isCapacitorNative() && (
          <p className="text-xs text-slate-500">تحديث الهاتف من هنا على نسخة الهاتف بس — نسخة الكمبيوتر ليها قناة تحديث منفصلة.</p>
        )}
        {/* U-039: ملفات ما قبل التحديث في مجلد التطبيق (Directory.Data) —
            كانت بتتراكم بلا سرد ولا استرجاع، ولو التخزين المحلي اتمسح بقت
            يتيمة. الاسترجاع بمعاينة الاستيراد نفسها، والحذف صريح. */}
        {updateBackupFiles.length > 0 && (
          <div data-testid="update-backup-files" className="pt-2 border-t border-slate-100 dark:border-slate-700 space-y-2">
            <p className="text-sm font-medium">نسخ ملفات قبل التحديث ({updateBackupFiles.length})</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              نسخ محمية اتاخدت قبل تثبيت تحديثات سابقة ومحفوظة في مجلد التطبيق (بلا كود تفعيل ولا أسرار أقفال، ومشفّرة بمفتاح الجهاز لو متاح — للاسترجاع على نفس الجهاز). أحدث ٥ بس بيبقوا، والاسترجاع بيمر على معاينة الاستيراد وفحص البصمة ونسخة أمان من الحالة الحالية بتتاخد الأول.
            </p>
            <div className="space-y-1 max-h-48 overflow-auto">
              {updateBackupFiles.map(b => (
                <div key={b.name} className="flex items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2">
                  <span>قبل تحديث · {b.at.replace('T', ' ').replace('Z', '')}{b.bytes ? ` · ${Math.round(b.bytes / 1024)} ك.ب` : ''}</span>
                  <span className="flex gap-1 shrink-0">
                    <button
                      data-testid="restore-update-backup-file"
                      onClick={async () => {
                        const raw = await readUpdateBackupFile(b.name);
                        if (!raw) { appAlert('النسخة دي مش موجودة على الجهاز.'); return; }
                        await runImportFlow(raw);
                      }}
                      className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700"
                    >
                      استرجاع
                    </button>
                    <button
                      data-testid="delete-update-backup-file"
                      onClick={async () => {
                        if (!appConfirm('حذف نسخة ما قبل التحديث دي نهائياً من الجهاز؟ دي ممكن تكون النسخة الوحيدة من بيانات قديمة، والحذف بيحرّر مساحة بس.')) return;
                        if (await deleteUpdateBackupFile(b.name)) {
                          setUpdateBackupFiles(await listUpdateBackupFiles());
                        } else {
                          appAlert('تعذّر حذف النسخة.');
                        }
                      }}
                      className="px-2 py-1 rounded-lg bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-300"
                    >
                      حذف
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {isCapacitorNative() && (<>
        <div className="flex flex-wrap gap-2">
          <button onClick={downloadAndInstallUpdate} disabled={updateBusy}
            className="px-4 py-2.5 rounded-xl bg-secondary text-white text-sm disabled:opacity-60">
            {updateBusy ? 'بيشتغل...' : 'تنزيل وتثبيت التحديث'}
          </button>
          {updateNeedsPermission && (
            <button onClick={openInstallPermission}
              className="px-4 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-sm">
              فتح إعدادات التثبيت
            </button>
          )}
          {updateVersion && (
            <button onClick={snoozeUpdateVersion}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm">
              لاحقًا
            </button>
          )}
          {updateVersion && (
            <button onClick={skipUpdateVersion}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm">
              تخطي الإصدار ده
            </button>
          )}
        </div>
        {updateMsg && <p className="text-xs text-slate-600 dark:text-slate-300">{updateMsg}</p>}
        <p className="text-xs text-slate-500">التنزيل والتحقق أوتوماتيك — التثبيت بيتم بموافقتك من شاشة النظام. وقبل أي تثبيت البرنامج بياخد نسخة بيانات تلقائية.</p>
        </>)}
      </div>

      <div>
        <h2 className="text-2xl font-bold">الإعدادات</h2>
        <p className="text-sm text-slate-500">بيانات الشركة والنسخ الاحتياطي والترخيص</p>
        <p className="text-xs mt-1 text-slate-400">
          محرك التخزين: {
            getStorageMode() === 'sqlite' ? 'SQLite (قاعدة بيانات احترافية)'
            : getStorageMode() === 'capacitor-sqlite' ? 'SQLite (قاعدة بيانات احترافية على الجهاز)'
            : 'localStorage (وضع المتصفح)'
          }
        </p>
      </div>

      {msg && <div className="bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300 px-4 py-2 rounded-xl text-sm">{msg}</div>}

      {/* Company */}
      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700 space-y-4">
        <h3 className="font-bold">بيانات الشركة</h3>

        <div>
          <label className="text-xs text-slate-500 block mb-2">شعار المحل (يظهر أعلى كل التقارير)</label>
          <div className="flex items-center gap-3">
            {form.logo ? (
              <img src={form.logo} alt="الشعار" className="w-16 h-16 rounded-xl object-contain border border-slate-200 dark:border-slate-600 bg-white" />
            ) : (
              <div className="w-16 h-16 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-300">
                <ImageIcon className="w-6 h-6" />
              </div>
            )}
            <button onClick={handlePickLogo} type="button" className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 px-4 py-2 rounded-xl text-sm hover:bg-slate-200 dark:hover:bg-slate-600">
              <ImageIcon className="w-4 h-4" /> {form.logo ? 'تغيير الشعار' : 'اختيار شعار'}
            </button>
            {form.logo && (
              <button onClick={handleRemoveLogo} type="button" className="flex items-center gap-2 text-red-500 px-3 py-2 rounded-xl text-sm hover:bg-red-50 dark:hover:bg-red-900/20">
                <Trash2 className="w-4 h-4" /> إزالة
              </button>
            )}
          </div>
        </div>

        <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="اسم الشركة (يظهر في التقارير)"
          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
        <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="رقم الهاتف (يظهر في التقارير)"
          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
        <input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="العنوان"
          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />

        <button onClick={handleSave} className="flex items-center gap-2 bg-secondary text-white px-5 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Save className="w-4 h-4" /> حفظ الإعدادات
        </button>
      </div>

      {/* Backup */}
      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700 space-y-4">
        <h3 className="font-bold">النسخ الاحتياطي والاستيراد</h3>
        <p className="text-xs text-amber-700 dark:text-amber-300">
          ⚠️ ملف التصدير شامل كل حاجة: كل البيانات والصور والإعدادات وكلمات المرور وكود التفعيل.
          احفظه زي كلمة السر بالظبط — ما تبعتهوش واتساب ولا تشاركه مع حد.
        </p>
        <div className="flex flex-wrap gap-3">
          <button onClick={handleExport} disabled={exporting} className="flex items-center gap-2 bg-slate-800 text-white px-4 py-2.5 rounded-xl text-sm hover:bg-slate-700 disabled:opacity-50">
            <Download className="w-4 h-4" /> تصدير JSON
          </button>
          <button
            onClick={async () => {
              // U-037: كان Blob + a.download بلا مسار هاتف (صامت في WebView) —
              // نفس مسار الحفظ الموحّد: Filesystem + Share على الهاتف
              const json = buildDiagnostics(data, { storageMode: getStorageMode() });
              const filename = `agri-plus-diagnostics-${localDateString()}.json`;
              const res = await saveFileOnDevice(filename, json, { mime: 'application/json' });
              if (!res.success && !res.canceled) {
                appAlert('تعذّر تصدير التشخيص: ' + (res.message || 'خطأ غير معروف'));
              }
            }}
            className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 px-4 py-2.5 rounded-xl text-sm hover:bg-slate-200 dark:hover:bg-slate-600"
          >
            <Download className="w-4 h-4" /> تصدير التشخيص
          </button>
          {/* الصفوف القديمة اللي فضلت غامضة: تظهر للعميل بدل ما تفضل مكتومة */}
          {(() => {
            const link = getLastLegacyLinkReport();
            if (!link) return null;
            const linked = link.collectionsLinked + link.returnsLinked + link.paymentsLinked;
            const ambiguous = link.collectionsAmbiguous + link.returnsAmbiguous + link.paymentsAmbiguous;
            if (linked === 0 && ambiguous === 0) return null;
            return (
              <div data-testid="legacy-link-note" className="w-full text-xs text-slate-500 dark:text-slate-400">
                ربط الصفوف القديمة: {linked} اتربطوا — {ambiguous} فضلوا غير مرتبطين (رقم الفاتورة مكرر أو غير موجود). الغامض يفضل كما هو ولا يُخمَّن.
              </div>
            );
          })()}
          {isCapacitorNative() ? (
            <button onClick={handleImportMobile} className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 px-4 py-2.5 rounded-xl text-sm hover:bg-slate-200 dark:hover:bg-slate-600">
              <Upload className="w-4 h-4" /> استيراد JSON
            </button>
          ) : (
            <label className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 px-4 py-2.5 rounded-xl text-sm cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-600">
              <Upload className="w-4 h-4" /> استيراد JSON
              <input type="file" accept=".json" onChange={handleImport} className="hidden" />
            </label>
          )}
        </div>

        {/* AGP-088 (r56): نسخ الأمان (قبل الاستيراد/قبل المسح) كانت بتتكتب ومفيش
            طريق يرجّعها من البرنامج — المستخدم كان لازم يفتح أدوات المطور. القايمة
            دي هي الطريق، والاسترجاع بيمر على مسار الاستيراد بفحوصاته. */}
        {(() => {
          const backups = safetyBackups();
          if (!backups.length) return null;
          return (
            <div data-testid="safety-backups" className="pt-2 border-t border-slate-100 dark:border-slate-700 space-y-2">
              <p className="text-sm font-medium">نسخ أمان على الجهاز ({backups.length})</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                نسخة بتتاخد أوتوماتيك قبل كل استيراد وقبل أي مسح. الاسترجاع بيرجّع كل حاجة زي ما كانت في اللحظة دي، بما فيها الإعدادات وكود التفعيل (والتفعيل بيتحقق على الجهاز ده).
              </p>
              <div className="space-y-1 max-h-48 overflow-auto">
                {backups.map(b => (
                  <div key={b.key} className="flex items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2">
                    <span>
                      {b.kind === 'pre-import' ? 'قبل استيراد' : 'قبل مسح'} · {b.at.replace('T', ' ').replace('Z', '')} · {Math.round(b.bytes / 1024)} ك.ب
                    </span>
                    <button
                      data-testid="restore-safety-backup"
                      onClick={async () => {
                        if (!appConfirm('استرجاع النسخة دي؟ البيانات الحالية هتتبدّل باللي في النسخة (ونسخة أمان من الحالة الحالية بتتاخد الأول).')) return;
                        const res = await restoreSafetyBackup(b.key);
                        appAlert(res.success ? 'تم الاسترجاع' : ('تعذّر الاسترجاع: ' + res.message));
                      }}
                      className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 shrink-0"
                    >
                      استرجاع
                    </button>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* U-039: نسخ recovery/corrupt/pre-update كانت بتتكتب على الجهاز
            بلا أي واجهة — لا عرض ولا استرجاع ولا حذف، وبتتنافس على حصة
            التخزين بصمت. هنا بتتعرض من مفاتيح التخزين الموجودة أصلاً
            (corrupt عبر listCorruptRescueKeys من storage)، والاسترجاع
            بيمر على مسار الاستيراد نفسه بفحوصاته وبصمته — النسخة التالفة
            فعلاً هتترفض برسالة صريحة بدل وعد كاذب. التقليم التلقائي في storage، وملفات ما قبل التحديث في القسم اللي بعده. */}
        {(() => {
          const kinds: Array<{ prefix: string; label: string }> = [
            { prefix: 'agri-plus-recovery-', label: 'نسخة استرجاع' },
            { prefix: 'agri-plus-pre-update-', label: 'قبل تحديث' }
          ];
          const items: Array<{ key: string; label: string; bytes: number }> = [];
          try {
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (!k) continue;
              const kind = kinds.find(x => k.startsWith(x.prefix) && k !== `${x.prefix}latest`);
              if (kind) items.push({ key: k, label: kind.label, bytes: String(localStorage.getItem(k) || '').length });
            }
          } catch { /* تخزين مقفول — القايمة فاضية */ }
          for (const k of listCorruptRescueKeys()) {
            let bytes = 0;
            try { bytes = String(localStorage.getItem(k) || '').length; } catch { /* ignore */ }
            items.push({ key: k, label: 'إنقاذ بيانات تالفة', bytes });
          }
          if (!items.length) return null;
          items.sort((a, b) => (a.key < b.key ? 1 : -1));
          const stampOf = (key: string) => {
            const m = key.match(/(\d{4}-\d{2}-\d{2})[T-](\d{2})[-:](\d{2})/);
            return m ? `${m[1]} ${m[2]}:${m[3]}` : '';
          };
          return (
            <div data-testid="rescue-backups" className="pt-2 border-t border-slate-100 dark:border-slate-700 space-y-2">
              <p className="text-sm font-medium">نسخ إنقاذ على الجهاز ({items.length})</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                نسخ اتاخدت أوتوماتيك عند تلف أو قبل تحديث، وهي محمية على الجهاز (بلا كود تفعيل ولا أسرار أقفال، ومشفّرة بمفتاح الجهاز لو متاح) للاسترجاع على نفس الجهاز بس. الاسترجاع بيمر على فحص الاستيراد والبصمة، ونسخة أمان من الحالة الحالية بتتاخد الأول. النسخة التالفة فعلاً هتترفض برسالة واضحة، ونسخة الإنقاذ برّه الجهاز هي التصدير اليدوي الشامل.
              </p>
              <div className="space-y-1 max-h-48 overflow-auto">
                {items.map(b => (
                  <div key={b.key} className="flex items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2">
                    <span>{b.label}{stampOf(b.key) ? ` · ${stampOf(b.key)}` : ''} · {Math.round(b.bytes / 1024)} ك.ب</span>
                    <span className="flex gap-1 shrink-0">
                      <button
                        data-testid="restore-rescue-backup"
                        onClick={async () => {
                          let raw: string | null = null;
                          try { raw = localStorage.getItem(b.key); } catch { /* ignore */ }
                          if (!raw) { appAlert('النسخة دي مش موجودة على الجهاز.'); return; }
                          // تأكيد واحد بس: نص معاينة الاستيراد بأرقام النسخة مقابل الحالي
                          await runImportFlow(raw);
                          setRescueRefresh(x => x + 1);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700"
                      >
                        استرجاع
                      </button>
                      <button
                        data-testid="delete-rescue-backup"
                        onClick={() => {
                          if (!appConfirm(`حذف «${b.label}» نهائياً من الجهاز؟ دي ممكن تكون النسخة الوحيدة من بيانات قديمة، والحذف بيحرّر مساحة بس.`)) return;
                          try { localStorage.removeItem(b.key); } catch { /* ignore */ }
                          setRescueRefresh(x => x + 1);
                        }}
                        className="px-2 py-1 rounded-lg bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-300"
                      >
                        حذف
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {isCapacitorNative() && (
          <label className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-700 cursor-pointer">
            <div>
              <p className="text-sm font-medium">نسخة احتياطية تلقائية يومية</p>
              <p className="text-xs text-slate-400 mt-0.5">تُحفَظ صامتة كل يوم مشفّرة بمفتاح الجهاز وبلا كود التفعيل وأسرار الأقفال، ويُحتفَظ بآخر 14 نسخة فقط — للاسترجاع على نفس الجهاز. نسخة الإنقاذ برّه الجهاز هي «نسخة احتياطية» اليدوية الشاملة</p>
              {/* S1: النسخة اليومية جوه مجلد التطبيق (Android/data) — مش ظاهرة في تطبيق الملفات وبتتمسح مع حذف التطبيق */}
              <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                تنبيه: النسخة اليومية جوه مجلد التطبيق نفسه. لو حذفت التطبيق أو مسحت بياناته، النسخ دي بتتمسح معاه.
                خد نسخة على مكان بره التطبيق من زرار «نسخة احتياطية» قبل أي تحديث أو حذف.
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                آخر نسخة: {data.settings?.lastMobileBackupDate || 'لم تُؤخذ بعد'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={data.settings?.mobileAutoBackupEnabled !== false}
              onChange={e => updateSettings({ mobileAutoBackupEnabled: e.target.checked })}
              className="w-5 h-5 accent-secondary shrink-0"
            />
          </label>
        )}

        {isCapacitorNative() && (
          <label className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-700 cursor-pointer">
            <div>
              <p className="text-sm font-medium">قفل عند فتح التطبيق (بصمة أو قفل الشاشة)</p>
              <p className="text-xs text-slate-400 mt-0.5">يطلب بصمتك أو قفل الجهاز (نمط/PIN/كلمة سر) عند كل فتح. لو مفيش بصمة ولا قفل شاشة، التطبيق مايفتحش.</p>
            </div>
            <input
              type="checkbox"
              checked={data.settings?.biometricLockEnabled === true}
              onChange={e => { updateSettings({ biometricLockEnabled: e.target.checked }); void writeLockMarker(e.target.checked, data.settings?.appLockPinHash); }}
              className="w-5 h-5 accent-secondary shrink-0"
            />
          </label>
        )}

        {isCapacitorNative() && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-700 space-y-2">
            <p className="text-sm font-medium">رقم سري بديل للقفل</p>
            <p className="text-xs text-slate-400">لو الجهاز مفيهوش بصمة أو البصمة فشلت، الرقم السري ده بيفتح البرنامج. ٦ أرقام على الأقل، وممنوع المتسلسل (123456) والمكرر (121212).</p>
            {data.settings?.appLockPinHash && (
              <input
                type="password"
                inputMode="numeric"
                value={currentLockPin}
                onChange={e => setCurrentLockPin(e.target.value)}
                placeholder="الرقم السري الحالي (للتغيير أو المسح)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm"
              />
            )}
            <div className="flex gap-2 items-center">
              <input
                type="password"
                inputMode="numeric"
                value={lockPin}
                onChange={e => setLockPin(e.target.value)}
                placeholder="رقم سري جديد"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm"
              />
              <button
                onClick={async () => {
                  // U-049: تغيير رقم قائم محتاج إعادة تحقق بالرقم الحالي —
                  // جلسة مفتوحة متسابة ما تبدّلش قفل صاحب المحل بصمت
                  if (data.settings?.appLockPinHash
                    && !(await verifyPin(currentLockPin, data.settings.appLockPinHash))) {
                    appAlert('ادخل الرقم السري الحالي صح الأول عشان تغيّره.');
                    return;
                  }
                  if (!isValidPin(lockPin)) {
                    appAlert(describePinProblem(lockPin) || 'الرقم السري ضعيف — اختار رقم تاني.');
                    return;
                  }
                  // R20 (كسر قفل ٣): تعيين رقم سري من غير تفعيل القفل كان بيخلّي
                  // المستخدم فاكر نفسه متحمي والبرنامج بيفتح بلا سؤال.
                  // E-02: PBKDF2 (غير متزامن)
                  void hashPin(lockPin).then(h => { updateSettings({ appLockPinHash: h, biometricLockEnabled: true } as any); void writeLockMarker(true, h); });
                  setLockPin(''); setCurrentLockPin('');
                  appAlert('تم تعيين الرقم السري البديل، والقفل بقى شغال: البرنامج هيسأل عند كل فتح.');
                }}
                className="px-4 py-2 rounded-xl bg-secondary text-white text-sm"
              >
                تعيين
              </button>
              {data.settings?.appLockPinHash && (
                <button
                  onClick={async () => {
                    if (!(await verifyPin(currentLockPin, data.settings?.appLockPinHash))) {
                      appAlert('ادخل الرقم السري الحالي صح الأول عشان تمسحه.');
                      return;
                    }
                    updateSettings({ appLockPinHash: undefined, biometricLockEnabled: false } as any);
                    void writeLockMarker(false);
                    setCurrentLockPin('');
                    appAlert('اتمسح الرقم السري البديل، واتقفل قفل البرنامج.');
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-sm"
                >
                  مسح
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <AIVoiceSettings />

      
      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-red-200 dark:border-red-900/50 space-y-4">
        <h3 className="font-bold text-red-600 dark:text-red-400">حذف جميع البيانات</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400">يحذف العملاء والأصناف والفواتير وكل الحركات. لا يمكن التراجع. يتطلب كلمة مرور الأرباح.</p>
        <input type="password" value={wipePassword} onChange={e => setWipePassword(e.target.value)}
          placeholder="كلمة مرور الأرباح للتأكيد"
          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-red-500" />
        <input type="text" value={wipeConfirmWord} onChange={e => setWipeConfirmWord(e.target.value)}
          placeholder="اكتب كلمة: حذف"
          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-red-500" />
        <button
          type="button"
          onClick={async () => { if (await clearAllData(wipePassword, wipeConfirmWord)) { setWipePassword(''); setWipeConfirmWord(''); } }}
          className="bg-red-600 hover:bg-red-700 text-white px-5 py-2.5 rounded-xl font-medium"
        >
          حذف جميع البيانات
        </button>
      </div>

      {/* U-023/U-029/U-098: تصحيح تكلفة مجهولة قديمة — بيد المالك وبمصدر موثّق */}
      {(() => {
        const issues = unknownCostIssues;
        if (!issues.length) return null;
        const selected = issues.find(i => i.id === unknownFixId) || issues[0];
        return (
          <div data-testid="unknown-cost-fix" className="bg-surface rounded-2xl p-6 shadow-soft border border-amber-200 dark:border-amber-800 space-y-3">
            <h3 className="font-bold">تكاليف مجهولة/غير مؤكدة قديمة ({issues.length})</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              دي بنود تكلفتها مش مسجلة، فالرصيد والربح وقيمة المخزون بيقولوا «مش محسوب» بدل رقم واثق غلط.
              لو عرفت التكلفة من مصدر حقيقي (فاتورة مورد/كشف حساب)، صحّحها هنا مرة واحدة وهتنعكس على الرصيد والكشف والربح والمخزون، وبيتسجل التصحيح في سجل التدقيق. مفيش تخمين تلقائي أبدًا.
            </p>
            <select
              value={selected.id}
              onChange={e => setUnknownFixId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm"
            >
              {issues.map(i => (
                <option key={i.id} value={i.id}>
                  {i.productName} — {i.unknownQty} وحدة — {i.label}{i.date ? ` — ${i.date}` : ''}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              <input
                value={unknownFixCost} onChange={e => setUnknownFixCost(e.target.value)} inputMode="decimal"
                placeholder="تكلفة الوحدة (أو تكلفة المصدر)"
                className="flex-1 min-w-40 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm"
              />
              <input
                value={unknownFixRatio} onChange={e => setUnknownFixRatio(e.target.value)} inputMode="decimal"
                placeholder="نسبة المصدر ٪ (اختياري)"
                className="w-40 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm"
              />
            </div>
            <input
              value={unknownFixSource} onChange={e => setUnknownFixSource(e.target.value)}
              placeholder="مصدر التكلفة الموثّق (مثلاً: فاتورة مورد رقم … بتاريخ …)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-sm"
            />
            <button
              data-testid="unknown-cost-fix-apply"
              onClick={() => {
                const cost = Number(unknownFixCost);
                const ratio = Number(unknownFixRatio);
                const res = correctUnknownCost(selected.id, ratio > 0
                  ? { sourceUnitCost: cost, sourceRatioPercent: ratio, sourceNote: unknownFixSource }
                  : { unitCost: cost, sourceNote: unknownFixSource });
                appAlert(res.message);
                if (res.ok) { setUnknownFixCost(''); setUnknownFixRatio(''); setUnknownFixSource(''); setUnknownFixId(''); }
              }}
              className="px-4 py-2 rounded-xl bg-secondary text-white text-sm"
            >
              تصحيح التكلفة وتسجيلها في التدقيق
            </button>
          </div>
        );
      })()}

      {/* License */}
      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700 space-y-4">
        <h3 className="font-bold flex items-center gap-2"><Key className="w-5 h-5" /> الترخيص</h3>
        {/* E103: أثناء التجربة licenseValid = true (لأنها بتحسب صحة التجربة)،
            فالشاشة كانت بتقول «البرنامج مفعّل ✓» وتخفي العدّاد — العميل في
            أيامه المجانية بيتقاله إنه مفعّل، وبعدها البوابة تتقفل فجأة.
            الحالة الحقيقية هي activated، والقاعدة في licenseBadge. */}
        {(() => {
          const badge = licenseBadge(data.license, trialDaysLeft);
          if (badge.kind === 'activated') {
            return <p className="text-green-600 font-medium" data-testid="license-activated">{badge.text}</p>;
          }
          return (
            <div className="space-y-1">
              <p className={badge.kind === 'expired' ? 'text-red-600 font-medium' : 'text-amber-600 font-medium'}
                 data-testid={badge.kind === 'expired' ? 'license-expired' : 'license-trial'}>{badge.text}</p>
              <p className="text-xs text-slate-500">{badge.hint}</p>
            </div>
          );
        })()}
        <div>
          <label className="text-xs text-slate-500 block mb-1">
            {isCapacitorNative() ? 'معرّف الجهاز (Device ID)' : 'معرف الجهاز (Machine ID)'}
          </label>
          <div className="flex gap-2">
            <input readOnly value={machineId} placeholder={deviceIdError ? 'تعذّر قراءة معرّف الجهاز' : ''} className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-sm font-mono" />
            {deviceIdError ? (
              <button onClick={loadDeviceId} className="px-4 py-2.5 rounded-xl bg-amber-500 text-white text-sm">إعادة المحاولة</button>
            ) : (
              <button onClick={() => navigator.clipboard.writeText(machineId)} className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">نسخ</button>
            )}
            {deviceIdError && (
              <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                تعذّر قراءة معرّف الجهاز، فمش هينفع تولّد كود تفعيل. اضغط «إعادة المحاولة»، ولو المشكلة استمرت أعد تشغيل التطبيق.
              </p>
            )}
          </div>
        </div>
        {/* E111: الخانة والزرار مش جوه شرط licenseValid. أثناء التجربة
            licenseValid = true، فالمحل اللي دفع في أول يوم مالوش مكان يدخل
            فيه الكود. وبعد التفعيل كمان لازم يقدر يعيد الإدخال أو ينقل الترخيص. */}
        {(
          <>
            {/* سبب رفض الترخيص عند الإقلاع: منتهي / جهاز آخر / توقيع — مش رسالة عامة */}
            {(() => {
              const warn = getLastLicenseWarning();
              if (!warn) return null;
              return <div data-testid="license-warning" className="text-xs text-amber-700 dark:text-amber-300 mb-2">{warn}</div>;
            })()}
            <input value={licenseCode} onChange={e => setLicenseCode(e.target.value)} placeholder="أدخل كود التفعيل"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <button onClick={handleActivate} className="bg-secondary text-white px-5 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
              تفعيل
            </button>
            <p className="text-xs text-slate-400">اطلب كود التفعيل من البائع بعد إرسال Machine ID. اطلب كود التفعيل من البائع باستخدام Machine ID</p>
            {/* إلغاء التفعيل على الجهاز ده: لنقل الترخيص لجهاز آخر */}
            <button
              data-testid="license-clear"
              onClick={handleClearActivation}
              className="text-xs text-red-600 dark:text-red-400 underline mt-1"
            >
              إلغاء التفعيل على هذا الجهاز (لنقل الترخيص لجهاز آخر)
            </button>
            {/* U-014: نقل برمز موقّع — الأصلي بيتعطّل عند الإصدار */}
            {isCapacitorNative() && (
              <div data-testid="license-transfer" className="pt-3 border-t border-slate-100 dark:border-slate-700 space-y-2">
                <p className="text-sm font-medium">نقل الترخيص لجهاز جديد برمز موقّع</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  إصدار الرمز بيعطّل الترخيص على الجهاز ده فورًا وبيحسب نقلة من الحد الأقصى.
                  على الجهاز الجديد ادخل كود التفعيل ورمز النقل مع بعض خلال ٣٠ يوم، وكل رمز بيستعمل مرة واحدة.
                  لو النقلة ما تمتش، نفس الرمز مع الكود هنا بيرجّع التفعيل. بلا خادم، الرمز ما بيبطلش نسخة على جهاز ما أصدرش رمزًا أصلاً.
                </p>
                <button
                  data-testid="license-transfer-issue"
                  onClick={async () => {
                    if (!window.confirm('إصدار رمز نقل هيعطّل الترخيص على الجهاز ده فورًا ويحسب نقلة. تكمل؟')) return;
                    const res = await issueLicenseTransfer();
                    if (res.token) setTransferToken(res.token);
                    appAlert(res.message);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-sm"
                >
                  إصدار رمز نقل وتعطيل هذا الجهاز
                </button>
                {transferToken && (
                  <div className="flex gap-2">
                    <input readOnly value={transferToken} className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-xs font-mono" />
                    <button onClick={() => navigator.clipboard.writeText(transferToken)} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">نسخ الرمز</button>
                  </div>
                )}
                <input
                  value={redeemToken} onChange={e => setRedeemToken(e.target.value)}
                  placeholder="رمز النقل من الجهاز القديم (AGRIT1.…)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent text-xs font-mono"
                />
                <button
                  data-testid="license-transfer-redeem"
                  onClick={async () => {
                    if (!licenseCode.trim()) { appAlert('ادخل كود التفعيل في خانته فوق الأول، وبعدين استعمل رمز النقل.'); return; }
                    const res = await redeemLicenseTransfer(redeemToken, licenseCode, machineId);
                    appAlert(res.message);
                    if (res.ok) { setRedeemToken(''); setLicenseCode(''); }
                  }}
                  className="px-4 py-2 rounded-xl bg-secondary text-white text-sm"
                >
                  استعمال رمز النقل والتفعيل
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
