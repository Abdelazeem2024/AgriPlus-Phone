/**
 * E906 (AGP-092): إشعار التحديث ليه إجراء، والمستخدم يقدر يتخطى إصدار.
 * العيب على r52: الحمولة {title, body, id} بس — الضغط على الإشعار ما بيعملش
 * أي حاجة، وdismissVersion مالهاش أي مستدعي في الشاشة.
 */
import assert from 'node:assert';
import fs from 'node:fs';

const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// ── ١) الجافا: الإشعار بيفتح البرنامج وله زر إجراء ────────────────────
const java = read('android/app/src/main/java/com/agriplus/app/UpdateInstallerPlugin.java');
assert.ok(/private PendingIntent appLaunchIntent\(int requestCode\)/.test(java), 'فيه بناء نية فتح البرنامج');
assert.ok(/getLaunchIntentForPackage\(getContext\(\)\.getPackageName\(\)\)/.test(java),
  'النية بتفتح حزمتنا هي');
assert.ok(/setContentIntent\(openApp\)/.test(java), 'الإشعار ليه إجراء عند الضغط (كان بلا أي إجراء)');
assert.ok(/addAction\(0,\s*"تحديث الآن",\s*openApp\)/.test(java), 'وفيه زر «تحديث الآن» ظاهر');
assert.ok(/FLAG_IMMUTABLE/.test(java), 'وPendingIntent آمن (IMMUTABLE)');

// ── ٢) الجافاسكربت: الحمولة بتحمل رقم الإصدار ─────────────────────────
const au = read('src/lib/appUpdate.ts');
assert.ok(/notify\(options: \{ title: string; body: string; id: number; versionCode: number \}\)/.test(au),
  'نوع الحمولة فيها versionCode — مش {title, body, id} بس');
assert.ok(/updateInstallerIo\.notify\(\{[\s\S]{0,400}versionCode: outcome\.manifest\.versionCode/.test(au),
  'والنداء الفعلي بيبعت رقم الإصدار');

// ── ٣) dismissVersion بقى ليها مستدعي في الشاشة ───────────────────────
assert.ok(/export function dismissVersion\(versionCode: number\): void/.test(au), 'dismissVersion موجودة');
const settings = read('src/pages/Settings.tsx');
assert.ok(/au\.dismissVersion\(updateVersion\)/.test(settings),
  'شاشة الإعدادات بتسجّل تخطي الإصدار (كانت بلا مستدعي)');
assert.ok(/تخطي الإصدار ده/.test(settings), 'وفيه زرار ظاهر للمستخدم');
assert.ok(/updateVersion/.test(settings), 'والزرار مربوط برقم الإصدار المعروض');

// ── ٤) الإشعار لسه مرة واحدة لكل إصدار (ما اتكسرش) ────────────────────
assert.ok(/!wasNotified\(outcome\.manifest\.versionCode\)/.test(au), 'شرط «متبلَّغ عنه قبل كده» لسه موجود');

console.log('PASS E906: الإشعار بيفتح البرنامج وله زر إجراء، والحمولة فيها رقم الإصدار، وdismissVersion موصولة بزرار «تخطي الإصدار»');
