/**
 * E931 (AGP-105 / P-053 / A-07): ثقوب خانات وسقوف — الرصيد الافتتاحي وإجمالي السطر.
 *
 * من التقرير: الرصيد الافتتاحي بلا خانات ولا سقف عند الإضافة والتعديل (افتتاحي
 * ١٠٠٫٠٠٥ بيعمل كشف بكسور قرش للأبد)، ومسار الإضافة كان بيسمح بإجمالي سطر
 * مخالف للكمية × السعر بفرق ٠٫٠١.
 *
 * (ثقوب «مسدد الآن» في التعديل وبنود تعديل الفاتورة لسه مفتوحة — مسار
 * `updateInvoice`/`withPaidNow` ومحتاجة إذن منفصل.)
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
console.log('E931 · AGP-105 · الافتتاحي بخانتين وسقف وإجمالي السطر');
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now };

async function boot() {
  const seed = makeData({ products: [{ ...prod }], customers: [{ ...cust }] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}
const newCustomer = (over: any = {}) => ({ name: 'عميل جديد', phone: '', address: '', notes: '', status: 'active', openingBalance: 0, ...over });

// ── ١) افتتاحي ١٠٠٫٠٠٥ عند الإضافة ⇒ مرفوض ──
{
  const { app, store, alerts } = await boot();
  await app.act(async () => { store.addCustomer(newCustomer({ openingBalance: 100.005 }) as any); });
  const list = savedData().customers || [];
  assert.strictEqual(list.length, 1, `العميل مايتضافش برصيد بكسور — العدد ${list.length}`);
  assert.ok(alerts.some(a => /خانتين عشريتين/.test(a)), `ورسالة بتقول الخانتين — ${alerts.join(' | ').slice(0, 130)}`);
  await app.unmount();
}

// ── ٢) تعديل الافتتاحي لـ١٠٠٫٠٠٥ ⇒ مرفوض قبل أي تأكيد ──
{
  const { app, store, alerts } = await boot();
  await app.act(async () => { store.updateCustomer('c1', { openingBalance: 100.005 } as any); });
  const c: any = (savedData().customers || []).find((x: any) => x.id === 'c1');
  assert.strictEqual(Number(c.openingBalance), 0, `الافتتاحي مااتغيّرش — بقى ${c.openingBalance}`);
  assert.ok(alerts.some(a => /خانتين عشريتين/.test(a)), `ورسالة — ${alerts.join(' | ').slice(0, 130)}`);
  await app.unmount();
}

// ── ٣) إجمالي سطر مخالف (٢×١٠٠ = ٢٠٠ مقابل ٢٥٠) عند الإضافة ⇒ مرفوض ──
// ملاحظة: سماحية القرش الواحد (٠٫٠١) هي سلوك r59d نفسه وحارس r48 بيعتمد عليها
// (خصم قرش على السطر)، فالفييكستشر بيستخدم فرقًا أكبر من قرش.
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.addInvoice({
      customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 250 }],
      subtotal: 250, discount: 0, total: 250, notes: ''
    } as any, 0);
  });
  assert.strictEqual(ok, false, 'إجمالي سطر ٢٥٠ لكمية×سعر ٢٠٠ لازم يترفض');
  assert.strictEqual((savedData().invoices || []).length, 0, 'وماتسجلتش');
  assert.ok(alerts.some(a => /مش الكمية × السعر/.test(a)), `ورسالة بالسبب — ${alerts.join(' | ').slice(0, 130)}`);
  await app.unmount();
}

// ── تحكّم: افتتاحي سليم وفاتورة سليمة لسه بيعدّوا ──
{
  const { app, store, alerts } = await boot();
  await app.act(async () => { store.addCustomer(newCustomer({ name: 'سليم', openingBalance: 250.5 }) as any); });
  assert.strictEqual((savedData().customers || []).length, 2, `افتتاحي ٢٥٠٫٥ بيتقبل — ${alerts.join(' | ').slice(0, 120)}`);
  let ok: any;
  await app.act(async () => {
    ok = store.addInvoice({
      customerId: 'c1', customerName: 'عميل', date: '2026-12-10',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
      subtotal: 200, discount: 0, total: 200, notes: ''
    } as any, 0);
  });
  assert.strictEqual(ok, true, 'وفاتورة سليمة بتتسجل');
  await app.unmount();
}

console.log('PASS E931: الافتتاحي بخانتين وسقف (إضافة وتعديل)، وإجمالي السطر لازم يطابق كمية×سعر');
