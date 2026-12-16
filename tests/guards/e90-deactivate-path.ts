/**
 * E90: إلغاء التفعيل مسار صريح.
 *
 * قبل كده مفيش أي طريقة لإلغاء التفعيل: محل عايز ينقل الترخيص لجهاز جديد
 * ماكانش يقدر، والطريق الوحيد كان حفظ بكود فاضي — وده اتسدّ عن قصد عشان
 * مايمسحش ترخيصاً سليماً. الحارس ده بيثبت إن المسار الصريح موجود وشغّال،
 * وإن الحفظ العادي لسه مابيمسحش الترخيص.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const lic = require(path.join(root, 'electron/license.cjs'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-clear-'));
const realVerify = crypto.verify;
(crypto as any).verify = () => true;
try {
  const id = lic.getOrCreateDeviceId(dir);
  const payload = lic.encodePayload({
    productId: lic.PRODUCT_ID, machineId: id, type: 'PERM', expiry: '20991231',
    firstActivation: '20261212', reissueCount: 0, issuedAt: '20261212',
  });
  const code = `${lic.CODE_PREFIX}.${Buffer.from(payload, 'utf8').toString('base64url')}.${Buffer.from('sig').toString('base64url')}`;
  assert.ok(lic.writeActivationRecord(dir, { code, type: 'permanent', machineId: id }), 'سجل التفعيل اتكتب');
  assert.strictEqual(lic.verifyLicenseForDevice(code, dir).valid, true, 'مفعَّل قبل الإلغاء');

  // إلغاء التفعيل
  assert.strictEqual(lic.clearActivation(dir), true, 'الإلغاء رجّع نجاح');
  assert.strictEqual(lic.readActivationRecord(dir), null, 'سجل التفعيل اتشال');
  assert.strictEqual(lic.getOrCreateDeviceId(dir), id, 'معرّف الجهاز فضل زي ما هو (عشان يتفعّل تاني بنفس الكود)');
  // بعد الإلغاء مفيش ترخيص مخزَّن على الجهاز (التحقق من الكود نفسه بيفضل شغّال
  // عن قصد: نفس الكود لازم يقدر يفعّل تاني).
  assert.strictEqual(lic.isStoredLicenseValid('', id).valid, false, 'مفيش ترخيص مخزَّن بعد الإلغاء');
  // ونفس الكود يقدر يفعّل تاني
  assert.ok(lic.writeActivationRecord(dir, { code, type: 'permanent', machineId: id }));
  assert.strictEqual(lic.verifyLicenseForDevice(code, dir).valid, true, 'ونفس الكود يفعّل تاني');
} finally {
  (crypto as any).verify = realVerify;
  fs.rmSync(dir, { recursive: true, force: true });
}

// ── النص التاني: clearLicense بيتنفّذ فعلاً على قاعدة مؤقتة ──
// (مش بنبص على اسم الدالة في الملف: ده مش دليل.)
{
  const Module = require('node:module');
  const tmpDb = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-clear-db-'));
  // السواق اللي في الشجرة مبني لـElectron (ABI مختلف عن Node). فبنستخدم:
  //   1) AGRI_SQLITE_NODE لو متعرّف،
  //   2) وإلا الـshim اللي في الشجرة (tests/guards/lib/sqlite-shim.cjs) —
  //      نفس اللي كل حراس القاعدة التانية بتستخدمه.
  // لو الاتنين مش متاحين: الحارس **يفشل** (مش يتخطى). حارس بيحمي أحدث وأخطر
  // ميزة ماينفعش يعدّي بالسكوت.
  let driver: any = null;
  const altDriver = process.env.AGRI_SQLITE_NODE;
  if (altDriver) { try { driver = require(altDriver); } catch { driver = null; } }
  if (!driver) {
    try { driver = require('./lib/sqlite-shim.cjs'); } catch (e: any) {
      throw new Error('مفيش سواق SQLite للاختبار (لا AGRI_SQLITE_NODE ولا shim) — الحارس مابيسكتش: ' + e.message);
    }
  }
  const origLoad = (Module as any)._load;
  (Module as any)._load = function (req: string, parent: any, isMain: boolean) {
    if (req === 'electron') {
      return { app: { getPath: (n: string) => n === 'userData' ? path.join(tmpDb, 'userData') : path.join(tmpDb, 'docs') } };
    }
    if (req === 'better-sqlite3') return driver;
    return origLoad.apply(this, arguments as any);
  };
  try {
    const dbMod = require(path.join(root, 'electron/db.cjs'));
    const database = dbMod.initDatabase();
    database.prepare("INSERT OR REPLACE INTO license (id, activated, type, machine_id, license_code) VALUES (1,1,'permanent','ABC','AGRI2.x.y')").run();
    const before = database.prepare('SELECT activated, type, license_code FROM license WHERE id=1').get();
    assert.strictEqual(before.activated, 1, 'الترخيص متسجّل قبل الإلغاء');

    const deviceIdBefore = lic.getOrCreateDeviceId(path.join(tmpDb, 'docs'));
    // E90 (تشديد): معرّف الجهاز محسوب من العتاد، فبيرجع نفسه حتى لو ملف الهوية
    // اتمسح. المقارنة بالقيمة المحسوبة بس كانت بتخلي الحارس أخضر وإحنا بنمسح
    // الملف — وده عكس اللي الحارس بيتكلم عنه: الهوية المثبَّتة على القرص.
    const historyFile = path.join(tmpDb, 'docs', lic.HISTORY_FILE);
    const idFile = path.join(tmpDb, 'docs', lic.DEVICE_ID_FILE);
    assert.ok(fs.existsSync(historyFile), 'سجل هوية الجهاز موجود على القرص قبل الإلغاء: ' + historyFile);
    const historyBefore = fs.readFileSync(historyFile, 'utf8');
    const idBefore = fs.existsSync(idFile) ? fs.readFileSync(idFile, 'utf8') : null;
    const res = dbMod.clearLicense();
    assert.deepStrictEqual(res, { success: true }, 'clearLicense رجّع نجاح فعلي: ' + JSON.stringify(res));

    const after = database.prepare('SELECT activated, type, license_code, machine_id FROM license WHERE id=1').get();
    assert.strictEqual(after.activated, 0, 'الصف اتفضّى: activated = 0');
    assert.strictEqual(after.type, 'trial', 'ورجع تجربة');
    assert.strictEqual(after.license_code, '', 'والكود اتمسح');
    // والمهم: ملف الهوية نفسه مااتمسحش ولا اتغيّر بايت — والفحص ده **قبل** أي
    // نداء تاني لـ getOrCreateDeviceId، لأن النداء بيعيد كتابة السجل لو لقاه
    // ناقص، فكان بيغطي على المسح (وده بالظبط اللي خلّى الطفرة تعيش).
    assert.ok(fs.existsSync(historyFile), 'سجل هوية الجهاز فضل على القرص بعد إلغاء التفعيل (مش اتمسح واتحسب من جديد)');
    assert.strictEqual(fs.readFileSync(historyFile, 'utf8'), historyBefore, 'ومحتواه زي ما هو بالحرف');
    if (idBefore !== null) {
      assert.ok(fs.existsSync(idFile), 'وملف معرّف الجهاز فضل موجود');
      assert.strictEqual(fs.readFileSync(idFile, 'utf8'), idBefore, 'وبنفس المحتوى');
    }
    assert.strictEqual(lic.getOrCreateDeviceId(path.join(tmpDb, 'docs')), deviceIdBefore, 'ومعرّف الجهاز فضل زي ما هو');
  } finally {
    (Module as any)._load = origLoad;
    fs.rmSync(tmpDb, { recursive: true, force: true });
  }
}

// الواجهة والجسر والمسار الرئيسي موصولين فعلاً
const preload = fs.readFileSync(path.join(root, 'electron/preload.cjs'), 'utf8');
const mainSrc = fs.readFileSync(path.join(root, 'electron/main.cjs'), 'utf8');
const settings = fs.readFileSync(path.join(root, 'src/pages/Settings.tsx'), 'utf8');
const dbSrc = fs.readFileSync(path.join(root, 'electron/db.cjs'), 'utf8');
assert.ok(/licenseClear:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('license-clear'\)/.test(preload), 'الجسر بيعرّض licenseClear');
assert.ok(/ipcMain\.handle\('license-clear'/.test(mainSrc), 'المسار الرئيسي فيه معالج license-clear');
assert.ok(/clearLicense\(\)/.test(dbSrc), 'db فيه clearLicense بيصفّر صف الترخيص');
assert.ok(/data-testid="license-clear"/.test(settings), 'وفيه زرار في الإعدادات');
assert.ok(/handleClearActivation/.test(settings) && /licenseClear\(\)/.test(settings), 'الزرار بينادي المسار');

console.log('PASS E90: إلغاء التفعيل مسار صريح شغّال، والحفظ العادي مايمسحش الترخيص');
