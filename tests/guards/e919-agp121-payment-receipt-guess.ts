/**
 * E919 (AGP-121 / P-070 / B2.11): ربط دفعة باستلام بالتخمين كان بيزامن استلامًا بريئًا.
 *
 * العيب المقاس (من تقرير الهاتف، مثال المراجع): استلام ٣٠٠ مدفوع ٣٠٠ وعنده
 * دفعته المربوطة، **و**دفعة مستقلة ٣٠٠ لنفس المندوب بلا `receiptId`.
 * تعديل المستقلة لـ٢٠٠ كان بيلاقي «مرشّح وحيد» (الاستلام، لأن paidAmount = ٣٠٠)
 * ويحرّك `paidAmount` لـ٢٠٠ — ودفعة الاستلام نفسها لسه ٣٠٠ ⇒ رقمين متضاربين
 * على نفس الاستلام، بلا تأكيد وبلا كتابة رابط على الدفعة.
 *
 * الحارس بيقيس الحالتين:
 *  أ) الاستلام اللي عنده دفعة مربوطة **مايتلمسش** عند تعديل دفعة مستقلة.
 *  ب) الاستلام اللي **مالوش** دفعة مربوطة لسه بيتزامن، والربط بيتكتب على الدفعة
 *     (عشان إصلاح B-09 ما يضيعش، ومايفضلش تخمين صامت يتكرر).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const receipt = (id: string, paid: number) => ({ id, representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-10',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 5, cost: 60, total: 300 }], total: 300, totalValue: 300,
  paidAmount: paid, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now });

async function boot(seedObj: any) {
  const seed = makeData(seedObj);
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  (globalThis as any).window.confirm = () => true;
  (globalThis as any).window.alert = () => {};
  const app = await renderApp();
  return { app, store: app.ctx() as any };
}

// ── أ) استلام عنده دفعته المربوطة + دفعة مستقلة بنفس المبلغ ──
{
  const linkedPay = { id: 'pay-linked', representativeId: 'rp1', representativeName: 'مندوب', amount: 300,
    date: '2026-12-10', receiptId: 'rcpt-1', notes: '', createdAt: now };
  const freePay = { id: 'pay-free', representativeId: 'rp1', representativeName: 'مندوب', amount: 300,
    date: '2026-12-11', notes: '', createdAt: now };
  const { app, store } = await boot({ products: [prod], representatives: [rep], stockReceipts: [receipt('rcpt-1', 300)], payments: [linkedPay, freePay] });

  await app.act(async () => {
    store.updatePayment('pay-free', { representativeId: 'rp1', representativeName: 'مندوب', amount: 200, date: '2026-12-11', notes: '' } as any);
  });
  const d = savedData();
  const r1: any = (d.stockReceipts || []).find((x: any) => x.id === 'rcpt-1');
  assert.strictEqual(Number(r1.paidAmount), 300,
    `تعديل دفعة مستقلة مايلمسش استلامًا عنده دفعته المربوطة — الاستلام بقى ${r1.paidAmount} ودفعته المربوطة لسه ٣٠٠`);
  const linked: any = (d.payments || []).find((x: any) => x.id === 'pay-linked');
  assert.strictEqual(Number(linked.amount), 300, 'ودفعة الاستلام نفسها ماتغيّرتش');
  const free: any = (d.payments || []).find((x: any) => x.id === 'pay-free');
  assert.strictEqual(Number(free.amount), 200, 'والمستقلة اتعدّلت فعلًا (الإصلاح مانع التعديل)');
  assert.ok(!free.receiptId, 'والمستقلة فضلت بلا رابط — مفيش ربط بالتخمين');
}

// ── ب) استلام مالوش دفعة مربوطة: لسه بيتزامن، والربط بيتكتب على الدفعة ──
{
  const freePay = { id: 'pay-only', representativeId: 'rp1', representativeName: 'مندوب', amount: 300,
    date: '2026-12-11', notes: '', createdAt: now };
  const { app, store } = await boot({ products: [prod], representatives: [rep], stockReceipts: [receipt('rcpt-2', 300)], payments: [freePay] });

  await app.act(async () => {
    store.updatePayment('pay-only', { representativeId: 'rp1', representativeName: 'مندوب', amount: 250, date: '2026-12-11', notes: '' } as any);
  });
  const d = savedData();
  const r2: any = (d.stockReceipts || []).find((x: any) => x.id === 'rcpt-2');
  assert.strictEqual(Number(r2.paidAmount), 250,
    `الاستلام بلا دفعة مربوطة لازم يتزامن مع تعديل دفعته الوحيدة — بقى ${r2.paidAmount}`);
  const pay: any = (d.payments || []).find((x: any) => x.id === 'pay-only');
  assert.strictEqual(pay.receiptId, 'rcpt-2', 'والربط لازم يتكتب على الدفعة عشان مايفضلش تخمين صامت');
}

console.log('PASS E919: تعديل دفعة مستقلة مايلمسش استلامًا عنده دفعته المربوطة، والاستلام بلا دفعة لسه بيتزامن والرابط بيتكتب');
