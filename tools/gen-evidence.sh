#!/usr/bin/env bash
# يولّد سجلات الإثبات، كل واحد ببصمة الشجرة اللي اشتغل عليها فعلاً.
#
#   bash tools/gen-evidence.sh            # التلاتة (بياخد حوالي 4 دقايق)
#   bash tools/gen-evidence.sh after      # الشجرة المعدَّلة زي ما هي (فيها مجلد مفاتيح البائع)
#   bash tools/gen-evidence.sh clean      # شجرة نضيفة: نفس الشجرة بلا license-generator/keys
#   bash tools/gen-evidence.sh before     # الشجرة الأصلية
#
#   SCOPE='^e[0-2]' bash tools/gen-evidence.sh clean    # جزء واحد بس (المهلة قصيرة)
#
# سجل «clean» هو الرقم اللي أي حد بيعيده على جهاز نضيف: الشجرة دي مفيهاش مجلد
# license-generator/keys، فحراس المفتاح (e75، e81، e89) بتتخطى هناك.
# سطر «مفاتيح داخل الشجرة» في أول كل سجل بيقول المجلد ده موجود ولا لأ وبإيه
# (بالاسم بس، مش بالمحتوى)، لأن البصمة بتستثني المجلد ده فمش بتشوفه.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PATCHED="${PATCHED:-$ROOT}"
ORIGINAL="${ORIGINAL:-/tmp/orig}"
CLEAN_TREE="${CLEAN_TREE:-/tmp/clean-tree}"
CLEAN_HOME="${CLEAN_HOME:-/tmp/cleanhome}"
MODE="${1:-all}"

LOCK_FP=$(sha256sum package-lock.json 2>/dev/null | cut -d' ' -f1 || true); [ -n "${LOCK_FP:-}" ] || LOCK_FP="مفيش"
AUTOTABLE=$(node -p "require('./node_modules/jspdf-autotable/package.json').version" 2>/dev/null || echo "مش مثبَّت")

# سطر البيئة بيوصف الـ HOME اللي الحراس هتشتغل تحته فعلاً، مش الـ HOME بتاع الشل
envline() {
  local run_home="$1" keys_state report_state
  keys_state=$([ -d "$run_home/agri-keys" ] && echo "موجود" || echo "مش موجود")
  report_state=$([ -s /tmp/report/report.md ] && echo "موجود" || echo "مش موجود")
  echo "# بيئة: package-lock ${LOCK_FP:0:16} — jspdf-autotable $AUTOTABLE — ~/agri-keys $keys_state — /tmp/report $report_state — HOME $run_home"
}

# مجلد المفاتيح جوه الشجرة: البصمة بتستثنيه، فبنقول صريح موجود ولا لأ وبإيه
keysline() {
  local root="$1"
  local kd="$root/license-generator/keys" names
  if [ -d "$kd" ]; then
    names=$(ls -A "$kd" 2>/dev/null | sort | tr '\n' ' ')
    echo "# مفاتيح داخل الشجرة: license-generator/keys موجود — بالاسم: ${names:-(فاضي)}"
  else
    echo "# مفاتيح داخل الشجرة: license-generator/keys مش موجود — شجرة نضيفة"
  fi
}

# SCOPE يخليك تشغّل جزء من الحراس في تشغيل لوحده (التشغيل الكامل بياخد أكتر من دقيقتين)
run_all() { tsx tests/guards/run-all.mjs "${SCOPE:-^e[0-2]}" 2>&1 || true; [ -n "${SCOPE:-}" ] || tsx tests/guards/run-all.mjs '^e[3-9]' 2>&1 || true; }

if [ "$MODE" = "all" ] || [ "$MODE" = "after" ]; then
  cd "$PATCHED"
  { echo "# tree-fingerprint: $("$PATCHED/tools/tree-fingerprint.sh")"; echo "# patched: $PATCHED $(date -Is) — guards: $(ls tests/guards/e*.ts | wc -l)"; \
    envline "$HOME"; keysline "$PATCHED"; run_all; } > /tmp/evidence-after.txt
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "clean" ]; then
  cd "$CLEAN_TREE"
  { echo "# tree-fingerprint: $("$PATCHED/tools/tree-fingerprint.sh" "$CLEAN_TREE")"; echo "# clean-tree: $CLEAN_TREE $(date -Is) — guards: $(ls tests/guards/e*.ts | wc -l)"; \
    envline "$CLEAN_HOME"; keysline "$CLEAN_TREE"; HOME="$CLEAN_HOME" run_all; } > /tmp/evidence-after-clean.txt
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "before" ]; then
  if [ -d "$ORIGINAL/tests/guards" ]; then
    cp -a "$PATCHED/tests/guards/." "$ORIGINAL/tests/guards/"
    cd "$ORIGINAL"
    # بنمرر مسار الأصل صراحةً: السكربت بيبصم الشجرة اللي هو جواها لو مفيش وسيط
    { echo "# tree-fingerprint: $("$PATCHED/tools/tree-fingerprint.sh" "$ORIGINAL")"; echo "# original: $ORIGINAL $(date -Is) — guards: $(ls tests/guards/e*.ts | wc -l)"; \
      envline "$CLEAN_HOME"; keysline "$ORIGINAL"; HOME="$CLEAN_HOME" run_all; } > /tmp/evidence-before.txt
  fi
fi

for f in /tmp/evidence-after.txt /tmp/evidence-after-clean.txt /tmp/evidence-before.txt; do
  [ -s "$f" ] && echo "$f: $(grep -cE '^(PASS|FAIL|SKIP)' "$f" || true) سطر نتيجة"
done
