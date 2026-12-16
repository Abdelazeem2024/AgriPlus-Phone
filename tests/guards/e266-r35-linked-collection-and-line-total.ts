/**
 * E266 (R35 / A-16): بوابة المتجر على الفلوس.
 *  - تحصيل مربوط بفاتورة **عميل تاني** ⇒ مرفوض بالاسم (كان بيتقبل بصمت).
 *  - سطر إجماليه ≠ الكمية × السعر (٢×١٠٠ بإجمالي ٥٠) ⇒ مرفوض (الفاتورة كانت
 *    بتتخزن بـ٥٠ والبنود بتقول ٢٠٠).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [
    { id: 'c1', name: 'عميل أول', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'c2', name: 'عميل تاني', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }
  ],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل أول', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 10 }],
    subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, paymentMethod: 'cash', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

// ── ١) تحصيل مربوط بفاتورة عميل تاني ──
let res: any;
await app.act(async () => {
  res = store.addCollection({ customerId: 'c2', customerName: 'عميل تاني', amount: 50, date: '2026-12-10', notes: '', invoiceId: 'inv1' } as any);
});
assert.strictEqual(res, false, 'التحصيل المربوط بفاتورة عميل تاني مرفوض');
assert.strictEqual((savedData().collections || []).length, 0, 'ومااتسجلش أي تحصيل');
assert.ok(alerts.some(a => /INV-1/.test(a) && /عميل أول/.test(a) && /عميل تاني/.test(a)),
  `الرسالة بتسمّي الفاتورة والعميلين — الرسائل: ${alerts.join(' | ')}`);

// ── ٢) التحصيل الصحيح على نفس الفاتورة يعدي ──
await app.act(async () => {
  res = store.addCollection({ customerId: 'c1', customerName: 'عميل أول', amount: 50, date: '2026-12-10', notes: '', invoiceId: 'inv1' } as any);
});
assert.strictEqual(res, true, 'تحصيل صحيح على نفس العميل بيتقبل');
assert.strictEqual((savedData().collections || []).length, 1, 'واتسجل صف واحد');

// ── ٣) سطر إجماليه ≠ الكمية × السعر ──
let invRes: any;
await app.act(async () => {
  invRes = store.addInvoice({ customerId: 'c1', customerName: 'عميل أول', date: '2026-12-11', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 50 }],
    subtotal: 50, discount: 0, total: 50 } as any);
});
assert.strictEqual(invRes, false, 'الفاتورة بسطر إجماليه غلط مرفوضة');
assert.strictEqual((savedData().invoices || []).length, 1, 'ومااتسجلتش فاتورة جديدة');
assert.ok(alerts.some(a => /الإجمالي/.test(a)), 'والرسالة بتقول إن الإجمالي مش مطابق');

// ── ٤) السطر المطابق يعدي ──
await app.act(async () => {
  invRes = store.addInvoice({ customerId: 'c1', customerName: 'عميل أول', date: '2026-12-11', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200 } as any);
});
assert.strictEqual(invRes, true, 'السطر المطابق (٢×١٠٠=٢٠٠) بيتقبل');
await app.unmount();
console.log('PASS E266: تحصيل على فاتورة عميل تاني مرفوض بالاسم، وسطر إجماليه غلط مرفوض، والصحيح بيعدي');
