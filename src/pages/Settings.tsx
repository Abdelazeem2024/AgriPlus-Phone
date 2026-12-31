import { useState, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../store/AppContext';
import { licenseBadge } from '../lib/licenseDisplay';
import { deleteChunkedLocal, readChunkedLocal, chunkedLocalBytes, isChunkKey } from '../lib/chunkedLocalBackup';
import { getEncryptionWarning } from '../lib/atRestCrypto';
import { backupEnvelopeNeedsPassword } from '../lib/backupEnvelope';
import { stringifyJsonParts } from '../lib/jsonParts';
import { planPaidInvoiceArchive, paidInvoiceArchiveCutoff, isPaidInvoiceArchive, mergePaidInvoiceArchive, verifyPaidInvoiceArchiveText } from '../lib/archiveData';
import { Filesystem, Encoding } from '@capacitor/filesystem';
import { exportBackupFileParts, previewImportText, importFromData, describeImportPreview, getDataCeilingState, getStorageMode, getLastLegacyLinkReport, getLastLicenseWarning, getClockMark, listCorruptRescueKeys, flushToSqlite } from '../db/storage';
import { verifyIntegrity } from '../lib/dataIntegrity';
import { importFileTooLarge, importTooLargeMessage } from '../db/importValidation';
import { buildDiagnostics } from '../lib/errorLog';
import { isCapacitorNative } from '../db/capacitorDb';
import { exportBackupMobileParts, writeArchiveFileVerified } from '../lib/mobileExport';
import { saveFileOnDevice } from '../lib/saveFile';
import { sanitizeExportFilename } from '../lib/shareIo';
import { getMobileDeviceId } from '../lib/mobileDeviceId';
import { hashPin, isValidPin, describePinProblem, verifyPin, writeLockMarker } from '../lib/appLock';
import { listUnknownCostIssues } from '../lib/unknownCostFix';
import { writePreUpdateBackup, listUpdateBackupFiles, readUpdateBackupFile, deleteUpdateBackupFile, type UpdateBackupFileInfo } from '../lib/updateSafety';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { Download, Upload, Save, Key, Image as ImageIcon, Trash2 } from 'lucide-react';
import { appAlert, appConfirm, appPromptPassword } from '../lib/dialogs';
import { localDateString } from '../lib/utils';
import { profitGateLocked, useProfitGateLocked, PROFIT_LOCKED_LABEL } from '../lib/profitGate';
import { copyText, COPY_FAILED_MESSAGE } from '../lib/clipboard';
import AIVoiceSettings from '../components/AIVoiceSettings';
import { convertLogoToPng, isSupportedLogoMime, LOGO_FORMAT_MESSAGE } from '../lib/logoImage';
import { runOnceInFlight, tryBeginInFlight, endInFlight } from '../lib/duplicateWrite';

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
  // M-082: قفل تصدير التشخيص ضد الدوسة المزدوجة
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false);
  const exportingDiagnosticsRef = useRef(false);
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
  // B5/F-04: سؤال التحديث ظاهر ومستني موافق/لاحقًا
  const [updatePrompt, setUpdatePrompt] = useState(false);
  // U-21: الفحص التلقائي حماية صامتة بلا مفتاح ولا نص.
  // U-014: رمز نقل الترخيص الموقّع
  const [transferToken, setTransferToken] = useState('');
  const [redeemToken, setRedeemToken] = useState('');
  // U-023/029/098: تصحيح تكلفة مجهولة قديمة
  const [unknownFixId, setUnknownFixId] = useState('');
  const [unknownFixCost, setUnknownFixCost] = useState('');
  const [unknownFixRatio, setUnknownFixRatio] = useState('');
  const [unknownFixSource, setUnknownFixSource] = useState('');
  const unknownCostIssues = useMemo(() => listUnknownCostIssues(data), [data]);
  // U-05: تصحيح التكلفة المجهولة خلف بوابة أرباح مفتوحة (إخفاء + رفض متجر)
  const profitLocked = useProfitGateLocked(data.settings);
  // U-19: تأكيد نسخ فعلي بس
  const [copiedField, setCopiedField] = useState('');
  const copyWithFeedback = async (field: string, text: string) => {
    const res = await copyText(text);
    if (res.ok) {
      setCopiedField(field);
      setTimeout(() => setCopiedField(''), 2000);
    } else {
      setCopiedField('');
      appAlert(COPY_FAILED_MESSAGE);
    }
  };
  // U-16: بعد الانتهاء الإعدادات = تفعيل + تصدير + استرجاع بس.
  const licenseExpired = !licenseValid && trialDaysLeft <= 0;
  /**
   * B5/F-04 (نص المالك حرفياً): «البحث عن تحديثات» ⇒ «جاري البحث» ⇒
   * أحدث نسخة: «أنت على أحدث نسخة من البرنامج» / فيه أحدث:
   * «يوجد تحديث، هل تريد التحديث الآن؟» موافق/لاحقًا ⇒ موافق تنزيل وتثبيت
   * مباشرة. لا نص زائد في المسار ده.
   */
  const runUpdateFlowInner = async (install: boolean) => {
    setUpdateBusy(true);
    setUpdateMsg(install ? '' : 'جاري البحث');
    setUpdatePrompt(false);
    setUpdateNeedsPermission(false);
    if (!install) setUpdateVersion(null);
    try {
      const au: any = await import('../lib/appUpdate');
      // AGP-095: نسخة البيانات قبل أي تثبيت (من الذاكرة بعد تفريغ الحفظ)
      au.setUpdateSafetyWriter(async () => {
        await flushToSqlite().catch(() => false);
        return writePreUpdateBackup(data);
      });
      const res = await au.runManualUpdateCheck({
        currentVersionCode: au.currentVersionCode(),
        autoInstall: install,
        // U-21: تنزيل صامت بلا نسبة — نص المالك بس
        onProgress: () => {}
      });
      if (res.state === 'manifest-404') {
        setUpdateMsg('تعذّر البحث عن تحديثات دلوقتي.');
        return;
      }
      if ((res as any).offline) {
        setUpdateMsg('تعذّر البحث عن تحديثات دلوقتي.');
        return;
      }
      setUpdateNeedsPermission(!!(res as any).needsPermission);
      setUpdateVersion(res.manifest ? res.manifest.versionCode : null);
      if (!install && res.state === 'available') {
        setUpdateMsg('');
        setUpdatePrompt(true);
        return;
      }
      const map: Record<string, string> = {
        disabled: 'تعذّر البحث عن تحديثات دلوقتي.',
        none: 'أنت على أحدث نسخة من البرنامج',
        available: (res as any).needsPermission
          ? 'محتاج إذن التثبيت من إعدادات النظام.'
          : 'تعذّر بدء التحديث. جرّب تاني.',
        rejected: 'تعذّر التحديث.',
        'installed-pending': 'كمّل التثبيت من شاشة النظام.'
      };
      setUpdateMsg(map[res.state] || res.state);
    } catch (e: any) {
      setUpdateMsg('تعذّر التحديث.');
    } finally {
      setUpdateBusy(false);
    }
  };
  const runUpdateFlow = (install: boolean) => runOnceInFlight('settings-update-flow', () => runUpdateFlowInner(install), [install]).catch(e => appAlert(e?.message || 'فيه عملية تحديث شغالة دلوقتي — استنى وجرّب تاني.'));
  const checkForUpdates = () => { void runUpdateFlow(false); };
  const confirmUpdate = () => { void runUpdateFlow(true); };

  /** AGP-093: فتح شاشة «تثبيت تطبيقات غير معروفة» — الدالة كانت بلا أي مستدعي */
  const openInstallPermission = async () => {
    try {
      const au: any = await import('../lib/appUpdate');
      const r = await au.openInstallSettings();
      setUpdateMsg(r.ok
        ? 'اسمح بالتثبيت، وبعدين اضغط «البحث عن تحديثات» تاني.'
        : 'تعذّر فتح إعدادات التثبيت.');
    } catch (e: any) {
      setUpdateMsg('تعذّر فتح إعدادات التثبيت.');
    }
  };

  /** B5/F-04 «لاحقًا»: تأجيل الإشعار أسبوع بصمت — الفحص اليدوي يفضل شغال */
  const laterUpdate = async () => {
    if (updateVersion) {
      const au: any = await import('../lib/appUpdate');
      au.snoozeVersion(updateVersion);
    }
    setUpdatePrompt(false);
    setUpdateMsg('');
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
        if (file?.data) {
          // M-077: تحويل PNG وقت الرفع، وصيغة مش مدعومة رسالتها صريحة
          if (!isSupportedLogoMime(file.mimeType)) { appAlert(LOGO_FORMAT_MESSAGE); return; }
          const png = await convertLogoToPng(`data:${file.mimeType};base64,${file.data}`);
          setForm({ ...form, logo: png });
        }
      } catch (e: any) {
        if (e?.message?.toLowerCase().includes('cancel')) return; // المستخدم ألغى — ليس خطأً
        appAlert('تعذّر اختيار الشعار: ' + (e?.message || 'خطأ غير معروف'));
      }
      return;
    }
    // سطح المكتب: عنصر اختيار ملف عادي (يعمل بشكل طبيعي تماماً هنا)
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!isSupportedLogoMime(file.type)) { appAlert(LOGO_FORMAT_MESSAGE); return; }
      const reader = new FileReader();
      reader.onload = async () => {
        try { setForm({ ...form, logo: await convertLogoToPng(reader.result as string) }); }
        catch { appAlert(LOGO_FORMAT_MESSAGE); }
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const handleRemoveLogo = () => setForm({ ...form, logo: undefined });

  const handleExportInner = async (mode: 'plain' | 'encrypted' | 'plain-json' = 'plain') => {
    // M-002: النسخة الشاملة شايلة كل التكاليف — نفس بوابة الأرباح
    if (profitGateLocked(data.settings)) {
      appAlert(`${PROFIT_LOCKED_LABEL} — افتح صفحة الأرباح بكلمة المرور الأول وبعدها صدّر النسخة الشاملة.`);
      return;
    }
    try {
      let password: string | undefined;
      if (mode === 'encrypted') {
        if (!data.settings?.profitPassword) {
          appAlert('مفيش كلمة سر للبرنامج — النسخة المشفرة بتتشفر بيها ومش بتتكتب صريحة. حط كلمة سر للأرباح الأول.');
          return;
        }
        const entered = await appPromptPassword('اكتب كلمة سر البرنامج لتشفير النسخة:');
        if (entered == null) return;
        password = entered;
      }
      if (mode === 'plain-json' && !appConfirm(
        'JSON الصريح شامل حرفياً كل حاجة (تفعيل وكلمات سر) ومقروء لأي حد يوصله. تكمل؟')) return;
      const jsonParts = await exportBackupFileParts(mode, { password });
      const label = mode === 'encrypted' ? 'نسخة-مشفرة' : mode === 'plain-json' ? 'نسخة-صريحة' : 'نسخة-احتياطية';
      const filename = sanitizeExportFilename(`${label}-${localDateString()}.json`, 'نسخة-احتياطية.json');
      if (isCapacitorNative()) {
        setExporting(true);
        try {
          const res = await exportBackupMobileParts(jsonParts, filename);
          if (!res.success && !res.canceled) {
            appAlert('تعذّر تصدير النسخة الاحتياطية: ' + (res.message || 'خطأ غير معروف'));
          }
        } finally { setExporting(false); }
        return;
      }
      const blob = new Blob(jsonParts, { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      appAlert('تعذّر تصدير النسخة الاحتياطية: ' + (e?.message || 'خطأ غير معروف'));
    }
  };

  const handleExport = (mode: 'plain' | 'encrypted' | 'plain-json' = 'plain') => runOnceInFlight('settings-export', () => handleExportInner(mode), [mode]).catch(e => appAlert(e?.message || 'فيه تصدير شغال دلوقتي — استنى وجرّب تاني.'));
  const handleArchiveInner = async () => {
    if (!data.settings?.archivePaidInvoicesAfter3YearsEnabled) {
      appAlert('فعّل أولًا: هل تريد مسح الفواتير التي مر عليها ثلاث سنوات وتم سداد قيمتها كاملة فقط للحفاظ على سرعة البرنامج؟ موافق / غير موافق');
      return;
    }
    const cutoff = paidInvoiceArchiveCutoff();
    let plan;
    try { plan = planPaidInvoiceArchive(data, cutoff); }
    catch (e: any) { appAlert(e?.message || 'الأرشفة اترفضت.'); return; }
    if (!plan.invoiceIds.length) { appAlert('مفيش فواتير مر عليها ثلاث سنوات وتم سداد قيمتها كاملة.'); return; }
    const expensesNote = (plan.expensesArchived
      ? `\nمصروفات الفترة (${plan.counts.expenses} بإجمالي ${plan.archive.totals.expenses}) هتتأرشف معاها لأن الفترة مقفولة كاملة، وترجع مع الاسترجاع.`
      : '')
      + (plan.oldExpensesKept
        ? `\n⚠️ مصروفات قديمة أو بلا تاريخ (${plan.oldExpensesKept}) هتفضل في البرنامج — ربح الفترة القديمة في التقارير هيبقى ناقص مبيعات المؤرشف.`
        : '');
    if (!appConfirm(`هيتأرشف ${plan.invoiceIds.length} فاتورة مسددة كاملة مر عليها ثلاث سنوات أو أكثر، بإجمالي ${plan.archive.totals.sales}، قبل ${cutoff}.\nبيانات العملاء لن تُحذف، وأثر الأرصدة 0.00، لكن مبيعات وربح الفترة هيخرجوا من تقارير البرنامج ويعيشوا في ملف الأرشيف.${expensesNote}\nالخطوة الجاية: حفظ ملف الأرشيف والتحقق منه أولًا — لو ألغيتها أو التحقق فشل الأرشفة بتقف ومفيش حذف.`)) return;
    try {
      const archiveParts = stringifyJsonParts(plan.archive);
      const filename = sanitizeExportFilename(`أرشيف-فواتير-مسددة-قبل-${cutoff}.json`, 'أرشيف-فواتير.json');
      if (isCapacitorNative()) {
        // E1038/D2: كتابة + قراءة راجعة من القرص + تحقق أعداد/إجماليات/
        // بصمة قبل الحذف — فشل التحقق يعني مفيش حذف أصلًا.
        const res = await writeArchiveFileVerified(archiveParts, filename,
          text => verifyPaidInvoiceArchiveText(text, plan.archive));
        if (!res.success) { appAlert(res.canceled ? 'الأرشفة وقفت — ملف الأرشيف ما اتحفظش، ولم يتم حذف أي فاتورة.' : (res.message || 'تعذّر حفظ ملف الأرشيف — لم يتم حذف أي فاتورة.')); return; }
      } else {
        // الويب ما يقدرش يقرأ الملف المنزّل راجعًا: الأجزاء بتتحقق
        // بإعادة تحليلها قبل التنزيل، وبعده تأكيد صريح إن الملف نزل.
        const verdict = verifyPaidInvoiceArchiveText(archiveParts.join(''), plan.archive);
        if (!verdict.ok) { appAlert('الأرشفة وقفت — التحقق من ملف الأرشيف فشل: ' + (verdict.message || '') + ' — لم يتم حذف أي فاتورة.'); return; }
        const blob = new Blob(archiveParts, { type: 'application/json' });
        const url = URL.createObjectURL(blob); const a = document.createElement('a');
        a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
        if (!appConfirm('ملف الأرشيف اتنزّل فعلًا وموجود عندك؟ لو أيوه دوس موافق عشان الفواتير تتمسح من البرنامج. لو الملف ما نزلش دوس إلغاء ومفيش حذف.')) return;
      }
      const result = await importFromData(plan.remaining, { acknowledgeMissing: true, acknowledgeLocks: true });
      if (result.success) { appAlert(`الأرشفة تمت: ${plan.invoiceIds.length} فاتورة، وبيانات العملاء والأرصدة زي ما هي.`); window.location.reload(); }
      else appAlert('الأرشفة ما اتطبقتش: ' + result.message);
    } catch (e: any) { appAlert('الأرشفة وقفت: ' + (e?.message || 'خطأ غير معروف')); }
  };
  const handleArchive = () => runOnceInFlight('settings-archive', () => handleArchiveInner(), []);
  const runImportFlowInner = async (rawJson: string) => {
    // Band B/U-02: حجم قبل فك/تحليل، فك مرة واحدة، معاينة من نفس الكائن
    if (importFileTooLarge(rawJson.length)) {
      appAlert(importTooLargeMessage(rawJson.length));
      return;
    }
    try {
      const parsedArchive = JSON.parse(rawJson);
      if (isPaidInvoiceArchive(parsedArchive)) {
        const merged = mergePaidInvoiceArchive(data, parsedArchive);
        if (!appConfirm(`استرجاع أرشيف فيه ${parsedArchive.invoices.length} فاتورة بإجمالي ${parsedArchive.totals?.sales ?? ''} قبل ${parsedArchive.cutoff ?? ''}؟ هيتدمج مع البيانات الحالية من غير حذف أو استبدال، وبيانات العملاء الحالية لن تتغير.${merged.rejectedDuplicates ? `\n${merged.rejectedDuplicates} سجل مكرر موجود حاليًا هيتخطى ومش هيتكرر.` : ''}${merged.repairedProducts?.length ? `\n${merged.repairedProducts.length} صنف محذوف مستنداته في الأرشيف هيتعاد إنشاؤه متوقفًا (${merged.repairedProducts.map((p: any) => p.name).join('، ')}).` : ''}\nملحوظة: الفواتير المسترجعة قديمة ومسددة، فهتبقى مؤهلة للأرشفة تاني لو شغّلت الأرشفة بعد كده.`)) return;
        const result = await importFromData(merged.data, { acknowledgeMissing: true, acknowledgeLocks: true });
        if (result.success) { appAlert(`تم استرجاع الأرشيف: أُضيف ${merged.counts.invoices} فاتورة${merged.counts.expenses ? ` و${merged.counts.expenses} مصروف فترة` : ''}${merged.rejectedDuplicates ? `، وتخطّى ${merged.rejectedDuplicates} سجل مكرر` : ''}${merged.repairedProducts?.length ? `، وأُعيد إنشاء ${merged.repairedProducts.length} صنف محذوف متوقفًا` : ''}.`); window.location.reload(); }
        else appAlert('استرجاع الأرشيف ما اتطبقش: ' + result.message);
        return;
      }
    } catch (e: any) {
      if (rawJson.includes('agri-plus-paid-invoice-archive')) { appAlert('ملف الأرشيف تالف أو غير صالح — لم يتم تغيير أي حاجة.'); return; }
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
    if (!preview.success) { appAlert(preview.message); return; }
    const unsignedNote = preview.unsigned
      ? '\n\n⚠️ الملف بلا بصمة تحقق (نسخة قديمة أو معدَّلة يدوياً) — اتأكد إنه من مصدرك قبل الموافقة.'
      : '';
    const ok = appConfirm(describeImportPreview(
      preview.incoming!, preview.current!, preview.present,
      preview.lockChanges, preview.ceilingMessage, preview.warnings) + unsignedNote);
    if (!ok) return;
    const result = await importFromData(preview.data, {
      acknowledgeMissing: true, acknowledgeLocks: true
    });
    if (result.success) {
      appAlert(`${result.message}\nعملاء: ${result.summary?.customers}\nأصناف: ${result.summary?.products}`);
      window.location.reload();
    } else appAlert(result.message);
  };

  const runImportFlow = (rawJson: string) => runOnceInFlight('settings-import-flow', () => runImportFlowInner(rawJson), [rawJson.length, rawJson]).catch(e => appAlert(e?.message || 'فيه استيراد شغال دلوقتي — استنى وجرّب تاني.'));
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

  const handleImportMobileInner = async () => {
    try {
      // Band B/U-02: الحجم بيتفحص قبل قراءة الملف — ملف أجنبي ضخم
      // بيترفض من غير ما يتحمّل في الذاكرة أصلاً.
      const result = await FilePicker.pickFiles({ types: ['application/json'], readData: false, limit: 1 });
      const file: any = result.files?.[0];
      if (!file) { appAlert('لم يتم اختيار أي ملف'); return; }
      if (typeof file.size === 'number' && importFileTooLarge(file.size)) {
        appAlert(importTooLargeMessage(file.size));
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
        appAlert('تعذّر قراءة الملف المختار من مكانه — جرّب تنقله لمجلد المستندات وتختاره تاني.');
        return;
      }
      await runImportFlow(jsonStr);
    } catch (e: any) {
      if (e?.message?.includes('cancel')) return;
      appAlert('تعذّر استيراد الملف: ' + (e?.message || 'خطأ غير معروف'));
    }
  };

  // إلغاء التفعيل: مسار صريح (مش حفظ بكود فاضي). بيطلب تأكيد، وبيمسح
  // سجل التفعيل وصف الترخيص، ويسيب معرّف الجهاز زي ما هو.
  const handleImportMobile = () => runOnceInFlight('settings-import-mobile', () => handleImportMobileInner(), []);
  const handleClearActivationInner = async () => {
    if (!appConfirm('إلغاء التفعيل على هذا الجهاز؟ البرنامج هيرجع لوضع التجربة، وتقدر تفعّله تاني بنفس الكود.')) return;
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

  const handleClearActivation = () => runOnceInFlight('settings-clear-activation', () => handleClearActivationInner(), []);
  const handleActivateInner = async () => {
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
  const handleActivate = () => runOnceInFlight('settings-activate', () => handleActivateInner(), [licenseCode, machineId]).catch(e => appAlert(e?.message || 'فيه تفعيل شغال دلوقتي — استنى وجرّب تاني.'));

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

      {/* U-21: زر البحث وسؤال موافق/لاحقًا بس — الحماية صامتة */}
      {!licenseExpired && (
      <div className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 space-y-2">
        {isCapacitorNative() && (<>
        <div className="flex flex-wrap gap-2">
          <button onClick={checkForUpdates} disabled={updateBusy} data-testid="check-for-updates"
            className="px-4 py-2.5 rounded-xl bg-secondary text-white text-sm disabled:opacity-60">
            البحث عن تحديثات
          </button>
          {updateNeedsPermission && (
            <button onClick={openInstallPermission}
              className="px-4 py-2.5 rounded-xl bg-slate-200 text-slate-900 dark:bg-slate-700 dark:text-slate-100 text-sm font-bold">
              فتح إعدادات التثبيت
            </button>
          )}
        </div>
        {updatePrompt && (
          <div data-testid="update-prompt" className="space-y-2">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">يوجد تحديث، هل تريد التحديث الآن؟</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={confirmUpdate} disabled={updateBusy} data-testid="update-confirm"
                className="px-4 py-2.5 rounded-xl bg-secondary text-white text-sm disabled:opacity-60">
                موافق
              </button>
              <button onClick={laterUpdate} disabled={updateBusy} data-testid="update-later"
                className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100 text-sm font-bold">
                لاحقًا
              </button>
            </div>
          </div>
        )}
        {updateMsg && <p className="text-xs text-slate-600 dark:text-slate-300">{updateMsg}</p>}
        </>)}
      </div>
      )}

      <div>
        <h2 className="text-2xl font-bold">الإعدادات</h2>
        {licenseExpired && (
          <p data-testid="settings-license-restricted" className="text-sm text-amber-700 dark:text-amber-300 mt-1">
            انتهى الترخيص/التجربة — المتاح هنا: التفعيل والتصدير والاسترجاع بس.
          </p>
        )}
      </div>

      {msg && <div className="bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300 px-4 py-2 rounded-xl text-sm">{msg}</div>}

      {!licenseExpired && (<>
      {/* Company */}
      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700 space-y-4">
        <h3 className="font-bold">بيانات المحل</h3>

        <div>
          <label className="text-xs text-slate-600 dark:text-slate-300 block mb-2">شعار المحل</label>
          <div className="flex items-center gap-3">
            {form.logo ? (
              <img src={form.logo} alt="الشعار" className="w-16 h-16 rounded-xl object-contain border border-slate-200 dark:border-slate-600" style={{ background: '#ffffff' }} />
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

        <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="اسم المحل"
          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
        <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="رقم الهاتف"
          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
        <input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="العنوان"
          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
        <label className="block">
          <span className="text-xs text-slate-600 dark:text-slate-300 block mb-1">العملة</span>
          <input value={form.currency || ''} onChange={e => setForm({ ...form, currency: e.target.value })} placeholder="ج.م"
            data-testid="settings-currency"
            className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
        </label>

        <button onClick={handleSave} className="flex items-center gap-2 bg-secondary text-white px-5 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
          <Save className="w-4 h-4" /> حفظ الإعدادات
        </button>
      </div>

      </>)}

      {/* Backup */}
      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700 space-y-4">
        <h3 className="font-bold">النسخ الاحتياطي والاستيراد</h3>
        <p className="text-xs text-amber-700 dark:text-amber-300">⚠️ ملف شامل حرفياً وحساس (تفعيل وكلمات سر وإعدادات) — احفظه في مكان آمن وما تشاركهوش.</p>
        {(() => {
          const ceiling = getDataCeilingState(data);
          const encWarning = getEncryptionWarning();
          return (<>
            {ceiling.message && (
              <p data-testid="data-ceiling-warning" className="text-xs text-red-700 dark:text-red-300 font-medium">{ceiling.message}</p>
            )}
            {encWarning && (
              <p data-testid="encryption-warning" className="text-xs text-red-700 dark:text-red-300 font-medium">{encWarning.message}</p>
            )}
          </>);
        })()}
        <div className="flex flex-wrap gap-3">
          {/* M-056 (قرار المالك): التصدير مفتوح حتى بعد انتهاء الترخيص */}
          <button onClick={() => handleExport('plain')} disabled={exporting} className="flex items-center gap-2 bg-slate-800 text-white px-4 py-2.5 rounded-xl text-sm hover:bg-slate-700 disabled:opacity-50">
            <Download className="w-4 h-4" /> نسخة عادية مضغوطة
          </button>
          <button onClick={() => handleExport('encrypted')} disabled={exporting} className="flex items-center gap-2 bg-slate-800 text-white px-4 py-2.5 rounded-xl text-sm hover:bg-slate-700 disabled:opacity-50">
            <Download className="w-4 h-4" /> نسخة مشفرة بكلمة سر البرنامج
          </button>
          <button onClick={() => handleExport('plain-json')} disabled={exporting} className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 px-4 py-2.5 rounded-xl text-sm hover:bg-slate-200 dark:hover:bg-slate-600 disabled:opacity-50">
            <Download className="w-4 h-4" /> JSON صريح
          </button>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" data-testid="archive-paid-3-years" checked={!!data.settings?.archivePaidInvoicesAfter3YearsEnabled}
              onChange={e => updateSettings({ archivePaidInvoicesAfter3YearsEnabled: e.target.checked })} className="w-5 h-5 accent-secondary" />
            هل تريد مسح الفواتير التي مر عليها ثلاث سنوات وتم سداد قيمتها كاملة فقط للحفاظ على سرعة البرنامج؟ موافق / غير موافق
          </label>
          <button onClick={handleArchive} disabled={exporting} className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 px-4 py-2.5 rounded-xl text-sm hover:bg-slate-200 dark:hover:bg-slate-600 disabled:opacity-50">
            أرشفة الفواتير المسددة بعد 3 سنوات
          </button>
          {!licenseExpired && (<button
            disabled={exportingDiagnostics}
            onClick={async () => {
              if (exportingDiagnosticsRef.current) return;
              // U-23: تحذير قبل المشاركة — راجعه قبل ما تبعته لغريب
              if (!appConfirm('ملف التشخيص فيه نسخة البرنامج وأعداد البيانات وآخر الأخطاء بعد تنقية الأسماء والمبالغ والمسارات. راجعه بنفسك قبل ما تشاركه مع أي حد غريب. تكمل التصدير؟')) return;
              exportingDiagnosticsRef.current = true;
              setExportingDiagnostics(true);
              try {
                // U-037: كان Blob + a.download بلا مسار هاتف (صامت في WebView) —
                // نفس مسار الحفظ الموحّد: Filesystem + Share على الهاتف
                const json = buildDiagnostics(data, { storageMode: getStorageMode() });
                const filename = `ملف-تشخيص-${localDateString()}.json`;
                const res = await saveFileOnDevice(filename, json, { mime: 'application/json' });
                if (!res.success && !res.canceled) {
                  appAlert('تعذّر تصدير التشخيص: ' + (res.message || 'خطأ غير معروف'));
                }
              } finally {
                exportingDiagnosticsRef.current = false;
                setExportingDiagnostics(false);
              }
            }}
            className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 px-4 py-2.5 rounded-xl text-sm hover:bg-slate-200 dark:hover:bg-slate-600 disabled:opacity-50"
          >
            <Download className="w-4 h-4" /> {exportingDiagnostics ? 'جاري التصدير' : 'تصدير التشخيص'}
          </button>)}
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
              <Upload className="w-4 h-4" /> استيراد نسخة
            </button>
          ) : (
            <label className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 px-4 py-2.5 rounded-xl text-sm cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-600">
              <Upload className="w-4 h-4" /> استيراد نسخة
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
              <p className="text-xs text-slate-600 dark:text-slate-300">للاسترجاع على نفس الجهاز.</p>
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
                        let res: any = await restoreSafetyBackup(b.key);
                        if (!res.success && res.needsPassword) {
                          const entered = await appPromptPassword('النسخة دي مشفرة بكلمة سر البرنامج. اكتبها:');
                          if (entered == null) return;
                          res = await restoreSafetyBackup(b.key, { password: entered });
                        }
                        if (!res.success && res.needsAcknowledgement && res.lockChanges?.length) {
                          if (!appConfirm('الاسترجاع هيبدّل الأقفال دي:\n' + res.lockChanges.map((l: string) => '• ' + l).join('\n'))) return;
                          res = await restoreSafetyBackup(b.key, { acknowledgeLocks: true });
                        }
                        appAlert(res.success ? 'تم الاسترجاع' : ('تعذّر الاسترجاع: ' + res.message));
                        if (res.success) window.location.reload();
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
              if (isChunkKey(k)) continue;
              const kind = kinds.find(x => k.startsWith(x.prefix) && k !== `${x.prefix}latest`);
              if (kind) items.push({ key: k, label: kind.label, bytes: chunkedLocalBytes(localStorage, k) });
            }
          } catch { /* تخزين مقفول — القايمة فاضية */ }
          for (const k of listCorruptRescueKeys()) {
            let bytes = 0;
            try { bytes = chunkedLocalBytes(localStorage, k); } catch { /* ignore */ }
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
              <div className="space-y-1 max-h-48 overflow-auto">
                {items.map(b => (
                  <div key={b.key} className="flex items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2">
                    <span>{b.label}{stampOf(b.key) ? ` · ${stampOf(b.key)}` : ''} · {Math.round(b.bytes / 1024)} ك.ب</span>
                    <span className="flex gap-1 shrink-0">
                      <button
                        data-testid="restore-rescue-backup"
                        onClick={async () => {
                          let raw: string | null = null;
                          try { raw = readChunkedLocal(localStorage, b.key); } catch { /* ignore */ }
                          if (!raw) { appAlert('النسخة دي مش موجودة على الجهاز.'); return; }
                          // تأكيد واحد بس: نص معاينة الاستيراد بأرقام النسخة مقابل الحالي
                          await runImportFlow(raw);
                          setRescueRefresh(x => x + 1);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-200 text-slate-900 dark:bg-slate-700 dark:text-slate-100 font-bold"
                      >
                        استرجاع
                      </button>
                      {!licenseExpired && (<button
                        data-testid="delete-rescue-backup"
                        onClick={() => {
                          if (!appConfirm(`حذف «${b.label}» نهائياً من الجهاز؟ دي ممكن تكون النسخة الوحيدة من بيانات قديمة، والحذف بيحرّر مساحة بس.`)) return;
                          try { deleteChunkedLocal(localStorage, b.key); } catch { /* ignore */ }
                          setRescueRefresh(x => x + 1);
                        }}
                        className="px-2 py-1 rounded-lg bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-100 font-bold"
                      >
                        حذف
                      </button>)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* U-039: ملفات ما قبل التحديث في مجلد التطبيق (Directory.Data) —
            كانت بتتراكم بلا سرد ولا استرجاع، ولو التخزين المحلي اتمسح بقت
            يتيمة. الاسترجاع بمعاينة الاستيراد نفسها، والحذف صريح. */}
        {updateBackupFiles.length > 0 && (
          <div data-testid="update-backup-files" className="pt-2 border-t border-slate-100 dark:border-slate-700 space-y-2">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">نسخ ملفات قبل التحديث ({updateBackupFiles.length})</p>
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
                      className="px-2 py-1 rounded-lg bg-slate-200 text-slate-900 dark:bg-slate-700 dark:text-slate-100 font-bold"
                    >
                      استرجاع
                    </button>
                    {!licenseExpired && (<button
                      data-testid="delete-update-backup-file"
                      onClick={async () => {
                        if (!appConfirm('حذف نسخة ما قبل التحديث دي نهائياً من الجهاز؟ دي ممكن تكون النسخة الوحيدة من بيانات قديمة، والحذف بيحرّر مساحة بس.')) return;
                        if (await deleteUpdateBackupFile(b.name)) {
                          setUpdateBackupFiles(await listUpdateBackupFiles());
                        } else {
                          appAlert('تعذّر حذف النسخة.');
                        }
                      }}
                      className="px-2 py-1 rounded-lg bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-100 font-bold"
                    >
                      حذف
                    </button>)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}


        {!licenseExpired && isCapacitorNative() && (
          <label className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-700 cursor-pointer">
            <div>
              <p className="text-sm font-medium">نسخة احتياطية تلقائية يومية</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">شاملة حرفياً — مشفرة بكلمة سر البرنامج، ولو مفيش كلمة سر بتتحفظ عادية مع تنبيه مرة واحدة. الاستثناء الوحيد: مسودة فاتورة لسه ما اتحفظتش، دي على الجهاز ده بس ومش بتسافر في النسخ.</p>
              {/* B1/M-040: اليومية في مجلد المستندات العام (Documents/AgriPlus-Backups) مش Android/data */}
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">مكانها: مجلد المستندات (AgriPlus-Backups) — بتتمسح مع حذف البرنامج.</p>
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">قبل الحذف: نسخة احتياطية برّه الجهاز.</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                آخر نسخة: {data.settings?.lastMobileBackupDate || 'لم تُؤخذ بعد'}
              </p>
              {data.settings?.mobileAutoBackupEnabled !== false && !data.settings?.profitPassword && (
                <p data-testid="daily-backup-no-password-warning" className="text-xs text-red-600 dark:text-red-400 mt-0.5">⚠️ النسخ اليومي هيتحفظ عادي من غير كلمة مرور لحد ما تعيّن كلمة سر الأرباح.</p>
              )}
            </div>
            <input
              type="checkbox"
              checked={data.settings?.mobileAutoBackupEnabled !== false}
              onChange={e => updateSettings({ mobileAutoBackupEnabled: e.target.checked })}
              className="w-5 h-5 accent-secondary shrink-0"
            />
          </label>
        )}

        {!licenseExpired && isCapacitorNative() && (
          <label className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-700 cursor-pointer">
            <div>
              <p className="text-sm font-medium">قفل عند فتح التطبيق (بصمة أو قفل الشاشة)</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">عند كل فتح.</p>
            </div>
            <input
              type="checkbox"
              checked={data.settings?.biometricLockEnabled === true}
              onChange={e => { updateSettings({ biometricLockEnabled: e.target.checked }); void writeLockMarker(e.target.checked, data.settings?.appLockPinHash); }}
              className="w-5 h-5 accent-secondary shrink-0"
            />
          </label>
        )}

        {!licenseExpired && isCapacitorNative() && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-700 space-y-2">
            <p className="text-sm font-medium">رقم سري بديل للقفل</p>
            <p className="text-xs text-slate-600 dark:text-slate-300">٦ أرقام على الأقل.</p>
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
                  if (!tryBeginInFlight('settings-pin')) return;
                  try {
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
                  const pinHash = await hashPin(lockPin); updateSettings({ appLockPinHash: pinHash, biometricLockEnabled: true } as any); await writeLockMarker(true, pinHash);
                  setLockPin(''); setCurrentLockPin('');
                  appAlert('تم تعيين الرقم السري البديل، والقفل بقى شغال: البرنامج هيسأل عند كل فتح.');
                  } finally { endInFlight('settings-pin'); }
                }}
                className="px-4 py-2 rounded-xl bg-secondary text-white text-sm"
              >
                تعيين
              </button>
              {data.settings?.appLockPinHash && (
                <button
                  onClick={async () => {
                    if (!tryBeginInFlight('settings-pin')) return;
                    try {
                    if (!(await verifyPin(currentLockPin, data.settings?.appLockPinHash))) {
                      appAlert('ادخل الرقم السري الحالي صح الأول عشان تمسحه.');
                      return;
                    }
                    updateSettings({ appLockPinHash: undefined, biometricLockEnabled: false } as any);
                    void writeLockMarker(false);
                    setCurrentLockPin('');
                    appAlert('اتمسح الرقم السري البديل، واتقفل قفل البرنامج.');
                    } finally { endInFlight('settings-pin'); }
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

      {!licenseExpired && <AIVoiceSettings />}

      
      {!licenseExpired && (<>
      <div className="bg-surface rounded-2xl p-6 shadow-soft border border-red-200 dark:border-red-900/50 space-y-4">
        <h3 className="font-bold text-red-600 dark:text-red-400">حذف جميع البيانات</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400">لا يمكن التراجع.</p>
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
        // U-05: مقفولة = القسم مخفي (لا أسماء ولا أعداد ولا إدخال)
        if (profitLocked) {
          return (
            <div data-testid="unknown-cost-fix-locked" className="bg-surface rounded-2xl p-6 shadow-soft border border-slate-100 dark:border-slate-700">
              <h3 className="font-bold">تصحيح التكلفة المجهولة</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{PROFIT_LOCKED_LABEL} — افتح صفحة الأرباح بكلمة المرور الأول.</p>
            </div>
          );
        }
        const selected = issues.find(i => i.id === unknownFixId) || issues[0];
        return (
          <div data-testid="unknown-cost-fix" className="bg-surface rounded-2xl p-6 shadow-soft border border-amber-200 dark:border-amber-800 space-y-3">
            <h3 className="font-bold">تكاليف مجهولة/غير مؤكدة قديمة ({issues.length})</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">صحّح من فاتورة المورد.</p>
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
                if (!res.duplicate) appAlert(res.message);
                if (res.ok) { setUnknownFixCost(''); setUnknownFixRatio(''); setUnknownFixSource(''); setUnknownFixId(''); }
              }}
              className="px-4 py-2 rounded-xl bg-secondary text-white text-sm"
            >
              تصحيح التكلفة وتسجيلها في التدقيق
            </button>
          </div>
        );
      })()}

      </>)}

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
              <p className={badge.kind === 'expired' || badge.kind === 'activation-expired' ? 'text-red-700 dark:text-red-300 font-bold' : 'text-amber-800 dark:text-amber-300 font-bold'}
                 data-testid={badge.kind === 'expired' || badge.kind === 'activation-expired' ? 'license-expired' : 'license-trial'}>{badge.text}</p>
              <p className="text-xs text-slate-500">{badge.hint}</p>
            </div>
          );
        })()}
        <div>
          <label className="text-xs text-slate-500 block mb-1">
            {'معرّف الجهاز'}
          </label>
          <div className="flex gap-2">
            <input readOnly value={machineId} placeholder={deviceIdError ? 'تعذّر قراءة معرّف الجهاز' : ''} className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-sm font-mono" />
            {deviceIdError ? (
              <button onClick={loadDeviceId} className="px-4 py-2.5 rounded-xl bg-amber-500 text-white text-sm">إعادة المحاولة</button>
            ) : (
              <button onClick={() => copyWithFeedback('machineId', machineId)} className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">{copiedField === 'machineId' ? '✓ تم النسخ' : 'نسخ'}</button>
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
            {/* B1/M-027: كود مستورد معلّق — استعماله صريح من هنا */}
            {(data.license as any)?.pendingLicenseCode && (
              <button type="button" data-testid="pending-license-use"
                onClick={() => setLicenseCode(String((data.license as any).pendingLicenseCode))}
                className="px-4 py-2 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-sm">
                استعمال الكود المعلّق من الاستيراد
              </button>
            )}
            <input value={licenseCode} onChange={e => setLicenseCode(e.target.value)} placeholder="أدخل كود التفعيل"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-transparent outline-none focus:ring-2 focus:ring-secondary" />
            <button onClick={handleActivate} className="bg-secondary text-white px-5 py-2.5 rounded-xl font-medium hover:bg-emerald-600">
              تفعيل
            </button>
            <p className="text-xs text-slate-600 dark:text-slate-300">ابعت معرّف الجهاز للبائع.</p>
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
                <p className="text-xs text-slate-600 dark:text-slate-300">بيعطّل الجهاز ده فورًا.</p>
                <button
                  data-testid="license-transfer-issue"
                  onClick={async () => {
                    if (!appConfirm('إصدار رمز نقل هيعطّل الترخيص على الجهاز ده فورًا ويحسب نقلة. تكمل؟')) return;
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
                    <button onClick={() => copyWithFeedback('transferToken', transferToken)} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-sm">{copiedField === 'transferToken' ? '✓ تم النسخ' : 'نسخ الرمز'}</button>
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
