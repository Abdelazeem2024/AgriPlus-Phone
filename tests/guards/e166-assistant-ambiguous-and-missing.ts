/**
 * E166: اللبس ⇒ سؤال توضيح واحد (مش تخمين) · الرقم المش موجود ⇒ «مش متاح» مش صفر ·
 * تغيير الموضوع ما بيخلطش سياق قديم بموضوع جديد.
 */
import assert from 'node:assert';
import { assistantTurn, emptyAssistantContext } from '../../src/lib/assistantContext';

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
    { id: 'c2', name: 'أحمد محمد', phone: '0101', openingBalance: 0 }
  ],
  representatives: [],
  products: [{ id: 'p1', name: 'ملاثيون ٥٧', purchasePrice: 10, salePrice: 20, currentStock: 100, minStock: 0 }],
  invoices: [inv('a', 'c1', 'أحمد علي', '2026-12-05', 400), inv('b', 'c2', 'أحمد محمد', '2026-12-06', 70)],
  returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [], settings: {}, license: {}, trialStart: ''
};
const money = (n: number) => n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ١) لبس: اسم بيطابق عميلين ⇒ سؤال توضيح واحد، ومفيش رقم في الرد
const ctx0 = emptyAssistantContext();
const amb = assistantTurn('أحمد عليه كام؟', ctx0, data);
assert.strictEqual(amb.reply.understood, false, 'الاسم الجزئي مش إجابة');
assert.ok(amb.reply.needsClarification, 'فيه سؤال توضيح');
assert.ok(amb.reply.needsClarification!.includes('أحمد علي') && amb.reply.needsClarification!.includes('أحمد محمد'),
  'بيعرض الاتنين: ' + amb.reply.needsClarification);
assert.ok(!JSON.stringify(amb.reply).includes(money(400)), 'مافيش رصيد أول عميل في الرد');
assert.strictEqual(amb.context.pending?.options.length, 2, 'الخيارات محفوظة للتوضيح');
assert.strictEqual(amb.context.customerName, undefined, 'مفيش عميل متخزّن بالتخمين');

// ٢) المستخدم اختار واحد من المعروض ⇒ الرد لصاحب الاسم المختار بالظبط
const pick = assistantTurn('أحمد محمد', amb.context, data);
assert.ok(pick.reply.understood, 'الاختيار كمّل السؤال: ' + JSON.stringify(pick.reply));
assert.ok(pick.reply.summary!.includes('أحمد محمد'), 'الرد لصاحب الاسم المختار: ' + pick.reply.summary);
assert.ok(pick.reply.summary!.includes(money(70)), 'الرصيد 70: ' + pick.reply.summary);
assert.ok(!pick.reply.summary!.includes(money(400)), 'مش رصيد العميل التاني');
assert.strictEqual(pick.context.customerName, 'أحمد محمد');
assert.strictEqual(pick.context.pending, undefined, 'التوضيح اتقفل بعد ما اتحل');

// ٣) رقم مش موجود ⇒ «مش متاح» مش صفر
const missing = assistantTurn('كام رصيد صنف سمسسم؟', pick.context, data);
assert.strictEqual(missing.reply.understood, false, 'الصنف مش موجود فمفيش إجابة');
assert.ok(/مش متاح/.test(missing.reply.title + ' ' + (missing.reply.needsClarification || '')),
  'بيقول «مش متاح» صريح: ' + missing.reply.title + ' / ' + missing.reply.needsClarification);
assert.ok(!/summary/.test(JSON.stringify(missing.reply)) || !missing.reply.summary, 'مفيش ملخص بأرقام');
assert.ok(!JSON.stringify(missing.reply.stats || []).includes('"0"'), 'مفيش صفر كإجابة');

// ٤) تغيير موضوع كامل: من عميل لصنف ⇒ مايخلطش السياق القديم
const stock = assistantTurn('كام رصيد صنف ملاثيون ٥٧؟', pick.context, data);
assert.ok(stock.reply.understood, 'سؤال الصنف مفهوم: ' + JSON.stringify(stock.reply));
assert.ok(stock.reply.summary!.includes('ملاثيون'), 'الرد عن الصنف: ' + stock.reply.summary);
assert.ok(!stock.reply.summary!.includes('أحمد محمد'), 'مفيش خلط مع العميل القديم');
assert.strictEqual(stock.context.customerName, 'أحمد محمد', 'العميل القديم محفوظ في سياقه بس');
assert.strictEqual(stock.context.productName, 'ملاثيون ٥٧', 'الصنف الجديد بقى في السياق');

// ٥) وبعد تغيير الموضوع، إشارة «هو» بترجع للموضوع الحالي مش القديم
const pronoun = assistantTurn('وكمان؟', stock.context, data);
assert.ok(pronoun.reply.understood, '«وكمان؟» بعد تغيير الموضوع مفهومة: ' + JSON.stringify(pronoun.reply));
assert.ok(pronoun.reply.summary!.includes('ملاثيون'), 'رجعت للصنف (الموضوع الحالي) مش للعميل: ' + pronoun.reply.summary);

console.log(`PASS E166: اللبس ⇒ سؤال توضيح واحد (${amb.context.pending?.options.length} خيارات، صفر تخمين) · اختيار المستخدم كمّل على صاحبه · «${missing.reply.title}» بدل صفر · تغيير الموضوع ما خلطش السياق`);
