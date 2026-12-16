#!/usr/bin/env bash
# بناء أرشيف التسليم: مشروع agri-plus-main بلا node_modules ولا مفاتيح ولا سجل إصدارات،
# ومعه التقرير (md + pdf) وسجلات إثبات الحراس من الشجرة الحالية.
# يفشل بصوت عالي لو التقرير مش موجود أو عدد الحراس في الإثبات مش مطابق للشجرة.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-/downloads/agri-plus-main-$(date +%Y-%m-%d).zip}"
REPORT_DIR="${REPORT_DIR:-/tmp/report}"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/agri-plus-main"
( cd "$ROOT" && tar cf - \
    --exclude=node_modules --exclude=.git --exclude=dist --exclude=release \
    --exclude=license-generator/keys --exclude=license-generator/issued \
    . ) | ( cd "$STAGE/agri-plus-main" && tar xf - )
# ZIP المصدر بلا dist/node_modules صراحةً (عيب ٣): dist محلي قديم كان
# بيدخل الأرشيف فيبان أصول مبنية من سورس تاني (e283)؛ البناء بيولّده.

# 1) التقرير: من مجلد التقرير، أو من الشجرة نفسها لو البناء بيتم من أرشيف مستخرج
#    (كده الأرشيف بيقدر يعيد بناء نفسه ويتحقق من إثباته)
REPORT_MD="$REPORT_DIR/report.md"; REPORT_PDF="$REPORT_DIR/report.pdf"
[ -s "$REPORT_MD" ]  || REPORT_MD="$ROOT/تقرير-الإصلاحات.md"
[ -s "$REPORT_PDF" ] || REPORT_PDF="$ROOT/تقرير-الإصلاحات.pdf"
[ -s "$REPORT_MD" ]  || { echo "❌ التقرير MD مش موجود (لا في $REPORT_DIR ولا في الشجرة)" >&2; exit 1; }
[ -s "$REPORT_PDF" ] || { echo "❌ التقرير PDF مش موجود (لا في $REPORT_DIR ولا في الشجرة)" >&2; exit 1; }
cp "$REPORT_MD"  "$STAGE/agri-plus-main/تقرير-الإصلاحات.md"
cp "$REPORT_PDF" "$STAGE/agri-plus-main/تقرير-الإصلاحات.pdf"

# 1-ب) بوابة التجزئة: كل ملف جافاسكربت في الشجرة المسلَّمة لازم يـparse.
# (electron/main.cjs كان فيه `as any` جوه .cjs — إلكترون كان بيموت قبل ما يفتح
#  نافذة، وكل الحراس كانت خضراء. البوابة دي بتقفل الباب ده في البناء نفسه.)
SYNTAX_FAIL=0
while IFS= read -r f; do
  if ! node --check "$f" >/dev/null 2>&1; then
    echo "❌ ملف جافاسكربت مش بيتـparse: ${f#$STAGE/agri-plus-main/}" >&2
    node --check "$f" 2>&1 | sed -n '2,4p' >&2
    SYNTAX_FAIL=1
  fi
done < <(find "$STAGE/agri-plus-main" -type f \( -name '*.cjs' -o -name '*.js' -o -name '*.mjs' \) -not -path '*/node_modules/*')
if [ "$SYNTAX_FAIL" != "0" ]; then
  echo "❌ البناء اتوقف: الشجرة فيها ملف جافاسكربت مايشتغلش — الأرشيف مايتسلّمش" >&2
  exit 1
fi
echo "syntax: كل ملفات الجافاسكربت في الشجرة بتـparse"

# 1-ج) بوابة التحميل: نقطة الدخول لازم تبدأ فعلاً — مش بس تـparse.
# (e100 بيحمّل electron/main.cjs بموديول إلكترون مستعار ويتحقق إنه وصل
#  app.whenReady وفتح نافذة. ملف بيتـparse ومايفتحش نافذة مايتسلّمش.)
if [ -f "$ROOT/tests/guards/e100-entrypoint-loads.ts" ] && [ -d "$ROOT/node_modules" ]; then
  if ! ( cd "$ROOT" && TSX_TSCONFIG_PATH="$ROOT/tsconfig.app.json" npx tsx tests/guards/e100-entrypoint-loads.ts >/tmp/build-e100.log 2>&1 ); then
    echo "❌ نقطة الدخول مااتحمّلتش (الحارس e100 فشل):" >&2
    tail -5 /tmp/build-e100.log >&2
    echo "❌ البناء اتوقف: البرنامج مايفتحش — الأرشيف مايتسلّمش" >&2
    exit 1
  fi
  echo "entry point: $(tail -1 /tmp/build-e100.log | cut -c1-120)"
else
  echo "⚠️  فحص تحميل نقطة الدخول اتخطى: الحراس أو node_modules مش موجودين" >&2
fi

# 1a) dist لازم يكون مطابق لبناء نظيف من نفس الشجرة — الواجهة المسلَّمة هي
#     اللي المالك هيشوفها، ومجلد dist بره بصمة الشجرة فمفيش حاجة تانية تحميه.
BUNDLE_HASH="غير متاح"
if [ -d "$ROOT/node_modules" ]; then
  DIST_CHECK="$(mktemp -d)"
  if ( cd "$ROOT" && npx vite build --outDir "$DIST_CHECK" --emptyOutDir >/dev/null 2>&1 ); then
    if ! diff -r -q "$ROOT/dist" "$DIST_CHECK" >/dev/null 2>&1; then
      echo "❌ dist لا يطابق بناء نظيف من الشجرة — شغّل npm run build قبل التسليم" >&2
      rm -rf "$DIST_CHECK"; exit 1
    fi
    BUNDLE_HASH=$(find "$DIST_CHECK/assets" -name '*.js' -print0 | sort -z | xargs -0 cat | sha256sum | cut -d' ' -f1)
  else
    echo "⚠️  تعذّر بناء الواجهة للمقارنة — dist مش متحقَّق منه" >&2
  fi
  rm -rf "$DIST_CHECK"
else
  echo "⚠️  فحص dist اتخطى: مفيش node_modules (بناء من أرشيف مستخرج)" >&2
fi
echo "bundle: $BUNDLE_HASH"

# 2) سجلات الإثبات من الشجرة الحالية + فحص عدد الحراس
EVID="$STAGE/agri-plus-main/tests/guards/evidence"
mkdir -p "$EVID"
# سجلات الإثبات: من /tmp لو موجودة (تشغيل الجلسة الحالية)، وإلا من الشجرة نفسها
# — كده البناء من أرشيف مستخرج بيشتغل من غير /tmp
SRC_BEFORE=/tmp/evidence-before.txt; SRC_FIXED=/tmp/evidence-after.txt
[ -s "$SRC_BEFORE" ] || SRC_BEFORE="$STAGE/agri-plus-main/tests/guards/evidence/before-original.txt"
[ -s "$SRC_FIXED" ]  || SRC_FIXED="$STAGE/agri-plus-main/tests/guards/evidence/after-fixed.txt"
[ -s "$SRC_BEFORE" ] || { echo "❌ مفيش سجل إثبات قبل (لا في /tmp ولا في الشجرة)" >&2; exit 1; }
[ -s "$SRC_FIXED" ]  || { echo "❌ مفيش سجل إثبات بعد (لا في /tmp ولا في الشجرة)" >&2; exit 1; }
# لو المصدر هو نفس الملف اللي في الشجرة، منعملش نسخ على نفسه
[ "$SRC_BEFORE" = "$EVID/before-original.txt" ] || cp "$SRC_BEFORE" "$EVID/before-original.txt"
[ "$SRC_FIXED"  = "$EVID/after-fixed.txt"  ] || cp "$SRC_FIXED"  "$EVID/after-fixed.txt"
# الإثبات لازم يكون من نفس الشجرة دي: بصمة الشجرة مكتوبة في أول سطر من كل ملف
FP_NOW="$("$ROOT/tools/tree-fingerprint.sh")"
FP_FIXED=$(head -1 "$EVID/after-fixed.txt" | sed 's/^# tree-fingerprint: //')
[ "$FP_FIXED" = "$FP_NOW" ] || { echo "❌ after-fixed.txt من شجرة تانية (بصمة $FP_FIXED ≠ $FP_NOW) — شغّل tools/gen-evidence.sh" >&2; exit 1; }
# سجل «قبل» لازم يحمل بصمة الشجرة الأصلية اللي اشتغل عليها، مش بصمة المعدَّلة
FP_BEFORE=$(head -1 "$EVID/before-original.txt" | sed 's/^# tree-fingerprint: //')
[ -n "$FP_BEFORE" ] || { echo "❌ before-original.txt مالوش بصمة" >&2; exit 1; }
[ "$FP_BEFORE" != "$FP_NOW" ] || { echo "❌ before-original.txt بيحمل بصمة الشجرة المعدَّلة — مش إثبات على الأصلية" >&2; exit 1; }
echo "evidence fingerprint matches tree: $FP_NOW"
printf 'بصمة الشجرة: %s\nبصمة الحزمة (dist): %s\nالتاريخ: %s\n' "$FP_NOW" "$BUNDLE_HASH" "$(date -Is)" > "$STAGE/agri-plus-main/تقرير-الإصلاحات.بصمة.txt"
GUARDS=$(ls "$STAGE/agri-plus-main"/tests/guards/e*.ts | wc -l)
for f in before-original after-fixed; do
  N=$(grep -cE '^(PASS|FAIL|SKIP)' "$EVID/$f.txt" || true)
  [ "$N" = "$GUARDS" ] || { echo "❌ $f.txt فيه $N نتيجة والحراس في الشجرة $GUARDS" >&2; exit 1; }
done
echo "evidence: $GUARDS guards in both logs"
# 2b) أرقام التقرير لازم تطابق الإثبات — تقرير بيخالف دليله يفشل البناء
HEAD=$(grep -oE '<!-- *headline:.*-->' "$STAGE/agri-plus-main/تقرير-الإصلاحات.md" | head -1 || true)
[ -n "$HEAD" ] || { echo "❌ التقرير مالوش سطر headline بأرقامه" >&2; exit 1; }
AFTER_PASS=$(grep -cE '^PASS' "$EVID/after-fixed.txt" || true)
AFTER_SKIP=$(grep -cE '^SKIP' "$EVID/after-fixed.txt" || true)
BEFORE_PASS=$(grep -cE '^PASS' "$EVID/before-original.txt" || true)
BEFORE_SKIP=$(grep -cE '^SKIP' "$EVID/before-original.txt" || true)
for kv in "guards=$GUARDS" "after_pass=$AFTER_PASS" "after_skip=$AFTER_SKIP" "before_pass=$BEFORE_PASS" "before_skip=$BEFORE_SKIP"; do
  case " $HEAD " in
    *" $kv "*) ;;
    *) echo "❌ أرقام التقرير ماتطابقش الإثبات: متوقع $kv — سطر التقرير: $HEAD" >&2; exit 1 ;;
  esac
done
echo "report headline matches evidence: $HEAD"
# أي حارس بيتخطى لازم يكون معلَّم صراحةً إنه محتاج مفتاح البائع (e75/e81/e89).
# غير كده التخطي بيفشل البناء — حارس متخطّي مايعدّيش كإنه نجح بسطر في الرأس.
UNEXPECTED_SKIPS=$(grep -E '^SKIP' "$EVID/after-fixed.txt" | awk '{print $2}' | grep -vE '^e(75|81|89)-' || true)
if [ -n "$UNEXPECTED_SKIPS" ]; then
  echo "❌ حراس اتخطت من غير ما تكون معلَّمة كحارس محتاج مفتاح البائع: $UNEXPECTED_SKIPS" >&2
  exit 1
fi


( cd "$STAGE" && rm -f "$OUT" && zip -r -q "$OUT" agri-plus-main )

# 3) فحص الأرشيف نفسه بعد البناء (مش الشجرة)
# القائمة تتقرأ مرة واحدة في متغير: grep -q مع pipefail بياخد SIGPIPE ويفشل
# البناء السليم (وده حصل فعلاً)، وده كان هيخلّي حد «يصلّح» الفحص بحذفه.
LISTING=$(unzip -Z1 "$OUT")
printf '%s\n' "$LISTING" | grep -x "agri-plus-main/تقرير-الإصلاحات.pdf" >/dev/null || { echo "❌ التقرير PDF مش في الأرشيف" >&2; exit 1; }
printf '%s\n' "$LISTING" | grep -x "agri-plus-main/تقرير-الإصلاحات.md" >/dev/null || { echo "❌ التقرير MD مش في الأرشيف" >&2; exit 1; }
if printf '%s\n' "$LISTING" | grep -E "^agri-plus-main/(dist|node_modules|release)/" >/dev/null; then
  echo "❌ dist/node_modules/release داخل أرشيف المصدر" >&2; exit 1
fi
if printf '%s\n' "$LISTING" | grep -E "license-generator/(keys|issued)" >/dev/null; then
  echo "❌ مفاتيح أو سجل إصدارات داخل الأرشيف" >&2; exit 1
fi
# أي أثر لمادة مفتاح في الأرشيف يفشل البناء، مهما كان مصدره
if printf '%s\n' "$LISTING" | grep -iE "private-key|agri-keys|public-key|\.pem$" >/dev/null; then
  echo "❌ مادة مفتاح داخل الأرشيف" >&2; exit 1
fi
# ولا مفتاح في شجرة التسليم نفسها
if find "$STAGE/agri-plus-main" -name '*.pem' -o -name '*private-key*' | grep -q .; then
  echo "❌ ملف مفتاح في شجرة التسليم" >&2; exit 1
fi
# ولا كود تفعيل صالح يتنقل مع الأرشيف
CHECK_DIR="$(mktemp -d)"
unzip -q "$OUT" -d "$CHECK_DIR"
# المدقق بيستورد src/lib/mobileLicense.ts، وده بيستورد ملفات .ts بامتدادات مخفية؛
# node لوحده بيفشل في تحميلها فكان الفحص كله بيطلع «اتخطى» كل مرة من غير ما حد ياخد باله.
# tsx بيحمّلها زي ما Vite بيعمل، فالفحص بينفّذ فعلاً.
if [ -d "$ROOT/node_modules" ]; then CODE_RUNNER="npx tsx"; else CODE_RUNNER="node"; fi
set +e
$CODE_RUNNER "$ROOT/tools/check-no-live-codes.mjs" "$CHECK_DIR/agri-plus-main"
CODES_RC=$?
set -e
if [ "$CODES_RC" = "1" ]; then echo "❌ كود تفعيل صالح داخل الأرشيف" >&2; rm -rf "$CHECK_DIR"; exit 1; fi
if [ "$CODES_RC" = "3" ]; then echo "⚠️  فحص الأكواد اتخطى: المدقق مش متاح (بناء من شجرة بلا node_modules)" >&2; fi
rm -rf "$CHECK_DIR"

PAGES=$(unzip -p "$OUT" agri-plus-main/تقرير-الإصلاحات.pdf | pdfinfo - 2>/dev/null | awk '/Pages/{print $2}')
echo "built: $OUT ($(du -h "$OUT" | cut -f1), report $PAGES pages)"
