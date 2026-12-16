/**
 * بوابة المفتاح البديل: في بناء الإنتاج (NODE_ENV=production) أي نداء
 * بثلاثة وسائط لازم يترفض، حتى لو كان المفتاح الممرَّر يطابق التوقيع.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';

process.env.NODE_ENV = 'production';
const { verifyMobileLicenseCode } = await import('../../src/lib/mobileLicense');

const machine = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const der = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
const pubHex = der.subarray(der.length - 32).toString('hex');
const payload = ['PROD-002', machine, 'PERM', 'PERM', '20261212', '0', '20261212'].join('|');
const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey);
const code = `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;

const res = await verifyMobileLicenseCode(code, machine, { publicKeyHex: pubHex, productId: 'PROD-002' });
assert.strictEqual(res.valid, false, 'المفتاح البديل يجب أن يُرفض في بناء الإنتاج');
console.log('PASS E02: المفتاح البديل مقفول في الإنتاج (', res.message, ')');
