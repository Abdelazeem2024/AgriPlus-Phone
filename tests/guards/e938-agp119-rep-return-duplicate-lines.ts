/**
 * E938 (AGP-119 / P-068 / N-6): مرتجع مندوب بسطور مكررة بينزّل الرصيد تحت الصفر.
 *
 * المقاس: رصيد ٦ · مرتجع مندوب بسطرين ٣+٣ لنفس الصنف. الفحص كان **لكل سطر
 * لوحده** (٣ ≤ ٦ يعدي، ٣ ≤ ٦ يعدي) ⇒ الرصيد ٦−٦ = ٠ والطبقات تتقصّ غلط، ولو
 * السطرين ٥+٥ كان الرصيد يبقى −٤. الصح: تجميع الكمية لكل صنف قبل المقارنة.
 *
 * تحكّم إيجابي: سطرين ٢+٣ (المجموع ٥ ≤ ٦) لازم يعدّوا — وإلا الرفض يبقى قفلًا.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
console.log('E938 · AGP-119 · سطور مرتجع المندوب المكررة');
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 6, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const receipt = { id: 'rcpt-1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 20, unitCost: 60 }], total: 1200, totalValue: 1200,
  paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now };
const layer = { id: 'L1', productId: 'p1', quantity: 6, unitCost: 60, receiptId: 'rcpt-1', date: '2026-12-01' };

async function boot() {
  const seed = makeData({ products: [{ ...prod }], representatives: [{ ...rep }],
    stockReceipts: [{ ...receipt }], inventoryLayers: [{ ...layer }] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}

const twoLines = (a: number, b: number) => ({
  representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-05',
  items: [
    { productId: 'p1', productName: 'صنف', quantity: a, unitPrice: 60 },
    { productId: 'p1', productName: 'صنف', quantity: b, unitPrice: 60 }
  ],
  totalValue: (a + b) * 60, notes: ''
});

// ── ١) ٥+٥ على رصيد ٦ ⇒ مرفوض والرصيد ما ينزلش ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.addRepresentativeReturn(twoLines(5, 5) as any); });
  const d = savedData();
  const p: any = (d.products || []).find((x: any) => x.id === 'p1');
  assert.strictEqual(ok, false, `سطرين ٥+٥ على رصيد ٦ لازم يترفضوا — الرسائل: ${alerts.join(' | ').slice(0, 160)}`);
  assert.strictEqual(Number(p.currentStock), 6, `والرصيد يفضل ٦ — بقى ${p.currentStock}`);
  assert.strictEqual((d.representativeReturns || []).length, 0, 'وماتسجلش مرتجع');
  assert.ok(alerts.some(a => /المخزون غير كاف/.test(a)), 'وبرسالة تقول المخزون غير كاف');
  await app.unmount();
}

// ── تحكّم إيجابي: ٢+٣ = ٥ على رصيد ٦ ⇒ يعدي والرصيد ١ ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.addRepresentativeReturn(twoLines(2, 3) as any); });
  const d = savedData();
  const p: any = (d.products || []).find((x: any) => x.id === 'p1');
  assert.strictEqual(ok, true, `سطرين ٢+٣ لازم يعدّوا — الرسائل: ${alerts.join(' | ').slice(0, 160)}`);
  assert.strictEqual(Number(p.currentStock), 1, `والرصيد ١ — بقى ${p.currentStock}`);
  assert.strictEqual((d.representativeReturns || []).length, 1, 'والمرتجع اتسجل');
  await app.unmount();
}

console.log('PASS E938: مرتجع المندوب بيتجمّع لكل صنف قبل فحص المخزون (سطور مكررة مرفوضة، والمجموع السليم يعدي)');
