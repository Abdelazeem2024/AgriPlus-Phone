/**
 * E353 (r44 / D-20): الاستلام القديم بلا `unitCost` رصيده معروف مش «مش محسوب».
 * التراجُع المقاس على r43: استلام قديم فيه `unitPrice` و`total` بس (من قبل ما
 * `unitCost` يتولّد) ⇒ `balanceKnown = false` ⇒ كل مندوب في محل قديم يشوف
 * «الرصيد مش محسوب» بدل رقمه. القاعدة: المجهول هو اللي مفيش فيه أي تكلفة —
 * لا `unitCost` ولا `unitPrice` ولا `totalValue`.
 */
import assert from 'node:assert';
import { repBalance, repBalanceCell, statementBalanceText } from '../../src/lib/repBalance';

const now = '2026-12-12T00:00:00.000Z';
const base = (items: any[], totalValue: number, payments: any[] = []) => ({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', createdAt: now, updatedAt: now }],
  stockReceipts: [{ id: 'sr1', number: 'SR-1', representativeId: 'rep1', date: '2026-01-10',
    items, totalValue, paidAmount: 0, createdAt: now, updatedAt: now }],
  representativeReturns: [], payments
}) as any;

// ── ١) استلام قديم: unitPrice + total بلا unitCost ⇒ الرقم بيظهر ──
{
  const bal = repBalance(base([{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 10, total: 100 }], 100,
    [{ id: 'pay1', representativeId: 'rep1', amount: 40, date: '2026-02-05', createdAt: now }]), 'rep1');
  assert.strictEqual(bal.receivedValue, 100, `قيمة المستلم من unitPrice = ١٠٠ — طلعت ${bal.receivedValue}`);
  assert.strictEqual(bal.balance, 60, `والرصيد ٦٠ — طلع ${bal.balance}`);
  assert.strictEqual(bal.balanceKnown, true, 'والرصيد معروف (فيه سعر سطر)');
  assert.strictEqual(statementBalanceText(bal), statementBalanceText({ balance: 60, balanceKnown: true }), 'والكشف بيطبع الرقم');
  assert.strictEqual(repBalanceCell(bal).tone, 'debit', 'والقايمة بتلوّنه مستحق للمندوب');
}
// ── ٢) استلام قديم بـtotalValue بس (بنود بلا أي سعر) ⇒ برضه معروف ──
{
  const bal = repBalance(base([{ productId: 'p1', productName: 'صنف', quantity: 5 }], 300), 'rep1');
  assert.strictEqual(bal.receivedValue, 300, `القيمة من totalValue = ٣٠٠ — طلعت ${bal.receivedValue}`);
  assert.strictEqual(bal.balanceKnown, true, 'والرصيد معروف');
}
// ── ٣) المجهول الحقيقي (بلا سعر ولا إجمالي) يفضل مجهول ──
{
  const bal = repBalance(base([{ productId: 'p1', productName: 'صنف', quantity: 5 }], 0), 'rep1');
  assert.strictEqual(bal.balanceKnown, false, 'بلا أي تكلفة ⇒ لسه «مش محسوب»');
  assert.strictEqual(statementBalanceText(bal), '—', 'والكشف بيقول «—»');
}
// ── ٤) الاستلام المختلط (سطر بسعر وسطر بلا سعر) يفضل مش محسوب — قاعدة R20b ──
{
  const bal = repBalance(base([
    { productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 },
    { productId: 'p2', productName: 'صنف ٢', quantity: 5 }
  ], 300), 'rep1');
  assert.strictEqual(bal.balanceKnown, false, 'المختلط لسه «مش محسوب» — سطر مجهول فعلاً');
  assert.ok(bal.unknownCostQty >= 5, `وبيعدّ الوحدات المجهولة — ${bal.unknownCostQty}`);
}
console.log('PASS E353: الاستلام القديم رصيده معروف (unitPrice/totalValue)، والمجهول الحقيقي بس هو اللي «مش محسوب»');
