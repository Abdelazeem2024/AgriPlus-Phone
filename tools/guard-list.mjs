#!/usr/bin/env node
/**
 * قايمة الحراس — مصدر واحد للعدّ.
 * المشكلة: رقم الحراس كان بيتقال من غير طريقة معلنة، فمراجع عدّ ٣٤١ والباني عدّ ٣٤٤.
 * السكربت ده بيطبع العدد والقايمة كاملة عشان أي حد يعمل diff مع قايمته.
 *   node tools/guard-list.mjs            # العدد + التقسيم
 *   node tools/guard-list.mjs --list     # الأسماء كاملة
 *   node tools/guard-list.mjs --write    # يكتب tests/guards/GUARDS.txt
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '../tests/guards');
const files = fs.readdirSync(dir).filter(f => /^e\d.*\.ts$/.test(f)).sort();
const args = process.argv.slice(2);
if (args.includes('--list')) { console.log(files.join('\n')); process.exit(0); }
if (args.includes('--write')) {
  fs.writeFileSync(path.join(dir, 'GUARDS.txt'), files.join('\n') + '\n');
  console.log(`كتبت ${files.length} حارس في tests/guards/GUARDS.txt`);
  process.exit(0);
}
const skipOnAnyMachine = files.filter(f => /^e(75|81|89)-/.test(f));
console.log(JSON.stringify({ total: files.length, skipOnAnyMachine: skipOnAnyMachine.length }, null, 0));
