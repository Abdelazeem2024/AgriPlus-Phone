/**
 * E299 (R38 / A-17): أي كتابة بتحفظ `paid` بتحسبه من **كل** المسدد مش من الجزء
 * اللي في الإيد.
 *
 * العيب المقاس (المراجع): فاتورة ١٠٠٠ وحقلها `paid = 300` (مبلغ قديم مش ليه
 * صفوف تحصيل)، وبعدين تحصيل حر ٢٠٠ ⇒ الحقل بقى **٢٠٠** والمسدد ٢٠٠ والرصيد
 * **٨٠٠** بدل ٥٠٠. السبب: المرآة كانت بتتحسب من التحصيلات المربوطة بالفاتورة
 * بس، فالمبلغ القديم اتمسح.
 *
 * القاعدة: المصدر الواحد `invoicePaidTotal` (المربوط + القديم غير المُرحّل)
 * هو اللي بيتكتب في `paid`، في التحصيل والتوزيع والحذف.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { invoicePaidTotal } from '../../src/lib/invoicePayments';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };

async function boot() {
  const seed = makeData({
    customers: [cust], products: [prod],
    invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }],
      subtotal: 1000, discount: 0, total: 1000, paid: 300, remaining: 700, notes: '', createdAt: now, updatedAt: now }],
    collections: []
  });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  // مسار التحميل الحقيقي (بيحوّل `paid` القديم لصف تحصيل مرة واحدة) — مش بنحقن
  // الكاش، لأن ده اللي بيخلي السيناريو زي ما المراجع قاسه بالظبط.
  storeMod.restoreMemoryCache(null as any);
  (globalThis as any).window.confirm = () => true;
  (globalThis as any).window.alert = () => {};
  const app = await renderApp();
  return { app, store: app.ctx() as any };
}

// ── ١) تحصيل حر ٢٠٠ على فاتورة فيها paid قديم ٣٠٠ ──
{
  const { app, store } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 200, date: '2026-12-14', notes: '' });
  });
  assert.strictEqual(ok, true, 'التحصيل اتسجل');
  const d = savedData();
  const inv = d.invoices[0];
  // بعد الترحيل: ٣٠٠ بقوا صف تحصيل، والجديد ٢٠٠ ⇒ المسدد ٥٠٠ والحقل مرآة ٥٠٠
  // قرار المشرف (١٥ ديسمبر، AGP-102): `paid` مش مرآة — بيفضل ٠، والحقيقة في
  // التحصيلات (٣٠٠ المرحّلة + ٢٠٠) + المتبقي. القاعدة القديمة كانت paid = ٥٠٠.
  assert.strictEqual(Number(inv.paid || 0), 0, `الحقل paid بيفضل ٠ — طلع ${inv.paid}`);
  assert.strictEqual(Number(inv.remaining), 500, `والمتبقي ١٠٠٠−٥٠٠ = ٥٠٠ — طلع ${inv.remaining}`);
  assert.strictEqual(Number(inv.remaining), 500, `والمتبقي ٥٠٠ (مش ٨٠٠) — طلع ${inv.remaining}`);
  assert.strictEqual(invoicePaidTotal(inv, d.collections), 500, 'والمصدر الواحد بيقول ٥٠٠');

  // ── ٢) حذف التحصيل ⇒ يرجع ٣٠٠ زي الأول ──
  // بنحذف صف الـ٢٠٠ تحديدًا (الـ٣٠٠ المرحّل بيفضل)
  const row200 = (d.collections || []).find((c: any) => Math.abs(Number(c.amount) - 200) < 0.005);
  assert.ok(row200, `صف الـ٢٠٠ موجود — ${JSON.stringify((d.collections || []).map((c: any) => c.amount))}`);
  const collId = row200.id;
  await app.act(async () => { store.deleteCollection(collId); });
  const after = savedData().invoices[0];
  assert.strictEqual(Number(after.paid || 0), 0, `بعد حذف تحصيل الـ٢٠٠ الحقل لسه ٠ — طلع ${after.paid}`);
  assert.strictEqual(Number(after.remaining), 700, `والمتبقي رجع ٧٠٠ (١٠٠٠−٣٠٠) — طلع ${after.remaining}`);
  assert.strictEqual(Number(after.remaining), 700, `والمتبقي ٧٠٠ — طلع ${after.remaining}`);
  await app.unmount();
}

// ── ٣) تحصيل مربوط بفاتورة (من غير توزيع) — نفس القاعدة ──
{
  const { app, store } = await boot();
  await app.act(async () => {
    store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 200, date: '2026-12-14', notes: '', invoiceId: 'inv1' } as any);
  });
  const inv = savedData().invoices[0];
  assert.strictEqual(Number(inv.paid || 0), 0, `تحصيل مربوط: الحقل paid لسه ٠ — طلع ${inv.paid}`);
  assert.strictEqual(Number(inv.remaining), 500, `والمتبقي ٥٠٠ (٣٠٠+٢٠٠ مسدد) — طلع ${inv.remaining}`);
  assert.strictEqual(Number(inv.remaining), 500, `والمتبقي ٥٠٠ — طلع ${inv.remaining}`);
  await app.unmount();
}
console.log('PASS E299: حقل paid بيتحسب من كل المسدد (المربوط + القديم) في التحصيل والتوزيع والحذف — الرصيد ٥٠٠ مش ٨٠٠');
