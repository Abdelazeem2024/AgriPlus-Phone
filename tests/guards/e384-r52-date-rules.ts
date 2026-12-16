/**
 * E384 (r52 / AGP-083): قواعد التاريخ — المرتجع بعد فاتورته، وحركة التعديل بتاريخ أثرها.
 *
 * المقاس على r51: (أ) مرتجع بتاريخ 2026-01-05 على فاتورة 2026-02-10 اتحفظ
 * (true, صفر رسائل). (ب) تعديل بنود فاتورة فبراير سجّل حركة بتاريخ النهارده.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const W = () => (globalThis as any).window;

async function boot() {
  const seeded: any = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, createdAt: now, date: '2026-02-10' }],
    invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-02-10',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, notes: '', createdAt: now, updatedAt: now }]
  });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
  const alerts: string[] = [];
  W().alert = (m: string) => { alerts.push(String(m)); };
  W().confirm = () => true;
  const storage: any = await import('../../src/db/storage');
  storage.restoreMemoryCache?.(null);
  const app = await renderApp();
  return { app, alerts, ctx: () => app.ctx() as any };
}

{
  const h = await boot();
  let saved: any = 'not-called';
  await h.app.act(async () => {
    saved = h.ctx().addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-01-05',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      subtotal: 100, total: 100, refundAmount: 0, notes: '' } as any);
  });
  assert.strictEqual(saved, false, `مرتجع قبل الفاتورة مرفوض — طلع ${JSON.stringify(saved)}`);
  assert.strictEqual((savedData().returns || []).length, 0, 'ومااتحفظش');
  const msg = h.alerts.join('\n');
  assert.match(msg, /قبل تاريخ الفاتورة/, 'والرسالة بتقول السبب: ' + msg);
  assert.match(msg, /2026-02-10/, 'وبتسمّي تاريخ الفاتورة: ' + msg);
  await h.app.unmount();
}

{
  const h = await boot();
  let saved: any = 'not-called';
  await h.app.act(async () => {
    saved = h.ctx().addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-02-10',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      subtotal: 100, total: 100, refundAmount: 0, notes: '' } as any);
  });
  assert.strictEqual(saved, true, 'مرتجع في نفس يوم الفاتورة بيتحفظ');
  await h.app.unmount();
}

{
  const h = await boot();
  await h.app.act(async () => {
    h.ctx().updateInvoice('inv1', { items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }] } as any);
  });
  const movements = (savedData().stockMovements || []) as any[];
  assert.ok(movements.length > 0, 'فيه حركة مخزون من التعديل');
  const dates = Array.from(new Set(movements.map(m => String(m.date))));
  assert.deepStrictEqual(dates, ['2026-02-10'],
    `حركات التعديل بتاريخ الفاتورة (2026-02-10) مش النهارده — طلعت ${dates.join('، ')}`);
  await h.app.unmount();
}

console.log('PASS E384: مرتجع قبل فاتورته مرفوض برسالة · ونفس اليوم مقبول · وحركات تعديل البنود بتاريخ أثرها');
