/**
 * E1033 (قاعدة اليقين أو التأكد): الضغط المتكرر/المزدوج على **كل** أفعال
 * الحفظ — إنشاء/تعديل/حذف/تحصيل/تسوية/مرتجع/استلام/دفعة/مصروف/أول مدة/
 * إعدادات/ترخيص/مسح/استيراد — بأرقام مشغّلة على المتجر والشاشات الحقيقية.
 *
 * عيوب مقيسة قبل الإصلاح (نفس هذا التسلسل):
 *  - أ-ب-أ داخل النافذة: مصروف ٣٠+٤٠+٣٠=١٠٠، تحصيل ١٠٠+٤٠+١٠٠=٢٤٠،
 *    دفعة ٢٠٠+٥٠+٢٠٠=٤٥٠ (الذاكرة كانت تحتفظ بآخر كتابة وكل حفظ يمسحها).
 *  - تعديل فاتورة «مسدد الآن» ٥٠ مرتين = تحصيلان ١٠٠ (بصمة حالة التعديل).
 *  - مرتجع عميل: تجديد التوكن بعد النجاح ⇒ ضغطة منتظرة بتوكن جديد = مرتجعان.
 *  - تعيين كلمة أرباح بإرسال مزدوج = سطرا تدقيق وكودا استرجاع.
 *  - مسح الكل/استيراد متزامنان = تنفيذان، ونسخة «قبل الاستيراد» تحمل
 *    البيانات المستوردة نفسها. إصدار رمز نقل متزامن = رمزان ونقلتان.
 *  - تعديلات متطابقة مزدوجة = سطور تدقيق/حركات مخزون مكررة.
 *
 * الإصلاح الجذري: ذاكرة نافذة لا تُمسح بكتابة وسيطة + مفتاح نموذج لكل
 * إضافة (نفس النموذج سجل واحد للأبد، نموذج جديد بنفس المبلغ يتسجل فورًا —
 * الدفعات المتساوية المقصودة عادية) + قفل جارٍ للأفعال غير المتزامنة.
 * حدود: Node/jsdom — لا لمس أندرويد حقيقي ولا Keystore ولا بلجن أصلي.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
import { localDay } from './lib/localDay';

let checks = 0;
const eq = (a: any, b: any, m: string) => { checks++; assert.strictEqual(a, b, `${m}: ${a} ≠ ${b}`); };
const ok = (c: any, m: string) => { checks++; assert.ok(c, m); };
const now = '2026-12-01T00:00:00.000Z';
let licenseValidateCalls = 0;
setupDom({});
(globalThis as any).React = await import('react');
const W = () => (globalThis as any).window;
const doc = () => (globalThis as any).document;
const alerts: string[] = [];
let confirmAnswer = true;
W().alert = (m: string) => alerts.push(String(m));
W().confirm = () => confirmAnswer;
const D = () => savedData();
const sum = (a: any[], f: (x: any) => number) => (a || []).reduce((s, x) => s + f(x), 0);
const setInput = async (app: any, el: any, v: string) => {
  await app.act(async () => {
    const setter = Object.getOwnPropertyDescriptor(W().HTMLInputElement.prototype, 'value').set;
    setter.call(el, v);
    el.dispatchEvent(new (W().Event)('input', { bubbles: true }));
  });
};

let profitHash = '';
const cust = (id: string, name: string, ob = 0) => ({
  id, name, phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: ob, openingBalanceDate: '2026-12-01', createdAt: now, updatedAt: now
});
const prod = (id: string, name: string, stock: number) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: stock,
  category: 'pesticide', notes: '', createdAt: now, updatedAt: now
});
(globalThis as any).localStorage.setItem('agri-plus-data', JSON.stringify(makeData({
  customers: [cust('c1', 'عميل أول', 1000), cust('c2', 'عميل ثان', 1000), cust('c3', 'عميل نظيف', 0)],
  representatives: [{ id: 'r1', name: 'مندوب أول', phone: '', company: 'شركة', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [prod('p1', 'صنف أول', 100), prod('p2', 'صنف ثان', 50)],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل أول', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف أول', quantity: 10, unitPrice: 100, total: 1000, costAtSale: 60 }],
    subtotal: 1000, discount: 0, total: 1000, paid: 0, remaining: 1000, notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [
    { id: 'lay1', productId: 'p1', quantity: 100, unitCost: 60, receiptId: 'sr0', date: '2026-12-01' },
    { id: 'lay2', productId: 'p2', quantity: 50, unitCost: 60, receiptId: 'sr0', date: '2026-12-01' }],
  stockReceipts: [{ id: 'sr0', representativeId: 'r1', representativeName: 'مندوب أول', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف أول', quantity: 100, unitCost: 60, total: 6000 },
      { productId: 'p2', productName: 'صنف ثان', quantity: 50, unitCost: 60, total: 3000 }],
    totalValue: 9000, paidAmount: 0, notes: '', createdAt: now }],
  settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: '' }
})));
// ── ٠) شاشة الأرباح: إرسال مزدوج متزامن لتعيين كلمة المرور ──────────────
{
  const Profits = (await import('../../src/pages/Profits')).default;
  const app = await renderApp(Profits);
  const inputs = doc().querySelectorAll('input[type="password"]');
  eq(inputs.length, 2, 'خانتا تعيين كلمة الأرباح');
  await setInput(app, inputs[0], '987654');
  await setInput(app, inputs[1], '987654');
  const form = doc().querySelector('form');
  await app.act(async () => {
    form.dispatchEvent(new (W().Event)('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new (W().Event)('submit', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 400));
  });
  eq((D().auditLogs || []).filter((a: any) => a.action === 'profit_password_setup').length, 1,
    'تعيين الأرباح مرة واحدة رغم الإرسال المزدوج');
  const shown = doc().querySelector('[data-testid="profit-recovery-code"]')?.textContent || '';
  const code = shown.match(/[A-Z0-9]{4,}-[A-Z0-9-]{4,}/)?.[0];
  ok(code, 'كود استرجاع معروض');
  const rec: any = await import('../../src/lib/profitRecovery');
  eq(await rec.verifyCustomerRecoveryCode(code, D().settings.profitRecoveryHash), true,
    'الكود المعروض يطابق التجزئة المحفوظة');
  profitHash = D().settings.profitPassword;
  await app.unmount();
}

// ── ١) مصفوفة المتجر ────────────────────────────────────────────────────
const app = await renderApp();
const run = async (fn: (c: any) => any) => {
  let res: any;
  await app.act(async () => { res = fn(app.ctx()); await new Promise(r => setTimeout(r, 5)); });
  return res;
};

// أ-ب-أ: مصروف/تحصيل/دفعة — الثالثة المطابقة للأولى محجوبة
let r = await run(c => [
  c.addExpense({ category: 'نقل', amount: 30, date: '2026-12-02', note: '' }),
  c.addExpense({ category: 'نقل', amount: 40, date: '2026-12-02', note: '' }),
  c.addExpense({ category: 'نقل', amount: 30, date: '2026-12-02', note: '' })]);
eq(JSON.stringify(r), JSON.stringify([true, true, 'duplicate']), 'مصروف أ-ب-أ');
eq(sum(D().expenses, (e: any) => e.amount), 70, 'مصروفات ٣٠+٤٠=٧٠ لا ١٠٠');
r = await run(c => [
  c.addCollection({ customerId: 'c1', customerName: 'عميل أول', amount: 100, date: '2026-12-02', notes: '' }, { asAdvance: true }),
  c.addCollection({ customerId: 'c1', customerName: 'عميل أول', amount: 40, date: '2026-12-02', notes: '' }, { asAdvance: true }),
  c.addCollection({ customerId: 'c1', customerName: 'عميل أول', amount: 100, date: '2026-12-02', notes: '' }, { asAdvance: true })]);
eq(r[2], 'duplicate', 'تحصيل أ-ب-أ محجوب');
eq(sum(D().collections, (e: any) => e.amount), 140, 'تحصيلات ١٠٠+٤٠=١٤٠ لا ٢٤٠');
// نموذج جديد بنفس المبلغ ومفتاح جديد = مقصود ويتسجل فورًا (قرار المالك)
r = await run(c => c.addCollection(
  { customerId: 'c1', customerName: 'عميل أول', amount: 100, date: '2026-12-02', notes: '', requestId: 'form-col-new' },
  { asAdvance: true }));
eq(r, true, 'تحصيل متساوٍ من نموذج جديد يتسجل فورًا');
eq(sum(D().collections, (e: any) => e.amount), 240, 'التحصيلات ٢٤٠ بعد المقصود');
// نفس مفتاح النموذج تاني = محجوب للأبد
r = await run(c => c.addCollection(
  { customerId: 'c1', customerName: 'عميل أول', amount: 100, date: '2026-12-02', notes: '', requestId: 'form-col-new' },
  { asAdvance: true }));
eq(r, 'duplicate', 'نفس مفتاح نموذج التحصيل محجوب');
eq(sum(D().collections, (e: any) => e.amount), 240, 'بلا زيادة');

// تعديل فاتورة «مسدد الآن» مرتين = تحصيل واحد
const invUpd = { customerId: 'c1', customerName: 'عميل أول',
  items: [{ productId: 'p1', productName: 'صنف أول', quantity: 10, unitPrice: 100, total: 1000 }],
  subtotal: 1000, discount: 0, total: 1000, notes: '', date: '2026-12-01' };
r = await run(c => [
  c.updateInvoice('inv1', JSON.parse(JSON.stringify(invUpd)), { paidNow: 50, paidDate: '2026-12-02' }),
  c.updateInvoice('inv1', JSON.parse(JSON.stringify(invUpd)), { paidNow: 50, paidDate: '2026-12-02' })]);
eq(JSON.stringify(r), JSON.stringify([true, 'duplicate']), 'تعديل فاتورة بمسدد الآن مزدوج');
eq(sum(D().collections, (e: any) => e.amount), 290, 'مسدد الآن ٥٠ مرة واحدة (٢٤٠+٥٠)');

// فاتورة/مرتجع/تسوية: نفس المفتاح محجوب، مفتاح جديد متساوٍ مسموح
const inv = { customerId: 'c2', customerName: 'عميل ثان',
  items: [{ productId: 'p1', productName: 'صنف أول', quantity: 1, unitPrice: 100, total: 100 }],
  subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-03' };
r = await run(c => [
  c.addInvoice(JSON.parse(JSON.stringify(inv)), 100, { requestId: 'req-inv-1', paidDate: '2026-12-03' }),
  c.addInvoice(JSON.parse(JSON.stringify(inv)), 100, { requestId: 'req-inv-1', paidDate: '2026-12-03' })]);
eq(JSON.stringify(r), JSON.stringify([true, false]), 'فاتورة نفس المفتاح');
eq(D().invoices.length, 2, 'فاتورتان فقط');
eq(D().products[0].currentStock, 99, 'مخزون نقص واحدًا');
const ret = { invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل أول', date: '2026-12-03',
  items: [{ productId: 'p1', productName: 'صنف أول', quantity: 2, unitPrice: 100, total: 200 }],
  subtotal: 200, total: 200, refundAmount: 0, notes: '' };
r = await run(c => [
  c.addReturn(JSON.parse(JSON.stringify(ret)), { requestId: 'req-ret-1' }),
  c.addReturn(JSON.parse(JSON.stringify(ret)), { requestId: 'req-ret-1' })]);
eq(JSON.stringify(r), JSON.stringify([true, false]), 'مرتجع نفس المفتاح');
eq(D().returns.length, 1, 'مرتجع واحد');
eq(D().products[0].currentStock, 101, 'مخزون رجع ٢ فقط');
const st = (amt: number, req: string) => ({ customerId: 'c2', customerName: 'عميل ثان', amount: amt, date: '2026-12-03', notes: '', requestId: req });
r = await run(c => [c.addCustomerSettlement(st(70, 'req-set-1')), c.addCustomerSettlement(st(70, 'req-set-1'))]);
eq(r[1], 'duplicate', 'تسوية نفس المفتاح محجوبة');
eq(sum(D().customerSettlements, (e: any) => e.amount), 70, 'تسوية ٧٠ مرة');
r = await run(c => c.addCustomerSettlement(st(70, 'req-set-2')));
eq(r, true, 'تسوية متساوية من نموذج جديد مسموحة');
eq(sum(D().customerSettlements, (e: any) => e.amount), 140, 'تسويتان مقصودتان ١٤٠');

// إضافات مزدوجة: عميل/مندوب/صنف/دفعة/استلام/مرتجع مندوب
r = await run(c => { const p = { name: 'عميل جديد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 500, openingBalanceDate: '2026-12-03', requestId: 'form-cust-1' };
  return [c.addCustomer({ ...p }), c.addCustomer({ ...p })]; });
eq(r[1], 'duplicate', 'عميل مزدوج محجوب'); eq(D().customers.length, 4, 'عميل واحد جديد');
r = await run(c => { const p = { name: 'مندوب جديد', phone: '', company: 'ش', region: '', notes: '', status: 'active', openingBalance: 0, requestId: 'form-rep-1' };
  return [c.addRepresentative({ ...p }), c.addRepresentative({ ...p })]; });
eq(r[1], 'duplicate', 'مندوب مزدوج محجوب'); eq(D().representatives.length, 2, 'مندوب واحد جديد');
r = await run(c => { const p = { name: 'صنف جديد', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, category: 'pesticide', notes: '', requestId: 'form-prod-1' };
  return [c.addProduct({ ...p }), c.addProduct({ ...p })]; });
eq(r[1], 'duplicate', 'صنف مزدوج محجوب'); eq(D().products.length, 3, 'صنف واحد جديد');
r = await run(c => { const p = { representativeId: 'r1', representativeName: 'مندوب أول', amount: 200, date: '2026-12-03', notes: '', kind: 'cash', requestId: 'form-pay-1' };
  return [c.addPayment({ ...p }), c.addPayment({ ...p }),
    c.addPayment({ ...p, amount: 50, requestId: 'form-pay-2' }),
    c.addPayment({ ...p })]; });
eq(JSON.stringify(r), JSON.stringify([true, 'duplicate', true, 'duplicate']), 'دفعة مزدوجة وأ-ب-أ بالمفتاح');
eq(sum(D().payments, (e: any) => e.amount), 250, 'دفعات ٢٠٠+٥٠=٢٥٠ لا ٤٥٠');
r = await run(c => c.addPayment({ representativeId: 'r1', representativeName: 'مندوب أول', amount: 200, date: '2026-12-03', notes: '', kind: 'cash', requestId: 'form-pay-3' }));
eq(r, true, 'دفعة متساوية من نموذج جديد مسموحة فورًا');
eq(sum(D().payments, (e: any) => e.amount), 450, 'دفعات ٤٥٠ بالمقصودة');
const receipt = { representativeId: 'r1', representativeName: 'مندوب أول', date: '2026-12-03',
  items: [{ productId: 'p2', productName: 'صنف ثان', quantity: 5, unitCost: 60, total: 300 }],
  notes: '', paidAmount: 0, requestId: 'form-rcpt-1' };
r = await run(c => [c.addStockReceipt(JSON.parse(JSON.stringify(receipt))), c.addStockReceipt(JSON.parse(JSON.stringify(receipt)))]);
eq(r[1], 'duplicate', 'استلام مزدوج محجوب');
eq(D().products[1].currentStock, 55, 'مخزون الاستلام +٥ مرة');
const rr = { representativeId: 'r1', representativeName: 'مندوب أول', date: '2026-12-03',
  items: [{ productId: 'p2', productName: 'صنف ثان', quantity: 1, unitCost: 60, total: 60 }],
  totalValue: 60, notes: '', requestId: 'form-rr-1' };
r = await run(c => [c.addRepresentativeReturn(JSON.parse(JSON.stringify(rr))), c.addRepresentativeReturn(JSON.parse(JSON.stringify(rr)))]);
eq(r[1], 'duplicate', 'مرتجع مندوب مزدوج محجوب');
eq(D().products[1].currentStock, 54, 'مخزون مرتجع المندوب −١ مرة');

// تعديلات متطابقة مزدوجة: أثر واحد وسطر تدقيق واحد
const auditBefore = D().auditLogs.length;
r = await run(c => { const id = D().expenses[0].id; const p = { category: 'نقل', amount: 35, date: '2026-12-02', note: '' };
  return [c.updateExpense(id, { ...p }), c.updateExpense(id, { ...p })]; });
eq(r[1], 'duplicate', 'تعديل مصروف مزدوج محجوب');
eq(sum(D().expenses, (e: any) => e.amount), 75, 'مصروفات ٣٥+٤٠');
r = await run(c => { const id = D().customerSettlements[0].id;
  return [c.updateCustomerSettlement(id, st(80, 'req-set-edit')), c.updateCustomerSettlement(id, st(80, 'req-set-edit'))]; });
eq(r[1], 'duplicate', 'تعديل تسوية مزدوج محجوب');
eq(sum(D().customerSettlements, (e: any) => e.amount), 150, 'تسويات ٨٠+٧٠');
r = await run(c => { const id = D().payments[0].id;
  const p = { representativeId: 'r1', representativeName: 'مندوب أول', amount: 210, date: '2026-12-03', notes: '', kind: 'cash' };
  return [c.updatePayment(id, { ...p }), c.updatePayment(id, { ...p })]; });
eq(r[1], 'duplicate', 'تعديل دفعة مزدوج محجوب');
eq(sum(D().payments, (e: any) => e.amount), 460, 'دفعات ٢١٠+٥٠+٢٠٠');
const movBefore = D().stockMovements.length;
r = await run(c => { const id = D().returns[0].id;
  const p = { ...ret, items: [{ productId: 'p1', productName: 'صنف أول', quantity: 3, unitPrice: 100, total: 300 }], subtotal: 300, total: 300 };
  return [c.updateReturn(id, JSON.parse(JSON.stringify(p))), c.updateReturn(id, JSON.parse(JSON.stringify(p)))]; });
eq(r[1], 'duplicate', 'تعديل مرتجع مزدوج محجوب');
eq(D().products[0].currentStock, 102, 'مخزون بعد تعديل مرتجع ٣');
r = await run(c => { const id = D().stockReceipts[D().stockReceipts.length - 1].id;
  const p = { ...receipt, requestId: undefined, items: [{ productId: 'p2', productName: 'صنف ثان', quantity: 6, unitCost: 60, total: 360 }] };
  return [c.updateStockReceipt(id, JSON.parse(JSON.stringify(p))), c.updateStockReceipt(id, JSON.parse(JSON.stringify(p)))]; });
eq(r[1], 'duplicate', 'تعديل استلام مزدوج محجوب');
eq(D().products[1].currentStock, 55, 'مخزون بعد تعديل استلام ٦ ومرتجع ١');
r = await run(c => { const id = D().representativeReturns[0].id;
  const p = { ...rr, requestId: undefined, items: [{ productId: 'p2', productName: 'صنف ثان', quantity: 2, unitCost: 60, total: 120 }], totalValue: 120 };
  return [c.updateRepresentativeReturn(id, JSON.parse(JSON.stringify(p))), c.updateRepresentativeReturn(id, JSON.parse(JSON.stringify(p)))]; });
eq(r[1], 'duplicate', 'تعديل مرتجع مندوب مزدوج محجوب');
eq(D().products[1].currentStock, 54, 'مخزون بعد تعديل مرتجع مندوب ٢');
r = await run(c => [
  c.updateCustomer('c3', { phone: '0100' }), c.updateCustomer('c3', { phone: '0100' }),
  c.updateProduct('p2', { salePrice: 110 }), c.updateProduct('p2', { salePrice: 110 }),
  c.updateRepresentative('r1', { phone: '0111' }), c.updateRepresentative('r1', { phone: '0111' })]);
eq(JSON.stringify(r), JSON.stringify([true, 'duplicate', true, 'duplicate', true, 'duplicate']),
  'تعديل عميل/صنف/مندوب مزدوج محجوب');
// إعدادات: حفظ متطابق مزدوج بلا أثر، وتبديل سريع رايح جاي يمر
{
  const auditSet = D().auditLogs.length;
  r = await run(c => [c.updateSettings({ phone: '0222' }), c.updateSettings({ phone: '0222' }),
    c.updateSettings({ phone: '0333' }), c.updateSettings({ phone: '0222' })]);
  eq(JSON.stringify(r), JSON.stringify([true, true, true, true]), 'إعدادات مزدوجة/تبديل سريع');
  eq(D().settings.phone, '0222', 'آخر قيمة إعدادات');
  eq(D().auditLogs.length, auditSet, 'بلا تدقيق إعدادات مكرر');
}
// تصحيحات متناوبة أ-ب-أ بمفتاح نموذج جديد لكل تصحيح = مقصودة وتمر
r = await run(c => { const id = D().expenses[0].id;
  return [10, 11, 10, 11].map((amt, i) =>
    c.updateExpense(id, { category: 'نقل', amount: amt, date: '2026-12-02', note: '', requestId: 'form-exp-corr-' + i })); });
eq(JSON.stringify(r), JSON.stringify([true, true, true, true]), 'تصحيحات متناوبة بمفاتيح جديدة تمر');
eq(D().expenses[0].amount, 11, 'آخر تصحيح مصروف');
// رجوع المصروف لقيمته قبل التصحيحات حتى لا تتأثر أرقام لاحقة
r = await run(c => c.updateExpense(D().expenses[0].id,
  { category: 'نقل', amount: 35, date: '2026-12-02', note: '', requestId: 'form-exp-corr-final' }));
eq(r, true, 'إعادة مصروف ٣٥');
ok(D().stockMovements.length <= movBefore + 6, 'حركات مخزون بلا تكرار مزدوج: ' + D().stockMovements.length);
ok(D().auditLogs.length <= auditBefore + 16, 'تدقيق بلا سطور مكررة: ' + (D().auditLogs.length - auditBefore));

// إلغاء تحذير ثم إعادة محاولة بتأكيد = تتسجل (الإلغاء لا يستهلك الحارس)
{
  const future = localDay(1); // بكرة محلياً: UTC كان بيرجع «النهارده» أول ساعتين بعد نص الليل فالتحذير ما يظهرش
  confirmAnswer = false;
  r = await run(c => c.addExpense({ category: 'نقل', amount: 500, date: future, note: 'مستقبلي', requestId: 'form-exp-future' }));
  eq(r, false, 'مصروف مستقبلي ملغي لا يتسجل');
  confirmAnswer = true;
  r = await run(c => c.addExpense({ category: 'نقل', amount: 500, date: future, note: 'مستقبلي', requestId: 'form-exp-future' }));
  eq(r, true, 'إعادة بعد إلغاء بنفس المفتاح تتسجل');
  r = await run(c => c.addExpense({ category: 'نقل', amount: 500, date: future, note: 'مستقبلي', requestId: 'form-exp-future' }));
  eq(r, 'duplicate', 'وبعد النجاح نفس المفتاح محجوب');
  eq(D().expenses.filter((e: any) => e.amount === 500).length, 1, 'مصروف مستقبلي واحد');
}

// بضاعة أول المدة: إنشاء/حفظ مسودة/اعتماد/دفعة/جرد/إلغاء/حذف مزدوج
let docId = '';
r = await run(c => {
  const lines = [{ id: 'ol1', productId: 'p2', productName: 'صنف ثان', unit: 'عبوة', quantity: 4, unitCost: 60, costKnown: true }];
  const a = c.createOpeningDoc({ date: '2026-12-01', requestId: 'tok-open-1', lines });
  docId = a.id;
  const b = c.createOpeningDoc({ date: '2026-12-01', requestId: 'tok-open-1', lines });
  return [a.id === b.id, D().openingStockDocs.length];
});
eq(JSON.stringify(r), JSON.stringify([true, 1]), 'مستند أول مدة واحد بنفس التوكن');
const auditOpen = D().auditLogs.length;
r = await run(c => {
  const p = { lines: [{ id: 'ol1', productId: 'p2', productName: 'صنف ثان', unit: 'عبوة', quantity: 4, unitCost: 60, costKnown: true }], date: '2026-12-01', notes: 'ن' };
  return [c.updateOpeningDoc(docId, JSON.parse(JSON.stringify(p))), c.updateOpeningDoc(docId, JSON.parse(JSON.stringify(p)))];
});
eq(r[0].ok && r[1].ok, true, 'حفظ مسودة مزدوج بلا خطأ');
eq(D().auditLogs.length, auditOpen + 1, 'سطر تدقيق مسودة واحد');
const stockP2BeforeApprove = D().products[1].currentStock;
r = await run(c => [c.approveOpeningDoc(docId, { warningsSeen: true }), c.approveOpeningDoc(docId, { warningsSeen: true })]);
eq(r[0].ok, true, 'اعتماد أول مدة'); eq(r[1].ok, false, 'اعتماد ثانٍ مرفوض');
eq(D().products[1].currentStock, stockP2BeforeApprove + 4, 'مخزون الاعتماد +٤ مرة');
r = await run(c => {
  const lines = [{ id: 'ol2', productId: 'p2', productName: 'صنف ثان', unit: 'عبوة', quantity: 2, unitCost: 60, costKnown: true }];
  return [c.addOpeningExtraLot(docId, JSON.parse(JSON.stringify(lines)), { requestId: 'tok-extra-1' }),
    c.addOpeningExtraLot(docId, JSON.parse(JSON.stringify(lines)), { requestId: 'tok-extra-1' })];
});
eq(D().products[1].currentStock, stockP2BeforeApprove + 6, 'دفعة إضافية +٢ مرة');
eq(D().openingStockDocs[0].adjustments.length, 1, 'تسوية دفعة واحدة');
r = await run(c => {
  const rows = [{ productId: 'p2', newQty: D().products[1].currentStock + 3, unitCost: 60 }];
  return [c.addOpeningStocktake(docId, rows, { requestId: 'tok-take-1' }),
    c.addOpeningStocktake(docId, rows, { requestId: 'tok-take-1' })];
});
eq(D().products[1].currentStock, stockP2BeforeApprove + 9, 'جرد +٣ مرة');
eq(D().openingStockDocs[0].adjustments.length, 2, 'تسويتان فقط');
r = await run(c => [c.cancelOpeningDoc(docId), c.deleteOpeningDoc(docId)]);
eq(r[0].ok, false, 'إلغاء معتمد مرفوض'); eq(r[1].ok, false, 'حذف معتمد مرفوض');

// إيقاف/تشغيل مزدوج بنفس الوسائط
{
  const auditActive = D().auditLogs.length;
  r = await run(c => [c.setProductActive('p2', false), c.setProductActive('p2', false),
    c.setCustomerActive('c3', false), c.setCustomerActive('c3', false),
    c.setRepresentativeActive('r1', false), c.setRepresentativeActive('r1', false)]);
  eq(JSON.stringify(r), JSON.stringify([true, true, true, true, true, true]), 'إيقاف مزدوج بلا أثر ثانٍ');
  eq(D().auditLogs.length, auditActive + 2, 'سطرا تدقيق إيقاف فقط (صنف+عميل) لا ستة');
}
r = await run(c => [c.setProductActive('p2', true), c.setProductActive('p2', false), c.setProductActive('p2', true),
  c.setCustomerActive('c3', true), c.setRepresentativeActive('r1', true)]);
eq(JSON.stringify(r), JSON.stringify([true, true, true, true, true]), 'تبديل إيقاف/تشغيل سريع مقصود يمر');

// إلغاء مرتجع وحسم كاش مزدوج
r = await run(c => {
  const id = D().returns[0].id;
  return [c.cancelReturn(id, 'غيّر رأيه', { cashReturnedAmount: 0 }), c.cancelReturn(id, 'غيّر رأيه', { cashReturnedAmount: 0 })];
});
eq(r[1], 'duplicate', 'إلغاء مرتجع مزدوج محجوب');
eq(D().returns.filter((x: any) => x.cancelledAt).length, 1, 'مرتجع ملغي واحد');

// حذوفات مزدوجة
const delCases: [string, (c: any, id: string) => any, () => any[]][] = [
  ['deleteExpense', (c, id) => c.deleteExpense(id), () => D().expenses],
  ['deleteCollection', (c, id) => c.deleteCollection(id), () => D().collections],
  ['deleteCustomerSettlement', (c, id) => c.deleteCustomerSettlement(id), () => D().customerSettlements],
  ['deletePayment', (c, id) => c.deletePayment(id), () => D().payments],
  ['deleteReturn', (c, id) => c.deleteReturn(id), () => D().returns],
  ['deleteRepresentativeReturn', (c, id) => c.deleteRepresentativeReturn(id), () => D().representativeReturns],
  ['deleteStockReceipt', (c, id) => c.deleteStockReceipt(id), () => D().stockReceipts],
];
for (const [label, fn, get] of delCases) {
  const rows = get(); const id = rows[rows.length - 1].id; const before = rows.length;
  r = await run(c => [fn(c, id), fn(c, id)]);
  eq(r[0], true, label + ' أول مرة');
  eq(r[1], 'duplicate', label + ' مزدوج محجوب');
  eq(get().length, before - 1, label + ' حذف واحد فقط');
}
r = await run(c => {
  const cu = D().customers.find((x: any) => x.name === 'عميل نظيف');
  const rp = D().representatives.find((x: any) => x.name === 'مندوب جديد');
  const pr = D().products.find((x: any) => x.name === 'صنف جديد');
  return [c.deleteCustomer(cu.id), c.deleteCustomer(cu.id),
    c.deleteRepresentative(rp.id), c.deleteRepresentative(rp.id),
    c.deleteProduct(pr.id), c.deleteProduct(pr.id)];
});
eq(JSON.stringify(r), JSON.stringify([true, 'duplicate', true, 'duplicate', true, 'duplicate']),
  'حذف عميل/مندوب/صنف مزدوج محجوب');
await app.unmount();

// ── ٢) شاشة مرتجع العميل: إرسال مزدوج متزامن = مرتجع واحد ───────────────
{
  const CustomerReturns = (await import('../../src/pages/CustomerReturns')).default;
  const app2 = await renderApp(CustomerReturns);
  const stockBefore = D().products.find((p: any) => p.id === 'p1').currentStock;
  const returnsBefore = D().returns.length;
  const openBtn = Array.from(doc().querySelectorAll('button'))
    .find((b: any) => (b.textContent || '').includes('تسجيل مرتجع عميل'));
  ok(openBtn, 'زر تسجيل مرتجع');
  await app2.act(async () => { openBtn.click(); });
  const selects = doc().querySelectorAll('form select');
  await app2.act(async () => {
    const sel = selects[0];
    const setter = Object.getOwnPropertyDescriptor(W().HTMLSelectElement.prototype, 'value').set;
    setter.call(sel, 'c1');
    sel.dispatchEvent(new (W().Event)('change', { bubbles: true }));
  });
  const searchInput = Array.from(doc().querySelectorAll('form input'))
    .find((i: any) => (i.placeholder || '').includes('ابحث عن صنف'));
  ok(searchInput, 'بحث الصنف في نموذج المرتجع');
  await app2.act(async () => { searchInput.focus(); });
  await setInput(app2, searchInput, 'صنف أول');
  const option = Array.from(doc().querySelectorAll('[role="option"]'))
    .find((b: any) => (b.textContent || '').includes('صنف أول'));
  ok(option, 'خيار الصنف ظاهر: ' + doc().body.textContent.slice(0, 200));
  await app2.act(async () => {
    (option as any).dispatchEvent(new (W().MouseEvent)('mousedown', { bubbles: true }));
  });
  const addBtn = Array.from(doc().querySelectorAll('form button'))
    .find((b: any) => (b.textContent || '').trim() === 'إضافة');
  await app2.act(async () => { addBtn.click(); });
  const form = doc().querySelector('form');
  await app2.act(async () => {
    form.dispatchEvent(new (W().Event)('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new (W().Event)('submit', { bubbles: true, cancelable: true }));
    await new Promise(r2 => setTimeout(r2, 30));
  });
  eq(D().returns.length, returnsBefore + 1, 'مرتجع واحد من الشاشة رغم الإرسال المزدوج');
  eq(D().products.find((p: any) => p.id === 'p1').currentStock, stockBefore + 1, 'مخزون المرتجع +١ مرة');
  await app2.unmount();
}

// ── ٣) تصدير/استيراد وإعادة فتح: المفتاح المحفوظ يفضل حاجبًا ─────────────
{
  const storage: any = await import('../../src/db/storage');
  const statement: any = await import('../../src/lib/statement');
  const balBefore = statement.customerBalance('c1', D());
  const countsBefore = [D().customers.length, D().invoices.length, D().collections.length,
    D().expenses.length, D().payments.length, D().returns.length];
  const exported = storage.buildCompleteBackup(D());
  ok(JSON.stringify(exported).includes('form-col-new'), 'مفتاح النموذج يسافر في التصدير الشامل');
  const imp = await storage.importFromData(JSON.parse(JSON.stringify(exported)),
    { acknowledgeMissing: true, acknowledgeLocks: true });
  eq(imp.success, true, 'استيراد النسخة: ' + imp.message);
  eq(JSON.stringify([D().customers.length, D().invoices.length, D().collections.length,
    D().expenses.length, D().payments.length, D().returns.length]), JSON.stringify(countsBefore),
    'أعداد ثابتة بعد التصدير/الاستيراد');
  eq(statement.customerBalance('c1', D()), balBefore, 'رصيد العميل ثابت بعد الاستيراد: ' + balBefore);
  const app3 = await renderApp();
  let dupRes: any;
  await app3.act(async () => {
    dupRes = app3.ctx().addCollection(
      { customerId: 'c1', customerName: 'عميل أول', amount: 100, date: '2026-12-02', notes: '', requestId: 'form-col-new' },
      { asAdvance: true });
  });
  eq(dupRes, 'duplicate', 'نفس مفتاح النموذج محجوب بعد إعادة الفتح والاستيراد');
  await app3.unmount();
}

// ── ٤) تداخلات غير متزامنة: استيراد/مسح/تفعيل/نقل ترخيص ─────────────────
{
  const storage: any = await import('../../src/db/storage');
  const incoming = makeData({
    customers: [{ id: 'c9', name: 'مستورد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 777, createdAt: now, updatedAt: now }],
    settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: profitHash }
  });
  const imp = await Promise.all([
    storage.importFromData(JSON.parse(JSON.stringify(incoming)), { acknowledgeMissing: true, acknowledgeLocks: true }),
    storage.importFromData(JSON.parse(JSON.stringify(incoming)), { acknowledgeMissing: true, acknowledgeLocks: true })]);
  eq(imp.filter((x: any) => x.success).length, 1, 'استيراد متزامن واحد ينجح');
  eq(D().customers.map((c: any) => c.id).join(','), 'c9', 'بيانات المستورد مرة واحدة');
  const sb = storage.listSafetyBackups().find((b: any) => b.kind === 'pre-import');
  ok(sb, 'نسخة أمان قبل الاستيراد موجودة');
  const sbRaw = (globalThis as any).localStorage.getItem(sb.key) || '';
  ok(!sbRaw.includes('"c9"') || sbRaw.includes('c1'), 'نسخة قبل الاستيراد لا تحمل المستورد وحده');

  const app4 = await renderApp();
  await app4.act(async () => {
    app4.ctx().addExpense({ category: 'نقل', amount: 30, date: '2026-12-02', note: '', requestId: 'form-exp-wipe' });
  });
  alerts.length = 0;
  let wipeRes: any;
  await app4.act(async () => {
    wipeRes = await Promise.all([app4.ctx().clearAllData('987654', 'حذف'), app4.ctx().clearAllData('987654', 'حذف')]);
  });
  eq(JSON.stringify(wipeRes), JSON.stringify([true, true]), 'مسح مزدوج نفس النتيجة');
  eq(alerts.filter(a => a.includes('تم حذف جميع البيانات')).length, 1, 'تنفيذ مسح واحد');
  eq(D().expenses.length + D().customers.length, 0, 'البيانات اتمسحت مرة');
  eq(storage.listSafetyBackups().filter((b: any) => b.kind === 'pre-wipe').length, 1, 'نسخة قبل مسح واحدة');
  // تفعيل متزامن: تحقق واحد (محاكاة Electron هنا فقط حتى لا تكسر تحميل البيانات)
  W().electronAPI = {
    licenseValidate: async () => {
      licenseValidateCalls++;
      await new Promise(r2 => setTimeout(r2, 20));
      return { valid: true, type: 'permanent', message: 'ترخيص دائم صالح' };
    }
  };
  let actRes: any;
  await app4.act(async () => {
    actRes = await Promise.all([
      app4.ctx().activateLicenseSecure('AGRI2.payload.sig', 'MACHINE-1'),
      app4.ctx().activateLicenseSecure('AGRI2.payload.sig', 'MACHINE-1')]);
  });
  eq(actRes[0].ok && actRes[1].ok, true, 'تفعيل مزدوج نفس النجاح');
  eq(licenseValidateCalls, 1, 'تحقق تفعيل واحد رغم الضغطتين');
  eq(D().license.activated, true, 'الترخيص مفعّل');
  await app4.unmount();

  // إصدار/استعمال رمز نقل عبر قفل الجاري: رمز واحد ونقلة واحدة
  const ks: any = await import('../../src/lib/keystoreBridge');
  let device = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  ks.keystoreIo.isAvailable = async () => ({ available: true, level: 'tee' });
  ks.keystoreIo.sign = async (p: string) => {
    await new Promise(r2 => setTimeout(r2, 3));
    return crypto.sign('sha256', Buffer.from(p), device.privateKey).toString('base64');
  };
  ks.keystoreIo.verify = async (p: string, s: string) => {
    try { return crypto.verify('sha256', Buffer.from(p), device.publicKey, Buffer.from(s, 'base64')); }
    catch { return false; }
  };
  ks.keystoreIo.publicKey = async () => device.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  ks.keystoreIo.appSignature = async () => 'cert-A';
  const lic: any = await import('../../src/lib/mobileLicense');
  const tr: any = await import('../../src/lib/licenseTransfer');
  const { runOnceInFlight } = await import('../../src/lib/duplicateWrite');
  const docFiles = new Map<string, string>();
  lic.transferLedgerIo.readFile = async () => docFiles.get('agri-plus-license-transfers.json') ?? null;
  lic.transferLedgerIo.writeFile = async (d: string) => { await new Promise(r2 => setTimeout(r2, 3)); docFiles.set('agri-plus-license-transfers.json', d); };
  tr.licenseTransferIo.readFile = async (n: string) => docFiles.get(n) ?? null;
  tr.licenseTransferIo.writeFile = async (n: string, d: string) => { await new Promise(r2 => setTimeout(r2, 3)); docFiles.set(n, d); };
  const CODE = 'AGRI2.fake-payload.fake-signature';
  const issued: any = await Promise.all([
    runOnceInFlight('issue-license-transfer', () => tr.issueLicenseTransferToken({ code: CODE, fromMachineId: 'HW-A' })),
    runOnceInFlight('issue-license-transfer', () => tr.issueLicenseTransferToken({ code: CODE, fromMachineId: 'HW-A' }))]);
  eq(issued[0].token, issued[1].token, 'إصدار نقل مزدوج = نفس الرمز');
  eq(await lic.licenseTransfersUsed(CODE), 1, 'نقلة واحدة محسوبة لا اثنتين');
  const token = issued[0].token;
  docFiles.clear();
  device = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const redeemed: any = await Promise.all([
    runOnceInFlight('redeem-license-transfer', () => tr.redeemLicenseTransferToken({ token, code: CODE })),
    runOnceInFlight('redeem-license-transfer', () => tr.redeemLicenseTransferToken({ token, code: CODE }))]);
  eq(redeemed[0].ok && redeemed[1].ok, true, 'استعمال نقل مزدوج نفس النتيجة بلا استهلاك مزدوج');
}


// ── ٥) بقايا عدائية: مفتاح إنشاء ثابت + سجل محفوظ + بصمة قانونية ────────
{
  const { payloadFingerprint, runOnceInFlight: runOnce, InFlightBusyError } =
    await import('../../src/lib/duplicateWrite');
  // بصمة قانونية: صيغ مكافئة واحدة، واختلاف فعلي مختلف (ضابط سلبي)
  eq(payloadFingerprint([{ amount: 50, date: '2026-12-02' }, { asAdvance: false }]),
    payloadFingerprint([{ date: '2026/12/2', amount: '٥٠' }]), 'بصمة: ترتيب/مبلغ نصي عربي/خيار false/تاريخ');
  eq(payloadFingerprint([{ items: [{ productId: 'p1', quantity: 1 }, { productId: 'p2', quantity: 2 }] }]),
    payloadFingerprint([{ items: [{ quantity: '2', productId: 'p2' }, { quantity: 1, productId: 'p1' }] }]),
    'بصمة: ترتيب بنود وكمية نصية');
  ok(payloadFingerprint([{ amount: 50 }]) !== payloadFingerprint([{ amount: 51 }]), 'بصمة: مبلغ مختلف مختلف');
  ok(payloadFingerprint([{ phone: '0100' }]) !== payloadFingerprint([{ phone: 100 }]),
    'بصمة: هاتف نصي ما يتحوّلش رقمًا');
  ok(payloadFingerprint([{ customerId: 'c1', amount: 50 }])
    !== payloadFingerprint([{ customerId: 'c2', amount: 50 }]), 'بصمة: عميل مختلف مختلف');

  // runOnceInFlight: متطابق = تنفيذ واحد، مختلف متزامن = رفض مشغول صريح
  let executions = 0;
  const slow = async (v: string) => { executions++; await new Promise(r2 => setTimeout(r2, 30)); return v; };
  const p1 = runOnce('residual-key', () => slow('أ'), ['أ']);
  const p2 = runOnce('residual-key', () => slow('أ'), ['أ']);
  let busyErr: any = null;
  const p3 = runOnce('residual-key', () => slow('ب'), ['ب']).catch((e: any) => { busyErr = e; return 'مشغول'; });
  eq(await p1, 'أ', 'جارٍ: الأولى تنفّذ'); eq(await p2, 'أ', 'جارٍ: المتطابقة نفس النتيجة');
  eq(await p3, 'مشغول', 'جارٍ: المختلفة لا تأخذ نجاح الأولى');
  ok(busyErr instanceof InFlightBusyError, 'جارٍ: رفض مشغول صريح النوع');
  eq(executions, 1, 'جارٍ: تنفيذ واحد فقط');
  eq(await runOnce('residual-key', () => slow('ب'), ['ب']), 'ب', 'جارٍ: بعد الانتهاء المختلفة تنفّذ');
  eq(executions, 2, 'جارٍ: تنفيذان متعاقبان مقصودان');

  const app5 = await renderApp();
  const run5 = async (fn: (c: any) => any) => {
    let res: any;
    await app5.act(async () => { res = fn(app5.ctx()); await new Promise(r2 => setTimeout(r2, 5)); });
    return res;
  };
  const custA = { name: 'عميل بقايا', phone: '', address: '', region: '', notes: '', status: 'active',
    openingBalance: 5000, openingBalanceDate: '2026-12-01', requestId: 'form-cust-A' };
  r = await run5(c => c.addCustomer({ ...custA }));
  eq(r, true, 'بقايا: عميل أُنشئ');
  const cA = D().customers.find((x: any) => x.name === 'عميل بقايا');
  eq(cA.creationRequestId, 'form-cust-A', 'مفتاح إنشاء العميل مختوم');
  // نفس المفتاح لنوع تاني ما يتحجبش غلط (ضابط سلبي عبر الأنواع)
  r = await run5(c => c.addExpense({ category: 'نقل', amount: 30, date: '2026-12-02', note: '', requestId: 'form-cust-A' }));
  eq(r, true, 'نفس المفتاح لمصروف بعد عميل مسموح');
  // تعديل بمفتاح نموذج تعديل: مفتاح الإنشاء ثابت وإعادة الإنشاء محجوبة
  r = await run5(c => c.updateCustomer(cA.id, { phone: '0100', requestId: 'edit-cust-1' } as any));
  eq(r, true, 'تعديل عميل بمفتاح تعديل');
  eq(D().customers.find((x: any) => x.id === cA.id).creationRequestId, 'form-cust-A',
    'مفتاح إنشاء العميل ثابت بعد التعديل');
  eq(D().customers.find((x: any) => x.id === cA.id).requestId, 'form-cust-A',
    'مفتاح تعديل ما بقاش مفتاح إنشاء');
  r = await run5(c => c.addCustomer({ ...custA }));
  eq(r, 'duplicate', 'إعادة نموذج إنشاء العميل بعد تعديله محجوبة');
  eq(D().customers.filter((x: any) => x.name === 'عميل بقايا').length, 1, 'عميل بقايا واحد');
  r = await run5(c => c.updateCustomer(cA.id, { phone: '0200', requestId: 'edit-cust-1' } as any));
  eq(r, 'duplicate', 'نفس مفتاح نموذج التعديل محجوب ولو بقيمة مختلفة');
  eq(D().customers.find((x: any) => x.id === cA.id).phone, '0100', 'الهاتف ما اتغيّرش بإعادة التعديل');

  r = await run5(c => c.addRepresentative({ name: 'مندوب بقايا', phone: '', company: 'ش', region: '', notes: '', status: 'active', openingBalance: 0, requestId: 'form-rep-A' }));
  eq(r, true, 'بقايا: مندوب أُنشئ');
  const rA = D().representatives.find((x: any) => x.name === 'مندوب بقايا');
  r = await run5(c => c.addProduct({ name: 'صنف بقايا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, category: 'pesticide', notes: '', requestId: 'form-prod-A' }));
  eq(r, true, 'بقايا: صنف أُنشئ');
  const pA = D().products.find((x: any) => x.name === 'صنف بقايا');
  const receiptA = { representativeId: rA.id, representativeName: 'مندوب بقايا', date: '2026-12-02',
    items: [{ productId: pA.id, productName: 'صنف بقايا', quantity: 20, unitCost: 60 }],
    notes: '', paidAmount: 0, requestId: 'form-rcpt-A' };
  r = await run5(c => c.addStockReceipt(JSON.parse(JSON.stringify(receiptA))));
  eq(r, true, 'بقايا: استلام أُنشئ');
  eq(D().products.find((x: any) => x.id === pA.id).currentStock, 20, 'مخزون الاستلام ٢٠');
  const rcptA = D().stockReceipts.find((x: any) => x.creationRequestId === 'form-rcpt-A');
  ok(rcptA, 'مفتاح إنشاء الاستلام مختوم');
  r = await run5(c => c.updateStockReceipt(rcptA.id,
    { ...JSON.parse(JSON.stringify(receiptA)), requestId: 'edit-rcpt-1',
      items: [{ productId: pA.id, productName: 'صنف بقايا', quantity: 22, unitCost: 60 }] }));
  eq(r, true, 'تعديل استلام ٢٢');
  eq(D().stockReceipts.find((x: any) => x.id === rcptA.id).creationRequestId, 'form-rcpt-A',
    'مفتاح إنشاء الاستلام ثابت بعد التعديل');
  r = await run5(c => c.addStockReceipt(JSON.parse(JSON.stringify(receiptA))));
  eq(r, 'duplicate', 'إعادة نموذج إنشاء الاستلام بعد تعديله محجوبة');
  eq(D().products.find((x: any) => x.id === pA.id).currentStock, 22, 'مخزون الاستلام المعدّل بس');

  // فاتورة بلا مفتاح: مزدوجة بصيغ مكافئة محجوبة، وبمفتاح جديد متساوية مسموحة
  const invA = { customerId: cA.id, customerName: 'عميل بقايا',
    items: [{ productId: pA.id, productName: 'صنف بقايا', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, notes: '', date: '2026-12-03' };
  r = await run5(c => [
    c.addInvoice(JSON.parse(JSON.stringify(invA)), 0),
    c.addInvoice({ date: '2026-12-03', notes: '', total: '200', discount: 0, subtotal: 200,
      items: [{ total: 200, unitPrice: '100', quantity: '2', productName: 'صنف بقايا', productId: pA.id }],
      customerName: 'عميل بقايا', customerId: cA.id }, '0' as any, {})]);
  eq(JSON.stringify(r), JSON.stringify([true, false]), 'فاتورة بلا مفتاح مزدوجة بصيغ مكافئة محجوبة');
  eq(D().invoices.length, 1, 'فاتورة بقايا واحدة');
  eq(D().products.find((x: any) => x.id === pA.id).currentStock, 20, 'مخزون نقص ٢ مرة');
  const invRow = D().invoices[0];
  r = await run5(c => c.addInvoice(JSON.parse(JSON.stringify(invA)), 0, { requestId: 'form-inv-B' }));
  eq(r, true, 'فاتورة متساوية بنموذج جديد مسموحة فورًا');
  eq(D().invoices.length, 2, 'فاتورتا بقايا مقصودتان');
  eq(D().products.find((x: any) => x.id === pA.id).currentStock, 18, 'مخزون نقص ٢ تاني بالمقصودة');
  const invB = D().invoices.find((x: any) => x.creationRequestId === 'form-inv-B');
  ok(invB, 'مفتاح إنشاء الفاتورة مختوم');

  // مرتجع بلا مفتاح مزدوج محجوب؛ وبمفتاح ثم تعديل: الإنشاء ثابت
  const retA = { invoiceId: invRow.id, customerId: cA.id, customerName: 'عميل بقايا', date: '2026-12-03',
    items: [{ productId: pA.id, productName: 'صنف بقايا', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, total: 100, refundAmount: 0, notes: '' };
  r = await run5(c => [c.addReturn(JSON.parse(JSON.stringify(retA))),
    c.addReturn(JSON.parse(JSON.stringify(retA)), {})]);
  eq(JSON.stringify(r), JSON.stringify([true, false]), 'مرتجع بلا مفتاح مزدوج محجوب');
  eq(D().returns.length, 1, 'مرتجع بقايا واحد');
  eq(D().products.find((x: any) => x.id === pA.id).currentStock, 19, 'مخزون رجع ١ مرة');
  const retB2 = { ...retA, invoiceId: invB.id };
  r = await run5(c => c.addReturn(JSON.parse(JSON.stringify(retB2)), { requestId: 'form-ret-A' }));
  eq(r, true, 'مرتجع متساوٍ بنموذج جديد مسموح');
  const retRow = D().returns.find((x: any) => x.creationRequestId === 'form-ret-A');
  ok(retRow, 'مفتاح إنشاء المرتجع مختوم');
  r = await run5(c => c.updateReturn(retRow.id,
    { ...JSON.parse(JSON.stringify(retB2)), requestId: 'edit-ret-1',
      items: [{ productId: pA.id, productName: 'صنف بقايا', quantity: 2, unitPrice: 100, total: 200 }],
      subtotal: 200, total: 200 }));
  eq(r, true, 'تعديل مرتجع لكمية ٢');
  eq(D().returns.find((x: any) => x.id === retRow.id).creationRequestId, 'form-ret-A',
    'مفتاح إنشاء المرتجع ثابت بعد التعديل الاستبدالي');
  r = await run5(c => c.addReturn(JSON.parse(JSON.stringify(retB2)), { requestId: 'form-ret-A' }));
  eq(r, false, 'إعادة نموذج إنشاء المرتجع بعد تعديله محجوبة');
  eq(D().returns.length, 2, 'مرتجعان فقط');

  // مرتجع مندوب + دفعة + تسوية: تعديل لا يدهس الإنشاء
  const rrA = { representativeId: rA.id, representativeName: 'مندوب بقايا', date: '2026-12-03',
    items: [{ productId: pA.id, productName: 'صنف بقايا', quantity: 1, unitCost: 60, total: 60 }],
    totalValue: 60, notes: '', requestId: 'form-rr-A' };
  r = await run5(c => c.addRepresentativeReturn(JSON.parse(JSON.stringify(rrA))));
  eq(r, true, 'مرتجع مندوب بقايا أُنشئ');
  const rrRow = D().representativeReturns.find((x: any) => x.creationRequestId === 'form-rr-A');
  r = await run5(c => c.updateRepresentativeReturn(rrRow.id,
    { ...JSON.parse(JSON.stringify(rrA)), requestId: 'edit-rr-1',
      items: [{ productId: pA.id, productName: 'صنف بقايا', quantity: 2, unitCost: 60, total: 120 }], totalValue: 120 }));
  eq(r, true, 'تعديل مرتجع مندوب لكمية ٢');
  eq(D().representativeReturns.find((x: any) => x.id === rrRow.id).creationRequestId, 'form-rr-A',
    'مفتاح إنشاء مرتجع المندوب ثابت بعد التعديل');
  r = await run5(c => c.addRepresentativeReturn(JSON.parse(JSON.stringify(rrA))));
  eq(r, 'duplicate', 'إعادة نموذج إنشاء مرتجع المندوب محجوبة');

  const payA = { representativeId: rA.id, representativeName: 'مندوب بقايا', amount: 200,
    date: '2026-12-03', notes: '', kind: 'cash', requestId: 'form-pay-A' };
  r = await run5(c => c.addPayment({ ...payA }));
  eq(r, true, 'دفعة بقايا أُنشئت');
  const payRow = D().payments.find((x: any) => x.creationRequestId === 'form-pay-A');
  r = await run5(c => c.updatePayment(payRow.id, { ...payA, amount: 210, requestId: 'edit-pay-1' }));
  eq(r, true, 'تعديل دفعة ٢١٠');
  eq(D().payments.find((x: any) => x.id === payRow.id).creationRequestId, 'form-pay-A',
    'مفتاح إنشاء الدفعة ثابت بعد التعديل');
  r = await run5(c => c.addPayment({ ...payA }));
  eq(r, 'duplicate', 'إعادة نموذج إنشاء الدفعة بعد تعديلها محجوبة');
  // دفعة بلا مفتاح مزدوجة بصيغة مبلغ نصية محجوبة، وبمفتاح جديد متساوية مسموحة
  r = await run5(c => [
    c.addPayment({ representativeId: rA.id, representativeName: 'مندوب بقايا', amount: 75, date: '2026-12-03', notes: '', kind: 'cash' }),
    c.addPayment({ kind: 'cash', notes: '', date: '2026-12-03', amount: '75', representativeName: 'مندوب بقايا', representativeId: rA.id } as any)]);
  eq(JSON.stringify(r), JSON.stringify([true, false].map(x => x === true ? true : 'duplicate')),
    'دفعة بلا مفتاح مزدوجة بصيغة مكافئة محجوبة');
  r = await run5(c => c.addPayment({ representativeId: rA.id, representativeName: 'مندوب بقايا', amount: 75, date: '2026-12-03', notes: '', kind: 'cash', requestId: 'form-pay-B' }));
  eq(r, true, 'دفعة متساوية بنموذج جديد مسموحة فورًا');
  eq(sum(D().payments, (x: any) => x.amount), 210 + 75 + 75, 'دفعات بقايا ٣٦٠');

  const setA = { customerId: cA.id, customerName: 'عميل بقايا', amount: 70, date: '2026-12-03', notes: '', requestId: 'form-set-A' };
  r = await run5(c => c.addCustomerSettlement({ ...setA }));
  eq(r, true, 'تسوية بقايا أُنشئت');
  const setRow = D().customerSettlements.find((x: any) => x.creationRequestId === 'form-set-A');
  r = await run5(c => c.updateCustomerSettlement(setRow.id, { ...setA, amount: 80, requestId: 'edit-set-1' }));
  eq(r, true, 'تعديل تسوية ٨٠');
  eq(D().customerSettlements.find((x: any) => x.id === setRow.id).creationRequestId, 'form-set-A',
    'مفتاح إنشاء التسوية ثابت بعد التعديل');
  r = await run5(c => c.addCustomerSettlement({ ...setA }));
  eq(r, 'duplicate', 'إعادة نموذج إنشاء التسوية بعد تعديلها محجوبة');
  eq(sum(D().customerSettlements, (x: any) => x.amount), 80, 'تسوية ٨٠ مرة');

  // مصروف: تعديلات متطابقة/صيغ مكافئة محجوبة، متناوبة مقصودة تمر
  r = await run5(c => c.addExpense({ category: 'نقل', amount: 40, date: '2026-12-03', note: '', requestId: 'form-exp-A' }));
  eq(r, true, 'مصروف بقايا أُنشئ');
  const expRow = D().expenses.find((x: any) => x.creationRequestId === 'form-exp-A');
  r = await run5(c => c.updateExpense(expRow.id,
    { category: 'نقل', amount: 45, date: '2026-12-03', note: '', requestId: 'edit-exp-1' } as any));
  eq(r, true, 'تعديل مصروف ٤٥');
  eq(D().expenses.find((x: any) => x.id === expRow.id).creationRequestId, 'form-exp-A',
    'مفتاح إنشاء المصروف ثابت بعد التعديل');
  const auditExp = D().auditLogs.length;
  r = await run5(c => [
    c.updateExpense(expRow.id, { category: 'نقل', amount: 45, date: '2026-12-03', note: '' }),
    c.updateExpense(expRow.id, { note: ' ', date: '2026/12/3', amount: '٤٥', category: 'نقل' } as any),
    c.addExpense({ category: 'نقل', amount: 40, date: '2026-12-03', note: '', requestId: 'form-exp-A' })]);
  eq(JSON.stringify(r), JSON.stringify(['duplicate', 'duplicate', 'duplicate']),
    'تعديل مصروف متطابق/مكافئ وإعادة إنشائه محجوبة');
  eq(D().auditLogs.length, auditExp, 'بلا سطور تدقيق مكررة للمصروف');
  r = await run5(c => [
    c.updateExpense(expRow.id, { category: 'نقل', amount: 46, date: '2026-12-03', note: '' }),
    c.updateExpense(expRow.id, { category: 'نقل', amount: 45, date: '2026-12-03', note: '' })]);
  eq(JSON.stringify(r), JSON.stringify([true, true]), 'تصحيح متناوب ٤٥←٤٦←٤٥ مقصود يمر');

  // تحصيل: حذف ثم إعادة نفس المفتاح لا تبعثه
  r = await run5(c => c.addCollection(
    { customerId: cA.id, customerName: 'عميل بقايا', amount: 100, date: '2026-12-03', notes: '', requestId: 'form-col-A' },
    { asAdvance: true }));
  eq(r, true, 'تحصيل بقايا أُنشئ');
  const colRow = D().collections.find((x: any) => x.creationRequestId === 'form-col-A');
  ok(colRow, 'مفتاح إنشاء التحصيل مختوم');
  r = await run5(c => c.deleteCollection(colRow.id));
  eq(r, true, 'حذف تحصيل بقايا');
  r = await run5(c => [
    c.addCollection({ customerId: cA.id, customerName: 'عميل بقايا', amount: 100, date: '2026-12-03', notes: '', requestId: 'form-col-A' }, { asAdvance: true }),
    c.deleteCollection(colRow.id)]);
  eq(JSON.stringify(r), JSON.stringify(['duplicate', 'duplicate']),
    'حذف ثم إعادة إنشاء/حذف بنفس الهوية محجوبة');
  eq(D().collections.filter((x: any) => x.creationRequestId === 'form-col-A').length, 0,
    'التحصيل المحذوف ما اتبعثش');

  // أول مدة بلا مفتاح مزدوج = مستند واحد؛ بمفتاح ثم حذف = لا بعث
  const docsBefore = D().openingStockDocs.length;
  r = await run5(c => {
    const a = c.createOpeningDoc({ date: '2026-12-01', notes: 'بقايا' });
    const b = c.createOpeningDoc({ notes: 'بقايا', date: '2026-12-01' });
    return [a.id === b.id, D().openingStockDocs.length];
  });
  eq(JSON.stringify(r), JSON.stringify([true, docsBefore + 1]), 'مستند أول مدة بلا مفتاح مزدوج واحد');
  const draftId = D().openingStockDocs[D().openingStockDocs.length - 1].id;
  r = await run5(c => c.deleteOpeningDoc(draftId));
  eq(r.ok, true, 'حذف مسودة بقايا');
  r = await run5(c => c.createOpeningDoc({ date: '2026-12-01', notes: 'بقايا', requestId: 'form-open-A' }));
  const openDocId = r.id;
  ok(openDocId, 'مستند أول مدة بمفتاح أُنشئ');
  r = await run5(c => c.deleteOpeningDoc(openDocId));
  eq(r.ok, true, 'حذف مستند المفتاح');
  r = await run5(c => c.createOpeningDoc({ date: '2026-12-01', notes: 'بقايا', requestId: 'form-open-A' }));
  eq(r.id, '', 'إعادة مفتاح مستند محذوف لا تبعثه');
  eq(D().openingStockDocs.filter((x: any) => x.creationRequestId === 'form-open-A').length, 0,
    'مستند محذوف ما اتبعثش');
  // دفعة إضافية/جرد بلا مفتاح مزدوجة محجوبة
  r = await run5(c => c.createOpeningDoc({ date: '2026-12-01', requestId: 'form-open-B',
    lines: [{ id: 'olA', productId: pA.id, productName: 'صنف بقايا', unit: 'عبوة', quantity: 4, unitCost: 60, costKnown: true }] }));
  const openB = r.id;
  r = await run5(c => c.approveOpeningDoc(openB, { warningsSeen: true }));
  eq(r.ok, true, 'اعتماد مستند بقايا');
  const stockBeforeExtra = D().products.find((x: any) => x.id === pA.id).currentStock;
  const extraLines = [{ id: 'olB', productId: pA.id, productName: 'صنف بقايا', unit: 'عبوة', quantity: 2, unitCost: 60, costKnown: true }];
  r = await run5(c => [c.addOpeningExtraLot(openB, JSON.parse(JSON.stringify(extraLines))),
    c.addOpeningExtraLot(openB, JSON.parse(JSON.stringify(extraLines)))]);
  eq(r[0].ok, true, 'دفعة إضافية بلا مفتاح أولى');
  eq(r[1].duplicate, true, 'دفعة إضافية بلا مفتاح مزدوجة محجوبة');
  eq(D().products.find((x: any) => x.id === pA.id).currentStock, stockBeforeExtra + 2,
    'مخزون الدفعة الإضافية +٢ مرة');
  const takeRows = [{ productId: pA.id, newQty: stockBeforeExtra + 5, unitCost: 60 }];
  r = await run5(c => [c.addOpeningStocktake(openB, JSON.parse(JSON.stringify(takeRows))),
    c.addOpeningStocktake(openB, JSON.parse(JSON.stringify(takeRows)))]);
  eq(r[0].ok, true, 'جرد بلا مفتاح أول');
  eq(r[1].duplicate, true, 'جرد بلا مفتاح مزدوج محجوب');
  eq(D().products.find((x: any) => x.id === pA.id).currentStock, stockBeforeExtra + 5,
    'مخزون الجرد مرة واحدة');

  // «مسدد الآن» بمفتاح تعديل محفوظ على التحصيل والسجل
  const invUpdA = { customerId: cA.id, customerName: 'عميل بقايا',
    items: [{ productId: pA.id, productName: 'صنف بقايا', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, notes: 'تعديل١', date: '2026-12-03' };
  const colSumBefore = sum(D().collections, (x: any) => x.amount);
  r = await run5(c => c.updateInvoice(invRow.id, JSON.parse(JSON.stringify(invUpdA)),
    { paidNow: 30, paidDate: '2026-12-04', requestId: 'edit-inv-paid-1' }));
  eq(r, true, 'مسدد الآن بمفتاح تعديل');
  eq(sum(D().collections, (x: any) => x.amount), colSumBefore + 30, 'مسدد الآن ٣٠ مرة');
  ok(D().collections.some((x: any) => x.sourceRequestId === 'edit-inv-paid-1'),
    'تحصيل مسدد الآن شايل مفتاح نموذج التعديل');
  r = await run5(c => c.updateInvoice(invRow.id,
    { ...JSON.parse(JSON.stringify(invUpdA)), notes: 'تعديل٢' },
    { paidNow: 30, paidDate: '2026-12-04', requestId: 'edit-inv-paid-1' }));
  eq(r, 'duplicate', 'نفس مفتاح تعديل مسدد الآن محجوب ولو تغيّرت الملاحظة');
  eq(sum(D().collections, (x: any) => x.amount), colSumBefore + 30, 'بلا تحصيل ثانٍ');
  await app5.unmount();

  // إعادة فتح: السجل المحفوظ يحجب التعديل المتطابق ومسدد الآن وإعادة الإنشاء
  const app6 = await renderApp();
  const run6 = async (fn: (c: any) => any) => {
    let res: any;
    await app6.act(async () => { res = fn(app6.ctx()); await new Promise(r2 => setTimeout(r2, 5)); });
    return res;
  };
  const auditReopen = D().auditLogs.length;
  const stockReopen = D().products.find((x: any) => x.id === pA.id).currentStock;
  r = await run6(c => [
    c.updateExpense(expRow.id, { category: 'نقل', amount: 45, date: '2026-12-03', note: '' }),
    c.updateInvoice(invRow.id, JSON.parse(JSON.stringify(invUpdA)),
      { paidNow: 30, paidDate: '2026-12-04', requestId: 'edit-inv-paid-1' }),
    c.updateInvoice(invRow.id, JSON.parse(JSON.stringify(invUpdA)),
      { paidNow: 30, paidDate: '2026-12-04' }),
    c.addCustomer({ ...custA }),
    c.addPayment({ ...payA })]);
  eq(JSON.stringify(r), JSON.stringify(['duplicate', 'duplicate', 'duplicate', 'duplicate', 'duplicate']),
    'بعد إعادة الفتح: تعديل/مسدد الآن/إعادة إنشاء محجوبة');
  eq(D().auditLogs.length, auditReopen, 'بلا تدقيق مكرر بعد إعادة الفتح');
  eq(D().products.find((x: any) => x.id === pA.id).currentStock, stockReopen,
    'بلا حركة مخزون مكررة بعد إعادة الفتح');
  eq(sum(D().collections, (x: any) => x.amount), colSumBefore + 30, 'مسدد الآن ثابت بعد إعادة الفتح');
  // صيغة مختلفة بلا مفتاح ونفس مسدد الآن: تأكد صريح — إلغاء يمنع، تأكيد يمر
  confirmAnswer = false;
  r = await run6(c => c.updateInvoice(invRow.id,
    { ...JSON.parse(JSON.stringify(invUpdA)), notes: 'تعديل٣' },
    { paidNow: 30, paidDate: '2026-12-04' }));
  eq(r, false, 'مسدد الآن مكرر بلا مفتاح وإلغاء التأكيد يمنعه');
  eq(sum(D().collections, (x: any) => x.amount), colSumBefore + 30, 'بلا تحصيل بعد إلغاء التأكيد');
  confirmAnswer = true;
  r = await run6(c => c.updateInvoice(invRow.id,
    { ...JSON.parse(JSON.stringify(invUpdA)), notes: 'تعديل٣' },
    { paidNow: 30, paidDate: '2026-12-04' }));
  eq(r, true, 'مسدد الآن ثانٍ بتأكيد صريح مقصود يمر');
  eq(sum(D().collections, (x: any) => x.amount), colSumBefore + 60, 'تحصيلان مقصودان ٦٠');
  r = await run6(c => c.updateInvoice(invRow.id,
    { ...JSON.parse(JSON.stringify(invUpdA)), notes: 'تعديل٤' },
    { paidNow: 30, paidDate: '2026-12-04', requestId: 'edit-inv-paid-2' }));
  eq(r, true, 'مسدد الآن بنموذج جديد يمر بلا تأكيد');
  eq(sum(D().collections, (x: any) => x.amount), colSumBefore + 90, 'ثلاث دفعات مقصودة ٩٠');
  // تعديل فاتورة/صنف/مندوب بمفتاح تعديل: الإنشاء ثابت وإعادة الإنشاء محجوبة
  r = await run6(c => c.updateInvoice(invB.id,
    { ...JSON.parse(JSON.stringify(invA)), notes: 'تعديل فاتورة ب' },
    { requestId: 'edit-inv-B-1' }));
  eq(r, true, 'تعديل فاتورة ب بمفتاح تعديل');
  eq(D().invoices.find((x: any) => x.id === invB.id).creationRequestId, 'form-inv-B',
    'مفتاح إنشاء الفاتورة ثابت بعد التعديل');
  r = await run6(c => [
    c.addInvoice(JSON.parse(JSON.stringify(invA)), 0, { requestId: 'form-inv-B' }),
    c.updateProduct(pA.id, { salePrice: 111, requestId: 'edit-prod-1' } as any),
    c.updateRepresentative(rA.id, { phone: '0111', requestId: 'edit-rep-1' } as any)]);
  eq(JSON.stringify(r), JSON.stringify([false, true, true]),
    'إعادة إنشاء فاتورة محجوبة وتعديل صنف/مندوب يمر');
  eq(D().products.find((x: any) => x.id === pA.id).creationRequestId, 'form-prod-A',
    'مفتاح إنشاء الصنف ثابت بعد التعديل');
  eq(D().representatives.find((x: any) => x.id === rA.id).creationRequestId, 'form-rep-A',
    'مفتاح إنشاء المندوب ثابت بعد التعديل');
  const stockApproveReplay = D().products.find((x: any) => x.id === pA.id).currentStock;
  r = await run6(c => c.approveOpeningDoc(openB, { warningsSeen: false }));
  eq(r.ok, false, 'اعتماد مستند معتمد بصيغة خيارات مختلفة مرفوض');
  eq(D().products.find((x: any) => x.id === pA.id).currentStock, stockApproveReplay,
    'مخزون الاعتماد ما اتضاعفش');
  await app6.unmount();

  // تصدير/استيراد: السجل ومفاتيح الإنشاء تسافر وترجع حاجبة
  const storage: any = await import('../../src/db/storage');
  const exported = storage.buildCompleteBackup(D());
  ok(Array.isArray(exported.requestLedger) && exported.requestLedger.length > 10,
    'سجل منع التكرار في التصدير الشامل: ' + (exported.requestLedger || []).length);
  ok(JSON.stringify(exported).includes('creationRequestId'), 'مفاتيح الإنشاء في التصدير');
  const imp2 = await storage.importFromData(JSON.parse(JSON.stringify(exported)),
    { acknowledgeMissing: true, acknowledgeLocks: true });
  eq(imp2.success, true, 'استيراد نسخة البقايا: ' + imp2.message);
  const app7 = await renderApp();
  let replay: any;
  await app7.act(async () => {
    replay = [
      app7.ctx().addCustomer({ ...custA }),
      app7.ctx().updateInvoice(invRow.id, JSON.parse(JSON.stringify(invUpdA)),
        { paidNow: 30, paidDate: '2026-12-04', requestId: 'edit-inv-paid-1' }),
      app7.ctx().addCollection(
        { customerId: cA.id, customerName: 'عميل بقايا', amount: 100, date: '2026-12-03', notes: '', requestId: 'form-col-A' },
        { asAdvance: true })];
  });
  eq(JSON.stringify(replay), JSON.stringify(['duplicate', 'duplicate', 'duplicate']),
    'بعد التصدير/الاستيراد: إنشاء/مسدد الآن/محذوف محجوبة');
  await app7.unmount();
}


console.log(`PASS E1033: ضغط مزدوج على كل أفعال الحفظ + بقايا عدائية — ${checks} فحصًا، أرقام ثابتة، نموذج جديد متساوٍ مسموح`);
