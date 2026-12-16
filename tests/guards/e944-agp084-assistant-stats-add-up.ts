/**
 * E944 (AGP-084 / P-032 / U-034): إحصاءات المساعد ما بتجمعش على الرصيد المعروض.
 *
 * المقاس على r59d:
 *  (١) عميل: فاتورة ١٠٠ + مرتجع ١٠٠ بمسترد ١٠٠ **اتلغى** والعميل ما خدش الكاش ⇒
 *      الرصيد ٢٠٠، والبنود المعروضة تجمع ١٠٠ (بند «كاش مرتجع ملغي» غايب).
 *  (٢) مندوب: مستلم ١٠٠٠ ومدفوع ٣٠٠ ورصيد ٥٠٠ (مرتجع ٢٠٠) ⇒ ١٠٠٠−٣٠٠ = ٧٠٠ ≠ ٥٠٠
 *      لأن بند المرتجعات مش معروض.
 *
 * القاعدة: البنود المعروضة لازم تجمع على الرصيد المعروض.
 */
import assert from 'node:assert';
import { customerLedger } from '../../src/lib/statement';
import { repBalance } from '../../src/lib/repBalance';
import { understandAndExecute } from '../../src/lib/aiEngine';

const now = '2026-12-15T00:00:00.000Z';
const customer = { id: 'c1', name: 'عميل', openingBalance: 0 };

const data: any = {
  customers: [customer],
  invoices: [{
    id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
    subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, createdAt: now, updatedAt: now
  }],
  returns: [{
    id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
    total: 100, refundAmount: 100, cashRefundOutstanding: 100, cancelledAt: '2026-12-06T00:00:00.000Z', notes: '', createdAt: now, updatedAt: now
  }],
  collections: [], payments: [], representatives: [], stockReceipts: [], representativeReturns: []
};

const led = customerLedger(customer as any, data);
assert.ok(Math.abs(led.cancelOutstanding) > 0.005,
  `فيه بند «كاش مرتجع ملغي مستحق» = ١٠٠ — طلع ${led.cancelOutstanding}`);
// البنود لازم تجمع على الرصيد: افتتاحي + فواتير − خصومات − مدفوع − مرتجعات + مسترد + ملغي
const rowsSum = led.opening + led.invoices - led.discounts - led.legacyPaid - led.collections
  - led.returns + led.refunds + led.cancelOutstanding;
assert.strictEqual(Math.round(rowsSum * 100) / 100, Math.round(led.balance * 100) / 100,
  `مجموع البنود = الرصيد — ${rowsSum} مقابل ${led.balance}`);

// ── مندوب: مرتجع ٢٠٠ لازم يبقى بندًا ظاهرًا ──
const repData: any = {
  customers: [], invoices: [], returns: [], collections: [], products: [], inventoryLayers: [],
  representatives: [{ id: 'r1', name: 'مندوب' }],
  stockReceipts: [{ id: 's1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 100 }], total: 1000, totalValue: 1000,
    paidAmount: 300, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now }],
  representativeReturns: [{ id: 'rr1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-03',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100 }], totalValue: 200, notes: '', createdAt: now, updatedAt: now }],
  payments: [{ id: 'p1pay', representativeId: 'r1', date: '2026-12-04', amount: 300 }]
};
const bal = repBalance(repData, 'r1');
assert.strictEqual(Math.round(bal.receivedValue * 100) / 100, 1000, `مستلم ١٠٠٠ — ${bal.receivedValue}`);
assert.strictEqual(Math.round((bal as any).returnedValue * 100) / 100, 200, `مرتجع ٢٠٠ — ${(bal as any).returnedValue}`);
assert.strictEqual(Math.round(bal.paid * 100) / 100, 300, `مدفوع ٣٠٠ — ${bal.paid}`);
const repSum = bal.receivedValue - (bal as any).returnedValue - bal.paid;
assert.strictEqual(Math.round(repSum * 100) / 100, Math.round(bal.balance * 100) / 100,
  `مستلم − مرتجع − مدفوع = الرصيد — ${repSum} مقابل ${bal.balance}`);

// ── تحكّم إيجابي: عميل نظيف (فاتورة بس) ⇒ البنود تجمع على الرصيد ──
const cleanData: any = { ...data, returns: [] };
const led2 = customerLedger(customer as any, cleanData);
assert.strictEqual(led2.cancelOutstanding, 0, 'بلا مرتجع ملغي ⇒ صفر');
assert.strictEqual(Math.round((led2.opening + led2.invoices - led2.returns) * 100) / 100, Math.round(led2.balance * 100) / 100,
  'التحكّم: البنود تجمع على الرصيد');

// ── سطح المساعد نفسه: البنود المعروضة لازم تجمع على الرصيد ──
const askCustomer: any = understandAndExecute('كشف حساب العميل عميل', data as any);
const custStats: any[] = (askCustomer && askCustomer.stats) || [];
assert.ok(custStats.length > 0, `المساعد رد بإحصاءات — الرد: ${JSON.stringify(askCustomer).slice(0, 120)}`);
const labels = custStats.map(s => String(s.label));
assert.ok(labels.some(l => /كاش مرتجع ملغي/.test(l)),
  `بند «كاش مرتجع ملغي مستحق» لازم يظهر في الإحصاءات — الظاهر: ${labels.join(' | ')}`);

const askRep: any = understandAndExecute('كشف حساب المندوب مندوب', repData as any);
const repStats: any[] = (askRep && askRep.stats) || [];
assert.ok(repStats.length > 0, `المساعد رد بإحصاءات للمندوب — ${JSON.stringify(askRep).slice(0, 120)}`);
const repLabels = repStats.map(s => String(s.label));
assert.ok(repLabels.some(l => /مرتجعات البضاعة/.test(l)),
  `بند «مرتجعات البضاعة» لازم يظهر في إحصاءات المندوب — الظاهر: ${repLabels.join(' | ')}`);

console.log('PASS E944: بنود إحصاءات المساعد تجمع على الرصيد (كاش مرتجع ملغي + مرتجع المندوب)');
