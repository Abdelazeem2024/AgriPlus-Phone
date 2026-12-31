/**
 * E430 (AGP-231): «مسدد الآن» بيتسجل بتاريخ النهارده حتى لو الفاتورة بتاريخ مستقبلي.
 *
 * المقاس على r56: فاتورة ٣١/١٢ و«مسدد الآن» ٥٠ ⇒ التحصيل اتسجل ١٥/١٢ — أي **قبل**
 * الفاتورة نفسها. كشف الحساب يوري العميل دفع قبل ما الفاتورة تتنشأ، وده بيكسر
 * ثقة الكشف كله.
 *
 * القاعدة اللي الحارس بيحميها: **مفيش دفعة بتاريخ قبل تاريخ الفاتورة اللي هي عليها**.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = new Date().toISOString();
// AGP-091 ملاحظة: كان بياخد تاريخ UTC، والتطبيق بيستخدم `localDateString()`.
// بين نص الليل المحلي ونص الليل UTC (ساعتين كل يوم) الحارس كان بيفشل غلط —
// مقاس على r59d نفسه. بقى التاريخ المحلي زي التطبيق.
const today = (() => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
})();
// مستقبلي نسبياً دائماً (كان '2026-12-31' ثابتاً: من 2027-01-01 يصبح ماضياً والحارس يفرغ)
const future = (() => { const d = new Date(); d.setDate(d.getDate() + 16); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); })();
const cust = { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now };

const futureInvoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: future, createdAt: now, updatedAt: now, status: 'active', discount: 0, subtotal: 100, total: 100, paid: 0, remaining: 100,
  items: [{ id: 'l1', productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 1, unitPrice: 100, total: 100 }] };
const todayInvoice = { ...futureInvoice, id: 'inv2', number: 'INV-2', date: today };
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ customers: [cust], products: [prod], invoices: [futureInvoice, todayInvoice] })) } });
const W = () => (globalThis as any);
W().window.confirm = () => true;
W().window.alert = () => {};

const app = await renderApp();

// فاتورة موجودة بتاريخ مستقبلي + «مسدد الآن» ٥٠ من مسار التعديل
let ok: any;
await app.act(async () => {
  ok = app.ctx().updateInvoice('inv1', { notes: 'مسدد الآن' } as any, { paidNow: 50 } as any);
  await new Promise(r => setTimeout(r, 60));
});
const saved: any = savedData() || {};
const cols: any[] = saved.collections || [];
assert.strictEqual(cols.length, 1, 'الدفعة اتسجلت كتحصيل واحد (الحالة: ' + String(ok) + ')');
const paidDate = String(cols[0].date || '');
assert.ok(paidDate >= future,
  `دفعة على فاتورة ${future} ممنوع تتسجل قبلها — اتسجلت ${paidDate} (النهارده ${today})`);

// تحكّم: نفس الفاتورة بعد ما تاريخها يبقى النهارده ⇒ الدفعة الجديدة بتاريخ النهارده
let ok2: any;
await app.act(async () => {
  ok2 = app.ctx().updateInvoice('inv2', { notes: 'دفعة اليوم' } as any, { paidNow: 40 } as any);
  await new Promise(r => setTimeout(r, 60));
});
const cols2: any[] = (savedData() || {}).collections || [];
const todayRow = cols2.find((c: any) => String(c.date) === today);
assert.ok(todayRow, 'دفعة فاتورة النهارده اتسجلت بتاريخ النهارده: ' + JSON.stringify(cols2.map((c: any) => ({ inv: c.invoiceId, d: c.date }))));
assert.strictEqual(String(todayRow.date), today, 'فاتورة النهارده ⇒ الدفعة بتاريخ النهارده');

// ── ٣) مسار الإنشاء كمان: فاتورة مستقبلية جديدة + «مدفوع» ٣٠ ──
const invNew: any = { customerId: 'c1', customerName: 'أحمد', date: future, discount: 0,
  items: [{ productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 1, unitPrice: 100, total: 100 }] };
let created: any;
await app.act(async () => {
  created = app.ctx().addInvoice(invNew, 30);
  await new Promise(r => setTimeout(r, 60));
});
assert.strictEqual(created, true, 'إنشاء فاتورة مستقبلية بمدفوع ٣٠ نجح');
const allCols: any[] = (savedData() || {}).collections || [];
const newInv = ((savedData() || {}).invoices || []).find((i: any) => String(i.date) === future && String(i.number) !== 'INV-1');
assert.ok(newInv, 'الفاتورة الجديدة اتسجلت: ' + JSON.stringify(((savedData() || {}).invoices || []).map((i: any) => ({ n: i.number, d: i.date }))));
const newInvCol = allCols.find((c: any) => String(c.invoiceId) === String(newInv.id));
assert.ok(newInvCol, 'وفيها تحصيل مربوط بيها: ' + JSON.stringify(allCols.map((c: any) => ({ inv: c.invoiceId, d: c.date, a: c.amount }))));
assert.ok(String(newInvCol.date) >= future,
  `مسار الإنشاء: دفعة على فاتورة ${future} ممنوع تتسجل قبلها — اتسجلت ${newInvCol.date}`);

await app.unmount();
console.log('PASS e430: مفيش دفعة بتاريخ قبل الفاتورة، والدفعة العادية بتاريخ النهارده');
