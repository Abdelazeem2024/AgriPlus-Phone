/** E245 (R27 / C-01): حذف فاتورة بعد بيع بالسالب ⇒ الطبقات = الرصيد بالكمية (مفيش وحدات شبحية). */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  // AGP-101: الفاتورة بقت تتطلب عميلًا موجودًا لو الإشارة مسمّاة (كان الفحص
  // بيقبل معرّف وهمي) — الفيكستشر ده كان بيستخدم 'c1' بلا عميل مسجّل.
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'lay1', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'open-1', date: '2026-11-30' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;

// بيع ١٠ من مخزون ٥ ⇒ ؜-٥
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }] } as any);
});
let d = savedData();
assert.strictEqual(Number(d.products[0].currentStock), -5, `المخزون ؜-٥ — طلع ${d.products[0].currentStock}`);

// حذف الفاتورة
await app.act(async () => { store.deleteInvoice(d.invoices[0].id); });
d = savedData();
const stock = Number(d.products[0].currentStock);
const layerQty = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1').reduce((s: number, l: any) => s + Number(l.quantity || 0), 0);
assert.strictEqual(stock, 5, `الرصيد رجع ٥ — طلع ${stock}`);
assert.strictEqual(layerQty, 5, `ووحدات الطبقات = الرصيد = ٥ (مفيش شبح) — طلعت ${layerQty}`);
console.log('PASS E245: بعد حذف الفاتورة الطبقات ٥ = الرصيد ٥ (مفيش وحدات شبحية)');
