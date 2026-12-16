/**
 * E943 (AGP-083 / P-031 / U-033): تغيير تاريخ الفاتورة عبر فترة عليها مرتجع.
 *
 * المقاس على r59d: فاتورة يناير ومرتجع يناير ⇒ نقل الفاتورة لفبراير كان بيعدي،
 * فالمرتجع يصير **قبل** فاتورته بأثر رجعي وربح يناير سالب بلا بيع. ولو التاريخ
 * اتغيّر مع البنود، طبقات الاستعادة كانت بتاخد تاريخ الفاتورة **القديم**.
 *
 * تحكّم إيجابي: نفس الفاتورة بلا مرتجع تتنقل عادي.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
console.log('E943 · AGP-083 · نقل فاتورة عليها مرتجع لتاريخ بعده مرفوض');
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now };
const invoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-01-10',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
  subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, notes: '', createdAt: now, updatedAt: now };

async function boot(withReturn: boolean) {
  const seed: any = makeData({ products: [{ ...prod }], customers: [{ ...cust }], invoices: [{ ...invoice }],
    inventoryLayers: [{ id: 'L1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'rcpt-1', date: '2026-01-01' }],
    stockReceipts: [{ id: 'rcpt-1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-01-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], total: 600, totalValue: 600,
      paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now }],
    returns: withReturn ? [{
      id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-01-20',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
      total: 100, refundAmount: 0, notes: '', createdAt: now, updatedAt: now
    }] : [] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}

// ── ١) فيها مرتجع يناير ⇒ نقلها لفبراير مرفوض ──
{
  const { app, store, alerts } = await boot(true);
  let ok: any;
  await app.act(async () => { ok = store.updateInvoice('inv1', { date: '2026-02-05' } as any); });
  const inv: any = (savedData().invoices || []).find((i: any) => i.id === 'inv1');
  assert.strictEqual(ok, false,
    `نقل فاتورة عليها مرتجع لتاريخ بعده لازم يترفض — الرسائل: ${alerts.join(' | ').slice(0, 160)}`);
  assert.strictEqual(String(inv.date), '2026-01-10', `والتاريخ ما اتغيّرش — بقى ${inv.date}`);
  assert.ok(alerts.some(a => /مايسبقش فاتورته|مرتجع/.test(a)), 'وبرسالة بتسمّي السبب');
  await app.unmount();
}

// ── تحكّم إيجابي: نفس الفاتورة بلا مرتجع ⇒ النقل يعدي ──
{
  const { app, store, alerts } = await boot(false);
  let ok: any;
  await app.act(async () => { ok = store.updateInvoice('inv1', { date: '2026-02-05' } as any); });
  const inv: any = (savedData().invoices || []).find((i: any) => i.id === 'inv1');
  assert.strictEqual(ok, true, `النقل بلا مرتجع لازم يعدي — الرسائل: ${alerts.join(' | ').slice(0, 160)}`);
  assert.strictEqual(String(inv.date), '2026-02-05', `والتاريخ بقى ٢ فبراير — ${inv.date}`);
  await app.unmount();
}

// ── ٢) تغيير التاريخ مع البنود: طبقات الاستعادة تاخد التاريخ الجديد ──
{
  const { app, store } = await boot(false);
  await app.act(async () => {
    store.updateInvoice('inv1', {
      date: '2026-02-05',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }],
      subtotal: 300, discount: 0, total: 300
    } as any);
  });
  const d = savedData();
  const inv: any = (d.invoices || []).find((i: any) => i.id === 'inv1');
  assert.strictEqual(String(inv.date), '2026-02-05', `الفاتورة على التاريخ الجديد — ${inv.date}`);
  const restored = (d.inventoryLayers || []).filter((l: any) => String(l.receiptId) === 'inv-inv1');
  assert.ok(restored.length > 0, 'فيه طبقة مستعادة من الفاتورة');
  assert.ok(restored.every((l: any) => String(l.date) === '2026-02-05'),
    `وطبقات الاستعادة بتاريخ الفاتورة الجديد — ${restored.map((l: any) => l.date).join(',')}`);
  await app.unmount();
}

console.log('PASS E943: مينفعش تنقل فاتورة لتاريخ بعد مرتجعها، والحركات تاخد التاريخ الجديد');
