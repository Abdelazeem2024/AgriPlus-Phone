/** E256 (R31): السطر المختلط (معروف + مجهول) بيرجع بطبقتين — الجزء المعروف ما يضيعش، والمجهول ما يتخمّنش. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 90, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [
    { id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'r1', date: '2026-11-01' },
    { id: 'l2', productId: 'p1', quantity: 5, unitCost: 0, receiptId: 'r2', date: '2026-11-02' }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

// بيع ٨ (٥ معروفة @60 + ٣ مجهولة)
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 8, unitPrice: 100, total: 800 }], subtotal: 800, discount: 0, total: 800 } as any);
});
let d = savedData();
const line: any = d.invoices[0].items[0];
assert.strictEqual(Number(line.knownCostTotal), 300, `الجزء المعروف ٥×٦٠ = ٣٠٠ — طلع ${line.knownCostTotal}`);
assert.strictEqual(Number(line.knownQty), 5, `وعدد الوحدات المعروفة ٥ — طلع ${line.knownQty}`);
assert.strictEqual(Number(line.costShortfallQty), 3, 'والمجهول ٣');

// حذف الفاتورة ⇒ الطبقة الراجعة بتفرّق: ٥@٦٠ + ٣@٠
await app.act(async () => { store.deleteInvoice(d.invoices[0].id); });
d = savedData();
const back = (d.inventoryLayers || []).filter((l: any) => l.receiptId === 'inv-' + savedData().invoices?.[0]?.id || false);
const backLayers = (d.inventoryLayers || []).filter((l: any) => String(l.receiptId).startsWith('inv-'));
const qtyBack = backLayers.reduce((s: number, l: any) => s + Number(l.quantity || 0), 0);
const knownBack = backLayers.filter((l: any) => Number(l.unitCost) > 0);
assert.strictEqual(qtyBack, 8, `الكمية الراجعة ٨ — طلعت ${qtyBack}`);
assert.strictEqual(knownBack.reduce((s: number, l: any) => s + Number(l.quantity), 0), 5, 'منها ٥ معروفة');
assert.strictEqual(knownBack.reduce((s: number, l: any) => s + Number(l.quantity) * Number(l.unitCost), 0), 300,
  'بقيمة ٣٠٠ (مش صفر ومش ٩٠×٥)');
const unknownBack = backLayers.filter((l: any) => !(Number(l.unitCost) > 0));
assert.strictEqual(unknownBack.reduce((s: number, l: any) => s + Number(l.quantity), 0), 3, 'و٣ مجهولة (صفر) مش ٩٠');
console.log('PASS E256: السطر المختلط ٥@٦٠+٣ مجهول ⇒ الاستعادة ٥@٦٠ و٣@٠ (المعروف ما ضاعش والمجهول ما اتخمّنش)');
