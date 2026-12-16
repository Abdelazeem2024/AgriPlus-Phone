/**
 * بصمة بناء الأصول (R38 — قياس المراجع على r37)
 * =============================================
 * العيب المقاس: زيب r37 كان جواه بندل مبني بتاريخ ١٢ ديسمبر ٢٢:٤٥ بيكتب
 * «الإصدار 1.7.6» وفيه صفر نسخة من نص حماية PH-05، والسورس كان 1.7.40.
 * يعني اللي بيبني APK من الزيب بيطلع بكود قديم ويحسبه النسخة الجديدة.
 *
 * الحل: البناء بيكتب `build-stamp.json` جوه `dist/`، و`npx cap sync` بينقله
 * مع الأصول لـ`android/app/src/main/assets/public/`. الحارس (`e283`) بيعيد
 * حساب البصمة من السورس الحالي ويقارنها باللي في الأصول — فالبندل القديم
 * بيفشل البناء مهما كان تاريخ الملف.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const STAMP_NAME = 'build-stamp.json';

/** الملفات اللي بتدخل في بصمة «الكود اللي المفروض يكون في البندل» */
function collectSources(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const r = rel ? rel + '/' + entry.name : entry.name;
      if (entry.isDirectory()) walk(abs, r);
      else if (entry.isFile()) out.push(r);
    }
  };
  const srcDir = path.join(root, 'src');
  if (fs.existsSync(srcDir)) walk(srcDir, 'src');
  for (const extra of ['package.json', 'index.html', 'vite.config.ts', 'tsconfig.app.json']) {
    const abs = path.join(root, extra);
    if (fs.existsSync(abs)) out.push(extra);
  }
  return out.sort();
}

function computeSrcHash(root) {
  const hash = crypto.createHash('sha256');
  for (const rel of collectSources(root)) {
    hash.update(rel);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(root, rel)));
    hash.update('\0');
  }
  return hash.digest('hex');
}

function writeStamp(root, outDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  // vite بيحط الأصول في assets/ — وcap sync بينقلهم زي ما هم
  const findBundle = (dir) => (fs.existsSync(dir)
    ? (fs.readdirSync(dir).filter(f => /^index-.*\.js$/.test(f))[0] || '')
    : '');
  const bundle = findBundle(path.join(outDir, 'assets')) || findBundle(outDir);
  const stamp = {
    version: String(pkg.version || ''),
    srcHash: computeSrcHash(root),
    sources: collectSources(root).length,
    bundle,
    builtAt: new Date().toISOString()
  };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, STAMP_NAME), JSON.stringify(stamp, null, 2) + '\n', 'utf8');
  return stamp;
}

module.exports = { STAMP_NAME, collectSources, computeSrcHash, writeStamp };

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const outDir = path.resolve(root, process.argv[2] || 'dist');
  const stamp = writeStamp(root, outDir);
  console.log(`[build-stamp] ${stamp.version} · ${stamp.bundle || 'مفيش بندل'} · ${stamp.sources} ملف · ${stamp.srcHash.slice(0, 12)}`);
}
