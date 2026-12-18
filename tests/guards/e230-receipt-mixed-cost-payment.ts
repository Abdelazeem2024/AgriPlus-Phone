/** E230 (NEW-04): استلام مختلط (تكلفة معروفة + غير معروفة) ودفعة أكبر من المعروف — مقبول ومعلَّم. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [
    { id: 'p1', name: 'صنف أ', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now },
    { id: 'p2', name: 'صنف ب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
let confirmAnswer = true;
(globalThis as any).window.confirm = () => confirmAnswer;
const app = await renderApp();
const store = app.ctx() as any;
let r: any;
await app.act(async () => {
  r = store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [
      { productId: 'p1', productName: 'صنف أ', quantity: 5, unitCost: 60 },
      { productId: 'p2', productName: 'صنف ب', quantity: 5 }
    ], paidAmount: 400 } as any);
});
assert.notStrictEqual(r, false, 'الاستلام المختلط بدفعة 400 لازم يعدّي');
const rec: any = savedData().stockReceipts[0];
assert.ok(rec, 'الاستلام اتحفظ');
assert.strictEqual(Number(rec.costUnknownQty), 5, `الجزء المجهول معلَّم بـ5 — طلع ${rec.costUnknownQty}`);
assert.strictEqual(rec.paymentAboveKnownTotal, true, 'والدفعة الأكبر من المعروف معلَّمة');
// وكل التكاليف معروفة ⇒ قبول موثّق بتأكيد (M-005)؛ رفض التأكيد يلغي
confirmAnswer = false;
let r2: any;
await app.act(async () => {
  r2 = store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 5, unitCost: 60 }], paidAmount: 400 } as any);
});
assert.strictEqual(r2, false, 'رفض التأكيد يلغي مدفوع 400 على إجمالي معروف 300');
confirmAnswer = true;
let r3: any;
await app.act(async () => {
  r3 = store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 5, unitCost: 60 }], paidAmount: 400 } as any);
});
assert.strictEqual(r3, true, 'بالتأكيد يمر موثّقًا');
assert.strictEqual(savedData().stockReceipts[1].overpaidGap, 100, 'الفرق 100 رصيد دائن');
console.log('PASS E230: استلام مختلط بدفعة 400 عدّى ومعلَّم (مجهول 5)، والمعروف كله قبول موثّق بتأكيد (M-005)');
