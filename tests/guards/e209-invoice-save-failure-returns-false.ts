/** E209: فشل الحفظ بيرجع false من المتجر — الفاتورة ما بتظهرش كأنها محفوظة. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] });
});
// نخلي الحفظ يفشل زي مساحة ممتلئة (نستبدل كائن التخزين نفسه)
const realStorage = window.localStorage;
const failing: any = {
  getItem: () => null,
  setItem: () => { throw new Error('QuotaExceededError'); },
  removeItem: () => {},
  clear: () => {},
  key: () => null,
  length: 0
};
Object.defineProperty(window, 'localStorage', { value: failing, configurable: true });
Object.defineProperty(globalThis, 'localStorage', { value: failing, configurable: true });
let result: any = 'not-called';
try {
  await app.act(async () => {
    result = store.addInvoice({ customerId: 'c1', customerName: 'عميل',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-02' });
  });
} finally {
  Object.defineProperty(window, 'localStorage', { value: realStorage, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: realStorage, configurable: true });
}
assert.strictEqual(result, false, `الحفظ الفاشل لازم يرجّع false — رجع ${result}`);
// R11b: بعد الفشل مفيش فاتورة في الذاكرة (rollback)
assert.strictEqual((savedData().invoices || []).length, 0, `بعد الفشل مفيش فاتورة في الذاكرة — فيه ${(savedData().invoices || []).length}`);
await app.act(async () => {
  result = store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, notes: '', date: '2026-12-02' }, 0, { requestId: 'retry-1' });
});
// نجاح بعد كده بنفس المفتاح = فاتورة واحدة
await app.act(async () => {
  result = store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, notes: '', date: '2026-12-02' }, 0, { requestId: 'retry-1' });
});
const d2 = savedData();
assert.strictEqual((d2.invoices || []).length, 1, `فاتورة واحدة — طلع ${(d2.invoices || []).length}`);
assert.strictEqual(d2.products[0].currentStock, 8, `المخزون 8 — طلع ${d2.products[0].currentStock}`);
assert.strictEqual((d2.invoices || [])[0].total, 200, 'الفاتورة 200');
console.log('PASS E209: addInvoice رجّع false لما الحفظ فشل (بدل true)');
