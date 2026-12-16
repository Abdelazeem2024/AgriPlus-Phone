/**
 * E326 (R38b / B-15): سطور مرتجع العميل بتتسعّر من الاختيار الحالي — لو المستخدم
 * غيّر العميل أو الفاتورة، السعر المعروض والمحفوظ بيتغيّر معاه.
 * العيب على r38: الشاشة كانت بتحفظ السطور الخام (سعر الفاتورة القديمة) مع
 * إجمالي متسعّر من الفاتورة الجديدة ⇒ إشعار بسطور وإجمالي مش متطابقين.
 * الباب: `buildReturnSave` — نفس الدالة اللي الشاشة بتعرض وتحفظ بيها.
 */
import assert from 'node:assert';
import { buildReturnSave, priceReturnItems } from '../../src/lib/returnPricing';

const products: any[] = [
  { id: 'p1', name: 'مبيد', unit: 'عبوة', salePrice: 90, purchasePrice: 50, currentStock: 100 },
  { id: 'p2', name: 'سماد', unit: 'شيكارة', salePrice: 200, purchasePrice: 120, currentStock: 100 }
];
const invA: any = {
  id: 'inv-A', customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'مبيد', quantity: 2, unitPrice: 100, total: 200 }],
  discount: 30, total: 170
};
const invB: any = {
  id: 'inv-B', customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'مبيد', quantity: 2, unitPrice: 70, total: 140 }],
  discount: 0, total: 140
};

// السطر اتضاف والفاتورة A مختارة ⇒ سعره 100 (بعد توزيع خصم A: 85)
const added: any[] = [{ productId: 'p1', productName: 'مبيد', quantity: 2, unitPrice: 100, total: 200 }];
const onA = buildReturnSave(added, invA, products);
assert.strictEqual(onA.total, 170, 'مع الفاتورة A الإجمالي 170 (200 − خصم 30)');

// المستخدم غيّر الاختيار لفاتورة B ⇒ نفس السطر لازم يتسعّر بسعر B
const onB = buildReturnSave(added, invB, products);
assert.strictEqual(onB.pricedItems[0].unitPrice, 70, `السطر اتسعّر بسعر الفاتورة الجديدة 70 — طلع ${onB.pricedItems[0].unitPrice}`);
assert.strictEqual(onB.total, 140, 'الإجمالي 140');
const savedSum = onB.pricedItems.reduce((s, i) => s + (Number(i.total) || 0), 0);
assert.strictEqual(savedSum, onB.total, `مجموع السطور المحفوظة = الإجمالي — ${savedSum} مقابل ${onB.total}`);

// وشال الفاتورة خالص ⇒ سعر الصنف الحالي، مش سعر الفاتورة القديمة
const noInvoice = buildReturnSave(added, null, products);
assert.strictEqual(noInvoice.pricedItems[0].unitPrice, 100,
  'من غير فاتورة السطر بيفضل بسعره الأصلي (سعر البيع وقت الإضافة)');

// المقارنة اللي بتكشف عيب r38: الإجمالي المتسعّر ضد مجموع السطور الخام
const r38Shape = priceReturnItems(added, invB, products);
const rawSum = added.reduce((s, i) => s + (Number(i.total) || 0), 0);
assert.notStrictEqual(rawSum, r38Shape.total, 'عيب r38 المقاس: سطور خام 200 مع إجمالي 140');
console.log('PASS E326: سطور المرتجع بتتسعّر من الاختيار الحالي، والمحفوظ = المعروض');
