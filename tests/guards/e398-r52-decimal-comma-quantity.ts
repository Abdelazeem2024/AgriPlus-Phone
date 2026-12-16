/**
 * E398 (r52 / AGP-113): خانة الكمية بتحوّل «1,5» لـ15.
 * المقاس على r51: 10⇒10 · ١٠⇒10 · 1.5⇒1.5 · **1,5⇒15** (عشرة أضعاف، والرصيد يتضخّم).
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const mod: any = await import('../../src/lib/openingStock');
assert.strictEqual(typeof mod.parseDecimalInput, 'function',
  'r51: مفيش قارئ عشري — الشاشة بتشيل الفاصلة فـ«1,5» تبقى ١٥');
const p = mod.parseDecimalInput;
assert.strictEqual(p('10'), 10, '10 ⇒ 10');
assert.strictEqual(p('١٠'), 10, '١٠ ⇒ 10');
assert.strictEqual(p('1.5'), 1.5, '1.5 ⇒ 1.5');
assert.strictEqual(p('1,5'), 1.5, '1,5 ⇒ 1.5 (مش ١٥)');
assert.strictEqual(p('١,٥'), 1.5, '١,٥ ⇒ 1.5');
// B4/U-065: «1,000» ملتبسة (١٠٠٠ أم ١٫٠٠٠) ⇒ NaN وتقف، لا تخمين آلاف.
assert.ok(Number.isNaN(p('1,000')), '1,000 ⇒ ملتبسة NaN');
assert.strictEqual(p('١٬٠٠٠'), 1000, '١٬٠٠٠ ⇒ ١٠٠٠ (فاصل آلاف عربي صريح)');
assert.strictEqual(p(''), NaN, 'الفاضي ⇒ NaN مش صفر');

// الشاشة بقت بتقرا بالقارئ ده — مش بتشيل الفاصلة
const src = readFileSync(new URL('../../src/pages/OpeningStock.tsx', import.meta.url), 'utf8');
assert.ok(!/toAsciiDigits\([^)]*\)\.replace\(\/,\/g/.test(src),
  'الشاشة ما بتشيلش الفاصلة بالإيد — بتقرا بـparseDecimalInput');
assert.ok((src.match(/parseDecimalInput\(/g) || []).length >= 2,
  'والقارئ مستخدم في خانات الكمية (الرصيد والجرد)');
console.log('PASS e398: «1,5» = ١٫٥ مش ١٥، والملتبس يقف بدل التخمين');
