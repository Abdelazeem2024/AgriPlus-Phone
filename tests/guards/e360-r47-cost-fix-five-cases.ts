/**
 * E360 (r47 / D-22): تصحيح تكلفة الاستلام — خمس حالات + النمط الموسّع.
 * المحاكي على الكمبيوتر لقى العيب بيتراكم لما الحالة تتكرر. الحارس بيقيس الخمس
 * حالات بالأرقام دي بالظبط + النمط على مسار الهاتف.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { valueLayers } from '../../src/lib/stockValue';
const now = '2026-12-12T00:00:00.000Z';
const base = () => makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 0, salePrice: 200, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: {} });
const W = () => (globalThis as any).window;
W().alert = () => {}; W().confirm = () => true;
const storage = await import('../../src/db/storage');

const results: Record<string, any> = {};
async function run(label: string, steps: (ctx: any) => Promise<void>) {
  (globalThis as any).localStorage.setItem('agri-plus-data', JSON.stringify(base()));
  (storage as any).restoreMemoryCache?.(null);
  const app = await renderApp();
  await steps(app.ctx());
  const d = savedData() as any;
  const invMargin = (d.invoices || []).reduce((s: number, i: any) => s + (i.items || []).reduce((t: number, it: any) =>
    t + (Number(it.unitPrice) * Number(it.quantity) - Number(it.costAtSale ?? 0) * Number(it.quantity)), 0), 0);
  const retMargin = (d.returns || []).reduce((s: number, r: any) => s + (r.items || []).reduce((t: number, it: any) =>
    t + (Number(it.unitPrice) * Number(it.quantity) - Number(it.costAtSale ?? 0) * Number(it.quantity)), 0), 0);
  const layers = (d.inventoryLayers || []).map((l: any) => `${Number(l.quantity)}@${Number(l.unitCost)}`).sort().join(' · ');
  const out = { profit: Math.round((invMargin - retMargin) * 100) / 100, valuation: valueLayers(d.inventoryLayers).value, layers, data: d };
  results[label] = out;
  return out;
}
const receipt = (qty: number, cost: number) => ({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
  items: [{ productId: 'p1', productName: 'صنف', quantity: qty, unitCost: cost }], paidAmount: 0 }) as any;
const sale = (qty: number) => ({ customerId: 'c1', customerName: 'عميل', date: '2026-12-02', notes: '', discount: 0, paidNow: 0,
  items: [{ productId: 'p1', productName: 'صنف', quantity: qty, unitPrice: 200, total: 200 * qty }] }) as any;
const custReturn = (invId: string, qty: number, refund: number) => ({ invoiceId: invId, customerId: 'c1', customerName: 'عميل', date: '2026-12-03', notes: '',
  items: [{ productId: 'p1', productName: 'صنف', quantity: qty, unitPrice: 200 }], refundAmount: refund, refundMethod: refund ? 'cash' : 'none' }) as any;
const fixCost = (ctx: any, cost: number) => ctx.updateStockReceipt((savedData().stockReceipts[0] as any).id,
  { date: '2026-12-01', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: cost }] } as any);

await run('A', async ctx => {
  await ctx.addStockReceipt(receipt(5, 100));
  await ctx.addInvoice(sale(1));
  await ctx.addReturn(custReturn((savedData().invoices[0] as any).id, 1, 0));
  await fixCost(ctx, 120);
});
await run('C', async ctx => {
  await ctx.addStockReceipt(receipt(5, 100));
  await ctx.addInvoice(sale(1));
  // r53 (AGP-101ج): مسترد ٢٠٠ على فاتورة غير محصَّلة بقى مرفوض — بنحصّل الأول
  await ctx.addCollection({ customerId: 'c1', customerName: 'عميل', invoiceId: (savedData().invoices[0] as any).id, amount: 200, date: '2026-12-02' } as any);
  await ctx.addReturn(custReturn((savedData().invoices[0] as any).id, 1, 200));
  await fixCost(ctx, 120);
});
await run('D', async ctx => {
  await ctx.addStockReceipt(receipt(5, 100));
  await ctx.addInvoice(sale(2));
  const inv = (savedData().invoices[0] as any).id;
  await ctx.addReturn(custReturn(inv, 1, 0), { requestId: 'e360-d-ret-1' });
  await ctx.addReturn(custReturn(inv, 1, 0), { requestId: 'e360-d-ret-2' });
  await fixCost(ctx, 120);
});
await run('E', async ctx => {
  await ctx.addStockReceipt(receipt(5, 100));
  await ctx.addInvoice(sale(1));
  await ctx.addReturn(custReturn((savedData().invoices[0] as any).id, 1, 0));
  await fixCost(ctx, 120);
  await fixCost(ctx, 130);
});
await run('B', async ctx => {
  await ctx.addStockReceipt(receipt(5, 100));
  await fixCost(ctx, 120);
  await ctx.addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-05', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 200 }], totalValue: 120, costUnknownQty: 0 } as any);
});

await run('P1-rep-return-before-fix', async ctx => {
  await ctx.addStockReceipt(receipt(5, 100));
  await ctx.addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100 }], totalValue: 100, costUnknownQty: 0 } as any);
  await fixCost(ctx, 120);
  const d = savedData() as any;
  results.P1 = { totalValue: Number(d.representativeReturns?.[0]?.totalValue), valuation: valueLayers(d.inventoryLayers).value };
});
await run('P2-delete-return-after-fix', async ctx => {
  await ctx.addStockReceipt(receipt(5, 100));
  await ctx.addInvoice(sale(1));
  const inv = (savedData().invoices[0] as any).id;
  await ctx.addReturn(custReturn(inv, 1, 0));
  await fixCost(ctx, 120);
  // قرار المشرف (١٥ ديسمبر): `deleteReturn` على مرتجع **ساري** بقى بيرجع false
  // ومايغيّرش حالته. الإلغاء ليه زراره وسببه — الحارس بيقيس نفس الحاجة (تقييم
  // المخزون بعد عكس مرتجع اتسعّر تاني) من المسار الشرعي.
  ctx.cancelReturn((savedData().returns[0] as any).id, 'سبب اختبار P2');
  const d = savedData() as any;
  results.P2 = { valuation: valueLayers(d.inventoryLayers).value, stock: Number(d.products[0].currentStock) };
});
await run('P3-edit-invoice-then-return', async ctx => {
  await ctx.addStockReceipt(receipt(5, 100));
  await ctx.addInvoice(sale(2));
  const inv = (savedData().invoices[0] as any).id;
  await ctx.updateInvoice(inv, { items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 200, total: 400 }] } as any);
  await ctx.addReturn(custReturn(inv, 1, 0));
  await fixCost(ctx, 120);
  const d = savedData() as any;
  results.P3 = { valuation: valueLayers(d.inventoryLayers).value };
});
await run('P4-opening-then-fix', async ctx => {
  ctx.createOpeningDoc({ date: '2026-12-01', lines: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitCost: 90 }] } as any);
  await ctx.addStockReceipt(receipt(5, 100));
  await fixCost(ctx, 120);
  const d = savedData() as any;
  results.P4 = { valuation: valueLayers(d.inventoryLayers).value };
});

assert.strictEqual(results.A.profit, 0, `A: الربح 0 — طلع ${results.A.profit}`);
assert.strictEqual(results.A.valuation, 600, `A: التقييم 600 — طلع ${results.A.valuation}`);
assert.strictEqual(results.C.profit, 0, `C: الربح 0 — طلع ${results.C.profit}`);
assert.strictEqual(results.C.valuation, 600, `C: التقييم 600 — طلع ${results.C.valuation}`);
assert.strictEqual(results.D.profit, 0, `D: الربح 0 — طلع ${results.D.profit}`);
assert.strictEqual(results.D.valuation, 600, `D: التقييم 600 — طلع ${results.D.valuation}`);
assert.strictEqual(results.E.profit, 0, `E: الربح 0 — طلع ${results.E.profit}`);
assert.strictEqual(results.E.valuation, 650, `E: التقييم 650 — طلع ${results.E.valuation}`);
assert.strictEqual(results.B.valuation, 480, `B: التقييم 480 — طلع ${results.B.valuation}`);
assert.ok(results.B.layers.includes('4@120'), `B: الطبقات على 120 — طلعت ${results.B.layers}`);
assert.strictEqual(results.P1.totalValue, 120, `P1: مرتجع مندوب قبل التصحيح ياخد 120 — خد ${results.P1.totalValue}`);
assert.strictEqual(results.P1.valuation, 480, `P1: التقييم 480 — طلع ${results.P1.valuation}`);
assert.strictEqual(results.P2.valuation, 480, `P2: حذف مرتجع بعد التصحيح — ${results.P2.valuation}`);
assert.strictEqual(results.P2.stock, 4, `P2: المخزون 4 — طلع ${results.P2.stock}`);
assert.strictEqual(results.P3.valuation, 480, `P3: تعديل فاتورة ثم مرتجع — ${results.P3.valuation}`);
assert.strictEqual(results.P4.valuation, 600, `P4: جرد افتتاحي + استلام + تصحيح — ${results.P4.valuation}`);

console.log('PASS E360: خمس حالات تصحيح التكلفة + النمط الموسّع — الربح والتقييم والطبقات مطابقة');
