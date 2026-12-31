/** E1027: بنود 14+17+18 — حوارات وتسلسل في DOM/متجر حقيقي
 * (قاعدة اليقين أو التأكد). إثبات الجهاز نفسه يفضل مسمى جزئيًا:
 * الحوار هنا window.confirm الحقيقي للبرنامج داخل jsdom، لا أندرويد. */
import assert from 'node:assert';
import React from 'react';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';
import Expenses from '../../src/pages/Expenses';
import OpeningStock from '../../src/pages/OpeningStock';
(globalThis as any).React = React;
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: any, l: string) => { n++; assert.strictEqual(a, b, `${l}: ${a} !== ${b}`); };
const now = new Date().toISOString();
const today = new Date(); const iso = (d: Date) => d.toISOString().slice(0, 10);
const future = iso(new Date(today.getTime() + 30 * 86400000));
const todayStr = iso(today);

const shop = makeData({
  customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }],
  products: [
    { id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 5, createdAt: now },
    { id: 'p2', name: 'سماد', unit: 'شيكارة', purchasePrice: 200, salePrice: 300, currentStock: 0, createdAt: now }
  ],
  openingStockDocs: [],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'seed', date: '2026-01-01' }],
  expenses: [], auditLogs: []
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
const alerts: string[] = []; const confirms: string[] = [];
let confirmAnswer = true;
(globalThis as any).window.alert = (m: string) => alerts.push(String(m));
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return confirmAnswer; };
const doc = () => (globalThis as any).document;
const setInput = async (app: any, el: any, value: string) => {
  await app.act(async () => {
    const setter = Object.getOwnPropertyDescriptor((globalThis as any).window.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, value);
    el.dispatchEvent(new (globalThis as any).window.Event('input', { bubbles: true }));
    el.dispatchEvent(new (globalThis as any).window.Event('change', { bubbles: true }));
  });
};
const clickText = async (app: any, text: string) => {
  const btn = Array.from(doc().querySelectorAll('button')).find((b: any) => (b.textContent || '').includes(text));
  ok(btn, 'button exists: ' + text);
  await app.act(async () => { btn.click(); });
};

// ── 14: مصروف مستقبلي من الشاشة — إلغاء ثم متابعة، و2099 مرفوض ──
let app = await renderApp(Expenses);
const ctx: any = app.ctx();
await setInput(app, doc().querySelector('[data-num-input="1"]'), '500');
await setInput(app, doc().querySelector('[data-testid="expense-date"]'), future);
confirmAnswer = false;
await app.act(async () => { doc().querySelector('[data-testid="expense-save"]').click(); });
eq((savedData().expenses || []).length, 0, 'future expense cancelled saves nothing');
ok(confirms.some(c => c.includes('التاريخ في المستقبل') && c.includes(future)), 'future confirm shown with date');
confirmAnswer = true;
await app.act(async () => { doc().querySelector('[data-testid="expense-save"]').click(); });
eq((savedData().expenses || []).length, 1, 'future expense confirmed saves');
eq(savedData().expenses[0].amount, 500, 'future expense amount 500');
eq(savedData().expenses[0].date, future, 'future expense date kept');
// 2099 من المتجر: رفض مدى صريح بلا تأكيد
alerts.length = 0; confirms.length = 0;
let r2099: any;
await app.act(async () => { r2099 = ctx.addExpense({ category: 'نقل', amount: 10, date: '2099-01-01', note: '' }); });
eq(r2099, false, '2099 expense rejected');
ok(alerts.some(a => a.includes('2099') && a.includes('خارج المدى')), '2099 range message: ' + JSON.stringify(alerts));
eq(confirms.length, 0, '2099 no confirm dialog');
eq((savedData().expenses || []).length, 1, '2099 not saved');

// ── 18: تسلسل رسالة التكرار ──
alerts.length = 0;
let d1: any, d2: any, d3: any;
const dupExpense = { category: 'نقل', amount: 77, date: todayStr, note: 'تكرار' };
await app.act(async () => { d1 = ctx.addExpense({ ...dupExpense }); });
await app.act(async () => { d2 = ctx.addExpense({ ...dupExpense }); });
eq(d1, true, 'first expense saved');
eq(d2, 'duplicate', 'second identical blocked as duplicate');
ok(alerts.some(a => a.includes('اتسجلت مرة واحدة بالفعل') && a.includes('التانية ما اتسجلتش')),
  'duplicate message truthful: ' + JSON.stringify(alerts));
eq((savedData().expenses || []).filter((e: any) => e.amount === 77).length, 1, 'only one 77 expense');
// E1033: حفظ ناجح من مسار غير محروس (فاتورة) ما يمسحش ذاكرة التكرار —
// تسلسل أ-ب-أ كان بيسجّل أ مرتين. نفس المصروف داخل النافذة محجوب،
// ومن نموذج جديد بمفتاح جديد يتسجل فورًا (المقصود المتساوي عادي).
let inv: any;
await app.act(async () => {
  inv = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: todayStr,
    items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100 }, 100, { requestId: 'e1027-inv' });
});
eq(inv, true, 'invoice saved between duplicates');
await app.act(async () => { d3 = ctx.addExpense({ ...dupExpense }); });
eq(d3, 'duplicate', 'E1033: same expense after invoice save still blocked in window (A-B-A)');
eq((savedData().expenses || []).filter((e: any) => e.amount === 77).length, 1, 'one 77 expense after A-B-A');
await app.act(async () => { d3 = ctx.addExpense({ ...dupExpense, requestId: 'e1027-new-form' }); });
eq(d3, true, 'E1033: same expense from a new form key saves immediately');
eq((savedData().expenses || []).filter((e: any) => e.amount === 77).length, 2, 'two 77 expenses after intentional new form');
await app.unmount();

// ── 14ب: مستند أول مدة مستقبلي — إلغاء ثم اعتماد ووسم ظاهر ──
app = await renderApp(OpeningStock);
const ctx2: any = app.ctx();
let docId = '';
await app.act(async () => { docId = ctx2.createOpeningDoc({ date: future }).id; });
await app.act(async () => {
  ctx2.updateOpeningDoc(docId, { lines: [{ id: 'fl1', productId: 'p2', productName: 'سماد', unit: 'شيكارة',
    quantity: 3, unitCost: 200, costKnown: true, supplierCompany: '', representativeId: '', representativeName: '',
    batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي' }] });
});
confirmAnswer = false; confirms.length = 0;
let ap1: any;
await app.act(async () => { ap1 = ctx2.approveOpeningDoc(docId); });
eq(ap1.ok, false, 'future opening cancelled');
ok(confirms.some(c => c.includes('مستند أول مدة بتاريخ مستقبلي') && c.includes(future)), 'future opening confirm: ' + JSON.stringify({ap1, confirms, future}));
eq(savedData().products.find((p: any) => p.id === 'p2').currentStock, 0, 'future stock not added on cancel');
confirmAnswer = true;
let ap2: any;
await app.act(async () => { ap2 = ctx2.approveOpeningDoc(docId); });
eq(ap2.ok, true, 'future opening approved on confirm: ' + JSON.stringify(ap2));
eq(savedData().products.find((p: any) => p.id === 'p2').currentStock, 3, 'future stock 3 after approve');
const futureDoc = savedData().openingStockDocs.find((d: any) => d.id === docId);
eq(futureDoc.futureDate, true, 'future doc flagged');
await app.act(async () => { ctx2.refresh?.(); });
ok(doc().body.textContent.includes('تاريخ مستقبلي'), 'future badge visible in DOM');

// ── 17: زيادة جرد بلا تكلفة من الشاشة — تأكيد مسمى بالصنف ──
await clickText(app, 'فتح');
await clickText(app, 'تسوية جرد');
const qtyInput = Array.from(doc().querySelectorAll('input')).find((i: any) => i.placeholder === 'الرصيد الفعلي');
ok(qtyInput, 'stocktake qty input exists');
// رصيد p2 الحالي 3 من المستند المستقبلي؛ جرد 8 = زيادة 5 بلا تكلفة
eq(savedData().products.find((p: any) => p.id === 'p1').currentStock, 4, 'p1 stock 4 after sale');
await setInput(app, qtyInput, '8');
confirmAnswer = false; confirms.length = 0;
await clickText(app, 'تسجيل التسوية');
ok(confirms.some(c => c.includes('زيادة جرد بلا تكلفة') && c.includes('سماد')),
  'stocktake confirm names product: ' + JSON.stringify(confirms));
eq(savedData().products.find((p: any) => p.id === 'p2').currentStock, 3, 'cancelled stocktake saves nothing');
confirmAnswer = true;
await clickText(app, 'تسجيل التسوية');
eq(savedData().products.find((p: any) => p.id === 'p2').currentStock, 8, 'stocktake stock 8 after confirm');
ok((savedData().inventoryLayers || []).some((l: any) => l.productId === 'p2' && l.quantity === 5 && l.costUnknown === true),
  'unknown layer 5 saved after confirm');
// إغلاق/فتح: الأرقام من المحفوظ نفسه
const reopened = savedData();
eq(reopened.products.find((p: any) => p.id === 'p2').currentStock, 8, 'reopen stock 8');
eq((reopened.expenses || []).length, 3, 'reopen expenses 3');
await app.unmount();

console.log(`e1027-dialogs-dom-sequence: ${n} checks PASS`);
