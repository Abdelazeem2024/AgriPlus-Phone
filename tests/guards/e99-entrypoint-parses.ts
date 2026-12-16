/**
 * E99: البرنامج لازم يـparse قبل أي حاجة تانية.
 *
 * اللي كان بيحصل: electron/main.cjs كان فيه TypeScript جوه ملف .cjs
 * (`(reason as any)?.message`). node --check بيفشل عليه، وإلكترون بيموت قبل
 * ما يفتح أي نافذة — يعني كل «الحراس خضراء» كانت بتقيس برنامج مايفتحش.
 * ولا حاجة في المسار سألت السؤال البسيط: نقطة الدخول بتـparse؟
 *
 * الحارس ده بيمشي كل ملف .cjs/.js/.mjs في الشجرة المسلَّمة ويشغّل node --check
 * على كل واحد، ويفشل باسم الملف والسطر.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'release', 'build', '.vite', 'coverage']);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(path.join(dir, e.name), out);
    } else if (/\.(cjs|js|mjs)$/.test(e.name)) {
      out.push(path.join(dir, e.name));
    }
  }
  return out;
}

const files = walk(root);
assert.ok(files.length > 5, 'لازم نلاقي ملفات جافاسكربت في الشجرة، لقينا ' + files.length);

// نقطة الدخول الأول: لو دي مش بتـparse مفيش برنامج أصلاً
const entry = path.join(root, 'electron/main.cjs');
assert.ok(files.includes(entry), 'نقطة الدخول electron/main.cjs موجودة في الشجرة');

const failures: string[] = [];
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (err: any) {
    const out = String(err.stderr || err.message || '');
    const m = out.match(/^(.+?):(\d+)/m);
    const line = m ? m[2] : '?';
    const lines = out.split('\n');
    const first = lines.find(l => /SyntaxError/.test(l)) || lines.find(l => /Unexpected/.test(l)) || lines[0] || '';
    failures.push(`${path.relative(root, f)}:${line} — ${first.trim()}`);
  }
}
assert.deepStrictEqual(failures, [], 'ملفات جافاسكربت مش بتـparse:\n' + failures.join('\n'));
console.log(`PASS E99: كل ملفات الجافاسكربت في الشجرة بتـparse (${files.length} ملف، فيهم نقطة الدخول electron/main.cjs)`);
