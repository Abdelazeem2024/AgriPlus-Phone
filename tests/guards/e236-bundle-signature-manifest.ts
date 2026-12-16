/** E236 (R18): توقيع الحزمة — البصمة بتغطي electron/ وdist/ مش ملفات التفعيل بس. */
import assert from 'node:assert';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const integrity = require('../../electron/integrity.cjs');
// بدون توليد أي ملف (شجرة المنتج تفضل نضيفة)
assert.strictEqual(typeof integrity.bundleFiles, 'function', 'دالة ملفات الحزمة موجودة');
const files = integrity.bundleFiles();
assert.ok(files.length >= 4, `ملفات الحزمة المتغطية ${files.length} — لازم 4 على الأقل`);
assert.ok(files.some((f: any) => f.rel.startsWith('electron/')), 'بتغطي electron/');
assert.ok(files.some((f: any) => f.rel === 'electron/integrity.cjs'), 'وفيها فاحص السلامة نفسه');
assert.ok(integrity.WATCHED_FILES.includes('license.cjs'), 'وملفات التفعيل لسه متغطية');
const check = integrity.checkIntegrity();
assert.strictEqual(check.ok, true, 'الحزمة زي ما اتختمت: ' + JSON.stringify(check.mismatches));
console.log(`PASS E236: توقيع الحزمة بيغطي ${files.length} ملف حزمة + ${integrity.WATCHED_FILES.length} ملف تفعيل، والفحص بيطابق`);
