/**
 * E932 (AGP-101/105 — مسار تعديل الفاتورة): بوابة الإدخال كانت على الإنشاء بس.
 *
 * من التقرير: تعديل بنود لـ`items: []` مع خصم صفر كان بيحفظ فاتورة فاضية، وبند
 * بسعر صفر بيمر، وسعر فوق السقف، وإجمالي مخالف لكمية×سعر، وخانات عشرية زائدة —
 * كلها بلا فحص في مسار التعديل.
 *
 * الحارس فيه **تحكّم إيجابي**: فاتورة عادية بتتعدّل عادي (كمية وسعر وتاريخ)
 * ولازم تنجح — عشان الرفض مايتحولش لقفل على المحل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
console.log('E932 · AGP-101 + AGP-105 · بوابات تعديل الفاتورة');
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now };
const invoice = { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  createdAt: now, updatedAt: now,
  items: [{ id: 'l1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
  subtotal: 200, discount: 0, total: 200, paid: 0, notes: '' };

async function boot() {
  const seed = makeData({ products: [{ ...prod }], customers: [{ ...cust }], invoices: [JSON.parse(JSON.stringify(invoice))] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}
const line = (over: any = {}) => ({ id: 'l1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 2, unitPrice: 100, total: 200, ...over });
const patch = (over: any = {}) => ({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', items: [line()],
  subtotal: 200, discount: 0, total: 200, notes: '', ...over });

const cases: Array<[string, any, RegExp]> = [
  ['بنود فاضية', patch({ items: [], subtotal: 0, total: 0 }), /بند واحد على الأقل/],
  ['سعر صفر', patch({ items: [line({ unitPrice: 0, total: 0 })], subtotal: 0, total: 0 }), /سعر الوحدة لازم يكون رقماً أكبر من صفر/],
  ['سعر فوق السقف', patch({ items: [line({ unitPrice: 2e9, total: 4e9 })], subtotal: 4e9, total: 4e9 }), /أكبر من الحد المسموح/],
  ['إجمالي مخالف للكمية×السعر', patch({ items: [line({ total: 250 })], subtotal: 250, total: 250 }), /مش الكمية × السعر/],
  ['خانات عشرية زائدة', patch({ items: [line({ unitPrice: 100.005, total: 200.01 })], subtotal: 200.01, total: 200.01 }), /خانتين عشريتين/]
];

for (const [label, payload, re] of cases) {
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.updateInvoice('inv1', payload as any); });
  assert.strictEqual(ok, false, `${label}: التعديل لازم يترفض`);
  const inv: any = (savedData().invoices || []).find((x: any) => x.id === 'inv1');
  assert.strictEqual((inv.items || []).length, 1, `${label}: والفاتورة الأصلية مااتغيّرتش`);
  assert.strictEqual(Number(inv.items[0].quantity), 2, `${label}: الكمية الأصلية زي ما هي`);
  assert.ok(alerts.some(a => re.test(a)), `${label}: ورسالة بتسمّي السبب — ${alerts.join(' | ').slice(0, 140)}`);
  await app.unmount();
}

// ── تحكّم إيجابي: تعديل مشروع (كمية ٣ وسعر ١٢٠) لازم ينجح ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.updateInvoice('inv1', patch({ items: [line({ quantity: 3, unitPrice: 120, total: 360 })], subtotal: 360, total: 360 }) as any);
  });
  assert.strictEqual(ok, true, `تعديل مشروع لازم ينجح — ${alerts.join(' | ').slice(0, 140)}`);
  const inv: any = (savedData().invoices || []).find((x: any) => x.id === 'inv1');
  assert.strictEqual(Number(inv.items[0].quantity), 3, 'والكمية الجديدة اتحفظت');
  assert.strictEqual(Number(inv.total), 360, 'والإجمالي الجديد اتحفظ');
  await app.unmount();
}

console.log('PASS E932: مسار التعديل بيرفض بنود فاضية/سعر صفر/فوق السقف/إجمالي مخالف/خانات زائدة، والتعديل المشروع بينجح');
