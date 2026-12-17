/**
 * E184: كل خانة فلوس في الشاشات بقت `NumberInput` — مفيش `type="number"`.
 *
 * العيب اللي اتقاس: 13 خانة فلوس كانت `<input type="number">` وبتضيع الأرقام
 * العربية بصمت (والنص بيرجع 0). أثرها: بند بسعر 0 بيتحفظ ⇒ بضاعة تخرج وإيراد 0.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const pagesDir = path.join(root, 'src/pages');
const pages = fs.readdirSync(pagesDir).filter(f => f.endsWith('.tsx')).sort();

const offenders: string[] = [];
for (const f of pages) {
  const src = fs.readFileSync(path.join(pagesDir, f), 'utf8');
  src.split('\n').forEach((line, i) => {
    if (/type=["']number["']/.test(line)) offenders.push(`${f}:${i + 1}`);
  });
}
assert.deepStrictEqual(offenders, [], 'خانات أرقام لسه على type="number" (بتضيع الأرقام العربية): ' + offenders.join('، '));

// والشاشات اللي فيها خانات فلوس لازم تستورد NumberInput فعلاً
const moneyPages = ['NewInvoice', 'EditInvoice', 'Collections', 'StockReceipts', 'RepPayments', 'RepresentativeReturns', 'CustomerReturns', 'Products', 'Customers', 'Expenses'];
for (const name of moneyPages) {
  const src = fs.readFileSync(path.join(pagesDir, name + '.tsx'), 'utf8');
  assert.ok(/from '\.\.\/components\/NumberInput'/.test(src), `${name}.tsx لازم تستخدم NumberInput`);
}

console.log(`PASS E184: ${pages.length} شاشة اتفحصت — 0 خانة type="number"، و${moneyPages.length} شاشة فلوس بتستخدم NumberInput`);
