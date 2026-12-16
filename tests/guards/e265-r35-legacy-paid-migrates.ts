/**
 * E265 (R35، قرار المالك على V1b): `paid` القديم يترحّل لصف تحصيل عند التحميل،
 * وبعدها الحقل ما بيتقراش في أي حساب — مصدر واحد للحقيقة.
 *
 * العيب المقاس: فاتورة `paid = 300` (بيانات قديمة بلا صف تحصيل) + تحصيل حر ٢٠٠
 * ⇒ الحقل بقى ٢٠٠ والرصيد ٨٠٠ بدل ٥٠٠: الـ٣٠٠ اختفت من حساب العميل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  // فاتورة ١٠٠٠ مدفوع منها ٣٠٠ في الحقل القديم، ومفيش صف تحصيل ليها
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000, costAtSale: 10 }],
    subtotal: 1000, discount: 0, total: 1000, paid: 300, remaining: 700, paymentMethod: 'cash', notes: '', createdAt: now, updatedAt: now }],
  collections: []
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const storeMod: any = await import('../../src/db/storage');
const loaded: any = storeMod.loadData();
const legacyRows = (loaded.collections || []).filter((c: any) => c.invoiceId === 'inv1');
assert.strictEqual(legacyRows.length, 1, `صف تحصيل واحد اترحّل من الحقل القديم — طلع ${legacyRows.length}`);
assert.strictEqual(Number(legacyRows[0].amount), 300, `بمبلغ ٣٠٠ — طلع ${legacyRows[0].amount}`);
assert.ok(/قديم|ترحيل/.test(String(legacyRows[0].notes || '')), 'وبملاحظة إنه مترحّل من الحقل القديم');
assert.strictEqual(Number(loaded.invoices[0].paid || 0), 0, `والحقل القديم اتصفّر (مش مصدر) — طلع ${loaded.invoices[0].paid}`);

(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();
// تحصيل حر ٢٠٠ (مش مربوط بفاتورة)
await app.act(async () => {
  ctx.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 200, date: '2026-12-10', notes: 'دفعة حرة' } as any);
});
const { customerBalance } = await import('../../src/lib/statement');
const bal = customerBalance('c1', { ...savedData() });
assert.strictEqual(Number(bal), 500, `رصيد العميل ١٠٠٠ − ٣٠٠ − ٢٠٠ = ٥٠٠ — طلع ${bal}`);
await app.unmount();
console.log('PASS E265: الـpaid القديم اترحّل لصف تحصيل (٣٠٠) والحقل اتصفّر، ورصيد العميل ٥٠٠ بعد تحصيل حر ٢٠٠');
