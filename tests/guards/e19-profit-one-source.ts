/**
 * E19: كارت الأرباح وصفوف الفواتير من دالة واحدة، والحالة المجهولة معلنة.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeProfit } from '../../src/lib/profit';
import { summarizeCost, itemUnitCost } from '../../src/lib/costs';

const product = { id: 'p1', purchasePrice: 0 } as any;
const inv = (id: string, cost: number | null) => ({
  id, number: id, customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: cost }],
  subtotal: 200, discount: 0, total: 200, notes: '', date: '2026-12-01', createdAt: '', updatedAt: ''
}) as any;

// سعر شراء موجب: ممنوع يتحوّل البند المجهول لرقم مؤكد (عيب E61)
const pricedProduct = { id: 'p1', purchasePrice: 100 } as any;
const priced = computeProfit([inv('i1', null)], [], [pricedProduct]);
assert.strictEqual(priced.known, false, 'بند بتكلفة null يفضل مجهولاً حتى لو فيه سعر شراء');
assert.strictEqual(priced.unknownItems, 1);
assert.strictEqual(itemUnitCost(inv('i1', null).items[0], [pricedProduct]), null, 'ممنوع الرجوع لسعر الشراء');

const shortfall = computeProfit([{ ...inv('i3', 10), items: [{ ...inv('i3', 10).items[0], costShortfallQty: 1 }] }], [], [pricedProduct]);
assert.strictEqual(shortfall.known, false, 'بند فيه نقص طبقات يبقى مجهولاً');

const mixed = computeProfit([inv('i1', 10), inv('i2', null)], [], [product]);
assert.strictEqual(mixed.known, false, 'وجود بند مجهول يجعل الربح غير معروف');
assert.strictEqual(mixed.unknownItems, 1);
assert.strictEqual(mixed.netProfit, 400 - 20, 'التكلفة المعروفة فقط تُجمع');
assert.strictEqual(summarizeCost(inv('i1', 10).items, [product]).cost, 20, 'نفس دالة التكلفة');

const here = path.dirname(fileURLToPath(import.meta.url));
const profits = fs.readFileSync(path.join(here, '../../src/pages/Profits.tsx'), 'utf8');
assert.ok(profits.includes('computeProfit'), 'صفحة الأرباح لازم تستخدم المصدر الواحد');
assert.ok(!/costAtSale\s*\?\?\s*0/.test(profits), 'ممنوع الرجوع لصفر مكان التكلفة');
console.log('PASS E19: مصدر ربح واحد وحالة مجهولة معلنة');
