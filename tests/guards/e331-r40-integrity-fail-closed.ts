/**
 * E331 (r40 / E-08): فحص سلامة الحزمة fail-closed — بيان مفقود = رفض، مش «تمام».
 * الباب: نفس الوحدة في مجلد مفيهوش بيان (زي نسخة اتشالت منها البصمة).
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-integrity-'));
const copy = path.join(dir, 'integrity.cjs');
fs.copyFileSync(path.join(process.cwd(), 'electron/integrity.cjs'), copy);
const mod = require(copy);

delete process.env.AGRI_DEV;
const missing = mod.checkIntegrity();
assert.strictEqual(missing.ok, false, `بيان غايب لازم يترفض — رجّع ok=${missing.ok}`);
assert.strictEqual(missing.checked, true, 'ويتحسب إن الفحص اتعمل (مش متخطى)');
assert.ok((missing.mismatches || []).some((m: string) => /integrity-manifest/.test(m)), 'والرسالة بتسمّي البيان المفقود: ' + JSON.stringify(missing.mismatches));

process.env.AGRI_DEV = '1';
const dev = mod.checkIntegrity();
assert.strictEqual(dev.ok, true, 'وضع التطوير المعلَن مسموح');
assert.strictEqual(dev.checked, false, 'ومعلَّم إنه ماتحققش');
delete process.env.AGRI_DEV;
console.log('PASS E331: بيان سلامة غايب ⇒ رفض صريح، والتطوير المعلَن بس هو المسموح');
