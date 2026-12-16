/**
 * E234 (R17، محدَّث في R38): فرق الدفع الزيادة والتكلفة المجهولة ظاهرين.
 * القرار الجديد (١٤ ديسمبر): «دفعة زيادة» **بيان** بالمبلغ والتاريخ في الكشف،
 * مش حركة مالية — الرصيد = مستلم − مرتجع − مدفوع.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const statement = readFileSync(new URL('../../src/pages/RepresentativeStatement.tsx', import.meta.url), 'utf8');
const receipts = readFileSync(new URL('../../src/pages/StockReceipts.tsx', import.meta.url), 'utf8');
assert.ok(/overpaidGap/.test(statement), 'كشف المندوب بيقرا فرق الدفع الزيادة');
assert.ok(/دفعة زيادة/.test(statement), 'وبيعرضه كسطر باسم واضح');
assert.ok(/infoAmount: gap/.test(statement), 'والمبلغ مسجَّل كبيان (infoAmount)');
{
  const idx = statement.indexOf("type: 'دفعة زيادة'");
  const block = statement.slice(idx, idx + 700);
  assert.ok(/debit: 0/.test(block) && /credit: 0/.test(block), 'والسطر مش حركة مالية (debit 0 و credit 0)');
  assert.ok(/\(بيان\)/.test(statement), 'والشاشة بتكتب جنبه «(بيان)»');
}
assert.ok(/overpaidGap/.test(receipts), 'شاشة الاستلام بتعرض فرق الدفع');
assert.ok(/costUnknownQty/.test(receipts), 'وبتعرض الكمية بلا تكلفة');
assert.ok(/paymentAboveKnownTotal/.test(receipts), 'وبتعرض «المدفوع أكبر من المعروف»');
assert.ok(/تنبيهات/.test(receipts), 'وفيه عمود تنبيهات في الجدول');
console.log('PASS E234: فرق الدفع والتكلفة المجهولة ظاهرين في الكشف وشاشة الاستلام');
