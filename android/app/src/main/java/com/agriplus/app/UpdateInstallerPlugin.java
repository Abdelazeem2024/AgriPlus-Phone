package com.agriplus.app;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.core.app.NotificationManagerCompat;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;

/**
 * جسر التثبيت — الفحوص الحساسة بتتعاد هنا، مش بس في الجافاسكربت.
 *
 * القاعدة: مفيش تثبيت لأي ملف مش موثّق. الجافا بتتحقق من:
 *   ١) بصمة SHA-256 للملف **بعد** نسخه لمساحة التطبيق الخاصة (عشان مفيش استبدال
 *      بين التحقق والتثبيت: اللي بيتثبت هو النسخة اللي اتفحصت).
 *   ٢) اسم الحزمة = اسم حزمتنا (applicationId).
 *   ٣) رقم الإصدار = اللي في البيان الموقّع.
 *   ٤) شهادة التوقيع = شهادة التطبيق الحالي (تحديث أصلي، مش تطبيق تاني بنفس الاسم).
 * والتثبيت بيمر على شاشة النظام (PackageInstaller + STATUS_PENDING_USER_ACTION):
 * أندرويد مايسمحش بتثبيت صامت من غير متجر.
 */
@CapacitorPlugin(
    name = "UpdateInstaller",
    permissions = {
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" })
    }
)
public class UpdateInstallerPlugin extends Plugin {

    // E969 (طلب المالك ١٦ ديسمبر): قناة جديدة بمعرّف جديد لأن أندرويد ما بيسمحش
    // بتغيير سلوك قناة بعد إنشائها — توثيق أندرويد الرسمي (Create and manage
    // notification channels): «After you create a notification channel, you can't
    // change the notification behaviors. The user has complete control at that
    // point.» فالصوت مش ممكن يتضاف للقناة القديمة، ولازم قناة جديدة.
    private static final String CHANNEL_ID = "agri_updates_v2";
    /** القناة القديمة: سايبينها ميتة على الأجهزة اللي عندها — مش بنحذفها ولا بنكتب عليها. */
    private static final String LEGACY_CHANNEL_ID = "agri_updates";
    private static final int INSTALL_RESULT_ID = 4202;
    private static final String ACTION_INSTALL_STATUS = "com.agriplus.app.INSTALL_STATUS";
    private BroadcastReceiver statusReceiver;

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        boolean allowed = unknownSourcesAllowed();
        ret.put("allowed", allowed);
        call.resolve(ret);
    }

    /**
     * AGP-185: هل النظام هيسمح بالتثبيت من برّه المتجر؟
     * من O وطالع فيه API رسمي. أقل من O مفيش، والمفتاح الوحيد هو
     * Settings.Secure.INSTALL_NON_MARKET_APPS. الكود القديم كان بيرجّع
     * true دايمًا على 23–25، فالتطبيق كان بيقول للمستخدم «مسموح» وهو مش مسموح
     * (المفتاح مفعّل افتراضيًا على أجهزة كتير، فالمشكلة بتظهر لما المستخدم
     * يقفله): رسالة غلط وطريق مسدود، مش فشل دايمًا. ملاحظة نطاق: 26 و27 أصلاً
     * على الفرع الصح — canRequestPackageInstalls موجودة من 26.
     */
    private boolean unknownSourcesAllowed() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return getContext().getPackageManager().canRequestPackageInstalls();
        }
        try {
            return Settings.Secure.getInt(getContext().getContentResolver(),
                Settings.Secure.INSTALL_NON_MARKET_APPS) == 1;
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName()));
        } else {
            // AGP-185: على أندرويد ٦–٧.١ (23–25) مفيش شاشة «مصادر غير معروفة»
            // بالتطبيق — المفتاح في شاشة الأمان العامة. قبل كده الكود كان
            // مابيفتحش أي شاشة خالص على < O، والمستخدم كان قافل عليه الطريق.
            intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
        } catch (Exception e) {
            try {
                getContext().startActivity(new Intent(Settings.ACTION_SETTINGS)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Exception ignored) { /* مفيش شاشة إعدادات أصلاً */ }
        }
        call.resolve();
    }

    @PluginMethod
    public void notify(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notifyAfterPermission");
            return;
        }
        showNotification(call);
    }

    @PermissionCallback
    private void notifyAfterPermission(PluginCall call) {
        // U-043: رفض الإذن = shown:false صراحة، عشان JS مايسجّلش الإصدار
        // «اتبلّغ» ويكتمه للأبد. قبل كده كنا بنعرض (وبنرجّع shown:true) رغم الرفض.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("shown", false);
            ret.put("reason", "notification-permission-denied");
            call.resolve(ret);
            return;
        }
        showNotification(call);
    }

    /** U-043: نقرة الإشعار بتفتح شاشة التحديث فعلاً — JS بيستهلك العلم مرة واحدة */
    @PluginMethod
    public void consumeOpenUpdate(PluginCall call) {
        JSObject ret = new JSObject();
        boolean open = false;
        try {
            if (getActivity() != null && getActivity().getIntent() != null) {
                open = getActivity().getIntent().getBooleanExtra("agriOpenUpdate", false);
                if (open) getActivity().getIntent().removeExtra("agriOpenUpdate");
            }
        } catch (Exception ignored) { }
        ret.put("openUpdate", open);
        call.resolve(ret);
    }

    /**
     * AGP-092: الإشعار كان بلا أي إجراء — الضغط عليه ما بيعملش حاجة، والمستخدم
     * لازم يفتح البرنامج ويدوّر على شاشة التحديث بنفسه. دلوقتي: الضغط على
     * الإشعار بيفتح البرنامج، وفيه زر «تحديث الآن» جنبه بيودّي لنفس المكان
     * (شاشة التحديث في الإعدادات هي اللي بتكمّل — مفيش تثبيت صامت من إشعار).
     */
    private PendingIntent appLaunchIntent(int requestCode) {
        Intent launch = getContext().getPackageManager()
            .getLaunchIntentForPackage(getContext().getPackageName());
        if (launch == null) return null;
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra("agriOpenUpdate", true);
        return PendingIntent.getActivity(getContext(), requestCode, launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void showNotification(PluginCall call) {
        String title = call.getString("title", "تحديث جديد");
        String body = call.getString("body", "");
        int id = call.getInt("id", 1);
        try {
            NotificationManager manager =
                (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "تحديثات التطبيق", NotificationManager.IMPORTANCE_DEFAULT);
                // E969: صوت إشعارات النظام الافتراضي — مفيش ملف صوت في الحزمة (حجم وترخيص)،
                // والصوت بيتحدد على **القناة** مش على الإشعار، عشان لو المستخدم قافل الصوت من
                // إعدادات النظام قراره يتحترم (مفيش setSound على الـBuilder).
                channel.setSound(Settings.System.DEFAULT_NOTIFICATION_URI,
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build());
                manager.createNotificationChannel(channel);
            }
            NotificationCompat.Builder builder = new NotificationCompat.Builder(getContext(), CHANNEL_ID)
                .setSmallIcon(getContext().getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true);
            PendingIntent openApp = appLaunchIntent(id + 7000);
            if (openApp != null) {
                builder.setContentIntent(openApp);
                builder.addAction(0, "تحديث الآن", openApp);
            }
            if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
                JSObject denied = new JSObject();
                denied.put("shown", false);
                denied.put("reason", "notifications-disabled");
                call.resolve(denied);
                return;
            }
            NotificationManagerCompat.from(getContext()).notify(id, builder.build());
            JSObject ret = new JSObject();
            ret.put("shown", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("تعذّر عرض الإشعار: " + e.getMessage());
        }
    }

    /** U-011: بصمة ملف على القرص متدفقة (٦٤ كيلو في المرة) — JS كانت
     *  بتقرا الـAPK كله base64 في الذاكرة عشان تتحقق من ملف منزّل قبل كده. */
    @PluginMethod
    public void hashFile(PluginCall call) {
        String path = call.getString("path");
        if (path == null) { call.reject("hashFile محتاج path"); return; }
        try {
            File file = new File(path.startsWith("file://") ? Uri.parse(path).getPath() : path);
            if (!file.exists()) { call.reject("الملف مش موجود"); return; }
            JSObject ret = new JSObject();
            ret.put("sha256", sha256(file));
            ret.put("size", file.length());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("تعذّر حساب بصمة الملف: " + e.getMessage());
        }
    }

    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        String expectedSha = call.getString("sha256");
        Integer expectedVersion = call.getInt("versionCode");
        if (path == null || expectedSha == null || expectedVersion == null) {
            call.reject("install محتاج path و sha256 و versionCode");
            return;
        }
        JSObject ret = new JSObject();
        try {
            File source = new File(path.startsWith("file://") ? Uri.parse(path).getPath() : path);
            if (!source.exists()) {
                ret.put("started", false);
                ret.put("reason", "ملف التحديث مش موجود");
                call.resolve(ret);
                return;
            }
            // ننسخ الأول في مساحة التطبيق الخاصة، وبعدين نفحص **النسخة** اللي هتتثبت
            File target = new File(getContext().getCacheDir(), "agri-update-verified.apk");
            copy(source, target);
            String actualSha = sha256(target);
            if (!actualSha.equalsIgnoreCase(expectedSha)) {
                target.delete();
                ret.put("started", false);
                ret.put("reason", "بصمة الملف مش مطابقة للبيان — التثبيت مرفوض");
                call.resolve(ret);
                return;
            }
            String verifyError = verifyApkIdentity(target, expectedVersion);
            if (verifyError != null) {
                target.delete();
                ret.put("started", false);
                ret.put("reason", verifyError);
                call.resolve(ret);
                return;
            }
            startInstallSession(target);
            ret.put("started", true);
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("started", false);
            ret.put("reason", "فشل التثبيت: " + e.getMessage());
            call.resolve(ret);
        }
    }

    /**
     * AGP-185: علم قراءة الشهادات حسب إصدار النظام.
     * العيب المقاس: الكود كان بيطلب `GET_SIGNING_CERTIFICATES` على كل الإصدارات،
     * وبعدها على `SDK < P` بيقرا `info.signatures` — وده بيتملّى **بس** لو العلم
     * `GET_SIGNATURES`. يعني على أندرويد ٦–٨.١ (minSdkVersion=23) الشهادة كانت
     * `null` والفحص كان بيرفض «شهادة توقيع التحديث مختلفة عن شهادة التطبيق»
     * ⇒ التحديث كان **مستحيل يتثبت** على الأجهزة دي.
     */
    private int signatureFlags() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? PackageManager.GET_SIGNING_CERTIFICATES
            : PackageManager.GET_SIGNATURES;
    }

    /** اسم الحزمة + رقم الإصدار + شهادة التوقيع — كلها لازم تطابق التطبيق الحالي */
    private String verifyApkIdentity(File apk, int expectedVersionCode) {
        PackageManager pm = getContext().getPackageManager();
        PackageInfo info;
        try {
            info = pm.getPackageArchiveInfo(apk.getAbsolutePath(), signatureFlags());
        } catch (Exception e) {
            return "تعذّر قراءة ملف التحديث: " + e.getMessage();
        }
        if (info == null) return "ملف التحديث مش حزمة أندرويد صالحة";
        if (!getContext().getPackageName().equals(info.packageName)) {
            return "التحديث لحزمة تانية (" + info.packageName + ") — مرفوض";
        }
        int apkVersion = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? (int) info.getLongVersionCode()
            : info.versionCode;
        try {
            int installed = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? (int) pm.getPackageInfo(getContext().getPackageName(), 0).getLongVersionCode()
                : pm.getPackageInfo(getContext().getPackageName(), 0).versionCode;
            if (apkVersion <= installed) {
                return "إصدار التحديث (" + apkVersion + ") مش أحدث من المثبت (" + installed + ") — الرجوع لإصدار أقدم مرفوض";
            }
        } catch (Exception ignored) { }
        if (apkVersion != expectedVersionCode) {
            return "رقم إصدار الملف (" + apkVersion + ") مش زي البيان الموقّع (" + expectedVersionCode + ")";
        }
        try {
            PackageInfo self = pm.getPackageInfo(getContext().getPackageName(), signatureFlags());
            java.util.Set<String> apkCerts = certSha256Set(info);
            java.util.Set<String> selfCerts = certSha256Set(self);
            apkCerts.retainAll(selfCerts);
            if (apkCerts.isEmpty()) {
                return "شهادة توقيع التحديث مختلفة عن شهادة التطبيق — مرفوض";
            }
        } catch (Exception e) {
            return "تعذّر التحقق من شهادة التوقيع: " + e.getMessage();
        }
        return null;
    }

    /** U-013: كل شهادات التوقيع مش الأولى بس — حزمة متعددة الموقّعين ترتيبها
     *  مش مضمون، والمقارنة بالأولى وحدها ممكن ترفض تحديث أصلي أو تقبل غلط. */
    private java.util.Set<String> certSha256Set(PackageInfo info) throws Exception {
        java.util.Set<String> out = new java.util.HashSet<>();
        Signature[] signatures;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            if (info.signingInfo == null) return out;
            signatures = info.signingInfo.hasMultipleSigners()
                ? info.signingInfo.getApkContentsSigners()
                : info.signingInfo.getSigningCertificateHistory();
        } else {
            signatures = info.signatures;
        }
        if (signatures == null) return out;
        for (Signature sig : signatures) {
            if (sig == null) continue;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            StringBuilder sb = new StringBuilder();
            for (byte b : md.digest(sig.toByteArray())) sb.append(String.format("%02x", b));
            out.add(sb.toString());
        }
        return out;
    }

    private String firstCertSha256(PackageInfo info) throws Exception {
        Signature[] signatures;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            if (info.signingInfo == null) return null;
            signatures = info.signingInfo.hasMultipleSigners()
                ? info.signingInfo.getApkContentsSigners()
                : info.signingInfo.getSigningCertificateHistory();
        } else {
            // AGP-185: على < P المصدر الوحيد هو info.signatures، وبيتملّى بالعلم
            // GET_SIGNATURES اللي بترجّعه signatureFlags() فوق.
            signatures = info.signatures;
        }
        if (signatures == null || signatures.length == 0) return null;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(signatures[0].toByteArray());
        StringBuilder sb = new StringBuilder();
        for (byte b : digest) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    /**
     * مستقبل حالة التثبيت. بلا المستقبل ده شاشة موافقة النظام **ما كانتش هتفتح**
     * أصلاً (الاسم كان في تعليق بس)، والتحديث كان هيقف عند التنزيل.
     */
    private void ensureStatusReceiver() {
        if (statusReceiver != null) return;
        statusReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context ctx, Intent intent) {
                int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                    if (confirm != null) {
                        confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        try { getContext().startActivity(confirm); } catch (Exception ignored) { }
                    }
                    return;
                }
                notifyInstallResult(status == PackageInstaller.STATUS_SUCCESS);
            }
        };
        IntentFilter filter = new IntentFilter(ACTION_INSTALL_STATUS);
        ContextCompat.registerReceiver(getContext(), statusReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        if (statusReceiver != null) {
            try { getContext().unregisterReceiver(statusReceiver); } catch (Exception ignored) { }
            statusReceiver = null;
        }
        super.handleOnDestroy();
    }

    private void startInstallSession(File apk) throws Exception {
        ensureStatusReceiver();
        PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
            PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        int sessionId = installer.createSession(params);

        // الجلسة متعرّفة بره try-with-resources: الكوميت لازم يحصل بعد قفل
        // الملفات (وإلا الـAPK مقفول)، وقبل ما نقفل الجلسة. الشكل القديم كان
        // بيسيب `session` جوه البلوك ويستخدمها بره ⇒ الكود ما كانش بيوكمبايل.
        PackageInstaller.Session session = installer.openSession(sessionId);
        try {
            try (InputStream in = new FileInputStream(apk);
                 OutputStream out = session.openWrite("agri-plus-update", 0, apk.length())) {
                byte[] buffer = new byte[65536];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                }
                session.fsync(out);
            }

        Intent statusIntent = new Intent(ACTION_INSTALL_STATUS).setPackage(getContext().getPackageName());
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // AGP-185: النظام بيحقن EXTRA_INTENT جوه الإشعار، فـMUTABLE مطلوب
            // على S+ بس — مش لازم نبعته لعصور مش عارفاه.
            pendingFlags |= PendingIntent.FLAG_MUTABLE;
        }
        PendingIntent pending = PendingIntent.getBroadcast(
            getContext(), sessionId, statusIntent, pendingFlags);
        // نتيجة التثبيت كانت بتضيع: onFinished فاضي، فالبرنامج ما يعرفش إذا التثبيت
        // نجح ولا المستخدم لغى، والمستخدم ما بيشوفش أي تأكيد. وكمان الكولباك كان
        // بيتسجّل ومابيتشالش. دلوقتي: رسالة نتيجة، وبعدها إلغاء التسجيل فوراً.
        final PackageInstaller installerRef = installer;
        PackageInstaller.SessionCallback callback = new PackageInstaller.SessionCallback() {
            @Override public void onCreated(int id) {}
            @Override public void onBadgingChanged(int id) {}
            @Override public void onActiveChanged(int id, boolean active) {}
            @Override public void onProgressChanged(int id, float progress) {}
            @Override public void onFinished(int id, boolean success) {
                notifyInstallResult(success);
                try { installerRef.unregisterSessionCallback(this); } catch (Exception ignored) { }
            }
        };
        installer.registerSessionCallback(callback);
        session.commit(pending.getIntentSender());
        } finally {
            try { session.close(); } catch (Exception ignored) { }
        }
    }

    /** رسالة نتيجة التثبيت: نجح ولا اتلغى/فشل — التطبيق نفسه مش بيتقفل في الحالتين */
    private void notifyInstallResult(boolean success) {
        try {
            String body = success
                ? "اتثبت التحديث. افتح التطبيق من جديد عشان تشتغل النسخة الجديدة."
                : "التثبيت ماتمّش (اتلغى أو فشل). النسخة الحالية شغالة زي ما هي — تقدر تجرّب تاني من صفحة التحديث.";
            NotificationCompat.Builder builder = new NotificationCompat.Builder(getContext(), CHANNEL_ID)
                .setSmallIcon(getContext().getApplicationInfo().icon)
                .setContentTitle(success ? "تم تثبيت التحديث" : "التحديث ماتثبتش")
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT);
            NotificationManager manager =
                (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) manager.notify(INSTALL_RESULT_ID, builder.build());
        } catch (Exception ignored) { /* الإشعار مش حرج */ }
    }

    private static void copy(File from, File to) throws Exception {
        try (InputStream in = new FileInputStream(from); OutputStream out = new FileOutputStream(to)) {
            byte[] buffer = new byte[65536];
            int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
        }
    }

    private static String sha256(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[65536];
            int read;
            while ((read = in.read(buffer)) != -1) md.update(buffer, 0, read);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
