/**
 * E378 (r52 / P-021): السقف لازم يتقال — ممنوع مرتجع يتحفظ برقم غير اللي اتكتب.
 *
 * المقاس على r51: مرتجع ١×٢٠٠٠ على فاتورة ١٠٠ ⇒ اتحفظ `true` والإجمالي **١٠٠**
 * بصفر رسائل وصفر تأكيدات. ونفس الحكاية في المسترد: ٥٠٠ على مرتجع ١٠٠ ⇒ اتحفظ
 * **١٠٠** بصامت. الموظف بيكتب رقم وشاف «اتحفظ» — والفرق بيروح درج.
 *
 * القاعدة: يا رفض برسالة بتسمّي الأرقام، يا قبول بتحذير مسمّى. القص الصامت ممنوع.
 * كل سيناريو في بيئة مستقلة (الفاتورة سطر واحد، فاستهلاكه في سيناريو مش حجة).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const W = () => (globalThis as any).window;

async function boot() {
  const seeded: any = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
      purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, createdAt: now, date: '2026-12-01' }],
    invoices: [{
      id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60, knownQty: 1, knownCostTotal: 60, costSlices: [{ quantity: 1, unitCost: 60, date: '2026-12-01' }] }],
      subtotal: 100, discount: 0, total: 100, paid: 100, remaining: 0, notes: '', createdAt: now, updatedAt: now
    }]
  });
  // r53 (AGP-101ج): المسترد مايتعدّاش المحصَّل — الفاتورة محصَّلة ١٠٠ بتحصيل مسجَّل
  seeded.collections = [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 100, date: '2026-12-01', createdAt: now }];
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
  const alerts: string[] = [];
  const confirms: string[] = [];
  W().alert = (m: string) => { alerts.push(String(m)); };
  W().confirm = (m: string) => { confirms.push(String(m)); return true; };
  const storage: any = await import('../../src/db/storage');
  storage.restoreMemoryCache?.(null);
  const app = await renderApp();
  return { app, ctx: () => app.ctx() as any, alerts, confirms };
}

const ret = (items: any[], refund: number, total: number) => ({
  invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-12',
  items, subtotal: total, total, refundAmount: refund, notes: ''
}) as any;

// ١) قيمة السطر المطلوبة (٢٠٠٠) أكبر من صافي سطر الفاتورة (١٠٠)
{
  const { app, ctx, alerts, confirms } = await boot();
  let saved: any = 'not-called';
  await app.act(async () => {
    saved = ctx().addReturn(ret([{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 2000, total: 2000 }], 0, 2000));
  });
  const msg = alerts.concat(confirms).join('\n');
  const told = /المتاح|أكبر|اكبر|اتسعّر|اتسعر/.test(msg);
  assert.ok(
    (saved === false && told) || (saved === true && told),
    `قيمة ٢٠٠٠ على فاتورة ١٠٠: لازم رفض أو تحذير مسمّى — طلع ${JSON.stringify({ saved, alerts: alerts.length, confirms: confirms.length })}`
  );
  assert.match(msg, /٢٠٠٠|2000/, 'الرسالة بتسمّي اللي الموظف كتبه (٢٠٠٠): ' + msg);
  assert.match(msg, /١٠٠|100/, 'وبتسمّي الرقم المسجَّل/المتاح (١٠٠): ' + msg);
  const rows = (savedData().returns || []) as any[];
  if (saved === false) assert.strictEqual(rows.length, 0, 'الرفض ما بيسيبش مرتجع محفوظ');
  else assert.strictEqual(Number(rows[0].total), 100, `ولو اتقبل، المسجَّل ١٠٠ — طلع ${rows[0]?.total}`);
  await app.unmount();
}

// ٢) المسترد (٥٠٠) أكبر من إجمالي المرتجع (١٠٠)
{
  const { app, ctx, alerts, confirms } = await boot();
  let saved: any = 'not-called';
  await app.act(async () => {
    saved = ctx().addReturn(ret([{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }], 500, 100));
  });
  const msg = alerts.concat(confirms).join('\n');
  // سلوك واحد مثبَّت: الرفض (مش «رفض أو تحذير مع حفظ»)
  assert.strictEqual(saved, false,
    `مسترد ٥٠٠ على مرتجع ١٠٠ لازم يترفض — طلع ${JSON.stringify({ saved, alerts: alerts.length, confirms: confirms.length })}`);
  assert.ok(/المسترد|أكبر|اكبر/.test(msg), 'والرسالة بتسمّي السبب: ' + msg);
  assert.match(msg, /٥٠٠|500/, 'الرسالة بتسمّي المسترد اللي كتبه (٥٠٠): ' + msg);
  assert.match(msg, /١٠٠|100/, 'وبتسمّي إجمالي المرتجع (١٠٠): ' + msg);
  const rows = (savedData().returns || []) as any[];
  if (saved === false) assert.strictEqual(rows.length, 0, 'والرفض ما بيحفظش مرتجع بمسترد مختلف');
  await app.unmount();
}

// ٣) الحالة السليمة لسه شغالة: ١×١٠٠ بمسترد ٥٠
{
  const { app, ctx, alerts, confirms } = await boot();
  let saved: any = 'not-called';
  await app.act(async () => {
    saved = ctx().addReturn(ret([{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }], 50, 100));
  });
  assert.strictEqual(saved, true, `المرتجع السليم بيتحفظ — طلع ${saved}`);
  assert.strictEqual(alerts.length + confirms.length, 0, `وبلا أي تحذير — طلع ${alerts.length + confirms.length}`);
  const row = (savedData().returns || []).slice(-1)[0] as any;
  assert.strictEqual(Number(row.total), 100, `وإجماليه ١٠٠ — طلع ${row?.total}`);
  assert.strictEqual(Number(row.refundAmount), 50, `والمسترد ٥٠ — طلع ${row?.refundAmount}`);
  await app.unmount();
}

console.log('PASS E378: قيمة/مسترد فوق المتاح ⇒ رسالة بتسمّي الرقمين (مش قص صامت) · والحالة السليمة بتتحفظ بلا تحذير');
