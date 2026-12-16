/**
 * E350 (r42 / B-05b): كشف المندوب مايقولش «٠٫٠٠» لما الرصيد مش محسوب.
 * العيب على r41 (مقاس من المشرفة): القايمة اتصلحت، والكشف لسه بيعرض
 * «الرصيد المتبقي ٠٫٠٠ ج.م» وتحته «الرصيد مش محسوب» — الشاشة بتقول رقم وتنفيه.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { statementBalanceText, repBalance, repBalanceCell } from '../../src/lib/repBalance';

const here = path.dirname(fileURLToPath(import.meta.url));
const page = fs.readFileSync(path.join(here, '../../src/pages/RepresentativeStatement.tsx'), 'utf8');

{
  const txt = statementBalanceText({ balance: 0, balanceKnown: false });
  assert.strictEqual(txt, '—', `الرصيد المجهول يبقى «—» — طلع ${txt}`);
  assert.ok(!/0[.,]00|٠[.,]٠٠/.test(txt), 'ومفيش صفر مكتوب');
}
{
  const txt = statementBalanceText({ balance: 900, balanceKnown: true });
  assert.ok(/[٩9]٠٠|900/.test(txt), `الرصيد المعروف يظهر رقم — طلع ${txt}`);
}
assert.ok(/statementBalanceText\(statement\)/.test(page), 'الكشف بيطبع statementBalanceText(statement)');
assert.ok(!/\{formatCurrency\(statement\.balance\)\}/.test(page), 'ومش بيطبع formatCurrency(statement.balance) على طول');
{
  const now = '2026-12-14T00:00:00.000Z';
  const data: any = {
    representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', active: true, createdAt: now, updatedAt: now }],
    stockReceipts: [{ id: 'sr1', number: 'SR-1', representativeId: 'rep1', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: null }], totalValue: 0, paidAmount: 0, createdAt: now, updatedAt: now }],
    representativeReturns: [], payments: []
  };
  const bal = repBalance(data, 'rep1');
  const cell = repBalanceCell(bal);
  const stmt = statementBalanceText({ balance: bal.balance, balanceKnown: bal.balanceKnown });
  assert.strictEqual(cell.text, stmt, `القايمة والكشف بيقولوا نفس الحاجة — «${cell.text}» مقابل «${stmt}»`);
}
console.log('PASS E350: كشف المندوب بيقول «—» للرصيد المجهول، والقايمة والكشف متطابقين');
