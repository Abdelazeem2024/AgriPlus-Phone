/**
 * E960 (AGP-233): حارس التكرار (requestId) ما يحجبش إلغاء، وما يبلعش إعادة
 * مرتجع فشل حفظه.
 *
 * البند: «حارس التكرار ما زال يحجب إلغاء ويبتلع إعادة مرتجع فاشل الحفظ».
 * المقاس على r52 (قياس ٦، ١١:٢٢) حكم «مش عيب» لأن مفتاح التكرار بيتستهلك بعد
 * نجاح الحفظ بس، والإلغاء مسار تاني مش بيمر على المفتاح. الحارس بيثبّت الأربع
 * حقائق على المتجر الحقيقي:
 *
 *   ١) حفظ فاشل (كمية صفر) ما بيستهلكش المفتاح.
 *   ٢) إعادة المحاولة بنفس المفتاح بعد الفشل بتحفظ فعلاً (مرتجع واحد بس).
 *   ٣) الإلغاء بيمر — مش محجوب بالمفتاح.
 *   ٤) وبعد النجاح، نفس المفتاح ما بيعملش مرتجع تاني (الحماية لسه شغالة).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

console.log('E960 · AGP-233 · حارس التكرار: ما يحجبش إلغاء ولا يبلع إعادة مرتجع فاشل الحفظ');

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, paid: 0, remaining: 500, notes: '', createdAt: now, updatedAt: now }]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

const REQ = 'req-double-tap-1';
const goodReturn = {
  invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
  subtotal: 200, total: 200, refundAmount: 0, notes: ''
};
const returns = () => (savedData()?.returns || []);

// ── ١) حفظ فاشل: كمية صفر ⇒ مرفوض، والمفتاح لسه متستهلكش ────────────
let failed = true;
await app.act(async () => {
  failed = ctx.addReturn({ ...goodReturn, items: [{ ...goodReturn.items[0], quantity: 0, total: 0 }], subtotal: 0, total: 0 } as any,
    { requestId: REQ });
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(failed, false, 'مرتجع بكمية صفر مرفوض');
assert.strictEqual(returns().length, 0, 'ومفيش مرتجع اتسجل من المحاولة الفاشلة');
assert.ok(alerts.some(a => /أكبر من صفر/.test(a)), 'والرسالة بتقول الكمية لازم تكون أكبر من صفر — اللي ظهر: ' + alerts.join(' | '));

// ── ٢) نفس المفتاح بعد الفشل: لازم يحفظ فعلاً ────────────────────────
let ok = false;
await app.act(async () => {
  ok = ctx.addReturn({ ...goodReturn } as any, { requestId: REQ });
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(ok, true, 'إعادة المحاولة بنفس المفتاح بعد فشل الحفظ بتحفظ');
assert.strictEqual(returns().length, 1, `مرتجع واحد بس اتسجل — طلع ${returns().length}`);
const retId = returns()[0].id;

// ── ٣) الإلغاء بيمر: المفتاح ما بيحجبش مسار الإلغاء ──────────────────
let cancelled = false;
await app.act(async () => {
  cancelled = ctx.cancelReturn(retId, 'العميل غيّر رأيه', { cashReturned: false } as any);
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(cancelled, true, 'إلغاء المرتجع نجح — مش محجوب بحارس التكرار');
assert.ok(returns()[0].cancelledAt, 'والمرتجع عليه تاريخ إلغاء — ' + JSON.stringify(returns()[0].cancelledAt));

// ── ٤) وبعد النجاح، نفس المفتاح ما يعملش مرتجع تاني ─────────────────
let again = false;
await app.act(async () => {
  again = ctx.addReturn({ ...goodReturn } as any, { requestId: REQ });
  await new Promise(r => setTimeout(r, 40));
});
assert.strictEqual(again, false, 'النداء المكرر بيرجع false مع تنبيه صريح (B5/U-086: لا نجاح صامت)');
assert.strictEqual(returns().length, 1, `وما بيسجلش مرتجع تاني — العدد ${returns().length}`);

console.log('PASS E960: فشل الحفظ ما استهلكش المفتاح، والإعادة حفظت مرتجع واحد، والإلغاء مرّ، والمكرر ما زوّدش');
