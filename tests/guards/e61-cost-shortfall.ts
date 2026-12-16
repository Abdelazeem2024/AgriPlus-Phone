/**
 * E61: نقص طبقات التكلفة لا يُسعَّر بسعر اليوم بصمت — يُعلَن مجهولاً ويُسجَّل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 100, salePrice: 200, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 3, unitCost: 10, receiptId: 'r1', date: '2026-01-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 200, total: 1000 }],
    subtotal: 1000, discount: 0, total: 1000, notes: '', date: '2026-12-12'
  });
});
const d = savedData();
const item = d.invoices[0].items[0];
assert.strictEqual(item.costAtSale, null, 'نقص الطبقة يعني تكلفة غير معروفة، لا سعر اليوم');
assert.strictEqual(item.costShortfallQty, 2, 'الكمية الناقصة تُسجَّل');
assert.ok(d.auditLogs.some((a: any) => a.action === 'cost_shortfall'), 'النقص يُسجَّل في سجل التدقيق');
const { computeProfit } = await import('../../src/lib/profit');
const profit = computeProfit(d.invoices, [], d.products);
assert.strictEqual(profit.known, false, 'الربح على الشاشة لازم يبقى غير معروف');
assert.strictEqual(profit.unknownItems, 1);
// R31 (قرار المالك ١٤ ديسمبر): الجزء المعروف من السطر المختلط بيتحسب في التكلفة
// (٣ وحدات × ١٠ = ٣٠)، والمجهول بيتعدّ بالوحدات (٢) والعلامة `known` تفضل false.
assert.strictEqual(profit.cost, 30, 'التكلفة = الجزء المعروف بس (٣×١٠)، مفيش رقم للوحدتين المجهولتين');
assert.strictEqual(profit.unknownQty, 2, 'والوحدات المجهولة ٢');
console.log('PASS E61: نقص الطبقات مُعلَن ومُسجَّل');
await app.unmount();
