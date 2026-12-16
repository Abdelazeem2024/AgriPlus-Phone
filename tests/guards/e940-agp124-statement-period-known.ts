/**
 * E940 (AGP-124 / P-073 / B-06): كشف المندوب بفلتر تاريخ — «الرصيد مش محسوب»
 * كان مربوطًا بحالة **كل الزمن**، مش بالفترة المعروضة.
 *
 * المقاس على r59d:
 *  - استلام بتكلفة غير معروفة بعد «إلى» ⇒ ختامي فترة معروفة بالكامل يطلع «—».
 *  - وبالمقابل «الرصيد الكلي لكل الزمن» بيطبع رقمًا حتى لو فيه مجهول.
 * الصح: الفترة تُحكم بنفسها (المجهول اللي تاريخه ≤ نهاية الفترة، بما فيهم اللي
 * قبل بدايتها لأنه داخل في المُرحَّل)، ورصيد كل الزمن يبقى «—» لو المجهول موجود
 * في أي زمن.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { statementPeriod } from '../../src/lib/repBalance';

const rows = [
  { date: '2026-01-05', debit: 1000, credit: 0, unknownQty: 0 },   // استلام معروف
  { date: '2026-01-20', debit: 0, credit: 400, unknownQty: 0 },    // دفعة
  { date: '2026-03-02', debit: 0, credit: 0, unknownQty: 5 }       // استلام مجهول **بعد** الفترة
];

// ── ١) فلتر «إلى ٣١ يناير»: الفترة معروفة بالكامل ⇒ ختامي ٦٠٠ محسوب ──
const jan = statementPeriod(rows, { toDate: '2026-01-31', allTimeBalance: 600, allTimeKnown: false });
assert.strictEqual(jan.totalDebit, 1000, `مدين الفترة ١٠٠٠ — طلع ${jan.totalDebit}`);
assert.strictEqual(jan.totalCredit, 400, `دائن الفترة ٤٠٠ — طلع ${jan.totalCredit}`);
assert.strictEqual(jan.periodClosing, 600, `ختامي يناير ٦٠٠ — طلع ${jan.periodClosing}`);
assert.strictEqual(jan.balanceKnown, true,
  'المجهول بعد نهاية الفترة ما يمنعش الحكم على ختامي يناير');
assert.strictEqual(jan.unknownInPeriodQty, 0, `ومفيش مجهول جوه الفترة — طلع ${jan.unknownInPeriodQty}`);
// ورصيد كل الزمن يفضل «مش محسوب» لأن المجهول موجود في مارس
assert.strictEqual(jan.balanceAllTimeKnown, false, 'ورصيد كل الزمن «—» لأن فيه مجهول في مارس');

// ── ٢) فلتر «من ١ فبراير»: المُرحَّل جاي من فترة معروفة ⇒ محسوب ──
const feb = statementPeriod(rows, { fromDate: '2026-02-01', allTimeBalance: 600, allTimeKnown: false });
assert.strictEqual(feb.opening, 600, `المُرحَّل ٦٠٠ — طلع ${feb.opening}`);
assert.strictEqual(feb.totalDebit, 0, 'ومفيش حركة معروفة في فبراير');

// ── ٣) فلتر من–إلى يغطي مارس ⇒ المجهول جوه الفترة ⇒ «—» ──
const all = statementPeriod(rows, { fromDate: '2026-01-01', toDate: '2026-03-31', allTimeBalance: 600, allTimeKnown: false });
assert.strictEqual(all.unknownInPeriodQty, 5, `المجهول جوه الفترة ٥ — طلع ${all.unknownInPeriodQty}`);
assert.strictEqual(all.balanceKnown, false, 'فختامي الفترة «مش محسوب»');

// ── تحكّم إيجابي: مفيش مجهول خالص ⇒ كل حاجة محسوبة ──
const clean = rows.filter(r => !r.unknownQty);
const ok = statementPeriod(clean, { toDate: '2026-01-31', allTimeBalance: 600, allTimeKnown: true });
assert.strictEqual(ok.balanceKnown, true, 'التحكّم: فترة نظيفة ⇒ محسوبة');
assert.strictEqual(ok.balanceAllTimeKnown, true, 'والرصيد الكلي محسوب');
assert.strictEqual(ok.balance, 600, `والرصيد ٦٠٠ — طلع ${ok.balance}`);

// ── الشاشة نفسها لازم تكون ماشية على القاعدة دي ──
const page = readFileSync(new URL('../../src/pages/RepresentativeStatement.tsx', import.meta.url), 'utf8');
assert.ok(/statementPeriod\(/.test(page), 'الكشف بيحسب الفترة من statementPeriod المشتركة');
assert.ok(/balanceAllTimeKnown === false/.test(page), 'ورصيد كل الزمن بيطلع «—» لما يكون فيه مجهول');
assert.ok(!/balanceKnown: shared\.balanceKnown/.test(page), 'ومبقاش مربوطًا بحالة كل الزمن');

console.log('PASS E940: ختامي الفترة بيُحكم بمجهول الفترة، ورصيد كل الزمن بيتحكم لوحده');
