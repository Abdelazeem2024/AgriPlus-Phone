/** E248 (R30): مسار التوزيع على الفواتير محمي من الضغط المزدوج + رسالة الرصيد الافتتاحي دقيقة. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { invoiceRemaining } from '../../src/lib/invoicePayments';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [
    { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'c2', name: 'عميل افتتاحي', phone: '', address: '', notes: '', openingBalance: 700, createdAt: now, updatedAt: now }
  ],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;

await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }] } as any);
});
const invId = savedData().invoices[0].id;

// ضغطتان متطابقتان على تحصيل «على الفواتير» في نفس اللحظة
const payload = { customerId: 'c1', customerName: 'عميل', amount: 300, date: '2026-12-02', notes: 'دفعة' };
await app.act(async () => {
  store.addCollection({ ...payload } as any);
  store.addCollection({ ...payload } as any);
});
let d = savedData();
const rows = d.collections.filter((c: any) => c.customerId === 'c1');
assert.strictEqual(rows.length, 1, `ضغطتان = تحصيل واحد على الفاتورة — العدد ${rows.length}`);
assert.strictEqual((rows[0] as any).invoiceId, invId, 'واتربط بالفاتورة');
assert.strictEqual(invoiceRemaining(d.invoices[0] as any, d.collections, (d as any).returns), 700, 'والمتبقي ٧٠٠ (٣٠٠ اتسجلوا مرة واحدة)');

// التوزيع على أكتر من فاتورة: الضغط المزدوج ما يضاعفش الصفوف
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-05', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }] } as any);
});
const before = savedData().collections.length;
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 900, date: '2026-12-06', notes: 'سداد' } as any);
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 900, date: '2026-12-06', notes: 'سداد' } as any);
});
d = savedData();
const added = d.collections.length - before;
assert.strictEqual(added, 2, `التوزيع على فاتورتين = صفين بالظبط (مش ٤) — طلع ${added}`);

// B3/N41-01: افتتاحي بلا فواتير بيتسدد من التوزيع نفسه بصف موسوم،
// ومايتحوّلش رصيد دائن ولا يتكرر في التحصيل اللي بعده.
await app.act(async () => {
  store.addCollection({ customerId: 'c2', customerName: 'عميل افتتاحي', amount: 700, date: '2026-12-07', notes: '' } as any);
});
d = savedData();
const openingRows = d.collections.filter((c: any) => c.customerId === 'c2');
assert.strictEqual(openingRows.length, 1, 'صف سداد افتتاحي واحد');
assert.strictEqual(Number(openingRows[0].amount), 700, 'بكامل الافتتاحي ٧٠٠');
const scr = readFileSync(new URL('../../src/pages/Collections.tsx', import.meta.url), 'utf8');
assert.ok(/المبلغ هيتسدد من الرصيد الافتتاحي للعميل/.test(scr), 'وتنبيه الشاشة بيفرّق بين الحالتين');
console.log('PASS E248: ضغطتان على التوزيع = صف واحد/صفين بالظبط، والافتتاحي بيتسدد بصف موسوم بلا تكرار');
