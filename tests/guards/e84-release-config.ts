/**
 * E35 + E38 (النصف القابل للقياس): إعداد البناء للإصدار — نسخة أندرويد
 * برقم إصدار وتوقيع من متغيرات بيئة، وتوقيع ويندوز من شهادة المالك.
 * إنتاج الحزمة الموقَّعة نفسها محتاج شهادة/keystore عند المالك (مذكور كموقوف).
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// E35: أندرويد — رقم إصدار مطابق وإعداد توقيع إصدار
assert.ok(pkg.build.android, 'فيه إعداد أندرويد في البناء');
assert.strictEqual(pkg.build.android.versionName, pkg.version, 'versionName = إصدار الحزمة');
assert.ok(Number.isInteger(pkg.build.android.versionCode) && pkg.build.android.versionCode > 0, 'versionCode رقم صحيح موجب');
const gradle = fs.readFileSync(path.join(root, 'build/android/version.gradle'), 'utf8');
assert.ok(gradle.includes(`versionName "${pkg.version}"`), 'ملف gradle بيطابق إصدار الحزمة');
assert.ok(/signingConfigs\s*\{/.test(gradle) && /buildTypes\s*\{[\s\S]*release[\s\S]*signingConfig signingConfigs\.release/.test(gradle), 'حزمة الإصدار موقَّعة');
assert.ok(/AGRI_ANDROID_KEYSTORE/.test(gradle) && !/storePassword\s+"[^"]+"/.test(gradle), 'كلمة السر من متغير بيئة مش مكتوبة في الملف');

// E38: ويندوز — توقيع من شهادة المالك عبر متغير بيئة، بدون شهادة في المستودع
const win = pkg.build.win;
assert.ok(win && win.signAndEditExecutable === true, 'توقيع الملف التنفيذي مفعّل');
assert.ok(JSON.stringify(win).includes('AGRI_SIGN_SUBJECT'), 'الشهادة بتتحدد من متغير بيئة');
assert.ok(!fs.existsSync(path.join(root, 'build/certificate.pfx')), 'مافيش شهادة في المستودع');
console.log('PASS E35/E38: إعداد الإصدار لأندرويد وويندوز جاهز، والشهادة/keystore عند المالك');
