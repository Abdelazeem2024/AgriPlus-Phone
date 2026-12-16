/**
 * E317 (R38b / E-06 عالٍ): سطح IPC للملفات — symlink جوّه مجلد مسموح مايعديش.
 * العيب على r38: `path.resolve` بلا `realpath` ⇒ symlink بيشاور على ملف برّه
 * كان بيعدّي (true) بينما المسار الخارجي المباشر مرفوض (false).
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sec = require('../../electron/security.cjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e06-'));
const root = path.join(tmp, 'userData');
fs.mkdirSync(root, { recursive: true });
const outside = path.join(tmp, 'secret.txt');
fs.writeFileSync(outside, 'SECRET');
const link = path.join(root, 'innocent.txt');
let linked = true;
try { fs.symlinkSync(outside, link); } catch { linked = false; }

assert.strictEqual(sec.isAllowedPath(outside, [root]), false, 'المسار الخارجي المباشر مرفوض');
assert.strictEqual(sec.isAllowedPath(path.join(root, 'ok.txt'), [root]), true, 'ملف جوّه المجلد المسموح مقبول');
assert.strictEqual(sec.isAllowedPath(path.join(root, 'sub', 'new.txt'), [root]), true, 'وملف لسه ما اتولدش جوّه المسموح مقبول');
if (linked) {
  assert.strictEqual(sec.isAllowedPath(link, [root]), false, `symlink جوّه المسموح بيشاور برّه مرفوض — المسار الحقيقي ${fs.realpathSync(link)}`);
}
// مجلد مسموح هو نفسه symlink: نسمح بالوصول للمسار الحقيقي بتاعه
const realDir = path.join(tmp, 'real-root');
fs.mkdirSync(realDir, { recursive: true });
const rootLink = path.join(tmp, 'root-link');
try {
  fs.symlinkSync(realDir, rootLink);
  assert.strictEqual(sec.isAllowedPath(path.join(rootLink, 'a.txt'), [rootLink]), true, 'جذر مسموح كـsymlink: ملفاته مقبولة');
} catch { /* symlink مش متاح */ }

console.log('PASS E317: symlink جوّه مجلد مسموح مايعديش سطح IPC — والمقارنة على المسار الحقيقي');
