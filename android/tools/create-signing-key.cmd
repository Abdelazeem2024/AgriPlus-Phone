@echo off
setlocal
chcp 65001 >nul
rem ---------------------------------------------------------------------------
rem توليد مفتاح توقيع Agri Plus على ويندوز — مرة واحدة في عمر التطبيق.
rem ده مش مفتاح الترخيص؛ ده مفتاح توقيع الحزمة. لو اتغيّر بعد أول إصدار،
rem التحديث مايتركبش فوق النسخة القديمة، ولازم إلغاء تثبيت = مسح بيانات المحل.
rem المتطلبات: keytool على PATH (بييجي مع JDK أو Android Studio).
rem ---------------------------------------------------------------------------

rem N41-02: بصمة مثبّتة في البيئة = هوية عملاء موجودة = توليد جديد ممنوع
if defined AGRI_ANDROID_CERT_SHA256 goto pinned

where keytool >nul 2>nul
if errorlevel 1 goto nokeytool

set "ALIAS=agri-plus"
set "KS=%~dp0agri-plus-release.p12"
set "PWF=%~dp0agri-plus-release.password.txt"
set "B64F=%~dp0agri-plus-release.base64.txt"
set "TMPPW=%~dp0.pass.tmp"

if exist "%KS%" goto exists

rem كلمة سر عشوائية: PowerShell بيكتبها في ملف مؤقت، وبعدين بنقراها بـset /p
rem (مش for /f، لأن الأقواس جوه أمر PowerShell بتكسر for /f على بعض إصدارات ويندوز)
powershell -NoProfile -Command "[guid]::NewGuid().ToString('N').Substring(0,28) | Set-Content -NoNewline -Encoding ascii '%TMPPW%''"
if errorlevel 1 goto nops
set /p PASS=<"%TMPPW%"
del "%TMPPW%" 2>nul
if not defined PASS goto nops

keytool -genkeypair -v -keystore "%KS%" -storetype PKCS12 -alias %ALIAS% -keyalg RSA -keysize 4096 -validity 10000 -storepass %PASS% -keypass %PASS% -dname "CN=Agri Plus, OU=Agri Plus, O=Agri Plus, L=Cairo, C=EG"
if errorlevel 1 goto keyfailed

powershell -NoProfile -Command "Set-Content -NoNewline -Encoding ascii -Path '%PWF%' -Value '%PASS%'"
powershell -NoProfile -Command "[Convert]::ToBase64String([IO.File]::ReadAllBytes('%KS%'))" > "%B64F%"
if errorlevel 1 goto b64failed

echo.
echo ================= خلص =================
echo المفتاح:      %KS%
echo كلمة السر:    %PWF%
echo نسخة base64:  %B64F%   (دي اللي بتتلصق في السر AGRI_ANDROID_KEYSTORE_BASE64)
echo.
echo بصمة الشهادة:
keytool -list -v -keystore "%KS%" -storepass %PASS% -alias %ALIAS% | findstr /C:"Alias name" /C:"Owner" /C:"SHA256:"
echo.
echo الخطوات اللي بعدها:
echo 1. احفظ الملف .p12 وكلمة السر في مكانين منفصلين وآمنين - مش في المستودع ومش في أي محادثة.
echo 2. في GitHub: Settings - Secrets and variables - Actions، وضيف الأربعة:
echo      AGRI_ANDROID_KEYSTORE_BASE64   = كل محتوى %B64F%
echo      AGRI_ANDROID_STORE_PASSWORD    = محتوى %PWF%
echo      AGRI_ANDROID_KEY_ALIAS         = %ALIAS%
echo      AGRI_ANDROID_KEY_PASSWORD      = نفس محتوى %PWF%
echo 3. امسح %B64F% من الجهاز بعد ما تلصقه.
echo 4. ثبّت بصمة الشهادة اللي طلعت فوق في متغيّر مستودع عادي (مش سر):
echo      AGRI_ANDROID_CERT_SHA256   = البصمة (Settings - Secrets and variables - Actions - Variables)
echo    بناء الإصدار بيفشل لو مش مثبّتة أو لو مفتاح البناء بصمته مختلفة عنها.
echo 5. شغّل workflow «التحقق من أسرار مفتاح التوقيع»، وبعده «بناء نسخة الهاتف (APK)».
echo.
echo لو المفتاح ده ضاع: مش هتقدر تنزّل تحديث فوق النسخة المتثبتة عند العملاء.
endlocal
exit /b 0

:pinned
echo AGRI_ANDROID_CERT_SHA256 مثبّتة في البيئة — يعني فيه شهادة عملاء أصلاً.
echo توليد مفتاح جديد ممنوع. لو المفتاح ضاع فعلاً، دي خطة ترحيل عملاء مش توليد.
endlocal
exit /b 1

:nokeytool
echo مش لاقي keytool على PATH.
echo نصّبه مع JDK أو Android Studio، وبعدها شغّل الملف ده تاني.
echo البديل: الأمر المكتوب في android\اقرأني-بناء-الهاتف.md تحت «لو السكربت فشل».
endlocal
exit /b 1

:exists
echo فيه ملف موجود بالفعل: %KS%
echo مش هكتب فوقه. انقله الأول لو عايز مفتاح جديد.
echo وخد بالك: مفتاح جديد = إلغاء تثبيت عند كل عميل = مسح بيانات المحل.
endlocal
exit /b 1

:nops
echo مش قادر أولّد كلمة سر عشوائية بـPowerShell.
echo استخدم الأمر المكتوب في android\اقرأني-بناء-الهاتف.md تحت «لو السكربت فشل».
endlocal
exit /b 1

:keyfailed
echo فشل توليد المفتاح. راجع إن keytool شغّال: keytool -help
endlocal
exit /b 1

:b64failed
echo المفتاح اتولد (%KS%) بس تحويل base64 فشل.
echo استخدم الأمر المكتوب في android\اقرأني-بناء-الهاتف.md تحت «لو السكربت فشل» لعمل الـbase64.
endlocal
exit /b 1
