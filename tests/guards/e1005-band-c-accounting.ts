/**
 * Band C regression guard — U-09,U-12,U-13,U-20,U-27,U-28,U-29,U-31,
 * U-32,U-33,U-36,U-40. Runs actual program code with worked numbers.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { allocateUnlinkedReturnValues, priceReturnItems } from '../../src/lib/returnPricing';
import { buildInvoicePaymentIndex } from '../../src/lib/invoicePayments';
import { computeProfit, profitValueLabel } from '../../src/lib/profit';
import { applyExpensesToProfit } from '../../src/lib/expenses';
import { buildCustomerStatement, customerBalance, cashRefundAvailability, ambiguousWarningsByName, normalizeCustomerNameKey } from '../../src/lib/statement';
import { repBalance, repBalanceCell, statementPeriod } from '../../src/lib/repBalance';
import { prepareSearchFields, matchesPreparedSearch, matchesSearch } from '../../src/lib/searchNormalize';
import { openingTotals, openingLineCostLabel, parseOpeningCsv, csvRowsToOpeningLines } from '../../src/lib/openingStock';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const eq = (a: number, b: number, msg: string) => assert.strictEqual(r2(a), r2(b), `${msg}: ${a} != ${b}`);
let seed = 123456789;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

/* ---------- U-09 fractional qirsh: total governs ---------- */
{
  const inv: any = { id: 'inv1', customerId: 'c1', number: 'INV-1', date: '2026-01-01', createdAt: '2026-01-01T00:00:00Z',
    subtotal: 100, discount: 0, total: 100,
    items: [{ productId: 'p1', productName: 'x', quantity: 3, unitPrice: 33.33, total: 100, costAtSale: 10 }] };
  const item = (q: number) => [{ productId: 'p1', productName: 'x', quantity: q, unitPrice: 33.33, total: r2(33.33 * q) } as any];
  // full 3 at once closes exactly 100, unit approximate
  let a = allocateUnlinkedReturnValues([inv], [], item(3), '2026-01-02');
  eq(a[0].total, 100, 'U09 full total'); eq(a[0].unitPrice, 33.33, 'U09 approx unit');
  // 1+1+1 sequential with prior returns replayed
  const priors: any[] = []; const totals: number[] = [];
  for (let i = 0; i < 3; i++) {
    const got = allocateUnlinkedReturnValues([inv], priors, item(1), '2026-01-02')[0];
    totals.push(got.total);
    priors.push({ id: 'r' + i, customerId: 'c1', invoiceId: '', date: '2026-01-02', createdAt: `2026-01-02T0${i}:00:00Z`,
      total: got.total, items: [{ productId: 'p1', quantity: 1, unitPrice: got.unitPrice, total: got.total }] });
  }
  assert.deepStrictEqual(totals, [33.33, 33.33, 33.34], 'U09 1+1+1 closing remainder');
  eq(totals.reduce((s, v) => s + v, 0), 100, 'U09 sum closes');
  // priceReturnItems governing + manual edit respected
  const priced = priceReturnItems(item(3), null, [], { customerInvoices: [inv], priorReturns: [], asOfDate: '2026-01-02' } as any);
  eq(priced.total, 100, 'U09 priced total'); assert.strictEqual((priced.pricedItems[0] as any).totalIsGoverning, true);
  const manual = priceReturnItems([{ ...item(2)[0], unitPrice: 40, total: 80, priceManual: true } as any], null, [],
    { customerInvoices: [inv], priorReturns: [], asOfDate: '2026-01-02' } as any);
  eq(manual.total, 80, 'U09 manual unit x qty');
  // 5000 fractional random cases: full return diff <= 0.005 (exact)
  for (let i = 0; i < 5000; i++) {
    const qty = 1 + Math.floor(rnd() * 97);
    const net = r2(1 + rnd() * 10000);
    const iv: any = { ...inv, id: 'iv' + i, subtotal: net, total: net,
      items: [{ productId: 'p1', productName: 'x', quantity: qty, unitPrice: r2(net / qty), total: net, costAtSale: 1 }] };
    const got = allocateUnlinkedReturnValues([iv], [], [{ productId: 'p1', productName: 'x', quantity: qty, unitPrice: r2(net / qty), total: net } as any], '2026-01-02')[0];
    assert.ok(Math.abs(got.total - net) <= 0.005, `U09 random ${i}: ${got.total} vs ${net}`);
  }
  console.log('U-09 ok 33.33+33.33+33.34=100, full=100, 5000 fractional exact');
}

/* ---------- U-12 index vs independent naive model ---------- */
{
  // naive re-derivation of documented legacy semantics, per invoice scan
  const naive = (inv: any, cols: any[], rets: any[]) => {
    const linked = cols.filter(c => c.invoiceId === inv.id);
    const linkedSum = r2(linked.reduce((s, c) => s + (Number(c.amount) || 0), 0));
    let legacy = 0;
    const field = Number(inv.paid) || 0;
    if (field > 0 && !linked.some(c => String(c.id).startsWith('legacy-paid-'))) {
      if (Math.abs(field - linkedSum) > 0.005) legacy = field;
      else if (!linked.every(c => c.source === 'paidNow' || /مسدد الآن|مع فاتورة|مع الفاتورة/.test(String(c.notes || '')))) legacy = field;
    }
    const paid = r2(linkedSum + legacy);
    const returned = r2(rets.filter(r => r.invoiceId === inv.id && !r.cancelledAt).reduce((s, r) => s + (Number(r.total) || 0), 0));
    return { legacy, paid, returned,
      remaining: Math.max(0, r2(inv.total - paid - returned)),
      overpaid: Math.max(0, r2(paid + returned - inv.total)) };
  };
  const invoices: any[] = []; const cols: any[] = []; const rets: any[] = [];
  for (let i = 0; i < 300; i++) {
    const total = r2(50 + rnd() * 950);
    const mode = i % 5;
    invoices.push({ id: 'i' + i, total, paid: mode === 0 ? r2(total * 0.4) : mode === 1 ? r2(total * 0.3) : mode === 2 ? r2(total * 1.2) : 0 });
    if (mode === 1) cols.push({ id: 'c' + i, invoiceId: 'i' + i, amount: r2(total * 0.3), source: 'paidNow', notes: '' });
    if (mode === 2) cols.push({ id: 'c' + i, invoiceId: 'i' + i, amount: r2(total * 0.3), notes: 'تحصيل' });
    if (mode === 3) cols.push({ id: 'legacy-paid-i' + i, invoiceId: 'i' + i, amount: r2(total * 0.5), notes: '' });
    if (mode === 4) { cols.push({ id: 'c' + i, invoiceId: 'i' + i, amount: r2(total * 0.6), notes: '' });
      rets.push({ id: 'r' + i, invoiceId: 'i' + i, total: r2(total * 0.5) });
      rets.push({ id: 'rx' + i, invoiceId: 'i' + i, total: 999, cancelledAt: '2026-01-03' }); }
  }
  const idx = buildInvoicePaymentIndex(cols as any, rets as any);
  for (const inv of invoices) {
    const n = naive(inv, cols, rets);
    eq(idx.legacyPaid(inv), n.legacy, 'U12 legacy ' + inv.id);
    eq(idx.paidTotal(inv), n.paid, 'U12 paid ' + inv.id);
    eq(idx.returned(inv), n.returned, 'U12 returned ' + inv.id);
    eq(idx.remaining(inv), n.remaining, 'U12 remaining ' + inv.id);
    eq(idx.overpaid(inv), n.overpaid, 'U12 overpaid ' + inv.id);
  }
  console.log('U-12 ok index == naive on 300 legacy/mirror/overpaid/cancelled cases');
}

/* ---------- U-13 gift + U-20 expenses + U-40 cancelled ---------- */
{
  const giftInv: any = [{ id: 'g1', number: 'G1', total: 500, items: [{ productId: 'p1', quantity: 10, unitPrice: 50, total: 500, costAtSale: 0, costZeroKnown: true }] }];
  let p = computeProfit(giftInv, [], []);
  assert.strictEqual(p.known, true, 'U13 gift profit known'); eq(p.netProfit, 500, 'U13 gift profit 500'); eq(p.cost, 0, 'U13 gift cost 0');
  const oldZero: any = [{ id: 'g2', number: 'G2', total: 500, items: [{ productId: 'p1', quantity: 10, unitPrice: 50, total: 500, costAtSale: 0 }] }];
  p = computeProfit(oldZero, [], []);
  assert.strictEqual(p.known, false, 'U13 old blank zero stays unknown'); eq(p.unknownQty, 10, 'U13 unknown qty');
  // U-20: unknown sale 140 + expense 50 -> no known -50
  const unk: any = [{ id: 'u1', number: 'U1', total: 140, items: [{ productId: 'p1', quantity: 2, unitPrice: 70, total: 140, costAtSale: null }] }];
  p = applyExpensesToProfit(computeProfit(unk, [], []), 50);
  assert.strictEqual(p.hasKnownPart, false, 'U20 no known part from expenses');
  eq(p.expensesTotal, 50, 'U20 expenses separate');
  const label = profitValueLabel(p, (n: number) => String(n));
  assert.ok(!label.includes('-50') && label.includes('مصروفات 50 منفصلة'), 'U20 label: ' + label);
  // partial known: known profit 40, unknown exists, expense 50 separate
  const mixed: any = [
    { id: 'm1', number: 'M1', total: 100, items: [{ productId: 'p1', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }] },
    { id: 'm2', number: 'M2', total: 140, items: [{ productId: 'p1', quantity: 2, unitPrice: 70, total: 140, costAtSale: null }] }];
  p = applyExpensesToProfit(computeProfit(mixed, [], []), 50);
  eq(p.knownProfit, 40, 'U20 known units only'); eq(p.expensesTotal, 50, 'U20 exp separate mixed');
  // fully known: expenses deduct from net and known
  p = applyExpensesToProfit(computeProfit(giftInv, [], []), 100);
  eq(p.netProfit, 400, 'U20 fully known net'); eq(p.knownProfit, 400, 'U20 fully known knownProfit');
  // U-40 cancelled passed directly: zero effect
  const cancInv: any = [{ id: 'x1', number: 'X1', total: 1000, cancelledAt: '2026-01-02', items: [{ productId: 'p1', quantity: 1, unitPrice: 1000, total: 1000, costAtSale: 0, costZeroKnown: true }] }];
  const cancRet: any = [{ id: 'xr', invoiceId: 'g1', total: 400, cancelledAt: '2026-01-02', items: [{ productId: 'p1', quantity: 8, unitPrice: 50, total: 400, costAtSale: 0, costZeroKnown: true }] }];
  p = computeProfit([...giftInv, ...cancInv], cancRet, []);
  eq(p.netProfit, 500, 'U40 cancelled zero effect'); eq(p.sales, 500, 'U40 sales'); eq(p.returnsTotal, 0, 'U40 returns');
  console.log('U-13/U-20/U-40 ok gift 500 known, old zero unknown, no -50, cancelled zero');
}

/* ---------- owner example profit 600 / net 500 ---------- */
{
  const inv: any = [{ id: 'o1', number: 'O1', total: 1500, items: [{ productId: 'p1', quantity: 5, unitPrice: 300, total: 1500, costAtSale: 100 }] }];
  const ret: any = [{ id: 'or', invoiceId: '', total: 600, items: [{ productId: 'p1', quantity: 2, unitPrice: 300, total: 600, costAtSale: 100 }] }];
  let p = computeProfit(inv, ret, []);
  eq(p.returnsCost, 200, 'owner returns cost 200'); eq(p.netProfit, 600, 'owner profit 600');
  p = applyExpensesToProfit(p, 100);
  eq(p.netProfit, 500, 'owner net 500 after expenses 100');
  console.log('owner example ok profit=600 net=500');
}

/* ---------- U-29 rep mismatch / legacy / gift ---------- */
{
  const base: any = makeData({ representatives: [{ id: 'rep1', name: 'مندوب' }], products: [{ id: 'p1', name: 'x', purchasePrice: 100 }] });
  const mismatch = { ...base, stockReceipts: [{ id: 's1', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-01', totalValue: 800, paidAmount: 0,
    items: [{ productId: 'p1', productName: 'x', quantity: 10, unitCost: 100 }] }] };
  let bal = repBalance(mismatch, 'rep1');
  assert.strictEqual(bal.balanceKnown, false, 'U29 mismatch balance not calculated');
  eq(bal.receivedValue, 800, 'U29 declared total kept not zeroed');
  assert.strictEqual(bal.receiptMismatches.length, 1); eq(bal.receiptMismatches[0].diff, -200, 'U29 diff -200');
  const cell = repBalanceCell(bal as any);
  assert.ok(cell.note.includes('800') && cell.note.includes('1000'), 'U29 named: ' + cell.note);
  const legacy = { ...base, stockReceipts: [{ id: 's2', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-01', totalValue: 800, paidAmount: 0, items: [] }] };
  bal = repBalance(legacy, 'rep1');
  assert.strictEqual(bal.balanceKnown, true, 'U29 legacy total-only known'); eq(bal.balance, 800, 'U29 legacy not zeroed');
  const gift = { ...base, stockReceipts: [{ id: 's3', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-01', totalValue: 0, paidAmount: 0,
    items: [{ productId: 'p1', productName: 'x', quantity: 10, unitCost: 0, costZeroKnown: true }] }] };
  bal = repBalance(gift, 'rep1');
  assert.strictEqual(bal.balanceKnown, true, 'U13 gift rep balance known'); eq(bal.balance, 0, 'U13 gift no debt');
  assert.strictEqual(bal.receiptMismatches.length, 0, 'U29 gift no mismatch');
  const blank = { ...base, stockReceipts: [{ id: 's4', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-01', totalValue: 0, paidAmount: 0,
    items: [{ productId: 'p1', productName: 'x', quantity: 10, unitCost: 0 }] }] };
  bal = repBalance(blank, 'rep1');
  assert.strictEqual(bal.balanceKnown, false, 'U13 blank zero rep unknown');
  console.log('U-29 ok mismatch named balance unknown, legacy 800 kept, gift 0 known');
}

/* ---------- U-36 ordering + statementPeriod mismatch ---------- */
{
  const rows = [
    { date: '2026-01-01', type: 'دفعة زيادة', debit: 0, credit: 0 },
    { date: '2026-01-01', type: 'خصم مندوب', debit: 0, credit: 20 },
    { date: '2026-01-01', type: 'مكافأة مندوب', debit: 0, credit: 50 },
    { date: '2026-01-01', type: 'استلام بضاعة', debit: 1000, credit: 0 },
    { date: '2026-01-01', type: 'دفعة', debit: 0, credit: 300 }];
  const typeRank: Record<string, number> = { 'بضاعة أول المدة': 0, 'استلام بضاعة': 0, 'مرتجع بضاعة': 1, 'دفعة': 2, 'مكافأة مندوب': 2, 'خصم مندوب': 2, 'دفعة زيادة': 3 };
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || (typeRank[a.type] ?? 9) - (typeRank[b.type] ?? 9));
  assert.strictEqual(sorted[0].type, 'استلام بضاعة', 'U36 debit first');
  assert.strictEqual(sorted[sorted.length - 1].type, 'دفعة زيادة', 'U36 info last');
  assert.ok(sorted.findIndex(r => r.type === 'مكافأة مندوب') < 4 && sorted.findIndex(r => r.type === 'خصم مندوب') < 4, 'U36 reward/discount with payments');
  const src = readFileSync(new URL('../../src/pages/RepresentativeStatement.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes("'مكافأة مندوب': 2") && src.includes("'خصم مندوب': 2"), 'U36 page typeRank');
  const per = statementPeriod([{ date: '2026-01-01', debit: 800, credit: 0, mismatchNote: 'خلاف' }], { allTimeBalance: 800, allTimeKnown: false });
  assert.strictEqual(per.balanceKnown, false, 'U29 period mismatch unknown');
  console.log('U-36 ok debit, credit(reward/discount), info last');
}

/* ---------- U-27 statement exact + orphan + U-31 review rows ---------- */
{
  const cust = { id: 'c1', name: 'عميل', openingBalance: 0 };
  const data: any = makeData({
    customers: [cust, { id: 'c2', name: 'عميل', openingBalance: 0 }],
    invoices: [
      { id: 'i1', customerId: 'c1', customerName: 'عميل', number: 'I1', date: '2026-01-01', createdAt: '2026-01-01T00:00:00Z', total: 100.01, paid: 0, items: [] },
      { id: 'i2', customerId: 'gone', customerName: 'عميل', number: 'I2', date: '2026-01-01', createdAt: '2026-01-01T01:00:00Z', total: 777, paid: 0, items: [] }],
    collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'i1', amount: 40.01, date: '2026-01-02', createdAt: '2026-01-02T00:00:00Z' }],
    returns: [
      { id: 'r1', customerId: 'c1', customerName: 'عميل', invoiceId: 'i1', total: 10, refundAmount: 0, date: '2026-01-03', createdAt: '2026-01-03T00:00:00Z', items: [] },
      { id: 'r2', customerId: 'c1', customerName: 'عميل', invoiceId: '', total: 600, refundAmount: 600, date: '2026-01-04', createdAt: '2026-01-04T00:00:00Z', items: [], cancelledAt: '2026-01-05T00:00:00Z' },
      { id: 'r3', customerId: 'c1', customerName: 'عميل', invoiceId: '', total: 600, refundAmount: 600, date: '2026-01-04', createdAt: '2026-01-04T01:00:00Z', items: [], cancelledAt: '2026-01-05T00:00:00Z', cashRefundReviewNeeded: true }]
  });
  const st = buildCustomerStatement(cust as any, data);
  // ambiguous orphan invoice 777 excluded from both same-name customers, warning named
  eq(customerBalance('c1', data), 50, 'U27 balance 100.01-40.01-10=50 exact qirsh');
  const warn = ambiguousWarningsByName(data).get(normalizeCustomerNameKey('عميل')) || 0;
  assert.ok(warn >= 1, 'U27 ambiguous warning count');
  const review = st.rows.find((r: any) => r.kind === 'cancelReview');
  assert.ok(review, 'U31 review row present'); eq(review!.debit, 0, 'U31 review debit 0 no guessing'); eq(review!.credit, 0, 'U31 review credit 0');
  assert.ok(String(review!.desc).includes('600'), 'U31 review names amount');
  const avail = cashRefundAvailability(cust as any, data, 0);
  assert.ok(avail.cashOutBefore >= 600, 'U31 review cash blocked from re-pay: ' + avail.cashOutBefore);
  console.log('U-27/U-31 ok balance=50 exact, orphan excluded+warned, review row no guessing');
}

/* ---------- U-28 prepared search equivalence ---------- */
{
  const samples: [string, string[]][] = [
    ['احمد', ['أحمد علي', '0100']], ['أحمد', ['احمد', '']], ['0100', ['x', '٠١٠٠١٢٣']],
    ['فاتورة', ['فاتوره رقم ٥', '']], ['xyz', ['abc', 'def']], ['', ['abc']]];
  for (const [q, fields] of samples) {
    assert.strictEqual(matchesPreparedSearch(q, prepareSearchFields(...fields)), matchesSearch(q, ...fields),
      `U28 search equivalence ${q}`);
  }
  const src = readFileSync(new URL('../../src/pages/Invoices.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes('useMemo') && src.includes('buildInvoicePaymentIndex') && src.includes('prepareSearchFields'), 'U28 invoices memo/index');
  console.log('U-28 ok prepared search == matchesSearch, invoices memo+index');
}

/* ---------- opening gift ---------- */
{
  const lines: any[] = [
    { id: 'l1', productId: 'p1', productName: 'x', quantity: 10, unitCost: 0, costKnown: true, costZeroKnown: true },
    { id: 'l2', productId: 'p2', productName: 'y', quantity: 5, unitCost: null, costKnown: false }];
  const t = openingTotals(lines);
  eq(t.knownValue, 0, 'opening gift known value 0'); eq(t.unknownQty, 5, 'opening blank unknown qty');
  assert.ok(openingLineCostLabel(lines[0]).includes('هدية'), 'opening gift label');
  const csv = 'الصنف,الكمية,التكلفة\nهدية,10,0\nمجهول,5,\n';
  const parsed = parseOpeningCsv(csv);
  const conv = csvRowsToOpeningLines(parsed.rows as any, [{ id: 'p1', name: 'هدية' }, { id: 'p2', name: 'مجهول' }] as any, { idFactory: () => 'id' + Math.random() });
  const gl = (conv.lines || conv as any).find?.((l: any) => l.productName === 'هدية') || (conv as any).lines?.[0];
  assert.ok(gl && gl.costZeroKnown === true, 'opening CSV explicit 0 = gift');
  console.log('opening gift ok known 0, blank unknown, CSV 0 explicit');
}

/* ---------- store end-to-end: gift, U-33, U-32, U-31 partial, cross-page ---------- */
{
  const now = '2026-01-01T00:00:00.000Z';
  const seeded = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', notes: '', status: 'active', createdAt: now }],
    products: [
      { id: 'pg', name: 'هدية', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 0, salePrice: 50, minStock: 0, currentStock: 0, category: 'x', notes: '', createdAt: now, updatedAt: now },
      { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 100, salePrice: 300, minStock: 0, currentStock: 0, category: 'x', notes: '', createdAt: now, updatedAt: now }],
    // old cancelled cash return without outstanding -> review on load (U-31)
    returns: [{ id: 'oldr', customerId: 'c1', customerName: 'عميل', invoiceId: '', total: 600, totalCost: 0, refundAmount: 600,
      date: '2025-12-01', createdAt: '2025-12-01T00:00:00Z', cancelledAt: '2025-12-02T00:00:00Z', cancelReason: 'غلط', items: [{ productId: 'pg', productName: 'هدية', quantity: 12, unitPrice: 50, total: 600 }] }]
  });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
  const alerts: string[] = []; const confirms: string[] = [];
  let confirmAnswer = true;
  (globalThis as any).window.alert = (m: string) => alerts.push(String(m));
  (globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return confirmAnswer; };
  const app = await renderApp();
  let d = savedData();
  const old = (d.returns || []).find((r: any) => r.id === 'oldr');
  // review flag is in live data (migration on load); resolve partial 250 -> outstanding 350
  const liveOld = app.ctx().data.returns.find((r: any) => r.id === 'oldr');
  assert.strictEqual(liveOld.cashRefundReviewNeeded, true, 'U31 old cancelled flagged review on load');
  eq(customerBalance('c1', app.ctx().data), 0, 'U31 review not guessed in balance');
  await app.act(async () => { app.ctx().resolveCancelledReturnCash('oldr', 250); });
  d = savedData();
  const resolved = d.returns.find((r: any) => r.id === 'oldr');
  eq(resolved.cashRefundReturnedAmount, 250, 'U31 returned 250');
  eq(resolved.cashRefundOutstanding, 350, 'U31 outstanding 350');
  assert.strictEqual(resolved.cashRefundReviewNeeded, false, 'U31 review resolved');
  eq(customerBalance('c1', d), 350, 'U31 balance debit 350 after partial resolve');
  await app.act(async () => { app.ctx().resolveCancelledReturnCash('oldr', 600); });
  d = savedData(); eq(customerBalance('c1', d), 0, 'U31 full resolve balance 0');

  // gift receipt 10@0 known -> sell 10x50 profit 500 known, rep balance 0 known
  await app.act(async () => {
    app.ctx().addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-02', notes: '', paidAmount: 0,
      items: [{ productId: 'pg', productName: 'هدية', quantity: 10, unitCost: 0, costZeroKnown: true }] });
  });
  d = savedData();
  assert.strictEqual(d.stockReceipts[0].items[0].costZeroKnown, true, 'U13 receipt flag stored');
  assert.strictEqual(d.inventoryLayers.find((l: any) => l.productId === 'pg').costZeroKnown, true, 'U13 layer flag');
  eq(repBalance(d, 'rep1').balance, 0, 'U13 rep gift balance 0');
  assert.strictEqual(repBalance(d, 'rep1').balanceKnown, true, 'U13 rep gift known');
  await app.act(async () => {
    app.ctx().addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-01-03', notes: '', discount: 0,
      items: [{ productId: 'pg', productName: 'هدية', quantity: 10, unitPrice: 50, total: 500 }], subtotal: 500, total: 500 });
  });
  d = savedData();
  const giftInv = d.invoices[d.invoices.length - 1];
  assert.strictEqual(giftInv.items[0].costZeroKnown, true, 'U13 sale item gift flag');
  let p = computeProfit(d.invoices, d.returns, d.products);
  assert.strictEqual(p.known, true, 'U13 store profit known'); eq(p.netProfit, 500, 'U13 store profit 500');
  eq(customerBalance('c1', d), 500, 'cross-page customer balance 500');

  // receipt cost edit U-33: buy 2@100 sell 2@200 profit 200; edit cost 100->110
  await app.act(async () => {
    app.ctx().addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-04', notes: '', paidAmount: 0,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitCost: 100 }] });
  });
  d = savedData();
  const rec = d.stockReceipts.find((s: any) => s.items.some((i: any) => i.productId === 'p1'));
  await app.act(async () => {
    app.ctx().addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-01-05', notes: '', discount: 0,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 200, total: 400 }], subtotal: 400, total: 400 });
  });
  d = savedData();
  eq(computeProfit(d.invoices, d.returns, d.products).netProfit, 700, 'profit 500 gift + 200');
  confirms.length = 0; confirmAnswer = false;
  await app.act(async () => {
    app.ctx().updateStockReceipt(rec.id, { representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-04', notes: '', paidAmount: 0,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitCost: 110 }] });
  });
  d = savedData();
  eq(d.stockReceipts.find((s: any) => s.id === rec.id).items[0].unitCost, 100, 'U33 decline = no save');
  assert.ok(confirms.some(m => m.includes('قبل') && m.includes('بعد')), 'U33 confirm before/after: ' + confirms.join(' | '));
  confirmAnswer = true; confirms.length = 0;
  await app.act(async () => {
    app.ctx().updateStockReceipt(rec.id, { representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-04', notes: '', paidAmount: 0,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitCost: 110 }] });
  });
  d = savedData();
  eq(d.stockReceipts.find((s: any) => s.id === rec.id).items[0].unitCost, 110, 'U33 approve saves');
  eq(computeProfit(d.invoices, d.returns, d.products).netProfit, 680, 'U33 profit 700->680 (200->180 on that sale)');

  // U-32 (1.7.48، قرار المالك ٢٩ ديسمبر): التعديل والحذف بقوا حقيقيين —
  // مرتجع إضافي ١×٥٠ يتحذف بعكس كامل، والأصلي يتلغي زي ما كان
  await app.act(async () => {
    app.ctx().addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-01-06', notes: '', refundAmount: 0,
      items: [{ productId: 'pg', productName: 'هدية', quantity: 3, unitPrice: 50, total: 150, priceManual: true }], total: 150 });
  });
  d = savedData();
  const ret = d.returns.find((r: any) => !r.cancelledAt && r.total === 150);
  assert.ok(ret, 'return saved');
  await app.act(async () => {
    app.ctx().addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-01-06', notes: '', refundAmount: 0,
      items: [{ productId: 'pg', productName: 'هدية', quantity: 1, unitPrice: 50, total: 50, priceManual: true }], total: 50 });
  });
  d = savedData();
  const retExtra = d.returns.find((r: any) => !r.cancelledAt && r.total === 50);
  assert.ok(retExtra, 'U32 extra return saved');
  const balWithExtra = customerBalance('c1', d);
  let delOk: any;
  await app.act(async () => { delOk = app.ctx().deleteReturn(retExtra.id); });
  assert.strictEqual(delOk, true, 'U32 delete works (1.7.48)');
  d = savedData();
  assert.ok(!d.returns.find((r: any) => r.id === retExtra.id), 'U32 deleted row gone');
  eq(customerBalance('c1', d), balWithExtra + 50, 'U32 delete reverses balance exactly');
  // partial cash cancel: refund return then cancel with 40 of 100 returned
  await app.act(async () => { app.ctx().cancelReturn(ret.id, 'تصحيح كمية', { cashReturnedAmount: 0 }); });
  d = savedData();
  assert.ok(d.returns.find((r: any) => r.id === ret.id).cancelledAt, 'U32 cancel works');
  eq(customerBalance('c1', d), 900, 'cross-page balance back to 500+400');

  // export/import round trip preserves flags/cash/governing
  const storage: any = await import('../../src/db/storage');
  const backup = storage.buildCompleteBackup(d);
  const json = JSON.stringify(backup);
  const parsed = JSON.parse(json);
  const normalized = storage.normalizeData(parsed);
  assert.strictEqual(normalized.stockReceipts.find((s: any) => s.items.some((i: any) => i.costZeroKnown)).items[0].costZeroKnown, true, 'roundtrip gift flag');
  eq(customerBalance('c1', normalized), 900, 'roundtrip balance exact');
  eq(computeProfit(normalized.invoices, normalized.returns, normalized.products).netProfit, 680, 'roundtrip profit exact');
  const preview = storage.previewImportFromJSON(json);
  assert.strictEqual(preview.success, true, 'roundtrip import preview: ' + preview.message);
  await app.unmount();
  console.log('store ok U31 partial/full, gift 500, U33 decline/approve 700->680, U32 delete reverses (1.7.48), roundtrip exact');
}

/* ---------- random multi-round vs independent model (pure core) ---------- */
{
  // model: customer balance = sales - collections - active returns + cancel outstanding
  for (let round = 0; round < 200; round++) {
    const invoices: any[] = []; const cols: any[] = []; const rets: any[] = [];
    let model = 0;
    const n = 5 + Math.floor(rnd() * 20);
    for (let i = 0; i < n; i++) {
      const kind = Math.floor(rnd() * 4);
      const amt = r2(1 + rnd() * 500);
      if (kind === 0) { invoices.push({ id: `i${round}-${i}`, customerId: 'c1', customerName: 'عميل', number: 'I' + i, date: '2026-01-01', createdAt: '2026-01-01T00:00:00Z', total: amt, paid: 0, items: [] }); model = r2(model + amt); }
      else if (kind === 1) { cols.push({ id: `c${round}-${i}`, customerId: 'c1', customerName: 'عميل', amount: amt, date: '2026-01-02', createdAt: '2026-01-02T00:00:00Z' }); model = r2(model - amt); }
      else if (kind === 2) { rets.push({ id: `r${round}-${i}`, customerId: 'c1', customerName: 'عميل', invoiceId: '', total: amt, refundAmount: 0, date: '2026-01-03', createdAt: '2026-01-03T00:00:00Z', items: [] }); model = r2(model - amt); }
      else { const out = r2(amt / 2); rets.push({ id: `r${round}-${i}`, customerId: 'c1', customerName: 'عميل', invoiceId: '', total: amt, refundAmount: amt, cashRefundOutstanding: out, cashRefundReturnedAmount: r2(amt - out), date: '2026-01-03', createdAt: '2026-01-03T00:00:00Z', items: [], cancelledAt: '2026-01-04T00:00:00Z' }); model = r2(model + out); }
    }
    const data: any = makeData({ customers: [{ id: 'c1', name: 'عميل', openingBalance: 0 }], invoices, collections: cols, returns: rets });
    eq(customerBalance('c1', data), model, `random round ${round} balance vs model`);
  }
  console.log('random ok 200 rounds balance == independent model');
}

/* ---------- large perf (server timing, named limit) ---------- */
{
  const N = 20000;
  const invoices: any[] = []; const cols: any[] = []; const rets: any[] = [];
  for (let i = 0; i < N; i++) {
    invoices.push({ id: 'i' + i, customerId: 'c1', customerName: 'عميل مركز', number: 'INV-' + i, date: '2026-01-01', createdAt: '2026-01-01T00:00:00Z', total: 100, paid: 0, items: [] });
    cols.push({ id: 'c' + i, customerId: 'c1', customerName: 'عميل مركز', invoiceId: 'i' + i, amount: 60, date: '2026-01-02', createdAt: '2026-01-02T00:00:00Z' });
    rets.push({ id: 'r' + i, customerId: 'c1', customerName: 'عميل مركز', invoiceId: 'i' + i, total: 10, refundAmount: 0, date: '2026-01-03', createdAt: '2026-01-03T00:00:00Z', items: [] });
  }
  let t0 = performance.now();
  const idx = buildInvoicePaymentIndex(cols as any, rets as any);
  let remTotal = 0; for (const inv of invoices) remTotal += idx.remaining(inv);
  const indexMs = performance.now() - t0;
  eq(remTotal, N * 30, 'perf remaining total exact');
  const data: any = makeData({ customers: [{ id: 'c1', name: 'عميل مركز', openingBalance: 0 }], invoices, collections: cols, returns: rets });
  t0 = performance.now();
  const st = buildCustomerStatement({ id: 'c1', name: 'عميل مركز', openingBalance: 0 } as any, data);
  const stmtMs = performance.now() - t0;
  eq(st.balance, N * 30, 'perf statement balance exact');
  t0 = performance.now();
  const prepared = invoices.map(inv => prepareSearchFields(inv.number, inv.customerName));
  let hits = 0; for (const pf of prepared) if (matchesPreparedSearch('INV-19999', pf)) hits++;
  const searchMs = performance.now() - t0;
  assert.strictEqual(hits, 1, 'perf search hit');
  console.log(`perf server N=${N} index+remaining=${indexMs.toFixed(1)}ms statement=${stmtMs.toFixed(1)}ms search-prep+scan=${searchMs.toFixed(1)}ms totals exact`);
  assert.ok(indexMs < 2000 && stmtMs < 5000, 'perf within server budget');
}
console.log('PASS e1005 band C');
