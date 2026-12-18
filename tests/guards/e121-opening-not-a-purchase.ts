/**
 * E121 (اتحدّث بقرار المالك ١٨ ديسمبر ٢٠٢٦، F-09): بضاعة أول المدة مش
 * استلام ومش بتتسجّل كفاتورة شراء (مفيش عدّ مزدوج)، لكن السطر المسجَّل
 * تحت مندوب شركة هو دين على المحل للمندوب/الشركة — المندوب مندوب
 * الشركة اللي المحل بيشتري منها، والبضاعة دي لسه ما اتسدّدتش.
 *
 * كان الحارس ده بيقيس العكس (الرصيد ما يتحركش) قبل قرار المالك؛
 * الدلالة الجديدة مقيسة هنا بالأرقام وبالتفصيل في e1002.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { repBalance, repOpeningRows } from '../../src/lib/repBalance';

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

// استلام حقيقي 100 وحدة × 10 = 1000، ودفعة 500 → المستحق للمندوب 500
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب 1', date: '2026-01-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 100, unitCost: 10 }], paidAmount: 500
  } as any);
});

const before = savedData();
assert.strictEqual(repBalance(before, 'r1').balance, 500, `الرصيد قبل: 1000 مستلم − 500 مدفوع = 500، طلع ${repBalance(before, 'r1').balance}`);
const receiptsBefore = before.stockReceipts.length;
const paymentsBefore = before.payments.length;

// بضاعة أول المدة تحت المندوب 20 وحدة × 15 = 300 دين على المحل له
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
assert.strictEqual(repBalance(after, 'r1').openingValue, 300, 'أول مدة تحت المندوب = 300 دين');
assert.strictEqual(repBalance(after, 'r1').balance, 800,
  `المستحق للمندوب = 500 استلام + 300 أول مدة = 800. طلع ${repBalance(after, 'r1').balance}`);
assert.strictEqual(after.stockReceipts.length, receiptsBefore, 'ما اتسجّلش استلام جديد — مفيش عدّ مزدوج');
assert.strictEqual(after.payments.length, paymentsBefore, 'ما اتسجّلتش دفعة جديدة');
assert.strictEqual(after.products.find((p: any) => p.id === 'p1').currentStock, 120,
  'المخزون زاد 20 (100 + 20)');

// كشف المندوب: سطر أول مدة دائن 300 من نفس مصدر الرصيد
const rows = repOpeningRows(after, { id: 'r1', name: 'مندوب 1' });
assert.strictEqual(rows.length, 1, 'سطر أول مدة واحد في الكشف');
assert.strictEqual(rows[0].value, 300, 'قيمة سطر الكشف 300');

// وسجل الاعتماد بيقول إنه مستند منفصل
const audit = after.auditLogs.find((a: any) => a.entity === 'openingStock' && a.action === 'approve');
assert.ok(audit, 'الاعتماد اتسجّل في السجل تحت openingStock مش stockReceipt');

await app.unmount();
console.log('PASS E121: أول مدة تحت المندوب دين على المحل له (500+300=800) من غير استلام مزدوج');
