/**
 * E929 (AGP-200 / P-027 / B-03): مرتجع غير مربوط — السقف والقيمة.
 *
 * من التقرير، مثال المراجع: عميل اشترى 1@100 من X و9@100 من Y (إجمالي ١٠٠٠) ولم
 * يدفع شيئًا. مرتجع غير مربوط بـ١ X مسعّر بسعر اليوم ١٠٠٠ كان **بيمر** السقف
 * (١٠٠٠ ≤ ١٠٠٠) رغم إن ثمنه التاريخي ١٠٠ والمدفوع ٠. وبندان ٢+٢ لصنف مشترياته ٣
 * كانوا بيمروا لأن الفحص لكل بند لوحده. وإجمالي معلن ١٠٠ مع بنود مسعّرة ١٠٠٠ كان
 * بيمر الفحص ثم يُحفظ ١٠٠٠.
 *
 * الحارس بيقيس التلاتة على مسار الحفظ نفسه.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const mkProd = (id: string, name: string) => ({ id, name, tradeName: '', activeIngredient: '', concentration: '',
  company: '', unit: 'عبوة', purchasePrice: 50, salePrice: 100, minStock: 0, currentStock: 100,
  category: 'insecticide', notes: '', createdAt: now, updatedAt: now });
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
// اشترى ١ X بـ١٠٠ و٩ Y بـ٩٠٠ = ١٠٠٠، وما دفعش
const invoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  createdAt: now, updatedAt: now,
  items: [
    { id: 'l1', productId: 'pX', productName: 'X', unit: 'عبوة', quantity: 1, unitPrice: 100, total: 100, costAtSale: 50 },
    { id: 'l2', productId: 'pY', productName: 'Y', unit: 'عبوة', quantity: 9, unitPrice: 100, total: 900, costAtSale: 50 }
  ], subtotal: 1000, discount: 0, total: 1000, paid: 0, notes: '' };

async function boot() {
  const seed = makeData({ products: [mkProd('pX', 'X'), mkProd('pY', 'Y')], customers: [cust], invoices: [invoice] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}

// ── ١) ١ X مسعّر ١٠٠٠ (سعر اليوم) ⇒ مرفوض: السقف سعر الصنف (١٠٠) مش إجمالي مشترياته ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addReturn({ customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
      items: [{ productId: 'pX', productName: 'X', quantity: 1, unitPrice: 1000, total: 1000 }],
      total: 1000, refundAmount: 1000, notes: '' } as any);
  });
  assert.strictEqual(ok, false, `مرتجع بـ١٠٠٠ على صنف ثمنه ١٠٠ لازم يترفض — ${alerts.join(' | ').slice(0, 140)}`);
  assert.ok(alerts.some(a => /السقف سعر الصنف/.test(a)), `ورسالة بتقول السقف سعر الصنف — ${alerts.join(' | ').slice(0, 160)}`);
  await app.unmount();
}

// ── ٢) بندان ٢+٢ لصنف مشترياته ١ ⇒ مرفوض (تجميع) ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addReturn({ customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
      items: [
        { productId: 'pX', productName: 'X', quantity: 2, unitPrice: 50, total: 100 },
        { productId: 'pX', productName: 'X', quantity: 2, unitPrice: 50, total: 100 }
      ], total: 200, refundAmount: 0, notes: '' } as any);
  });
  assert.strictEqual(ok, false, 'بندان ٢+٢ على صنف مشترياته ١ لازم يترفضوا (مجموع ٤ > ١)');
  assert.ok(alerts.some(a => /مجموع سطور المرتجع/.test(a)), `ورسالة بتقول إن السبب مجموع السطور — ${alerts.join(' | ').slice(0, 160)}`);
  await app.unmount();
}

// ── ٣) إجمالي معلن ١٠٠ وبنود مسعّرة ١٠٠٠ ⇒ الفحص بالقيمة الحقيقية ──
{
  const { app, store } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addReturn({ customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
      items: [{ productId: 'pX', productName: 'X', quantity: 1, unitPrice: 1000, total: 1000 }],
      total: 100, refundAmount: 0, notes: '' } as any);
  });
  assert.strictEqual(ok, false, 'إجمالي معلن ١٠٠ وبنود ١٠٠٠ لازم يترفض بالقيمة الحقيقية');
  await app.unmount();
}

// ── ٤) مرتجع مشروع بسعر الصنف التاريخي ⇒ مقبول ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addReturn({ customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
      items: [{ productId: 'pX', productName: 'X', quantity: 1, unitPrice: 100, total: 100 }],
      total: 100, refundAmount: 0, notes: '' } as any);
  });
  assert.strictEqual(ok, true, `مرتجع ١ X بـ١٠٠ (ثمنه التاريخي) لازم يتحفظ — ${alerts.join(' | ').slice(0, 160)}`);
  assert.strictEqual(Number((savedData().returns || [])[0]?.total), 100, 'والإجمالي ١٠٠');
  await app.unmount();
}

console.log('PASS E929: مرتجع غير مربوط — التجميع لكل صنف · سقف القيمة سعر الصنف · الفحص بالقيمة الحقيقية مش المعلنة');
