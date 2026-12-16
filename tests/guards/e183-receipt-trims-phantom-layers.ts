/**
 * E183: الاستلام بيخصم العجز السالب الأول — مفيش طبقات شبحية.
 *
 * العيب اللي اتقاس: بيع 5 من غير رصيد ⇒ الرصيد -5. تسجيل استلام 5×60 ⇒ الرصيد
 * بقى 0 صح، لكن الطبقات فضلت 5×60 ⇒ قيمة مخزون 300 والرف فاضي. ولو العميل
 * رجّع 2 قبل الاستلام: الرصيد 2 والتقييم 420 بدل 120.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-13T00:00:00.000Z';
const mk = () => makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
const layerQty = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity, 0);
const layerValue = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);

// ═══ الحالة ١: بيع 5 من غير رصيد ثم استلام 5 ═══
{
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(mk()) } });
  const app = await renderApp();
  const store = app.ctx() as any;
  await app.act(async () => {
    store.addInvoice({ customerId: 'c1', customerName: 'عميل',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
      subtotal: 500, discount: 0, total: 500, notes: '', date: '2026-12-01' });
  });
  let d = savedData();
  assert.strictEqual(d.products[0].currentStock, -5, `البيع من غير رصيد ⇒ -5، طلع ${d.products[0].currentStock}`);
  await app.act(async () => {
    store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }] });
  });
  d = savedData();
  assert.strictEqual(d.products[0].currentStock, 0, `الرصيد بعد الاستلام = 0، طلع ${d.products[0].currentStock}`);
  assert.strictEqual(layerQty(d), 0, `طبقات الصنف = 0 (مفيش شبح)، طلعت ${layerQty(d)}`);
  assert.strictEqual(layerValue(d), 0, `قيمة المخزون = 0 والرف فاضي، طلعت ${layerValue(d)}`);
  await app.unmount();
}

// ═══ الحالة ٢: بيع 5 · مرتجع 2 · ثم استلام 5 ⇒ الرصيد 2 وقيمته 120 ═══
{
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(mk()) } });
  const app = await renderApp();
  const store = app.ctx() as any;
  await app.act(async () => {
    store.addInvoice({ customerId: 'c1', customerName: 'عميل',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
      subtotal: 500, discount: 0, total: 500, notes: '', date: '2026-12-01' });
  });
  const invoiceId = savedData().invoices[0].id;
  await app.act(async () => {
    store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
      total: 200, refundAmount: 0, date: '2026-12-02', notes: '' });
  });
  await app.act(async () => {
    store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }] });
  });
  const d = savedData();
  assert.strictEqual(d.products[0].currentStock, 2, `الرصيد = -5 + 2 + 5 = 2، طلع ${d.products[0].currentStock}`);
  assert.strictEqual(layerQty(d), 2, `الطبقات = 2، طلعت ${layerQty(d)}`);
  assert.strictEqual(layerValue(d), 120, `قيمة المخزون = 2×60 = 120 (مش 420)، طلعت ${layerValue(d)}`);
  await app.unmount();
}

console.log('PASS E183: الاستلام خصم العجز السالب — الرصيد 0 وقيمة المخزون 0 بعد استلام 5 على رصيد -5، وفي حالة المرتجع الرصيد 2 والقيمة 120 مش 420');
