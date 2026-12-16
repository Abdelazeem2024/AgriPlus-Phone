/**
 * E271 (R37 / A-19): تعديل ملاحظة (أو تاريخ) بس ⇒ **صفر** عمل مخزون.
 *
 * العيب المقاس من الشاشة: تعديل الملاحظات فقط كان بيعمل الطبقة `8@60` ⇒
 * `6@60` + طبقة جديدة بمعرّف جديد، وحركتين مخزون (`in:2` و`out:2`)، والمخزون
 * والبنود زي ما هم — يعني الهوية بتتغيّر وترتيب FIFO بيفسد كل مرة الموظف يصحّح ملاحظة.
 * السبب: الفرع الخفيف كان بيتاخد بوجود الحقل `items` مش بمحتواه، والشاشة بتبعته دايماً.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 8, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
    subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, paymentMethod: 'cash', notes: 'قديمة', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 8, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }],
  stockMovements: []
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

const before = savedData();
const layersBefore = (before.inventoryLayers || []).map((l: any) => ({ id: l.id, q: l.quantity, c: l.unitCost }));
const movesBefore = (before.stockMovements || []).length;
const stockBefore = before.products[0].currentStock;

// الشاشة بتبعت البنود دايماً — بنعمل نفس الحاجة: تعديل ملاحظة + البنود كما هي
let ok: any;
await app.act(async () => {
  ok = store.updateInvoice('inv1', {
    notes: 'ملاحظة جديدة',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
    subtotal: 200, discount: 0, total: 200
  } as any);
});
assert.strictEqual(ok, true, 'التعديل اتحفظ');

const after = savedData();
assert.strictEqual(after.invoices[0].notes, 'ملاحظة جديدة', 'الملاحظة اتغيّرت');
const layersAfter = (after.inventoryLayers || []).map((l: any) => ({ id: l.id, q: l.quantity, c: l.unitCost }));
assert.deepStrictEqual(layersAfter, layersBefore, `الطبقات زي ما هي بنفس المعرّفات — قبل ${JSON.stringify(layersBefore)} بعد ${JSON.stringify(layersAfter)}`);
assert.strictEqual((after.stockMovements || []).length, movesBefore, `عدد الحركات زي ما هو (${movesBefore}) — طلع ${(after.stockMovements || []).length}`);
assert.strictEqual(Number(after.products[0].currentStock), Number(stockBefore), 'والمخزون زي ما هو');

// وتعديل كمية فعلي لسه بيعمل عمله (مش بقفل الفرع)
await app.act(async () => {
  ok = store.updateInvoice('inv1', {
    notes: 'ملاحظة جديدة',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
    subtotal: 100, discount: 0, total: 100
  } as any);
});
assert.strictEqual(ok, true, 'تعديل الكمية اتحفظ');
assert.strictEqual(Number(savedData().products[0].currentStock), 9, `تعديل الكمية ٢⇒١ بيرجّع وحدة للمخزون (٩) — طلع ${savedData().products[0].currentStock}`);
await app.unmount();
console.log('PASS E271: تعديل ملاحظة فقط ⇒ نفس معرّفات الطبقات ونفس عدد الحركات، وتعديل الكمية لسه بيحرّك المخزون');
