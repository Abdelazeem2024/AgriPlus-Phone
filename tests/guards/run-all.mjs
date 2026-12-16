/**
 * يشغّل كل الحرّاس، كل واحد في عملية مستقلة، ويطبع النتيجة.
 *
 * ملاحظتان مقصودتان:
 * 1) بعض الحرّاس (زي e73) بتشغّل أداة التوليد الحقيقية، والأداة بتسجّل كل كود
 *    بتصدره في license-generator/issued/*.json — يعني التشغيل بيكتب ملفات
 *    جوه الشجرة. المجلد ده مستثنى من الأرشيف ومن git (e39 وe76 بيتأكدوا)،
 *    ومسحه آمن. مش حاجة بتتسرب؛ بس مش عايزين حد يتفاجئ.
 * 2) الحرّاس بتتشافي واحدة ورا التانية (مش بالتوازي) عن قصد: e19b بيفتح شاشة
 *    الأرباح ويستنى الرسم، وتشغيله تحت حمل متوازي بيخليه يهتز. لو شغّلت
 *    الحرّاس بالتوازي بنفسك، e19b ممكن يطلع أحمر كاذب.
 * كود الخروج 77 = SKIP: الحارس ماقاسش حاجة (مثلاً السر مش موجود)، فمابيتحسبش نجاح.
 */
import { readdirSync, readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const filter = process.argv[2] ? new RegExp(process.argv[2]) : null;
const files = readdirSync(here).filter(f => /^e\d+.*\.ts$/.test(f) && (!filter || filter.test(f))).sort();

// ── نضافة الشجرة (E166) ──
// تشغيل الحراس ممنوع يغيّر أي ملف في شجرة المنتج. اللي اتغيّر بيتقال بالاسم،
// والتشغيل بيفشل بصوت عالي — عشان «اللي بيتشحن = اللي في المصدر» تفضل حقيقة
// مش وعد. (الحالة اللي كشفتها: أداة التوليد كانت بتكتب license-generator/issued/.)
const repoRoot = path.join(here, '../..');
const SNAP_SKIP = new Set(['node_modules', 'dist', '.git', 'coverage', '.vite', '.next']);
function snapshot(root) {
  const out = new Map();
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (SNAP_SKIP.has(e.name)) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs, r);
      else if (e.isFile()) out.set(r, crypto.createHash('sha256').update(readFileSync(abs)).digest('hex'));
    }
  };
  walk(root, '');
  return out;
}
const snapBefore = snapshot(repoRoot);
let failed = 0;
let skipped = 0;
// سطور البيئة بتتطبع في الآخر، ومصدرها **نتايج الحراس نفسها** مش وجود متغيّر
// بيئة: سطر بيقول «اتخطى» وسطر تاني في نفس السجل بيقول PASS هو تناقض.
const resultLines = [];
const statusOf = new Map();
for (const f of files) {
  const root = path.join(here, '../..');
  // نفس إعداد JSX بتاع التطبيق (react-jsx) عشان الشاشات تترسم في الحارس
  // tsx والأدوات المحلية في PATH صراحةً: حراس بتولّد عمليات فرعية بـtsx
  // (e130/e162…) كانت بتفشل بـstatus=null لو التشغيل مش من npm test.
  const binDir = path.join(root, 'node_modules', '.bin');
  const r = spawnSync('tsx', [path.join(here, f)], {
    encoding: 'utf8', cwd: root,
    env: {
      ...process.env,
      PATH: binDir + path.delimiter + (process.env.PATH || ''),
      TSX_TSCONFIG_PATH: path.join(root, 'tsconfig.app.json')
    }
  });
  const out = (r.stdout || '').trim();
  const err = (r.stderr || '').trim();
  if (r.status === 0) {
    statusOf.set(f, 'PASS');
    resultLines.push(`PASS  ${f}  ${out.split('\n').pop()}`);
  } else if (r.status === 77) {
    skipped++;
    statusOf.set(f, 'SKIP');
    resultLines.push(`SKIP  ${f}  ${out.split('\n').pop()}`);
  } else {
    failed++;
    statusOf.set(f, 'FAIL');
    resultLines.push(`FAIL  ${f}`);
    resultLines.push('      ' + (err.split('\n').slice(0, 6).join('\n      ') || out));
  }
}

// سطر البيئة: من النتيجة الفعلية للحارس، مش من متغيّر بيئة
{
  const st = (prefix) => {
    const hit = [...statusOf.entries()].find(([name]) => name.startsWith(prefix));
    return hit ? hit[1] : 'غايب';
  };
  const keyNames = ['e75', 'e81', 'e89'];
  const present = keyNames.filter(g => st(g) !== 'غايب');
  if (present.length === 0) {
    console.log(`# بيئة: حراس مفتاح البائع مش في التشغيل ده (النطاق: ${filter ? filter.source : 'الكل'})`);
  } else {
    const keyGuards = present.map(g => `${g}=${st(g)}`).join(' ');
    const keyRan = present.some(g => st(g) === 'PASS');
    console.log(keyRan
      ? `# بيئة: حراس مفتاح البائع اشتغلوا فعلاً (${keyGuards}) — المفتاح كان موجود على الجهاز`
      : `# بيئة: حراس مفتاح البائع اتخطوا أو فشلوا (${keyGuards}) — المفتاح مش موجود على الجهاز`);
  }
  const e90 = st('e90');
  console.log(e90 === 'غايب'
    ? `# بيئة: e90 مش في التشغيل ده (النطاق: ${filter ? filter.source : 'الكل'})`
    : e90 === 'PASS'
      ? '# بيئة: e90 نص القاعدة اتنفّذ فعلاً على قاعدة حقيقية (PASS)'
      : `# بيئة: e90 نص القاعدة مااتقاسش (${e90}) — شوف سطر الحارس`);
}
// ── نتيجة فحص النضافة (E166): بعد كل الحراس ──
const snapAfter = snapshot(repoRoot);
const purityChanged = [...snapAfter.keys()].filter(k => snapBefore.has(k) && snapBefore.get(k) !== snapAfter.get(k));
const purityAdded = [...snapAfter.keys()].filter(k => !snapBefore.has(k));
const purityRemoved = [...snapBefore.keys()].filter(k => !snapAfter.has(k));
const purityDirty = [...purityChanged, ...purityAdded.map(k => '+' + k), ...purityRemoved.map(k => '-' + k)];
if (purityDirty.length) {
  failed++;
  resultLines.push(`FAIL  tree-purity  FAIL E166: ${purityDirty.length} ملف في شجرة المنتج اتغيّر بسبب تشغيل الحراس: ${purityDirty.slice(0, 8).join('، ')}`);
} else {
  resultLines.push(`PURITY: نظيف — تشغيل ${files.length} حارس ما غيّرش ولا ملف في شجرة المنتج (${snapAfter.size} ملف اتقارنوا بالبصمة)`);
}

for (const line of resultLines) console.log(line);
console.log(`\n${files.length - failed - skipped}/${files.length} نجحت، ${skipped} اتخطت، ${failed} فشلت`);
process.exit(failed ? 1 : 0);
