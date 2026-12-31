/** E1021: غياب أي قسم من ملف الاستيراد لا يمسح قسم الجهاز — سلوكيًا لا نصيًا. */
import assert from 'node:assert';
import { setupDom, STORAGE_KEY, makeData } from './lib/harness';
process.env.NODE_ENV = 'test';
const now = '2026-12-30T00:00:00.000Z';
const shop = makeData({
  customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }],
  products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 0, createdAt: now }],
  invoices: [{ id: 'i1', number: '1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01', items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 10, unitPrice: 100, total: 1000, costAtSale: 60 }], subtotal: 1000, discount: 0, total: 1000, createdAt: now }],
  expenses: [{ id: 'x1', amount: 50, date: '2026-12-02', category: 'نقل', createdAt: now }],
  customerSettlements: [{ id: 's1', customerId: 'c1', customerName: 'عميل', amount: 250, date: '2026-12-03', createdAt: now }],
  openingStockDocs: [], inventoryLayers: [], auditLogs: []
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
const storage: any = await import('../../src/db/storage');
const statement: any = await import('../../src/lib/statement');
// ملف بلا قسم التسويات وبلا المصروفات
const file = { customers: shop.customers, products: shop.products, invoices: shop.invoices };
const res = await storage.importFromJSON(JSON.stringify(file), { acknowledgeMissing: true, acknowledgeLocks: true });
assert.strictEqual(res.success, true, res.message);
const after = storage.loadData();
assert.strictEqual(after.customerSettlements.length, 1, 'settlements kept when section absent');
assert.strictEqual(after.customerSettlements[0].amount, 250);
assert.strictEqual(after.expenses.length, 1, 'expenses kept when section absent');
assert.strictEqual(statement.customerBalance('c1', after), 750, '1000 invoice - 250 settlement = 750');
// قسم حاضر فارغ صراحةً قرار مسح ويُحترم
const res2 = await storage.importFromJSON(JSON.stringify({ ...file, customerSettlements: [] }), { acknowledgeMissing: true, acknowledgeLocks: true });
assert.strictEqual(res2.success, true, res2.message);
assert.strictEqual(storage.loadData().customerSettlements.length, 0, 'explicit empty section replaces');
assert.strictEqual(statement.customerBalance('c1', storage.loadData()), 1000);
console.log('e1021-import-absent-sections-kept: 7 checks PASS');
