/**
 * E1013 (BigSim 2026-12-30): ملف مشترك فيه openingBalance على المندوب
 * (rep-02 ‏+1500 وrep-04 ‏-400) كان بيستورد على الهاتف ويتسقط من
 * الرصيد والكشف والمساعد بصمت — الهاتف ما كانش يعرف الحقل أصلًا.
 * موجب = مستحق للمندوب على المحل، سالب = مستحق للمحل عليه، وبيظهر
 * بندًا في كشف المساعد، وغير الرقمي يُرفض في الاستيراد بالاسم.
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const { repBalance } = await import('../../src/lib/repBalance');
const { understandAndExecute } = await import('../../src/lib/aiEngine');
const { validateImportData } = await import('../../src/db/importValidation');

const data: any = makeData({
  representatives: [
    { id: 'rep-02', name: 'مندوب 2', phone: '', openingBalance: 1500, createdAt: '2025-01-01T06:00:00.000Z' },
    { id: 'rep-04', name: 'مندوب 4', phone: '', openingBalance: -400, createdAt: '2025-01-01T06:00:00.000Z' },
    { id: 'rep-01', name: 'مندوب 1', phone: '', createdAt: '2025-01-01T06:00:00.000Z' }
  ],
  stockReceipts: [
    { id: 'r1', representativeId: 'rep-02', date: '2025-02-01', totalValue: 10000, paidAmount: 0,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 100, unitCost: 100 }] },
    { id: 'r2', representativeId: 'rep-04', date: '2025-02-01', totalValue: 10000, paidAmount: 0,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 100, unitCost: 100 }] }
  ],
  representativeReturns: [
    { id: 'rr1', representativeId: 'rep-02', date: '2025-03-01', totalValue: 500,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 100 }] }
  ],
  payments: [
    { id: 'pay1', representativeId: 'rep-02', date: '2025-03-02', amount: 2000 },
    { id: 'pay2', representativeId: 'rep-04', date: '2025-03-02', amount: 2000 }
  ],
  products: [{ id: 'p1', name: 'صنف', unit: 'عبوة', purchasePrice: 100, salePrice: 150, currentStock: 195, minStock: 0, createdAt: '2025-01-01T00:00:00.000Z' }]
});

assert.equal(repBalance(data, 'rep-02').balance, 1500 + 10000 - 500 - 2000, 'افتتاحي موجب داخل الرصيد');
assert.equal(repBalance(data, 'rep-02').openingBalance, 1500);
assert.equal(repBalance(data, 'rep-04').balance, -400 + 10000 - 2000, 'افتتاحي سالب داخل الرصيد');
assert.equal(repBalance(data, 'rep-01').balance, 0, 'بلا حقل = صفر كما كان');

const ai: any = understandAndExecute('رصيد مندوب 2', data);
assert.ok(JSON.stringify(ai).includes('رصيد افتتاحي'), 'المساعد يسمي البند الافتتاحي');
assert.ok(/9[,.٫]?000|٩/.test(JSON.stringify(ai)), 'المساعد يقول الرصيد شامل الافتتاحي: ' + JSON.stringify(ai));

const bad: any = JSON.parse(JSON.stringify(data));
bad.representatives[0].openingBalance = 'ألف';
const problems = validateImportData(bad);
assert.ok(problems.some((p: any) => p.path.includes('representatives[0].openingBalance')),
  'افتتاحي غير رقمي يُرفض بالاسم: ' + JSON.stringify(problems));

console.log('PASS E1013: رصيد مندوب افتتاحي موجب/سالب داخل الرصيد والمساعد · غير الرقمي مرفوض بالاسم');
