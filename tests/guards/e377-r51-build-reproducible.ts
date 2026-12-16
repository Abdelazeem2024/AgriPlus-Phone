/**
 * E377 (r51 / E-14 + E-17): البناء قابل للتكرار ومفيش أنواع بتفوت.
 *
 * المقاس على r50: `package.json` مفيهوش `engines` ولا `packageManager`، ومفيش
 * `.nvmrc` — يعني نفس الشجرة على نسخة Node تانية أو مدير حزم تاني تطلع بناء
 * مختلف، ومحدش عارف بأي نسخة اتبنى اللي اتسلّم. و`tsconfig.node.json` (مسار
 * البناء) بلا `strict` — أخطاء أنواع هناك بتفوت للبناء.
 *
 * الحارس بيقيس الملفات نفسها + بيشغّل `tsc` على مسار البناء بالتأكيد.
 */
import assert from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (f: string) => readFileSync(path.join(root, f), 'utf8');

// ── E-14: نسخة Node ومدير الحزم مثبتين ومتوافقين ──────────────────
const pkg = JSON.parse(read('package.json'));
assert.ok(pkg.engines && typeof pkg.engines.node === 'string',
  'package.json فيه engines.node (r50: مفيش خالص)');
assert.ok(typeof pkg.engines.npm === 'string', 'engines.npm مكتوب');
assert.match(String(pkg.packageManager || ''), /^npm@\d+\.\d+\.\d+$/,
  `packageManager مكتوب بصيغة npm@x.y.z — طلع «${pkg.packageManager}»`);
const pmVersion = String(pkg.packageManager).replace('npm@', '');
assert.ok(String(pkg.engines.npm).includes(pmVersion.split('.')[0]),
  `engines.npm (${pkg.engines.npm}) بيتوافق مع packageManager (${pkg.packageManager})`);

const nvmrcPath = path.join(root, '.nvmrc');
assert.ok(existsSync(nvmrcPath), '.nvmrc موجود');
const nvmrc = readFileSync(nvmrcPath, 'utf8').trim();
assert.match(nvmrc, /^v?\d+\.\d+\.\d+$/, `.nvmrc فيه نسخة كاملة مش مدى — طلع «${nvmrc}»`);
const major = nvmrc.replace(/^v/, '').split('.')[0];
assert.ok(String(pkg.engines.node).includes(major),
  `.nvmrc (${nvmrc}) جوه مدى engines.node (${pkg.engines.node})`);

// النسخة اللي البناء بيشتغل عليها فعلاً جوه المدى — مش رقم مكتوب وبس
const running = process.versions.node;
assert.match(String(pkg.engines.node), /\d+/);
const min = String(pkg.engines.node).match(/(\d+)\.(\d+)\.(\d+)/);
assert.ok(min, `engines.node فيه رقم نسخة واضح (طلع «${pkg.engines.node}»)`);
const [maj, mi, pa] = [Number(min![1]), Number(min![2]), Number(min![3])];
const [rmaj, rmi, rpa] = running.split('.').map(Number);
const cmp = rmaj - maj || rmi - mi || rpa - pa;
assert.ok(cmp >= 0, `نسخة Node الحالية (${running}) أقدم من المثبتة (${pkg.engines.node})`);
assert.ok(rmaj === maj, `ونفس الإصدار الرئيسي — الحالي ${running} والمثبت ${pkg.engines.node}`);

// ── E-17: strict على مسار البناء (tsconfig.node) ─────────────────
const nodeCfg = read('tsconfig.node.json');
assert.match(nodeCfg, /"strict"\s*:\s*true/,
  'tsconfig.node.json فيه "strict": true (r50: ناقص، فمسار البناء ماكانش بيتحقق)');

// التأكيد بالتشغيل مش بالقراءة: tsc على مسار البناء لازم يعدّي بلا أخطاء
let buildTypes = '';
try {
  buildTypes = execFileSync('npx', ['tsc', '-p', 'tsconfig.node.json', '--noEmit'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000
  });
} catch (e: any) {
  buildTypes = String(e?.stdout || '') + String(e?.stderr || '');
  assert.fail('tsc على tsconfig.node.json فشل: ' + buildTypes.split('\n').slice(0, 3).join(' | '));
}
assert.strictEqual(buildTypes.trim(), '', `tsc على مسار البناء نضيف — طلع: ${buildTypes.slice(0, 200)}`);

console.log(`PASS E377: نسخة Node مثبتة (${nvmrc} · engines ${pkg.engines.node} · ${pkg.packageManager}) ومسار البناء تحت strict وبيمرّ tsc نضيف`);
