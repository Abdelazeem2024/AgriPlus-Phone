/** E982 (U-081): خصوصية GitHub — force ما بيتخطاش backoff/فاصل أدنى،
 *  طلبات بلا معرّفات، بيان خصوصية صريح، وإيقاف فحص تلقائي بقرار مالك. */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom } from './lib/harness';

setupDom({});
const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const au: any = await import('../../src/lib/appUpdate');
const ls: any = (globalThis as any).localStorage;
const H = 3600 * 1000;
const t0 = new Date('2026-12-16T10:00:00Z');
let calls = 0;
const offlineCheck = async () => { calls++; return { state: 'none', offline: true, reason: 'شبكة' }; };
const okCheck = async () => { calls++; return { state: 'none' }; };

// فشل شبكة ⇒ backoff، وforce (رجوع اتصال متكرر) ما بيخترقوش
ls.clear(); calls = 0;
await au.runUpdateCheckWithSchedule({ currentVersionCode: 1, now: t0, check: offlineCheck });
assert.strictEqual(calls, 1, 'محاولة أولى');
for (const minutes of [1, 5, 30, 59]) {
  const res = await au.runUpdateCheckWithSchedule({
    currentVersionCode: 1, now: new Date(t0.getTime() + minutes * 60 * 1000), force: true, check: offlineCheck
  });
  assert.strictEqual(res.outcome, null, `force بعد ${minutes} دقيقة محجوب بالـbackoff`);
}
assert.strictEqual(calls, 1, 'رجوع الاتصال المتكرر ما عملش طلبات إضافية');
await au.runUpdateCheckWithSchedule({
  currentVersionCode: 1, now: new Date(t0.getTime() + 61 * 60 * 1000), force: true, check: offlineCheck
});
assert.strictEqual(calls, 2, 'بعد انتهاء backoff المحاولة بتمشي');
const sched = JSON.parse(ls.getItem('agri-update-schedule-v1'));
assert.ok(sched.nextAttemptAt - (t0.getTime() + 61 * 60 * 1000) >= 4 * H - 1000, 'backoff بيتصاعد (ساعة ثم ٤)');

// نجاح ⇒ فاصل أدنى ٦ ساعات حتى مع force، ويومي في العادي
ls.clear(); calls = 0;
await au.runUpdateCheckWithSchedule({ currentVersionCode: 1, now: t0, check: okCheck });
assert.strictEqual(calls, 1);
await au.runUpdateCheckWithSchedule({ currentVersionCode: 1, now: new Date(t0.getTime() + 2 * H), force: true, check: okCheck });
assert.strictEqual(calls, 1, 'force داخل الفاصل الأدنى محجوب');
await au.runUpdateCheckWithSchedule({ currentVersionCode: 1, now: new Date(t0.getTime() + 7 * H), force: true, check: okCheck });
assert.strictEqual(calls, 2, 'force بعد الفاصل الأدنى بيختصر انتظار اليوم');
await au.runUpdateCheckWithSchedule({ currentVersionCode: 1, now: new Date(t0.getTime() + 8 * H), check: okCheck });
assert.strictEqual(calls, 2, 'الفحص العادي يومي');

// إيقاف تلقائي بقرار مالك
au.setAutoUpdateCheckEnabled(false);
assert.strictEqual(au.autoUpdateCheckEnabled(), false);
assert.strictEqual(await au.runDailyUpdateCheck(1, new Date(t0.getTime() + 48 * H), { force: true }), null,
  'فحص تلقائي موقوف = صفر اتصال');
au.setAutoUpdateCheckEnabled(true);
assert.strictEqual(au.autoUpdateCheckEnabled(), true);

// قرار مالك 2026-12-17: لا شرح داخل البرنامج — البيان الطويل اتشال من
// الإعدادات، وسلوك الخصوصية نفسه (صفر معرّفات/فاصل/إيقاف) كما هو بالحرف.
assert.strictEqual(au.UPDATE_PRIVACY_NOTICE, undefined, 'مفيش بيان شرح في الكود');
const src = read('src/lib/appUpdate.ts');
const fetches = src.match(/fetch\([^)]*\)/g) || [];
assert.ok(fetches.length >= 3 && fetches.every((f: string) => f.includes("credentials: 'omit'") && f.includes("referrerPolicy: 'no-referrer'")),
  'كل طلبات التحديث بلا cookies ولا referrer');
assert.ok(!/fetch\([^)]*\b(machineId|deviceId|licenseCode|shopName)\b/i.test(src), 'مفيش معرّف محل/جهاز في أي طلب');
const settings = read('src/pages/Settings.tsx');
// U-21 (نص المالك حرفيًا): لا مفتاح تحديث تلقائي ولا عنوان شرح —
// «البحث عن تحديثات» ⇒ «جاري البحث» ⇒ أحدث نسخة / سؤال موافق/لاحقًا بس.
assert.ok(!settings.includes('update-privacy-notice')
  && !settings.includes('auto-update-check-toggle')
  && !settings.includes('التحديث التلقائي'),
  'U-21: الإعدادات بلا مفتاح/عنوان تحديث تلقائي وبلا شرح');
for (const exact of ['البحث عن تحديثات', "'جاري البحث'",
  "none: 'أنت على أحدث نسخة من البرنامج'", 'يوجد تحديث، هل تريد التحديث الآن؟',
  'data-testid="check-for-updates"', 'data-testid="update-confirm"',
  'data-testid="update-later"'])
  assert.ok(settings.includes(exact), 'U-21: موجود حرفيًا: ' + exact);
assert.ok(/>\s*موافق\s*</.test(settings) && />\s*لاحقًا\s*</.test(settings),
  'U-21: موافق/لاحقًا حرفيًا');
assert.ok(settings.includes('runUpdateFlow(false)') && settings.includes('runUpdateFlow(true)'),
  'U-21: فحص أولاً، والتنزيل/التثبيت بعد موافق بس');
const app = read('src/App.tsx');
assert.ok(!app.includes('run(true)') && app.includes('run(false)'), 'حدث online ما بيفرضش فحصًا فوريًا');

console.log('PASS E982: force محجوب بالـbackoff والفاصل الأدنى + طلبات صفر معرّفات + U-21 نص المالك حرفيًا بلا مفتاح تحديث تلقائي + إيقاف داخلي بقرار مالك');
