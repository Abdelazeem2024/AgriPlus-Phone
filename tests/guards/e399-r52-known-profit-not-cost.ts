/**
 * E399 (r52 / AGP-240): نص «المعروف» بيطبع التكلفة بدل الربح.
 * المقاس على r51: فاتورة ٢٠٠ (بند ٦٠ + بند مجهول) ⇒ النص «المعروف 60.00».
 * تصحيح B5/U-096: الربح المعروف = إيراد المعروف ٦٠ − تكلفته ٢٠ = ٤٠،
 * لا ١٨٠ (كان بيضم إيراد المجهول ١٤٠) ولا ١٤٠.
 */
import assert from 'node:assert';
import { computeProfit, profitValueLabel } from '../../src/lib/profit';
console.log('E399 · AGP-240 · نص «المعروف» يعرض الربح مش التكلفة');

const inv: any = {
  id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  items: [
    { productId: 'p1', productName: 'معروف', quantity: 1, unitPrice: 60, total: 60, costAtSale: 20 },
    { productId: 'p2', productName: 'مجهول', quantity: 1, unitPrice: 140, total: 140, costAtSale: null }
  ],
  subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, notes: '', createdAt: '', updatedAt: ''
};
const products: any = [{ id: 'p1', name: 'معروف', purchasePrice: 20 }, { id: 'p2', name: 'مجهول', purchasePrice: 0 }];
const p = computeProfit([inv], [], products);
assert.strictEqual(p.known, false, 'الربح غير معروف (فيه بند مجهول)');
const label = profitValueLabel(p, n => n.toFixed(2));
assert.ok(!/المعروف 20\.00|المعروف 60\.00/.test(label),
  `النص ما بيطبعش التكلفة كأنها الربح — طلع «${label}»`);
assert.ok(/المعروف 40\.00/.test(label),
  `الجزء المعروف من الربح = ٦٠ − ٢٠ = ٤٠ — طلع «${label}»`);
console.log('PASS e399: نص الربح بيعرض الجزء المعروف من الربح مش التكلفة — ' + label);
