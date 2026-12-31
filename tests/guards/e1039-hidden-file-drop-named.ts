/**
 * E1039: سقوط ملف مخفي عند الرفع يفشل برسالة مسمّاة لا بـENOENT خام.
 * (CI 1.7.57: .gitattributes الجديد المخفي لم يصل المستودع، فانهار e1036
 *  بخطأ نظام ملفات لا يقول للمالك ما المفقود ولا كيف يرفعه، وعدّ النقاء
 *  871 بدل 872 كان الدليل الوحيد.)
 * سلوكي: نسخة شجرة حقيقية بلا .gitattributes ثم بلا ملف الـworkflow،
 * وتشغيل e1036 نفسه عليها — لازم يفشل ويسمّي الملف وطريق رفعه.
 * والنسخة السليمة لازم تنجح (ضبط إيجابي)، فالرسالة ليست فشلًا دائمًا.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const tsx = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');
assert.ok(fs.existsSync(tsx), 'tsx موجود لتشغيل الحارس على النسخة');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e1039-'));
try {
  fs.cpSync(root, tmp, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(root, src);
      const top = rel.split(path.sep)[0];
      return !['node_modules', 'dist', '.git'].includes(top)
        && !rel.startsWith(path.join('license-generator', 'issued'));
    },
  });
  const run = () => spawnSync(tsx, [path.join(tmp, 'tests/guards/e1036-ci-parity-future-failures.ts')], {
    encoding: 'utf8', cwd: tmp,
    env: { ...process.env, TSX_TSCONFIG_PATH: path.join(tmp, 'tsconfig.app.json') },
  });

  const okRun = run();
  assert.strictEqual(okRun.status, 0, `الشجرة السليمة تنجح: ${okRun.stderr}`);

  for (const hidden of ['.gitattributes', '.gitignore', '.nvmrc', '.oxlintrc.json',
    'android/.gitignore', 'android/app/.gitignore', '.github/workflows/build-android.yml']) {
    const p = path.join(tmp, hidden);
    const saved = fs.readFileSync(p, 'utf8');
    fs.rmSync(p);
    const r = run();
    assert.notStrictEqual(r.status, 0, `غياب ${hidden} يفشل`);
    assert.ok((r.stderr + r.stdout).includes(hidden),
      `الرسالة تسمّي الملف المفقود ${hidden}: ${r.stderr.split('\n').slice(0, 4).join(' ')}`);
    assert.ok(!(r.stderr + r.stdout).includes('ENOENT'),
      `لا ENOENT خام عند غياب ${hidden}`);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, saved);
  }
  console.log('PASS E1039: غياب أي ملف مخفي يفشل برسالة تسمّيه وطريق رفعه، والسليم ينجح');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
