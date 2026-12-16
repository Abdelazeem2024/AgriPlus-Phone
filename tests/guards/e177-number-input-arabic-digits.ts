/**
 * E177: خانة الرقم بتفهم الأرقام العربية والفارسية — ومش بتحوّل النص الغلط لصفر بصمت.
 *
 * العيب اللي اتقاس (مراجعة مستقلة، ١٣ ديسمبر): `NumberInput` كان بيقبل
 * `/^-?\d*\.?\d*$/` اللاتيني بس. كتابة «١٠٠» في «المبلغ المسترد نقداً» كانت
 * بتترمي، الخانة تفضل فاضية، والقيمة تتسجّل **صفر** — والمرتجع يتسجل بكاش
 * صفر ورصيد العميل يقل ١٠٠ من غير أي رسالة. المستخدم مصري وبيكتب عربي.
 */
import assert from 'node:assert';
import { setupDom, renderApp } from './lib/harness';

setupDom({});
const React = await import('react');
const { act } = React as any;
const NumberInput = (await import('../../src/components/NumberInput')).default;

const seen: number[] = [];
let invalidSeen: string | null = null;
function Probe() {
  const [v, setV] = React.useState(0);
  return React.createElement(NumberInput, {
    value: v,
    onChange: (n: number) => { seen.push(n); setV(n); },
    onInvalid: (t: string | null) => { invalidSeen = t; }
  });
}
await renderApp(Probe);

const input = document.querySelector('input[data-num-input="1"]') as any;
assert.ok(input, 'حقل الرقم لازم يكون مرسوم');
const win = (globalThis as any).window ?? (document as any).defaultView;
const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!;
const type = async (txt: string) => {
  await act(async () => {
    setter.call(input, txt);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const last = () => seen[seen.length - 1];
const errorBox = () => document.querySelector('[data-num-invalid="1"]');

// ١) أرقام عربية
await type('١٠٠');
assert.strictEqual(last(), 100, '«١٠٠» عربي لازم تتقرا 100');
assert.strictEqual(input.value, '١٠٠', 'النص العربي بيفضل معروض زي ما اتكتب');
assert.strictEqual(errorBox(), null, 'مفيش رسالة خطأ على رقم صحيح');

// ٢) أرقام فارسية
await type('۱۰۰');
assert.strictEqual(last(), 100, '«۱۰۰» فارسي لازم تتقرا 100');

// ٣) عشري بفاصلة عربية
await type('١٠٠٫٥٠');
assert.strictEqual(last(), 100.5, '«١٠٠٫٥٠» لازم تتقرا 100.5');
assert.strictEqual(errorBox(), null, 'مفيش رسالة خطأ على عشري صحيح');

// ٤) فاصل آلاف عربي
await type('١٬٥٠٠');
assert.strictEqual(last(), 1500, '«١٬٥٠٠» لازم تتقرا 1500');

// ٥) نص مش رقم: مفيش صفر صامت، وفيه رسالة بتسمّي النص
const before = seen.length;
await type('abc');
assert.strictEqual(seen.length, before, '«abc» ما لازمش تنادي onChange (كانت بتتسجل صفر بصمت)');
assert.strictEqual(last(), 1500, 'القيمة فضلت آخر رقم صحيح (1500)، مش صفر');
assert.strictEqual(input.value, 'abc', 'النص الغلط بيفضل معروض — مايتفرّغش');
const box = errorBox();
assert.ok(box, 'لازم تظهر رسالة خطأ على النص الغلط');
assert.ok(String(box.textContent).includes('abc'), 'الرسالة بتسمّي النص الغلط: ' + String(box.textContent));
assert.strictEqual(invalidSeen, 'abc', 'onInvalid اتبعت للنموذج عشان يرفض الحفظ');

// ٦) وبعد النص الغلط، رقم صحيح تاني بيرجّع الحقل لحالته الطبيعية
await type('٢٥٠');
assert.strictEqual(last(), 250, '«٢٥٠» بعد الخطأ لازم تتقرا 250');
assert.strictEqual(errorBox(), null, 'الرسالة بتتشال بعد رقم صحيح');

console.log(`PASS E177: «١٠٠»=100 و«۱۰۰»=100 و«١٠٠٫٥٠»=100.5 و«١٬٥٠٠»=1500، و«abc» مرفوضة برسالة بتسمّيها (${before} نداء onChange قبلها، ${seen.length} بعدها) والقيمة فضلت ${last()}`);
