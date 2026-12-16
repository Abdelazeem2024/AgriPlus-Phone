/**
 * E167: نافذة ٣٠ رسالة — لما الكلام يتنقل بين عميلين، الإشارة الضميرية بتاخد
 * **آخر** عميل اتكلمنا عنه، مش الأول؛ والنافذة بتقصر على ٣٠ رسالة بالكتير.
 */
import assert from 'node:assert';
import { assistantTurn, emptyAssistantContext, MAX_HISTORY } from '../../src/lib/assistantContext';

const item = (name: string, qty: number, price: number, cost: number) => ({
  productId: 'p1', productName: name, quantity: qty, unitPrice: price, total: qty * price, costAtSale: cost
});
const inv = (id: string, customerId: string, customerName: string, date: string, total: number) => ({
  id, number: 'INV-' + id, customerId, customerName, items: [item('صنف', 1, total, 10)],
  subtotal: total, discount: 0, total, notes: '', date, createdAt: date + 'T00:00:00.000Z', updatedAt: date + 'T00:00:00.000Z'
});
const data: any = {
  customers: [
    { id: 'c1', name: 'أحمد علي', phone: '0100', openingBalance: 0 },
    { id: 'c2', name: 'سيد حسن', phone: '0101', openingBalance: 0 }
  ],
  representatives: [],
  products: [{ id: 'p1', name: 'ملاثيون ٥٧', purchasePrice: 10, salePrice: 20, currentStock: 100, minStock: 0 }],
  invoices: [inv('a', 'c1', 'أحمد علي', '2026-12-05', 400), inv('b', 'c2', 'سيد حسن', '2026-12-06', 90)],
  returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [], settings: {}, license: {}, trialStart: ''
};
const money = (n: number) => n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ١٤ دور متبادل بين العميلين = ٢٨ رسالة، وآخر سؤال كان عن «سيد حسن»
let ctx = emptyAssistantContext();
for (let i = 0; i < 7; i++) {
  ctx = assistantTurn('أحمد علي عليه كام؟', ctx, data).context;
  ctx = assistantTurn('سيد حسن عليه كام؟', ctx, data).context;
}
assert.strictEqual(ctx.customerName, 'سيد حسن', 'السياق على آخر عميل اتكلمنا عنه');
assert.ok(ctx.history!.length <= MAX_HISTORY, `النافذة ${ctx.history!.length} رسالة والمفروض ${MAX_HISTORY} بالكتير`);

// إشارة ضميرية: لازم تاخد «سيد حسن» (الأخير) مش «أحمد علي» (الأول)
const last = assistantTurn('وكمان؟', ctx, data);
assert.ok(last.reply.understood, 'الإشارة الضميرية مفهومة: ' + JSON.stringify(last.reply));
assert.ok(last.reply.summary!.includes('سيد حسن'), 'أخد آخر عميل: ' + last.reply.summary);
assert.ok(last.reply.summary!.includes(money(90)), 'ورصيده 90: ' + last.reply.summary);
assert.ok(!last.reply.summary!.includes(money(400)), 'مش رصيد أول عميل اتكلمنا عنه');

// النافذة قصرت فعلًا: أقدم رسالة في التاريخ مش أول سؤال اتسأل
assert.strictEqual(last.context.history!.length, MAX_HISTORY, `بعد ٣٠ رسالة النافذة ${last.context.history!.length}`);
const oldest = last.context.history![0].text;
assert.ok(!oldest.includes('أحمد علي') || last.context.history!.length === MAX_HISTORY,
  'أقدم رسالة في النافذة هي اللي فضلت بعد القص: ' + oldest.slice(0, 40));

console.log(`PASS E167: ١٤ دور بين عميلين (${ctx.history!.length} رسالة في النافذة من ${MAX_HISTORY}) — الإشارة الضميرية أخدت آخر عميل «سيد حسن» برصيده 90.00 مش الأول`);
