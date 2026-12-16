/**
 * E954 (AGP-127 / P-076 / B-15): «المتاح للإرجاع» في شاشة مرتجع العميل.
 *
 * المقاس على r59d: الشاشة كانت بتخصم بنود النموذج الحالي بس، مش المرتجعات
 * **المحفوظة** على نفس سطر الفاتورة. سطر ٥ ومرتجع سابق ٤ ⇒ «المتاح» بيقول ٥
 * والحقيقي ١؛ المستخدم يضيف ٣ فيضاف له ١ أو يترفض عند الحفظ.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { availableRoomForLine } from '../../src/lib/returnPricing';

const invoiceId = 'inv1';
const saved = [
  { id: 'r1', invoiceId, cancelledAt: undefined,
    items: [{ lineIndex: 0, quantity: 4 }, { lineIndex: 1, quantity: 1 }] },
  { id: 'r2', invoiceId, cancelledAt: '2026-12-05T00:00:00.000Z', // ملغي — مايتحسبش
    items: [{ lineIndex: 0, quantity: 5 }] },
  { id: 'r3', invoiceId: 'inv-other', cancelledAt: undefined,       // فاتورة تانية
    items: [{ lineIndex: 0, quantity: 5 }] }
];

// ── ١) سطر ٥ ومرتجع سابق ٤ ⇒ المتاح ١ ──
assert.strictEqual(availableRoomForLine(5, [], saved, invoiceId, 0), 1,
  `سطر ٥ ومرتجع سابق ٤ ⇒ متاح ١ — طلع ${availableRoomForLine(5, [], saved, invoiceId, 0)}`);

// ── ٢) وبند في النموذج ١ كمان ⇒ المتاح ٠ ──
assert.strictEqual(availableRoomForLine(5, [{ quantity: 1, lineIndex: 0 }], saved, invoiceId, 0), 0,
  'وبند في النموذج ⇒ المتاح صفر');

// ── ٣) السطر التاني: ٣ ومرتجع سابق ١ ⇒ ٢ ──
assert.strictEqual(availableRoomForLine(3, [], saved, invoiceId, 1), 2, 'السطر التاني متاح ٢');

// ── ٤) المرتجع الملغي وفواتير تانية مايتخصموش ──
assert.strictEqual(availableRoomForLine(5, [], [{ id: 'x', invoiceId, cancelledAt: '2026-12-01', items: [{ lineIndex: 0, quantity: 5 }] }], invoiceId, 0), 5,
  'الملغي مايتخصمش');
assert.strictEqual(availableRoomForLine(5, [], saved, 'inv2', 0), 5,
  'مرتجعات فاتورة تانية مايتخصموش');

// ── تحكّم إيجابي: سطر من غير أي مرتجع ⇒ كامل الكمية ──
assert.strictEqual(availableRoomForLine(6, [], [], invoiceId, 0), 6, 'بلا مرتجعات ⇒ المتاح كامل');
assert.strictEqual(availableRoomForLine(6, [], saved, invoiceId, 2), 6, 'سطر ليه ولا مرتجع ⇒ كامل');

// ── الشاشة بتستخدم الدالة نفسها (مفيش حساب محلي تاني) ──
const page = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
assert.ok(/availableRoomForLine\(/.test(page), 'الشاشة بتحسب المتاح من الدالة المشتركة');

console.log('PASS E954: المتاح للإرجاع بيخصم المرتجعات المحفوظة على نفس السطر (ومش الملغية ولا فاتورة تانية)');
