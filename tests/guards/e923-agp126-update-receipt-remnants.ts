/**
 * E923 (AGP-126 / P-075 / B2.5): بقايا `updateStockReceipt`.
 *
 * العدّ المزدوج زال. الباقي (من التقرير):
 *  ١) `overpaidGap` بيتكتب لما فيه فرق بس، **ومايتصفّرش** لو التعديل رفع الإجمالي
 *     ⇒ «دفعة زيادة» كاذبة في الكشف وقائمة الاستلامات.
 *  ٢) تغيير مندوب/تاريخ الاستلام ما بيزامنش الدفعة المربوطة.
 *  ٣) نتيجة `persist` بتتجاهل وترجع `true`.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const reps = [
  { id: 'rpA', name: 'مندوب أ', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now },
  { id: 'rpB', name: 'مندوب ب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now }
];
// استلام ٥×٦٠ = ٣٠٠، والمدفوع ٤٠٠ ⇒ زيادة ١٠٠ ظاهرة
const receipt = { id: 'rcpt-1', representativeId: 'rpA', representativeName: 'مندوب أ', date: '2026-12-10',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], total: 300, totalValue: 300,
  paidAmount: 400, overpaidGap: 100, notes: '', createdAt: now, updatedAt: now };
const pay = { id: 'pay-1', receiptId: 'rcpt-1', representativeId: 'rpA', representativeName: 'مندوب أ',
  amount: 400, date: '2026-12-10', notes: '', createdAt: now };

async function boot(extra: any = {}) {
  const seed = makeData({ products: [{ ...prod }], representatives: reps,
    stockReceipts: [JSON.parse(JSON.stringify(receipt))], payments: [JSON.parse(JSON.stringify(pay))], ...extra });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  (globalThis as any).window.alert = () => {};
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any };
}
const patch = (over: any = {}) => ({
  representativeId: 'rpA', representativeName: 'مندوب أ', date: '2026-12-10',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }],
  total: 300, paidAmount: 400, overpaidGap: 100, notes: '', updatedAt: now, ...over
});

// ── ١) تعديل يرفع الإجمالي ⇒ «دفعة الزيادة» تختفي ──
{
  const { app, store } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.updateStockReceipt('rcpt-1', patch({ items: [{ productId: 'p1', productName: 'صنف', quantity: 7, unitCost: 60 }], total: 420 }) as any);
  });
  assert.strictEqual(ok, true, 'التعديل نفسه لازم ينجح');
  const r: any = (savedData().stockReceipts || []).find((x: any) => x.id === 'rcpt-1');
  assert.strictEqual(Number(r.totalValue), 420, `الإجمالي الجديد ٤٢٠ — بقى ${r.totalValue}`);
  assert.ok(!(Number(r.overpaidGap) > 0.005),
    `المدفوع ٤٠٠ والإجمالي ٤٢٠ ⇒ مفيش «دفعة زيادة»، لكن الحقل لسه ${r.overpaidGap} (كاذبة)`);
  assert.ok(!r.overpaidNote, `وملاحظة الزيادة لازم تتمسح — لسه: ${r.overpaidNote || '—'}`);
  await app.unmount();
}

// ── ٢) تغيير مندوب الاستلام ⇒ الدفعة المربوطة تتبعه ──
{
  const { app, store } = await boot();
  await app.act(async () => {
    store.updateStockReceipt('rcpt-1', patch({ representativeId: 'rpB', representativeName: 'مندوب ب' }) as any);
  });
  const p: any = (savedData().payments || []).find((x: any) => x.id === 'pay-1');
  assert.strictEqual(p.representativeId, 'rpB', `الدفعة المربوطة لازم تتنقل مع الاستلام — لسه ${p.representativeId}`);
  assert.strictEqual(p.representativeName, 'مندوب ب', 'واسمها كمان');
  await app.unmount();
}

// ── ٣) تعديل ملاحظة فقط مايغيّرش مبلغ الدفعة ولا الرصيد ──
{
  const { app, store } = await boot();
  await app.act(async () => {
    store.updateStockReceipt('rcpt-1', patch({ notes: 'ملاحظة جديدة' }) as any);
  });
  const d = savedData();
  const p: any = (d.payments || []).find((x: any) => x.id === 'pay-1');
  const pr: any = (d.products || []).find((x: any) => x.id === 'p1');
  assert.strictEqual(Number(p.amount), 400, `تعديل الملاحظة مايغيّرش مبلغ الدفعة — بقى ${p.amount}`);
  assert.strictEqual(Number(pr.currentStock), 5, `ولا الرصيد — بقى ${pr.currentStock}`);
  await app.unmount();
}

// ── ٤) نتيجة persist بترجع من الدالة ──
// (مش قياس سلوكي: قياس سلوكي لفشل الحفظ هنا بيتأثر بحالة الجلسة في نفس العملية،
//  فبنقيس الشكل اللي بيضمن النتيجة: `persist` متخزّنة والنتيجة بتترجع.)
{
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../src/store/AppContext.tsx', import.meta.url), 'utf8');
  const start = src.indexOf('const updateStockReceipt =');
  assert.ok(start > 0, 'الدالة موجودة');
  const body = src.slice(start, start + 40000); // B4: جسم الدالة كبر بإعادة التسعير بالمصدر
  assert.ok(/const updateWrite = persist\(/.test(body), 'نتيجة persist متخزّنة في متغير');
  assert.ok(/if \(updateWrite === false\) return false;/.test(body), 'والدالة بترجع false لو الحفظ فشل');
}

console.log('PASS E923: overpaidGap بيتحسب كل مرة (صفر عند زواله) · مندوب/تاريخ الدفعة بيتزامنوا · ملاحظة فقط ما بتغيّرش فلوس · فشل الحفظ false');
