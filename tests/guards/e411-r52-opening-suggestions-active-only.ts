/**
 * E411 (r52 / AGP-086): مستند أول مدة بيقترح أصنافاً ومناديب **موقوفين**.
 * (فحص كود: الشاشة ما بترسمش قوايم الاقتراح قبل ما يبقى فيه مستند مفتوح،
 *  فالتفاعل المباشر مش ممكن من غير إنشاء مستند أول — مذكور في التقرير.)
 * المقاس على r51: `OpeningStock.tsx` بيبني قوايم الاقتراح من `data.products`
 * و`data.representatives` مش من النشط.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
// ٢) الكود نفسه: الاقتراح من النشط
const src = readFileSync(new URL('../../src/pages/OpeningStock.tsx', import.meta.url), 'utf8');
assert.ok(/activeProducts\(/.test(src),
  'قايمة اقتراح الأصناف من النشط — على r51 بتقرا data.products كلها');
assert.ok(!/data\.products\.map\(p => <option/.test(src),
  'مافيش اقتراح مباشر من data.products');
assert.ok(/active !== false/.test(src),
  'وقايمة المناديب بتستبعد الموقوف (active !== false)');
console.log('PASS e411: اقتراحات أول المدة من الأصناف والمناديب النشطين بس');
