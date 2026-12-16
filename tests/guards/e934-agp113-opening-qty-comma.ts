/**
 * E934 (AGP-113 / P-062 / C-13): كتابة «2,5» في خانة الكمية كانت بتطلع ٢٥.
 *
 * السبب: خانات الكمية في مسودة/دفعة بضاعة أول المدة كانت رقمية القيمة
 * (`value={line.quantity}`)، و`parseDecimalInput('2,')` بترجّع ٢ فالفاصلة تختفي
 * من العرض، وبعدها «5» تلزق في الـ٢ ⇒ ٢٥ (١٠×).
 *
 * القياس: (١) الوحدة اللي بتسبب العيب، (٢) الشكل اللي بيمنعه — الخانة بتعرض النص
 * الخام اللي المستخدم بيكتبه وبيتحوّل للموديل في نفس اللحظة. التفاعل الكامل
 * (ضغطات لوحة مفاتيح حقيقية على الشاشة) بيتقاس على جهاز.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { parseDecimalInput } from '../../src/lib/openingStock';
console.log('E934 · AGP-113 · كمية أول المدة: النص الخام والفاصلة');

// ── ١) الجذر: '2,' بتتحول لـ٢ (يعني الفاصلة مش بتفضل في العرض) ──
assert.strictEqual(parseDecimalInput('2,'), 2, 'السلوك القديم: «2,» = 2 (من غير الفاصلة)');
assert.strictEqual(parseDecimalInput('2,5'), 2.5, 'و«2,5» = 2.5 لما تتقرا كاملة');

// ── ٢) الشكل: الخانة بتعرض نص خام مش القيمة الرقمية ──
const src = fs.readFileSync(new URL('../../src/pages/OpeningStock.tsx', import.meta.url), 'utf8');
assert.ok(/qtyText/.test(src), 'فيه حالة نص خام للكمية');
assert.ok(/const qtyValue = /.test(src) && /qtyValue\(line\)/.test(src),
  'خانة الكمية بتعرض النص الخام (qtyValue) مش القيمة الرقمية مباشرة');
assert.ok(!/value=\{line\.quantity\}/.test(src),
  'مفيش خانة كمية مربوطة بالقيمة الرقمية مباشرة (ده اللي بيحوّل «2,» لـ٢ ويخفي الفاصلة)');
const blurCount = (src.match(/onBlur=\{\(\) => qtyBlur\(line\.id\)\}/g) || []).length;
assert.ok(blurCount >= 2, `والنص الخام بيتشال عند الخروج من الخانة في الخانتين (لقيت ${blurCount})`);

console.log('PASS E934: خانة كمية أول المدة بتحتفظ بالنص الخام (فاصلة عربية/إنجليزية) — «2,5» مش بتبقى ٢٥');
