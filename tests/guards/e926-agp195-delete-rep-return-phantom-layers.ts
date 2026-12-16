/**
 * E926 (AGP-195 / P-022 / C-01): حذف مرتجع المندوب كان بيسيب طبقات شبحية.
 *
 * العيب المقاس (من التقرير): الاستعادة كانت بتضيف طبقة بكامل كمية المرتجع بلا
 * تقصيص على الرصيد الفعلي، وبلا `trimPhantomLayers` وبلا ترشيح طبقات فاضية.
 * السيناريو: رصيد ١٠ بطبقة ١٠@٦٠ ⇒ مرتجع مندوب ١٠ (الرصيد ٠ بلا طبقات) ⇒ بيع ٥
 * (الرصيد ٥−) ⇒ حذف المرتجع: الرصيد ٥ لكن الطبقة ١٠@٦٠ = ٦٠٠ بدل ٣٠٠، والخمسة
 * الشبحية بياكلها البيع الجاي بتكلفة «معروفة» مخترعة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const layer = { id: 'L1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'rcpt-1', date: '2026-12-01' };
// مرتجع المندوب بيتطلب استلام مسجّل للمندوب (سقف المرتجع) — بنسجّل استلام ١٠@٦٠
const receipt = { id: 'rcpt-1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], total: 600, totalValue: 600,
  paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now };

async function boot(extra: any = {}) {
  const alerts: string[] = [];
  // AGP-101: البيع بقى يتطلب عميلًا موجودًا — الفيكستشر كان بيبيع لـ'c1' مش مسجّل.
  const customer = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
    openingBalance: 0, createdAt: now, updatedAt: now };
  const seed = makeData({ products: [{ ...prod }], representatives: [rep], stockReceipts: [{ ...receipt }],
    inventoryLayers: [{ ...layer }], customers: [{ ...customer }], ...extra });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}
const layerQty = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + Number(l.quantity || 0), 0);
const layerValue = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + Number(l.quantity || 0) * Number(l.unitCost || 0), 0);

// ── السيناريو المقاس: رصيد ١٠ ⇒ مرتجع مندوب ١٠ ⇒ بيع ٥ ⇒ حذف المرتجع ──
const { app, store, alerts } = await boot();
let repRetId: string | undefined;
await app.act(async () => {
  store.addRepresentativeReturn({
    representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 60 }],
    totalValue: 600, notes: ''
  } as any);
  repRetId = (savedData().representativeReturns || [])[0]?.id;
});
assert.ok(repRetId, `مرتجع المندوب اتسجل — الرسائل: ${alerts.join(' | ').slice(0, 200)}`);
{
  const d = savedData();
  const p: any = (d.products || []).find((x: any) => x.id === 'p1');
  assert.strictEqual(Number(p.currentStock), 0, `بعد المرتجع الرصيد ٠ — بقى ${p.currentStock}`);
}

// بيع ٥ والرصيد صفر ⇒ ٥−
await app.act(async () => {
  store.addInvoice({
    customerId: 'c1', customerName: 'عميل', date: '2026-12-06',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, notes: ''
  } as any, 0);
});

await app.act(async () => { store.deleteRepresentativeReturn(repRetId as string); });

const d = savedData();
const p: any = (d.products || []).find((x: any) => x.id === 'p1');
assert.strictEqual(Number(p.currentStock), 5, `بعد الحذف الرصيد ٥ — بقى ${p.currentStock}`);
assert.strictEqual(layerQty(d), 5,
  `ومجموع الطبقات = الرصيد ٥ — بقى ${layerQty(d)} (الطبقة رجعت بكامل الـ١٠ ⇒ ٥ وحدات شبحية)`);
assert.strictEqual(layerValue(d), 300,
  `وقيمة المخزون ٣٠٠ (٥×٦٠) — بقت ${layerValue(d)} (١٠×٦٠ = ٦٠٠ شبحية)`);
assert.ok((d.inventoryLayers || []).every((l: any) => Number(l.quantity) > 0.00001), 'ومفيش طبقة فاضية مسيبة');

console.log('PASS E926: حذف مرتجع المندوب بيقص الطبقات على الرصيد (٥ وحدات · قيمة ٣٠٠) — مفيش طبقات شبحية');
await app.unmount();
