/** E249 (R31): تعديل فاتورة بسطر مختلط (وحدات معروفة + مجهولة) ⇒ الجزء المعروف مبيرجعش صفر. */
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

// بيع ١٠ (٥ معروفة @٦٠ + ٥ مجهولة) في سطر واحد
let invId = '';
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }], subtotal: 1000, discount: 0, total: 1000 } as any);
  invId = savedData().invoices[0].id;
});
let d = savedData();
let line: any = d.invoices[0].items[0];
assert.strictEqual(line.costAtSale == null, true, `تكلفة السطر مختلطة ⇒ null — طلعت ${line.costAtSale}`);
assert.strictEqual(Number(line.knownCostTotal), 300, `الجزء المعروف ٥×٦٠ = ٣٠٠ — طلع ${line.knownCostTotal}`);
assert.strictEqual(Number(line.knownQty), 5, `الكمية المعروفة ٥ — طلعت ${line.knownQty}`);

// تعديل الفاتورة (تغيير الخصم بس) ⇒ إرجاع السطر القديم وإعادة صرفه
await app.act(async () => {
  const cur = savedData().invoices[0];
  const ok = store.updateInvoice(invId, {
    ...cur,
    items: cur.items.map((i: any) => ({ ...i, discount: 10 }))
  } as any);
  assert.strictEqual(ok, true, 'التعديل اتحفظ');
});
d = savedData();
line = d.invoices[0].items[0];
assert.strictEqual(Number(line.knownCostTotal), 300, `بعد التعديل الجزء المعروف لسه ٣٠٠ — طلع ${line.knownCostTotal}`);
assert.strictEqual(Number(line.knownQty), 5, `وبعد التعديل الكمية المعروفة ٥ — طلعت ${line.knownQty}`);
// الطبقات استُهلكت في البيع تاني (١٠ وحدات مبيعة) — المهم إن السطر رجع بنفس الجزء المعروف
assert.strictEqual(Number(line.costShortfallQty), 5, `المجهول في السطر ٥ — طلع ${line.costShortfallQty}`);
console.log('PASS E249: تعديل فاتورة بسطر مختلط ⇒ الجزء المعروف (٣٠٠) رجع بسعره مش صفر');
