/**
 * يفحص شجرة/أرشيف التسليم: أي نص شكله كود تفعيل (AGRI2.<payload>.<sig>) بيتحقق
 * منه بالمفتاح الإنتاجي. لو أي كود اتقبل، البناء يفشل — عشان الأرشيف مايحتويش
 * كود تفعيل صالح يتنقل مع النسخ.
 */
import fs from 'node:fs';
import path from 'node:path';

process.env.NODE_ENV = 'test';
let verifyMobileLicenseCode;
try {
  ({ verifyMobileLicenseCode } = await import('../src/lib/mobileLicense.ts'));
} catch (e) {
  // الشجرة المستخرجة من الأرشيف مافيهاش node_modules، فالمدقق مش متاح.
  // الخروج بكود 3 = «مش قادر أتحقق» — مش «لقيت كود صالح».
  console.log('SKIP: verifier unavailable (' + (e && e.message ? e.message.split('\n')[0] : 'import failed') + ')');
  process.exit(3);
}

const root = process.argv[2];
if (!root) { console.error('الاستخدام: node check-no-live-codes.mjs <dir>'); process.exit(2); }

const CODE_RE = /AGRI2\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(md|txt|json|ts|tsx|cjs|mjs|js|html)$/.test(e.name) && fs.statSync(p).size < 2_000_000) files.push(p);
  }
};
walk(root);

let candidates = 0, accepted = 0;
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  const found = text.match(CODE_RE) || [];
  for (const code of found) {
    candidates++;
    const res = await verifyMobileLicenseCode(code, 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF');
    if (res.valid) { accepted++; console.error('❌ كود صالح في ' + f); }
  }
}
console.log(`codes found: ${candidates}, accepted by production verifier: ${accepted}`);
process.exit(accepted === 0 ? 0 : 1);
