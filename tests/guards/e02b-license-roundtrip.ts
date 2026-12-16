/**
 * E02 + الترخيص: كود موقَّع صحيح لازم يُقبل، وكود معدَّل لازم يُرفض.
 * (مفتاح تجريبي — مش مفتاح الإنتاج، ومش بيتحط في البرنامج)
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// المفتاح البديل مسموح في الاختبار فقط
process.env.NODE_ENV = 'test';
const { verifyMobileLicenseCode } = await import('../../src/lib/mobileLicense');

const machine = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const der = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
const pubHex = der.subarray(der.length - 32).toString('hex');

// نفس صيغة license-generator/generate.cjs بالحرف
const payload = ['PROD-002', machine, 'PERM', 'PERM', '20261212', '0', '20261212'].join('|');
const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey);
const code = `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;

const good = await verifyMobileLicenseCode(code, machine, { publicKeyHex: pubHex });
assert.strictEqual(good.valid, true, 'الكود الموقَّع الصحيح يجب أن يُقبل: ' + good.message);

const tamperedPayload = payload.replace('PERM', 'YEAR');
const tampered = `AGRI2.${Buffer.from(tamperedPayload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
const bad = await verifyMobileLicenseCode(tampered, machine, { publicKeyHex: pubHex });
assert.strictEqual(bad.valid, false, 'الكود المعدَّل يجب أن يُرفض');

const wrongMachine = await verifyMobileLicenseCode(code, 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF', { publicKeyHex: pubHex });
assert.strictEqual(wrongMachine.valid, false, 'كود جهاز آخر يجب أن يُرفض');

// المفتاح الإنتاجي لا يقبل الكود الموقَّع بالمفتاح التجريبي
const prod = await verifyMobileLicenseCode(code, machine);
assert.strictEqual(prod.valid, false, 'المفتاح الإنتاجي لا يقبل مفتاحاً تجريبياً');
// النداء الإنتاجي مسموح بوسيط تالت **بس** لو كان قرار التبنّي (adoptMachineId)
// — ممنوع يمرّر مفتاحاً بديلاً أو منتجاً بديلاً أو override تاني.
const here = path.dirname(fileURLToPath(import.meta.url));
const appSource = fs.readFileSync(path.join(here, '../../src/store/AppContext.tsx'), 'utf8');
const calls = [...appSource.matchAll(/verifyMobileLicenseCode\(([^)]*)\)/g)].map(m => m[1]);
assert.ok(calls.length > 0, 'لازم يكون فيه نداء إنتاجي واحد على الأقل');
for (const args of calls) {
  const parts = args.split(',').map(a => a.trim());
  assert.ok(parts.length === 2 || parts.length === 3, 'نداء إنتاجي بعدد وسائط غريب: ' + args);
  if (parts.length === 3) {
    assert.match(parts[2], /^\{\s*adoptMachineId\s*:[^}]*\}$/, 'الوسيط التالت لازم يكون قرار التبنّي بس: ' + args);
  }
}
console.log('PASS E02: كود موقَّع مقبول، معدَّل ومفتاح غريب مرفوضان، ولا نداء بالمفتاح البديل');
