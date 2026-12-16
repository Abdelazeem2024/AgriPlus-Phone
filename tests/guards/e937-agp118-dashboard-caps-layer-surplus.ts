/**
 * E937 (AGP-118 / P-067 / U-070): طبقات أكبر من الرصيد كانت بتظهر «طبيعي» بقيمة
 * كاملة في كارت الداشبورد.
 *
 * المقاس: صنف رصيده ٤ وطبقاته ١٠@٧٠ ⇒ التقرير يقول ٢٨٠ وحالته «طبقات أكبر من
 * الرصيد — محتاج جرد»، والكارت كان يقول ٧٠٠ بلا أي ملاحظة (زيادة ٦ وحدات × ٧٠).
 * الحارس المسلَّم e395 بيقارن التقرير بالكارت في حالة الطبقة المستقبلية بس، مش
 * في حالة الفائض — فالفجوة دي كانت مكشوفة.
 */
import assert from 'node:assert';
import { stockReportRows, valuationSummary } from '../../src/lib/stockValue';

const now = '2026-12-15T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 70, salePrice: 100, minStock: 0, currentStock: 4,
  category: 'pesticide', notes: '', createdAt: now, updatedAt: now };
const layers = [{ id: 'L1', productId: 'p1', quantity: 10, unitCost: 70, date: '2026-12-01', createdAt: now }] as any;

const rows = stockReportRows([prod] as any, layers);
assert.strictEqual(rows.length, 1, 'سطر واحد للصنف');
assert.strictEqual(rows[0].value, 280, `التقرير: قيمة ٤ وحدات على الرف = ٢٨٠ — طلع ${rows[0].value}`);
assert.ok(/أكبر من الرصيد/.test(String(rows[0].status)), `التقرير بيسمّي الحالة — طلعت «${rows[0].status}»`);

const card: any = valuationSummary([prod] as any, layers);
assert.strictEqual(card.value, 280,
  `الكارت لازم يقول نفس رقم التقرير ٢٨٠ (مش ٧٠٠ قيمة ١٠ طبقات) — طلع ${card.value}`);
assert.strictEqual(card.surplusQty, 6,
  `والزيادة فوق الرصيد لازم تتسمّى ٦ وحدات — طلعت ${card.surplusQty}`);
assert.strictEqual(card.value, rows[0].value, `التقرير والكارت رقم واحد — ${rows[0].value} مقابل ${card.value}`);

// تحكّم إيجابي: صنف سليم ٣ وطبقاته ٣@٧٠ ⇒ ٢١٠ وبلا فائض
const okProd = { ...prod, id: 'p2', currentStock: 3 };
const okLayers = [{ id: 'L2', productId: 'p2', quantity: 3, unitCost: 70, date: '2026-12-01', createdAt: now }] as any;
const okCard: any = valuationSummary([okProd] as any, okLayers);
assert.strictEqual(okCard.value, 210, `الصنف السليم ٢١٠ — طلع ${okCard.value}`);
assert.strictEqual(okCard.surplusQty, 0, `وبلا فائض — طلع ${okCard.surplusQty}`);

console.log('PASS E937: كارت الداشبورد بيقص الطبقات على الرصيد زي التقرير وبيسمّي الوحدات الزائدة');
