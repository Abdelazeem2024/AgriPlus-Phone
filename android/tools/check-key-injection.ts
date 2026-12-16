#!/usr/bin/env node
/**
 * بوابة الحقن: بتشغّل **نفس** ملف الحقن اللي التطبيق بيستخدمه
 * (src/lib/licenseKeys.ts) بالمتغيّرات اللي البناء شغّال بيها، وبتقيس الحالة
 * الناتجة قبل ما gradle يضيع وقته. لو الحالة مش مسموحة، الملف بيرمي خطأ
 * وقت التحميل والبوابة بتفشل — فالبناء بيقف.
 *
 * ليه البوابة دي موجودة أصلاً: الفخ اللي لقاه عبدالعظيم (2026-12-12). حقن
 * المفتاح المعتمد **نفسه** كان بيشيل زوج PROD-002 المضمَّن ويحط مكانه زوجاً
 * معرّفه بيرجع لـPROD-006. المفتاح واحد، فكل فحوصات المفتاح كانت خضراء،
 * والبناء يبان سليم وهو بيقبل صفر كود حقيقي.
 *
 * الاستخدام (من جذر الشجرة، بعد ما المتغيّرين يبقوا في البيئة):
 *   npx tsx android/tools/check-key-injection.ts
 *
 * المخرجات: سطر `KEY_SOURCE=` للـworkflow + قايمة الأزواج المقبولة في السجل.
 * كود الخروج: 0 = الحالة مسموحة ومتسقة، غير كده = البناء يتوقف.
 */
import assert from 'node:assert';
import { ACCEPTED_PRODUCTS, TREE_PRODUCTS } from '../../src/lib/mobileLicense';
import { INJECTION } from '../../src/lib/licenseKeys';

const hex = (k: string) => k.trim().toLowerCase();
const show = (list: typeof ACCEPTED_PRODUCTS) =>
  list.map(p => `${p.productId} / ${p.publicKeyHex.slice(0, 8)}…${p.publicKeyHex.slice(-6)}`).join(' + ') || '(فاضية)';

// 1) قايمة الشجرة نفسها: مفتاح واحد معتمد، ومفيش تكرار
assert.ok(TREE_PRODUCTS.length >= 1, 'قايمة الشجرة لازم يكون فيها مفتاح واحد على الأقل');
const treeKeys = TREE_PRODUCTS.map(p => hex(p.publicKeyHex));
assert.strictEqual(new Set(treeKeys).size, treeKeys.length, 'مفيش مفتاح مكرر في قايمة الشجرة');

// 2) الحالة الناتجة لازم تطابق مصدرها
let source: 'injected' | 'tree-same-as-injected' | 'tree';
if (INJECTION.source === 'injected') {
  assert.ok(INJECTION.key && INJECTION.productId, 'الحقن لازم يكون له مفتاح ومعرّف منتج');
  const hit = ACCEPTED_PRODUCTS.find(p => p.productId === INJECTION.productId && hex(p.publicKeyHex) === INJECTION.key);
  assert.ok(hit, 'الزوج المحقون لازم يكون موجود في القايمة المقبولة بمعرّفه الصريح');
  assert.ok(!treeKeys.includes(INJECTION.key!), 'المفتاح المحقون مختلف عن المضمَّن (وإلا كان اتجاهل)');
  if (!TREE_PRODUCTS.some(p => p.productId === INJECTION.productId)) {
    console.log(`::warning::المفتاح المحقون بمعرّف منتج مش في الشجرة: ${INJECTION.productId} — ده قرار صريح من اللي ظبَّط المتغيّر، مش افتراضي.`);
  }
  source = 'injected';
} else if (INJECTION.reason === 'same-as-tree') {
  // نفس المفتاح المضمَّن: مفيش حاجة اتحقنت، والقايمة لازم تفضل الشجرة بالحرف
  assert.deepStrictEqual(ACCEPTED_PRODUCTS, TREE_PRODUCTS,
    'المفتاح المحقون = المضمَّن، فالقايمة المقبولة لازم تكون الشجرة بالحرف');
  source = 'tree-same-as-injected';
} else {
  assert.deepStrictEqual(ACCEPTED_PRODUCTS, TREE_PRODUCTS, 'بناء من غير حقن: القايمة = الشجرة');
  source = 'tree';
}

// 3) مفيش زوج دخل من نفسه: كل زوج في القايمة إما من الشجرة أو محقون بمعرّف صريح
for (const p of ACCEPTED_PRODUCTS) {
  const fromTree = TREE_PRODUCTS.some(t => t.productId === p.productId && hex(t.publicKeyHex) === hex(p.publicKeyHex));
  const fromInjection = INJECTION.source === 'injected'
    && p.productId === INJECTION.productId && hex(p.publicKeyHex) === INJECTION.key;
  assert.ok(fromTree || fromInjection, `زوج مش معروف المصدر في القايمة المقبولة: ${p.productId}`);
}

console.log(`أزواج مقبولة على الهاتف (${ACCEPTED_PRODUCTS.length}): ${show(ACCEPTED_PRODUCTS)}`);
console.log(`KEY_SOURCE=${source}`);
