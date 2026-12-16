/**
 * E199: تقرير المخزون المطبوع بيقيّم من **طبقات التكلفة**، مش الكمية × آخر سعر شراء.
 * 3@60 + 5@70 = 530 طبقات، والتقرير كان بيطبع 8×70 = 560 (فرق 30 على ورقة صاحب المحل).
 */
import assert from 'node:assert';
import { stockReportRows } from '../../src/lib/stockValue';

const products: any[] = [
  { id: 'p1', name: 'صنف أ', tradeName: '', currentStock: 8, minStock: 0, purchasePrice: 70, salePrice: 100 },
  { id: 'p2', name: 'صنف ب', tradeName: '', currentStock: 2, minStock: 0, purchasePrice: 50, salePrice: 80 }
];
const layers: any[] = [
  { id: 'l1', productId: 'p1', quantity: 3, unitCost: 60 },
  { id: 'l2', productId: 'p1', quantity: 5, unitCost: 70 },
  { id: 'l3', productId: 'p2', quantity: 2, unitCost: 0 }
];
const rows = stockReportRows(products, layers);
const total = Math.round(rows.reduce((t, r) => t + r.value, 0) * 100) / 100;
assert.strictEqual(rows.find(r => r.name === 'صنف أ')!.value, 530, `قيمة صنف أ = 3×60 + 5×70 = 530، طلعت ${rows.find(r => r.name === 'صنف أ')!.value}`);
assert.strictEqual(total, 530, `إجمالي التقرير = 530 (مش 8×70 = 560)، طلع ${total}`);
const p2 = rows.find(r => r.name === 'صنف ب')!;
assert.strictEqual(p2.value, 0, 'صنف ب طبقاته بلا تكلفة ⇒ قيمته صفر مش 100');
assert.strictEqual(p2.unknownQty, 2, `الكمية بلا تكلفة ظاهرة (2)، طلعت ${p2.unknownQty}`);
assert.notStrictEqual(total, 8 * 70, 'التقرير ما يطبعش الكمية × آخر سعر شراء');
console.log('PASS E199: تقرير المخزون = 530 من الطبقات (مش 560 من آخر سعر)، والكمية بلا تكلفة ظاهرة');
