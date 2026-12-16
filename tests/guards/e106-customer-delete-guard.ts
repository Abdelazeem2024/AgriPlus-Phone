/**
 * E106: حذف عميل عليه فلوس بيمسح الرصيد من البرنامج.
 *
 * اللي كان بيحصل: حذف عميل كان سطر واحد — فلتر من القائمة. عميل عليه 60
 * وفاتورة كان بيتحذف بتأكيد عام مبيذكرش لا الفاتورة ولا الـ60، وبعدها الفاتورة
 * تفضل في القائمة، وكشف الحساب يقول «العميل مش موجود»، والـ60 موجودة فين؟
 * مفيش. نفس عيب حذف الصنف بالظبط، في مكان تاني.
 *
 * الحارس ده: عميل عليه رصيد وفاتورة مايتحذفش والرسالة بتقول الرقم والمستند،
 * والإيقاف بيشتغل وبيخرجه من فواتير جديدة، والعميل النضيف بيتحذف بتأكيد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import activeCustomers from '../../src/lib/customerList';

const now = '2026-12-12T00:00:00.000Z';
const cust = (id: string, name: string) => ({ id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now });
const seeded = makeData({
  customers: [cust('c1', 'عميل مديون'), cust('c2', 'عميل نضيف')],
  invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'عميل مديون', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 60, total: 60 }], subtotal: 60, discount: 0, total: 60, notes: '', date: '2026-12-05', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
const confirms: string[] = [];
(globalThis as any).window.alert = (m: string) => alerts.push(String(m));
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return true; };
const app = await renderApp();

// 1) عميل عليه 60 وفاتورة: مرفوض، والرسالة فيها الرقم والمستند
let res: any;
await app.act(async () => { res = app.ctx().deleteCustomer('c1'); });
assert.strictEqual(res, false, 'حذف عميل عليه رصيد مرفوض');
assert.ok(savedData().customers.some((c: any) => c.id === 'c1'), 'والعميل لسه موجود');
const msg = alerts.join('\n');
assert.match(msg, /مش ممكن حذف/, 'رسالة رفض: ' + msg);
assert.match(msg, /60/, 'وفيها الرصيد (60): ' + msg);
assert.match(msg, /فاتورة/, 'وفيها الفاتورة: ' + msg);
assert.match(msg, /أوقف/, 'وبتقترح الإيقاف: ' + msg);
assert.strictEqual(confirms.length, 0, 'ومافيش تأكيد اتعرض أصلاً');

// 2) الإيقاف: العميل بيفضل، ورصيده وكشفه زي ما هم، وبيخرج من فواتير جديدة
await app.act(async () => { app.ctx().setCustomerActive('c1', false); });
const paused = savedData().customers.find((c: any) => c.id === 'c1');
assert.strictEqual(paused.active, false, 'العميل اتوقف');
assert.deepStrictEqual(activeCustomers(savedData().customers).map((c: any) => c.id), ['c2'], 'وقائمة فواتير جديدة فيها الشغّالين بس');
const { customerBalance } = await import('../../src/lib/statement');
assert.strictEqual(customerBalance('c1', savedData()), 60, 'ورصيده 60 لسه موجود ومحسوب');

// 3) عميل نضيف: بيتحذف بتأكيد
alerts.length = 0; confirms.length = 0;
let clean: any;
await app.act(async () => { clean = app.ctx().deleteCustomer('c2'); });
assert.strictEqual(clean, true, 'العميل النضيف بيتحذف');
assert.strictEqual(confirms.length, 1, 'بتأكيد واحد');
assert.match(confirms[0], /عميل نضيف/, 'التأكيد بيسمّي العميل: ' + confirms[0]);

await app.unmount();
console.log('PASS E106: حذف عميل عليه رصيد مرفوض برسالة فيها الرقم والمستند، والإيقاف بديل، والنضيف بيتحذف بتأكيد');
