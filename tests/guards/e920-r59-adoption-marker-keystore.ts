/**
 * E920 (AGP-249) — ده الحارس بتاعي، اسمه e920 (الرقم e917 محجوز لحارس تاني).
 *
 * E917 (AGP-249): علامة التبنّي محمية بمفتاح Android Keystore — مش مفتاح محسوب في JS.
 *
 * العيب المقاس على r59d (v5): العلامة كانت موقّعة بمفتاح مشتق من هوية العتاد،
 * واللي بيشغّل كود جوه التطبيق (أو عارف بصمة الجهاز) يقدر يحسب نفس المفتاح
 * ويكتب علامة تزوّر إن الهوية اتبنّت على عتاده ⇒ الترخيص يفتح بصمت على جهاز تاني.
 *
 * القاعدة الجديدة: العلامة موقّعة بمفتاح جوه Keystore الجهاز، المفتاح **مش
 * بيتصدّر**، فالتحقق على جهاز تاني بيفشل. وعلى جهاز فيه Keystore، علامة HMAC
 * (الشكل القديم) بترفض كمان — عشان ما ينفعش downgrade.
 *
 * الجسر بيتحاكى هنا (مفيش Keystore في بيئة التست): كل جهاز له مفتاح، والتوقيع
 * بيتحقق بس على الجهاز اللي معاه نفس المفتاح.
 *
 * الحد الصادق: ده بيرفع الصعوبة، مش إغلاق تام (الإغلاق التام محتاج سيرفر).
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';
import { mintLicenseCode } from './lib/license-fixtures';

console.log('GUARD e920 · AGP-249 · ملف: e920-r59-adoption-marker-keystore.ts · بيقيس: تزوير علامة التبنّي على جهاز تاني');
process.env.NODE_ENV = 'test';
setupDom({});
const W = () => (globalThis as any);
const dev: any = await import('../../src/lib/mobileDeviceId');
const ml: any = await import('../../src/lib/mobileLicense');

const docFiles = new Map<string, string>();
dev.mobileDeviceIo.readFile = async (o: any) => {
  const v = docFiles.get(String(o.path));
  if (v == null) throw new Error('مش موجود');
  return { data: v };
};
dev.mobileDeviceIo.writeFile = async (o: any) => { docFiles.set(String(o.path), String(o.data)); return {}; };
if (ml.transferLedgerIo) {
  ml.transferLedgerIo.readFile = async () => docFiles.get('agri-plus-license-transfers.json') ?? null;
  ml.transferLedgerIo.writeFile = async (d: string) => { docFiles.set('agri-plus-license-transfers.json', d); };
}

// ── جسر Keystore مزيّف: كل جهاز عنده مفتاحه، والتوقيع بيتحقق على صاحبه بس ──
const ks: any = await import('../../src/lib/keystoreBridge').catch(() => null);
let currentKey = 'KEY-A';
const h = (s: string) => { let x = 0; for (const ch of s) x = (x * 31 + ch.charCodeAt(0)) | 0; return String(x >>> 0); };
if (ks?.keystoreIo) {
  ks.keystoreIo.isAvailable = async () => ({ available: true, level: 'tee' });
  ks.keystoreIo.sign = async (payload: string) => `${currentKey}:${h(payload + currentKey)}`;
  ks.keystoreIo.verify = async (payload: string, sig: string) => {
    const [k, v] = String(sig).split(':');
    return k === currentKey && v === h(payload + currentKey);
  };
}

const ADOPTION_FILE = 'agri-plus-device-adoption.json';
const ID_FILE = 'agri-plus-device-id.txt';

// ── جهاز العميل: تبنّى كوده بكود حقيقي ────────────────────────────────────
docFiles.clear();
W().localStorage.clear();
dev.mobileDeviceIo.getId = async () => ({ identifier: 'customer-phone' });
const customerId = await dev.getMobileDeviceId();
const code = await mintLicenseCode(customerId);
await dev.adoptMobileDeviceId(customerId);
const marker = docFiles.get(ADOPTION_FILE) || '';
assert.ok(marker, 'العلامة اتكتبت في المستندات');

// ── الحرامي: نفس مجلد المستندات على تليفونه (مفتاح تاني) ──────────────────
const stolen = new Map(docFiles);
docFiles.clear();
for (const [k, v] of stolen) docFiles.set(k, v);
W().localStorage.clear();
currentKey = 'KEY-B';                                   // مفتاح جهاز الحرامي
dev.mobileDeviceIo.getId = async () => ({ identifier: 'thief-phone' });
const thiefStoredId = await dev.getMobileDeviceId();

// ١) نسخ أعمى: العلامة زي ما هي ⇒ لازم تترفض
const silent1 = await ml.verifyMobileLicenseCode(code.code, thiefStoredId, {
  publicKeyHex: code.pubkeyHex, productId: code.productId
});
assert.strictEqual(silent1.valid, false, 'علامة منسوخة على جهاز تاني ما بتفتحش بصمت: ' + silent1.message);

// ٢) تزوير العلامة ببصمات جهاز الحرامي (مع إعادة حساب أي HMAC ممكن) ⇒ مرفوض
// الحرامي بيحسب الـHMAC بنفس طريقة v5 (مفتاح = hashOf(Device.getId) بتاعه)
const enc = new TextEncoder();
const sha = async (t: string) => Array.from(new Uint8Array(await W().crypto.subtle.digest('SHA-256', enc.encode(t))))
  .map((b: number) => b.toString(16).padStart(2, '0')).join('').substring(0, 32).toUpperCase();
const thiefHw = await sha('thief-phone');
const ck = await W().crypto.subtle.importKey('raw', enc.encode('adopt:' + thiefHw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const legacyPayload = customerId + ':' + thiefHw;
const sigBuf = await W().crypto.subtle.sign('HMAC', ck, enc.encode(legacyPayload));
const forgedMac = Array.from(new Uint8Array(sigBuf)).map((b: number) => b.toString(16).padStart(2, '0')).join('');
docFiles.set(ADOPTION_FILE, JSON.stringify({ v: 1, entries: [{ id: customerId, hwid: thiefHw }], mac: forgedMac }));
const silent2 = await ml.verifyMobileLicenseCode(code.code, thiefStoredId, {
  publicKeyHex: code.pubkeyHex, productId: code.productId
});
assert.strictEqual(silent2.valid, false, 'علامة HMAC مزوّرة (downgrade) ما بتفتحش بصمت: ' + silent2.message);

// ٣) الخط الأحمر: صاحب الجهاز نفسه بيفضل شغال بصمت
docFiles.clear();
for (const [k, v] of stolen) docFiles.set(k, v);
W().localStorage.clear();
currentKey = 'KEY-A';
dev.mobileDeviceIo.getId = async () => ({ identifier: 'customer-phone' });
const ownSilent = await ml.verifyMobileLicenseCode(code.code, customerId, {
  publicKeyHex: code.pubkeyHex, productId: code.productId
});
assert.strictEqual(ownSilent.valid, true, 'صاحب الترخيص على جهازه بيفتح بصمت: ' + ownSilent.message);

// ── ٤) شكل العلامة: موقّعة بمفتاح الجهاز (بعد ما القياس السلوكي فوق عدّى) ──
assert.ok(/"mode":"keystore"/.test(String(docFiles.get(ADOPTION_FILE) || '') || marker),
  'والعلامة موقّعة بمفتاح الجهاز (mode=keystore)');

console.log('PASS E920 (AGP-249 · ملف e920-r59-adoption-marker-keystore.ts): علامة التبنّي موقّعة بمفتاح Keystore ⇒ النسخ والتزوير (بما فيه downgrade لـHMAC) مرفوضين · وصاحب الجهاز بيفضل شغال بصمت');
