/**
 * E291 (R38 / B-05): رصيد المندوب مايقولش «معروف» وهو ناقص.
 *
 * قياس المراجع على r37: `balanceKnown: true · balance: 0 · unknownCostQty: 0`
 * والاستلام فيه **١٠** وحدات بتكلفة غير معروفة. الرصيد في الحالة دي مش رقم،
 * ولازم يبان كده في القائمة والكشف.
 *
 * الحارس بيغطي كل الأشكال اللي الوحدات المجهولة بتيجي بيها في صف الاستلام:
 *  · بند `unitCost: 0` (استلام بتكلفة صفر)
 *  · بند `unitCost: null` (بلا تكلفة مسجَّلة)
 *  · صف بلا بنود بس فيه `costUnknownQty` (صفوف قديمة r15)
 *  · استلام مختلط: جزء معروف وجزء مجهول
 * وكمان الشاشة: الكشف لازم يقول «الرصيد مش محسوب».
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repBalance } from '../../src/lib/repBalance';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const now = '2026-12-14T00:00:00.000Z';
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };

const dataWith = (receipt: any, payments: any[] = []) => ({
  representatives: [rep], products: [],
  stockReceipts: [receipt], payments, representativeReturns: [], invoices: [], collections: [], returns: []
});

// ١) استلام ١٠ وحدات بتكلفة صفر
{
  const b = repBalance(dataWith({
    id: 's1', representativeId: 'rp1', date: '2026-12-10', totalValue: 0, paidAmount: 0,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 0 }]
  }) as any, 'rp1');
  assert.strictEqual(b.unknownCostQty, 10, `١٠ وحدات مجهولة — طلع ${b.unknownCostQty}`);
  assert.strictEqual(b.balanceKnown, false, `والرصيد مش معروف — طلع ${b.balanceKnown}`);
}

// ٢) استلام ١٠ وحدات بتكلفة null
{
  const b = repBalance(dataWith({
    id: 's2', representativeId: 'rp1', date: '2026-12-10', totalValue: 0, paidAmount: 0,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: null }]
  }) as any, 'rp1');
  assert.strictEqual(b.unknownCostQty, 10, `null كمان مجهول — طلع ${b.unknownCostQty}`);
  assert.strictEqual(b.balanceKnown, false, 'والرصيد مش معروف');
}

// ٣) صف قديم بلا بنود وفيه costUnknownQty بس
{
  const b = repBalance(dataWith({
    id: 's3', representativeId: 'rp1', date: '2026-12-10', totalValue: 0, paidAmount: 0,
    items: [], costUnknownQty: 10
  }) as any, 'rp1');
  assert.strictEqual(b.unknownCostQty, 10, `الصف القديم بعدّاده — طلع ${b.unknownCostQty}`);
  assert.strictEqual(b.balanceKnown, false, 'والرصيد مش معروف');
}

// ٤) استلام مختلط: ٥@٦٠ + ٥ مجهولة ⇒ الرصيد ناقص ومش معروف
{
  const b = repBalance(dataWith({
    id: 's4', representativeId: 'rp1', date: '2026-12-10', totalValue: 300, paidAmount: 0,
    items: [
      { productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 },
      { productId: 'p2', productName: 'صنف تاني', quantity: 5, unitCost: 0 }
    ]
  }) as any, 'rp1');
  assert.strictEqual(b.unknownCostQty, 5, `٥ وحدات مجهولة في المختلط — طلع ${b.unknownCostQty}`);
  assert.strictEqual(b.balanceKnown, false, 'والرصيد مش معروف');
}

// ٥) استلام كله معروف ⇒ الرصيد معروف (مش بنقلب الحالة على الكل)
{
  const b = repBalance(dataWith({
    id: 's5', representativeId: 'rp1', date: '2026-12-10', totalValue: 300, paidAmount: 100,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }]
  }, [{ id: 'pay1', receiptId: 's5', representativeId: 'rp1', amount: 100, date: '2026-12-10' }]) as any, 'rp1');
  assert.strictEqual(b.unknownCostQty, 0, 'مفيش مجهول');
  assert.strictEqual(b.balanceKnown, true, 'والرصيد معروف');
  assert.strictEqual(b.balance, 200, `والرقم ٣٠٠ − ١٠٠ = ٢٠٠ — طلع ${b.balance}`);
}

// ٦) الشاشة: الكشف بيقول «الرصيد مش محسوب» لما فيه مجهول
{
  const src = fs.readFileSync(path.join(root, 'src/pages/RepresentativeStatement.tsx'), 'utf8');
  assert.ok(/الرصيد مش محسوب/.test(src), 'كشف المندوب بيقول «الرصيد مش محسوب» لما التكلفة مجهولة');
  assert.ok(/balanceKnown/.test(src), 'وبيقرا balanceKnown من نفس الدالة');
}
console.log('PASS E291: أي وحدات بتكلفة غير معروفة في الاستلام بتخلي balanceKnown=false وبتتعدّ بالوحدات (١٠ مش ٠)');
