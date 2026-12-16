/**
 * E409 (r52 / AGP-116): تعديل تكلفة استلام بيعيد تسعير مرتجع استهلك استلاماً تانياً.
 * المقاس على r51: استلام A ١٠@٦٠ + B ١٠@٧٠ · مرتجع مندوب ٥ استهلك طبقات A
 * (قيمته ٣٠٠) · تعديل B لـ٨٠ ⇒ المرتجع اتسعّر ٥@٨٠ = **٤٠٠**، مستلم−مرتجع
 * = ١٠٠٠ وقيمة الرف ١١٠٠.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 120, minStock: 0, currentStock: 0, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }]
})) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

// استلام A ١٠@٦٠ (١/١١) — أقدم، فمرتجع المندوب هياخد طبقاته
await app.act(async () => {
  ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-11-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] } as any);
  await new Promise(r => setTimeout(r, 30));
});
// استلام B ١٠@٧٠ (١/١٢)
await app.act(async () => {
  ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 70 }] } as any);
  await new Promise(r => setTimeout(r, 30));
});
const receiptB = (savedData()?.stockReceipts || [])[1];
// مرتجع ٥ — بياخد من طبقة A (الأقدم)
await app.act(async () => {
  ctx.addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 60, total: 300 }], totalValue: 300, notes: '' } as any);
  await new Promise(r => setTimeout(r, 30));
});
const before = (savedData()?.representativeReturns || [])[0];
assert.strictEqual(Number(before.totalValue), 300, 'قيمة المرتجع قبل التعديل ٣٠٠ (من طبقة A) — طلعت ' + before.totalValue);

// تعديل تكلفة B لـ٨٠
await app.act(async () => {
  ctx.updateStockReceipt(receiptB.id, { representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 80 }] } as any);
  await new Promise(r => setTimeout(r, 40));
});
const after = (savedData()?.representativeReturns || [])[0];
assert.strictEqual(Number(after.totalValue), 300,
  `قيمة المرتجع لازم تفضل ٣٠٠ (استهلك طبقات A) — طلعت ${after.totalValue}`);
assert.strictEqual(Number(after.items[0].unitPrice), 60,
  `وسعر وحدته ٦٠ مش ٨٠ — طلع ${after.items[0].unitPrice}`);

// قيمة الرف بعد التعديل: ٥@٦٠ (الباقي من A) + ١٠@٨٠ (B بعد التعديل) = ١١٠٠
const shelf = Math.round((savedData()?.inventoryLayers || []).reduce((s: number, l: any) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0) * 100) / 100;
assert.strictEqual(shelf, 1100, `وقيمة الرف ١١٠٠ — طلعت ${shelf}`);
console.log('PASS e409: تعديل تكلفة استلام ما بيعيد تسعير مرتجع استهلك استلاماً تانياً');
