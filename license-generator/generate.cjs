#!/usr/bin/env node
/**
 * توليد كود تفعيل موقَّع رقمياً (Ed25519) لعميل معيّن — يُشغَّل على جهاز البائع فقط.
 * يحتاج المفتاح الخاص (لا يوجد في هذا الملف أي سر مُضمَّن).
 *
 * B3/M-054/M-055/M-058: الأداة دي كانت بتوقّع وتتحقق بمفتاح سطح المكتب
 * والدليل بيقول PROD-006، بينما تطبيق الهاتف بيقبل PROD-002 بمفتاح
 * الهاتف المعتمد بس — فأي كود هاتف منها كان بيترفض. دلوقتي:
 *   - الهدف الافتراضي = الهاتف: منتج PROD-002، والتحقق الذاتي بمفتاح
 *     الهاتف المضمَّن في src/lib/treeProducts.ts (مصدر الحقيقة)،
 *     وبصمة المفتاح بتتطبع قبل التسليم.
 *   - --target pc صريح لكود الحاسوب: نفس PROD-002 لكن بمفتاح الحاسوب
 *     في electron/license.cjs. المفاتيح مش بتتوحّد أبداً.
 *   - أي --product غير PROD-002 بيترفض صراحة (PROD-006 القديم مات).
 *   - الأنواع: PERM | YEAR [سنوات] | DAYS<n> أو DAYS <n> (١..٣٦٥٠،
 *     المدة من أول تفعيل على الجهاز — نفس صيغة المولّد القانوني).
 * المولّد القانوني للبيع هو AgriPlus Activator عند المالك؛ الأداة دي
 * مساعدة من الريبو ولازم تطابقه، مش العكس.
 *
 * الاستخدام:
 *   node generate.cjs <machineId> [PERM|YEAR|DAYS7] [عدد] [keyLabel]
 *                     [--target phone|pc] [--key-dir <dir>] [--product PROD-002]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const licenseMod = require('../electron/license.cjs');

const PRODUCT_ID = 'PROD-002';

function phonePublicKeyHex() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'treeProducts.ts'), 'utf8');
  const m = src.match(/productId:\s*'PROD-002',\s*publicKeyHex:\s*'([0-9a-f]{64})'/i);
  if (!m) throw new Error('مش لاقي مفتاح الهاتف PROD-002 في src/lib/treeProducts.ts');
  return m[1].toLowerCase();
}
function pcPublicKeyHex() {
  const der = crypto.createPublicKey(licenseMod.PUBLIC_KEY_PEM)
    .export({ type: 'spki', format: 'der' });
  return Buffer.from(der).subarray(-32).toString('hex');
}
function publicKeyObjectFromHex(hex) {
  return crypto.createPublicKey({
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(hex, 'hex')]),
    format: 'der', type: 'spki'
  });
}
const fingerprint = (hex) => hex.slice(0, 12) + '…' + hex.slice(-8);

const rawArgs = process.argv.slice(2);
const flag = (name) => {
  const withEq = rawArgs.find(a => a.startsWith(`--${name}=`));
  if (withEq) return withEq.split('=').slice(1).join('=');
  const idx = rawArgs.indexOf(`--${name}`);
  return idx >= 0 ? rawArgs[idx + 1] : undefined;
};
const positional = rawArgs.filter((a, i) => !a.startsWith('--')
  && !['--key-dir', '--product', '--target'].includes(rawArgs[i - 1]));
const [machineIdArg, typeArg, countArg, keyLabelArg] = positional;
const keyDirArg = flag('key-dir');
const productArg = flag('product');
const target = String(flag('target') || 'phone').toLowerCase();

if (!machineIdArg) {
  console.log('الاستخدام: node generate.cjs <machineId> [PERM|YEAR|DAYS7] [عدد] [keyLabel] [--target phone|pc] [--key-dir <dir>]');
  process.exit(1);
}
if (target !== 'phone' && target !== 'pc') {
  console.error('❌ --target لازم phone أو pc (الافتراضي phone).');
  process.exit(1);
}
if (productArg && productArg.toUpperCase() !== PRODUCT_ID) {
  console.error(`❌ المنتج لازم ${PRODUCT_ID} للهاتف والحاسوب معاً (المفتاح هو الفاصل). «${productArg}» مرفوض — أكواده مش هتتقبل.`);
  process.exit(1);
}

const machineId = machineIdArg.trim().toUpperCase();
const rawType = (typeArg || 'PERM').toUpperCase();
const keyLabel = keyLabelArg || 'default';

let type = rawType;
let expiry = 'PERM';
let count = Number(countArg || 1);
const daysMatch = /^DAYS(\d{1,4})$/.exec(rawType);
if (daysMatch) {
  count = Number(daysMatch[1]);
  type = `DAYS${count}`;
} else if (rawType === 'DAYS') {
  type = `DAYS${count}`;
}
if (type.startsWith('DAYS')) {
  if (!Number.isInteger(count) || count < 1 || count > 3650) {
    console.error('❌ مدة DAYS لازم عدد أيام صحيح من 1 إلى 3650 (مثال: DAYS7).');
    process.exit(1);
  }
  type = `DAYS${count}`;
  expiry = String(count);
} else if (type === 'YEAR') {
  if (!Number.isInteger(count) || count < 1 || count > 50) {
    console.error('❌ عدد سنوات YEAR لازم عدد صحيح من 1 إلى 50.');
    process.exit(1);
  }
  const d = new Date();
  d.setFullYear(d.getFullYear() + count);
  expiry = d.toISOString().slice(0, 10).replace(/-/g, '');
} else if (type !== 'PERM') {
  console.error('❌ النوع يجب أن يكون PERM أو YEAR أو DAYS<n> (مثال DAYS7)');
  process.exit(1);
}

if (!/^[0-9A-F]{32}$/.test(machineId)) {
  console.error('❌ بصمة الجهاز غير صحيحة — يجب أن تكون 32 حرفاً/رقماً (انسخها كاملة من شاشة الإعدادات لدى العميل).');
  process.exit(1);
}

const keyDir = keyDirArg ? path.resolve(keyDirArg) : path.join(__dirname, 'keys', keyLabel);
const privateKeyPath = path.join(keyDir, 'private-key.pem');
if (!fs.existsSync(privateKeyPath)) {
  console.error(`❌ لا يوجد مفتاح خاص في "${keyDir}". الأداة لا تولّد مفاتيح: مرّر --key-dir لمجلد فيه private-key.pem الخاص بـ${target === 'phone' ? 'الهاتف' : 'الحاسوب'}.`);
  process.exit(1);
}
const privateKeyPem = fs.readFileSync(privateKeyPath, 'utf8');

// B3/M-054: المفتاح الخاص لازم يكون زوج المفتاح العام اللي البرنامج
// المستهدف شايله فعلاً — قبل أي توليد أو طباعة كود أو كتابة سجل.
const expectedHex = target === 'phone' ? phonePublicKeyHex() : pcPublicKeyHex();
let derivedHex = '';
try {
  derivedHex = Buffer.from(
    crypto.createPublicKey(privateKeyPem).export({ type: 'spki', format: 'der' })
  ).subarray(-32).toString('hex');
} catch {
  console.error('❌ المفتاح الخاص في المجلد مش مقروء كـEd25519 PEM.');
  process.exit(1);
}
if (derivedHex !== expectedHex) {
  console.error(`❌ مفتاح المجلد مش مفتاح ${target === 'phone' ? 'الهاتف' : 'الحاسوب'} — الكود كان هيترفض في البرنامج، فما اتولّدش.`);
  console.error(`   بصمة مفتاح المجلد : ${fingerprint(derivedHex)}`);
  console.error(`   بصمة مفتاح البرنامج: ${fingerprint(expectedHex)}`);
  console.error('   راجع --target ومجلد المفاتيح (مفاتيح الهاتف والحاسوب منفصلة ومش بتتوحّد).');
  process.exit(1);
}

const issuedDir = process.env.AGRI_ISSUED_DIR
  ? path.resolve(process.env.AGRI_ISSUED_DIR)
  : path.join(__dirname, 'issued');
fs.mkdirSync(issuedDir, { recursive: true });
const issuedFile = path.join(issuedDir, `${target}-${PRODUCT_ID}.json`);
let registry = {};
if (fs.existsSync(issuedFile)) {
  try { registry = JSON.parse(fs.readFileSync(issuedFile, 'utf8')); } catch { registry = {}; }
}

const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
let record = registry[machineId];
if (record && record.type === type) {
  record.reissueCount = (record.reissueCount || 0) + 1;
} else {
  record = { firstActivation: today, reissueCount: 0, type };
}
record.lastIssuedAt = today;
registry[machineId] = record;

const payloadStr = licenseMod.encodePayload({
  productId: PRODUCT_ID,
  machineId,
  type,
  expiry,
  firstActivation: record.firstActivation,
  reissueCount: record.reissueCount,
  issuedAt: today
});

const signature = crypto.sign(null, Buffer.from(payloadStr, 'utf8'), privateKeyPem);
const code = `${licenseMod.CODE_PREFIX}.${Buffer.from(payloadStr, 'utf8').toString('base64url')}.${signature.toString('base64url')}`;

const selfOk = (() => {
  try {
    return crypto.verify(null, Buffer.from(payloadStr, 'utf8'),
      publicKeyObjectFromHex(expectedHex), signature)
      && payloadStr.split('|')[0] === PRODUCT_ID
      && payloadStr.split('|')[1] === machineId
      && payloadStr.split('|')[2] === type;
  } catch { return false; }
})();
if (!selfOk) {
  console.error('\n⚠️  تحذير: الكود المولَّد لم يجتز التحقق الذاتي! لا تُسلّمه للعميل.');
  process.exit(1);
}

fs.writeFileSync(issuedFile, JSON.stringify(registry, null, 2), 'utf8');

console.log('\n✅ كود التفعيل:\n');
console.log(code);
console.log('\n── تفاصيل ─────────────────────────────');
console.log('الهدف           :', target === 'phone' ? 'الهاتف' : 'الحاسوب');
console.log('المنتج          :', PRODUCT_ID);
console.log('بصمة المفتاح    :', fingerprint(expectedHex));
console.log('الجهاز          :', machineId);
console.log('النوع           :', type === 'PERM' ? 'دائم'
  : type === 'YEAR' ? `سنوي (${count} سنة)` : `${count} يوم من أول تفعيل`);
if (type === 'YEAR') console.log('ينتهي في        :', expiry.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'));
console.log('أول تفعيل       :', record.firstActivation.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'));
console.log('مرات إعادة الإصدار:', record.reissueCount);
console.log('────────────────────────────────────────');
console.log('✔ تم التحقق الذاتي من الكود بمفتاح البرنامج المستهدف — جاهز للإرسال للعميل.');
