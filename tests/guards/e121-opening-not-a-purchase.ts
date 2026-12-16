/**
 * E121: بضاعة أول المدة مش فاتورة شراء.
 *
 * لو المستند اتسجّل كاستلام، رصيد المندوب هيتضخّم بمبلغ البضاعة اللي ملهاش
 * مورد أصلاً — والمحل هيظهر مدين لمندوب بفلوس مش عليه. الحارس بيقيس الرصيد
 * قبل وبعد الاعتماد وبيتأكد إنه ما اتحركش، وإن مفيش دفعة اتسجّلت.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});

const seeded = makeData({
  products: [product('p1', 'صنف 1')],
  representatives: [{ id: 'r1', name: 'مندوب 1', phone: '', company: 'شركة', region: '', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// استلام حقيقي 100 وحدة × 10 = 1000، ودفعة 500 → المندوب له 500
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب 1', date: '2026-01-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 100, unitCost: 10 }], paidAmount: 500
  } as any);
});

const repBalance = (d: any, repId: string) => {
  const received = d.stockReceipts.filter((s: any) => s.representativeId === repId)
    .reduce((s: number, r: any) => s + r.items.reduce((a: number, i: any) => a + (i.unitCost || 0) * i.quantity, 0), 0);
  const paid = d.payments.filter((p: any) => p.representativeId === repId).reduce((s: number, p: any) => s + p.amount, 0);
  const rets = (d.representativeReturns || []).filter((r: any) => r.representativeId === repId).reduce((s: number, r: any) => s + r.totalValue, 0);
  return received - paid - rets;
};

const before = savedData();
assert.strictEqual(repBalance(before, 'r1'), 500, `الرصيد قبل: 1000 مستلم − 500 مدفوع = 500، طلع ${repBalance(before, 'r1')}`);
const receiptsBefore = before.stockReceipts.length;
const paymentsBefore = before.payments.length;

// بضاعة أول المدة 20 وحدة × 15 = 300
let docId = '';
await app.act(async () => { docId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(docId, {
    lines: [{
      id: 'l1', productId: 'p1', productName: 'صنف 1', unit: 'عبوة', quantity: 20,
      unitCost: 15, costKnown: true, supplierCompany: '', representativeId: 'r1',
      representativeName: 'مندوب 1', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي'
    }]
  });
});
await app.act(async () => {
  assert.strictEqual(app.ctx().approveOpeningDoc(docId).ok, true, 'الاعتماد نجح');
});

const after = savedData();
assert.strictEqual(repBalance(after, 'r1'), 500,
  `رصيد المندوب لازم يفضل 500 — بضاعة أول المدة مش مديونية مورد. طلع ${repBalance(after, 'r1')}`);
assert.strictEqual(after.stockReceipts.length, receiptsBefore, 'ما اتسجّلش استلام جديد');
assert.strictEqual(after.payments.length, paymentsBefore, 'ما اتسجّلش دفعة جديدة');
assert.strictEqual(after.products.find((p: any) => p.id === 'p1').currentStock, 120,
  'المخزون زاد 20 (100 + 20) — الكمية بتدخل، المديونية لأ');

// كشف حساب المندوب: نفس الصفوف ونفس الرصيد
const repRows = (d: any) => {
  const rows: string[] = [];
  for (const s of d.stockReceipts.filter((x: any) => x.representativeId === 'r1')) rows.push(`استلام ${s.totalValue}`);
  for (const p of d.payments.filter((x: any) => x.representativeId === 'r1')) rows.push(`دفعة ${p.amount}`);
  return rows.join('|');
};
assert.strictEqual(repRows(after), repRows(before), 'كشف المندوب ما اتغيّرش');

// وسجل الاعتماد بيقول إنه مستند منفصل
const audit = after.auditLogs.find((a: any) => a.entity === 'openingStock' && a.action === 'approve');
assert.ok(audit, 'الاعتماد اتسجّل في السجل تحت openingStock مش stockReceipt');

await app.unmount();
console.log('PASS E121: بضاعة أول المدة بتدخل الكمية والمخزون من غير ما تعمل مديونية مورد أو حركة في رصيد المندوب');
