/** E253 (R31 / B-03، قرار المالك): مرتجع بلا فاتورة ⇒ رسالة قصيرة بالكمية والقيمة والأثر، و«موافق» بس اللي بيحفظ. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
// A-07 (المراجع): المرتجع غير المربوط محدود بمشتريات العميل — بنديله فاتورة
// سابقة بـ٥ وحدات (٢٥٠) عشان الحارس يقيس رسالة التأكيد مش السقف.
(seeded as any).invoices = [{
  id: 'i1', number: 'INV-0001', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  createdAt: '2026-12-01T10:00:00.000Z',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 50, total: 250 }],
  discount: 0, total: 250
}];
// B2 (U-028): الكاش بسقف المدفوع فعلًا — العميل دفع 250 فعلًا
(seeded as any).collections = [{
  id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'i1', amount: 250,
  date: '2026-12-02', notes: '', createdAt: '2026-12-02T10:00:00.000Z'
}];
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });

let messages: string[] = [];
let answer = false;
(globalThis as any).window.confirm = (m: string) => { messages.push(String(m)); return answer; };
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };

const app = await renderApp();
const store = app.ctx() as any;

const ret = {
  customerId: 'c1', customerName: 'عميل', representativeId: '', representativeName: '',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 50, total: 250 }],
  total: 250, refundAmount: 250, date: '2026-12-14', reason: 'عيب', invoiceId: '', notes: ''
};

// (١)+(٢) إلغاء ⇒ مفيش رسالة حفظ، صفر مرتجعات، المخزون والرصيد زي ما هما
const before = savedData();
answer = false;
let ok: any;
await app.act(async () => { ok = store.addReturn({ ...ret } as any); });
let d = savedData();
assert.strictEqual(ok, false, 'الإلغاء ⇒ المرتجع مااتحفظش');
assert.strictEqual((d.returns || []).length, 0, 'صفر مرتجعات');
assert.strictEqual(Number(d.products[0].currentStock), Number(before.products[0].currentStock), 'المخزون ما اتغيّرش');
const msg = messages.find(m => m.includes('مرتجع بدون فاتورة')) || '';
assert.ok(msg, 'الرسالة ظهرت: ' + JSON.stringify(messages.slice(0, 2)));
assert.ok(/5 وحدة/.test(msg), 'وفيها الكمية ٥: ' + msg);
assert.ok(/250\.00/.test(msg), 'والقيمة ٢٥٠٫٠٠');
assert.ok(/استرداد نقدي 250\.00/.test(msg), 'والاسترداد النقدي');
assert.ok(/المخزون هيزيد 5/.test(msg), 'وأثر المخزون');
assert.ok(/رصيد العميل هينزل 250\.00/.test(msg), 'وأثر الرصيد');
// A-07 (المراجع): العميل اللي عنده مشتريات مسجّلة بياخد سؤال تأكيد عادي من غير
// تنبيه «مالوش مشتريات» — واللي فوق سقف مشترياته بيترفض برسالة موافقة المالك.
assert.ok(!/مالوش مشتريات مسجّلة/.test(msg), 'عميل عنده مشتريات: مفيش تنبيه «مالوش مشتريات»');
const over = { ...ret, items: [{ ...ret.items[0], quantity: 9, total: 450 }], total: 450, refundAmount: 450 };
let overOk: any;
await app.act(async () => { overOk = store.addReturn(over as any); });
const dOver = savedData();
assert.strictEqual(overOk, false, 'فوق سقف المشتريات ⇒ مرفوض');
assert.strictEqual((dOver.returns || []).length, 0, 'ومااتحفظش ولا مرتجع');
const ownerMsg = [...messages, ...alerts].find(m => /موافقة صاحب المحل|موافقة المالك/.test(m)) || '';
assert.ok(ownerMsg, 'ورسالة موافقة المالك ظهرت: ' + JSON.stringify([...messages, ...alerts].slice(0, 3)));

// (٣) موافق ⇒ المرتجع اتحفظ والأرقام اتغيّرت
answer = true;
await app.act(async () => { ok = store.addReturn({ ...ret } as any); });
d = savedData();
assert.strictEqual(ok, true, 'الموافقة ⇒ المرتجع اتحفظ');
assert.strictEqual((d.returns || []).length, 1, 'مرتجع واحد');
assert.strictEqual(Number(d.products[0].currentStock), Number(before.products[0].currentStock) + 5, 'المخزون زاد ٥');

// (٤) مرتجع مربوط بفاتورة ⇒ مفيش رسالة
messages = [];
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-10', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 50, total: 150 }], subtotal: 150, discount: 0, total: 150 } as any);
});
const invId = savedData().invoices[0].id;
answer = true;
await app.act(async () => {
  store.addReturn({ ...ret, invoiceId: invId, items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 50, total: 50 }], total: 50, refundAmount: 0 } as any);
});
assert.ok(!messages.some(m => m.includes('مرتجع بدون فاتورة')), 'المرتجع المربوط بفاتورة مالوش رسالة تأكيد');
console.log('PASS E253: مرتجع بلا فاتورة ⇒ رسالة قصيرة بالكمية والقيمة والأثر، إلغاء ما بيحفظش، موافق بيحفظ، والمربوط بفاتورة بلا رسالة');
