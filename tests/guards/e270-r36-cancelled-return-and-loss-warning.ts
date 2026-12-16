/**
 * E270 (R36): A-07 (المرتجع الملغي مايمنعش حذف الفاتورة) وC-15 (بيع بأقل من التكلفة
 * بيتحذّر بالمبلغ قبل الحفظ).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500, costAtSale: 60 }],
    subtotal: 500, discount: 0, total: 500, paid: 0, remaining: 500, paymentMethod: 'cash', notes: '', createdAt: now, updatedAt: now }],
  // مرتجع ملغي مربوط بالفاتورة
  returns: [{ id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, totalCost: 60, cancelledAt: '2026-12-03T00:00:00.000Z', cancelReason: 'غلط',
    notes: '', createdAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 50, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const confirms: string[] = [];
let confirmAnswer = true;
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return confirmAnswer; };
const app = await renderApp();
const store = app.ctx() as any;

// ── ١) A-07: المرتجع الملغي مايمنعش الحذف ──
let res: any;
await app.act(async () => { res = store.deleteInvoice('inv1'); });
assert.strictEqual(res, true, 'حذف فاتورة عليها مرتجع **ملغي** بينجح');
assert.strictEqual((savedData().invoices || []).length, 0, 'والفاتورة اتحذفت');

// ── ٢) C-15: بيع بأقل من التكلفة ⇒ تحذير بالمبلغ، و«إلغاء» مايحفظش ──
const lossInvoice = () => ({
  customerId: 'c1', customerName: 'عميل', date: '2026-12-04', paymentMethod: 'cash',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 40, total: 200 }],
  subtotal: 200, discount: 0, total: 200
});
confirmAnswer = false;
confirms.length = 0;
await app.act(async () => { res = store.addInvoice(lossInvoice() as any); });
assert.strictEqual(res, false, '«إلغاء» على تحذير الخسارة مايحفظش');
assert.ok(confirms.some(c => /أقل من التكلفة/.test(c)), `التحذير موجود — ${confirms.join(' | ').slice(0, 120)}`);
assert.ok(confirms.some(c => /بتضيع 100/.test(c)), `وبيقول المبلغ المهدور (٥ × ٢٠ = ١٠٠) — ${confirms.join(' | ').slice(0, 160)}`);
assert.strictEqual((savedData().invoices || []).length, 0, 'ومااتسجلتش فاتورة');

confirmAnswer = true;
await app.act(async () => { res = store.addInvoice(lossInvoice() as any); });
assert.strictEqual(res, true, '«متابعة» بتحفظ الفاتورة');
assert.strictEqual((savedData().invoices || []).length, 1, 'والفاتورة اتسجلت');

// ── ٣) البيع بسعر أعلى من التكلفة مايطلعش تحذير ──
confirms.length = 0;
await app.act(async () => {
  res = store.addInvoice({ ...lossInvoice(), items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }], subtotal: 100, total: 100 } as any);
});
assert.strictEqual(res, true, 'بيع مربح بيتحفظ');
assert.ok(!confirms.some(c => /أقل من التكلفة/.test(c)), 'ومافيش تحذير خسارة');
await app.unmount();
console.log('PASS E270: الفاتورة بتتحذف مع مرتجع ملغي، والبيع بأقل من التكلفة بيتحذّر بالمبلغ ويحفظ بعد «متابعة»');
