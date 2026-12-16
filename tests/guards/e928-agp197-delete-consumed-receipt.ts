/**
 * E928 (AGP-197 / P-024 / C-04): حذف استلام جزئي الاستهلاك.
 *
 * العيب المقاس (من التقرير): استلام اتستهلك جزء منه (اتبيع) كان بيتحذف بخصم
 * **كامل** الكمية من المخزون وإزالة الطبقة المتبقية بس ⇒ المخزون يبقى أقل بقدر
 * اللي اتباع، والطبقات زائدة شبحية.
 *
 * القرار المتّخذ هنا: الحذف **مرفوض** لو أي وحدة من الاستلام خرجت من طبقاته
 * (اتباعت)، برسالة بتقول يتعدّل بدل ما يتحذف — لأن الحذف الجزئي بيقلب أرقام
 * المخزون والتكلفة بصامت. والاستلام اللي لسه ما اتستهلكش بيتحذف زي الأول.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 6, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
// استلام ١٠@٦٠، اتباع منه ٤ ⇒ فاضل طبقة ٦ والمخزون ٦
const receipt = { id: 'rcpt-1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], total: 600, totalValue: 600,
  paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now };
const layer = { id: 'L1', productId: 'p1', quantity: 6, unitCost: 60, receiptId: 'rcpt-1', date: '2026-12-01' };

async function boot(seedExtra: any = {}) {
  const seed = makeData({ products: [{ ...prod }], representatives: [rep], stockReceipts: [{ ...receipt }],
    inventoryLayers: [{ ...layer }], ...seedExtra });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}

// ── ١) استلام مستهلك جزئيًا ⇒ الحذف مرفوض والأرقام ما بتتحركش ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => { ok = store.deleteStockReceipt('rcpt-1', { silent: true }); });
  assert.strictEqual(ok, false, 'حذف استلام اتباع منه ٤ من ١٠ لازم يترفض');
  const d = savedData();
  assert.strictEqual((d.stockReceipts || []).length, 1, 'والاستلام يفضل موجود');
  const p: any = (d.products || []).find((x: any) => x.id === 'p1');
  assert.strictEqual(Number(p.currentStock), 6, `والمخزون يفضل ٦ — بقى ${p.currentStock}`);
  assert.ok(alerts.some(a => /اتباعت بالفعل/.test(a)), `ورسالة بتقول إن بضاعة منه اتباعت — ${alerts.join(' | ').slice(0, 150)}`);
  await app.unmount();
}

// ── ٢) استلام ما اتستهلكش ⇒ الحذف زي الأول ──
{
  const untouched = { ...layer, quantity: 10 };
  const { app, store } = await boot({ inventoryLayers: [untouched], products: [{ ...prod, currentStock: 10 }] });
  let ok: any;
  await app.act(async () => { ok = store.deleteStockReceipt('rcpt-1', { silent: true }); });
  assert.strictEqual(ok, true, 'استلام كامل على الرف لازم يتحذف');
  const d = savedData();
  assert.strictEqual((d.stockReceipts || []).length, 0, 'واتشال');
  const p: any = (d.products || []).find((x: any) => x.id === 'p1');
  assert.strictEqual(Number(p.currentStock), 0, `والمخزون رجع ٠ — بقى ${p.currentStock}`);
  await app.unmount();
}

console.log('PASS E928: حذف استلام مستهلك جزئيًا مرفوض (المخزون والطبقة ما بيتحركوش)، وغير المستهلك بيتحذف');
