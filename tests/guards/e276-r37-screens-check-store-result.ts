/**
 * E276 (R37 / B-11): النماذج ما تقفلش وتقول نجاح غير لما المتجر يقول إنه حفظ.
 * الثلاثة: استلام (StockReceipts) · مرتجع مندوب (RepresentativeReturns) · مرتجع عميل
 * (CustomerReturns). كانوا بينادوا المتجر وبعدها بيقفلوا النموذج على طول، فرفض
 * المتجر (تاريخ/تكلفة/مبلغ/سقف) كان بيختفي والموظف يفتكر إنه سجّل.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const cases: Array<[string, string, string]> = [
  ['src/pages/StockReceipts.tsx', 'addStockReceipt', 'setShow(false)'],
  ['src/pages/RepresentativeReturns.tsx', 'addRepresentativeReturn', 'setShowForm(false)'],
  ['src/pages/CustomerReturns.tsx', 'addReturn', 'setShowForm(false)']
];
for (const [rel, call, closer] of cases) {
  const src = fs.readFileSync(path.join(root, rel), 'utf8');
  // الاستلام بقى `const saved = editingId ? updateStockReceipt(...) : addStockReceipt(payload);`
  // — نفس القاعدة: النتيجة في متغيّر وفحصها قبل القفل، في الإنشاء والتعديل.
  const callRe = new RegExp(`const saved = (?:[^;]*\\?\\s*[^;]*:\\s*)?${call}\\(`);
  assert.ok(callRe.test(src), `${rel}: نتيجة المتجر محفوظة في متغيّر`);
  const idxCall = src.search(callRe);
  const idxClose = src.indexOf(closer, idxCall);
  assert.ok(idxClose > idxCall, `${rel}: القفل بعد نداء المتجر`);
  const between = src.slice(idxCall, idxClose);
  assert.ok(/if \((?:saved !== true|!saved)\) return;/.test(between),
    `${rel}: فحص النتيجة قبل القفل — لازم «if (saved !== true) return;» بين النداء و${closer} (duplicate كمان ما يقفلش)`);
}
// والاستلام بيرجّع قيمة أصلاً
{
  const store = fs.readFileSync(path.join(root, 'src/store/AppContext.tsx'), 'utf8');
  assert.ok(/const addStockReceipt = \(s: Omit<StockReceipt, 'id' \| 'createdAt' \| 'totalValue'>\): boolean =>/.test(store),
    'addStockReceipt بيرجّع boolean');
}
console.log('PASS E276: الثلاث شاشات بتتحقق من نتيجة المتجر قبل القفل (if (saved !== true) return) والاستلام بيرجّع boolean');

// ملاحظة قياس (مسجّلة في التقرير): الجزء ده مصدري — بيثبت إن الشاشة بتفحص نتيجة
// المتجر قبل القفل. رفض المتجر نفسه مقاس سلوكياً في e272/e269 (نفس الدوال).
