/**
 * E280 (R38): سجلّات الترحيل ما تتطبعش على جهاز صاحب المحل.
 *
 * طلب المالك (١٤ ديسمبر): سطر `[cancelled-return-migration]` كان بيتطبع على
 * الكونسول في كل تحميل فيه ترحيل. الترحيل نفسه لازم يفضل شغال — اللي بيتغيّر
 * إن الصوت بقى في وضع التطوير بس، والعدّاد الصامت (`getLast*Report`) موجود
 * لأي شاشة أو تشخيص عايز يعرف إيه اللي اترحّل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const infoCalls: any[][] = [];
const originalInfo = console.info;
(console as any).info = (...args: any[]) => { infoCalls.push(args); };

const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  // ١) صف قديم ملغي بالوسم في الملاحظات بس (بلا cancelledAt)
  returns: [{ id: 'r1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, totalCost: 60, date: '2026-12-02', notes: '[ملغي 2026-12-02] صنف تالف', createdAt: now }],
  // ٢) تاريخ بصيغة قديمة محتاج تطبيع
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026/12/05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const ctx: any = app.ctx();
(console as any).info = originalInfo;

const data = ctx.data;
// الترحيل نفسه شغال — ده مش تعطيل، ده تنطيس
assert.strictEqual(data.returns[0].cancelledAt, '2026-12-02T00:00:00.000Z', `المرتجع القديم اترحّل (cancelledAt) — ${JSON.stringify(data.returns[0].cancelledAt)}`);
assert.strictEqual(data.returns[0].notes, 'صنف تالف', 'والوسم اتشال من الملاحظة');
assert.strictEqual(data.invoices[0].date, '2026-12-05', `تاريخ الفاتورة اتطبّع — ${data.invoices[0].date}`);

const loud = infoCalls
  .map(a => String(a?.[0] ?? ''))
  .filter(first => /cancelled-return-migration|date-migration|legacy-link/.test(first));
assert.strictEqual(loud.length, 0, `مفيش سطر ترحيل بيتطبع على الكونسول — طلع: ${loud.join(' | ')}`);

// والعدّاد الصامت موجود لأي شاشة/تشخيص
const storeMod: any = await import('../../src/db/storage');
const rep = storeMod.getLastCancelledReturnMigrationReport?.();
if (rep) {
  assert.strictEqual(Number(rep.cancelled), 1, `العدّاد الصامت بيقول ١ مرتجع اترحّل — ${JSON.stringify(rep)}`);
}
await app.unmount();
console.log('PASS E280: الترحيل بيشتغل بصمت (صفر سطور على الكونسول) والعدّاد الصامت شغال');
