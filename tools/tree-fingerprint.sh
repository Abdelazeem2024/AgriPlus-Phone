#!/usr/bin/env bash
# بصمة الشجرة كلها: كل ملف مؤثر (كود، إعدادات، حزم، أصول، سكربتات، حراس)
# عدا node_modules وdist و.git وسجلات الإثبات نفسها ومجلد المفاتيح.
# أي تغيير في package.json أو index.html أو vite.config أو public أو tools
# بيغيّر البصمة، فالإثبات القديم يبان قديم.
set -euo pipefail
# ROOT اختياري: لو اتمرر مسار شجرة، بيتبصم هو (مش الشجرة اللي السكربت جواها).
# ده اللي بيخلي سجل «قبل» يبصم الشجرة الأصلية فعلاً بدل ما يبصم المعدَّلة.
ROOT="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$ROOT"
find . -type f \
  -not -path './node_modules/*' \
  -not -path './dist/*' \
  -not -path './.git/*' \
  -not -path './tests/guards/evidence/*' \
  -not -path './license-generator/keys/*' \
  -not -path './license-generator/issued/*' \
  -not -name '*.pem' \
  -not -name 'تقرير-الإصلاحات.*' \
  -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1
