/** E987 (1.7.43): ملحوظات تجربة الجهاز الحقيقية —
 *  ١) حقول تاريخ «من/إلى» في المصروفات بقيم افتراضية (أول الشهر → النهاردة)
 *     وdir="ltr" على حقول التاريخ في الصفحات المماثلة.
 *  ٢) تصنيف مصروف جديد من عند صاحب المحل يتحفظ ويظهر في القائمة.
 *  ٣) بيان تحديث موقّع لإصدار مش أحدث = «أنت على أحدث نسخة»، والمزوّر أو
 *     الأقدم من الأرضية يفضل مرفوضًا؛ وبلا سطر شرح في الإعدادات. */
import assert from 'node:assert';
import fs from 'node:fs';
import { getPublicKeyAsync, signAsync } from '@noble/ed25519';
import { setupDom } from './lib/harness';

setupDom({});
const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// ── ١) التواريخ ──────────────────────────────────────────────────────────
const expenses = read('src/pages/Expenses.tsx');
assert.ok(expenses.includes("useState(() => localDateString().slice(0, 8) + '01')"),
  'المصروفات: «من» افتراضيًا أول الشهر الحالي');
assert.ok(expenses.includes('useState(() => localDateString())'),
  'المصروفات: «إلى» افتراضيًا النهاردة');
for (const page of ['Expenses', 'Reports', 'Profits', 'CustomerStatement', 'RepresentativeStatement']) {
  const src = read(`src/pages/${page}.tsx`);
  const dateInputs = src.match(/type="date"[^>]*/g) || [];
  assert.ok(dateInputs.length > 0, `${page}: فيه حقول تاريخ`);
  for (const input of dateInputs) {
    assert.ok(input.includes('dir="ltr"'), `${page}: حقل تاريخ بلا dir=ltr: ${input}`);
  }
}

// ── ٢) تصنيف مصروف جديد ──────────────────────────────────────────────────
assert.ok(expenses.includes('تصنيف جديد…'), 'اختيار تصنيف جديد موجود في القائمة');
assert.ok(expenses.includes('data-testid="expense-new-category"'), 'حقل اسم التصنيف الجديد موجود');
assert.ok(expenses.includes("appAlert('اكتب اسم التصنيف الجديد.')"), 'الاسم الفاضي ممنوع');
assert.ok(expenses.includes('التصنيف ده موجود أصلًا'), 'الاسم المكرر ممنوع');
assert.ok(expenses.includes('agri-expense-custom-categories'), 'التصنيف المخصص يتحفظ محليًا');
assert.ok(expenses.includes('expenses.map(x => x.category)'),
  'التصنيف يشتق كمان من المصروفات المسجلة فيسافر مع التصدير/الاستيراد');
assert.ok(expenses.includes('allCategories.map'), 'القائمة تعرض الأساسي + المخصص');
const validate = (await import('../../src/lib/expenses')).validateExpense;
assert.strictEqual(validate({ category: 'علف دواجن', amount: 100, date: '2026-12-17', note: '' }).ok, true,
  'تصنيف مخصص يعدّي تحقق المصروف');
assert.strictEqual(validate({ category: '  ', amount: 100, date: '2026-12-17', note: '' }).ok, false,
  'تصنيف فاضي مرفوض في التحقق');

// ── ٣) رسالة التحديث + بلا شرح ───────────────────────────────────────────
const settings = read('src/pages/Settings.tsx');
assert.ok(!settings.includes('التنزيل والتحقق أوتوماتيك'), 'سطر الشرح اتشال من الإعدادات');
assert.ok(settings.includes("none: 'أنت على أحدث نسخة من البرنامج'"), 'رسالة أحدث نسخة في الإعدادات');

const au: any = await import('../../src/lib/appUpdate');
const hex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const priv = crypto.getRandomValues(new Uint8Array(32));
const pubHex = hex(await getPublicKeyAsync(priv));
const NOW = new Date('2026-12-17T12:00:00Z');
async function signedManifest(version: string, versionCode: number, key = priv) {
  const payload = {
    product: au.UPDATE_PRODUCT, platform: au.UPDATE_PLATFORM, version, versionCode,
    publishedAt: '2026-12-17T10:00:00Z', expiresAt: '2027-03-17T10:00:00Z',
    url: new URL(au.UPDATE_MANIFEST_URL).origin + `/android/agri-plus-${version}.apk`,
    size: 15326083, sha256: 'c'.repeat(64)
  };
  const sig = await signAsync(new TextEncoder().encode(au.canonicalPayload(payload)), key);
  return { ...payload, signature: Buffer.from(sig).toString('base64') };
}
const ctx = { currentVersionCode: 1070470, manifestUrl: au.UPDATE_MANIFEST_URL, now: NOW };

// بيان سليم لنفس الإصدار الحالي = not-newer (رسالة ودودة)
const same = await au.verifyUpdateManifest(await signedManifest('1.7.47', 1070470), pubHex, ctx);
assert.strictEqual(same.ok, false);
assert.strictEqual(same.code, 'not-newer', 'بيان سليم لنفس الإصدار = أحدث نسخة مش رفض');

// بيان سليم أقدم من الحالي بس مش تحت الأرضية = not-newer برضه
const older = await au.verifyUpdateManifest(await signedManifest('1.7.46', 1070460), pubHex, ctx);
assert.strictEqual(older.code, 'not-newer', 'بيان سليم أقدم = أحدث نسخة');

// توقيع غلط لنفس الإصدار = مرفوض، مش «أحدث نسخة»
const forgedKey = crypto.getRandomValues(new Uint8Array(32));
const forged = await au.verifyUpdateManifest(await signedManifest('1.7.47', 1070470, forgedKey), pubHex, ctx);
assert.strictEqual(forged.ok, false);
assert.notStrictEqual(forged.code, 'not-newer', 'بيان مزوّر يفضل مرفوضًا');
assert.ok(String(forged.reason).includes('توقيع'), 'سبب الرفض هو التوقيع');

// أقدم من أرضية آخر إصدار معروف = مرفوض إعادة تشغيل
const replay = await au.verifyUpdateManifest(
  await signedManifest('1.7.46', 1070460), pubHex, { ...ctx, highestSeen: 1070470 });
assert.strictEqual(replay.ok, false);
assert.notStrictEqual(replay.code, 'not-newer', 'أقدم من الأرضية يفضل مرفوضًا');

// إصدار أحدث سليم لسه بيعدّي
const newer = await au.verifyUpdateManifest(await signedManifest('1.7.48', 1070480), pubHex, ctx);
assert.strictEqual(newer.ok, true, 'بيان أحدث سليم بيعدّي');

// الإصدار الحالي مشتق من package.json ومتطابق في كل أماكنه — لا رقم
// مثبّت هنا، حتى لا يسقط الحارس مع كل رفع إصدار (جذر فشل CI 1.7.54).
const currentVersion = JSON.parse(read('package.json')).version;
assert.match(currentVersion, /^\d+\.\d+\.\d+$/, 'رقم إصدار صالح');
for (const f of ['package.json', 'README.md', 'build/android/version.gradle']) {
  assert.ok(read(f).includes(currentVersion), `${f}: الإصدار الحالي ${currentVersion}`);
}

console.log('PASS e987-owner-fixes-1.7.43');
