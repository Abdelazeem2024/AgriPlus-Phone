/** E231: تعديل الاستلام ما بيقصّش المدفوع بصامت — بيسيبه ويعلّم الفرق. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], paidAmount: 300 } as any);
});
const rec = savedData().stockReceipts[0];
await app.act(async () => {
  store.updateStockReceipt(rec.id, { representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitCost: 60 }], paidAmount: 300 } as any);
});
const after: any = savedData().stockReceipts[0];
// R38 (قرار المالك ١٤ ديسمبر): صف الدفعة = الكاش الفعلي 300، بلا قص.
// كان بيتقص للإجمالي الجديد (120) والفرق يتسجّل — والقص كان بيخلّي الدفاتر
// تقول إنه دفع أقل من اللي دفعه. الفرق لسه معلَّم (مش صامت) وبيان في الكشف.
assert.strictEqual(Number(after.paidAmount), 300, `المدفوع فضل الكاش الفعلي 300 — طلع ${after.paidAmount}`);
assert.strictEqual(Number(after.overpaidGap), 180, `الفرق 180 معلَّم — طلع ${after.overpaidGap}`);
assert.ok(/فرق/.test(String(after.overpaidNote || '')), 'وفيها ملاحظة بالفرق: ' + after.overpaidNote);
const audit = (savedData().auditLogs || []).find((a: any) => a.entity === 'stockReceipt' && /فرق دفع/.test(String(a.details || '')));
assert.ok(audit, 'وسطر تدقيق بالفرق');
const pay = (savedData().payments || []).find((p: any) => p.receiptId === rec.id);
assert.strictEqual(Number(pay.amount), 300, `الدفعة المرتبطة = 300 الكاش الفعلي — طلعت ${pay.amount}`);
const { repBalance } = await import('../../src/lib/repBalance');
assert.strictEqual(repBalance(savedData() as any, 'r1').balance, -180,
  `والرصيد = 120 − 300 = −180 (الزيادة بيان مش خصم) — طلع ${repBalance(savedData() as any, 'r1').balance}`);
console.log('PASS E231: تعديل الاستلام 300←120 ساب الدفعة 300 الكاش الفعلي وعلّم فرق 180 بيان (مش صامت)، والرصيد −180');
