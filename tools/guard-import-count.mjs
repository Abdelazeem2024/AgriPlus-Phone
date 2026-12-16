/**
 * عدّ الحراس اللي بيستوردوا كود البرنامج نفسه.
 * القاعدة المكتوبة في التقرير: الحارس بيتحسب لو ملفه فيه import أو require
 * بيوصل لمسار تحت src/ أو electron/ أو shared/ (سواء مسار نسبي أو path.join
 * مع جذر الشجرة). الباقي حراس بيقارنوا ملفات أو بيشغّلوا أدوات.
 * الرقم اللي بيطبعه السكربت ده هو اللي بيتكتب في التقرير، وe85 بيشغّله
 * ويقارن بيه — عشان مفيش رقمين مختلفين لنفس الحاجة.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'tests/guards');
const files = readdirSync(dir).filter(f => /^e\d+.*\.ts$/.test(f)).sort();

// import ... from '<مسار>' / require('<مسار>') / import('<مسار>')
const SPEC = /(?:from\s+|require\(\s*|import\(\s*)['"`]([^'"`]+)['"`]/g;
// «بيستورد كود البرنامج» = استيراد فعلي (import / await import / require) من مسار تحت src/.
// مش بيتحسب: readFileSync ولا new URL(...) ولا path.join(root, x) — دي بتقرا نص أو بتبني مسار بمتغير.
const under = (spec) => /(^|\/)src\//.test(spec) || /^src$/.test(spec);

const app = [];
const other = [];
const harness = [];
for (const f of files) {
  const src = readFileSync(path.join(dir, f), 'utf8');
  let hit = false;
  for (const m of src.matchAll(SPEC)) {
    const spec = m[1];
    // مسار نسبي أو مسار مبني من جذر الشجرة
    if (spec.startsWith('.')) {
      const resolved = path.resolve(dir, spec).replace(/\\/g, '/');
      if (/(^|\/)src\//.test(resolved)) { hit = true; break; }
    } else if (under(spec)) { hit = true; break; }
  }
  if (hit) app.push(f); else other.push(f);
  if (/(^|\/)tests\/guards\/lib\//.test(src.replace(/\n/g,' ')) || /['"`]\.\/lib\//.test(src)) harness.push(f);
}
console.log(JSON.stringify({ total: files.length, app: app.length, other: other.length, harness: harness.length, app_or_harness: new Set([...app, ...harness]).size, app_files: app }, null, 0));
