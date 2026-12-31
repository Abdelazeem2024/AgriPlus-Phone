/** E254 (R31 / A-04 جزء أول): رفض حفظ تعديل الفاتورة ⇒ مفيش خروج من الشاشة كأنه نجح. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }], subtotal: 200, discount: 0, total: 200 } as any);
});
const invId = savedData().invoices[0].id;

// رفض: تعديل لعميل تاني بعد ما اتربط بتحصيل ⇒ مرفوض ويرجّع false
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 100, date: '2026-12-02', notes: '', invoiceId: invId } as any);
});
let rejected: any;
await app.act(async () => {
  rejected = store.updateInvoice(invId, { discount: 9999 } as any);
});
assert.strictEqual(rejected, false, 'الحفظ المرفوض بيرجّع false');
assert.strictEqual(Number(savedData().invoices[0].discount), 0, 'والفاتورة ما اتغيّرتش');

// نجاح: تعديل الكمية ⇒ true
let accepted: any;
await app.act(async () => {
  accepted = store.updateInvoice(invId, { items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }], subtotal: 100, discount: 0, total: 100 } as any);
});
assert.strictEqual(accepted, true, 'الحفظ الناجح بيرجّع true');
assert.strictEqual(Number(savedData().invoices[0].total), 100, 'والتعديل اتحفظ');

// الشاشة: التنقل بعد النجاح بس
const scr = readFileSync(new URL('../../src/pages/EditInvoice.tsx', import.meta.url), 'utf8');
assert.ok(/const saved = updateInvoice\(/.test(scr), 'الشاشة بتاخد نتيجة الحفظ');
assert.ok(/if \(saved !== true\) return;/.test(scr), 'وما بتنقلش لو الحفظ اترفض أو اتحجب كتكرار');
assert.ok(/\}, \{ paidNow: paid[^}]*requestId: formRequestId[^}]*\} as any\);\s*\n\s*if \(saved !== true\) return;[^\n]*\n\s*navigate\('\/invoices'\);/.test(scr),
  'والترتيب: فحص النتيجة قبل التنقل');
console.log('PASS E254: رفض حفظ التعديل ⇒ false والفاتورة ما اتغيّرتش والشاشة ما بتنقلش؛ والنجاح ⇒ true وتنقل');
