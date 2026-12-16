/**
 * E197 (محدَّث في R38 بقرار المالك ١٤ ديسمبر): تعديل تكلفة استلام مدفوع بالكامل.
 *
 * التوقّع القديم: صف الدفعة يتقص مع الإجمالي (350 ⇒ 250) والفرق يتسجّل
 * `overpaidGap`. القرار الجديد: **صف الدفعة = الكاش الفعلي اللي المندوب دفعه
 * دايماً، بلا قص في أي فرع**، والفرق (`overpaidGap`) بيان على الاستلام ومش
 * بيتخصم في الرصيد. الرصيد نفسه ما اتغيّرش (٢٥٠ − ٣٥٠ = −١٠٠ زي
 * ٢٥٠ − ٢٥٠ − ١٠٠ = −١٠٠) — اللي اتغيّر إن الدفاتر بقت تقول الكاش الحقيقي.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 70, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
let receiptId = '';
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 70 }], paidAmount: 350 });
});
receiptId = savedData().stockReceipts[0].id;
let d = savedData();
assert.strictEqual(Number(d.stockReceipts[0].totalValue), 350, 'إجمالي الاستلام 350');
assert.strictEqual((d.payments || []).reduce((s: number, p: any) => s + Number(p.amount || 0), 0), 350, 'الدفعة 350');
await app.act(async () => {
  store.updateStockReceipt(receiptId, { representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 50 }], paidAmount: 350 } as any);
});
d = savedData();
assert.strictEqual(Number(d.stockReceipts[0].totalValue), 250, `إجمالي الاستلام بعد التعديل = 250، طلع ${d.stockReceipts[0].totalValue}`);
const paid = (d.payments || []).reduce((s: number, p: any) => s + Number(p.amount || 0), 0);
assert.strictEqual(paid, 350, `صف الدفعة = الكاش الفعلي 350 (بلا قص) — طلع ${paid}`);
assert.strictEqual(Number(d.stockReceipts[0].paidAmount), 350, `والمسدد على الاستلام = 350 — طلع ${d.stockReceipts[0].paidAmount}`);
assert.strictEqual(Number((d.stockReceipts[0] as any).overpaidGap), 100, `والزيادة 100 مسجَّلة بيان — طلع ${(d.stockReceipts[0] as any).overpaidGap}`);
const { repBalance } = await import('../../src/lib/repBalance');
assert.strictEqual(repBalance(d as any, 'r1').balance, -100, 'الرصيد = 250 − 350 = −100 (زي الأول بالظبط)');
console.log('PASS E197: تعديل التكلفة 70→50 ⇒ الاستلام 250، الدفعة 350 الكاش الفعلي، الزيادة 100 بيان، والرصيد −100');
