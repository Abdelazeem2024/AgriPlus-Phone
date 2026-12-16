/**
 * E39: المفتاح الخاص وسجل الأكواد وقواعد البيانات لا تدخل git أبداً.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-git-'));
fs.copyFileSync(path.join(here, '../../.gitignore'), path.join(dir, '.gitignore'));
execFileSync('git', ['init', '-q'], { cwd: dir });

const files = [
  'license-generator/keys/default/private-key.pem',
  'license-generator/issued/PROD-002.json',
  'backup.pem',
  'agri-plus.db',
  'electron/.security-src/license.js'
];
for (const f of files) {
  fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
  fs.writeFileSync(path.join(dir, f), 'x');
}
const notIgnored: string[] = [];
for (const f of files) {
  try {
    execFileSync('git', ['check-ignore', '-q', f], { cwd: dir });
  } catch {
    notIgnored.push(f);
  }
}
assert.deepStrictEqual(notIgnored, [], 'ملفات يجب تجاهلها ولم تُتجاهل: ' + notIgnored.join(', '));
console.log('PASS E39: كل ملفات الأسرار متجاهَلة في git');
