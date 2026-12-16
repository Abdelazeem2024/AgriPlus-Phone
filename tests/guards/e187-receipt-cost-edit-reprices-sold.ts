/**
 * E187: تعديل تكلفة استلام بعد بيع وحدة — فرق التكلفة يوصل للمخزون وللفاتورة.
 *
 * العيب اللي اتقاس: استلام 5×70 ⇒ بيع وحدة (تكلفتها 70) ⇒ تعديل الاستلام لـ5×80.
 * التعديل كان بيصلّح طبقة الرصيد بس (4×80)، والوحدة المبيعة فضلت بتكلفة 70 ⇒
 * 10 جنيه من إجمالي الشراء (5×80 = 400) مش محسوبين لا في المخزون ولا في التكلفة.
 *
 * بعد الإصلاح: الرصيد 4×80 = 320، وتكلفة الوحدة المبيعة 80، والإجمالي 400.
 * وقاعدة مهمة: الفواتير اللي ماستهلكتش طبقة الاستلام ده ما تتلمسش.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { computeProfit } from '../../src/lib/profit';
import { activeReturns } from '../../src/lib/returns';

const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [
    { id: 'p1', name: 'صنف أ', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
      purchasePrice: 70, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now },
    { id: 'p2', name: 'صنف ب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
      purchasePrice: 50, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
const layerValue = (d: any, pid: string) => (d.inventoryLayers || [])
  .filter((l: any) => l.productId === pid).reduce((t: number, l: any) => t + l.quantity * l.unitCost, 0);

// استلام 5×70 لصنف أ، واستلام 5×50 لصنف ب (اتنين مختلفين)
let receiptA = '';
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 5, unitCost: 70 }] });
});
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p2', productName: 'صنف ب', quantity: 5, unitCost: 50 }] });
});
receiptA = savedData().stockReceipts.find((r: any) => r.items.some((i: any) => i.productId === 'p1')).id;

// بيع وحدة من صنف أ، ووحدة من صنف ب (عشان نتأكد إن صنف ب ما اتلمسش)
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-02' });
});
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p2', productName: 'صنف ب', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-02' });
});
let d = savedData();
const invA = d.invoices.find((i: any) => i.items[0].productId === 'p1');
const invB = d.invoices.find((i: any) => i.items[0].productId === 'p2');
assert.strictEqual(invA.items[0].costAtSale, 70, 'تكلفة البيع قبل التعديل = 70');
assert.strictEqual(layerValue(d, 'p1'), 280, 'قيمة طبقة صنف أ قبل التعديل = 4×70 = 280');

// تعديل تكلفة الاستلام لـ80
await app.act(async () => {
  store.updateStockReceipt(receiptA, { representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 5, unitCost: 80 }] } as any);
});
d = savedData();
const invA2 = d.invoices.find((i: any) => i.id === invA.id);
const invB2 = d.invoices.find((i: any) => i.id === invB.id);
assert.strictEqual(layerValue(d, 'p1'), 320, `قيمة طبقة صنف أ بعد التعديل = 4×80 = 320، طلعت ${layerValue(d, 'p1')}`);
assert.strictEqual(invA2.items[0].costAtSale, 80, `تكلفة الوحدة المبيعة بعد التعديل = 80، طلعت ${invA2.items[0].costAtSale}`);
assert.strictEqual(layerValue(d, 'p1') + invA2.items[0].costAtSale * 1, 400,
  'إجمالي الشراء 5×80 = 400 = مخزون 320 + تكلفة بيع 80');
// الفاتورة التانية (صنف تاني) ما اتلمستش
assert.strictEqual(invB2.items[0].costAtSale, invB.items[0].costAtSale, 'فاتورة صنف ب ما اتلمستش');
assert.strictEqual(invB2.updatedAt, invB.updatedAt, 'فاتورة صنف ب ما اتغيّرتش خالص');
// والربح اتحرك بالفرق
const pr = computeProfit(d.invoices, activeReturns(d.returns), d.products);
assert.strictEqual(pr.cost, 80 + 50, `إجمالي التكلفة في الربح = 80 + 50 = 130، طلع ${pr.cost}`);
assert.strictEqual(pr.netProfit, 200 - 130, `صافي الربح = 200 − 130 = 70، طلع ${pr.netProfit}`);

console.log(`PASS E187: تعديل تكلفة الاستلام 70→80 بعد بيع وحدة ⇒ المخزون 320 والتكلفة 80 (إجمالي 400)، وصنف ب ما اتلمسش، والربح 70`);
