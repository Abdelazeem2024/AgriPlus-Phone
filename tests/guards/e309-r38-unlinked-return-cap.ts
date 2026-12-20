/**
 * E309 (R38b / A-07 عالٍ — ثقب فلوس): مرتجع بلا ربط بفاتورة بلا سقف.
 *
 * العيب المقاس (المراجع على r38): عميل **مالوش أي مشتريات**، مرتجع ٥×١٠٠٠ = ٥٠٠٠
 * واسترداد نقدي ٥٠٠٠ ⇒ اتقبل بعد تأكيد واحد. المخزون +٥ والرصيد −٥٠٠٠. وفاتورة
 * ١٠٠٠ موجودة والمرتجع ٥٠٠٠ ⇒ برضه اتقبل.
 * القاعدة (قرار المالك): السقف بالكمية والقيمة، والكاش مايتعدّاش قيمة مشتريات
 * العميل الفعلية (صفر لو مفيش مشتريات) — واللي يعدّي السقف يحتاج قرار صاحب المحل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const D = () => (globalThis as any).document;
const Win = () => (globalThis as any).window;

function seed(withInvoice: boolean, paid = false) {
  const base: any = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 600, salePrice: 1000, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 600, createdAt: now, date: '2026-12-01' }]
  });
  if (withInvoice) {
    base.invoices = [{
      id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 1000, total: 1000 }],
      subtotal: 1000, discount: 0, total: 1000, paid: 0, remaining: 1000, notes: '', createdAt: now, updatedAt: now
    }];
    if (paid) base.collections = [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 1000, date: '2026-12-02', notes: '', createdAt: now }];
  }
  return base;
}

async function tryReturn(withInvoice: boolean, qty: number, total: number, cash: number, paid = false) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed(withInvoice, paid)) } });
  const alerts: string[] = [];
  Win().alert = (m: string) => { alerts.push(String(m)); };
  Win().confirm = () => true; // الموظف بيدوس «موافق» — والمفروض السقف هو اللي يوقف
  const storage = await import('../../src/db/storage');
  storage.restoreMemoryCache(null as any);
  const app = await renderApp();
  const store = app.ctx() as any;
  let result: any = 'not-called';
  await app.act(async () => {
    result = store.addReturn({
      invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
      items: [{ productId: 'p1', productName: 'صنف', quantity: qty, unitPrice: total / qty, total }],
      subtotal: total, total: total, refundAmount: cash, notes: ''
    } as any);
  });
  const d = savedData() || {};
  await app.unmount();
  return { result, alerts, returns: (d.returns || []).length, stock: Number(d.products?.[0]?.currentStock) };
}

// ── ١) عميل بلا أي مشتريات: ٥×١٠٠٠ وكاش ٥٠٠٠ ⇒ مرفوض ──
{
  const r = await tryReturn(false, 5, 5000, 5000);
  assert.strictEqual(r.result, false, `مرتجع بلا مشتريات مرفوض — رجع ${r.result}`);
  assert.strictEqual(r.returns, 0, `مفيش مرتجع اتسجل — فيه ${r.returns}`);
  assert.strictEqual(r.stock, 10, `والمخزون ما اتغيّرش — طلع ${r.stock}`);
  assert.ok(r.alerts.some(a => /المدفوع فعلًا/.test(a)), `1.7.46: الكاش بلا دفع فعلي هو المانع ويسمّيه — ${r.alerts.join(' | ').slice(0, 160)}`);
}

// ── ٢) عميل عنده فاتورة ١٠٠٠: مرتجع ٥٠٠٠ ⇒ مرفوض ──
{
  const r = await tryReturn(true, 5, 5000, 5000);
  assert.strictEqual(r.result, false, `فوق قيمة المشتريات مرفوض — رجع ${r.result}`);
  assert.strictEqual(r.returns, 0, 'مفيش مرتجع اتسجل');
}

// ── ٣) فوق الكمية المشتراة (١) ⇒ مرفوض ──
{
  const r = await tryReturn(true, 2, 2000, 0);
  assert.strictEqual(r.result, false, `فوق الكمية المشتراة مرفوض — رجع ${r.result}`);
}

// ── ٤) B2: في حدود السقف التاريخي لكن بلا دفع فعلي وكاش ١٠٠٠ ⇒ مرفوض ──
{
  const r = await tryReturn(true, 1, 1000, 1000);
  assert.strictEqual(r.result, false, `كاش بلا مدفوع فعلي مرفوض — رجع ${r.result}`);
  assert.strictEqual(r.returns, 0, 'ومفيش مرتجع اتسجل');
}

// ── ٥) مدفوع فعلًا ١٠٠٠ ومرتجع ١ وحدة بقيمة ١٠٠٠ وكاش ١٠٠٠ ⇒ مقبول ──
{
  const r = await tryReturn(true, 1, 1000, 1000, true);
  assert.strictEqual(r.result, true, `في حدود السقف مقبول — رجع ${r.result} · ${r.alerts.join(' | ').slice(0, 120)}`);
  assert.strictEqual(r.returns, 1, 'المرتجع اتسجل');
}

console.log('PASS E309: المرتجع غير المربوط محدود بالكمية والقيمة التاريخية والكاش بالمدفوع فعلًا — واللي يعدّي السقف يترفض');
