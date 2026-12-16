/** E247 (R27 / A-05): تعديل إجمالي فاتورة لتحت المسدد ⇒ الفرق يتسجّل في overpaidGap ويتحذّر، مش رصيد دائن صامت. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;

await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }] } as any);
});
let d = savedData();
const invId = d.invoices[0].id;
// دفع كامل ١٠٠٠
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 1000, date: '2026-12-02', notes: '', invoiceId: invId } as any);
});
d = savedData();
assert.strictEqual(Number((d.invoices[0] as any).overpaidGap || 0), 0, 'قبل التعديل مفيش فرق');

// تعديل الإجمالي لـ٥٠٠ (٥ وحدات)
await app.act(async () => {
  store.updateInvoice(invId, { items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }] } as any);
});
d = savedData();
const inv: any = d.invoices[0];
assert.strictEqual(Number(inv.total), 500, 'الإجمالي ٥٠٠');
assert.strictEqual(Number(inv.overpaidGap || 0), 500, `الفرق ١٠٠٠ − ٥٠٠ = ٥٠٠ مسجَّل — طلع ${inv.overpaidGap}`);
// التعديل لفوق تاني يشيل الفرق
await app.act(async () => {
  store.updateInvoice(invId, { items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }] } as any);
});
d = savedData();
assert.ok(!Number((d.invoices[0] as any).overpaidGap), 'ولما الإجمالي يرجع فوق المسدد الفرق بيتشال');
// R28: فرع الخصم لوحده كمان بيسجّل الفرق (كان مسار بلا الحقل)
await app.act(async () => {
  store.updateInvoice(invId, { discount: 500 } as any);
});
d = savedData();
const invD: any = d.invoices[0];
assert.strictEqual(Number(invD.total), 500, `الإجمالي بعد خصم ٥٠٠ = ٥٠٠ — طلع ${invD.total}`);
assert.strictEqual(Number(invD.overpaidGap || 0), 500, `فرع الخصم كمان بيسجّل الفرق ٥٠٠ — طلع ${invD.overpaidGap}`);

console.log('PASS E247: تعديل لتحت المسدد ⇒ overpaidGap = ٥٠٠، ولما يرجع فوق ⇒ بيتشال + فرع الخصم لوحده بيسجّل');
