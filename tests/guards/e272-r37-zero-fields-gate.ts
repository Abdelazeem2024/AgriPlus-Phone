/**
 * E272 (R37 / F-9 المتبقي): بوابة «أكبر من صفر» على كل حقول الكمية والسعر.
 *  - فاتورة بسعر صفر (١×٠) ⇒ مرفوضة (كانت بتتقبل: فاتورة بلا فلوس ومخزون ناقص).
 *  - مرتجع بكمية صفر ⇒ مرفوض.
 *  - الاستلام بتكلفة صفر **مسموح** بقرار المالك («بضاعة مجانية») — الحارس بيثبت
 *    إنه لسه مسموح وإنه بيتسجّل بتكلفة غير معروفة، عشان مايتقفلش بالغلط.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 50, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
const confirms: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return true; };
const app = await renderApp();
const store = app.ctx() as any;

// ١) بيع بسعر صفر ⇒ مرفوض
let r: any;
await app.act(async () => {
  r = store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 0, total: 0 }],
    subtotal: 0, discount: 0, total: 0 } as any);
});
assert.strictEqual(r, false, 'فاتورة بسعر صفر مرفوضة');
assert.ok(alerts.some(a => /أكبر من صفر/.test(a)), `ورسالته بتقول السبب — ${alerts.join(' | ')}`);
assert.strictEqual((savedData().invoices || []).length, 0, 'ومااتسجلتش');

// ٢) بيع بكمية صفر ⇒ مرفوض (كان مرفوض قبل كده كمان — بنثبّته)
await app.act(async () => {
  r = store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 0, unitPrice: 100, total: 0 }],
    subtotal: 0, discount: 0, total: 0 } as any);
});
assert.strictEqual(r, false, 'بيع بكمية صفر مرفوض');

// ٣) فاتورة سليمة عشان نبني عليها المرتجع
await app.act(async () => {
  r = store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200 } as any);
});
assert.strictEqual(r, true, 'فاتورة سليمة اتسجلت');
const invId = savedData().invoices[0].id;

// ٤) مرتجع بكمية صفر ⇒ مرفوض
await app.act(async () => {
  r = store.addReturn({ customerId: 'c1', customerName: 'عميل', invoiceId: invId, date: '2026-12-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 0, unitPrice: 100, total: 0 }],
    total: 0, refundAmount: 0, notes: '' } as any);
});
assert.strictEqual(r, false, 'مرتجع بكمية صفر مرفوض');
assert.strictEqual((savedData().returns || []).length, 0, 'ومااتسجلش مرتجع');

// ٥) استلام بتكلفة صفر ⇒ مسموح **بتأكيد صريح** (قرار المالك)، وبيسجّل تكلفة غير معروفة
let answer = false;
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return answer; };
await app.act(async () => {
  r = store.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitCost: 0 }], paidAmount: 0 } as any);
});
assert.strictEqual(r, false, '«إلغاء» على تحذير التكلفة المجهولة مايسجّلش الاستلام');
assert.ok(confirms.some(c => /تكلفة غير مسجَّلة/.test(c)), `وفيه تحذير صريح — ${confirms.join(' | ').slice(0, 120)}`);
answer = true;
await app.act(async () => {
  // كمية مختلفة عن المحاولة الملغية — المتجر بيرفض القيد المكرر بنفس المحتوى
  r = store.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 4, unitCost: 0 }], paidAmount: 0 } as any);
});
assert.strictEqual(r !== false, true, `استلام بتكلفة صفر مسموح (بضاعة مجانية) — التنبيهات: ${alerts.join(' | ')}`);
const rec = (savedData().stockReceipts || [])[0];
assert.ok(rec, 'الاستلام اتسجل');
assert.strictEqual(Number(rec.items[0].unitCost), 0, 'وبتكلفة صفر زي ما هي');
await app.unmount();
console.log('PASS E272: سعر صفر وكمية صفر مرفوضين في البيع، وكمية صفر في المرتجع مرفوضة، والاستلام بصفر لسه مسموح');
