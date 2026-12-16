/**
 * E130 (تدقيق مستقل، ١٣ ديسمبر ٢٠٢٦): تاريخ المستند على الهاتف = **اليوم المحلي**، مش يوم UTC.
 *
 * العيب المقيس: كل شاشات المستندات وحركات المخزون في نسخة الهاتف كانت بتاخد تاريخها من
 * `new Date().toISOString().split('T')[0]` — أي **يوم UTC**. في مصر (+٢) أي مستند بيتعمل بين
 * نص الليل و٢ صبيحاً بياخد تاريخ أمس:
 *   new Date(2026, 11, 12, 1, 30)  =>  UTC 2026-12-11T23:30Z  =>  «2026-12-11»
 * وفاتورة ١ ديسمبر ١٢:٢٠ ص بتقع في **شهر نوفمبر**، فتقارير الشهر واليوم بتغلط، وحركة المخزون
 * وطبقة التكلفة بياخدوا تاريخ أمس كمان (فترتيب FIFO والفترة في التقرير بيبقوا غلط).
 *
 * الإصلاح: الدالة الموجودة أصلاً في المشروع `localDateString()` (src/lib/utils.ts:41) — تاريخ
 * اليوم بالتوقيت المحلي.
 *
 * الحارس ده بيفحص تلات حاجات:
 *   ١) السلوك: `localDateString` بيرجّع اليوم المحلي، والقياس المرجعي (يوم UTC) بيتغيّر عنه.
 *      **بيتقاس في عملية فرعية بـ`TZ=Africa/Cairo`** — لأن القياس نفسه (٠١:٣٠ محلياً = ٢٣:٣٠Z
 *      اليوم اللي فات) مالوش معنى على جهاز ساعته UTC. الحارس مايعتمدش على توقيت بيئة التشغيل:
 *      لو اعتمد عليها، كان بيفشل على GitHub (UTC) وهو شغال صح.
 *   ٢) مفيش موقع في المصدر بياخد تاريخ اليوم بـUTC، بالصيغتين:
 *      `toISOString().split('T')[0]` و`toISOString().slice(0, 10)`.
 *      الاستثناء الوحيد المكتوب صريح: سطر المقارنة في `isValidDateString` الموسوم `UTC-UTC-safe`
 *      (الطرفين UTC فالمقارنة سليمة). أسماء ملفات التنزيل مالهاش استثناء: ملف اتطبّع ١ صباحاً
 *      اسمه بتاريخ أمس بيغلّط صاحب المحل، فاسم الملف بيتحسب تاريخ محلي زيه زي المستند.
 *   ٣) أي موقع جديد بالصيغتين بلا استثناء مكتوب بيحمّر الحارس.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const HERE = path.dirname(SELF);
const ROOT = path.resolve(HERE, '../..');

// ── ١) السلوك: في عملية فرعية بساعة القاهرة ──────────────────────────────────
if (process.argv[2] === '--child') {
  const { localDateString } = await import('../../src/lib/utils');

  // ٠١:٣٠ محلياً يوم ١٢ ديسمبر => UTC ٢٣:٣٠ يوم ١١.
  const oneThirty = new Date(2026, 11, 12, 1, 30, 0);
  assert.equal(localDateString(oneThirty), '2026-12-12', 'localDateString مش بيرجّع اليوم المحلي');
  assert.equal(oneThirty.toISOString().split('T')[0], '2026-12-11', 'القياس اللي العيب اتصحّح بسببه اتغيّر، راجع الحارس');

  // حدّ الشهر: ٠٠:٢٠ يوم ١ ديسمبر محلياً = ٣٠ نوفمبر في UTC.
  const monthEdge = new Date(2026, 11, 1, 0, 20, 0);
  assert.equal(localDateString(monthEdge), '2026-12-01', 'حدّ الشهر المحلي غلط');
  assert.equal(monthEdge.toISOString().split('T')[0], '2026-11-30', 'القياس المرجعي لحدّ الشهر اتغيّر');

  console.log('CHILD-OK');
  process.exit(0);
}

const child = spawnSync('tsx', [SELF, '--child'], {
  encoding: 'utf8',
  cwd: ROOT,
  env: {
    ...process.env,
    TZ: 'Africa/Cairo',
    TSX_TSCONFIG_PATH: path.join(ROOT, 'tsconfig.app.json'),
  },
  timeout: 90000,
});
if (child.status !== 0) {
  process.stderr.write((child.stderr || '') + (child.stdout || '') || 'العملية الفرعية فشلت بدون مخرج');
  process.stderr.write('\nفشل القياس المحلي (TZ=Africa/Cairo)، الحارس ده بيقيس بساعة القاهرة صراحةً.\n');
  process.exit(1);
}

// ── ٢) المصدر: مفيش يوم UTC في أي مكان ─────────────────────────────────────
const SPLIT = "toISOString().split('T')[0]";
const SLICE = 'toISOString().slice(0, 10)';
// استثناء صريح مكتوب في السطر نفسه، لسطر المقارنة اللي طرفيه UTC.
const SAFE_MARKER = 'UTC-UTC-safe';

const offenders: string[] = [];
const walk = (dir: string) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full); continue; }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    const lines = fs.readFileSync(full, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const rel = path.relative(ROOT, full) + ':' + (i + 1);
      if (line.includes(SPLIT)) { offenders.push(rel + ' (split)'); return; }
      if (!line.includes(SLICE)) return;
      if (line.includes(SAFE_MARKER)) return;
      offenders.push(rel + ' (slice)');
    });
  }
};
walk(path.join(ROOT, 'src'));
assert.deepEqual(offenders, [], 'مواقع لسه بتاخد تاريخ اليوم بـUTC: ' + offenders.join(' · '));

console.log('PASS E130: تاريخ المستند محلي (2026-12-12 عند 01:30 القاهرة)، ومفيش موقع UTC في src');
