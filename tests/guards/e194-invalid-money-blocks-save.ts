/**
 * E194: خانة فلوس فيها نص مش رقم ⇒ الحفظ بيترفض.
 * قبل كده: الحقل بيعرض رسالة حمرا والحفظ بيكمّل بالقيمة القديمة بصمت.
 * الحارس: (١) `invalidMoneyText()` بيرجّع النص الغلط من الشاشة، (٢) كل صفحة فيها
 * خانات فلوس بتنادي الفحص في مسار الحفظ (فحص نصّي على الكود).
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, renderApp } from './lib/harness';

setupDom({});
const React = await import('react');
const { act } = React as any;
const mod: any = await import('../../src/components/NumberInput');
const NumberInput = mod.default;

function Probe() {
  const [v, setV] = React.useState(0);
  return React.createElement(NumberInput, { value: v, onChange: setV });
}
await renderApp(Probe);
const input = document.querySelector('input[data-num-input="1"]') as any;
const win = (globalThis as any).window ?? (document as any).defaultView;
const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!;
assert.strictEqual(mod.invalidMoneyText(), null, 'مفيش نص غلط في البداية');
await act(async () => {
  setter.call(input, 'abc');
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
assert.strictEqual(mod.invalidMoneyText(), 'abc', `invalidMoneyText لازم يرجّع «abc»، رجّع ${mod.invalidMoneyText()}`);
await act(async () => {
  setter.call(input, '١٢٥');
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
assert.strictEqual(mod.invalidMoneyText(), null, 'بعد رقم صحيح مفيش نص غلط');

// كل صفحة فيها خانات فلوس لازم تنادي الفحص في مسار الحفظ
const here = path.dirname(fileURLToPath(import.meta.url));
const pagesDir = path.join(here, '../../src/pages');
const must = ['NewInvoice', 'EditInvoice', 'StockReceipts', 'Collections', 'RepPayments', 'RepresentativeReturns', 'Products', 'Customers'];
const missing: string[] = [];
for (const name of must) {
  const src = fs.readFileSync(path.join(pagesDir, name + '.tsx'), 'utf8');
  if (!/invalidMoneyText\(\)/.test(src)) missing.push(name);
}
assert.deepStrictEqual(missing, [], 'صفحات بتحفظ من غير فحص خانة الفلوس: ' + missing.join('، '));
console.log(`PASS E194: invalidMoneyText بيرجّع «abc» وبيرجع null بعد رقم صحيح، و${must.length} صفحة بترفض الحفظ على نص غلط`);
