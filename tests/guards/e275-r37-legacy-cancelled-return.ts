/**
 * E275 (R37 / A-07 للبيانات القديمة): مرتجع ملغي بالوسم القديم «[ملغي 2026-12-02] …»
 * بلا `cancelledAt` كان بيتحسب **ساري**: رصيد العميل ٨٠٠ بدل ١٠٠٠، وحذف الفاتورة
 * مرفوض «عليها ١ مرتجع مسجَّل». الترحيل عند التحميل بيحوّل الوسم لعلم حقيقي.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000, costAtSale: 60 }],
    subtotal: 1000, discount: 0, total: 1000, paid: 0, remaining: 1000, paymentMethod: 'cash', notes: '', createdAt: now, updatedAt: now }],
  returns: [{ id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    total: 200, totalCost: 120, notes: '[ملغي 2026-12-02] العميل رجّع البضاعة تاني', createdAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 50, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const storeMod: any = await import('../../src/db/storage');
const loaded: any = storeMod.loadData();
const rep: any = storeMod.getLastCancelledReturnMigrationReport();
const ret = (loaded.returns || [])[0];

assert.ok(ret.cancelledAt, 'المرتجع القديم خد cancelledAt من الوسم');
assert.ok(String(ret.cancelledAt).startsWith('2026-12-02'), `بتاريخ الوسم — طلع ${ret.cancelledAt}`);
assert.strictEqual(ret.cancelReason, 'العميل رجّع البضاعة تاني', `والسبب من باقي النص — طلع «${ret.cancelReason}»`);
assert.strictEqual(ret.notes, 'العميل رجّع البضاعة تاني', `والوسم اتشال من الملاحظات — طلعت «${ret.notes}»`);
assert.strictEqual(rep.cancelled, 1, `تقرير الترحيل بيعدّ واحد — طلع ${rep.cancelled}`);
assert.ok(rep.labels.length === 1 && /2026-12-02/.test(rep.labels[0]), 'والتقرير بيسمّي الصف وتاريخ الإلغاء');

(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const { customerBalance } = await import('../../src/lib/statement');
// الرصيد من بيانات المتجر (المحمَّلة بعد الترحيل) — التخزين بيتكتب عند أول حفظة
const liveData = () => ({ ...app.ctx().data });
assert.strictEqual(Number(customerBalance('c1', liveData())), 1000, `رصيد العميل ١٠٠٠ (المرتجع ملغي) — طلع ${customerBalance('c1', liveData())}`);
let del: any;
await app.act(async () => { del = app.ctx().deleteInvoice('inv1'); });
assert.strictEqual(del, true, 'وحذف الفاتورة بقى ممكن (الملغي مايمنعش)');
await app.unmount();
console.log('PASS E275: المرتجع القديم «[ملغي …]» اتحوّل لعلم حقيقي، الرصيد ١٠٠٠، وحذف الفاتورة اشتغل');
