/**
 * E172: إشارة «نفسه» لوحدها بترجع للكيان اللي في السياق —
 * من غير ما المستخدم يكرر الاسم.
 */
import assert from 'node:assert';
import { assistantTurn, emptyAssistantContext } from '../../src/lib/assistantContext';

const item = (name: string, qty: number, price: number, cost: number) => ({
  productId: 'p1', productName: name, quantity: qty, unitPrice: price, total: qty * price, costAtSale: cost
});
const inv = (id: string, customerId: string, customerName: string, date: string, total: number) => ({
  id, number: 'INV-' + id, customerId, customerName, items: [item('ملاثيون ٥٧', 1, total, 10)],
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

const base = assistantTurn('سيد حسن عليه كام؟', emptyAssistantContext(), data);
assert.ok(base.reply.understood, 'السؤال الأول مفهوم: ' + JSON.stringify(base.reply));
const t = assistantTurn('نفسه كام؟', base.context, data);
assert.ok(t.reply.understood, 'إشارة «نفسه» مفهومة من السياق: ' + JSON.stringify(t.reply));
assert.ok(t.reply.summary!.includes('سيد حسن'), 'رجعت لنفس العميل: ' + t.reply.summary);
assert.ok(t.reply.summary!.includes(money(90)), 'ورصيده 90.00: ' + t.reply.summary);

console.log(`PASS E172: «نفسه» رجعت لنفس الكيان من السياق — نفسه`);
