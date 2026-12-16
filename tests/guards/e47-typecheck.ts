/**
 * E47: فحص الأنواع ينجح، وبقى جزءاً من البناء ومن السيرفرين.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const tsc = spawnSync('node', [path.join(root, 'node_modules/typescript/bin/tsc'), '-b', '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
assert.strictEqual(tsc.status, 0, 'فحص الأنواع يجب أن ينجح:\n' + (tsc.stdout || '') + (tsc.stderr || ''));

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.ok(String(pkg.scripts.build).includes('typecheck'), 'البناء يجب أن يشغّل فحص الأنواع');
for (const wf of ['.github/workflows/release.yml', '.github/workflows/build-android.yml']) {
  const text = fs.readFileSync(path.join(root, wf), 'utf8');
  assert.ok(text.includes('npm run typecheck'), wf + ' يجب أن يشغّل فحص الأنواع');
}
console.log('PASS E47: فحص الأنواع ناجح وموصول بالبناء والسيرفرين');
