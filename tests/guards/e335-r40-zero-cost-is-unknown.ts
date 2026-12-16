/**
 * E335 (r40 / C-14): تكلفة صفر في سطر فاتورة = «غير معروفة»، مش تكلفة معروفة صفر.
 */
import assert from 'node:assert';
import { itemUnitCost, summarizeCost } from '../../src/lib/costs';

const line = (extra: any = {}) => ({
  productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200,
  costAtSale: 0, ...extra
} as any);

assert.strictEqual(itemUnitCost(line()), null, 'costAtSale = 0 معناها مجهولة، مش صفر معروف');
const sum = summarizeCost([line()], []);
assert.strictEqual(sum.unknownItems, 1, `السطر بيتعدّ مجهول — طلع ${sum.unknownItems}`);
assert.strictEqual(sum.cost, 0, 'والتكلفة المعروفة صفر (مفيش رقم مخترع)');
assert.strictEqual(itemUnitCost(line({ costAtSale: 60 })), 60, 'تكلفة 60 معروفة');
const sum2 = summarizeCost([line({ costAtSale: 60 })], []);
assert.strictEqual(sum2.unknownItems, 0, 'مفيش مجهول لما التكلفة مسجَّلة');
assert.strictEqual(sum2.cost, 120, 'والتكلفة 2×60 = 120');
assert.strictEqual(itemUnitCost(line({ costAtSale: 60, costShortfallQty: 1 })), null, 'سطر فيه نقص طبقات يفضل مجهول');
console.log('PASS E335: تكلفة صفر = غير معروفة، والتكلفة المسجَّلة الموجبة تفضل معروفة');
