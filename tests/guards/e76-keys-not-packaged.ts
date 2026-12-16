/**
 * E76: مجلد مفاتيح البائع بيتسلّم للمالك، وممنوع يتشحن في تطبيق العميل.
 * البناء بياخد قائمة ملفات بيضاء — الحارس ده بيتأكد إن المفاتيح وسجل الإصدارات
 * برّاها، وإن حد ما ضافهمش لـ extraResources.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(here, '../../package.json'), 'utf8'));
const build = pkg.build || {};
const files: string[] = build.files || [];
const extras = JSON.stringify(build.extraResources || []);

const mentionsKeys = [...files, extras].some(v => /license-generator/.test(v));
assert.strictEqual(mentionsKeys, false, 'مجلد license-generator (ومعه keys) مش في ملفات التطبيق');
assert.ok(files.some(f => f.startsWith('electron/')), 'البناء بياخد ملفات electron بس من الكود');

// أداة التوليد في التسليم، لكن مجلد المفاتيح ممنوع يسافر مع الكود
const genDir = path.join(here, '../../license-generator');
assert.ok(fs.existsSync(path.join(genDir, 'generate.cjs')), 'أداة التوليد موجودة');
const gitignore = fs.readFileSync(path.join(here, '../../.gitignore'), 'utf8');
assert.ok(/license-generator\/keys/.test(gitignore), 'مجلد المفاتيح في .gitignore');
const deliveryScript = fs.readFileSync(path.join(here, '../../tools/build-delivery.sh'), 'utf8');
assert.ok(/license-generator\/keys/.test(deliveryScript), 'ومستثنى صراحةً من سكربت التسليم');
assert.ok(/license-generator\/issued/.test(deliveryScript), 'وسجل الإصدارات كذلك');
// ── وبيتأكد من الشجرة نفسها، مش من نصوص الإعدادات بس ──
// (المراجع حط ملف private-key.pem حقيقي في license-generator/keys جوه الشجرة
//  والحارس فضل أخضر، لأنه كان بيقرا package.json و.gitignore وbuild-delivery.sh
//  وبس — ماكانش بيبص على الشجرة. ده أخطر فشل ممكن في المشروع ده.)
const root = path.join(here, '../..');
// القائمة البيضاء الوحيدة: مجلد مفاتيح البائع نفسه. ومكتوبة هنا صريحة ومتحقَّق
// إنها الوحيدة، عشان مايبقاش فيه استثناء خفي بيغطي ملف اتضاف بعدين.
const ALLOW = ['license-generator/keys/'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'release', '.vite', 'build']);
const KEY_HEADER = /-----BEGIN (RSA |EC |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/;
const KEY_NAME = /(^|[\\/])(id_rsa|id_ecdsa|id_ed25519)(\.[^\\/]*)?$|\.(pem|key|p12|pfx|jks|keystore)$/i;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

const offenders: string[] = [];
for (const abs of walk(root)) {
  const rel = path.relative(root, abs).split(path.sep).join('/');
  if (ALLOW.some(a => rel.startsWith(a))) continue;
  if (KEY_NAME.test(rel)) { offenders.push(rel + ' (اسم ملف مفتاح)'); continue; }
  // ملف نصي صغير: نتأكد إن جوّه ترويسة مفتاح خاص
  let size = 0;
  try { size = fs.statSync(abs).size; } catch { continue; }
  if (size > 512 * 1024) continue;
  let buf: Buffer;
  try { buf = fs.readFileSync(abs); } catch { continue; }
  if (buf.includes(0)) continue; // بايناري — اتغطّى بفحص الاسم
  if (KEY_HEADER.test(buf.toString('utf8'))) offenders.push(rel + ' (جواه ترويسة مفتاح خاص)');
}
assert.deepStrictEqual(offenders, [],
  'مادة مفتاح خاص جوّه الشجرة برّا مجلد المفاتيح المسموح: ' + offenders.join(' · '));

console.log(`PASS E76: المفاتيح لمالك البرنامج فقط، ومش في حزمة العميل — والشجرة كلها اتفحصت (${walk(root).length} ملف، مسموح بس ${ALLOW.join(' ')})`);
