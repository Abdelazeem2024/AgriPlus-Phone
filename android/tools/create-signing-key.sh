#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# توليد مفتاح توقيع Agri Plus على جهازك — مرة واحدة في عمر التطبيق.
#
# المفتاح ده مش مفتاح الترخيص. ده مفتاح توقيع الحزمة اللي أندرويد بيستخدمه
# عشان يعرف إن التحديث جاي من نفس المطوّر. لو اتغيّر بعد أول إصدار، التحديث
# مايتركبش فوق النسخة القديمة على أجهزة العملاء، ولازم إلغاء تثبيت — وإلغاء
# التثبيت بيمسح بيانات المحل.
#
# الاستخدام:   bash android/tools/create-signing-key.sh
# المتطلبات:  keytool (بييجي مع أي JDK، أو مع Android Studio)
# ---------------------------------------------------------------------------
set -euo pipefail

ALIAS="agri-plus"
DAYS=10000
DIR="${1:-$PWD}"
KS="$DIR/agri-plus-release.p12"
PW_FILE="$DIR/agri-plus-release.password.txt"
B64_FILE="$DIR/agri-plus-release.base64.txt"

# N41-02: لو بصمة شهادة العملاء مثبّتة في البيئة، الهوية موجودة أصلاً
# وتوليد مفتاح جديد ممنوع (مايتركبش فوق نسخ العملاء).
if [ -n "${AGRI_ANDROID_CERT_SHA256:-}" ]; then
  echo "AGRI_ANDROID_CERT_SHA256 مثبّتة في البيئة — يعني فيه شهادة عملاء أصلاً."
  echo "توليد مفتاح جديد ممنوع. لو المفتاح ضاع فعلاً، دي خطة ترحيل عملاء مش توليد."
  exit 1
fi

if ! command -v keytool >/dev/null 2>&1; then
  echo "مش لاقي keytool. نصّبه مع JDK (أو استخدم Android Studio)، وبعدها شغّل الأمر تاني."
  exit 1
fi

if [ -e "$KS" ]; then
  echo "فيه ملف موجود بالفعل: $KS"
  echo "مش هكتب فوقه. لو عايز مفتاح جديد، انقله من المكان ده الأول — بس خد بالك: مفتاح جديد = إلغاء تثبيت عند كل عميل."
  exit 1
fi

PASS="$(head -c 512 /dev/urandom | LC_ALL=C tr -dc 'A-Za-z0-9' | cut -c1-28)"

keytool -genkeypair -v \
  -keystore "$KS" \
  -storetype PKCS12 \
  -alias "$ALIAS" \
  -keyalg RSA -keysize 4096 -validity "$DAYS" \
  -storepass "$PASS" -keypass "$PASS" \
  -dname "CN=Agri Plus, OU=Agri Plus, O=Agri Plus, L=Cairo, C=EG"

printf '%s' "$PASS" > "$PW_FILE"
chmod 600 "$PW_FILE" 2>/dev/null || true
if base64 -w0 "$KS" > "$B64_FILE" 2>/dev/null; then :; else base64 "$KS" | tr -d '\n' > "$B64_FILE"; fi

echo
echo "================= خلص ================="
echo "المفتاح:        $KS"
echo "كلمة السر:      $PW_FILE"
echo "نسخة base64:    $B64_FILE   ← دي اللي بتتلصق في السر AGRI_ANDROID_KEYSTORE_BASE64"
echo
echo "بصمة الشهادة:"
keytool -list -v -keystore "$KS" -storepass "$PASS" -alias "$ALIAS" | grep -E "Alias name|Owner|SHA256:"
echo
echo "الخطوات اللي بعدها:"
echo "1. احفظ $KS وكلمة السر في مكانين منفصلين وآمنين (مش في المستودع، ومش في أي محادثة)."
echo "2. في GitHub: Settings → Secrets and variables → Actions، وضيف الأربعة:"
echo "     AGRI_ANDROID_KEYSTORE_BASE64   = كل محتوى $B64_FILE"
echo "     AGRI_ANDROID_STORE_PASSWORD    = محتوى $PW_FILE"
echo "     AGRI_ANDROID_KEY_ALIAS         = $ALIAS"
echo "     AGRI_ANDROID_KEY_PASSWORD      = نفس محتوى $PW_FILE"
echo "3. امسح $B64_FILE من الجهاز بعد ما تلصقه (مش لازم يفضل)."
echo "4. ثبّت بصمة الشهادة اللي طلعت فوق في متغيّر مستودع عادي (مش سر):"
echo "     AGRI_ANDROID_CERT_SHA256   = البصمة (Settings → Secrets and variables → Actions → Variables)"
echo "   بناء الإصدار بيفشل لو مش مثبّتة أو لو مفتاح البناء بصمته مختلفة عنها."
echo "5. شغّل workflow «التحقق من أسرار مفتاح التوقيع»، وبعده «بناء نسخة الهاتف (APK)»."
echo
echo "لو المفتاح ده ضاع: مش هتقدر تنزّل تحديث فوق النسخة المتثبتة عند العملاء."
