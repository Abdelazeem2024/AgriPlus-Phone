/**
 * E1009 (1.7.50، ملف sim-500 الخارجي): دفعة مندوب مربوطة بـstockReceiptId
 * وقسم أول مدة باسم openingInventoryDocs.
 * قبل الإصلاح: ترحيل paidAmount كان يولّد دفعة legacy مكررة (478604.27
 * مرتين في sim-500) وقسم أول مدة الخارجي يضيع بصمت.
 * الأرقام: استلام 1000 مدفوع 400 بدفعة stockReceiptId ⇒ رصيد 600 لا 200،
 * إعادة التطبيع لا تكرر، جزئي 250 من 400 ⇒ ترحيل 150 فقط، تعارض اسمين
 * مرفوض، أول مدة خارجي معتمد 10×30 تحت مندوب ⇒ دين 300 في رصيده.
 */
import assert from 'node:assert';
import { normalizeImportAliases, validateImportData } from '../../src/db/importValidation';
import { migrateLegacyReceiptPayments } from '../../src/lib/receiptPayments';
import { repBalance } from '../../src/lib/repBalance';

console.log('E1009 · 1.7.50 · أسماء استيراد خارجية بلا تكرار ولا ضياع');
const eq = (a: any, b: number, label: string) =>
  assert.ok(Math.abs(Number(a) - b) < 0.005, `${label}: طلع ${a} والمتوقع ${b}`);
const now = '2026-12-01T00:00:00.000Z';
const base: any = {
  customers: [], representatives: [{ id: 'rep1', name: 'مندوب', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 30, salePrice: 50, currentStock: 10, createdAt: now, updatedAt: now }],
  invoices: [], collections: [], returns: [], representativeReturns: [], expenses: [],
  stockMovements: [], inventoryLayers: [], auditLogs: [],
  stockReceipts: [{ id: 'rcp1', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-01',
    items: [{ productId: 'p1', quantity: 10, unitCost: 100 }], totalValue: 1000, paidAmount: 400, createdAt: now }],
  payments: [{ id: 'pay1', representativeId: 'rep1', representativeName: 'مندوب', amount: 400,
    stockReceiptId: 'rcp1', date: '2026-12-01', createdAt: now }]
};

// التوحيد + الترحيل: لا دفعة مكررة والرصيد 600
const norm = normalizeImportAliases(JSON.parse(JSON.stringify(base)));
assert.equal(norm.payments[0].receiptId, 'rcp1', 'stockReceiptId اتوحد لـreceiptId');
assert.equal(norm.payments[0].stockReceiptId, undefined, 'الاسم القديم اتشال بعد التوحيد');
const migrated = migrateLegacyReceiptPayments(norm);
assert.equal(migrated.payments.length, 1, 'مفيش دفعة legacy مكررة');
eq(repBalance(migrated, 'rep1').balance, 600, 'رصيد المندوب 1000-400');
const again = migrateLegacyReceiptPayments(normalizeImportAliases(JSON.parse(JSON.stringify(migrated))));
assert.equal(again.payments.length, 1, 'إعادة الاستيراد/التحميل لا تكرر');

// حتى بلا توحيد مسبق، الترحيل نفسه يرى الاسمين (دفاع في العمق)
const rawMigrated = migrateLegacyReceiptPayments(JSON.parse(JSON.stringify(base)));
assert.equal(rawMigrated.payments.length, 1, 'الترحيل يرى stockReceiptId مباشرة');

// جزئي: دفعة 250 مربوطة بالاسم الخارجي وpaidAmount=400 ⇒ الناقص 150 بس
const partial: any = JSON.parse(JSON.stringify(base));
partial.payments[0].amount = 250;
const partialMigrated = migrateLegacyReceiptPayments(normalizeImportAliases(partial));
assert.equal(partialMigrated.payments.length, 2, 'صف واحد للناقص');
eq(partialMigrated.payments.reduce((s: number, p: any) => s + p.amount, 0), 400, 'مجموع الدفعات = paidAmount');
eq(repBalance(partialMigrated, 'rep1').balance, 600, 'رصيد الجزئي');

// تعارض الاسمين في نفس الصف = رفض مسمّى
const conflict: any = JSON.parse(JSON.stringify(base));
conflict.payments[0].receiptId = 'rcp-other';
conflict.stockReceipts.push({ ...conflict.stockReceipts[0], id: 'rcp-other', paidAmount: 0 });
const problems = validateImportData(conflict);
assert.ok(problems.some(p => p.message.includes('استلامين مختلفين')), 'تعارض الربط مرفوض بالاسم: ' + JSON.stringify(problems));

// قسم أول المدة بالاسم الخارجي + تسوية منفصلة مربوطة: لا ضياع، دين 300
const opening: any = JSON.parse(JSON.stringify(base));
opening.stockReceipts = []; opening.payments = [];
opening.openingInventoryDocs = [{ id: 'op1', number: 'OP-1', date: '2026-12-01', status: 'approved',
  lines: [{ productId: 'p1', quantity: 10, unitCost: 30, representativeId: 'rep1', representativeName: 'مندوب' }],
  adjustments: [], createdAt: now }];
opening.openingInventoryAdjustments = [{ id: 'adj1', docId: 'op1', kind: 'stocktake', date: '2026-12-02', lines: [] }];
const openingNorm = normalizeImportAliases(opening);
assert.equal(openingNorm.openingInventoryDocs, undefined, 'القسم الخارجي اتستهلك');
assert.equal(openingNorm.openingStockDocs.length, 1, 'مستند أول المدة وصل الداخلي');
assert.equal(openingNorm.openingStockDocs[0].adjustments.length, 1, 'التسوية المنفصلة دخلت مستندها');
eq(repBalance(openingNorm, 'rep1').balance, 300, 'أول مدة تحت المندوب دين 10×30');
assert.equal(validateImportData(JSON.parse(JSON.stringify(opening))).length, 0, 'ملف أول مدة خارجي سليم يعدي التحقق');

// تسوية بلا مستند معروف = رفض مسمّى لا ضياع صامت
const orphanAdj: any = JSON.parse(JSON.stringify(opening));
orphanAdj.openingInventoryAdjustments[0].docId = 'nope';
assert.ok(validateImportData(orphanAdj).some(p => p.message.includes('تسوية أول مدة')),
  'تسوية يتيمة مرفوضة بالاسم');

console.log('PASS E1009: stockReceiptId لا يكرر الدفعة (600 لا 200) · جزئي يرحّل الناقص 150 · تعارض مرفوض · openingInventoryDocs يصل ودينه 300');
