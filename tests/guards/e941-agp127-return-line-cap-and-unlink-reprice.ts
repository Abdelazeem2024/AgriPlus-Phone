/**
 * E941 (AGP-127 / P-076 / B-15): شاشة مرتجع العميل — بند بيتعدّى سطر الفاتورة،
 * وفك الربط بيسيب سعر الفاتورة.
 *
 * المقاس على r59d:
 *  (١) سطر فاتورة ٥ وفيه بند ٤، وإضافة ٣ ⇒ التنبيه يقول «هنضيف ١» والبند يصير
 *      **٧** لأن الدمج بيضيف الكمية المطلوبة كاملة مش المقصوصة (`addQty`).
 *  (٢) «بدون ربط» بعد إضافة بنود ⇒ البنود والمسترد بيفضلوا بسعر الفاتورة،
 *      فإشعار المرتجع بيطلع بسعر فاتورة مش مربوطة.
 *
 * الحارس ده بيفحص الشاشة من المصدر (زي e401/e407 في نفس الشاشة) + بيقيس قواعد
 * التسعير اللي بتعتمد عليها من `priceReturnItems` سلوكيًا.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { priceReturnItems } from '../../src/lib/returnPricing';

const page = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');

// ── ١) الدمج بيستخدم الكمية المقصوصة ──
assert.ok(/quantity: i\.quantity \+ addQty/.test(page),
  'دمج البند بيضيف الكمية المقصوصة على المتاح (addQty) مش الكمية المطلوبة كاملة');
assert.ok(!/quantity: i\.quantity \+ qty\b/.test(page),
  'ومفيش دمج بالكمية الخام (ده اللي كان بيطلع ٧ من سطر ٥)');

// ── ٢) فك الربط بيعيد التسعير من آخر فاتورة بيع للعميل (1.7.46، لا سعر اليوم) ──
assert.ok(/if \(!next && items\.length\)/.test(page),
  'اختيار «بدون ربط» بيعيد تسعير البنود');
assert.ok(/unlinkReturnItems\(items/.test(page), 'فك الربط من دالة آخر فاتورة بيع للعميل');
assert.ok(!/salePrice/.test(page), 'ولا سعر بيع اليوم في الشاشة');
assert.ok(/if \(next && next !== invoiceId\)[\s\S]{0,120}setItems\(\[\]\)/.test(page),
  'وتغيير الفاتورة لفاتورة تانية بيصفّر البنود (سطور فاتورة تانية)');

// ── سلوكيًا: تسعير المرتجع لسطر فاتورة محدد ──
const invoice: any = {
  id: 'inv1', number: 'INV-1', date: '2026-12-01', discount: 0, subtotal: 770, total: 770,
  items: [
    { productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500, costAtSale: 60 },
    { productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 90, total: 270, costAtSale: 60 }
  ]
};
const priced = priceReturnItems([
  { productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 90, total: 90, lineIndex: 1 } as any
], invoice, [], {} as any);
assert.strictEqual(priced.pricedItems[0].unitPrice, 90,
  `البند المربوط بالسطر التاني لازم يتسعّر ٩٠ — طلع ${priced.pricedItems[0].unitPrice}`);
assert.strictEqual(priced.pricedItems[0].lineIndex, 1, 'والفهرس يفضل ١ مش أول سطر للصنف');

console.log('PASS E941: دمج البند مقصوص على المتاح، وفك الربط بيعيد التسعير من آخر فاتورة، والفهرس المختار محفوظ');
