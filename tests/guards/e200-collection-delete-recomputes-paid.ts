/** E200: حذف التحصيل لازم يرجّع الحقل `paid` والرصيد — والترحيل عند التحميل مصدر واحد. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import * as invoicePayments from '../../src/lib/invoicePayments';
const { invoicePaidTotal, invoiceRemaining } = invoicePayments as any;
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] });
});
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }],
    subtotal: 1000, discount: 0, total: 1000, notes: '', date: '2026-12-02' });
});
const invoiceId = savedData().invoices[0].id;
await app.act(async () => { store.updateInvoice(invoiceId, {}, { paidNow: 300 }); });
let d = savedData();
assert.strictEqual((d.collections || []).length, 1, 'تحصيل 300 اتسجل');
assert.strictEqual(invoiceRemaining(d.invoices[0], d.collections), 700, 'المتبقي بعد تحصيل 300 = 700');
await app.act(async () => { store.deleteCollection(d.collections[0].id); });
d = savedData();
assert.strictEqual((d.collections || []).length, 0, 'التحصيل اتحذف');
assert.strictEqual(Number((d.invoices[0] as any).paid) || 0, 0, 'حقل paid لازم يتفضّى بعد حذف التحصيل');
assert.strictEqual(invoicePaidTotal(d.invoices[0], d.collections), 0, 'المسدد رجع صفر');
assert.strictEqual(invoiceRemaining(d.invoices[0], d.collections), 1000, 'المتبقي رجع 1000 — 300 جنيه مايتضيعوش');
await app.act(async () => {
  store.addCollection({ invoiceId, customerId: 'c1', customerName: 'عميل', amount: 1000, date: '2026-12-05', method: 'cash', notes: '' } as any);
});
d = savedData();
assert.strictEqual((d.collections || []).length, 1, 'تحصيل 1000 اتقبل بعد حذف الأول');
assert.strictEqual(invoiceRemaining(d.invoices[0], d.collections), 0, 'المتبقي صفر');
// الترحيل عند التحميل: paid قديم ⇒ صف تحصيل والحقل يتفضّى
assert.strictEqual(typeof (invoicePayments as any).migrateLegacyPaidField, 'function', 'ترحيل paid القديم لازم يكون موجود في المسار المشترك');
const migrateLegacyPaidField = (invoicePayments as any).migrateLegacyPaidField;
const legacy: any = migrateLegacyPaidField({ invoices: [{ ...d.invoices[0], paid: 300, total: 1000 }], collections: [] });
assert.strictEqual(legacy.collections.length, 1, 'الترحيل عمل صف تحصيل للـ300');
assert.strictEqual(legacy.collections[0].amount, 300, 'مبلغ الترحيل 300');
assert.strictEqual(Number(legacy.invoices[0].paid) || 0, 0, 'الحقل اتفضّى بعد الترحيل');
assert.strictEqual(invoicePaidTotal(legacy.invoices[0], legacy.collections), 300, 'المسدد بعد الترحيل 300 مش 600');
// R9: paid=50 مع تحصيل 200 (الفلوس الحقيقية 250) — الترحيل لازم يستخدم نفس
// معادلة invoicePaidTotal. الشرط القديم (gap>0) كان بيسقط الحالة ويصفّر الحقل ⇒
// الرصيد 800 بدل 750، وقبل الحفظة البرنامج كان بيدي رقمين لنفس العميل.
const mixed: any = migrateLegacyPaidField({
  invoices: [{ ...d.invoices[0], total: 1000, paid: 50 }],
  collections: [{ id: 'c-old', invoiceId: d.invoices[0].id, customerId: 'c1', customerName: 'عميل', amount: 200, date: '2026-12-03', method: 'cash', notes: '', createdAt: now }]
});
assert.strictEqual(invoicePaidTotal(mixed.invoices[0], mixed.collections), 250, `المسدد = 200 + 50 = 250 — طلع ${invoicePaidTotal(mixed.invoices[0], mixed.collections)}`);
assert.strictEqual(invoiceRemaining(mixed.invoices[0], mixed.collections), 750, `المتبقي = 750 — طلع ${invoiceRemaining(mixed.invoices[0], mixed.collections)}`);
assert.strictEqual(mixed.collections.length, 2, 'الترحيل ضاف صف للـ50');
assert.strictEqual(mixed.collections.find((c: any) => String(c.id).startsWith('legacy-paid-')).amount, 50, 'مبلغ صف الترحيل 50 مش −150');
assert.strictEqual(Number(mixed.invoices[0].paid) || 0, 0, 'الحقل اتفضّى بعد الترحيل');
console.log('PASS E200: حذف التحصيل رجّع paid=0 والمتبقي 1000، والترحيل حوّل الـpaid القديم لصف تحصيل مرة واحدة (وpaid=50 مع تحصيل 200 ⇒ مسدد 250 ومتبقي 750)');
