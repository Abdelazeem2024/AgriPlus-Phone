/**
 * E174: تغيير الفترة لـ«الأسبوع ده» في متابعة — الفترة تتغيّر لوحدها، من غير تكرار السؤال.
 */
import assert from 'node:assert';
import { unlockProfit } from '../../src/lib/profitGate';
unlockProfit(); // U-15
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
  stockMovements: [], auditLogs: [], settings: { profitPassword: 'pbkdf2$seed' }, license: {}, trialStart: ''
};
const money = (n: number) => n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const t1 = assistantTurn('كام صافي الربح الشهر ده؟', emptyAssistantContext(), data);
assert.ok(t1.reply.understood, 'السؤال الأول مفهوم: ' + JSON.stringify(t1.reply));
const t2 = assistantTurn('وطب الأسبوع ده؟', t1.context, data);
assert.ok(t2.reply.understood, 'المتابعة بفترة الأسبوع مفهومة: ' + JSON.stringify(t2.reply));
assert.ok(/أسبوع/.test(t2.reply.title + ' ' + (t2.reply.summary || '')), 'الرد بيتكلم عن الأسبوع: ' + t2.reply.title + ' / ' + t2.reply.summary);
assert.strictEqual(t2.reply.intent, 'profit_summary', 'نوع السؤال فضل زي ما هو');

console.log(`PASS E174: «وطب الأسبوع ده؟» غيّر الفترة بس — ${t2.reply.title}`);
