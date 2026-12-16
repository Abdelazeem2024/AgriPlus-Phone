/**
 * E169: نافذة ٣٠ — الرسالة رقم ٣١ بتشيل **أقدم** رسالة بالحرف، مش أي رسالة تانية.
 *
 * ليه الحارس ده اتكتب تاني (المراجع المستقل كسره):
 * النسخة الأولى كانت بتسأل نفس السؤال بنفس النص ١٥ مرة، وبعدين بتقارن
 * `history[0].text` بـ`history[2].text` — والاتنين نص واحد، فالمقارنة كانت
 * بتنجح على أي ترتيب. المراجع خلّى الإخلاء يحتفظ بأول سؤال وجواب ويحذف
 * السؤال والجواب اللي بعدهم (بدل الأقدم) والحارس فضل **أخضر**.
 *
 * الإصلاح هنا:
 * ١) كل دور في البذرة نصه مختلف: عميل مختلف (١٦ عميل) + رقم السؤال. والرد
 *    بيختلف معاه (اسم العميل + مبلغه)، فمفيش رسالة — سؤال ولا رد — بتتكرر.
 *    يعني نص أي رسالة بيقول بالظبط هي مين، والإخلاء الغلط بيبان بالنص.
 * ٢) الحارس بيقارن **النافذة كلها** (الدور والنص، بالترتيب) بالمتوقع:
 *    أقدم زوج لازم يكون هو اللي اتشال، واللي بعده بقى أول النافذة، والجديد
 *    في الآخر — مش بس إن الطول ٣٠.
 * ٣) وبيتحقق عند الحد بالظبط: ٢٩ + رسالة واحدة = ٣١ ⇒ رسالة واحدة بس تتشال
 *    من الأول — يعني الحذف رسالة برسالة من أول النافذة، مش زوج أزواج ولا قص
 *    من مكان تاني.
 */
import assert from 'node:assert';
import { assistantTurn, emptyAssistantContext, MAX_HISTORY, type AssistantMessage } from '../../src/lib/assistantContext';

const names = [
  'أحمد علي', 'سيد حسن', 'محمد إبراهيم', 'حسن عبد الله', 'كريم يوسف', 'علي زين',
  'خالد سعيد', 'طارق فؤاد', 'يوسف أمين', 'إبراهيم رشاد', 'عمرو صلاح', 'هشام نبيل',
  'رامي عادل', 'سامح فتحي', 'وليد مجدي', 'أيمن شعبان'
];
const customers = names.map((n, i) => ({ id: 'c' + (i + 1), name: n, phone: '0100000000' + i, openingBalance: 0 }));
const invoices = names.map((n, i) => ({
  id: 'i' + (i + 1), number: 'INV-' + (i + 1), customerId: 'c' + (i + 1), customerName: n,
  items: [{ productId: 'p1', productName: 'ملاثيون ٥٧', quantity: 1, unitPrice: 100 + i * 10, total: 100 + i * 10, costAtSale: 10 }],
  subtotal: 100 + i * 10, discount: 0, total: 100 + i * 10, notes: '', date: '2026-12-05',
  createdAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z'
}));
const data: any = {
  customers, representatives: [],
  products: [{ id: 'p1', name: 'ملاثيون ٥٧', purchasePrice: 10, salePrice: 20, currentStock: 100, minStock: 0 }],
  invoices, returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [],
  payments: [], stockMovements: [], auditLogs: [], settings: {}, license: {}, trialStart: ''
};

/** سؤال كل دور: عميل مختلف + رقم — وكل عميل مديونيته مختلفة، فالرد مختلف كمان */
const question = (i: number): string => `${names[i]} عليه كام؟ — سؤال ${i + 1}`;

const pairOf = (msgs: AssistantMessage[], from: number): AssistantMessage[] => msgs.slice(from, from + 2);

/** يقارن النافذة كلها بالمتوقع، وبيرجّع أول اختلاف بلغة مفهومة */
function sameWindow(actual: AssistantMessage[], expected: AssistantMessage[], what: string) {
  assert.strictEqual(actual.length, expected.length, `${what}: الطول ${actual.length} والمفروض ${expected.length}`);
  for (let i = 0; i < expected.length; i++) {
    assert.strictEqual(actual[i].role, expected[i].role, `${what}: الدور رقم ${i} غلط`);
    assert.strictEqual(actual[i].text, expected[i].text,
      `${what}: الرسالة رقم ${i} غلط — طلع "${actual[i].text}" والمفروض "${expected[i].text}"`);
  }
}

// ═══ ١) ١٥ دور = ٣٠ رسالة بالظبط، وكل رسالة نصها مميّز ═══
let ctx = emptyAssistantContext();
for (let i = 0; i < 15; i++) {
  const turn = assistantTurn(question(i), ctx, data);
  assert.ok(turn.reply.understood, `الدور ${i + 1} لازم يكون مفهوم: ${JSON.stringify(turn.reply)}`);
  ctx = turn.context;
}
const full = [...ctx.history!];
assert.strictEqual(full.length, MAX_HISTORY, `٣٠ رسالة بالظبط بعد ١٥ دور، طلع ${full.length}`);
for (const role of ['user', 'assistant'] as const) {
  const texts = full.filter(m => m.role === role).map(m => m.text);
  assert.strictEqual(new Set(texts).size, 15,
    `رسائل ${role} في البذرة لازم تكون ١٥ نص مختلف — طلع ${new Set(texts).size}؛ النص المكرر بيخلي الحارس أعمى عن مين اتشال`);
}

// ═══ ٢) الدور الـ١٦ ⇒ ٣٢ رسالة ⇒ أقدم **زوج** بيتشال، والباقي بالترتيب ═══
const nextTurn = assistantTurn(question(15), ctx, data);
const after = nextTurn.context.history!;
sameWindow(after, [
  ...full.slice(2),
  { role: 'user', text: question(15).trim() },
  { role: 'assistant', text: after[after.length - 1].text }
], 'بعد الدور ١٦ (٣٢ رسالة)');

// الأقدم بالحرف: أول سؤال وأول رد مش موجودين خلاص — بالنص، مش بالموقع
for (const gone of pairOf(full, 0)) {
  assert.ok(!after.some(m => m.role === gone.role && m.text === gone.text),
    `أقدم ${gone.role === 'user' ? 'سؤال' : 'رد'} لازم يكون اتشال: "${gone.text}" لسه في النافذة`);
}
// واللي بعدهم بقى أول النافذة
assert.strictEqual(after[0].role, 'user', 'أول النافذة لازم يكون سؤال مستخدم (مش رد نصف دور)');
assert.strictEqual(after[0].text, full[2].text, 'أول النافذة لازم يكون السؤال اللي كان التالت قبل الإخلاء');
assert.strictEqual(after[1].text, full[3].text, 'تاني النافذة لازم يكون الرد اللي كان الرابع قبل الإخلاء');
// والجديد في الآخر
assert.strictEqual(after[after.length - 2].text, question(15).trim(), 'آخر سؤال في النافذة هو أحدث سؤال');
assert.ok(after[after.length - 1].text.includes(names[15]), 'آخر رد في النافذة هو أحدث رد (عن آخر عميل)');

// ═══ ٣) الحد بالظبط: ٢٩ + رسالة واحدة = ٣١ ⇒ رسالة واحدة بس تتشال من الأول ═══
const manual: AssistantMessage[] = Array.from({ length: 29 }, (_, i) => ({
  role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
  text: `رسالة قديمة رقم ${i + 1}`
}));
const edgeTurn = assistantTurn(question(20), { history: [...manual] }, data);
const edge = edgeTurn.context.history!;
sameWindow(edge, [
  ...manual.slice(1),
  { role: 'user', text: question(20).trim() },
  { role: 'assistant', text: edge[edge.length - 1].text }
], 'عند الحد: ٢٩ + رسالة واحدة = ٣١ ⇒ رسالة واحدة بس تتشال من الأول');
assert.ok(!edge.some(m => m.text === manual[0].text), 'أقدم رسالة في الحد لازم تكون اتشالت');

console.log(`PASS E169: عند ٣١ رسالة الأقدم بيتشال بالحرف — النافذة فضلت ${after.length}، `
  + `أول رسالة فيها هي اللي كانت التالتة ("${after[0].text}")، وأقدم زوج (٢ رسالة بنصهم) مش موجود، `
  + `وعند الحد ٢٩+١ اتشالت رسالة واحدة بس من الأول`);
