/**
 * E37: البناء بيثبّت الحزم من ملف القفل (npm ci) مش من npm install —
 * اللي بيقدر يغيّر الإصدارات ويجيب حزمة مختلفة عن اللي اتجرّبت.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const wfDir = path.join(root, '.github/workflows');
const files = fs.readdirSync(wfDir).filter(f => f.endsWith('.yml'));

assert.ok(files.length > 0, 'فيه ملفات بناء');
let sawCi = false;
for (const f of files) {
  const text = fs.readFileSync(path.join(wfDir, f), 'utf8');
  assert.ok(!/run:\s*npm install\b/.test(text), `${f}: ممنوع npm install — لازم npm ci`);
  if (/run:\s*npm ci\b/.test(text)) sawCi = true;
}
assert.ok(sawCi, 'البناء بيستخدم npm ci');
assert.ok(fs.existsSync(path.join(root, 'package-lock.json')), 'ملف القفل موجود ومُلتزم');
assert.ok(!fs.existsSync(path.join(root, 'yarn.lock')), 'مافيش ملف قفل تاني يلخبط');
console.log('PASS E37: البناء بيثبّت من ملف القفل (npm ci)');
