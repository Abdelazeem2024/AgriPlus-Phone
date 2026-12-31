/**
 * E395 (r52 / AGP-118 + AGP-117): تقرير المخزون لازم يقول نفس رقم الكارت.
 *
 * المقاس على r51: (١) صنف رصيده ٣ وطبقاته ٨@٦٠ ⇒ التقرير بيطبع القيمة ٤٨٠
 * والحالة «طبيعي». (٢) صنف بطبقة بتاريخ ٢٠٢٧-٠٦-٠١ ورصيد ٥ ⇒ كارت الداشبورد ٠
 * والتقرير ٣٠٠ و«طبيعي». تلات حقائق لنفس الصنف.
 */
import assert from 'node:assert';
import { stockReportRows, valuationSummary } from '../../src/lib/stockValue';
console.log('E395 · AGP-117 · الطبقة المستقبلية: التقرير والكارت رقم واحد');

const now = '2026-12-15T00:00:00.000Z';
const prod = (id: string, stock: number) => ({ id, name: 'صنف ' + id, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: stock, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }) as any;

// ── ١) طبقات أكبر من الرصيد ─────────────────────────────────────────────
const p1 = prod('p1', 3);
const l1 = Array.from({ length: 8 }, (_, i) => ({ id: 'l' + i, productId: 'p1', quantity: 1, unitCost: 60, date: '2026-12-0' + ((i % 9) + 1), createdAt: now })) as any;
const rows1 = stockReportRows([p1], l1);
assert.strictEqual(rows1.length, 1, 'سطر واحد للصنف');
assert.strictEqual(rows1[0].value, 180,
  `قيمة ٣ وحدات على الرف = ١٨٠ (٨ طبقات × ٦٠ قيمة ٤٨٠ وهمية) — طلع ${rows1[0].value}`);
assert.ok(/أكبر من الرصيد/.test(String(rows1[0].status)),
  `والحالة بتقول الطبقات أكبر من الرصيد — طلعت «${rows1[0].status}»`);

// ── ٢) طبقة بتاريخ مستقبلي ──────────────────────────────────────────────
const p2 = prod('p2', 5);
const futureDay = (() => { const d = new Date(); d.setDate(d.getDate() + 180); return d.toISOString().slice(0, 10); })(); // نسبي: الثابت كان يقلب أحمر بعد مروره
const l2 = [{ id: 'f1', productId: 'p2', quantity: 5, unitCost: 60, date: futureDay, createdAt: now }] as any;
const rows2 = stockReportRows([p2], l2);
assert.strictEqual(rows2[0].value, 0,
  `طبقة بتاريخ مستقبلي مش على الرف — القيمة لازم تكون ٠ زي كارت الداشبورد، طلعت ${rows2[0].value}`);
assert.ok(/مستقبلي/.test(String(rows2[0].status)),
  `والحالة بتقول إن فيه طبقة بتاريخ مستقبلي — طلعت «${rows2[0].status}»`);
const card = valuationSummary([p2], l2);
assert.strictEqual(rows2[0].value, card.value,
  `التقرير والكارت نفس الرقم — التقرير ${rows2[0].value} والكارت ${card.value}`);

// ── تحكّم إيجابي: صنف سليم ٣ وطبقاته ٣@٦٠ ⇒ ١٨٠ و«طبيعي» ───────────────
const p3 = prod('p3', 3);
const l3 = [{ id: 'g1', productId: 'p3', quantity: 3, unitCost: 60, date: '2026-12-01', createdAt: now }] as any;
const rows3 = stockReportRows([p3], l3);
assert.strictEqual(rows3[0].value, 180, 'الصنف السليم قيمته ١٨٠ — طلع ' + rows3[0].value);
assert.strictEqual(rows3[0].status, 'طبيعي', 'وحالته «طبيعي» — طلعت «' + rows3[0].status + '»');
console.log('PASS e395: التقرير والكارت رقم واحد، والطبقة الزيادة والمستقبلية بيتسمّوا');
