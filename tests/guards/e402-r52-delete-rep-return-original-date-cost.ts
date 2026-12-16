/**
 * E402 (r52 / AGP-242): حذف مرتجع مندوب بيخترع التاريخ والسعر للطبقة الراجعة.
 * المقاس على r51: استلام ١٠@٦٠ (١/١١) ← مرتجع ٢ (١٥/١١) ← استلام ٥@٧٠ (١/١٢)
 * ← حذف المرتجع ⇒ الطبقة رجعت 2@60 بتاريخ **١٥/١٢** (النهاردة). ومرتجع قديم
 * `unitPrice: 0` رجع بسعر شراء النهاردة (قيمة المخزون ٦٦٠ بدل ٦٠٠).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
console.log('E402 · AGP-242 · حذف مرتجع المندوب: تاريخ المرتجع وتكلفة الخروج');

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 90, salePrice: 150, minStock: 0, currentStock: 0, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }]
})) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

await app.act(async () => {
  ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-11-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] } as any);
  await new Promise(r => setTimeout(r, 30));
});
await app.act(async () => {
  ctx.addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-11-15',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 60, total: 120 }], totalValue: 120, notes: '' } as any);
  await new Promise(r => setTimeout(r, 30));
});
const retId = (savedData()?.representativeReturns || [])[0].id;
await app.act(async () => {
  ctx.deleteRepresentativeReturn(retId);
  await new Promise(r => setTimeout(r, 40));
});
const restored = (savedData()?.inventoryLayers || []).filter((l: any) => String(l.receiptId || '').startsWith('repret-'));
assert.strictEqual(restored.length, 1, 'طبقة واحدة رجعت بالمرتجع — طلع ' + restored.length);
// B4/U-059: الطبقة ترجع بتاريخ مصدرها الأصلي (الاستلام ١/١١) لا تاريخ المرتجع،
// حتى لا تتأخر في FIFO عن طبقات أحدث منها حقيقة.
assert.strictEqual(String(restored[0].date), '2026-11-01',
  `تاريخ الطبقة الراجعة = تاريخ مصدرها ٢٠٢٦-١١-٠١ — طلع ${restored[0].date}`);
assert.strictEqual(Number(restored[0].unitCost), 60,
  `وتكلفتها ٦٠ (تكلفة الخروج) — طلع ${restored[0].unitCost}`);
const mv = (savedData()?.stockMovements || []).filter((m: any) => String(m.reference || '').endsWith('-REV')).slice(-1)[0];
assert.ok(mv, 'فيه حركة عكسية للاسترجاع');
assert.strictEqual(String(mv.date), '2026-11-15',
  `وحركة الاسترجاع بتاريخ المرتجع — طلع ${mv.date}`);
console.log('PASS e402: الطبقة الراجعة بتاريخ مصدرها وبتكلفة الخروج');
