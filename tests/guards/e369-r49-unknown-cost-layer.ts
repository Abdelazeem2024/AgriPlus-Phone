/**
 * E369 (r49 / X-02): استلام بتكلفة غير مسجَّلة ⇒ الطبقة **مجهولة**، مش صفر معروف.
 *
 * المقاس على r48: استلام ٥ بلا تكلفة ⇒ الطبقة اتسجلت `5@0` بلا أي وسم ⇒
 * أي بيع بيستهلكها بياخد تكلفة صفر، والربح يطلع مبالغ فيه وكأن البضاعة جت ببلاش.
 * القاعدة: صفر رقم، والمجهول مش رقم.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { valueLayers } from '../../src/lib/stockValue';
import { itemUnitCost } from '../../src/lib/costs';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 100, salePrice: 150, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const storage: any = await import('../../src/db/storage');
storage.restoreMemoryCache?.(null);
const app = await renderApp();
const store = app.ctx() as any;

// استلام ٥ بلا تكلفة (اختيار «المتابعة» على تحذير التكلفة المجهولة)
(globalThis as any).confirm = () => true;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5 }] });
});
let d = savedData();
const layers = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && l.quantity > 0);
assert.strictEqual(layers.length, 1, `طبقة واحدة — طلع ${layers.length}`);
assert.strictEqual(layers[0].quantity, 5, 'الكمية ٥');
assert.strictEqual(layers[0].costUnknown, true,
  `الطبقة موسومة «تكلفة غير معروفة» — طلع costUnknown=${layers[0].costUnknown} (r48 كان بيخزنها 5@0 بلا وسم)`);
assert.strictEqual(layers[0].unitCost, 0, 'والرقم ما اتخترعش: صفر مش تكلفة، والوسم هو اللي بيقول مجهول');

// بيع ٢ ⇒ تكلفة البيع **مجهولة**، مش صفر
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 150, total: 300 }],
    subtotal: 300, discount: 0, total: 300, notes: '', date: '2026-12-02' });
});
d = savedData();
const line = (d.invoices[0].items || [])[0];
assert.strictEqual(itemUnitCost(line, d.inventoryLayers), null,
  `تكلفة البيع مجهولة (مش صفر) — طلع ${itemUnitCost(line, d.inventoryLayers)}`);
assert.strictEqual(line.costAtSale, null, `السطر موسوم مجهول — طلع ${line.costAtSale}`);
assert.ok(Number(line.costUnknown) === 1 || Number(line.costShortfallQty) >= 2,
  'والسطر بيقول إن فيه وحدات مجهولة (مش صفر صامت)');

// التقييم يستبعدها ويسمّي الوحدات المجهولة (٥ − ٢ = ٣)
const val = valueLayers(d.inventoryLayers);
assert.strictEqual(val.knownQty, 0, `مفيش وحدات معروفة — طلع ${val.knownQty}`);
assert.strictEqual(val.unknownQty, 3, `التقييم بيسمّي ٣ وحدات مجهولة — طلع ${val.unknownQty}`);
assert.strictEqual(val.value, 0, `وقيمة المخزون المعروفة صفر (مش رقم مخترع) — طلع ${val.value}`);
assert.strictEqual(val.hasUnknown, true, 'والتقييم بيقول إن فيه مجهول');

console.log('PASS E369: استلام بلا تكلفة ⇒ طبقة موسومة مجهولة · البيع مجهول مش صفر · والتقييم بيسمّي ٣ وحدات مجهولة');
