/** E208: المدفوع مصدره التحصيلات بس — الأربع ترتيبات بتدي 500/500، والاتجاهين (حقل أكبر/أصغر). */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { invoicePaidTotal, invoiceRemaining, migrateLegacyPaidField } from '../../src/lib/invoicePayments';
const now = '2026-12-14T00:00:00.000Z';
const seed = () => makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
async function fourInvoices() {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed()) } });
  const app = await renderApp();
  const store = app.ctx() as any;
  await app.act(async () => {
    store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 40, unitCost: 60 }] });
  });
  // أربع فواتير 1000 في نفس الجلسة — كل واحدة بترتيب مختلف
  for (let i = 0; i < 4; i++) {
    await app.act(async () => {
      store.addInvoice({ customerId: 'c1', customerName: 'عميل',
        items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }],
        subtotal: 1000, discount: 0, total: 1000, notes: '', date: '2026-12-02' },
        0, { requestId: 'e208-inv-' + i });
    });
  }
  const ids = savedData().invoices.map((i: any) => i.id);
  const paidNow = (id: string, v: number) => app.act(async () => { store.updateInvoice(id, {}, { paidNow: v }); });
  const coll = (id: string, v: number) => app.act(async () => {
    store.addCollection({ invoiceId: id, customerId: 'c1', customerName: 'عميل', amount: v, date: '2026-12-05', method: 'cash', notes: '' } as any);
  });
  await paidNow(ids[0], 300); await coll(ids[0], 200);   // مسدد الآن ثم تحصيل
  await coll(ids[1], 200);    await paidNow(ids[1], 300); // تحصيل ثم مسدد الآن
  await paidNow(ids[2], 300); await paidNow(ids[2], 200); // مسدد الآن مرتين
  await coll(ids[3], 200);    await coll(ids[3], 300);    // تحصيل مرتين
  const d = savedData();
  return ids.map((id: string) => {
    const inv = d.invoices.find((i: any) => i.id === id);
    return { paid: invoicePaidTotal(inv, d.collections), remaining: invoiceRemaining(inv, d.collections) };
  });
}
const res = await fourInvoices();
const names = ['«مسدد الآن» 300 ثم تحصيل 200', 'تحصيل 200 ثم «مسدد الآن» 300', '«مسدد الآن» 300 ثم 200', 'تحصيل 200 ثم 300'];
res.forEach((r: any, i: number) => {
  assert.strictEqual(r.paid, 500, `${names[i]}: المسدد 500 — طلع ${r.paid}`);
  assert.strictEqual(r.remaining, 500, `${names[i]}: المتبقي 500 — طلع ${r.remaining}`);
});
// الاتجاه التاني: حقل أكبر من التحصيلات (300) مع تحصيل 200 ⇒ 500 مش 300
const big: any = migrateLegacyPaidField({ invoices: [{ id: 'i1', total: 1000, paid: 300, date: '2026-12-01' }], collections: [{ id: 'k1', invoiceId: 'i1', amount: 200, date: '2026-12-02' }] });
assert.strictEqual(invoicePaidTotal(big.invoices[0], big.collections), 500, `حقل 300 + تحصيل 200 = 500 — طلع ${invoicePaidTotal(big.invoices[0], big.collections)}`);
assert.strictEqual(invoiceRemaining(big.invoices[0], big.collections), 500, 'المتبقي 500');
const small: any = migrateLegacyPaidField({ invoices: [{ id: 'i2', total: 1000, paid: 50, date: '2026-12-01' }], collections: [{ id: 'k2', invoiceId: 'i2', amount: 200, date: '2026-12-02' }] });
assert.strictEqual(invoicePaidTotal(small.invoices[0], small.collections), 250, `حقل 50 + تحصيل 200 = 250 — طلع ${invoicePaidTotal(small.invoices[0], small.collections)}`);
console.log('PASS E208: الأربع ترتيبات 500/500، وحقل أكبر (300+200=500) وأصغر (50+200=250) — مصدر واحد');
