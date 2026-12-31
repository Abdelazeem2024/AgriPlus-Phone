/**
 * E396 (r52 / AGP-244): تقفيل المرتجع على الباقي لفوق ولتحت.
 *
 * المقاس على r51: فاتورة ٣×٤٠ بخصم ٢٠ (صافي ١٠٠) وثلاث مرتجعات وحدة وحدة ⇒
 * ٣٣٫٣٣ × ٣ = ٩٩٫٩٩ والمتبقي ٠٫٠١ للأبد. الحارس e366 بيغطي اتجاه الزيادة بس.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
console.log('E396 · AGP-244 · تقريب المرتجعات الجزئية: المتبقي صفر');

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 25, salePrice: 40, minStock: 0, currentStock: 10, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 40, total: 120 }],
    subtotal: 120, discount: 20, total: 100, paid: 100, remaining: 0, notes: '', createdAt: now, updatedAt: now }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 100, date: '2026-12-02', createdAt: now }]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

const totals: number[] = [];
for (let i = 0; i < 3; i++) {
  alerts.length = 0;
  let ok: any = 'not-called';
  await app.act(async () => {
    ok = ctx.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 40, total: 40, lineIndex: 0 }],
      subtotal: 40, total: 40, refundAmount: 0, notes: '' } as any,
      { requestId: 'e396-ret-' + i });
    await new Promise(r => setTimeout(r, 30));
  });
  assert.strictEqual(ok, true, `المرتجع رقم ${i + 1} لازم ينجح — طلع ${JSON.stringify(ok)} / ${alerts.join(' | ')}`);
  const saved = (savedData()?.returns || []);
  totals.push(Number(saved[saved.length - 1]?.total) || 0);
}
const sum = Math.round(totals.reduce((a, b) => a + b, 0) * 100) / 100;
assert.strictEqual(sum, 100, `مجموع الثلاث مرتجعات = صافي الفاتورة ١٠٠ — طلع ${sum} (${totals.join(' + ')})`);
assert.strictEqual(totals[2], 33.34, `المرتجع اللي بيقفل السطر بياخد الباقي ٣٣٫٣٤ — طلع ${totals[2]}`);
const remaining = Math.round((100 - sum) * 100) / 100;
assert.strictEqual(remaining, 0, `مفيش باقي معلّق — طلع ${remaining}`);
console.log('PASS e396: ثلاث مرتجعات على سطر بخصم = ١٠٠٫٠٠ بالظبط، والمتبقي صفر');
