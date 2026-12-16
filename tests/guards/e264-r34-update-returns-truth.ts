/**
 * E264 (R34، انحدار A-04 في r31): القيمة الراجعة من `updateInvoice` بتوصف اللي
 * حصل فعلاً. تعديل الخصم لوحده كان بيحفظ (١٠٠٠ ← ٩٠٠) ويرجّع **false** بلا سطر
 * تدقيق ⇒ الشاشة ما بتنقلش والموظف يفتكر إنه فشل والخصم محفوظ.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000, costAtSale: 10 }],
    subtotal: 1000, discount: 0, total: 1000, paid: 0, remaining: 1000, paymentMethod: 'cash', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

let res: any;
await app.act(async () => { res = store.updateInvoice('inv1', { discount: 100 } as any); });
assert.strictEqual(res, true, 'تعديل الخصم اترجع true (الحفظة حصلت فعلاً)');
const inv = savedData().invoices[0];
assert.strictEqual(Number(inv.discount), 100, 'والخصم اتحفظ ١٠٠');
assert.strictEqual(Number(inv.total), 900, 'والصافي ٩٠٠');
const audit = (savedData().auditLogs || []).filter((a: any) => a.entity === 'invoice' && a.entityId === 'inv1');
assert.ok(audit.length >= 1, `وفيه سطر تدقيق للتعديل — طلع ${audit.length}`);
assert.ok(audit.some((a: any) => /خصم/.test(String(a.details || ''))), 'وبيقول إنه تعديل خصم');

// والفشل الحقيقي لسه بيرجّع false وما بيحفظش
let rejected: any;
await app.act(async () => { rejected = store.updateInvoice('inv1', { discount: 5000 } as any); });
assert.strictEqual(rejected, false, 'خصم أكبر من المجموع ⇒ false');
assert.strictEqual(Number(savedData().invoices[0].discount), 100, 'والخصم ما اتغيّرش');
await app.unmount();
console.log('PASS E264: تعديل الخصم بيرجّع true وبيتسجل في التدقيق، والرفض الحقيقي false');
