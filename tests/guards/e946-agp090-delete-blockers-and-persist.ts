/**
 * E946 (AGP-090 / P-038 / U-041): حذف مندوب/صنف/عميل بيسيب يتامى وينجح كاذبًا.
 *
 * المقاس على r59d:
 *  - حذف الصنف كان بيفحص المرتجعات **السارية** بس ⇒ طبقة تكلفة يتيمة (بضاعة
 *    وهمية في التقييم) أو مرتجع ملغي كانوا بيفضلوا بيشاوروا على صنف مش موجود.
 *  - حذف المندوب كان بيفحص مستنداته هو بس ⇒ عميل مربوط بيه أو سطر أول مدة
 *    بيفضل يتيمًا.
 *  - حذف العميل كان بيسيب مرتجعه الملغي يتيمًا ⇒ التصدير يرفض الملف بعدها.
 *  - نتيجة الحفظ (`persist`) كانت بتتجاهل في حذف المندوب والصنف ⇒ الشاشة تقول
 *    «اتحذف» والسجل يرجع بعد إعادة التشغيل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-15T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const prod2 = { ...prod, id: 'p2', name: 'صنف ٢' };
const rep = { id: 'r1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
  representativeId: 'r1', openingBalance: 0, createdAt: now, updatedAt: now };
const cust2 = { ...cust, id: 'c2', name: 'عميل ٢', representativeId: '' };

async function boot(extra: any = {}) {
  const seed: any = makeData({ products: [{ ...prod }, { ...prod2 }], representatives: [{ ...rep }],
    customers: [{ ...cust }, { ...cust2 }], ...extra });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}

// ── ١) صنف عليه طبقة تكلفة يتيمة ⇒ الحذف مرفوض ──
{
  const { app, store, alerts } = await boot({
    inventoryLayers: [{ id: 'L1', productId: 'p1', quantity: 3, unitCost: 60, receiptId: 'gone', date: '2026-12-01' }]
  });
  let ok: any;
  await app.act(async () => { ok = store.deleteProduct('p1'); });
  assert.strictEqual(ok, false, `صنف عليه طبقة تكلفة مايتحذفش — الرسائل: ${alerts.join(' | ').slice(0, 150)}`);
  assert.ok((savedData().products || []).some((p: any) => p.id === 'p1'), 'والصنف لسه موجود');
  assert.ok(alerts.some(a => /طبقة/.test(a)), 'والرسالة بتقول طبقة تكلفة');
  // قرار المشرف: المنع يسمّي المانع ويدّي خطوة خروج
  assert.ok(alerts.some(a => /الخطوة:/.test(a)), 'والرسالة بتدّي خطوة خروج مش منع ساكت');
  assert.ok(alerts.some(a => /اعمل جرد/.test(a)), 'وبتقول للطبقة: اعمل جرد من شاشة الأصناف');
  await app.unmount();
}

// ── ٢) صنف ظاهر في مرتجع ملغي ⇒ الحذف مرفوض ──
{
  const { app, store, alerts } = await boot({
    returns: [{ id: 'ret1', invoiceId: 'inv-gone', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
      total: 100, refundAmount: 0, cancelledAt: '2026-12-03T00:00:00.000Z', notes: '', createdAt: now, updatedAt: now }]
  });
  let ok: any;
  await app.act(async () => { ok = store.deleteProduct('p1'); });
  assert.strictEqual(ok, false, `صنف في مرتجع ملغي مايتحذفش — ${alerts.join(' | ').slice(0, 150)}`);
  assert.ok(alerts.some(a => /مرتجع ملغي/.test(a)), 'والرسالة بتقول مرتجع ملغي');
  assert.ok(alerts.some(a => /مرتجع 2026-12-02/.test(a)), 'وبتسمّي المرتجع بتاريخه مش «مش ممكن»');
  assert.ok(alerts.some(a => /الخطوة:/.test(a)), 'وبتدّي خطوة خروج');
  await app.unmount();
}

// ── ٣) مندوب مربوط بيه عميل ⇒ الحذف مرفوض ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.deleteRepresentative('r1'); });
  assert.strictEqual(ok, false, `مندوب عليه عميل مايتحذفش — ${alerts.join(' | ').slice(0, 150)}`);
  assert.ok(alerts.some(a => /عميل/.test(a)), 'والرسالة بتقول مربوط بيه عميل');
  assert.ok(alerts.some(a => /عميل ١|عميل/.test(a)) && alerts.some(a => /الخطوة:/.test(a)),
    'وبتسمّي العميل وبتدّي خطوة (غيّر مندوب العميل أو أوقف المندوب)');
  assert.ok(alerts.some(a => /غيّر مندوب العميل/.test(a)), 'والخطوة مكتوبة بالاسم');
  await app.unmount();
}

// ── ٤) عميل له مرتجع ملغي ⇒ الحذف مرفوض (بيفضل يتيم والتصدير يرفضه) ──
{
  const { app, store, alerts } = await boot({
    returns: [{ id: 'ret2', invoiceId: 'inv-gone', customerId: 'c2', customerName: 'عميل ٢', date: '2026-12-02',
      items: [{ productId: 'p2', productName: 'صنف ٢', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
      total: 100, refundAmount: 0, cancelledAt: '2026-12-03T00:00:00.000Z', notes: '', createdAt: now, updatedAt: now }]
  });
  let ok: any;
  await app.act(async () => { ok = store.deleteCustomer('c2'); });
  assert.strictEqual(ok, false, `عميل له مرتجع ملغي مايتحذفش — ${alerts.join(' | ').slice(0, 150)}`);
  assert.ok(alerts.some(a => /مرتجع 2026-12-02/.test(a)), 'والرسالة بتسمّي المرتجع الملغي بتاريخه');
  assert.ok(alerts.some(a => /الخطوة:/.test(a)), 'وبتدّي خطوة خروج');
  await app.unmount();
}

// ── تحكّم إيجابي: صنف نضيف ومندوب نضيف بيتحذفوا عادي ──
{
  const { app, store, alerts } = await boot({ customers: [{ ...cust2 }] });
  let okP: any, okR: any;
  await app.act(async () => { okP = store.deleteProduct('p2'); });
  await app.act(async () => { okR = store.deleteRepresentative('r1'); });
  assert.strictEqual(okP, true, `صنف نضيف بيتحذف — ${alerts.join(' | ').slice(0, 150)}`);
  assert.strictEqual(okR, true, `مندوب نضيف بيتحذف — ${alerts.join(' | ').slice(0, 150)}`);
  assert.ok(!(savedData().products || []).some((p: any) => p.id === 'p2'), 'والصنف اتشال فعلًا');
  assert.ok(!(savedData().representatives || []).some((r: any) => r.id === 'r1'), 'والمندوب اتشال فعلًا');
  await app.unmount();
}

console.log('PASS E946: حذف الصنف/المندوب/العميل بيفحص كل اليتامى وبينجح بس لما الحفظ ينجح');
