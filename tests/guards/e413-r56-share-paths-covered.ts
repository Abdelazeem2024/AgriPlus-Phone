/**
 * E413 (r56 / AGP-177): مسارات المشاركة/التصدير على الهاتف مش جوّه أي جذر
 * معلَن في `file_paths.xml` ⇒ `FileProvider.getUriForFile` مايلاقيش جذر
 * والمشاركة بتفشل.
 * المقاس على r51/r55: الكود بيكتب في **جذر الكاش** (saveFile.ts) و**Documents**
 * (pdf.ts / mobileExport.ts)، والمعلَن `external-files-path Exports/` و
 * `cache-path shared/` بس.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const xml = read('android/app/src/main/res/xml/file_paths.xml');

// كل جذر بيستخدمه الكود لازم يكون معلَن
const dirs = new Map<string, string>();
for (const f of ['src/lib/saveFile.ts', 'src/lib/pdf.ts', 'src/lib/mobileExport.ts']) {
  const src = read(f);
  const re = /Directory\.(Cache|Documents|External|Data|ExternalStorage)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) dirs.set(m[1], f);
}
assert.ok(dirs.size > 0, 'فيه مسارات مستخدمة: ' + [...dirs.keys()].join(', '));

const hasCacheRoot = /<cache-path[^>]*path="shared\/"/.test(xml);
assert.ok(!/path="\."/.test(xml), 'ومفيش جذر مفتوح على كل حاجة (path=".")');
const hasExternalDocuments = /<external-path[^>]*path="Documents\/(AgriPlus\/)?"/.test(xml);
const hasFilesRoot = /<files-path[^>]*path="\.\/?"/.test(xml);

if (dirs.has('Cache')) {
  assert.ok(hasCacheRoot, 'الكاش مستخدم في ' + dirs.get('Cache') + ' — والكتابة لازم تبقى جوّه shared/ المعلَن');
  const saveSrc = read('src/lib/saveFile.ts');
  assert.ok(/path: `shared\/\$\{filename\}`/.test(saveSrc),
    'saveFile بيكتب جوّه shared/ (جذر معلَن) — مش جذر الكاش');
}
if (dirs.has('Documents')) {
  assert.ok(hasExternalDocuments,
    'Documents مستخدم في ' + dirs.get('Documents') + ' — لازم <external-path path="Documents/AgriPlus/"> أو أوسع (الضيق مفروض في e926)');
}
if (dirs.has('Data')) {
  assert.ok(hasFilesRoot, 'Data مستخدم — لازم <files-path path=".">');
}
console.log('PASS e413: كل جذر بيستخدمه الكود معلَن في file_paths.xml — المشاركة بتلاقي جذرها');
