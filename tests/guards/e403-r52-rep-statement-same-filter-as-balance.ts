/**
 * E403 (r52 / AGP-122): كشف المندوب بيفلتر بالمعرّف والرصيد بالاسم.
 * المقاس على r51: استلام ٢٠٠ معرّف مندوبه **شارد** واسمه يطابق «مندوب» ⇒
 * الرصيد بيحسبه (٢٠٠) والكشف بيرسم «لا توجد حركات» وتحته «الرصيد المتبقي ٢٠٠».
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { belongsToRep, repBalance } from '../../src/lib/repBalance';

const now = '2026-12-15T00:00:00.000Z';
const data: any = {
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }],
  stockReceipts: [{ id: 'r1', representativeId: 'rep-ghost', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitCost: 100 }], totalValue: 200, createdAt: now }],
  representativeReturns: [], payments: [], products: [], invoices: [], collections: [], returns: []
};
const rep = data.representatives[0];
assert.strictEqual(belongsToRep(data.stockReceipts[0], rep, data), true,
  'belongsToRep بتعدّ الاستلام للمندوب (اسم مطابق ومعرّف شارد)');
assert.strictEqual(repBalance(data, 'rep1').receivedValue, 200, 'والرصيد بيحسبه ٢٠٠');

// الكشف لازم يستخدم نفس الفلتر — مش `representativeId === rep.id`
const src = readFileSync(new URL('../../src/pages/RepresentativeStatement.tsx', import.meta.url), 'utf8');
const rawIdFilters = (src.match(/\.filter\([^)]*representativeId === rep\.id/g) || []).length;
assert.strictEqual(rawIdFilters, 0,
  `الكشف ما بيفلترش بالمعرّف لوحده (لقي ${rawIdFilters} فلتر) — لازم belongsToRep زي الرصيد`);
assert.ok((src.match(/belongsToRep\(/g) || []).length >= 3, 'والفلتر المشترك مستخدم في كل صفوف الكشف');
console.log('PASS e403: الكشف والرصيد بيفلتروا بنفس الدالة — مفيش «مفيش حركات» ورصيد ٢٠٠');
