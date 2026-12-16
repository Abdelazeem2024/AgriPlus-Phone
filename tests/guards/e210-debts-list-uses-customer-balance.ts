/** E210: قايمة المديونيات بتستخدم customerBalance نفسها — مفيش معادلة مكررة. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { customerBalance } from '../../src/lib/statement';
const src = readFileSync(new URL('../../src/lib/aiEngine.ts', import.meta.url), 'utf8');
const block = src.slice(src.indexOf("case 'customers_with_debt'"), src.indexOf("case 'low_stock'"));
assert.ok(/customerBalance\(/.test(block), 'قايمة المديونيات لازم تنادي customerBalance');
assert.ok(!/opening\s*\+\s*inv\s*-\s*col/.test(block), 'ممنوع معادلة رصيد مكررة جوه القايمة');
// سلوك: نفس الرقم اللي الكشف بيحسبه
const now = '2026-12-14T00:00:00.000Z';
const data: any = {
  customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now, updatedAt: now }],
  invoices: [{ id: 'i1', customerId: 'c1', total: 1000, items: [], date: '2026-12-01', number: 'A1' }],
  collections: [], payments: [], representativeReturns: [], stockReceipts: [],
  returns: [{ id: 'r1', customerId: 'c1', invoiceId: 'i1', total: 200, refundAmount: 100, items: [], date: '2026-12-02', createdAt: now }]
};
const bal = customerBalance('c1', data);
assert.strictEqual(bal, 900, `الرصيد = 1000 − 200 + 100 مسترد = 900 — طلع ${bal}`);
console.log('PASS E210: قايمة المديونيات بتقرا customerBalance (900) ومفيش معادلة مكررة');
