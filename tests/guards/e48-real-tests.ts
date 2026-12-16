/**
 * E48: الاختبارات تستدعي كود البرنامج الحقيقي، لا نسخة منه.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');

// مفيش نسخة محلية من منطق المتجر داخل الاختبارات
const testsDir = path.join(root, 'tests');
const offenders: string[] = [];
for (const f of fs.readdirSync(testsDir)) {
  if (!/\.(mjs|js|ts)$/.test(f)) continue;
  const text = fs.readFileSync(path.join(testsDir, f), 'utf8');
  if (/function\s+(createStore|sell|customerReturn|deleteInvoice|profit)\s*\(/.test(text)) offenders.push(f);
}
assert.deepStrictEqual(offenders, [], 'ملفات بتعيد تعريف منطق البرنامج: ' + offenders.join(', '));

const accounting = fs.readFileSync(path.join(testsDir, 'accounting-test.ts'), 'utf8');
assert.ok(accounting.includes("from './guards/lib/harness'"), 'اختبار المحاسبة لازم يشغّل المتجر الحقيقي');
assert.ok(accounting.includes("../src/lib/aiEngine"), 'اختبار المحاسبة لازم يستدعي محرك البرنامج');

const run = spawnSync('tsx', [path.join(testsDir, 'accounting-test.ts')], { cwd: root, encoding: 'utf8' });
assert.strictEqual(run.status, 0, 'اختبار المحاسبة الحقيقي يجب أن ينجح:\n' + (run.stderr || ''));
console.log('PASS E48: الاختبارات على كود البرنامج الحقيقي');
