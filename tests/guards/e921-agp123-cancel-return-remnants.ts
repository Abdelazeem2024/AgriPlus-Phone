/**
 * E921 (AGP-123 / P-072 / B2.14): بقايا إلغاء مرتجع العميل.
 *
 * الأساس الصحيح موجود (صف موسوم، قرار كاش إلزامي، طبقة المرتجع نفسه). البقايا:
 *  ١) فحص المخزون كان **لكل سطر** لوحده: سطرين ٤+٤ على مخزون ٦ بيعدّوا والمخزون
 *     بيبقى ٢−.
 *  ٢) سبب الإلغاء كان بيقبل فاضي، وسجل التدقيق بيكتب «غير مذكور».
 *  ٣) نتيجة `persist` كانت بتتجاهل والدالة بترجع `true` — إلغاء «ناجح» والورق في
 *     الذاكرة بس.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 6, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
const ret = { id: 'ret1', customerId: 'c1', customerName: 'عميل', date: '2026-12-10', total: 800, refundAmount: 0,
  items: [
    { productId: 'p1', productName: 'صنف', quantity: 4, unitPrice: 100, total: 400 },
    { productId: 'p1', productName: 'صنف', quantity: 4, unitPrice: 100, total: 400 }
  ], notes: '', createdAt: now };

async function boot(extra: any = {}) {
  const seed = makeData({ products: [{ ...prod }], customers: [cust], returns: [JSON.parse(JSON.stringify(ret))], ...extra });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}

// ── ١) ٤+٤ على مخزون ٦ ⇒ مرفوض والمخزون مايتغيّرش ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.cancelReturn('ret1', 'سبب حقيقي'); });
  assert.strictEqual(ok, false, 'إلغاء بكمية كلية ٨ على مخزون ٦ لازم يترفض (الفحص لكل سطر كان بيعدّيه)');
  const d = savedData();
  const p: any = (d.products || []).find((x: any) => x.id === 'p1');
  assert.strictEqual(Number(p.currentStock), 6, `والمخزون يفضل ٦ — بقى ${p.currentStock}`);
  const r: any = (d.returns || []).find((x: any) => x.id === 'ret1');
  assert.ok(!r.cancelledAt, 'والمرتجع مايتلغيش');
  assert.ok(alerts.some(a => /مجموع سطور المرتجع/.test(a)), `ورسالة بتقول إن السبب مجموع السطور — ${alerts.join(' | ').slice(0, 140)}`);
  await app.unmount();
}

// ── ٢) سبب فاضي ⇒ مرفوض ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.cancelReturn('ret1', '   '); });
  assert.strictEqual(ok, false, 'إلغاء بلا سبب لازم يترفض');
  const r: any = (savedData().returns || []).find((x: any) => x.id === 'ret1');
  assert.ok(!r.cancelledAt, 'والمرتجع مايتلغيش بلا سبب');
  assert.ok(alerts.some(a => /سبب إلغاء المرتجع مطلوب/.test(a)), `ورسالة بتطلب السبب — ${alerts.join(' | ').slice(0, 140)}`);
  await app.unmount();
}

// ── ٣) فشل حفظ حقيقي ⇒ مفيش «تم» كاذبة ──
{
  const { app, store } = await boot({ products: [{ ...prod, currentStock: 100 }] });
  // القرص بقى أحدث من الجلسة (جلسة تانية كتبت) ⇒ saveData بترفض
  const W: any = globalThis as any;
  const disk: any = JSON.parse(W.localStorage.getItem('agri-plus-data'));
  disk.revision = Number(disk.revision || 0) + 5;
  W.localStorage.setItem('agri-plus-data', JSON.stringify(disk));
  let ok: any;
  await app.act(async () => {
    ok = store.cancelReturn('ret1', 'سبب حقيقي');
    await new Promise(r => setTimeout(r, 40));
  });
  assert.strictEqual(ok, false, 'إلغاء مع فشل الحفظ لازم يرجّع false (كان بيرجّع true دائمًا)');
  await app.unmount();
}

console.log('PASS E921: ٤+٤ على ٦ مرفوض (تجميع لكل صنف) · سبب فاضي مرفوض · فشل الحفظ = لا إلغاء مبلَّغ');
