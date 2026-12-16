/**
 * E89: ترخيص الهاتف — الهوية بتتغيّر مع إعادة التثبيت، والكود السليم لازم
 * يفضل شغّال بعد التحديث وبعد إعادة التثبيت من غير كود جديد.
 *
 * الحارس بيشتغل على مرحلتين:
 *   (أ) وضع الإنتاج (NODE_ENV مش متعرّف): توقيع حقيقي بمفتاح البائع الموجود
 *       على الجهاز، والتحقق بيمرّ بالمسار الإنتاجي بالظبط — تبنّي الهوية
 *       وكود منتهي لازم يترفض. المرحلة دي هي اللي بتثبت إن الإصلاح بيوصل
 *       للبناء المسلَّم، مش بس بيعدّي في وضع الاختبار.
 *   (ب) وضع الاختبار (NODE_ENV=test): مفتاح تجريبي، لقياس منطق التبنّي
 *       والهوية والتخزين من غير الحاجة لمفتاح البائع.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const self = fileURLToPath(import.meta.url);

// ───────────── (أ) وضع الإنتاج ─────────────
if (process.argv[2] !== '--test-mode') {
  assert.strictEqual(process.env.NODE_ENV, undefined, 'المرحلة دي لازم تشتغل في وضع الإنتاج (NODE_ENV مش متعرّف)');
  const keyDir = process.env.AGRI_KEY_DIR || (process.env.HOME || '/home/sandbox') + '/agri-keys/PROD-006';
  const privPath = path.join(keyDir, 'private-key.pem');
  if (!fs.existsSync(privPath)) {
    console.log('SKIP E89: مفتاح البائع مش على الجهاز — إثبات الإنتاج بيتعمل على جهاز البائع');
    process.exit(77);
  }
  const priv = fs.readFileSync(privPath, 'utf8');
  const { verifyMobileLicenseCode } = await import('../../src/lib/mobileLicense');

  const OLD_ID = 'AAAA1111BBBB2222CCCC3333DDDD4444';   // جهاز العميل القديم
  const NEW_ID = 'EEEE5555FFFF6666AAAA7777BBBB8888';   // نفس الجهاز بعد إعادة التثبيت
  const mk = (machineId: string, type: string, expiry: string) => {
    const payload = ['PROD-006', machineId, type, expiry, '20261212', '0', '20261212'].join('|');
    const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), priv);
    return `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${Buffer.from(sig).toString('base64url')}`;
  };

  const life = mk(OLD_ID, 'PERM', '20991231');
  // 1) من غير تبنّي: الكود بيترفض على الجهاز الجديد (وده اللي بيحصل على موبايل حقيقي)
  const plain = await verifyMobileLicenseCode(life, NEW_ID);
  assert.strictEqual(plain.valid, false, 'من غير تبنّي: كود جهاز قديم مرفوض');

  // 2) بالتبنّي في وضع الإنتاج: بيتقبل والهوية بتتبنّى — ده الإثبات المطلوب
  const adopted = await verifyMobileLicenseCode(life, NEW_ID, { adoptMachineId: true });
  assert.strictEqual(adopted.valid, true, 'التبنّي لازم يشتغل في وضع الإنتاج: ' + adopted.message);
  assert.strictEqual(adopted.adoptedMachineId, OLD_ID, 'والهوية القديمة هي اللي اتبنّت');

  // 3) كود سنوي منتهي: التبنّي مش بيرجّعه للحياة
  const expired = await verifyMobileLicenseCode(mk(OLD_ID, 'YEAR', '20200101'), NEW_ID, { adoptMachineId: true });
  assert.strictEqual(expired.valid, false, 'كود منتهي مايتبنّاش كترخيص ساري');
  assert.ok(/انتهت/.test(expired.message), 'ورسالة واضحة: ' + expired.message);

  // 4) كود سنوي ساري: التبنّي بيقبله وبينقل تاريخ الانتهاء
  const yearly = await verifyMobileLicenseCode(mk(OLD_ID, 'YEAR', '20991231'), NEW_ID, { adoptMachineId: true });
  assert.strictEqual(yearly.valid, true, 'كود سنوي ساري بيتبنّى');
  assert.ok(yearly.expiresAt && new Date(yearly.expiresAt).getTime() > Date.now(), 'ومعاه تاريخ انتهاء حقيقي');

  // 5) توقيع مغشوش: التبنّي مش بيتخطى التوقيع
  const forged = life.slice(0, -6) + 'AAAAAA';
  const bad = await verifyMobileLicenseCode(forged, NEW_ID, { adoptMachineId: true });
  assert.strictEqual(bad.valid, false, 'توقيع غلط مايتبنّاش');

  console.log('CASE production: التبنّي شغّال في وضع الإنتاج، والمنتهي مرفوض');

  // المرحلة (ب) في عملية تانية بوضع الاختبار
  const r = spawnSync('tsx', [self, '--test-mode'], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'test' } });
  process.stdout.write(r.stdout || '');
  process.stderr.write(r.stderr || '');
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log('PASS E89: مفتاح الهاتف القديم مقبول، والهوية بتتغيّر مع إعادة التثبيت، والتبنّي شغّال في الإنتاج');
  process.exit(0);
}

// ───────────── (ب) وضع الاختبار ─────────────
const { ACCEPTED_PRODUCTS, verifyMobileLicenseCode } = await import('../../src/lib/mobileLicense');

// 1) مفتاح الهاتف الأصلي لسه مقبول
const phoneKeys = ACCEPTED_PRODUCTS.filter(p => p.productId === 'PROD-006').map(p => p.publicKeyHex);
assert.ok(phoneKeys.includes('b9bac78c7a4de3cd38eaf2301ed4cf3bb1b4e34f65303ec95f8c601e5f611343'),
  'مفتاح الهاتف الأصلي لازم يفضل مقبول');
assert.ok(phoneKeys.includes('468b95b9c9b7dc308b41f1e5b30da82d920cb14cc431c5ce8390c735fe255cf9'),
  'والمفتاح الجديد كذلك');

// 2) التحقق بيجرّب كل مفتاح
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const testHex = Buffer.from(publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
const machine = 'ABCDEF0123456789ABCDEF0123456789';
const payload = ['PROD-006', machine, 'PERM', '20991231', '20261212', '0', '20261212'].join('|');
const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey);
const code = `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${Buffer.from(sig).toString('base64url')}`;
const products = [{ productId: 'PROD-006', publicKeyHex: testHex, label: 'اختبار' }];
assert.strictEqual((await verifyMobileLicenseCode(code, machine, { products })).valid, true, 'كود موقَّع بمفتاح مقبول');
assert.strictEqual((await verifyMobileLicenseCode(code, machine, { products: [{ productId: 'PROD-006', publicKeyHex: 'aa'.repeat(32), label: 'غلط' }] })).valid, false, 'ومفتاح غلط بيترفض');

// 3) هوية الهاتف: مشتقة من Device.getId ومحفوظة في التخزين (بتضيع مع إعادة التثبيت)
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};
const mod = await import('../../src/lib/mobileDeviceId');
const files = new Map<string, string>();
let installId = 'install-one-uuid';
mod.mobileDeviceIo.getId = async () => ({ identifier: installId });
mod.mobileDeviceIo.readFile = async (o: any) => { if (!files.has(o.path)) throw new Error('missing'); return { data: files.get(o.path) }; };
mod.mobileDeviceIo.writeFile = async (o: any) => { files.set(o.path, o.data); };

const id1 = await mod.getMobileDeviceId();
assert.match(id1, /^[0-9A-F]{32}$/, 'معرّف الهاتف 32 hex');
store.clear(); files.clear(); installId = 'install-two-uuid';
const id2 = await mod.getMobileDeviceId();
assert.notStrictEqual(id2, id1, 'معرّف الهاتف بيتغيّر مع إعادة التثبيت — ده السبب الفعلي');

// 4) التبنّي (وضع الاختبار) + رفض المنتهي
const oldCode = (() => {
  const p = ['PROD-006', id1, 'PERM', '20991231', '20261212', '0', '20261212'].join('|');
  return `AGRI2.${Buffer.from(p, 'utf8').toString('base64url')}.${Buffer.from(crypto.sign(null, Buffer.from(p, 'utf8'), privateKey)).toString('base64url')}`;
})();
assert.strictEqual((await verifyMobileLicenseCode(oldCode, id2, { products })).valid, false, 'من غير استرجاع: مرفوض');
const restored = await verifyMobileLicenseCode(oldCode, id2, { products, adoptMachineId: true });
assert.strictEqual(restored.valid, true, 'بالاسترجاع: بيشتغل');
assert.strictEqual(restored.adoptedMachineId, id1, 'والهوية القديمة اتبنّت');

// 5) الواجهة بتنادي المسار فعلاً
const appSrc = fs.readFileSync(new URL('../../src/store/AppContext.tsx', import.meta.url), 'utf8');
assert.ok(/hasStoredMobileIdentity\(\)/.test(appSrc), 'الواجهة بتسأل هل فيه هوية محفوظة');
assert.ok(/verifyMobileLicenseCode\(code, machineId, \{ adoptMachineId: allowAdopt \}\)/.test(appSrc), 'وبتمرّر قرار التبنّي');
assert.ok(/adoptMobileDeviceId\(result\.adoptedMachineId\)/.test(appSrc), 'وبتخزّن الهوية المسترجَعة');

// 6) تخزين الهوية
store.clear(); files.clear(); installId = 'install-three-uuid';
assert.strictEqual(await mod.hasStoredMobileIdentity(), false, 'تثبيت جديد مفيهوش هوية');
await mod.adoptMobileDeviceId(id1);
assert.strictEqual(await mod.hasStoredMobileIdentity(), true, 'بعد التبنّي بقى فيه هوية');
assert.strictEqual(await mod.getMobileDeviceId(), id1, 'والمعرّف رجع للمعرّف القديم');

console.log('CASE test-mode: منطق التبنّي والهوية سليم');
