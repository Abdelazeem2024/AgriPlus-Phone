/**
 * E363 (r46 / E-11): النسخة النظامية مقفولة، والـFileProvider ضيّق.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p: string) => fs.readFileSync(path.join(here, '../..', p), 'utf8');

const manifest = read('android/app/src/main/AndroidManifest.xml');
assert.ok(/android:allowBackup="false"/.test(manifest), 'allowBackup=false');
assert.ok(/android:fullBackupContent="@xml\/backup_rules"/.test(manifest), 'وقواعد نسخة للأندرويد القديم');
assert.ok(/android:dataExtractionRules="@xml\/data_extraction_rules"/.test(manifest), 'وقواعد للأندرويد ١٢+');

const rules = read('android/app/src/main/res/xml/backup_rules.xml');
for (const domain of ['sharedpref', 'database', 'file', 'external']) {
  assert.ok(new RegExp(`<exclude domain="${domain}"`).test(rules), `النسخة بتستثني ${domain}`);
}
const extraction = read('android/app/src/main/res/xml/data_extraction_rules.xml');
assert.ok(/<cloud-backup>[\s\S]*<exclude/.test(extraction), 'النسخة السحابية مستثناها');
assert.ok(/<device-transfer>[\s\S]*<exclude/.test(extraction), 'ونقل الجهاز كمان');

const paths = read('android/app/src/main/res/xml/file_paths.xml');
assert.ok(!/path="\."/.test(paths), 'الـFileProvider مش بيفتح كل حاجة');
assert.ok(/<external-files-path/.test(paths) && /<cache-path/.test(paths), 'بقى نطاقات محددة بس');

console.log('PASS E363: النسخة النظامية ممنوعة ومقيّدة، والـFileProvider ضيّق النطاق');
