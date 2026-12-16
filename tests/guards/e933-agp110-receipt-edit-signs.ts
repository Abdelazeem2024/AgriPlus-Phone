/**
 * E933 (AGP-110 / P-059 / C-09): تعديل الاستلام كان بلا فحص إشارة/NaN.
 *
 * المقاس في التقرير: في `updateStockReceipt` (بخلاف الإنشاء) تكلفة ٦٠− بتعدّي
 * فتصبح طبقة بإجمالي سالب، وكمية سالبة قد تعدّي لو الرصيد النهائي مش تحت الصفر،
 * وNaN في التكلفة ينتشر في الإجمالي والطبقة. وكذلك حقل التاريخ في شاشة الاستلام
 * كان بلا `required`.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
console.log('E933 · AGP-110 · تعديل الاستلام: إشارة الكمية والتكلفة');
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const receipt = { id: 'rcpt-1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], total: 600, totalValue: 600,
  paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now };
const layer = { id: 'L1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'rcpt-1', date: '2026-12-01' };

async function boot() {
  const seed = makeData({ products: [{ ...prod }], representatives: [rep], stockReceipts: [JSON.parse(JSON.stringify(receipt))],
    inventoryLayers: [{ ...layer }] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}
const patch = (itemOver: any = {}) => ({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60, ...itemOver }],
  total: 600, paidAmount: 0, overpaidGap: 0, notes: '', updatedAt: now });

const cases: Array<[string, any, RegExp]> = [
  ['تكلفة سالبة', patch({ unitCost: -60 }), /تكلفة الوحدة لازم تكون رقماً من صفر/],
  ['كمية سالبة', patch({ quantity: -5 }), /كمية الاستلام لازم تكون رقماً من صفر وطالع/],
  ['تكلفة NaN', patch({ unitCost: NaN }), /تكلفة الوحدة لازم تكون رقماً من صفر/],
  ['كمية NaN', patch({ quantity: NaN }), /كمية الاستلام لازم تكون رقماً من صفر وطالع/]
];

for (const [label, payload, re] of cases) {
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.updateStockReceipt('rcpt-1', payload as any); });
  assert.strictEqual(ok, false, `${label}: التعديل لازم يترفض`);
  const d = savedData();
  const r: any = (d.stockReceipts || []).find((x: any) => x.id === 'rcpt-1');
  assert.strictEqual(Number(r.items[0].quantity), 10, `${label}: والاستلام مااتغيّرش`);
  assert.ok((d.inventoryLayers || []).every((l: any) => Number(l.unitCost) >= 0),
    `${label}: ومفيش طبقة بتكلفة سالبة`);
  assert.ok(alerts.some(a => re.test(a)), `${label}: ورسالة بتسمّي السبب — ${alerts.join(' | ').slice(0, 130)}`);
  await app.unmount();
}

// ── تحكّم إيجابي: تعديل سليم (١٢ وحدة بـ٧٠) لازم ينجح ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.updateStockReceipt('rcpt-1', patch({ quantity: 12, unitCost: 70 }) as any); });
  assert.strictEqual(ok, true, `تعديل سليم لازم ينجح — ${alerts.join(' | ').slice(0, 130)}`);
  const r: any = (savedData().stockReceipts || []).find((x: any) => x.id === 'rcpt-1');
  assert.strictEqual(Number(r.totalValue), 840, `والإجمالي ١٢×٧٠ = ٨٤٠ — بقى ${r.totalValue}`);
  await app.unmount();
}

// ── حقل التاريخ في شاشة الاستلام بقى required ──
{
  const src = fs.readFileSync(new URL('../../src/pages/StockReceipts.tsx', import.meta.url), 'utf8');
  assert.ok(/<input type="date" required/.test(src), 'حقل تاريخ الاستلام في الشاشة لازم يكون required');
}

console.log('PASS E933: تعديل الاستلام بيرفض الكمية/التكلفة السالبة وNaN قبل أي كتابة، والتعديل السليم بينجح، والتاريخ required');
