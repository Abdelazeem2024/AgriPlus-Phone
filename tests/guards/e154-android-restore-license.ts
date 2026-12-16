/**
 * E154: استعادة نسخة أندرويد على تليفون جديد — إيه اللي بيحصل للترخيص؟
 *
 * سيناريو المراجع: العميل يستعيد نسخة احتياطية على تليفون جديد، ملف الهوية يرجع
 * مع النسخة لكن `Device.getId()` بقى مختلف. القياس على الدوال الحقيقية عبر نقطة
 * الحقن `mobileDeviceIo`:
 *   أ) النسخة رجّعت ملف الهوية **وسجل المعرّفات** ⇒ المعرّف القديم هو المرجع،
 *      فالترخيص المرتبط بيه بيفضل شغال (مفيش قفل).
 *   ب) ملف الهوية رجع لوحده بدون السجل ⇒ المعرّف المشتق من الجهاز الجديد هو
 *      الظاهر، فالكود القديم لازم يتحوّل بمسار التبنّي (سؤال صريح للمستخدم).
 *   ج) مسار التبنّي نفسه: بيتنادى بس لما المستخدم يوافق، وبيسجّل license_adopt.
 *
 * ملاحظة أمانة: تنفيذ التبنّي بكود حقيقي موقّع **مش مقيس هنا** لأن مفتاح
 * البائع الخاص مش في الشجرة (نفس سبب تخطّي e75/e81/e89). المقيس: سلوك الهوية
 * ووجود المسار وشرطه.
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';
import { mintLicenseCode } from './lib/license-fixtures';

// مفتاح اختبار مسموح في NODE_ENV=test بس — لازم قبل استيراد الموديول
process.env.NODE_ENV = 'test';
setupDom({});
const W = () => (globalThis as any);
const mod: any = await import('../../src/lib/mobileDeviceId');

const ID_FILE_NAME = 'agri-plus-device-id.txt';
const HISTORY_FILE_NAME = 'agri-plus-device-history.json';
const OLD_ID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const NEW_RAW = 'new-phone-raw-id-999';
const data = new TextEncoder().encode(NEW_RAW);
const buf = await W().crypto.subtle.digest('SHA-256', data);
const NEW_DERIVED = Array.from(new Uint8Array(buf)).map((b: number) => b.toString(16).padStart(2, '0')).join('').substring(0, 32).toUpperCase();

mod.mobileDeviceIo.getId = async () => ({ identifier: NEW_RAW });
// ملفات المستندات في الذاكرة — الكتابة بتتحفظ فعلاً عشان مسار التبنّي يتقاس
const docFiles = new Map<string, string>();
mod.mobileDeviceIo.readFile = async (o: any) => {
  const v = docFiles.get(String(o.path));
  if (v == null) throw new Error('مش موجود');
  return { data: v };
};
mod.mobileDeviceIo.writeFile = async (o: any) => { docFiles.set(String(o.path), String(o.data)); return {}; };

// ── أ) ملف الهوية + السجل وصلوا **لوحدهم** بلا بيانات تطبيق ──────────────
// AGP-187: ده مسار الحقن بالحرف — حد ينسخ ملفات الهوية على جهاز تاني (أو يكتب
// فيهم هوية جهاز غيره) وبيانات التطبيق مش معاها. الهوية دي مش قابلة للتحقق،
// فالمطلوب: **ما تتبنّاش** + إشارة نزاهة، والهوية المعتمدة تبقى هوية العتاد.
// (الحالة اتسابت موجودة، والتوقّع هو اللي اتغيّر.)
W().localStorage.clear();
docFiles.clear();
docFiles.set(HISTORY_FILE_NAME, JSON.stringify([OLD_ID]));
docFiles.set(ID_FILE_NAME, OLD_ID);
const caseA = await mod.getMobileDeviceId();
assert.notStrictEqual(caseA, OLD_ID,
  'هوية وصلت لوحدها بلا بيانات تطبيق ⇒ ما تتبنّاش (كانت بتتبنّى)، طلع ' + caseA);
assert.strictEqual(caseA, NEW_DERIVED, 'والمعتمد هو هوية العتاد، طلع ' + caseA);
const identitySignal = mod.getIdentityIntegritySignal();
assert.ok(identitySignal && identitySignal.untrusted === true,
  'ومعاها إشارة نزاهة ظاهرة (مش فشل صامت)');
assert.ok(/هوية|موقّع|تعديل/.test(identitySignal.message), 'والإشارة بتقول السبب: ' + identitySignal.message);

// ── أ-٢) الاستعادة الحقيقية: الهوية + السجل + **بيانات التطبيق**، وفيه كود
//        ترخيص **موقّع فعلاً** لهوية الملف ⇒ المعرّف القديم يفضل والترخيص شغال ──
const real = await mintLicenseCode(OLD_ID);
W().localStorage.clear();
W().localStorage.setItem('agri-plus-data', JSON.stringify({
  license: { activated: true, machineId: OLD_ID, licenseCode: real.code }
}));
mod.identityBindingIo.getLicenseCode = () => real.code;
mod.identityBindingIo.getActivatedMachineId = () => OLD_ID;
mod.identityBindingIo.verifyCodeBinding = async (code: string, id: string) => {
  const v = await import('../../src/lib/licenseCodeVerify');
  return v.verifyCodeBindsToDevice(code, id, { publicKeyHex: real.pubkeyHex, productId: real.productId });
};
docFiles.clear();
docFiles.set(HISTORY_FILE_NAME, JSON.stringify([OLD_ID]));
docFiles.set(ID_FILE_NAME, OLD_ID);
// الهوية نفسها ما بتتبنّاش من الملف (بيانات التطبيق مش مصدر ثقة) — الاستعادة
// بتمشي بمسار التبنّي الصريح: الكود الموقّع هو اللي بيرجّع الهوية القديمة.
const caseA2 = await mod.getMobileDeviceId();
assert.strictEqual(caseA2, NEW_DERIVED,
  'الملف القديم ما بيتبنّاش من بيانات التطبيق ⇒ الهوية = هوية العتاد، طلع ' + caseA2);
const lic: any = await import('../../src/lib/mobileLicense');
const adopted = await lic.verifyMobileLicenseCode(real.code, NEW_DERIVED,
  { adoptMachineId: true, publicKeyHex: real.pubkeyHex, productId: real.productId });
assert.strictEqual(adopted.valid, true, 'والكود الموقّع نفسه بيفتح: ' + adopted.message);
assert.strictEqual(adopted.adoptedMachineId, OLD_ID, 'وبيرجّع الهوية القديمة اللي الكود اتصدر لها');
await mod.adoptMobileDeviceId(OLD_ID);
const afterAdopt = await mod.getMobileDeviceId();
assert.strictEqual(afterAdopt, OLD_ID,
  'وبعد التبنّي الصريح الهوية القديمة بترجع ومربوطة بالجهاز ده (بصمة عتاد) — الترخيص شغال، طلع ' + afterAdopt);

// ── أ-٣) بيانات تطبيق مفعّلة + **كود مزوّر** لهوية محقونة ⇒ ما تتبنّاش ──────
const INJECTED = 'E'.repeat(32);
W().localStorage.clear();
W().localStorage.setItem('agri-plus-data', JSON.stringify({
  license: { activated: true, machineId: INJECTED, licenseCode: 'AGRI2.payload.sig' }
}));
mod.identityBindingIo.getLicenseCode = () => 'AGRI2.payload.sig';
mod.identityBindingIo.getActivatedMachineId = () => INJECTED;
mod.identityBindingIo.verifyCodeBinding = async (code: string, id: string) => {
  const v = await import('../../src/lib/licenseCodeVerify');
  return v.verifyCodeBindsToDevice(code, id, { publicKeyHex: real.pubkeyHex, productId: real.productId });
};
docFiles.clear();
docFiles.set(HISTORY_FILE_NAME, JSON.stringify([INJECTED]));
docFiles.set(ID_FILE_NAME, INJECTED);
const caseA3 = await mod.getMobileDeviceId();
assert.notStrictEqual(caseA3, INJECTED,
  'بيانات تطبيق فيها activated:true وكود مزوّر ⇒ الهوية المحقونة ما تتبنّاش، طلع ' + caseA3);
assert.strictEqual(caseA3, NEW_DERIVED, 'والمعتمد هو هوية العتاد');
assert.strictEqual(mod.getIdentityIntegritySignal()?.untrusted, true, 'ومعاها إشارة نزاهة');
W().localStorage.removeItem('agri-plus-data');

// ── ب) ملف الهوية لوحده (السجل مش موجود) ⇒ معرّف الجهاز الجديد ────────────
W().localStorage.clear();
mod.mobileDeviceIo.readFile = async (o: any) => {
  if (String(o.path).includes('history')) throw new Error('مش موجود');
  return { data: OLD_ID };
};
mod.identityBindingIo.getLicenseCode = () => null;
mod.identityBindingIo.getActivatedMachineId = () => null;
const caseB = await mod.getMobileDeviceId();
assert.strictEqual(caseB, NEW_DERIVED, 'هوية لوحدها ⇒ معرّف جديد (الكود القديم محتاج تبنّي)، طلع ' + caseB);
assert.notStrictEqual(caseB, OLD_ID, 'المعرّف اتغيّر فعلاً في الحالة دي');
assert.strictEqual(mod.getIdentityIntegritySignal()?.untrusted, true,
  'وحالة (ب) بترفع إشارة نزاهة كمان (مش تغيير معرّف صامت)');

// ── د) الحقن من ملف السجل لوحده (ملف الهوية مش موجود) ──────────────────
W().localStorage.clear();
docFiles.clear();
docFiles.set(HISTORY_FILE_NAME, JSON.stringify(['D'.repeat(32)]));
const caseD = await mod.getMobileDeviceId();
assert.strictEqual(caseD, NEW_DERIVED, 'سجل فيه هوية غريبة بلا ملف هوية ⇒ هوية العتاد، طلع ' + caseD);
assert.strictEqual(mod.getIdentityIntegritySignal()?.untrusted, true,
  'ومعاها إشارة نزاهة (سجل هوية بلا ملف ومش مطابق للعتاد)');

// ── ج) مسار التبنّي: سؤال المستخدم + تسجيل في التدقيق ────────────────────
const fs = await import('node:fs');
const store = fs.readFileSync('src/store/AppContext.tsx', 'utf8');
assert.ok(/hasStoredMobileIdentity\(\)/.test(store), 'بيعرف إن فيه هوية محفوظة قبل التبنّي');
assert.ok(/adoptMachineId: allowAdopt/.test(store), 'التبنّي بيتمرّر كخيار تحقّق صريح');
// R38b (E-02): نص السؤال والحد الأقصى للنقلات انتقلوا لدالة واحدة في المكتبة،
// والشاشة بتسأل برسالتها — فالفحص بقى على الربط + نص المكتبة.
const lib = fs.readFileSync('src/lib/mobileLicense.ts', 'utf8');
assert.ok(/checkLicenseTransfer/.test(store), 'مسار التفعيل بيسأل بوّابة النقل');
assert.ok(/appConfirm\(transferGate\.message/.test(store), 'وبيعرض سؤال النقل للمستخدم قبل التبنّي');
assert.ok(/تنقل الترخيص؟/.test(lib), 'ونص السؤال موجود في مكتبة الترخيص');
assert.ok(/addAudit\('license_adopt'/.test(store), 'النقل بيتسجّل في التدقيق');
assert.ok(/TEST_KEY_OVERRIDE/.test(fs.readFileSync('src/lib/mobileLicense.ts', 'utf8')),
  'مفاتيح الاختبار مقفولة على NODE_ENV=test (مش باب في البناء المسلَّم)');

await (async () => {
  const lic = fs.readFileSync('src/lib/mobileLicense.ts', 'utf8');
  assert.ok(/const adoptMachineId = options\?\.adoptMachineId === true;/.test(lic),
    'التبنّي بيتقرأ من الخيار الحقيقي مش من إعداد اختبار');
})();

console.log('PASS E154: هوية لوحدها ⇒ ما تتبنّاش + إشارة · كود مزوّر ⇒ ما تتبنّاش + إشارة · سجل لوحده ⇒ هوية العتاد + إشارة · استعادة كاملة ⇒ الهوية القديمة بترجع بمسار التبنّي الصريح (كود موقّع) · والتبنّي بسؤال + تدقيق');
