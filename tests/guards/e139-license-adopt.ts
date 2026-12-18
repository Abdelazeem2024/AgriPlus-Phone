/**
 * E139: تبنّي الترخيص على تليفون جديد — بيسأل، وبيسجّل، وما بيتفتحش من برّه.
 *
 * العيب اللي اتصحّح: التبنّي كان مقفول خالص لو الجهاز فيه أي هوية محفوظة، فالعميل
 * الدافع اللي غيّر تليفونه ما كانش يقدر يفعّل. دلوقتي التبنّي بيحصل **بموافقة
 * المستخدم**، وبيتسجّل في سجل التدقيق.
 *
 * والحارس ده بيقيس الحدود الأمنية:
 *  ١) كود سليم لهوية تانية + تبنّي مسموح ⇒ صالح، وبيرجّع الهوية القديمة.
 *  ٢) نفس الكود بلا تبنّي ⇒ مرفوض (هوية الجهاز مختلفة).
 *  ٣) مفتاح توقيع مش المفتاح ⇒ مرفوض دايماً (حتى مع التبنّي).
 *  ٤) في بناء الإنتاج: المفتاح البديل نفسه مقفول ⇒ مرفوض.
 *  ٥) مسار التطبيق بيسأل قبل التبنّي، وبيكتب `license_adopt` في سجل التدقيق.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');

const MACHINE_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const MACHINE_B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

function makeCode(privateKey: crypto.KeyObject, machine: string): string {
  const payload = ['PROD-002', machine, 'PERM', 'PERM', '20271231', '0', '20261213'].join('|');
  const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey);
  return `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
}
const keyPair = crypto.generateKeyPairSync('ed25519');
const der = keyPair.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
const testPubHex = der.subarray(der.length - 32).toString('hex');
const wrong = crypto.generateKeyPairSync('ed25519');
const wrongDer = wrong.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
const wrongPubHex = wrongDer.subarray(wrongDer.length - 32).toString('hex');

// ── وضع الاختبار: المفتاح البديل مسموح ─────────────────────────────────
process.env.NODE_ENV = 'test';
const { verifyMobileLicenseCode } = await import('../../src/lib/mobileLicense');

// ١) تبنّي مسموح: الكود لهوية A والجهاز B
const codeA = makeCode(keyPair.privateKey, MACHINE_A);
const adopt = await verifyMobileLicenseCode(codeA, MACHINE_B, {
  adoptMachineId: true, publicKeyHex: testPubHex, productId: 'PROD-002'
});
assert.strictEqual(adopt.valid, true, 'الكود السليم مع تبنّي مسموح لازم يعدّي: ' + adopt.message);
assert.strictEqual(adopt.adoptedMachineId, MACHINE_A, 'وبيرجّع هوية الكود (A) عشان تتثبّت على الجهاز');

// ٢) بلا تبنّي: مرفوض
const noAdopt = await verifyMobileLicenseCode(codeA, MACHINE_B, {
  adoptMachineId: false, publicKeyHex: testPubHex, productId: 'PROD-002'
});
assert.strictEqual(noAdopt.valid, false, 'من غير تبنّي، كود لهوية تانية مرفوض');

// ٣) مفتاح مش المفتاح الصح: مرفوض حتى مع التبنّي
const wrongKey = await verifyMobileLicenseCode(codeA, MACHINE_B, {
  adoptMachineId: true, publicKeyHex: wrongPubHex, productId: 'PROD-002'
});
assert.strictEqual(wrongKey.valid, false, 'كود موقّع بمفتاح تاني مرفوض دايماً: ' + wrongKey.message);

// ── ٤) بناء الإنتاج: المفتاح البديل مقفول ──────────────────────────────
process.env.NODE_ENV = 'production';
const prod = await import('../../src/lib/mobileLicense?prod=1');
const prodAdopt = await prod.verifyMobileLicenseCode(codeA, MACHINE_B, {
  adoptMachineId: true, publicKeyHex: testPubHex, productId: 'PROD-002'
});
assert.strictEqual(prodAdopt.valid, false, 'في الإنتاج المفتاح البديل مقفول حتى مع التبنّي: ' + prodAdopt.message);

// ── ٥) مسار التطبيق: بيسأل قبل التبنّي وبيسجّل ──────────────────────────
const ctxSrc = fs.readFileSync(path.join(root, 'src/store/AppContext.tsx'), 'utf8');
assert.ok(/const storedIdentity = await hasStoredMobileIdentity\(\)/.test(ctxSrc), 'مسار التطبيق بيقرا وجود هوية محفوظة');
assert.ok(/const allowAdopt = sameDeviceIdentity[\s\S]{0,300}appConfirm\(/.test(ctxSrc),
  'التبنّي لهوية تانية بيحتاج موافقة صريحة (appConfirm) حتى على جهاز جديد (B3/M-053)');
assert.ok(/addAudit\('license_adopt'/.test(ctxSrc), 'والتبنّي بيتسجّل في سجل التدقيق باسم license_adopt');
assert.ok(/if \(result\.adoptedMachineId\) \{[\s\S]{0,400}adoptMobileDeviceId\(result\.adoptedMachineId\)/.test(ctxSrc),
  'والهوية القديمة بتتثبّت على الجهاز بعد الموافقة');

console.log('PASS E139: التبنّي بيعدّي بموافقة (هوية A على جهاز B)، ومرفوض بلا موافقة، ومرفوض بمفتاح تاني، ومقفول في الإنتاج، والمسار بيسأل ويسجّل license_adopt');
