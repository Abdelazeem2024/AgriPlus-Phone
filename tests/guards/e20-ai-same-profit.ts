/**
 * E20: المساعد الذكي يقول نفس رقم صفحة الأرباح، أو «غير معروف».
 */
import assert from 'node:assert';
import { computeProfit } from '../../src/lib/profit';
import { understandAndExecute } from '../../src/lib/aiEngine';
import { unlockProfit } from '../../src/lib/profitGate';

const products = [{ id: 'p1', name: 'صنف', purchasePrice: 0 }] as any;
const invoice = (id: string, cost: number | null) => ({
  id, number: id, customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: cost }],
  subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-01', createdAt: '', updatedAt: ''
}) as any;
const data: any = {
  customers: [], representatives: [], products, invoices: [invoice('i1', 40)], collections: [], returns: [],
  stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [], stockMovements: [],
  settings: { profitPassword: 'pbkdf2$seed' }, license: {}, auditLogs: [], trialStart: ''
};
unlockProfit(); // U-15: بلا تعيين/فتح المساعد مقفول
const profit = computeProfit(data.invoices, [], products);
const answer = understandAndExecute('صافي الربح كل الفترات', data);
const stat = answer.stats?.find(s => s.label === 'صافي الربح')?.value as string;
// B4/M-089: الرقم بعملة الإعدادات
const expected = profit.netProfit.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ج.م';
assert.strictEqual(stat, expected, 'المساعد لازم يقول نفس رقم صفحة الأرباح');

data.invoices.push(invoice('i2', null));
const unknownAnswer = understandAndExecute('صافي الربح كل الفترات', data);
// R31 (قرار المالك ١٤ ديسمبر): النص بقى «غير معروف (المعروف X — ناقص N وحدة)».
// التوقع القديم كان «غير معروف» بالحرف؛ النية هي نفسها (الرقم مايتقدمش كأنه كامل)
// واتوسّعت عشان تقول الجزء المعروف والوحدات المجهولة — التغيير مذكور في تقرير r31.
const unknownValue = String(unknownAnswer.stats?.find(s => s.label === 'صافي الربح')?.value || '');
assert.ok(/^غير معروف(?!\s*[\d٠-٩])/.test(unknownValue), `المساعد بيقول «غير معروف» بلا رقم ملزوق بعدها — طلع «${unknownValue}»`);
assert.ok(/ناقص [1١] وحدة/.test(unknownValue), `وبيقول ناقص وحدة واحدة — طلع «${unknownValue}»`);
assert.ok(String(unknownAnswer.summary).includes('غير معروف'));
assert.ok(/ناقص [1١] وحدة/.test(String(unknownAnswer.summary)), 'والملخص كمان بيقول الوحدات المجهولة');
console.log('PASS E20: المساعد وصفحة الأرباح رقم واحد أو «غير معروف»');
