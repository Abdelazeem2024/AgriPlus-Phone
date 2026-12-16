/**
 * E117: مفتاح محقون **مختلف** عن المضمَّن — معرّف المنتج إلزامي وصريح،
 * والخطأ صوت عالي مش سقوط صامت على PROD-006.
 *
 * كان السلوك: أي مفتاح محقون مختلف بيروح على المنتج الافتراضي PROD-006 لو
 * المتغيّر مش متظبَّط. يعني حد بيحقن مفتاح جديد (تدوير مفتاح مثلاً) بيلاقي
 * البناء شغّال وبيرفض كل الأكواد اللي أداة البائع بتعملها — من غير أي تحذير.
 *
 * الحارس ده بيشغّل نفس الملف (src/lib/licenseKeys.ts) في عمليات مستقلة، كل
 * واحدة بمتغيّرات بيئة حقيقية، ويقيس الحالة الناتجة:
 *   1) مفتاح مختلف بلا معرّف منتج → الملف بيرمي خطأ (البناء بيقف)
 *   2) مفتاح مختلف بصيغة غلط   → الملف بيرمي خطأ
 *   3) مفتاح مختلف + معرّف صريح → يتحقن بمعرّفه الصريح، والقايمة فيها الزوجين
 *      (الشجرة + المحقون) فالأكواد القديمة ماتبوظش، ومفيش PROD-006 من نفسه
 *   4) نفس المفتاح المضمَّن بلا معرّف → الحقن يتجاهل (الفخ بتاع E116)
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const APPROVED_KEY = 'e53fa712bc399238772fb0166a0e40d667d13e188f54265aba4a691a097fcb3b';

// مفتاح «مختلف» مولَّد هنا: مفيش أي سر بيدخل الشجرة، ومعرّفه العام بس اللي بيتحقن
const gen = crypto.generateKeyPairSync('ed25519');
const DIFFERENT_KEY = (gen.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
assert.notStrictEqual(DIFFERENT_KEY, APPROVED_KEY, 'المفتاح المولَّد مختلف فعلاً عن المعتمد');

/** يشغّل الملف نفسه في عملية مستقلة بمتغيّرات بيئة محدَّدة، ويرجّع الناتج */
function probe(env: Record<string, string | undefined>) {
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) base[k] = v;
  delete base.VITE_AGRI_PUBLIC_KEY_HEX;
  delete base.VITE_AGRI_PRODUCT_ID;
  const r = spawnSync('tsx', [self, '--probe'], {
    encoding: 'utf8',
    env: { ...base, ...env } as Record<string, string>,
  });
  return { status: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() };
}

// ── وضع الطفل: بيطبع الحالة الناتجة كـJSON، أو بيموت بخطأ التحميل ──
if (process.argv[2] === '--probe') {
  const keys = await import('../../src/lib/licenseKeys');
  const lic = await import('../../src/lib/mobileLicense');
  console.log(JSON.stringify({
    source: keys.KEY_SOURCE,
    key: keys.INJECTED_KEY,
    productId: keys.INJECTED_PRODUCT_ID,
    reason: keys.INJECTION.reason,
    accepted: lic.ACCEPTED_PRODUCTS.map(p => ({ productId: p.productId, publicKeyHex: p.publicKeyHex.toLowerCase() })),
    tree: lic.TREE_PRODUCTS.map(p => ({ productId: p.productId, publicKeyHex: p.publicKeyHex.toLowerCase() })),
  }));
  process.exit(0);
}

// ── 1) مفتاح مختلف بلا معرّف منتج: صوت عالي ──
{
  const r = probe({ VITE_AGRI_PUBLIC_KEY_HEX: DIFFERENT_KEY });
  assert.notStrictEqual(r.status, 0, 'مفتاح مختلف بلا معرّف منتج لازم يوقف التحميل، مش يعدّي');
  assert.ok(/AGRI_PRODUCT_ID/.test(r.stderr), 'رسالة الخطأ بتسمّي المتغيّر الناقص: ' + r.stderr.split('\n')[0]);
  assert.ok(/افتراضي/.test(r.stderr), 'وبتقول إن مفيش افتراضي: ' + r.stderr.split('\n')[0]);
  assert.ok(!/PROD-006/.test(r.stdout), 'ومفيش أي حالة ناتجة بمنتج PROD-006');
}

// ── 2) مفتاح بصيغة غلط: صوت عالي كذلك (ماكانش بيسقط بصمت على الشجرة) ──
{
  const r = probe({ VITE_AGRI_PUBLIC_KEY_HEX: APPROVED_KEY.slice(0, 40) });
  assert.notStrictEqual(r.status, 0, 'مفتاح بصيغة غلط لازم يوقف التحميل');
  assert.ok(/صيغة غلط/.test(r.stderr), 'ورسالة الخطأ بتقول الصيغة غلط: ' + r.stderr.split('\n')[0]);
}

// ── 3) مفتاح مختلف + معرّف صريح: يتحقن بمعرّفه، والقايمة فيها الزوجين ──
{
  const r = probe({ VITE_AGRI_PUBLIC_KEY_HEX: DIFFERENT_KEY, VITE_AGRI_PRODUCT_ID: 'prod-002' });
  assert.strictEqual(r.status, 0, 'مفتاح مختلف بمعرّف صريح لازم يتحمّل: ' + r.stderr.split('\n')[0]);
  const s = JSON.parse(r.stdout.split('\n').pop() as string);
  assert.strictEqual(s.source, 'injected', 'المصدر: محقون');
  assert.strictEqual(s.key, DIFFERENT_KEY, 'المفتاح المحقون هو اللي اتحقن');
  assert.strictEqual(s.productId, 'PROD-002', 'المعرّف الصريح اتطبَّع (prod-002 → PROD-002)');
  assert.strictEqual(s.reason, 'different-key', 'السبب: مفتاح مختلف');
  const ids = s.accepted.map((p: { productId: string }) => p.productId);
  assert.deepStrictEqual(ids.slice().sort(), ['PROD-002', 'PROD-002'],
    'القايمة فيها زوجين PROD-002: المضمَّن والمحقون (تدوير مفتاح من غير ما الأكواد القديمة تبوظ)');
  assert.ok(s.accepted.some((p: { productId: string; publicKeyHex: string }) =>
    p.productId === 'PROD-002' && p.publicKeyHex === APPROVED_KEY), 'الزوج المضمَّن فضل في القايمة');
  assert.ok(s.accepted.some((p: { productId: string; publicKeyHex: string }) =>
    p.productId === 'PROD-002' && p.publicKeyHex === DIFFERENT_KEY), 'والزوج المحقون دخل بمعرّفه');
  assert.ok(!ids.includes('PROD-006'), 'ومفيش PROD-006 دخل من نفسه');
}

// ── 4) نفس المفتاح المضمَّن بلا معرّف: الحقن يتجاهل (الفخ بتاع E116) ──
{
  const r = probe({ VITE_AGRI_PUBLIC_KEY_HEX: APPROVED_KEY.toUpperCase() });
  assert.strictEqual(r.status, 0, 'نفس المفتاح المضمَّن لازم يتحمّل من غير معرّف منتج');
  const s = JSON.parse(r.stdout.split('\n').pop() as string);
  assert.strictEqual(s.source, 'tree', 'المصدر: الشجرة');
  assert.strictEqual(s.reason, 'same-as-tree', 'السبب: نفس المفتاح المضمَّن (بأي حالة حروف)');
  assert.deepStrictEqual(s.accepted, s.tree, 'القايمة المقبولة = الشجرة بالحرف');
}

console.log('PASS E117: مفتاح مختلف بلا معرّف منتج (أو بصيغة غلط) بيوقف التحميل بصوت عالي؛ '
  + 'وبمعرّف صريح بيتحقن بمعرّفه ومفيش PROD-006 افتراضي؛ ونفس المفتاح المضمَّن بيتجاهل');
