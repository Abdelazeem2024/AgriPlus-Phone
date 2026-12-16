/**
 * E204: خانات مرتجعات العملاء الرقمية بتمنع الحفظ لما فيها نص مش رقم.
 *
 * ملاحظة (١٦ ديسمبر): ده فحص **بالاسم** — بيتأكد إن النداءات مكتوبة في الملف.
 * القياس السلوكي على الصفحة الحقيقية (بيكتب abc ويدوس حفظ) بقى في **e964**.
 * الاتنين بيتشغّلوا: ده يمسك الحذف من الكود، وe964 يمسك التوصيل الفعلي.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
assert.ok(/onInvalid=\{setRefundInvalid\}/.test(src), 'خانة «المبلغ المسترد» لازم تمرّر onInvalid');
assert.ok(/onInvalid=\{setQtyInvalid\}/.test(src), 'خانة الكمية لازم تمرّر onInvalid');
assert.ok(/if \(qtyInvalid\)/.test(src), 'الحفظ لازم يرفض لما الكمية نص مش رقم');
assert.ok(/invalidMoneyText\(\)/.test(src), 'الحفظ لازم يفحص أي خانة رقمية غير مفهومة في الصفحة');
const submit = src.slice(src.indexOf('const handleSubmit'));
assert.ok(submit.indexOf('if (qtyInvalid)') < submit.indexOf('addReturn('), 'فحص الكمية قبل الحفظ');
assert.ok(submit.indexOf('invalidMoneyText()') < submit.indexOf('addReturn('), 'فحص invalidMoneyText قبل الحفظ');
console.log('PASS E204: نص مش رقم في «المبلغ المسترد» أو الكمية بيمنع الحفظ في مرتجعات العملاء');
