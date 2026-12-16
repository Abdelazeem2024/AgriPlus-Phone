/**
 * E178: إلغاء المرتجع بيشيل **طبقة المرتجع نفسه**، مش أقدم طبقة.
 *
 * العيب اللي اتقاس (مراجعة مستقلة، ١٣ ديسمبر): `cancelReturn` كان بينادي
 * `consumeLayers` اللي بترتب الطبقات بالتاريخ وتسحب الأقدم — بدل ما تشيل
 * الطبقة اللي `restoreLayer` ضافتها للمرتجع (`receiptId = ret-<id>`).
 * النتيجة: لو طبقة المرتجع أرخص من أقدم طبقة متبقية، الإلغاء بيخصم قيمة
 * أكبر من اللازم — المخزون ينقص ١٠ جنيه في السيناريو ده.
 *
 * السيناريو: استلام ٥×٦٠ + استلام ٥×٧٠ ⇒ بيع ٥ (FIFO: الـ٥ بتوع الستين)
 * ⇒ مرتجع ١ (بيرجع بطبقة ١×٦٠) ⇒ الإلغاء لازم يرجّع المخزون بالظبط لحالته
 * قبل المرتجع: ٥ وحدات × ٧٠ = **350**. الطريقة الغلط بتدي 4×70 + 1×60 = 340.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;

const layerValue = (d: any) => (d.inventoryLayers || []).reduce((t: number, l: any) => t + l.quantity * l.unitCost, 0);
const stockOf = (d: any) => d.products.find((p: any) => p.id === 'p1').currentStock;

// استلام ٥×٦٠ ثم ٥×٧٠
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }] });
});
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 70 }] });
});
let d = savedData();
assert.strictEqual(stockOf(d), 10, 'المخزون 10 بعد الاستلامين');
assert.strictEqual(layerValue(d), 650, 'قيمة الطبقات 5×60 + 5×70 = 650');

// بيع ٥ — FIFO بياخد الخمسة بتوع الستين
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, notes: '', date: '2026-12-03' });
});
d = savedData();
const invoiceId = d.invoices[0].id;
assert.strictEqual(d.invoices[0].items[0].costAtSale, 60, 'تكلفة البيع 60 للوحدة (الطبقة الأقدم)');
assert.strictEqual(layerValue(d), 350, 'بعد البيع: 5×70 = 350');
assert.strictEqual(stockOf(d), 5, 'المخزون 5');

// مرتجع ١ — بيرجع بطبقة ١×٦٠
await app.act(async () => {
  store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, refundAmount: 0, date: '2026-12-04', notes: '' });
});
d = savedData();
const ret = d.returns[0];
assert.ok(ret, 'المرتجع اتسجل');
const returnLayer = (d.inventoryLayers || []).find((l: any) => l.receiptId === 'ret-' + ret.id);
assert.ok(returnLayer, 'المرتجع ضاف طبقة receiptId = ret-<id>');
assert.strictEqual(returnLayer.unitCost, 60, 'طبقة المرتجع بتكلفة الفاتورة 60');
assert.strictEqual(stockOf(d), 6, 'المخزون 6 بعد المرتجع');
assert.strictEqual(layerValue(d), 410, 'قيمة المخزون 5×70 + 1×60 = 410');

// الإلغاء: لازم يشيل طبقة المرتجع نفسها (١×٦٠) ويسيب الخمسة بتوع السبعين
const ok = store.cancelReturn(ret.id, 'اختبار الحارس');
assert.strictEqual(ok, true, 'الإلغاء نجح');
d = savedData();
assert.strictEqual(stockOf(d), 5, 'المخزون رجع 5');
assert.strictEqual(layerValue(d), 350, `قيمة المخزون لازم ترجع 350 بالظبط (5×70)، طلعت ${layerValue(d)}`);
const leftover = (d.inventoryLayers || []).filter((l: any) => l.receiptId === 'ret-' + ret.id && l.quantity > 0);
assert.deepStrictEqual(leftover, [], 'مفيش طبقة مرتجع فاضلة بعد الإلغاء');
const prices = (d.inventoryLayers || []).map((l: any) => `${l.quantity}×${l.unitCost}`).sort();
assert.deepStrictEqual(prices, ['5×70'], 'الطبقات بعد الإلغاء = ٥×٧٠ بس: ' + prices.join('، '));

console.log(`PASS E178: إلغاء المرتجع شال طبقة المرتجع نفسها — المخزون 5 وقيمته 350 (5×70)، والطريقة الغلط كانت بتدي 340`);
