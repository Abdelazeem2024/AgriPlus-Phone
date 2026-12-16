/**
 * E352 (r43 / D-19): تعديل الاستلام مايصفّرش رصيد المندوب.
 * العيب المقاس على r42: استلام ١٠@٦٠ ⇒ رصيد المندوب ٦٠٠. تصحيح لـ٨@٦٠ من
 * `api.updateStockReceipt` **من غير `totalValue`** ⇒ المخزون ٨ صح، بس الرصيد
 * بقى **٠** بدل ٤٨٠. السبب: التعديل كان بيبني الاستلام الجديد من الكائن اللي
 * جاي بس، فـ`representativeId` (و`paidAmount`) اللي مش في الطلب اتشالوا —
 * والاستلام خرج من حساب المندوب. يعني ٤٨٠ جنيه من حق المندوب ضاعت بصامت.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { repBalance } from '../../src/lib/repBalance';
import { valueLayers } from '../../src/lib/stockValue';

const now = '2026-12-12T00:00:00.000Z';
const product = (id: string, name: string): any => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 0, salePrice: 200, minStock: 0, currentStock: 0, category: 'insecticide',
  notes: '', createdAt: now, updatedAt: now
});
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [product('p1', 'مبيد'), product('p2', 'سماد')]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;

const app = await renderApp();
const ctx = () => app.ctx();
const stockOf = (id: string) => Number(savedData().products.find((p: any) => p.id === id)?.currentStock || 0);
const layersOf = (receiptId: string) =>
  (savedData().inventoryLayers || []).filter((l: any) => l.receiptId === receiptId);
const repBal = () => repBalance(savedData() as any, 'rep1');
const lastReceipt = () => savedData().stockReceipts[savedData().stockReceipts.length - 1] as any;

await app.act(async () => {
  ctx().addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'مبيد', quantity: 10, unitCost: 60 }],
    paidAmount: 0
  } as any);
});
assert.strictEqual(stockOf('p1'), 10, 'المخزون ١٠ بعد الاستلام');
assert.strictEqual(repBal().balance, 600, `رصيد المندوب ٦٠٠ — طلع ${repBal().balance}`);
const receiptId = lastReceipt().id;

// الباب اللي المشرف قاس منه: بلا totalValue وبلا representativeId
await app.act(async () => {
  ctx().updateStockReceipt(receiptId, {
    date: '2026-12-10',
    items: [{ productId: 'p1', productName: 'مبيد', quantity: 8, unitCost: 60 }]
  } as any);
});
assert.strictEqual(stockOf('p1'), 8, `المخزون ٨ بعد التصحيح — طلع ${stockOf('p1')}`);
{
  const bal = repBal();
  assert.strictEqual(bal.receivedValue, 480, `قيمة المستلم ٤٨٠ — طلعت ${bal.receivedValue}`);
  assert.strictEqual(bal.balance, 480, `ورصيد المندوب ٤٨٠ — طلع ${bal.balance}`);
  assert.strictEqual(bal.balanceKnown, true, 'والرصيد معروف');
}
assert.strictEqual(lastReceipt().representativeId, 'rep1', 'والاستلام فضل مربوط بالمندوب بعد التعديل');
assert.strictEqual(Number(lastReceipt().totalValue), 480, `وtotalValue من البنود = ٤٨٠ — طلع ${lastReceipt().totalValue}`);
{
  const layers = layersOf(receiptId);
  const qty = layers.reduce((s: number, l: any) => s + Number(l.quantity || 0), 0);
  assert.strictEqual(qty, 8, `طبقات التكلفة ٨ — طلعت ${qty}`);
  assert.strictEqual(valueLayers(savedData().inventoryLayers).value, 480, 'وتقييم المخزون ٤٨٠');
}

// نفس التصحيح من باب الشاشة (كائن كامل) ⇒ نفس الرقم
await app.act(async () => {
  ctx().addStockReceipt({
    representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-11', notes: '',
    items: [{ productId: 'p2', productName: 'سماد', quantity: 10, unitCost: 50 }],
    paidAmount: 0
  } as any);
});
const receipt2 = lastReceipt();
await app.act(async () => {
  const full: any = { ...receipt2, items: [{ productId: 'p2', productName: 'سماد', quantity: 4, unitCost: 50 }] };
  delete full.totalValue;
  ctx().updateStockReceipt(receipt2.id, full);
});
assert.strictEqual(stockOf('p2'), 4, 'المخزون من الباب الكامل ٤');
assert.strictEqual(repBal().balance, 680, `الرصيد = ٤٨٠ + ٢٠٠ — طلع ${repBal().balance}`);

console.log('PASS E352: تعديل الاستلام مايصفّرش رصيد المندوب — ٤٨٠ من الباب الناقص ومن باب الشاشة');
