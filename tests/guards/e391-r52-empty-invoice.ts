/**
 * E391 (r52 / AGP-101أ): فاتورة بسطور فاضية.
 * المقاس على r51: اتقبلت بإجمالي ٠ و«٠ بند» واتحفظت في القايمة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

let ok: any = 'not-called';
await app.act(async () => {
  ok = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '',
    items: [], subtotal: 0, discount: 0, total: 0 } as any);
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, false, `فاتورة بلا بنود مرفوضة — طلع ${JSON.stringify(ok)}`);
assert.ok(alerts.length > 0, 'ورسالة بتقول السبب');
assert.strictEqual((savedData()?.invoices || []).length, 0, 'ومفيش فاتورة فاضية اتحفظت');

// تحكّم إيجابي
alerts.length = 0;
await app.act(async () => {
  ok = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100 } as any);
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, true, `فاتورة ببند واحد لازم تنجح — طلع ${JSON.stringify(ok)} / ${alerts.join(' | ')}`);
console.log('PASS e391: مفيش فاتورة بلا بنود، والفاتورة ببند بتمشي');
