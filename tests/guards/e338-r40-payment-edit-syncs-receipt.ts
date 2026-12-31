/**
 * E338 (r40 / B-09): تعديل مبلغ دفعة مربوطة باستلام بيعدّل paidAmount و overpaidGap.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const rep = { id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now };
const receipt = () => ({
  id: 'sr1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
  items: [], totalValue: 300, paidAmount: 200, overpaidGap: 0, createdAt: now
});
const pay = (extra: any = {}) => ({
  id: 'pay1', representativeId: 'r1', representativeName: 'مندوب', amount: 200,
  date: '2026-12-02', notes: '', createdAt: now, ...extra
});

async function run(seedPay: any) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ representatives: [rep], stockReceipts: [receipt()], payments: [seedPay] })) } });
  // E1037: تشغيلة تانية = محل جديد — كاش الذاكرة بتاع الأولى ما يسرّبش
  const storage: any = await import('../../src/db/storage');
  storage.restoreMemoryCache?.(null);
  const g = globalThis as any; g.window.confirm = () => true; g.window.alert = () => {};
  const app = await renderApp();
  const store: any = app.ctx();
  let ok: any;
  await app.act(async () => { ok = store.updatePayment('pay1', { representativeId: 'r1', representativeName: 'مندوب', amount: 350, date: '2026-12-02', notes: '' } as any); });
  const d: any = savedData();
  await app.unmount();
  return { ok, receipt: (d.stockReceipts || [])[0], payments: d.payments || [] };
}

const linked = await run(pay({ receiptId: 'sr1' }));
assert.strictEqual(linked.ok, true, 'التعديل نجح (مربوط)');
assert.strictEqual(Number(linked.receipt.paidAmount), 350, `paidAmount يتبع الدفعة — طلع ${linked.receipt.paidAmount}`);
assert.strictEqual(Number(linked.receipt.overpaidGap), 50, `الزيادة 50 — طلعت ${linked.receipt.overpaidGap}`);

const unlinked = await run(pay());
assert.strictEqual(unlinked.ok, true, 'التعديل نجح (بلا receiptId)');
assert.strictEqual(Number(unlinked.receipt.paidAmount), 350, `paidAmount يتبع الدفعة كمان — طلع ${unlinked.receipt.paidAmount}`);
assert.strictEqual(Number(unlinked.payments[0].amount), 350, 'والدفعة اتعدلت');
console.log('PASS E338: تعديل الدفعة بيزامن paidAmount و overpaidGap في الحالتين');
