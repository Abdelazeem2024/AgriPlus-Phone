/** E206: تنضيف الطبقات الشبحية بعد تعديل الفاتورة يحصل بعد خصم الكميات الجديدة والهدف الرصيد النهائي. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { valuationSummary, stockReportRows } from '../../src/lib/stockValue';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 40, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
// بيع 3 من صفر ⇒ رصيد -3
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }],
    subtotal: 300, discount: 0, total: 300, notes: '', date: '2026-12-02' });
});
const invoiceId = savedData().invoices[0].id;
// استلام 2@40 ⇒ رصيد -1 وطبقات مظبوطة على صفر
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitCost: 40 }] });
});
let d = savedData();
assert.strictEqual(d.products[0].currentStock, -1, `الرصيد -1 بعد الاستلام — طلع ${d.products[0].currentStock}`);
// تعديل كمية الفاتورة 3 ← 1 ⇒ الرصيد النهائي 1
await app.act(async () => {
  store.updateInvoice(invoiceId, {
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100
  } as any);
});
d = savedData();
assert.strictEqual(d.products[0].currentStock, 1, `الرصيد النهائي 1 — طلع ${d.products[0].currentStock}`);
const layerQty = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && l.quantity > 0).reduce((s: number, l: any) => s + l.quantity, 0);
const layerValue = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && l.quantity > 0).reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);
// B4/F-9 (سياسة محدّثة): الوحدات المجهولة ما استهلكتش طبقة أصلًا، فإعادة
// بناء التعديل ما بترجّعهاش طبقة صفر تنافس طبقات حقيقية لاحقة (skipUnknown).
// الوحدة الباقية مجهولة بصراحة: رصيد ١ بلا طبقة معروفة، والتقييم وتقرير
// المخزون بيسمّوها مجهولة — مش ٤٠ مخترعة من سعر الشراء ولا ٨٠.
// E1037: الوحدة الباقية طبقة مجهولة صريحة (gap-unknown) — مش معروفة مخترعة
const knownLayerQty = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && l.quantity > 0 && Number(l.unitCost) > 0).reduce((s: number, l: any) => s + l.quantity, 0);
assert.strictEqual(knownLayerQty, 0, `مفيش طبقة معروفة مخترعة — فيها ${knownLayerQty}`);
assert.strictEqual(layerQty, 1, `وطبقة المجهول الصريحة وحدة واحدة — فيها ${layerQty}`);
assert.strictEqual(layerValue, 0, `تقييم الطبقات ٠ بصراحة — طلع ${layerValue}`);
const v: any = valuationSummary(d.products, d.inventoryLayers);
assert.strictEqual(v.value, 0, `قيمة اللوحة ٠ — طلعت ${v.value}`);
assert.strictEqual(v.hasUnknown, true, 'التقييم بيعلن إن فيه مجهول (hasUnknown)');
const row: any = stockReportRows(d.products, d.inventoryLayers).find((r: any) => r.name === 'صنف');
assert.ok(row, 'سطر الصنف في تقرير المخزون');
assert.strictEqual(Number(row.unknownQty), 1,
  `تقرير المخزون بيسمّيها مجهولة التكلفة — ${JSON.stringify(row).slice(0, 200)}`);
assert.strictEqual(row.status, 'بلا تكلفة', 'وحالتها في التقرير بلا تكلفة');
const invItem = d.invoices[0].items[0];
assert.ok(invItem.costUnknown === true || Number(invItem.costShortfallQty) > 0,
  'سطر الفاتورة المعدّلة موسوم تكلفة مجهولة، مش معروف بصفر');
console.log('PASS E206: تعديل كمية الفاتورة 3←1 خلّى الرصيد 1 بلا طبقة مخترعة، والوحدة مجهولة مسمّاة في التقييم وتقرير المخزون (قيمة 0 بصراحة)');
