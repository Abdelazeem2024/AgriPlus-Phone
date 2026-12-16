/**
 * E354 (r45 / D-21): تعديل استلام بحمولة ناقصة مايمسحش دفعة المندوب.
 * العيب المقاس على r44: استلام ٦٠٠ مدفوع ٢٠٠ ⇒ الرصيد ٤٠٠. تعديل لـ٤٨٠ بحمولة
 * **مافيهاش `paidAmount`** ⇒ الكود قرا «المدفوع = صفر» فمسح صف الدفعة المرتبط
 * (`payments` بقت `[]`) والرصيد طلع ٤٨٠ بدل ٢٨٠ — تحديث جزئي ضيّع سجل فلوس.
 * القاعدة: الحقل المالي ما يتغيّرش إلا لو **موجود** في الطلب.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { repBalance } from '../../src/lib/repBalance';

const now = '2026-12-12T00:00:00.000Z';
const product = (id: string, name: string): any => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 0, salePrice: 200, minStock: 0, currentStock: 0, category: 'insecticide',
  notes: '', createdAt: now, updatedAt: now
});
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [product('p1', 'مبيد')]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;

const app = await renderApp();
const ctx = () => app.ctx();
const bal = () => repBalance(savedData() as any, 'rep1');
const receipt = () => savedData().stockReceipts[0] as any;
const payments = () => (savedData().payments || []) as any[];

await app.act(async () => {
  ctx().addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'مبيد', quantity: 10, unitCost: 60 }],
    paidAmount: 200
  } as any);
});
assert.strictEqual(bal().balance, 400, `الرصيد بعد الإنشاء ٤٠٠ — طلع ${bal().balance}`);
const payCount = payments().length;
assert.strictEqual(payCount, 1, `فيه صف دفعة واحد — طلع ${payCount}`);
assert.strictEqual(Number(payments()[0].amount), 200, 'وقيمته ٢٠٠');

const rid = receipt().id;
await app.act(async () => {
  ctx().updateStockReceipt(rid, {
    date: '2026-12-10',
    items: [{ productId: 'p1', productName: 'مبيد', quantity: 8, unitCost: 60 }]
  } as any);
});
assert.strictEqual(payments().length, payCount, `صفوف الدفعات ما اتغيّرتش — بقت ${payments().length}`);
assert.strictEqual(Number(payments()[0].amount), 200, 'وقيمة الدفعة لسه ٢٠٠');
assert.strictEqual(Number(receipt().paidAmount), 200, 'وpaidAmount على الاستلام لسه ٢٠٠');
assert.strictEqual(Number(receipt().totalValue), 480, `وإجمالي الاستلام ٤٨٠ — طلع ${receipt().totalValue}`);
assert.strictEqual(bal().balance, 280, `والرصيد ٤٨٠ − ٢٠٠ = ٢٨٠ — طلع ${bal().balance}`);

await app.act(async () => {
  ctx().updateStockReceipt(rid, {
    date: '2026-12-10', paidAmount: 100,
    items: [{ productId: 'p1', productName: 'مبيد', quantity: 8, unitCost: 60 }]
  } as any);
});
assert.strictEqual(Number(receipt().paidAmount), 100, 'الحقل الموجود بيتطبّق');
assert.strictEqual(Number(payments()[0].amount), 100, 'والدفعة المرتبطة بتتبعه');
assert.strictEqual(bal().balance, 380, `والرصيد ٤٨٠ − ١٠٠ = ٣٨٠ — طلع ${bal().balance}`);

console.log('PASS E354: تعديل بحمولة بلا paidAmount مايمسحش الدفعة (٢٨٠)، والحقل الموجود بيتطبّق');
