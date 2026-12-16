/**
 * E325 (R38b / E-01): بصمة الجهاز لازم تتضمن معرّف تثبيت — جهازين بنفس
 * (نظام + معمارية + معالج) ليهم بصمتين مختلفتين، ونفس التثبيت بيفضل بنفس
 * البصمة بعد إعادة التشغيل.
 * العيب على r38: البصمة = sha256(نظام|معمارية|معالج) بس ⇒ جهازين بنفس المعالج
 * طلعوا نفس البصمة بالحرف F573AE20492773E09CDC5CA52EC3688C.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

process.env.NODE_ENV = 'test';
const require = createRequire(import.meta.url);
const licenseMod = require('../../electron/license.cjs');

const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-install-a-'));
const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-install-b-'));

const a = licenseMod.resolveDeviceIdentity(dirA);
const b = licenseMod.resolveDeviceIdentity(dirB);
assert.match(a.id, /^[0-9A-F]{32}$/, 'بصمة التثبيت الأول بشكل صحيح');
assert.notStrictEqual(a.id, b.id, `تثبيتين بنفس المواصفات لازم بصمتين مختلفتين — الاتنين طلعوا ${a.id}`);

const aAgain = licenseMod.resolveDeviceIdentity(dirA);
assert.strictEqual(aAgain.id, a.id, 'نفس التثبيت بعد إعادة التشغيل بنفس البصمة');

const installId = licenseMod.readInstallId(dirA);
assert.ok(installId && /^[0-9A-F]{32}$/.test(installId), 'معرّف التثبيت محفوظ في مجلد الجهاز: ' + installId);
assert.strictEqual(licenseMod.stableFingerprint(dirA), a.id,
  'البصمة = دالة (installId + العتاد) — نفس الحساب اللي بيستخدمه البرنامج');
assert.notStrictEqual(
  licenseMod.fingerprintFrom('win32', 'x64', 'Intel Core i5', installId),
  licenseMod.fingerprintFrom('win32', 'x64', 'Intel Core i5', licenseMod.readInstallId(dirB)),
  'نفس العتاد بمعرّف تثبيت تاني ⇒ بصمة تانية'
);

fs.rmSync(path.join(dirA, licenseMod.INSTALL_ID_FILE), { force: true });
const reinstalled = licenseMod.resolveDeviceIdentity(dirA);
assert.notStrictEqual(reinstalled.id, a.id, 'تثبيت جديد من غير المعرّف القديم ⇒ بصمة جديدة');
console.log('PASS E325: بصمة الجهاز فيها معرّف تثبيت — جهازين مختلفين، ونفس التثبيت ثابت');
