/**
 * E406 (r52 / AGP-241): حذف فاتورة بيرجّع الطبقات بمتوسط مقرَّب ⇒ كسر قروش.
 * المقاس على r51: ٣ طبقات = ١٠٠٫٠٠ ← بيع ٥ (٣ معروفة + ٢ مجهولة) ← حذف
 * الفاتورة ⇒ الطبقات رجعت 3@33.33 = **٩٩٫٩٩** بدل ١٠٠٫٠٠.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
console.log('E406 · AGP-241 · حذف الفاتورة يرجّع التكلفة بالقرش');

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 33.33, salePrice: 50, minStock: 0, currentStock: 3, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [
    { id: 'l1', productId: 'p1', quantity: 1, unitCost: 33.34, date: '2026-11-01', createdAt: now },
    { id: 'l2', productId: 'p1', quantity: 2, unitCost: 33.33, date: '2026-11-02', createdAt: now }
  ]
})) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();
const value = () => Math.round((savedData()?.inventoryLayers || []).reduce((s: number, l: any) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0) * 100) / 100;
assert.strictEqual(value(), 100, 'قيمة البداية ١٠٠٫٠٠ — طلعت ' + value());

let invId = '';
await app.act(async () => {
  ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 50, total: 250 }],
    subtotal: 250, discount: 0, total: 250 } as any);
  await new Promise(r => setTimeout(r, 40));
});
invId = (savedData()?.invoices || [])[0]?.id || '';
assert.ok(invId, 'الفاتورة اتسجلت');

await app.act(async () => {
  ctx.deleteInvoice(invId);
  await new Promise(r => setTimeout(r, 40));
});
const after = value();
assert.strictEqual(after, 100, `قيمة المخزون بعد حذف الفاتورة لازم ترجع ١٠٠٫٠٠ بالظبط — طلعت ${after}`);
const stock = Number((savedData()?.products || [])[0].currentStock);
assert.strictEqual(stock, 3, 'والرصيد رجع ٣ (بيع ٥ = ٣ معروفة + ٢ مجهولة) — طلع ' + stock);
console.log('PASS e406: حذف الفاتورة بيرجّع التكلفة الأصلية بالقرش — ١٠٠٫٠٠');
