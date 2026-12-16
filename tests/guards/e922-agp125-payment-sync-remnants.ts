/**
 * E922 (AGP-125 / P-074 / B2.4): بقايا مزامنة `paidAmount` عند تعديل/حذف دفعة.
 *
 * ما صحّ سابقًا: حذف/تعديل الدفعة المربوطة بيزامن `paidAmount`.
 * الباقي (من التقرير):
 *  ١) نقل دفعة **مربوطة** لمندوب تاني مسموح وبلا فحص ⇒ استلام أ ٣٠٠ مدفوع ٣٠٠،
 *     نقل الدفعة لب: `paidAmount` أ = ٢٠٠ ورصيد أ = ٣٠٠ ورصيد ب = ٢٠٠−.
 *  ٢) حذف دفعة بمعرّف مش موجود «بينجح» ويسجّل سطر تدقيق لحذف ما حصلش.
 *  ٣) نتيجة `persist` في الحذف كانت بتتجاهل وترجع `true`.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const reps = [
  { id: 'rpA', name: 'مندوب أ', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now },
  { id: 'rpB', name: 'مندوب ب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now }
];
const receipt = { id: 'rcpt-A', representativeId: 'rpA', representativeName: 'مندوب أ', date: '2026-12-10',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 5, cost: 60, total: 300 }], total: 300, totalValue: 300,
  paidAmount: 300, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now };
const payA = { id: 'pay-A', representativeId: 'rpA', representativeName: 'مندوب أ', amount: 300,
  date: '2026-12-10', receiptId: 'rcpt-A', notes: '', createdAt: now };

async function boot(extra: any = {}) {
  const seed = makeData({ products: [prod], representatives: reps, stockReceipts: [JSON.parse(JSON.stringify(receipt))],
    payments: [JSON.parse(JSON.stringify(payA))], ...extra });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}

// ── ١) نقل دفعة مربوطة لمندوب تاني ⇒ مرفوض ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.updatePayment('pay-A', { representativeId: 'rpB', representativeName: 'مندوب ب', amount: 200, date: '2026-12-10', receiptId: 'rcpt-A', notes: '' } as any);
  });
  assert.strictEqual(ok, false, 'نقل دفعة مربوطة لمندوب تاني لازم يترفض');
  const d = savedData();
  const r: any = (d.stockReceipts || []).find((x: any) => x.id === 'rcpt-A');
  assert.strictEqual(Number(r.paidAmount), 300, `وpaidAmount الاستلام يفضل ٣٠٠ — بقى ${r.paidAmount}`);
  const pay: any = (d.payments || []).find((x: any) => x.id === 'pay-A');
  assert.strictEqual(pay.representativeId, 'rpA', 'والدفعة تفضل على مندوبها');
  assert.ok(alerts.some(a => /مش ينفع تتنقل لمندوب تاني/.test(a)), `ورسالة بتقول السبب — ${alerts.join(' | ').slice(0, 140)}`);
  await app.unmount();
}

// ── ٢) حذف معرّف مش موجود ⇒ false وبلا سطر تدقيق ──
{
  const { app, store } = await boot();
  const before = (savedData().auditLogs || []).length;
  let ok: any;
  await app.act(async () => { ok = store.deletePayment('pay-ghost', { silent: true }); });
  assert.strictEqual(ok, false, 'حذف دفعة مش موجودة لازم يرجّع false');
  const after = (savedData().auditLogs || []).length;
  assert.strictEqual(after, before, `ومفيش سطر تدقيق لحذف ما حصلش — زاد ${after - before}`);
  await app.unmount();
}

// ── ٣) فشل حفظ حقيقي ⇒ false ──
{
  const { app, store } = await boot();
  const W: any = globalThis as any;
  const disk: any = JSON.parse(W.localStorage.getItem('agri-plus-data'));
  disk.revision = Number(disk.revision || 0) + 5;
  W.localStorage.setItem('agri-plus-data', JSON.stringify(disk));
  let ok: any;
  await app.act(async () => { ok = store.deletePayment('pay-A', { silent: true }); await new Promise(r => setTimeout(r, 40)); });
  assert.strictEqual(ok, false, 'حذف مع فشل الحفظ لازم يرجّع false');
  await app.unmount();
}

console.log('PASS E922: نقل دفعة مربوطة لمندوب تاني مرفوض · حذف معرّف مش موجود false بلا تدقيق · فشل الحفظ false');
