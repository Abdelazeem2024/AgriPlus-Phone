/**
 * E966 (AGP-185): مسار التثبيت على أندرويد 23–25 + تحكّم إيجابي على 26+.
 *
 * العيوب المقاسة على r59d (`UpdateInstallerPlugin.java` = 63904a37):
 *  أ) `canInstall` كان بيرجّع `allowed = true` من غير أي فحص على < O
 *     (`canRequestPackageInstalls` موجود من API 26 بس)، فالتطبيق بيقول
 *     «مسموح» والجهاز رافض ⇒ رسالة غلط وطريق مسدود على 23–25 (26 و27 على الفرع الصح).
 *  ب) `openInstallSettings` كان بيفتح شاشة `ACTION_MANAGE_UNKNOWN_APP_SOURCES`
 *     على O+ بس، وعلى < O مابيفتحش أي حاجة ⇒ المستخدم مالوش طريق يفتح المفتاح.
 *
 * نوع الدليل: **مصيدة انحدار على مستوى المصدر** — مش إثبات سلوك.
 * صفر تشغيل على جهاز، وصفر ترجمة جوه الحارس.
 * صفر تشغيل على جهاز، وصفر ترجمة جوه الحارس: الفرعين بيتقروا من نص الكود.
 * الـjavac اللي على android.jar API 34 (برّه الحارس) دليل إن الكود بيوكمبايل،
 * مش دليل إن التثبيت شغال على أندرويد ٧.
 * الحارس ده ملفي: e966-r59-install-legacy-android.ts
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

console.log('GUARD e966 · AGP-185 · ملف: e966-r59-install-legacy-android.ts · بيقيس: مسار التثبيت على 23–25');

const src = readFileSync('android/app/src/main/java/com/agriplus/app/UpdateInstallerPlugin.java', 'utf8');

// ── أ) فحص «مصادر غير معروفة» موجود للفرعين ─────────────────────────────
assert.ok(/boolean\s+allowed\s*=\s*unknownSourcesAllowed\s*\(\s*\)/.test(src),
  'canInstall لازم يسأل فحص موحّد بدل ما يرجّع true من دمّه');
const helper = src.match(/private boolean unknownSourcesAllowed\(\)\s*\{([\s\S]*?)\n    \}/);
assert.ok(helper, 'لازم يكون فيه دالة unknownSourcesAllowed()');
const body = helper![1];
assert.ok(/canRequestPackageInstalls\(\)/.test(body),
  'فرع O+ لازم يفضل على canRequestPackageInstalls() زي ما هو');
assert.ok(/INSTALL_NON_MARKET_APPS/.test(body),
  'فرع < O لازم يقرا Settings.Secure.INSTALL_NON_MARKET_APPS');
// الترتيب: القراءة القديمة لازم تكون جوه فرع < O، مش على كل الإصدارات
const legacyIdx = body.indexOf('INSTALL_NON_MARKET_APPS');
const oBranchIdx = body.indexOf('canRequestPackageInstalls');
assert.ok(oBranchIdx >= 0 && legacyIdx > oBranchIdx,
  'قراءة INSTALL_NON_MARKET_APPS لازم تكون في الفرع التاني (< O) بعد فرع O+');

// ── ب) شاشة الإعدادات للفرعين ────────────────────────────────────────────
assert.ok(/ACTION_MANAGE_UNKNOWN_APP_SOURCES/.test(src), 'شاشة O+ زي ما هي');
assert.ok(/ACTION_SECURITY_SETTINGS/.test(src),
  'ولازم يكون فيه بديل على < O: ACTION_SECURITY_SETTINGS (مفيش شاشة بالتطبيق قبل O)');
// مسار الإنقاذ لو الشاشة نفسها فشلت (جهاز بيخفي شاشة الأمان) — فحص على المصدر
assert.ok(/catch\s*\(Exception\s+e\)\s*\{[\s\S]{0,240}?ACTION_SETTINGS/.test(src),
  'ولو ACTION_SECURITY_SETTINGS نفسها فشلت، لازم يرجع لـACTION_SETTINGS بدل ما يبلع الخطأ');

// ── ج) FLAG_MUTABLE مقصور على S+ ─────────────────────────────────────────
const mutIdx = src.indexOf('PendingIntent.FLAG_MUTABLE');
assert.ok(mutIdx > 0, 'FLAG_MUTABLE لسه موجود');
const before = src.slice(Math.max(0, mutIdx - 400), mutIdx);
assert.ok(/SDK_INT\s*>=\s*Build\.VERSION_CODES\.S/.test(before),
  'FLAG_MUTABLE لازم يكون جوه شرط SDK_INT >= S — مش مبعوت لعصور مش عارفاه');

// ── د) تحكّم إيجابي: فرع O+ ما اتغيّرش بالحرف ────────────────────────────
assert.ok(/new Intent\(Settings\.ACTION_MANAGE_UNKNOWN_APP_SOURCES,\s*\n?\s*Uri\.parse\("package:" \+ getContext\(\)\.getPackageName\(\)\)\)/.test(src),
  'تحكّم إيجابي: شاشة O+ لسه بتحمل package: التطبيق نفسه');
assert.ok(/Build\.VERSION_CODES\.O\)\s*\{\s*\n\s*intent = new Intent\(Settings\.ACTION_MANAGE_UNKNOWN_APP_SOURCES/.test(src),
  'تحكّم إيجابي: ACTION_MANAGE_UNKNOWN_APP_SOURCES لسه تحت شرط O+ (مش اتحوّل للكل)');

console.log('PASS E966: 23–25 بقى بيفحص INSTALL_NON_MARKET_APPS ويفتح شاشة الأمان · وO+ زي ما هو بالحرف');
