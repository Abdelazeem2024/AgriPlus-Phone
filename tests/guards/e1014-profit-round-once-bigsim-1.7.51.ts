/**
 * E1014 (BigSim 2026-12-30): تقريب تكلفة كل مستند لمنزلتين قبل الجمع
 * تراكم على 20,009 فاتورة (+1.59 مبيعات و+0.35 مرتجعات عن المجموع
 * الدقيق). القاعدة: تكلفة دقيقة بلا تقريب، والتقريب مرة واحدة في
 * إجمالي الربح (والعرض بينسّق صف الفاتورة بنفسه).
 */
import assert from 'node:assert';
import { computeProfit } from '../../src/lib/profit';
import { summarizeCost } from '../../src/lib/costs';

const products: any[] = [{ id: 'p1', name: 'صنف', purchasePrice: 0.01, salePrice: 1, currentStock: 0, minStock: 0 }];
// 1000 فاتورة × تكلفة 0.004 = 4.00 دقيقة؛ تقريب كل فاتورة كان بيصفّرها
const invoices: any[] = Array.from({ length: 1000 }, (_, i) => ({
  id: 'inv-' + i, number: 'INV-' + i, total: 0.4, subtotal: 0.4, discount: 0,
  items: [{ productId: 'p1', quantity: 0.4, unitPrice: 1, total: 0.4, costAtSale: 0.01 }]
}));
const returns: any[] = Array.from({ length: 1000 }, (_, i) => ({
  id: 'ret-' + i, total: 0.4,
  items: [{ productId: 'p1', quantity: 0.4, unitPrice: 1, total: 0.4, costAtSale: 0.01 }]
}));
assert.ok(Math.abs(summarizeCost(invoices[0].items, products).cost - 0.004) < 1e-12,
  'تكلفة المستند دقيقة بلا تقريب');
const p = computeProfit(invoices, returns, products);
assert.equal(p.cost, 4, 'إجمالي تكلفة المبيعات يقرّب مرة واحدة');
assert.equal(p.returnsCost, 4, 'إجمالي تكلفة المرتجعات يقرّب مرة واحدة');
assert.equal(p.sales, 400);
assert.equal(p.netProfit, 0);
console.log('PASS E1014: تقريب الربح مرة واحدة في الإجمالي لا لكل مستند');
