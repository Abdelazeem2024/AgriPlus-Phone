/**
 * E425 (AGP-192 · A#3 · P-019): نجاح وهمي عند فشل الحفظ الفعلي.
 *
 * `persist` بترجّع نتيجة الحفظ، لكن `updateInvoice` (المسارين) و`addCollection`
 * و`deleteCollection` كانوا بيتجاهلوها ويرجّعوا `true` ⇒ الشاشة تقفل/تنقل
 * والمستخدم يشوف «تم»، والفاتورة/التحصيل زي ما هو على القرص.
 *
 * الحارس بيفشّل الكتابة المحلية فعليًا (زي مساحة ممتلئة) وبيقيس القيمة الراجعة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const cust = { id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now };
const invoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01', createdAt: now, updatedAt: now, status: 'active', discount: 0, subtotal: 1000, total: 1000, paid: 0, remaining: 1000,
  items: [{ id: 'l1', productId: 'p1', productName: 'يوريا', unit: 'شيكارة', quantity: 10, unitPrice: 100, total: 1000 }] };
const col = { id: 'col1', customerId: 'c1', customerName: 'أحمد', invoiceId: 'inv1', amount: 100, date: '2026-12-02', createdAt: now };

setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ customers: [cust], products: [prod], invoices: [invoice], collections: [col] })) } });
const W = () => (globalThis as any);
W().window.alert = () => {};
W().window.confirm = () => true;

const app = await renderApp();
const W2 = () => (globalThis as any);

// ── فشل حقيقي ومقيس: القرص بقى أحدث من الجلسة (جلسة تانية كتبت بعدنا) ──
// ده نفس سبب الرفض اللي بيحصل فعلاً على جهاز المستخدم، وبيرجّع false من saveData.
const disk: any = JSON.parse(W2().localStorage.getItem('agri-plus-data'));
disk.revision = Number(disk.revision || 0) + 5;
W2().localStorage.setItem('agri-plus-data', JSON.stringify(disk));

let updateOk: any, addOk: any, delOk: any;
await app.act(async () => { updateOk = app.ctx().updateInvoice('inv1', { notes: 'تعديل' } as any); await new Promise(r => setTimeout(r, 30)); });
await app.act(async () => { addOk = app.ctx().addCollection({ customerId: 'c1', invoiceId: 'inv1', amount: 50, date: '2026-12-05' } as any); await new Promise(r => setTimeout(r, 30)); });
await app.act(async () => { delOk = app.ctx().deleteCollection('col1'); await new Promise(r => setTimeout(r, 30)); });

assert.strictEqual(updateOk, false, 'تعديل الفاتورة مع فشل الحفظ لازم يرجّع false (الشاشة بتقفل على القيمة دي)');
assert.strictEqual(addOk, false, 'إضافة تحصيل مع فشل الحفظ لازم ترجّع false');
assert.strictEqual(delOk, false, 'حذف تحصيل مع فشل الحفظ لازم يرجّع false');

// ── تحكّم: بعد ما القرص يرجع متساوي مع الجلسة، الحفظ ينجح ويرجّع true ──
const disk2: any = JSON.parse(W2().localStorage.getItem('agri-plus-data'));
disk2.revision = 0;
W2().localStorage.setItem('agri-plus-data', JSON.stringify(disk2));
const app2 = await renderApp();
let okUpdate: any;
await app2.act(async () => { okUpdate = app2.ctx().updateInvoice('inv1', { notes: 'تعديل تاني' } as any); await new Promise(r => setTimeout(r, 30)); });
assert.strictEqual(okUpdate, true, 'والحفظ الناجح بيرجّع true (مش بنرجّع false على طول)');

await app.unmount();
await app2.unmount();
console.log('PASS e425: فشل الحفظ بيتقال للشاشة (false)، والنجاح true — مفيش «تم» كاذبة');
