/**
 * E962 (قرار المالك ١٣ ديسمبر): «حذف» على مرتجع **ساري** مرفوض صريح — مايتحوّلش
 * إلغاء بصامت.
 *
 * المقاس على r59d: `deleteReturn` كان بينادي `cancelReturn(id, 'إلغاء (طلب حذف
 * قديم)')` ⇒ المستخدم يدوس «حذف» فيلاقي المرتجع «ملغي» بسبب مخترع مش هو اللي
 * كتبه، والفلوس/المخزون اتحركوا على سبب مش حقيقي. الصح: رفض + رسالة بتقول
 * البديل (تعديل الكمية/القيمة أو «إلغاء» بسبب).
 *
 * تحكّم إيجابي: الإلغاء نفسه لسه شغال لما المستخدم يطلبه بسبب — الحارس مش
 * بيمنع الإلغاء، بيمنع التحويل الصامت.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

console.log('E962 · قرار المالك · «حذف» على مرتجع ساري مرفوض وما بيتحوّلش إلغاء');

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
W().confirm = () => true;

const app = await renderApp();
const ctx: any = app.ctx();
const returns = () => savedData()?.returns || [];

let result: any = true;
await app.act(async () => { result = ctx.deleteReturn('ret-a1'); });
assert.strictEqual(result, false, 'deleteReturn على مرتجع ساري بيرجع false (رفض صريح)');
assert.strictEqual(returns().length, 1, 'والصف لسه في السجل');
const row = returns()[0];
assert.strictEqual(row.cancelledAt, undefined,
  `وما اتحوّلش إلغاء بصامت — cancelledAt = ${JSON.stringify(row.cancelledAt)}`);
assert.strictEqual(row.cancelReason, undefined, 'ومفيش سبب إلغاء مخترع — ' + JSON.stringify(row.cancelReason));
assert.ok(alerts.some(a => /مايتحذفش|ما بيتمسحش/.test(a) && /(إلغاء|الغِ)/.test(a)),
  'والرسالة بتشرح البديل (إلغاء بسبب) — اللي ظهر: ' + alerts.join(' | '));
const cancelAudit = (savedData()?.auditLogs || []).filter((l: any) => l.action === 'cancel' && l.entity === 'return');
assert.strictEqual(cancelAudit.length, 0, `ومفيش سطر إلغاء اتكتب من ورا المستخدم — لقيت ${cancelAudit.length}`);

// تحكّم إيجابي: الإلغاء الحقيقي (بسبب من المستخدم) لسه شغال
let cancelled = false;
await app.act(async () => { cancelled = ctx.cancelReturn('ret-a1', 'العميل رجّع البضاعة'); });
assert.strictEqual(cancelled, true, 'الإلغاء بطلب المستخدم لسه شغال');
assert.ok(returns()[0].cancelledAt, 'والصف بقى ملغي بتاريخ إلغاء');
assert.strictEqual(returns().length, 1, 'ولسه في السجل (ما اتمسحش)');

await app.unmount();
console.log('PASS E962: «حذف» على الساري مرفوض وما بيتحوّلش إلغاء بصامت، والإلغاء بطلب المستخدم شغال والصف بيفضل');
