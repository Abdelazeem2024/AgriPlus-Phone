/**
 * E389 (r52 / AGP-119): مرتجع مندوب بسطرين لنفس الصنف — الفحص لكل سطر لوحده.
 * المقاس على r51: سطرين ٣+٣ على رصيد ٥ اتقبلوا والرصيد بقى −١.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();
const stock = () => Number((savedData()?.products || []).find((p: any) => p.id === 'p1')?.currentStock) || 0;

await app.act(async () => {
  ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] } as any);
  await new Promise(r => setTimeout(r, 30));
});
// بيع ٥ من الرف: المندوب استلم ١٠ (فسقف المرتجع ١٠)، والمخزون على الرف ٥ بس
await app.act(async () => {
  ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500 } as any);
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(stock(), 5, 'المخزون على الرف ٥ — طلع ' + stock());

alerts.length = 0;
let ok: any = 'not-called';
await app.act(async () => {
  ok = ctx.addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-12',
    items: [
      { productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 },
      { productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }
    ], total: 600, notes: '' } as any);
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, false, `سطرين ٣+٣ على رصيد ٥ مرفوضين — طلع ${JSON.stringify(ok)}`);
assert.ok(alerts.some(a => /6|٦/.test(a)), 'والرسالة بتقول المطلوب ٦: ' + alerts.join(' | '));
assert.strictEqual(stock(), 5, `الرصيد فضل ٥ — طلع ${stock()}`);

// تحكّم إيجابي: ٢+٣ = ٥ بالظبط بيمشي
alerts.length = 0;
await app.act(async () => {
  ok = ctx.addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-12',
    items: [
      { productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 },
      { productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }
    ], total: 500, notes: '' } as any);
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, true, `٢+٣ = ٥ لازم ينجح — طلع ${JSON.stringify(ok)} / ${alerts.join(' | ')}`);
assert.strictEqual(stock(), 0, 'والرصيد بقى صفر');
console.log('PASS e389: تجميع كمية المرتجع لكل صنف قبل فحص الرصيد');
