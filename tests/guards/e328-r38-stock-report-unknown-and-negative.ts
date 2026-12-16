/**
 * E328 (R38b / C-10): تقرير المخزون بيفرّق بين «بلا تكلفة» و«منخفض»، والرصيد
 * السالب بيتقال عليه «رصيد سالب — محتاج جرد» مش «منخفض».
 * العيب على r38: الحالة كانت «منخفض/طبيعي» بس، والكمية اللي مالهاش طبقة تكلفة
 * مكانت بتظهر في أي تصنيف — صنف رصيده 10 وطبقاته 4 كان بيطلع «طبيعي».
 */
import assert from 'node:assert';
import { stockReportRows } from '../../src/lib/stockValue';

const now = '2026-12-01T00:00:00.000Z';
const P = (id: string, stock: number, min: number) => ({
  id, name: 'صنف ' + id, tradeName: '', unit: 'عبوة', currentStock: stock, minStock: min,
  purchasePrice: 60, salePrice: 100, category: 'insecticide', createdAt: now, updatedAt: now
} as any);
const L = (productId: string, quantity: number, unitCost: number | null) => ({
  id: 'L' + Math.random().toString(36).slice(2, 8), productId, quantity, unitCost,
  remainingQty: quantity, createdAt: now, sourceType: 'opening', sourceId: 'x'
} as any);

const rows = stockReportRows(
  [P('a', 10, 0), P('b', -3, 2), P('c', 2, 5), P('d', 8, 1), P('e', 6, 0)],
  [L('a', 4, 60), L('c', 2, 50), L('d', 8, 70), L('e', 6, null)]
);
const by = (n: string) => rows.find(r => r.name === 'صنف ' + n)!;

assert.strictEqual(by('a').layerQty, 4, 'طبقات الصنف a = 4');
assert.strictEqual(by('a').noLayerQty, 6, `6 وحدات في الرصيد بلا طبقة تكلفة — طلع ${by('a').noLayerQty}`);
assert.strictEqual(by('a').status, 'بلا تكلفة', `حالة a «بلا تكلفة» — طلعت «${by('a').status}»`);
assert.ok(by('b').stock < 0, 'الصنف b رصيده سالب');
assert.ok(by('b').status.includes('رصيد سالب — محتاج جرد') && by('b').status.includes('منخفض'), `حالة b سالب+منخفض معًا (B5/U-063) — طلعت «${by('b').status}»`);
assert.strictEqual(by('c').status, 'منخفض', `حالة c منخفض — طلعت «${by('c').status}»`);
assert.strictEqual(by('d').status, 'طبيعي', `حالة d طبيعي — طلعت «${by('d').status}»`);
assert.strictEqual(by('e').unknownQty, 6, 'الكمية بتكلفة غير معروفة متسجلة');
assert.strictEqual(by('e').status, 'بلا تكلفة', `حالة e بلا تكلفة — طلعت «${by('e').status}»`);
console.log('PASS E328: تقرير المخزون بيفرّق بلا تكلفة / سالب / منخفض / طبيعي');
