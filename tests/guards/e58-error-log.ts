/**
 * E58: سجل أخطاء محلي وملف تشخيص يقدر العميل يبعته.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, makeData } from './lib/harness';

setupDom({});
const { logError, getErrorLog, buildDiagnostics } = await import('../../src/lib/errorLog');
logError('guard', new Error('خطأ تجريبي'));
const log = getErrorLog();
assert.strictEqual(log.length, 1, 'الخطأ لازم يتسجّل');
assert.ok(log[0].time && log[0].message.includes('خطأ تجريبي'), 'السجل لازم فيه وقت ورسالة');

const diag = JSON.parse(buildDiagnostics(makeData({ customers: [] }), { storageMode: 'localStorage' }));
const pkgVersion = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../package.json'), 'utf8')).version;
assert.strictEqual(diag.version, pkgVersion, 'رقم النسخة في ملف التشخيص لازم يطابق package.json');
assert.strictEqual(diag.errors.length, 1, 'ملف التشخيص لازم يحتوي الأخطاء');
assert.strictEqual(diag.counts.customers, 0, 'ملف التشخيص لازم يحتوي إحصاءات البيانات');

const here = path.dirname(fileURLToPath(import.meta.url));
const main = fs.readFileSync(path.join(here, '../../electron/main.cjs'), 'utf8');
assert.ok(main.includes('appendErrorLog') && main.includes("uncaughtException"), 'العملية الرئيسية لازم تسجّل أخطاءها في ملف');
console.log('PASS E58: سجل أخطاء وملف تشخيص وزر تصدير');
