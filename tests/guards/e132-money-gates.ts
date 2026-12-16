/**
 * E132: بوابات الفلوس في المتجر، مش في الشاشة.
 *
 * العيوب المقيسة (مراجعة مستقلة، ١٣ ديسمبر):
 *  ١) دفعة مندوب ‎-٥٠٠ وتحصيل ‎-٥٠٠ كانوا بيتحفظوا من المتجر (الشاشة بس هي اللي بتمنع)،
 *     والتحصيل السالب بيقلّل رصيد العميل.
 *  ٢) سقف كمية المرتجع كان في الشاشة بس: المتجر قبل مرتجع ٩٩ من فاتورة فيها ٢،
 *     والمخزون اتضخّم.
 *  ٣) تحذير البيع أكتر من المخزون كان بيقارن كل سطر بالمخزون لوحده، فسطرين ٦+٦ على
 *     مخزون ١٠ يعدّوا والمخزون ينزل ‎-٢ بصامت. المطلوب المقارنة بالإجمالي.
 *
 * الحارس ده بيقيس من المتجر نفسه (مش من الشاشة): بيدّي المتجر مدخلات مرفوضة
 * ويتأكد إن مفيش سجل اتكتب، وإن الأرقام ما اتغيّرتش.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const mkProduct = (id: string, name: string, stock: number): any => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: stock, category: 'insecticide',
  notes: '', createdAt: now, updatedAt: now
});
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [mkProduct('p1', 'صنف ١', 10), mkProduct('p2', 'صنف ٢', 100)]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
const confirms: string[] = [];
let answer = true;
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = (m: string) => { confirms.push(String(m)); return answer; };

const app = await renderApp();
const ctx = () => app.ctx();
const product = (id: string) => savedData().products.find((p: any) => p.id === id);

// ── ١) دفعة مندوب سالبة: مرفوضة، ومفيش سجل ─────────────────────────────
alerts.length = 0;
const paymentsBefore = savedData().payments.length;
await app.act(async () => {
  ctx().addPayment({ representativeId: 'rep1', representativeName: 'مندوب', amount: -500, date: '2026-12-12', notes: '' } as any);
});
assert.strictEqual(savedData().payments.length, paymentsBefore, 'الدفعة السالبة ما اتحفظتش');
assert.ok(alerts.some((a) => a.includes('أكبر من صفر')), 'والرسالة قالت إن المبلغ لازم يكون أكبر من صفر: ' + JSON.stringify(alerts));

// ── ٢) تحصيل سالب: مرفوض، ورصيد العميل ما اتغيّرش ──────────────────────
alerts.length = 0;
const collectionsBefore = savedData().collections.length;
await app.act(async () => {
  ctx().addCollection({ customerId: 'c1', customerName: 'عميل', amount: -500, date: '2026-12-12', notes: '' } as any);
});
assert.strictEqual(savedData().collections.length, collectionsBefore, 'التحصيل السالب ما اتحفظش');
assert.ok(alerts.some((a) => a.includes('أكبر من صفر')), 'والرسالة واضحة: ' + JSON.stringify(alerts));

// ── ٣) تعديل دفعة سالبة: مرفوض ────────────────────────────────────────
await app.act(async () => {
  ctx().addPayment({ representativeId: 'rep1', representativeName: 'مندوب', amount: 100, date: '2026-12-12', notes: '' } as any);
});
const pay = savedData().payments[0];
assert.ok(pay, 'دفعة صحيحة اتسجلت');
alerts.length = 0;
await app.act(async () => {
  ctx().updatePayment(pay.id, { ...pay, amount: -50 } as any);
});
assert.strictEqual(savedData().payments[0].amount, 100, 'التعديل السالب ما اتطبّقش، والمبلغ لسه ١٠٠');
assert.ok(alerts.some((a) => a.includes('أكبر من صفر')), 'والرسالة واضحة في التعديل كمان');

// ── ٤) سقف المرتجع في المتجر ──────────────────────────────────────────
await app.act(async () => {
  ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل', date: '2026-12-11', notes: '',
    items: [{ productId: 'p2', productName: 'صنف ٢', quantity: 2, unitPrice: 20, total: 40 }],
    subtotal: 40, discount: 0, total: 40
  } as any);
});
const inv = savedData().invoices[0];
assert.ok(inv, 'الفاتورة اتسجلت');
assert.strictEqual(product('p2').currentStock, 98, 'المخزون بعد بيع ٢ = ٩٨');
alerts.length = 0;
const returnsBefore = savedData().returns.length;
await app.act(async () => {
  ctx().addReturn({
    invoiceId: inv.id, customerId: 'c1', customerName: 'عميل', date: '2026-12-12', notes: '', refundAmount: 0,
    items: [{ productId: 'p2', productName: 'صنف ٢', quantity: 99, unitPrice: 20, total: 1980 }]
  } as any);
});
assert.strictEqual(savedData().returns.length, returnsBefore, 'مرتجع ٩٩ من فاتورة فيها ٢ اترفض');
assert.strictEqual(product('p2').currentStock, 98, 'والمخزون ما اتضخّمش (لسه ٩٨)');
assert.ok(alerts.some((a) => a.includes('فيها 2')), 'والرسالة قالت كمية الفاتورة: ' + JSON.stringify(alerts));

// مرتجع كامل مسموح، وبعده مرتجع تاني مرفوض
await app.act(async () => {
  ctx().addReturn({
    invoiceId: inv.id, customerId: 'c1', customerName: 'عميل', date: '2026-12-12', notes: '', refundAmount: 0,
    items: [{ productId: 'p2', productName: 'صنف ٢', quantity: 2, unitPrice: 20, total: 40 }]
  } as any);
});
assert.strictEqual(savedData().returns.length, returnsBefore + 1, 'مرتجع الكمية الكاملة اتسجل');
assert.strictEqual(product('p2').currentStock, 100, 'والمخزون رجع ١٠٠');
alerts.length = 0;
await app.act(async () => {
  ctx().addReturn({
    invoiceId: inv.id, customerId: 'c1', customerName: 'عميل', date: '2026-12-12', notes: '', refundAmount: 0,
    items: [{ productId: 'p2', productName: 'صنف ٢', quantity: 1, unitPrice: 20, total: 20 }]
  } as any);
});
assert.strictEqual(savedData().returns.length, returnsBefore + 1, 'مرتجع تاني فوق الكمية اترفض');
assert.strictEqual(product('p2').currentStock, 100, 'والمخزون ما اتغيّرش');
assert.ok(alerts.some((a) => a.includes('قبل كده')), 'والرسالة قالت إنه اترجع قبل كده: ' + JSON.stringify(alerts));

// ── ٥) تحذير البيع بالإجمالي مش بالسطر ────────────────────────────────
confirms.length = 0;
answer = false;
await app.act(async () => {
  ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل', date: '2026-12-12', notes: '',
    items: [
      { productId: 'p1', productName: 'صنف ١', quantity: 6, unitPrice: 20, total: 120 },
      { productId: 'p1', productName: 'صنف ١', quantity: 6, unitPrice: 25, total: 150 }
    ],
    subtotal: 270, discount: 0, total: 270
  } as any);
});
const agg = confirms.find((c) => c.includes('صنف ١'));
assert.ok(agg, 'التحذير ظهر لسطرين من نفس الصنف: ' + JSON.stringify(confirms));
assert.ok(agg!.includes('المطلوب 12'), 'والمطلوب محسوب بالإجمالي (١٢ مش ٦): ' + agg);
assert.ok(agg!.includes('المتاح 10'), 'والمتاح ١٠: ' + agg);
assert.ok(agg!.includes('الفرق 2'), 'والفرق ٢: ' + agg);
const invoicesBefore = savedData().invoices.length;
assert.strictEqual(invoicesBefore, 1, 'الفاتورة ما اتحفظتش لما المستخدم رفض التحذير');

await app.unmount();
console.log('PASS E132: المتجر بيرفض الدفعة والتحصيل السالبين (والتعديل السالب)، وبيسقّف المرتجع بكمية الفاتورة، وبيحذّر بالبيع الزيادة بالإجمالي');
