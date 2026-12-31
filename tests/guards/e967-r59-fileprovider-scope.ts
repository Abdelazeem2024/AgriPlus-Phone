/**
 * E967 (AGP-177): نطاق الـFileProvider — المشاركة تفضل شغالة والنطاق يفضل ضيق.
 *
 * العيب المقاس على r59d:
 *  أ) `file_paths.xml` معلَن فيه `external-path path="Documents/"` ⇒ **كل** مجلد
 *     المستندات العام على الجهاز داخل نطاق الـprovider بتاعنا.
 *  ب) التصدير والتقرير بيتكتبوا في جذر المستندات العام مباشرة (`path: filename`)
 *     ⇒ المشاركة بتعتمد على جذر واسع.
 *
 * الحارس ده ملفي: e967-r59-fileprovider-scope.ts
 * أنواع الدليل: (أ) و(ب) على المصدر/الـXML — (ج) سلوكي بنداء دوال التصدير الحقيقية
 * بـ`shareIo` مبدَّلة، وبيتخطى على النسخة القديمة لأن نقطة الحقن جزء من الإصلاح.
 */
import assert from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { setupDom, forceNativeForTest } from './lib/harness';

console.log('GUARD e967 · AGP-177 · ملف: e967-r59-fileprovider-scope.ts · بيقيس: نطاق مشاركة الملفات على الهاتف');
process.env.NODE_ENV = 'test';
setupDom({});
await forceNativeForTest(true);

const PKG = 'com.agriplus.app';
const BASES: Record<string, string> = {
  'external-path': '/storage/emulated/0',
  'external-files-path': `/storage/emulated/0/Android/data/${PKG}/files`,
  'external-cache-path': `/storage/emulated/0/Android/data/${PKG}/cache`,
  'cache-path': `/data/user/0/${PKG}/cache`,
  'files-path': `/data/user/0/${PKG}/files`,
  'root-path': '/'
};
// خرائط Capacitor Filesystem على أندرويد (مقروءة من Filesystem.java: DOCUMENTS = المستندات العامة)
const DIR_BASE: Record<string, string> = {
  DOCUMENTS: '/storage/emulated/0/Documents',
  CACHE: `/data/user/0/${PKG}/cache`,
  DATA: `/data/user/0/${PKG}/files`,
  EXTERNAL: `/storage/emulated/0/Android/data/${PKG}/files`
};

const xml = readFileSync('android/app/src/main/res/xml/file_paths.xml', 'utf8');
const roots: { tag: string; name: string; path: string }[] = [];
for (const m of xml.matchAll(/<([a-z-]+)\s+name="([^"]+)"\s+path="([^"]*)"/g)) roots.push({ tag: m[1], name: m[2], path: m[3] });
assert.ok(roots.length > 0, 'file_paths.xml لازم يكون فيه جذور معلَنة');
const resolve = (tag: string, p: string) => {
  const base = (BASES[tag] ?? '').replace(/\/$/, '');
  const sub = p.replace(/^\/+/, '');
  return sub ? `${base}/${sub}` : base;
};
const declaredRoots = roots.map(r => resolve(r.tag, r.path).replace(/\/$/, ''));
const covers = (abs: string) => declaredRoots.some(root => abs === root || abs.startsWith(root + '/'));

// ── أ) مفيش جذر بيفتح مجلد عام كامل ──────────────────────────────────────
// أندرويد بيعمل normalize للمسار، فـ`Documents/AgriPlus/..` = `/sdcard/Documents`
// (نفس الجذر الواسع). فالقاعدة على المسار **المُطبَّع**، وممنوع أي `.` أو `..`.
const normPath = (p: string) => {
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { parts.pop(); continue; }
    parts.push(seg);
  }
  return parts;
};
const broad = roots.filter(r => {
  const raw = r.path.split('/');
  if (raw.some(seg => seg === '.' || seg === '..')) return true;         // مسار بيلفّ على نفسه
  if (r.tag === 'root-path') return true;
  const segs = normPath(r.path);
  if ((r.tag === 'external-path' || r.tag === 'external-storage-path') && !r.path.endsWith('/')) return true;
  if (r.tag === 'external-path' || r.tag === 'external-storage-path') return segs.length < 2;
  return segs.length === 0;
});
assert.deepStrictEqual(broad.map(r => `${r.tag}:${r.path}`), [],
  'مفيش جذر بيفتح مجلد عام كامل (ولا مسار بيلفّ على نفسه) — المفتوح: ' + JSON.stringify(broad.map(r => `${r.tag}:${r.path}`)));

// ── ب) مسار كل موديول بيصدّر ملفاته لازم يبدأ بمجلد التطبيق ──────────────
const expSrc = readFileSync('src/lib/mobileExport.ts', 'utf8');
// E1037: المؤقت مشتق من اسم اليومية جوه AgriPlus-Backups بالحرف
assert.ok(/const filename = `AgriPlus-Backups\//.test(expSrc)
  && /const tempFilename = filename \+ '\.tmp'/.test(expSrc),
  'مسار اليومية ومؤقتها جوه AgriPlus-Backups');
const dirMatch = /export const EXPORT_DIR = '([^']+)'/.exec(expSrc);
assert.ok(dirMatch, 'مجلد التصدير معرّف في mobileExport.ts (EXPORT_DIR)');
const EXPORT_DIR_VALUE = dirMatch![1];
for (const file of ['src/lib/saveFile.ts', 'src/lib/pdf.ts', 'src/lib/mobileExport.ts']) {
  const src = readFileSync(file, 'utf8');
  for (const blk of src.matchAll(/writeFile\(\{([\s\S]{0,320}?)\}\)/g)) {
    const pm = /path:\s*([^,\n]+)/.exec(blk[1]);
    if (!pm) continue;
    const raw = pm[1].trim().replace(/`/g, '');
    if (raw === 'filename' || raw === 'tempFilename') continue; // مسار متغيّر — بيتقاس سلوكيًا في (ج) لو نقطة الحقن موجودة
    const literal = raw.replace(/\$\{EXPORT_DIR\}/g, EXPORT_DIR_VALUE + '/').replace(/\$\{[^}]*\}/g, 'X');
    assert.ok(literal.startsWith(EXPORT_DIR_VALUE + '/') || literal.startsWith('shared/'),
      `مسار التصدير في ${file} لازم يبدأ بمجلد التطبيق (${EXPORT_DIR_VALUE}/ أو shared/) — طلع: ${literal}`);
  }
}

// ── ج) سلوكيًا: المسار اللي الكود بيكتبه ويتشارك فعلاً ───────────────────
if (existsSync('src/lib/shareIo.ts')) {
  const { shareIo } = await import('../../src/lib/shareIo');
  const sharedUrls: string[] = [];
  (shareIo as any).writeFile = async (o: any) => {
    const abs = `${DIR_BASE[String(o.directory).toUpperCase()]}/${String(o.path)}`;
    return { uri: 'file://' + abs };
  };
  (shareIo as any).share = async (o: any) => { sharedUrls.push(String(o?.url || '')); return {}; };

  const save = await import('../../src/lib/saveFile');
  const r1 = await save.saveFileOnDevice('تقرير.json', '{}');
  assert.strictEqual(r1.success, true, 'تصدير JSON بينجح: ' + r1.message);
  const exp = await import('../../src/lib/mobileExport');
  const r2 = await exp.exportBackupMobile('{}', 'نسخة.json').catch(() => ({ success: false, message: 'verify' }));
  if (r2.success) assert.ok(sharedUrls.length >= 2, 'مشاركة النسخة الاحتياطية + التصدير: ' + JSON.stringify(sharedUrls));
  assert.ok(sharedUrls.length >= 1, 'المشاركة اتنادت: ' + JSON.stringify(sharedUrls));
  for (const u of sharedUrls) {
    const abs = u.replace(/^file:\/\//, '');
    assert.ok(covers(abs), `الملف المتشارك جوّه جذر معلَن — ${abs} مش تحت أي جذر: ${JSON.stringify(declaredRoots)}`);
  }
}

// ── د) تحكّم إيجابي: ملف المستخدم العام **برّه** النطاق ───────────────────
const foreign = '/storage/emulated/0/Documents/عقد-إيجار.pdf';
assert.strictEqual(covers(foreign), false,
  'ملف في جذر المستندات العام (مش بتاعنا) لازم يبقى برّه النطاق: ' + JSON.stringify(declaredRoots));

console.log('PASS E967: مفيش جذر بيفتح المستندات العامة · التصدير في مجلد التطبيق · والمشاركة شغالة جوّه النطاق');
