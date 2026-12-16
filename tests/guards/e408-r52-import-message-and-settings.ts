/**
 * E408 (r52 / AGP-087): نص الاستيراد بيقول «هيتمسح» والقسم بيفضل، وملف بلا
 * `settings` بيمسح اسم الشركة والهاتف والعنوان.
 * المقاس على r51: التأكيد قال «مرتجعات: غير موجود في الملف — عندك 1، هيتمسح»
 * وبعد الاستيراد المرتجع **فضل**؛ وملف بلا `settings` صفّر اسم الشركة.
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';
import * as storage from '../../src/db/storage';

const now = '2026-12-15T00:00:00.000Z';
const current: any = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  settings: { name: 'شركة المبادر', phone: '0100', address: 'القاهرة', currency: 'ج.م', profitPassword: '' },
  returns: [{ id: 'r1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 10, total: 10 }],
    subtotal: 10, total: 10, refundAmount: 0, notes: '', createdAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(current) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
storage.restoreMemoryCache?.(null);

// ١) نص التأكيد: قسم غايب وموجود عندك ⇒ «هيفضل»، مش «هيتمسح»
const text = storage.describeImportPreview(
  { customers: 1, products: 0, invoices: 0, representatives: 0, collections: 0, returns: 0, stockReceipts: 0, payments: 0 } as any,
  { customers: 1, products: 0, invoices: 0, representatives: 0, collections: 0, returns: 1, stockReceipts: 0, payments: 0 } as any,
  ['customers']
);
assert.ok(!/، هيتمسح/.test(text), 'نص التأكيد ما بيقولش «هيتمسح» على قسم بيفضل: ' + text);
assert.ok(!/وهيتشال بالكامل/.test(text), 'ولا بيقول إن أقسام هتتشال: ' + text);
assert.ok(/هيفضل/.test(text), 'وبيقول إنه هيفضل: ' + text);

// ٢) ملف بلا settings: اسم الشركة والهاتف والعنوان بيفضلوا
const fileWithoutSettings: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [], invoices: [], representatives: [], collections: [], returns: [],
  stockReceipts: [], payments: [], stockMovements: [], representativeReturns: [], inventoryLayers: [], auditLogs: [], openingStockDocs: []
};
const res = await storage.importFromJSON(JSON.stringify(fileWithoutSettings));
assert.strictEqual(res.success, true, 'الاستيراد نجح: ' + JSON.stringify(res.message));
const after: any = storage.loadData();
assert.strictEqual(String(after.settings?.name || ''), 'شركة المبادر',
  `اسم الشركة فضل زي ما هو — طلع ${JSON.stringify(after.settings?.name)}`);
assert.strictEqual(String(after.settings?.phone || ''), '0100', 'والهاتف فضل');
assert.strictEqual(String(after.settings?.address || ''), 'القاهرة', 'والعنوان فضل');
console.log('PASS e408: نص الاستيراد بيقول الحقيقة، وملف بلا إعدادات ما بيمسحش بيانات المحل');
