/**
 * E286 (R38 / قرار المالك ١٤ ديسمبر): رصيد المندوب = مستلم − مرتجع − مدفوع،
 * و«دفعة زيادة» بيان مش خصم.
 *
 * العيب المقاس على السورس قبل القرار: استلام ٥×٢٠ (١٠٠) مدفوع ٨٠، ثم تعديل
 * الإجمالي لـ٣×٢٠ (٦٠) والمدفوع سايبه ٨٠ ⇒ الاستلام `{totalValue: 60,
 * paidAmount: 80, overpaidGap: 20}` وصف الدفعة **٨٠** والرصيد **−٤٠**.
 * الصح −٢٠: المندوب دفع ٨٠ وبضاعته ٦٠ ⇒ عليه ٢٠. الفرق كان بيتحسب مرتين
 * (جوّه صف الدفعة ومرة في `overpaidGap`).
 *
 * الفرع التاني (استلام مدفوع بالكامل ١٠٠ ثم تعديل الإجمالي لـ٦٠) كان بيقص
 * صف الدفعة لـ٦٠ ويسجّل ٤٠ فرق ⇒ رصيد −٤٠. القرار: الدفعة تفضل **١٠٠**
 * (الكاش الفعلي) والـ٤٠ بيان ⇒ نفس الرصيد −٤٠.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { repBalance } from '../../src/lib/repBalance';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 20, salePrice: 30, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };

async function scenario(paidInitially: number) {
  const seed = makeData({ representatives: [rep], products: [prod] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  (globalThis as any).window.confirm = () => true;
  (globalThis as any).window.alert = () => {};
  const app = await renderApp();
  const store = app.ctx() as any;
  await app.act(async () => {
    store.addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 20 }], paidAmount: paidInitially, date: '2026-12-10', notes: '' });
  });
  const id = savedData().stockReceipts[0].id;
  await app.act(async () => {
    store.updateStockReceipt(id, { representativeId: 'rp1', representativeName: 'مندوب',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitCost: 20 }], paidAmount: paidInitially, date: '2026-12-10', notes: '' });
  });
  const d = savedData();
  const balance = repBalance(d, 'rp1');
  const payments = (d.payments || []).reduce((s: number, p: any) => s + Number(p.amount || 0), 0);
  await app.unmount();
  return { d, balance, payments };
}

// ── فرع (أ): مدفوع ٨٠ على استلام ١٠٠، ثم الإجمالي بقى ٦٠ ──
{
  const { d, balance, payments } = await scenario(80);
  const rec = d.stockReceipts[0];
  assert.strictEqual(Number(rec.totalValue), 60, 'إجمالي الاستلام بعد التعديل ٦٠');
  assert.strictEqual(Number(rec.paidAmount), 80, `المسدد على الاستلام = الكاش الفعلي ٨٠ — طلع ${rec.paidAmount}`);
  assert.strictEqual(payments, 80, `صف الدفعة = ٨٠ (بلا قص) — طلع ${payments}`);
  assert.strictEqual(Number(rec.overpaidGap), 20, `والزيادة مسجَّلة بيان = ٢٠ — طلع ${rec.overpaidGap}`);
  assert.strictEqual(balance.balance, -20, `الرصيد ٦٠ − ٨٠ = −٢٠ (مش −٤٠) — طلع ${balance.balance}`);
  assert.strictEqual(balance.overpaid, 20, 'والزيادة لسه ظاهرة في نتيجة الرصيد للعرض');
}

// ── فرع (ب): مدفوع ١٠٠ (بالكامل) ثم الإجمالي بقى ٦٠ ──
{
  const { d, balance, payments } = await scenario(100);
  const rec = d.stockReceipts[0];
  assert.strictEqual(Number(rec.totalValue), 60, 'إجمالي الاستلام بعد التعديل ٦٠');
  assert.strictEqual(payments, 100, `صف الدفعة = ١٠٠ الكاش الفعلي (مفيش قص) — طلع ${payments}`);
  assert.strictEqual(Number(rec.paidAmount), 100, `والمسدد على الاستلام ١٠٠ — طلع ${rec.paidAmount}`);
  assert.strictEqual(Number(rec.overpaidGap), 40, `والزيادة بيان = ٤٠ — طلع ${rec.overpaidGap}`);
  assert.strictEqual(balance.balance, -40, `الرصيد ٦٠ − ١٠٠ = −٤٠ (زي ما كان) — طلع ${balance.balance}`);
}
console.log('PASS E286: الفرعين بقوا ٦٠−٨٠=−٢٠ و٦٠−١٠٠=−٤٠، والدفعة بقت الكاش الفعلي والزيادة بيان');
