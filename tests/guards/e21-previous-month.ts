/**
 * E21: «الشهر اللي فات» لازم يرجّع الشهر السابق كامل، مش الشهر الحالي.
 */
import assert from 'node:assert';
import { understandAndExecute } from '../../src/lib/aiEngine';
import { lockProfit, unlockProfit, profitGateLocked, PROFIT_LOCKED_LABEL } from '../../src/lib/profitGate';
import { localDateString } from './lib/localDay';

const today = new Date();
const prevFrom = new Date(today.getFullYear(), today.getMonth() - 1, 1);
const prevTo = new Date(today.getFullYear(), today.getMonth(), 0);
const d = (x: Date) => localDateString(x); // محلي: UTC كان بينقل أول الشهر للشهر اللي فات
const prevDay = d(new Date(prevFrom.getFullYear(), prevFrom.getMonth(), 5));
const thisDay = d(new Date(today.getFullYear(), today.getMonth(), Math.min(today.getDate(), 2)));

const inv = (id: string, total: number, date: string) => ({
  id, number: 'INV-' + id, customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: total, total, costAtSale: 10 }],
  subtotal: total, discount: 0, total, notes: '', date, createdAt: date + 'T00:00:00.000Z', updatedAt: date + 'T00:00:00.000Z'
});
const data: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', openingBalance: 0 }],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 10, salePrice: 20, currentStock: 100, minStock: 0 }],
  invoices: [inv('a', 500, prevDay), inv('b', 900, thisDay)],
  returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [],
  settings: { profitPassword: 'pbkdf2$seed$hash', profitRecoveryHash: 'pbkdf2$seed' },
  license: {}, trialStart: ''
};

const money = (n: number) => n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const sales = understandAndExecute('مبيعات الشهر اللي فات', data);
assert.strictEqual(sales.understood, true, 'السؤال اتفهم');
assert.ok(sales.title.includes('الشهر اللي فات'), 'العنوان بيقول الشهر اللي فات: ' + sales.title);
assert.ok(!sales.title.includes('هذا الشهر'), 'العنوان مش بيقول هذا الشهر');
assert.ok(sales.summary!.includes(money(500)), 'الرقم بتاع الشهر اللي فات: ' + sales.summary);
assert.ok(!sales.summary!.includes(money(900)), 'رقم الشهر الحالي مش داخل في الإجابة');

// U-15: مقفول الأول — المساعد ما يقولش رقم ربح قبل الفتح
lockProfit();
assert.strictEqual(profitGateLocked(data.settings), true, 'U-15: بوابة الأرباح مقفولة قبل الفتح');
const lockedProfit = understandAndExecute('ربح الشهر الماضي', data);
assert.ok(String(lockedProfit.summary).includes(PROFIT_LOCKED_LABEL),
  'U-15: الرد المقفول بيقول مقفول: ' + lockedProfit.summary);
assert.ok(!String(lockedProfit.summary).includes(money(500 - 10)),
  'U-15: رقم الربح مش في الرد المقفول');
unlockProfit();
const profit = understandAndExecute('ربح الشهر الماضي', data);
assert.ok(profit.title.includes('الشهر اللي فات'), 'صيغة «الشهر الماضي» كذلك: ' + profit.title);
assert.ok(profit.summary!.includes(money(500 - 10)), 'ربح الشهر اللي فات من مبيعاته هو: ' + profit.summary);

const year = understandAndExecute('مبيعات السنة اللي فاتت', data);
assert.ok(year.title.includes('السنة اللي فاتت'), 'السنة اللي فاتت كمان: ' + year.title);
assert.strictEqual(year.understood, true);
console.log('PASS E21: الشهر اللي فات شهر كامل، والسنة اللي فاتت سنة كاملة');
