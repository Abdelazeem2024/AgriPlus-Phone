/**
 * E945 (AGP-085 / P-033 / U-035): حركات المخزون ما بتجمعش على الرصيد.
 *
 * المقاس على r59d: الرصيد الجارٍ كان **متجمّعًا على كل الأصناف** بمتغيّر واحد:
 * صنف A +10 ثم B +5 ثم A −3 ⇒ الرصيد بعد الحركة 10/15/12 بينما رصيد A الحقيقي 7،
 * وملخص «الرصيد بعد آخر حركة» كان يجمع وحدات أصناف مختلفة. وسطور PDF كانت ٧ قيم
 * مقابل ٦ عناوين (عمود الرصيد مضاف للصفوف بس) فكل عمود بيتزح.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { movementsForExport } from '../../src/lib/movements';
console.log('E945 · AGP-085 · الرصيد الجاري لكل صنف');

const now = '2026-12-15T00:00:00.000Z';
const mv = (over: any) => ({
  id: 'm' + Math.random().toString(36).slice(2, 8), createdAt: now, date: '2026-12-01',
  productId: 'p1', productName: 'صنف A', type: 'in', quantity: 10, reference: '', notes: '', ...over
});
const movements: any[] = [
  mv({ id: 'm1', productId: 'p1', productName: 'صنف A', date: '2026-12-01', type: 'in', quantity: 10 }),
  mv({ id: 'm2', productId: 'p2', productName: 'صنف B', date: '2026-12-02', type: 'in', quantity: 5 }),
  mv({ id: 'm3', productId: 'p1', productName: 'صنف A', date: '2026-12-03', type: 'out', quantity: 3 })
];

const exp = movementsForExport(movements as any);
assert.strictEqual(exp.rows.length, 3, `٣ حركات — طلع ${exp.rows.length}`);
// الصفوف مرتّبة الأحدث أولًا: m3 (A −3) ثم m2 (B +5) ثم m1 (A +10)
const byDate = (d: string) => exp.rows.find(r => String(r[0]) === d)!;
const rowA3 = byDate('2026-12-03');
const rowB5 = byDate('2026-12-02');
const rowA10 = byDate('2026-12-01');
assert.strictEqual(Number(rowA3[4]), 7, `رصيد A بعد −3 لازم 7 — طلع ${rowA3[4]}`);
assert.strictEqual(Number(rowB5[4]), 5, `رصيد B بعد +5 لازم 5 (مش 15) — طلع ${rowB5[4]}`);
assert.strictEqual(Number(rowA10[4]), 10, `رصيد A بعد +10 لازم 10 — طلع ${rowA10[4]}`);

// الملخص: رصيد كل صنف لوحده، ومفيش جمع وحدات أصناف مختلفة
assert.ok(/صنف A 7/.test(exp.summary), `الملخص بيقول رصيد A = 7 — ${exp.summary}`);
assert.ok(/صنف B 5/.test(exp.summary), `وبيقول رصيد B = 5 — ${exp.summary}`);
assert.ok(!/الرصيد بعد آخر حركة: 12/.test(exp.summary), `ومفيش جمع على كل الأصناف — ${exp.summary}`);

// ── PDF: عناوين الأعمدة بعدد قيم الصف ──
const reports = readFileSync(new URL('../../src/pages/Reports.tsx', import.meta.url), 'utf8');
const pdfHeaders = reports.match(/\[\s*'التاريخ',\s*'الصنف',\s*'النوع',\s*'الكمية',[^\]]*\]/);
assert.ok(pdfHeaders, 'فيه عناوين لتصدير الحركات');
const headerCount = (pdfHeaders![0].match(/'/g) || []).length / 2;
assert.strictEqual(headerCount, exp.rows[0].length,
  `عدد العناوين (${headerCount}) = عدد قيم الصف (${exp.rows[0].length}) — الأعمدة ما تتزحش`);

// ── تحكّم إيجابي: صنف واحد ⇒ نفس الرصيد الجارٍ القديم ──
const single = movementsForExport([movements[0], movements[2]] as any);
assert.strictEqual(Number(single.rows[0][4]), 7, `صنف واحد: 10−3 = 7 — طلع ${single.rows[0][4]}`);
// صنف واحد: الكشف بيستخدم صياغة «الرصيد بعد آخر حركة» القديمة (الرقم هو رصيد الصنف)
assert.ok(/الرصيد بعد آخر حركة: 7/.test(single.summary), `الملخص 7 — ${single.summary}`);

console.log('PASS E945: الرصيد الجارٍ لكل صنف، والملخص ما بيجمعش وحدات أصناف مختلفة، وأعمدة PDF متطابقة');
