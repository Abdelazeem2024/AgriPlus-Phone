/**
 * E323 (R38b / C-05): استيراد بضاعة أول المدة من ملف — الباب: **دالة الاستيراد
 * مباشرة** (`openingImportStep` + `mergeOpeningImport`، نفس اللي الشاشة بتنادي).
 * السيناريو: ملف بسطرين، واحد منهم تكلفته «1,234» ملتبسة.
 *  1) معاينة بلا قرارات ⇒ المسودة تفضل زي ما هي (صفر إضافة) والالتباس مفتوح.
 *  2) حل الالتباس ⇒ سطرين بس، مرة واحدة.
 * العيب على r38: المعاينة كانت بتضيف السطور، وبعدها حل الالتباس بيضيف تاني ⇒ ٣ أو ٤.
 */
import assert from 'node:assert';
import { openingImportStep, mergeOpeningImport, type OpeningStockLine } from '../../src/lib/openingStock';

const products: any[] = [
  { id: 'p1', name: 'مبيد حشري', unit: 'عبوة', purchasePrice: 0, salePrice: 100, currentStock: 0 },
  { id: 'p2', name: 'سماد', unit: 'شيكارة', purchasePrice: 0, salePrice: 200, currentStock: 0 }
];
const csv = [
  'الصنف,الكمية,التكلفة',
  'مبيد حشري,10,"1,234"',
  'سماد,5,20'
].join('\n');

let draft: OpeningStockLine[] = [];
const preview = openingImportStep(csv, products, {}, () => 'L' + Math.random().toString(36).slice(2, 8));
assert.strictEqual(preview.ambiguities.length, 1, 'المعاينة لازم تكشف الالتباس في التكلفة «1,234»');
draft = mergeOpeningImport(draft, preview).lines;
assert.strictEqual(draft.length, 0, `المعاينة ما تضيفش سطور قبل حل الالتباس — طلع ${draft.length}`);

const amb = preview.ambiguities[0];
const resolved = openingImportStep(csv, products, { [`${amb.rowNumber}|${amb.raw}`]: 1234 }, () => 'L' + Math.random().toString(36).slice(2, 8));
assert.strictEqual(resolved.ambiguities.length, 0, 'بعد القرار مفيش التباس مفتوح');
const merged = mergeOpeningImport(draft, resolved);
draft = merged.lines;
assert.strictEqual(merged.added, 2, `الإضافة مرة واحدة بسطرين — اتضاف ${merged.added}`);
assert.strictEqual(draft.length, 2, `المسودة فيها سطرين مش أكتر — طلع ${draft.length}`);
assert.deepStrictEqual(draft.map(l => l.quantity), [10, 5], 'الكميات زي الملف');
const ambiguousLine = draft.find(l => l.productId === 'p1')!;
assert.strictEqual(ambiguousLine.unitCost, 1234, 'التكلفة اللي المستخدم اختارها هي اللي اتسجلت');

// إعادة تشغيل نفس الخطوة مرتين متتاليتين ما بتكررش (لو الشاشة نادت مرتين)
const twice = mergeOpeningImport(draft, resolved);
assert.strictEqual(twice.lines.length, 2, 'B4/U-026: بصمة الملف تمنع إعادة الدمج أصلًا');
assert.strictEqual(twice.added, 0); assert.strictEqual(twice.duplicate, true);
console.log('PASS E323: معاينة بلا إضافة + حل الالتباس ⇒ سطرين في المسودة، مفيش تكرار');
