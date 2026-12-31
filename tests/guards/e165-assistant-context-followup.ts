/**
 * E165: سياق المحادثة — المتابعة بتغيّر الفترة بس، من غير ما المستخدم يكرر الاسم،
 * ونافذة الذاكرة ٣٠ رسالة (مش أكتر) وفي الذاكرة بس.
 */
import assert from 'node:assert';
import { unlockProfit } from '../../src/lib/profitGate';
unlockProfit(); // U-15
import { assistantTurn, emptyAssistantContext, MAX_HISTORY } from '../../src/lib/assistantContext';
import { computeProfit } from '../../src/lib/profit';
import { localDateString } from './lib/localDay';

const item = (name: string, qty: number, price: number, cost: number) => ({
  productId: 'p1', productName: name, quantity: qty, unitPrice: price, total: qty * price, costAtSale: cost
});
const inv = (id: string, customerId: string, customerName: string, date: string, total: number, cost: number) => ({
  id, number: 'INV-' + id, customerId, customerName, items: [item('صنف', 1, total, cost)],
  subtotal: total, discount: 0, total, notes: '', date, createdAt: date + 'T00:00:00.000Z', updatedAt: date + 'T00:00:00.000Z'
});
const _now = new Date();
const thisMonthDay = localDateString(new Date(_now.getFullYear(), _now.getMonth(), 1));
const lastMonthDay = localDateString(new Date(_now.getFullYear(), _now.getMonth() - 1, 1));
const thisMonthEnd = localDateString(new Date(_now.getFullYear(), _now.getMonth() + 1, 0));
const lastMonthEnd = localDateString(new Date(_now.getFullYear(), _now.getMonth(), 0));
const data: any = {
  customers: [
    { id: 'c1', name: 'أحمد علي', phone: '0100', openingBalance: 0 },
    { id: 'c2', name: 'أحمد محمد', phone: '0101', openingBalance: 0 }
  ],
  representatives: [],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 10, salePrice: 20, currentStock: 100, minStock: 0 }],
  // الشهر ده: 400 تكلفتها 100 ⇒ ربح 300 · الشهر اللي فات: 200 تكلفتها 150 ⇒ ربح 50
  // نسبي للشهر الحالي دائماً: الثابت (ديسمبر 2026) انفجر أول يناير 2027.
  invoices: [
    inv('d1', 'c1', 'أحمد علي', thisMonthDay, 400, 100),
    inv('d2', 'c2', 'أحمد محمد', lastMonthDay, 200, 150)
  ],
  returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [], settings: { profitPassword: 'pbkdf2$seed' }, license: {}, trialStart: ''
};
const money = (n: number) => n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const profitOf = (from: string, to: string) => {
  const invoices = data.invoices.filter((i: any) => i.date >= from && i.date <= to);
  return computeProfit(invoices, [], data.products).netProfit;
};

// ١) سؤال عن فترة، وبعده سؤال بيغيّر الفترة بس
let ctx = emptyAssistantContext();
const t1 = assistantTurn('كام صافي الربح الشهر ده؟', ctx, data);
assert.ok(t1.reply.understood, 'السؤال الأول مفهوم: ' + JSON.stringify(t1.reply));
assert.ok(t1.reply.summary!.includes(money(profitOf(thisMonthDay, thisMonthEnd))), 'رقم الشهر ده من نفس دالة شاشة الأرباح: ' + t1.reply.summary);

const t2 = assistantTurn('وطب الشهر اللي فات؟', t1.context, data);
assert.ok(t2.reply.understood, 'المتابعة مفهومة من غير تكرار كلمة «ربح»: ' + JSON.stringify(t2.reply));
const lastMonth = profitOf(lastMonthDay, lastMonthEnd);
assert.ok(t2.reply.summary!.includes(money(lastMonth)), 'رقم الشهر اللي فات = دالة الشاشة (' + money(lastMonth) + '): ' + t2.reply.summary);
assert.ok(!t2.reply.summary!.includes(money(profitOf(thisMonthDay, thisMonthEnd))), 'مش بيرجع لرقم الشهر ده');
assert.strictEqual(t2.reply.intent, 'profit_summary', 'نوع السؤال فضل زي ما هو');

// ٢) خمس رسائل عن نفس العميل، وآخرها إشارة ضميرية
ctx = emptyAssistantContext();
const a1 = assistantTurn('أحمد علي عليه كام؟', ctx, data);
assert.ok(a1.reply.understood, 'العميل اتحدد بوضوح: ' + JSON.stringify(a1.reply));
assert.strictEqual(a1.context.customerName, 'أحمد علي');
const a2 = assistantTurn('وكمان؟', a1.context, data);
assert.ok(a2.reply.understood, '«وكمان؟» بتفهم من السياق: ' + JSON.stringify(a2.reply));
assert.strictEqual(a2.context.customerName, 'أحمد علي', 'فضل نفس العميل');
assert.ok(a2.reply.summary!.includes('أحمد علي'), 'الرد بيسمّي نفس العميل: ' + a2.reply.summary);

// ٣) الإشارة لعميل تاني بتغيّر السياق (الأخير مش الأول)
const a3 = assistantTurn('أحمد محمد عليه كام؟', a2.context, data);
assert.strictEqual(a3.context.customerName, 'أحمد محمد', 'السياق اتحوّل لآخر عميل اتكلمنا عنه');

// ٤) النافذة: ٣٠ رسالة بالكتير، وفي الذاكرة بس (مفيش ملف)
let c = emptyAssistantContext();
for (let i = 0; i < 25; i++) c = assistantTurn('أحمد علي عليه كام؟', c, data).context;
assert.strictEqual(c.history!.length, MAX_HISTORY, `النافذة ${c.history!.length} رسالة والمفروض ${MAX_HISTORY}`);
assert.ok(c.history!.length === 30, 'الحد ٣٠ رسالة بالظبط');
const lastMsgs = c.history!.slice(-2);
assert.strictEqual(lastMsgs[0].role, 'user');
assert.strictEqual(lastMsgs[1].role, 'assistant');

console.log(`PASS E165: السياق بيمسك آخر عميل وفترة (٣٠ رسالة بالكتير، ${c.history!.length} في النافذة)، والمتابعة «وطب الشهر اللي فات؟» بتغيّر الفترة بس — الرقم ${money(lastMonth)} من نفس دالة شاشة الأرباح`);
