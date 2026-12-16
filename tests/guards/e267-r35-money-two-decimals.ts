/**
 * E267 (R35 / A-09): الفلوس بخانتين عشريتين بس.
 * العيب المقاس: ٩٩٫٩٩٩ اتحفظت في فاتورة واتقبل عليها تحصيل ⇒ متبقي ٠٫٠٠١
 * مش قابل للسداد بالقرش. الحارس بيقيس المتجر: الرقم ده يترفض، والرقم العادي يعدي.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

// سطر بسعر ٩٩٫٩٩٩ ⇒ مرفوض
let r: any;
await app.act(async () => {
  r = store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 99.999, total: 99.999 }],
    subtotal: 99.999, discount: 0, total: 99.999 } as any);
});
assert.strictEqual(r, false, 'فاتورة بسعر ٩٩٫٩٩٩ مرفوضة');
assert.strictEqual((savedData().invoices || []).length, 0, 'ومااتسجلتش');
assert.ok(alerts.some(a => /خانتين عشريتين/.test(a)), `والرسالة بتقول السبب — ${alerts.join(' | ')}`);

// تحصيل بـ٩٩٫٩٩٩ ⇒ مرفوض
await app.act(async () => {
  r = store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 99.999, date: '2026-12-02', notes: '' } as any);
});
assert.strictEqual(r, false, 'تحصيل بـ٩٩٫٩٩٩ مرفوض');
assert.strictEqual((savedData().collections || []).length, 0, 'ومااتسجلش تحصيل');

// الصحيح (٩٩٫٩٩) يعدي
await app.act(async () => {
  r = store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 99.99, total: 99.99 }],
    subtotal: 99.99, discount: 0, total: 99.99 } as any);
});
assert.strictEqual(r, true, '٩٩٫٩٩ بتتقبل');
await app.act(async () => {
  r = store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 99.99, date: '2026-12-02', notes: '' } as any);
});
assert.strictEqual(r, true, 'وتحصيل ٩٩٫٩٩ بيتقبل');
await app.unmount();
console.log('PASS E267: الفلوس بخانتين عشريتين — ٩٩٫٩٩٣ مرفوض في الفاتورة والتحصيل، و٩٩٫٩٩ بيعدي');
