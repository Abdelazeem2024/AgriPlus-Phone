/**
 * E150 (محدَّث في R30/C-02): مرتجع بلا ربط بفاتورة — تكلفة مجهولة تفضل **مجهولة**.
 *
 * تاريخ البند: أول نسخة من الحارس ده (E150) اختارت «سعر الشراء الحالي» كبديل
 * لتكلفة المرتجع عشان تمنع صفر مخترع. القياس الجديد أثبت إن ده **مخترع برضه**:
 * المجهول بيتحوّل «معروف» بسعر النهارده، فالربح والتقييم بياخدوا رقم مش حقيقي.
 * القاعدة النهارده: التكلفة المجهولة تفضل `null`، والطبقة الراجعة ترجع بصفر
 * (غير معروفة)، والاتنين متسقين — والأرباح تقول «غير معروف» بصراحة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const product = { id: 'p1', name: 'سماد يوريا', currentStock: 10, purchasePrice: 15, salePrice: 20, unit: 'شيكارة', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' } as any;
const layers = [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 12, createdAt: '2026-12-13' }] as any;
// A-07 (المراجع): المرتجع غير المربوط بسقف مشتريات العميل — فبندخل فاتورة سابقة
// للعميل (٥ وحدات) عشان الحارس يقيس موضوعه (تكلفة مجهولة) مش السقف.
const seedInvoice = {
  id: 'i1', number: 'INV-0001', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01',
  createdAt: '2026-12-01T10:00:00.000Z',
  items: [{ productId: 'p1', productName: 'سماد يوريا', quantity: 5, unitPrice: 20, total: 100 }],
  discount: 0, total: 100
};
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ customers: [{ id: 'c1', name: 'أحمد', phone: '', address: '', notes: '', openingBalance: 0, createdAt: '2026-12-01', updatedAt: '2026-12-01' }], products: [product], inventoryLayers: layers, invoices: [seedInvoice] as any })));
W().window.confirm = () => true;
W().window.alert = () => {};

const app = await renderApp();
const ctx: any = app.ctx();
let ok: any;
await app.act(async () => {
  ok = ctx.addReturn({
    customerId: 'c1', customerName: 'أحمد', representativeId: '', representativeName: '',
    items: [{ productId: 'p1', productName: 'سماد يوريا', quantity: 2, unitPrice: 20, total: 40 }],
    total: 40, refundAmount: 0, date: '2026-12-13', reason: 'عيب', invoiceId: '', notes: ''
  } as any);
  await new Promise(r => setTimeout(r, 50));
});
const saved: any = savedData() || {};
const ret = (saved.returns || [])[0];
assert.ok(ret, 'المرتجع اتحفظ');
// R30/C-02: المجهول يفضل مجهول — مفيش سعر شراء مخترع
assert.strictEqual(ret.items[0].costAtSale, null,
  'تكلفة البند فضلت غير معروفة (null) — مش سعر الشراء، طلعت ' + ret.items[0].costAtSale);
assert.strictEqual(ret.totalCost, 0, 'إجمالي التكلفة المعروفة صفر لأنها مجهولة، طلع ' + ret.totalCost);

const profit: any = await import('../../src/lib/profit');
const summary = profit.computeProfit([], saved.returns, saved.products);
assert.strictEqual(summary.returnsCost, 0, 'الأرباح مابتخصمش رقم مخترع، طلعت ' + summary.returnsCost);
assert.strictEqual(summary.known, false, 'والأرباح بتقول «غير معروف» بصراحة بدل ما تخترع تكلفة');

// والطبقة الراجعة كمان غير معروفة (صفر) — متسقة مع البند، مفيش رقمين لحقيقة واحدة
const retLayer = (saved.inventoryLayers || []).find((l: any) => l.receiptId === 'ret-' + ret.id);
assert.ok(retLayer, 'الطبقة الراجعة موجودة: ' + JSON.stringify(retLayer));
assert.strictEqual(Number(retLayer.unitCost), 0, 'والطبقة الراجعة بتكلفة غير معروفة (صفر) مش سعر الشراء: ' + JSON.stringify(retLayer));

await app.unmount();
console.log('PASS E150: مرتجع بلا فاتورة وتكلفته مجهولة ⇒ البند null والطبقة صفر والأرباح «غير معروف» — مفيش سعر شراء مخترع');
