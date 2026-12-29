/**
 * E962 (1.7.48، قرار المالك ٢٩ ديسمبر — يلغي قرار ١٣ ديسمبر): «حذف» على
 * مرتجع **ساري** بيحذف فعلًا بعكس كامل وتأكيد يسمّي العميل والمبلغ وسطر
 * تدقيق — وما بيتحوّلش إلغاء بصامت (العيب الأصلي على r59d).
 *
 * تحكّم إيجابي: الإلغاء نفسه لسه شغال جنب الحذف لما المستخدم يطلبه بسبب.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

console.log('E962 · قرار المالك ٢٩ ديسمبر · «حذف» على مرتجع ساري بيحذف بعكس كامل وما بيتحوّلش إلغاء');

const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-15T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now };
const activeReturn = { id: 'ret-a1', invoiceId: 'inv-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
  subtotal: 100, total: 100, refundAmount: 0, notes: '', createdAt: now, updatedAt: now };
const inv = { id: 'inv-1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
  subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, notes: '', createdAt: now, updatedAt: now };

const seed: any = makeData({ products: [{ ...prod }], customers: [{ ...cust }], invoices: [{ ...inv }], returns: [{ ...activeReturn }] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
const confirms: string[] = [];
W().confirm = (m: string) => { confirms.push(String(m)); return true; };

const app = await renderApp();
const ctx: any = app.ctx();
const returns = () => savedData()?.returns || [];
const stock = () => savedData().products.find((x: any) => x.id === 'p1').currentStock;

let result: any = false;
await app.act(async () => { result = ctx.deleteReturn('ret-a1'); });
assert.strictEqual(result, true, 'deleteReturn على مرتجع ساري بيحذف فعلًا (قرار ٢٩ ديسمبر)');
assert.strictEqual(returns().length, 0, 'والصف اتحذف من السجل');
assert.strictEqual(stock(), 9, 'والمخزون نقص بالوحدة المرتجعة ١٠←٩، طلع ' + stock());
const cancelAudit = (savedData()?.auditLogs || []).filter((l: any) => l.action === 'cancel' && l.entity === 'return');
assert.strictEqual(cancelAudit.length, 0, 'وما اتحوّلش إلغاء — مفيش سطر إلغاء');
const deleteAudit = (savedData()?.auditLogs || []).filter((l: any) => l.action === 'delete' && l.entity === 'return');
assert.strictEqual(deleteAudit.length, 1, 'وفيه سطر تدقيق حذف واحد');
assert.strictEqual(deleteAudit[0].amount, 100, 'بمبلغ المرتجع ١٠٠');
assert.ok(confirms.some(m => m.includes('عميل') && m.includes('100')),
  'وتأكيد الحذف سمّى العميل والمبلغ — اللي ظهر: ' + confirms.join(' | '));

// تحكّم إيجابي: الإلغاء نفسه لسه شغال جنب الحذف (مرتجع جديد ثم إلغاؤه بسبب)
await app.act(async () => {
  ctx.addReturn({ invoiceId: 'inv-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-03', notes: '',
    refundAmount: 0, total: 100,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }] });
});
const ret2 = returns()[0];
assert.ok(ret2, 'مرتجع جديد اتسجل بعد الحذف');
let cancelled = false;
await app.act(async () => { cancelled = ctx.cancelReturn(ret2.id, 'العميل رجع البضاعة'); });
assert.strictEqual(cancelled, true, 'الإلغاء بطلب المستخدم لسه شغال');
assert.ok(returns()[0].cancelledAt, 'والصف بقى ملغي بتاريخ إلغاء');
assert.strictEqual(returns().length, 1, 'ولسه في السجل (الإلغاء ما بيمسحش)');

await app.unmount();
console.log('PASS E962: «حذف» على الساري حذف بعكس مخزون ١٠←٩ وتدقيق ١٠٠ بلا تحويل لإلغاء، والإلغاء بطلب المستخدم شغال والصف بيفضل');
