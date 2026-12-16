/**
 * E41: جسر الرسائل محصور — مسارات مسموحة بس (مع مسارات حوار المستخدم)،
 * روابط https فقط، ونوافذ داخلية فقط.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const security = require('../../electron/security.cjs');
const here = path.dirname(fileURLToPath(import.meta.url));
const mainSrc = fs.readFileSync(path.join(here, '../../electron/main.cjs'), 'utf8');

const roots = ['/home/u/.config/agri', '/home/u/Documents'];

// 1) المسارات: بره المجلدات مرفوض، وجواها مسموح
assert.strictEqual(security.isAllowedPath('/etc/passwd', roots, new Set()), false, 'ملف نظام بره المجلدات مرفوض');
assert.strictEqual(security.isAllowedPath('/home/u/.config/agri/db.sqlite', roots, new Set()), true, 'قاعدة البيانات مسموحة');
assert.strictEqual(security.isAllowedPath('/home/u/Documents/backup.json', roots, new Set()), true, 'مستندات مسموحة');
assert.strictEqual(security.isAllowedPath('/home/u/.config/agri/../../etc/passwd', roots, new Set()), false, 'الخروج بالمسارات النسبية مرفوض');
assert.strictEqual(security.isAllowedPath('/home/u/.config/agri-evil/x', roots, new Set()), false, 'مجلد بادئته قريبة مش مسموح');
assert.strictEqual(security.isAllowedPath('/home/u/Desktop/statement.pdf', roots, new Set(['/home/u/Desktop/statement.pdf'])), true, 'مسار اختاره المستخدم من الحوار مسموح');
assert.strictEqual(security.isAllowedPath('', roots, new Set()), false, 'مسار فاضي مرفوض');

// 2) الروابط الخارجية: https فقط
assert.strictEqual(security.isAllowedExternalUrl('https://agri.example.com/x'), true, 'https مسموح');
for (const bad of ['http://agri.example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'ms-msdt:x', 'not a url']) {
  assert.strictEqual(security.isAllowedExternalUrl(bad), false, 'بروتوكول مرفوض: ' + bad);
}

// 3) النوافذ: داخلية فقط
assert.strictEqual(security.isAllowedWindowUrl('file:///app/dist/report.html', ['http://localhost:5173']), true, 'صفحة داخلية مسموحة');
assert.strictEqual(security.isAllowedWindowUrl('http://localhost:5173/report', ['http://localhost:5173']), true, 'dev server مسموح');
assert.strictEqual(security.isAllowedWindowUrl('https://evil.example.com', ['http://localhost:5173']), false, 'رابط خارجي مرفوض');

// 4) الربط الفعلي في main.cjs (مش القواعد بس)
assert.ok(/ipcMain\.handle\('write-file'[\s\S]{0,400}isAllowedPath/.test(mainSrc), 'write-file بيستخدم فحص المسار');
assert.ok(/ipcMain\.handle\('read-file'[\s\S]{0,400}isAllowedPath/.test(mainSrc), 'read-file بيستخدم فحص المسار');
assert.ok(/ipcMain\.handle\('open-external'[\s\S]{0,300}isAllowedExternalUrl/.test(mainSrc), 'open-external بيفحص البروتوكول');
assert.ok(/setWindowOpenHandler[\s\S]{0,400}isAllowedWindowUrl/.test(mainSrc), 'النوافذ بتمر على القائمة');
assert.ok(/grantedPaths\.add/.test(mainSrc), 'مسارات حوار المستخدم بتتسجل');
console.log('PASS E41: الجسر محصور في مسارات وروابط ونوافذ معروفة');
