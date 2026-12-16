package com.agriplus.app;

import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * AGP-100: منع تصوير الشاشة وتسجيلها (FLAG_SECURE).
 *
 * العيب المقاس: `FLAG_SECURE` ماكانش موجود ولا مرة في `android/` — يعني أي حد
 * يقدر يعمل سكرين شوت لشاشة البوابة أو للأرقام اللي وراها، وصورة التطبيق في
 * قائمة التطبيقات الأخيرة (recents) بتظهر بالبيانات. القفل بالبصمة ماكانش
 * بيمنع ده، لأنه بيحمي الدخول مش الصورة.
 *
 * القرار: العلم بيتحط **وهو مقفول** (شاشة البوابة + صورة الـrecents)، وبيتشال
 * بعد الفتح — عشان الموظف يفضل قادر يصوّر تقرير أو يبعت سكرين شوت وهو شغال.
 * الحالة بتيجي من JS (`setScreenSecure`) والتحويل للـUI thread هنا.
 */
@CapacitorPlugin(name = "ScreenGuard")
public class ScreenGuardPlugin extends Plugin {

    @PluginMethod
    public void setSecure(PluginCall call) {
        Boolean flag = call.getBoolean("secure");
        final boolean secure = flag == null || flag;
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (secure) {
                    getActivity().getWindow().setFlags(
                        WindowManager.LayoutParams.FLAG_SECURE,
                        WindowManager.LayoutParams.FLAG_SECURE);
                } else {
                    getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                }
            }
        });
        JSObject ret = new JSObject();
        ret.put("secure", secure);
        call.resolve(ret);
    }
}
