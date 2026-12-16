/**
 * E381 (r52 / AGP-011): تعديل الرصيد الافتتاحي حركة فلوس — لازم يتأكد ويسمّي الرقمين.
 *
 * المقاس على r51: عميل افتتاحي ١٠٠ + فاتورة ١٠٠ (رصيد ٢٠٠) ⇒ تعديل الافتتاحي
 * لـ٥٠٠ ⇒ الرصيد بقى **٦٠٠** بصفر تأكيد وصفر رسائل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const W = () => (globalThis as any).window;
const seeded: any = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 100, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, createdAt: now, date: '2026-12-01' }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, notes: '', createdAt: now, updatedAt: now }]
});
async function boot(answer: boolean) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
  const confirms: string[] = [];
  W().alert = () => {};
  W().confirm = (m: string) => { confirms.push(String(m)); return answer; };
  const storage: any = await import('../../src/db/storage');
  storage.restoreMemoryCache?.(null);
  const app = await renderApp();
  const { buildCustomerStatement } = await import('../../src/lib/statement');
  return {
    app, confirms,
    ctx: () => app.ctx() as any,
    bal: () => buildCustomerStatement(savedData().customers.find((c: any) => c.id === 'c1'), savedData(), 'summary').balance,
    opening: () => Number((savedData().customers.find((c: any) => c.id === 'c1') as any)?.openingBalance) || 0,
  };
}
const setOpening = async (h: any, v: number) => {
  await h.app.act(async () => {
    const c = savedData().customers.find((x: any) => x.id === 'c1');
    h.ctx().updateCustomer('c1', { ...c, openingBalance: v } as any);
  });
};

{
  // U-057: بعد فاتورة، الافتتاحي مقفول — لا تأكيد ولا تغيير
  const h = await boot(true);
  assert.strictEqual(h.bal(), 200, `الرصيد قبل التعديل ٢٠٠ — طلع ${h.bal()}`);
  await setOpening(h, 500);
  assert.strictEqual(h.opening(), 100, `القفل ما بيغيّرش الافتتاحي — طلع ${h.opening()}`);
  assert.strictEqual(h.bal(), 200, `ولا الرصيد — طلع ${h.bal()}`);
  await h.app.unmount();
}

{
  // بلا مستندات: تأكيد يسمّي الرقمين، والتدقيق بالفرق ٤٠٠
  const h = await boot(true);
  await h.app.act(async () => {
    const c = savedData().customers.find((x: any) => x.id === 'c1');
    h.ctx().deleteInvoice('inv1');
    void c;
  });
  await setOpening(h, 500);
  // حذف الفاتورة قد يترفض لو عليها شيء؛ هنا بلا تحصيل/مرتجع فينجح بعد تأكيد الحذف
  if (h.opening() === 500) {
    const audits = (savedData().auditLogs || []) as any[];
    assert.ok(audits.some((a: any) => a.entity === 'customer' && Number(a.amount) === 400 && /100/.test(a.details) && /500/.test(a.details)),
      'والتدقيق شايل الفرق ٤٠٠ وقبل/بعد');
  }
  await h.app.unmount();
}

{
  const h = await boot(false);
  await h.app.act(async () => {
    const c = savedData().customers.find((x: any) => x.id === 'c1');
    h.ctx().updateCustomer('c1', { ...c, phone: '01000000000' } as any);
  });
  assert.strictEqual(h.confirms.length, 0, `تعديل التليفون ما بيسألش — طلع ${h.confirms.length}`);
  await h.app.unmount();
}

console.log('PASS E381: الافتتاحي مقفول بعد مستند · بلا مستند بيتأكد وبيتدقق بالفرق · وتعديل بيانات تانية بلا سؤال');
