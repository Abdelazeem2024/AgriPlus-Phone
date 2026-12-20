/**
 * E294 (R38 / C-03): طبقة المرتجع بتاريخ **البيع** مش بتاريخ المرتجع.
 *
 * العيب المقاس (المراجع): مرتجع لفاتورة قديمة كان بيرجّع البضاعة بطبقة تاريخها
 * تاريخ المرتجع (النهارده)، فبتتقري كأنها **أحدث** طبقة ⇒ أي بيع بعدها بيسحب
 * من طبقة تانية، والتكلفة بتتوزّع غلط على السطور.
 *
 * القاعدة: الوحدات الراجعة ترجع بتاريخ الفاتورة اللي خرجت فيها. ولو المرتجع
 * مش مربوط بفاتورة، تاريخ المرتجع هو المتاح.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { sortLayersFifo } from '../../src/lib/layerCost';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = (extra: any = {}) => ({ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now, ...extra });
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };

async function boot(seedObj: any) {
  const seed = makeData(seedObj);
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(null);
  (globalThis as any).window.confirm = () => true;
  (globalThis as any).__alerts = [];
  (globalThis as any).window.alert = (m: string) => { ((globalThis as any).__alerts as string[]).push(String(m)); };
  const app = await renderApp();
  return { app, store: app.ctx() as any };
}

// ── ١) مرتجع مربوط بفاتورة قديمة ⇒ الطبقة بتاريخ الفاتورة ──
{
  const { app, store } = await boot({
    customers: [cust], products: [prod({ currentStock: 5 })],
    invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-11-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
      subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, notes: '', createdAt: now, updatedAt: now }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'r1', date: '2026-10-01' }]
  });
  let ok: any;
  await app.act(async () => {
    ok = store.addReturn({
      invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-14', notes: '',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }]
    } as any);
    await new Promise(r => setTimeout(r, 80));
  });
  assert.strictEqual(ok !== false, true, 'المرتجع اتسجل');
  const d = savedData();
  const retLayer = (d.inventoryLayers || []).find((l: any) => String(l.receiptId || '').startsWith('ret-'));
  assert.ok(retLayer, 'فيه طبقة للمرتجع');
  assert.strictEqual(retLayer.date, '2026-11-01',
    `تاريخ طبقة المرتجع = تاريخ الفاتورة (2026-11-01) مش تاريخ المرتجع — طلع ${retLayer.date}`);
  await app.unmount();
}

// ── ٢) مرتجع غير مرتبط (1.7.46): الطبقة بتاريخ بيع العميل المصدر لا تاريخ المرتجع ──
{
  const { app, store } = await boot({
    customers: [cust], products: [prod({ currentStock: 5 })],
    // A-07: المرتجع غير المربوط محدود بمشتريات العميل ⇒ فاتورة سابقة بـ١ وحدة
    invoices: [{ id: 'inv2', number: 'INV-2', customerId: 'c1', customerName: 'عميل', date: '2026-11-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
      subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, notes: '', createdAt: now, updatedAt: now }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'r1', date: '2026-10-01' }]
  });
  await app.act(async () => {
    store.addReturn({
      invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-14', notes: '',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }]
    } as any);
  });
  const d = savedData();
  const retLayer = (d.inventoryLayers || []).find((l: any) => String(l.receiptId || '').startsWith('ret-'));
  assert.ok(retLayer, 'فيه طبقة للمرتجع');
  assert.strictEqual(retLayer.date, '2026-11-01', `غير مرتبط ⇒ تاريخ فاتورة بيع العميل المصدر — طلع ${retLayer.date}`);
  await app.unmount();
}

// ── ٣) الترتيب الناتج: الطبقة الراجعة مش آخر الترتيب لما الفاتورة قديمة ──
{
  const layers: any[] = [
    { id: 'new', productId: 'p1', quantity: 5, unitCost: 50, receiptId: 'r2', date: '2026-12-01' },
    { id: 'ret', productId: 'p1', quantity: 2, unitCost: 60, receiptId: 'ret-1', date: '2026-11-01' }
  ];
  const sorted = sortLayersFifo(layers.map(l => ({ ...l })));
  assert.deepStrictEqual(sorted.map(l => l.id), ['ret', 'new'],
    `الطبقة الراجعة (١ نوفمبر) بتتسحب قبل طبقة ١ ديسمبر — طلع ${sorted.map(l => l.id).join(',')}`);
}
console.log('PASS E294: طبقة المرتجع بتاريخ الفاتورة (وتاريخ المرتجع لو مفيش فاتورة)، وترتيب FIFO بيتظبط معاها');
