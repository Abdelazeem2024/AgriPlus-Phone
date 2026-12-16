/**
 * E901 (AGP-098): معالج license-validate ماياخدش معرّف جهاز من الواجهة.
 * العيب على r52: `(_, code, machineId)` — اللي وصل للدالة كان «CLAIMED-FROM-RENDERER»
 * وبيتمرّر للتحقق مباشرة، ومعرّف الجهاز الحقيقي مااتسألش خالص.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

const main = read('electron/main.cjs');
const start = main.indexOf("ipcMain.handle('license-validate'");
assert.ok(start > 0, 'معالج license-validate موجود');
const block = main.slice(start, main.indexOf('});', start) + 3);
// نشيل التعليقات قبل الفحص عشان تعليق يشرح العيب ما يعدّيش كأنه كود
const code = block.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

assert.ok(/ipcMain\.handle\('license-validate',\s*\(_,\s*code\)\s*=>/.test(code),
  'المعالج بياخد الكود بس (مفيش وسيط معرّف من الواجهة). الموجود: ' + code.split('\n')[0].slice(0, 120));
assert.ok(!/machineId/.test(code), 'المعالج مايلمسش أي معرّف جاي من الواجهة');
assert.ok(!/\.\.\./.test(code.split('\n')[0]), 'مافيش rest args تسمح بتمرير معرّف');
assert.ok(/verifyLicenseForDevice\(code,\s*deviceDir\(\)\)/.test(code),
  'التحقق بيتم على هوية الجهاز المحلولة من مجلد البيانات (deviceDir)');
assert.ok(!/verifyLicenseCode\(/.test(code),
  'مفيش تحقق مباشر على معرّف جاي من برّه (verifyLicenseCode(code, machineId))');

// الواجهة نفسها ما بتبعتش معرّف — الطبقة التانية من نفس القاعدة
const preload = read('electron/preload.cjs');
const line = (preload.match(/licenseValidate:[^\n]*/) || [''])[0];
assert.ok(line, 'preload فيه licenseValidate');
assert.ok(!/machineId/.test(line), 'preload مابيبعتش معرّف جهاز مع الطلب. الموجود: ' + line);
assert.ok(/invoke\('license-validate',\s*code\)/.test(line), 'بيبعت الكود بس');

// المصدر الحقيقي للهوية: نفس الدالة اللي الترخيص بيتكتب ويُقرأ بيها
const license = read('electron/license.cjs');
assert.ok(/function verifyLicenseForDevice\(code, dir, verifyFn\)/.test(license),
  'verifyLicenseForDevice بتحل الهوية من dir — مش من وسيط برّه');
assert.ok(/resolveDeviceIdentity\(dir\)/.test(license), 'والهوية بتيجي من resolveDeviceIdentity');

console.log('PASS E901: license-validate بيقرا هوية الجهاز بنفسه من مجلد البيانات، ومفيش أي معرّف بيتقبل من الواجهة');
