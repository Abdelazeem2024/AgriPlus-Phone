/** E227 (R13): كل مسار كتابة بيرجع بالكامل عند فشل الحفظ — القرص ما بيتغيّرش بعد حفظة ناجحة. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData, STORAGE_KEY } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
function seed() {
  return makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 20, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 20, unitCost: 60, date: '2026-12-01', receiptId: 'r0' }]
  });
}
let realStorage: any = null;
function breakStorage() {
  const bad: any = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem() {}, clear() {}, key() { return null; }, length: 0 };
  Object.defineProperty(window, 'localStorage', { value: bad, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: bad, configurable: true });
}
function restoreStorage() {
  Object.defineProperty(window, 'localStorage', { value: realStorage, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: realStorage, configurable: true });
}
/** يشغّل العملية وهي فاشلة، وبعدها حفظة ناجحة، ويقارن القرص */
async function leak(name: string, run: (store: any) => Promise<void>) {
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(seed()) } });
  const app = await renderApp();
  const store = app.ctx() as any;
  realStorage = (globalThis as any).window.localStorage;
  const before = JSON.stringify(JSON.parse(realStorage.getItem(STORAGE_KEY) || '{}'));
  breakStorage();
  try { await app.act(async () => { await run(store); }); } finally { restoreStorage(); }
  // حفظة ناجحة بعد الفشل: لو الذاكرة اتسربت، القرص هياخد الشبح
  await app.act(async () => { store.updateSettings({ companyName: 'حفظة اختبار' } as any); });
  const after = JSON.parse(realStorage.getItem(STORAGE_KEY) || '{}');
  const b = JSON.parse(before);
  for (const key of ['invoices', 'collections', 'returns', 'stockReceipts', 'payments', 'representativeReturns', 'stockMovements', 'inventoryLayers']) {
    assert.strictEqual((after[key] || []).length, (b[key] || []).length, `${name}: ${key} اتسرّب للقرص (${(b[key] || []).length} ← ${(after[key] || []).length})`);
  }
  assert.strictEqual(after.products[0].currentStock, b.products[0].currentStock, `${name}: المخزون اتغيّر على القرص`);
  await app.unmount();
}
await leak('addInvoice', async (s) => { s.addInvoice({ customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }], subtotal: 200, discount: 0, total: 200, notes: '', date: '2026-12-02' }, 0, { requestId: 'a1' }); });
await leak('addCollection', async (s) => { s.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 100, date: '2026-12-02', method: 'cash', notes: '' }); });
await leak('addStockReceipt', async (s) => { s.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitCost: 70 }] }); });
await leak('addPayment', async (s) => { s.addPayment({ representativeId: 'r1', representativeName: 'مندوب', amount: 50, date: '2026-12-02', notes: '' }); });
await leak('updateProduct', async (s) => { s.updateProduct('p1', { currentStock: 5 }); });
console.log('PASS E227: خمسة مسارات كتابة رجعت بالكامل عند فشل الحفظ — القرص صفر فرق');
