/**
 * E261 (R33 / A-10): التحصيل بياخد **تاريخ الدفع** مش تاريخ الفاتورة.
 *
 * العيب المقاس: فاتورة بتاريخ 2026-12-01 ومسدد الآن ٤٠ ⇒ التحصيل اتسجل
 * بتاريخ 2026-12-01، فدخل كشف شهر مش شهر الدفع، ورصيد العميل في الكشف الشهري غلط.
 * الحارس بيقيس السلوك: بينشئ فاتورة بتاريخ قديم بمسدد الآن، ويقرا تاريخ التحصيل
 * المحفوظ. وبيتأكد إن تاريخ **حركة المخزون** فضل تاريخ المستند (ده صح: البضاعة
 * خرجت يوم الفاتورة).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { localDateString } from '../../src/lib/utils';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-11-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 20, total: 40 }],
    subtotal: 40, discount: 0, total: 40 } as any, 40);
});
const d = savedData();
const today = localDateString();
const coll = (d.collections || [])[0];
assert.ok(coll, 'التحصيل اتسجل');
assert.strictEqual(Number(coll.amount), 40, 'بمبلغ ٤٠');
assert.strictEqual(coll.date, today, `تاريخ التحصيل = يوم الدفع (${today}) مش تاريخ الفاتورة 2026-11-01 — طلع ${coll.date}`);
assert.notStrictEqual(coll.date, '2026-11-01', 'ومش تاريخ الفاتورة');
// حركة المخزون تفضل بتاريخ المستند
const mv = (d.stockMovements || []).find((m: any) => m.type === 'out');
assert.ok(mv, 'حركة خروج مخزون اتسجلت');
assert.strictEqual(mv.date, '2026-11-01', `حركة المخزون بتاريخ الفاتورة (${mv.date}) — البضاعة خرجت يوم المستند`);
console.log('PASS E261: التحصيل بتاريخ الدفع الفعلي، وحركة المخزون بتاريخ الفاتورة');
