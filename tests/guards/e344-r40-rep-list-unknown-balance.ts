/**
 * E344 (R40 / B-05): قايمة المندوبين ما تقولش «٠٫٠٠» لما الرصيد غير معروف.
 * العيب على r39 (مقاس من المشرفة): مندوب عنده استلام بضاعة بتكلفة غير مقروءة
 * ⇒ القايمة بتطبع «٠٫٠٠ ج.م» بلا أي وسم (والكشف بيقول «الرصيد مش محسوب»).
 * يعني صفر كذب: المحل بيفتكر المندوب مسلّم حسابه وهو حسابه لسه مش محسوب.
 * `balanceKnown` كان موجود في repBalance ومش مستخدم في الصفحة خالص.
 */
import assert from 'node:assert';
import { repBalance, repBalanceCell } from '../../src/lib/repBalance';

const now = '2026-12-14T00:00:00.000Z';
// U-29: الإجمالي المعلن = مجموع البنود المعروفة (إعداد قديم كان 0 دايمًا،
// وده بقى فرق إجمالي/بنود مسمّى يمنع الحكم — متغطي صراحة في الحالة ٥).
const data = (receiptItems: any[]) => ({
  representatives: [{ id: 'rep1', name: 'مندوب أ', phone: '', company: '', active: true, createdAt: now, updatedAt: now }],
  stockReceipts: [{ id: 'sr1', number: 'SR-1', representativeId: 'rep1', date: '2026-12-01',
    items: receiptItems,
    totalValue: receiptItems.reduce((s, it) => s + (Number(it.unitCost) > 0 ? it.quantity * it.unitCost : 0), 0),
    paidAmount: 0, createdAt: now, updatedAt: now }],
  representativeReturns: [], payments: []
}) as any;

// ── ١) بند بتكلفة غير معروفة ⇒ الخانة مش رقم، وفيها وسم بعدد المستندات ──
{
  const bal = repBalance(data([{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: null }]), 'rep1');
  assert.strictEqual(bal.balanceKnown, false, 'الرصيد مش معروف (فيه تكلفة مجهولة)');
  const cell = repBalanceCell(bal);
  assert.notStrictEqual(cell.text, '0.00', 'الخانة مش ٠٫٠٠');
  assert.ok(!/^٠[.,]٠٠/.test(cell.text), `الخانة مش ٠٫٠٠ عربي — ${cell.text}`);
  assert.ok(/غير مقروءة|غير معروفة/.test(cell.note), `في وسم بيشرح ليه — ${cell.note}`);
  assert.ok(/1 مستند|1 وحدة/.test(cell.note), `الوسم بيقول العدد — ${cell.note}`);
  assert.strictEqual(cell.tone, 'unknown', 'اللون رمادي مش أحمر/أزرق — مش حكم على المندوب');
}
// ── ٢) رصيد معروف موجب ⇒ رقم عادي بلا وسم ──
{
  const bal = repBalance(data([{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 100 }]), 'rep1');
  assert.strictEqual(bal.balanceKnown, true, 'الرصيد معروف');
  const cell = repBalanceCell(bal);
  assert.ok(/[٥5]٠٠|500/.test(cell.text), `الرقم ظاهر — ${cell.text}`);
  assert.strictEqual(cell.note, '', 'بلا وسم زيادة');
  assert.strictEqual(cell.tone, 'debit', 'المستحق للمندوب على المحل');
}
// ── ٣) مدين ⇒ الرقم والوسم الصح ──
{
  const d: any = data([{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 100 }]);
  d.payments = [{ id: 'pay1', representativeId: 'rep1', amount: 150, date: '2026-12-02', createdAt: now }];
  const bal = repBalance(d, 'rep1');
  const cell = repBalanceCell(bal);
  assert.strictEqual(cell.tone, 'credit', 'المندوب مدين للمحل');
  assert.ok(/مدين للمحل/.test(cell.note), `الوسم — ${cell.note}`);
}
// ── ٤) الصفحة نفسها بتستخدم الدالة — مش دالة حلوة محدش بينادي عليها ──
// (الحارس اللي بيقيس دالة مش موصولة بالشاشة بيبقى أخضر والبرنامج لسه بيقول ٠٫٠٠)
{
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../../src/pages/Representatives.tsx', import.meta.url), 'utf8');
  assert.ok(/repBalanceCell/.test(page), 'صفحة المندوبين بتستخدم repBalanceCell');
  assert.ok(!/formatCurrency\(bal\.balance\)/.test(page), 'ومش بتطبع الرصيد الخام على طول');
}
// ── ٥) U-29: معلن يخالف البنود ⇒ مش محسوب وبفرق مسمّى، مش رقم واثق ──
{
  const d: any = data([{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 100 }]);
  d.stockReceipts[0].totalValue = 0;
  const bal = repBalance(d, 'rep1');
  assert.strictEqual(bal.balanceKnown, false, 'فرق إجمالي/بنود ⇒ الرصيد مش معروف');
  assert.strictEqual(bal.receiptMismatches[0]?.diff, -500, 'الفرق −500 مسمّى');
  const cell = repBalanceCell(bal);
  assert.strictEqual(cell.tone, 'unknown', 'الخانة مش حكم على المندوب');
  assert.ok(/يخالف مجموع بنوده/.test(cell.note), `الوسم بيسمّي الفرق — ${cell.note}`);
}
console.log('PASS E344: قايمة المندوبين بتقول «مش محسوب» مش «٠٫٠٠» لما التكلفة مجهولة');
