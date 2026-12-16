/**
 * E49: فيه سكربت اختبار، والسيرفران بيشغّلوه قبل التغليف.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.ok(pkg.scripts.test, 'لازم يكون فيه سكربت test');
assert.ok(String(pkg.scripts.test).includes('test:guards'), 'سكربت test لازم يشغّل الحراس');
assert.ok(String(pkg.scripts.test).includes('test:accounting'), 'سكربت test لازم يشغّل اختبار المحاسبة');
for (const wf of ['.github/workflows/release.yml', '.github/workflows/build-android.yml']) {
  const text = fs.readFileSync(path.join(root, wf), 'utf8');
  assert.ok(/run:\s*npm test\b/.test(text), wf + ' لازم يشغّل npm test');
}
console.log('PASS E49: سكربت اختبار وخطوة اختبار في السيرفرين');
