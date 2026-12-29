package com.agriplus.app;

import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // إضافة التحديث لازم تتسجّل قبل super.onCreate عشان الـbridge يلاقيها
        registerPlugin(UpdateInstallerPlugin.class);
        // AGP-249: مفتاح توقيع علامة التبنّي جوه Keystore
        registerPlugin(DeviceKeystorePlugin.class);
        // AGP-100: منع تصوير الشاشة وهو مقفول (FLAG_SECURE)
        registerPlugin(ScreenGuardPlugin.class);
        // Fail-closed: FLAG_SECURE من أول إطار، قبل ما JS يلحق يقرر حالة
        // القفل — وإلا شاشة البداية/البوابة وصورة recents بيظهروا بلا حماية
        // في الفترة بين فتح التطبيق وتشغيل BiometricGate. JS بيشيل العلم
        // صراحةً بعد الفتح/لو مفيش قفل (setScreenSecure(false)).
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE);
        super.onCreate(savedInstanceState);
    }

    // U-11: زر الرجوع بيعدّي على معالج JS لو الشاشة الحالية مسجّلاه
    // (فاتورة بسطور غير محفوظة = تأكيد قبل الخروج). بلا معالج أو
    // برفضه، الرجوع الافتراضي زي ما هو.
    @Override
    public void onBackPressed() {
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView == null) {
                super.onBackPressed();
                return;
            }
            webView.evaluateJavascript(
                "(window.__agriAndroidBack && window.__agriAndroidBack()) ? '1' : '0'",
                value -> {
                    if (!"\"1\"".equals(value)) {
                        MainActivity.super.onBackPressed();
                    }
                });
        } catch (Exception e) {
            super.onBackPressed();
        }
    }
}
