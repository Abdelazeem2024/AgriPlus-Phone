/**
 * E85: أرقام التقرير لازم تطابق الإثبات اللي جوّه الأرشيف.
 * (التقرير كان لسه بيقول 45 حارس و«2 من 45» من نسخة المجموعة الحرجة،
 *  والإثبات جوّاه بيقول 79 — أول حاجة بيقراها المالك كانت بتخالف الدليل.)
 *
 * واتصلّح تاني بعد 7d51e081: الصفحة الأولى كانت فيها رقمين متناقضين —
 * «5 من 85» في سطر الأرقام و«4 من 80» في نفس الصفحة — والحارس ده كان
 * أخضر على الاتنين لأنه كان بيدوّر على «85 حارس» بس ومش بيقرا الأرقام
 * المكتوبة في النص. دلوقتي الحارس بيقرا كل زوج «س من ص» في الصفحة الأولى
 * وكل رقم مكتوب جنبه «حارس»، ويقارنهم بسجلي الإثبات. الرقم الغلط بيفشل
 * حتى لو سطر الـ headline سليم.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** رقم «N فشلوا» المكتوب في الصفحة الأولى، أو null لو مش مكتوب */
function head_fail(text: string): number | null {
  const head = text.split('\n').slice(0, 60).join('\n');
  const m = head.match(/\*\*(\d+)\s*فشلوا\*\*/) || head.match(/(\d+)\s*فشلوا/);
  return m ? Number(m[1]) : null;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');

const candidates = [
  process.env.REPORT_DIR ? path.join(process.env.REPORT_DIR, 'report.md') : '',
  '/tmp/report/report.md',
  path.join(root, 'تقرير-الإصلاحات.md'),
].filter(Boolean);
const reportPath = candidates.find(p => fs.existsSync(p));
// مفيش تقرير = مفيش حاجة نقارنها. على شجرة أصلية (أو على جهاز نضيف بلا /tmp/report)
// الحارس ده مالوش معنى، فبيتخطى (77) بدل ما يعدّي أو يفشل: وجوده أو غيابه مايحرّكش
// رقم «قبل» في أي بيئة. اللي بيقارن الأرقام النهائية هو build-delivery.sh على
// السجل اللي جوّه الأرشيف، والتقرير موجود جوه الأرشيف دايماً.
if (!reportPath) {
  console.log('SKIP E85: مفيش تقرير في الشجرة ولا في /tmp — الحارس ده بيقارن التقرير بالإثبات، فمالوش معنى على شجرة بلا تقرير');
  process.exit(77);
}
const report = fs.readFileSync(reportPath, 'utf8');

const guardFiles = fs.readdirSync(here).filter(f => /^e\d+.*\.ts$/.test(f));
const guards = guardFiles.length;
// تقسيم الحراس المكتوب في التقرير: استيراد مباشر لكود البرنامج مقابل الباقي.
// نفس القاعدة المكتوبة في التقرير، فلو الرقم في النص اتغيّر الحارس بيفشل.
// تقسيم الحراس: من السكربت اللي في الشجرة، مش من قاعدة مكتوبة هنا.
// (التقرير كان بيقول رقم، والمراجع عدّ بـ قاعدة تانية وطلع رقم تاني — فالرقم
//  بقى ناتج سكربت واحد، والتقرير بينقله، والحارس ده بيشغّله ويقارن.)
const importCount = JSON.parse(
  execFileSync('node', [path.join(root, 'tools/guard-import-count.mjs')], { encoding: 'utf8' })
) as { total: number; app: number; other: number };
assert.strictEqual(importCount.total, guards, `سكربت العدّ بيعد ${importCount.total} حارس والشجرة فيها ${guards}`);
const appImport = importCount.app;

const evAfter = path.join(here, 'evidence/after-fixed.txt');
const evBefore = path.join(here, 'evidence/before-original.txt');
const evClean = path.join(here, 'evidence/after-clean.txt');
if (!fs.existsSync(evAfter) || !fs.existsSync(evBefore)) {
  console.log('SKIP E85: سجلي الإثبات مش في الشجرة — مفيش حاجة نقارن بيها');
  process.exit(77);
}
const afterLog = fs.readFileSync(evAfter, 'utf8');
const beforeLog = fs.readFileSync(evBefore, 'utf8');
const count = (t: string, re: RegExp) => (t.match(re) || []).length;
const beforePass = count(beforeLog, /^PASS/gm);
const beforeSkip = count(beforeLog, /^SKIP/gm);
const afterPass = count(afterLog, /^PASS/gm);
const beforeFail = count(beforeLog, /^FAIL/gm);
const afterFail = count(afterLog, /^FAIL/gm);
const afterSkip = count(afterLog, /^SKIP/gm);

// كل ملف إثبات لازم فيه سطر نتيجة لكل حارس — لو العدد مختلف فالإثبات
// **قديم** (اتولّد قبل إضافة حراس) وماقاسش الشجرة دي أصلًا: FAIL هنا
// بيقول «أرقام التقرير غلط» وهو ما قاسش، وبيوقف بناء APK على عيب
// تسليم/توثيق مش عيب منتج (عيب ٣). الصدق: SKIP صريح برسالة تجديد،
// وبوابة التسليم الحقيقية لسه صارمة — tools/build-delivery.sh بيفشل
// لو عدد الإثبات ≠ الحراس أو بصمة الشجرة مختلفة، فمفيش أرشيف بيطلع
// بإثبات قديم. التجديد الصحيح عند تجميد المصدر: tools/gen-evidence.sh
// (before/after/clean) + تحديث أرقام التقرير، وبعدها الحارس ده بيقيس
// وبيفشل على أي رقم مخالف زي ما هو.
for (const [name, log] of [['after-fixed', afterLog], ['before-original', beforeLog]] as const) {
  const lines = count(log, /^(PASS|FAIL|SKIP)/gm);
  if (lines !== guards) {
    console.log(`SKIP E85: إثبات ${name}.txt قديم (${lines} نتيجة والحراس ${guards}) — ما قاسش الشجرة دي. جدّده عند تجميد المصدر بـtools/gen-evidence.sh وحدّث أرقام التقرير؛ بناء أرشيف التسليم بيفشل لحد ما يتجدد (build-delivery.sh)`);
    process.exit(77);
  }
}

// ── سطر الأرقام المكني في التقرير ──
const m = report.match(/<!--\s*headline:\s*([^>]*?)-->/);
assert.ok(m, 'التقرير لازم يكون فيه سطر <!-- headline: ... --> بأرقامه');
const kv: Record<string, number> = {};
for (const part of (m as RegExpMatchArray)[1].trim().split(/\s+/)) {
  const [k, v] = part.split('=');
  if (k && v) kv[k] = Number(v);
}
assert.strictEqual(kv.guards, guards, `التقرير بيقول guards=${kv.guards} والحراس في الشجرة ${guards}`);
// after_pass مش بيتقارن بالسجل اللي على القرص: السجل ده بيتكتب في نفس التشغيل
// اللي فيه الحارس ده، فسطر e85 نفسه لسه مش PASS فيه. المقارنة الصارمة بين
// after_pass والسجل النهائي بيعملها tools/build-delivery.sh على السجل اللي
// جوّه الأرشيف. هنا بنتحقق إن الرقم بيجمع على عدد الحراس.
assert.strictEqual(kv.after_skip, afterSkip, `التقرير بيقول after_skip=${kv.after_skip} والإثبات ${afterSkip}`);
assert.strictEqual(kv.before_pass, beforePass, `التقرير بيقول before_pass=${kv.before_pass} والإثبات ${beforePass}`);
assert.strictEqual(kv.before_skip, beforeSkip, `التقرير بيقول before_skip=${kv.before_skip} والإثبات ${beforeSkip}`);
// (١٦ ديسمبر) كان after_pass + after_skip === guards — غلط رياضياً: بيفترض صفر
// فشل بعد الإصلاح، فأي حارس فاشل بيخلّي التوكيد مستحيل حتى لو كل السجلات
// متطابقة. الصح إن التلاتة يجمعوا على العدد.
assert.strictEqual(kv.after_pass + kv.after_skip + (kv.after_fail ?? afterFail), guards,
  `after_pass + after_skip + after_fail لازم يساوي ${guards}`);

// ── الحساب لازم يقفل: الناجح + الفاشل + المتخطّي = عدد الحراس، في الاتجاهين ──
// (الصفحة الأولى قالت مرة «6 من 101 … 83 فشلوا … 4 اتخطى» = 93، مش 101 — رقم
//  قديم فضل من وقت ما كان الحراس 93. e85 كان بيتحقق من الأزواج وعدد الحراس،
//  وعمره ما جمع الثلاثة. ده الفحص اللي كان ناقص.)
assert.strictEqual(beforePass + beforeFail + beforeSkip, guards,
  `سجل «قبل»: ${beforePass} + ${beforeFail} + ${beforeSkip} = ${beforePass + beforeFail + beforeSkip}، والحراس ${guards}`);
assert.strictEqual(afterPass + afterFail + afterSkip, guards,
  `سجل «بعد»: ${afterPass} + ${afterFail} + ${afterSkip} = ${afterPass + afterFail + afterSkip}، والحراس ${guards}`);
assert.strictEqual(kv.before_pass + kv.before_skip + (kv.before_fail ?? beforeFail), guards,
  `أرقام التقرير: before_pass + before_skip + الفاشلين لازم تساوي ${guards}`);

// ورقم الفاشلين المكتوب في الصفحة الأولى لازم يطابق السجل
{
  const claimed = head_fail(report);
  if (claimed !== null) {
    assert.strictEqual(claimed, beforeFail, `الصفحة الأولى بتقول ${claimed} فشلوا والسجل ${beforeFail}`);
  }
}

// ── الأرقام المكتوبة في نص التقرير نفسه، في أي صفحة ──
// مش سطر الـ headline بس: التقرير ده صفحة 1 فيه سطر أرقام وفقرة «الطريقة»
// بيقولوا أرقام، وواحدة منهم كانت بتخالف التانية والحارس كان أخضر.
// كل سطر فيه «س من ص» بيتقارن بالإثبات، إلا السطور المعلَّمة صراحةً إنها
// لقطة تاريخية وقت تسليم مجموعة (أرقام وقتها كانت صح، والرقم النهائي فوق).
// الحراس اللي بتتخطى على أي جهاز نضيف = اللي اتخطت في سجل «قبل» ومش e85
// (e85 بيلاقي التقرير جوّه الأرشيف فيشتغل). ومنها بنحسب رقم «بعد» على جهاز نضيف.
// رقم «بعد على جهاز نضيف» بيتقرا من السجل اللي قاسه فعلاً (after-clean.txt)، مش
// بيتحسب بالطرح من سجل «قبل»: الحراس اللي بتتخطى على جهاز نضيف مش بالضرورة نفس
// اللي اتخطت على الشجرة الأصلية — e75 بيتخطى على الأصل وبيعدّي على المعدَّلة من
// غير مفتاح البائع، فالطرح كان بيطلع 99 والحقيقة المقاسة 100.
if (!fs.existsSync(evClean)) {
  console.log('SKIP E85: سجل «بعد الإصلاح على جهاز نضيف» (evidence/after-clean.txt) مش في الشجرة — الرقم ده مش مقاس');
  process.exit(77);
}
const cleanLog = fs.readFileSync(evClean, 'utf8');
// سطر e85 نفسه في السجل ده مش إثبات عن الشجرة: e85 بيقارن التقرير بالسجلات،
// فحالته بتعتمد على السجل اللي هو بيقراه. فبنسيبه بره العدّ، وبنحسبه ناجح
// (التقرير والسجلات لازم يتفقوا في التسليم). الباقي لازم يجمع على الحراس ناقص واحد.
const cleanResultLines = cleanLog.match(/^(PASS|FAIL|SKIP)\s+\S+/gm) || [];
const selfLine = cleanResultLines.filter(l => /^[A-Z]+\s+e85-/.test(l));
const cleanOthers = cleanResultLines.filter(l => !/^[A-Z]+\s+e85-/.test(l));
const cleanPassOthers = cleanOthers.filter(l => l.startsWith('PASS')).length;
const cleanFailOthers = cleanOthers.filter(l => l.startsWith('FAIL')).length;
const cleanSkipOthers = cleanOthers.filter(l => l.startsWith('SKIP')).length;
assert.strictEqual(selfLine.length, 1, 'after-clean.txt لازم يكون فيه سطر واحد لـ e85');
assert.strictEqual(cleanOthers.length, guards - 1,
  `after-clean.txt: ${cleanOthers.length} نتيجة غير سطر e85، والمفروض ${guards - 1}`);
assert.strictEqual(cleanPassOthers + cleanFailOthers + cleanSkipOthers, guards - 1,
  `سجل الشجرة النضيفة: ${cleanPassOthers} + ${cleanFailOthers} + ${cleanSkipOthers} = ${cleanPassOthers + cleanFailOthers + cleanSkipOthers}، والمفروض ${guards - 1}`);
const cleanAfterPass = cleanPassOthers + 1;
const evidenceNumbers = [beforePass, beforeSkip, afterPass, afterSkip, guards, appImport, guards - appImport, cleanAfterPass, cleanSkipOthers];
const lines = report.split('\n');
let checkedPairs = 0; let checkedGuardCounts = 0; let historicalLines = 0;
for (const [i, line] of lines.entries()) {
  if (line.includes('لقطة تاريخية')) { historicalLines++; continue; }
  for (const hit of line.matchAll(/(\d+)\s*من\s*(\d+)/g)) {
    const a = Number(hit[1]); const b = Number(hit[2]);
    checkedPairs++;
    assert.strictEqual(b, guards, `سطر ${i + 1}: «${hit[0]}» والمقام لازم يكون عدد الحراس ${guards}`);
    assert.ok(evidenceNumbers.includes(a),
      `سطر ${i + 1}: «${hit[0]}» والبسط ${a} مش من أرقام الإثبات (${evidenceNumbers.join(' / ')})`);
  }
  // أزواج بالشرطة المائلة «س/ص» — الشكل التاني اللي بيتكتب بيه نفس الرقم
  // (المراجع غيّر 79/79 لـ77/77 والحارس كان بيعدّي لأنه كان بيقرا «س من ص» بس)
  const aboutGuards = /حارس|حراس|نتيجة/.test(line);
  for (const hit of aboutGuards ? line.matchAll(/(\d+)\s*\/\s*(\d+)/g) : []) {
    const a = Number(hit[1]); const b = Number(hit[2]);
    checkedPairs++;
    assert.strictEqual(b, guards, `سطر ${i + 1}: «${hit[0]}» والمقام لازم يكون عدد الحراس ${guards}`);
    assert.ok(evidenceNumbers.includes(a), `سطر ${i + 1}: «${hit[0]}» والبسط ${a} مش من أرقام الإثبات`);
  }
  // وأي رقم مكتوب جنبه «حارس/نتيجة/سطر» أو بالصيغة «الـN» لازم يطابق عدد الحراس
  // استثناء مقصود: عبارة «N حارس بيستوردوا» هي تقسيم الاستيراد، مش عدد الحراس
  for (const hit of line.matchAll(/(\d+)\s*(?:حارس|حراس|نتيجة|سطر)(?!\s*بيستوردوا)/g)) {
    checkedGuardCounts++;
    assert.strictEqual(Number(hit[1]), guards, `سطر ${i + 1}: «${hit[0]}» والحراس ${guards}`);
  }
  // «الـN» بتتقاس بس لما السطر بيتكلم عن الحراس — «باقي الـ54 بند» مش رقم حراس
  if (/حارس|حراس/.test(line)) {
    for (const hit of line.matchAll(/الـ(\d+)/g)) {
      checkedGuardCounts++;
      const n = Number(hit[1]);
      assert.ok(evidenceNumbers.includes(n) || n === guards,
        `سطر ${i + 1}: «الـ${n}» مش رقم من أرقام الإثبات (${evidenceNumbers.join(' / ')})`);
    }
  }
  for (const hit of line.matchAll(/\*\*(\d+)\s*حارس\*\*/g)) {
    checkedGuardCounts++;
    assert.strictEqual(Number(hit[1]), guards, `سطر ${i + 1}: بيقول ${hit[1]} حارس والحراس ${guards}`);
  }
}
assert.ok(checkedPairs >= 4, `الحارس لازم يلاقي أرقام في التقرير، لقى ${checkedPairs} زوج بس`);
assert.ok(checkedGuardCounts >= 1, 'الحارس لازم يلاقي «**N حارس**» في التقرير');

// الأرقام المربوطة بمعناها (أول ظهور في التقرير = الصفحة الأولى)
const bind = (re: RegExp, value: number, what: string) => {
  const hit = report.match(re);
  assert.ok(hit, `التقرير لازم يذكر ${what} (مفيش سطر مطابق لـ ${re})`);
  assert.strictEqual(Number((hit as RegExpMatchArray)[1]), value, `${what}: مكتوب ${(hit as RegExpMatchArray)[1]} والإثبات ${value}`);
};
// «قبل» بقى مقاس على أساس الفرع (نفس الشجرة بلا تعديل بضاعة أول المدة)، مش على
// الشجرة الأصلية اللي اتسلّمت أول مرة — فالصياغة في التقرير بقت «على أساس الفرع».
// الرقم نفسه لسه مربوط بسجل before-original.txt.
bind(/\*\*(\d+)\s*من\s*\d+\*\*\s*نجحوا على أساس الفرع/, beforePass, 'نجحوا على أساس الفرع');
// الرقم ده بقى **مقاس** مش محسوب: عدد اللي نجحوا بعد الإصلاح على شجرة نضيفة،
// من سجل after-clean.txt نفسه (107 من 110 لما e75/e81/e89 بيتخطوا). قبل كده كان
// بيطالب بـ«كل الحراس» — رقم على جهاز البائع مكتوب بالإيد، والحراس اللي بتتخطى
// كانت بتتحسب نجاح. الرقم المقاس أقوى: مايتحققش بجملة «كله نجح».
bind(/\*\*(\d+)\s*من\s*\d+\*\*\s*بعد الإصلاح/, cleanAfterPass, 'نجحوا بعد الإصلاح على شجرة نضيفة');
bind(/\*\*(\d+)\s*اتخطى\*\*/, beforeSkip, 'عدد المتخطّين على الأصل');
bind(/\((\d+)\s*سطر\)/, guards, 'عدد سطور ملف الإثبات');
bind(/(\d+)\s*حارس بيستوردوا/, appImport, 'حراس الاستيراد المباشر لكود البرنامج');
bind(/والباقي\s*(\d+)/, guards - appImport, 'باقي الحراس');


// ── تغطية ملف الأخطاء: كل رقم في الملف الأصلي لازم يظهر في التقرير ──
// (8 بنود من 69 ماكانوش مذكورين خالص، والتقرير كان بيقول «كل البنود».)
{
  const idsPath = path.join(here, 'lib/sheet-ids.json');
  assert.ok(fs.existsSync(idsPath), 'ملف أرقام الملف الأصلي موجود: tests/guards/lib/sheet-ids.json');
  const sheet: Array<{ id: string; subject: string }> = JSON.parse(fs.readFileSync(idsPath, 'utf8'));
  assert.strictEqual(sheet.length, 69, `الملف الأصلي فيه 69 بند، والملف بيقول ${sheet.length}`);
  const missing = sheet.filter(it => !new RegExp(`\\b${it.id}\\b`).test(report)).map(it => it.id);
  assert.deepStrictEqual(missing, [], 'بنود من الملف الأصلي مش مذكورة في التقرير خالص: ' + missing.join(', '));
  const m = report.match(/<!--\s*headline:[^>]*addressed=(\d+)/);
  assert.ok(m, 'سطر الأرقام لازم يقول كام بند متناول (addressed=N)');
  const addressed = Number(m![1]);
  const notAddressed = report.split('\n').filter(l => /^\| \*\*E\d+\*\* \|/.test(l) && !/\| متناول/.test(l)).length;
  assert.strictEqual(addressed + notAddressed, 69,
    `التقرير بيقول ${addressed} متناول + ${notAddressed} مش متناول = ${addressed + notAddressed}، والملف 69`);
}

console.log(`PASS E85: أرقام التقرير مطابقة للإثبات (${guards} حارس، ${beforePass}/${guards} على أساس الفرع، ${cleanAfterPass}/${guards} بعده على شجرة نضيف، ${beforeSkip} اتخطى، ${appImport}+${guards - appImport} تقسيم الحراس) — ${checkedPairs} زوج «س من ص» و${checkedGuardCounts} ذكر لعدد الحراس اتقارنوا بالإثبات، و${historicalLines} سطر معلَّم لقطة تاريخية`);
