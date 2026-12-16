/**
 * E930 (AGP-101 / P-049 / A-16): بوابات المتجر كانت بتقبل مراجع وهمية وفواتير/مرتجعات فاضية.
 *
 * المقاس في التقرير:
 *  ١) تحصيل «دفعة مقدمة» لعميل غير موجود بيمر ويتخزن يتيمًا.
 *  ٢) تحصيل «دفعة مقدمة» بمرجع فاتورة شارد بيتخزن بالمرجع.
 *  ٣) فاتورة لعميل غير موجود (أو موقوف) بتتحفظ.
 *  ٤) مرتجع بلا بنود بيمر بإجمالي صفر.
 *  ٥) مسترد سالب أو NaN بيصبح صفرًا بصامت.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
console.log('E930 · AGP-101 · بوابات المتجر: مراجع وهمية وفواتير فاضية');
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now };
const stopped = { id: 'c2', name: 'موقوف', phone: '', address: '', notes: '', openingBalance: 0, status: 'stopped', createdAt: now, updatedAt: now };

async function boot() {
  const seed = makeData({ products: [{ ...prod }], customers: [cust, stopped] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}
const invoice = (over: any = {}) => ({
  customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
  subtotal: 100, discount: 0, total: 100, notes: '', ...over
});

// ── ١) تحصيل «دفعة مقدمة» لعميل غير موجود ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addCollection({ customerId: 'ghost', customerName: 'وهمي', amount: 500, date: '2026-12-10', notes: '' } as any, { asAdvance: true });
  });
  assert.strictEqual(ok, false, 'تحصيل لعميل غير موجود لازم يترفض');
  assert.strictEqual((savedData().collections || []).length, 0, 'وماتخزنش يتيم');
  assert.ok(alerts.some(a => /لازم يكون لعميل موجود/.test(a)), `ورسالة بالسبب — ${alerts.join(' | ').slice(0, 130)}`);
  await app.unmount();
}

// ── ٢) دفعة مقدمة بمرجع فاتورة شارد ──
{
  const { app, store } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 500, date: '2026-12-10',
      invoiceId: 'inv-ghost', notes: '' } as any, { asAdvance: true });
  });
  assert.strictEqual(ok, false, 'دفعة مقدمة بمرجع فاتورة لازم تترفض');
  assert.strictEqual((savedData().collections || []).length, 0, 'وماتخزنش');
  await app.unmount();
}

// ── ٣) فاتورة لعميل غير موجود / موقوف ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.addInvoice(invoice({ customerId: 'ghost', customerName: 'وهمي' }) as any, 0); });
  assert.strictEqual(ok, false, 'فاتورة لعميل غير موجود لازم تترفض');
  await app.act(async () => { ok = store.addInvoice(invoice({ customerId: 'c2', customerName: 'موقوف' }) as any, 0); });
  assert.strictEqual(ok, false, 'فاتورة لعميل موقوف لازم تترفض');
  assert.strictEqual((savedData().invoices || []).length, 0, 'وماتسجلتش ولا فاتورة');
  assert.ok(alerts.some(a => /موقوف/.test(a)), `ورسالة بتقول موقوف — ${alerts.join(' | ').slice(0, 130)}`);
  await app.unmount();
}

// ── ٤) مرتجع بلا بنود ──
{
  const { app, store } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addReturn({ customerId: 'c1', customerName: 'عميل', date: '2026-12-10', items: [],
      total: 0, refundAmount: 0, notes: '' } as any);
  });
  assert.strictEqual(ok, false, 'مرتجع بلا بنود لازم يترفض');
  assert.strictEqual((savedData().returns || []).length, 0, 'وماتسجلش');
  await app.unmount();
}

// ── ٥) مسترد سالب / NaN ──
{
  const { app, store } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addReturn({ customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      total: 100, refundAmount: -50, notes: '' } as any);
  });
  assert.strictEqual(ok, false, 'مسترد سالب لازم يترفض مش يصبح صفر');
  assert.strictEqual((savedData().returns || []).length, 0, 'وماتسجلش');
  await app.unmount();
}

// ── تحكّم: الحالات المشروعة لسه بتعدّي ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.addInvoice(invoice() as any, 0); });
  assert.strictEqual(ok, true, `فاتورة عميل نشِط لسه بتتسجل — ${alerts.join(' | ').slice(0, 120)}`);
  await app.act(async () => {
    ok = store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 40, date: '2026-12-11', notes: '' } as any, { asAdvance: true });
  });
  assert.strictEqual(ok, true, 'ودفعة مقدمة لعميل موجود لسه بتتسجل');
  await app.unmount();
}

console.log('PASS E930: مراجع وهمية وفواتير/مرتجعات فاضية ومسترد سالب كلهم مرفوضين بالاسم، والمشروع لسه بيعدّي');
