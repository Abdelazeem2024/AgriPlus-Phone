/** E315 (R38b / B-10): دفعة مربوطة باستلام — تعديلها/حذفها يزامن المسدد ورصيد المندوب. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { repBalance } from '../../src/lib/repBalance';

const now = '2026-12-14T00:00:00.000Z';
const seed = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [],
  stockReceipts: [{
    id: 'sr1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 0 }],
    totalValue: 500, paidAmount: 450, createdAt: now
  }],
  payments: [{ id: 'pay1', receiptId: 'sr1', representativeId: 'r1', representativeName: 'مندوب', amount: 450, date: '2026-12-01', notes: '', createdAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
(globalThis as any).window.confirm = () => true;
(globalThis as any).window.alert = () => {};
const storage = await import('../../src/db/storage');
storage.restoreMemoryCache(null as any);
const app = await renderApp();
const store = app.ctx() as any;

let d: any = savedData();
assert.strictEqual(Number(d.stockReceipts[0].paidAmount), 450, 'قبل أي حاجة: المسدد ٤٥٠');

await app.act(async () => {
  store.updatePayment('pay1', { receiptId: 'sr1', representativeId: 'r1', representativeName: 'مندوب', amount: 200, date: '2026-12-01', notes: '' } as any);
});
d = savedData();
assert.strictEqual(Number(d.stockReceipts[0].paidAmount), 200, `تعديل الدفعة ⇒ المسدد ٢٠٠ — طلع ${d.stockReceipts[0].paidAmount}`);
assert.strictEqual(Number(d.payments[0].amount), 200, 'والدفعة نفسها ٢٠٠');
let bal = repBalance(d, 'r1');
assert.strictEqual(Number(bal.paid.toFixed(2)), 200, `رصيد المندوب: مدفوع ٢٠٠ — طلع ${bal.paid}`);

await app.act(async () => { store.deletePayment('pay1'); });
d = savedData();
assert.strictEqual((d.payments || []).length, 0, 'الدفعة اتشالت');
assert.strictEqual(Number(d.stockReceipts[0].paidAmount), 0, `والمسدد على الاستلام رجع صفر — طلع ${d.stockReceipts[0].paidAmount}`);
bal = repBalance(d, 'r1');
assert.strictEqual(Number(bal.paid.toFixed(2)), 0, `والرصيد مدفوع=٠ — طلع ${bal.paid}`);

await app.unmount();
console.log('PASS E315: تعديل/حذف دفعة مربوطة باستلام بيزامن المسدد والدفعة الزيادة ورصيد المندوب');
