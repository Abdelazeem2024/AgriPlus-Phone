/**
 * E904 (AGP-094): فحص تحديث واحد في اللحظة.
 * العيب على r52: فتح التطبيق + رجوع الاتصال + مؤقت ٦ ساعات كانوا بيعملوا فحصين
 * متوازيين (maxInFlight 2) — طلبان للسيرفر وتنزيلان محتملان.
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

setupDom({});
const au: any = await import('../../src/lib/appUpdate');

assert.strictEqual(typeof au.isUpdateCheckInFlight, 'function', 'فيه مقياس للفحص الشغال');
assert.strictEqual(au.isUpdateCheckInFlight(), false, 'قبل أي فحص: مفيش فحص شغال');

const NOW = new Date('2026-12-15T10:00:00Z');
let concurrent = 0;
let maxConcurrent = 0;
let runs = 0;
const check = async () => {
  runs++;
  concurrent++;
  maxConcurrent = Math.max(maxConcurrent, concurrent);
  await new Promise(r => setTimeout(r, 40));
  concurrent--;
  return { state: 'none', reason: 'مفيش تحديث' } as any;
};

// نداءان في نفس اللحظة: فتح التطبيق + رجوع الاتصال
const [a, b] = await Promise.all([
  au.runUpdateCheckWithSchedule({ currentVersionCode: 1070040, now: NOW, check }),
  au.runUpdateCheckWithSchedule({ currentVersionCode: 1070040, now: NOW, check, force: true })
]);

assert.strictEqual(maxConcurrent, 1,
  'مايكونش فيه أكتر من فحص واحد شغال — أقصى تزامن مقاس: ' + maxConcurrent + ' (كان 2)');
assert.strictEqual(runs, 1, 'السيرفر اتضرب مرة واحدة بس — عدد الفحوص: ' + runs);
assert.ok(a.coalesced === true || b.coalesced === true, 'النداء التاني انضم للفحص الشغال بدل ما يفتح واحد جديد');
assert.strictEqual(au.isUpdateCheckInFlight(), false, 'القفل اتحرر بعد ما الفحص خلص');

// وبعد ما يخلص، فحص جديد بيشتغل عادي (القفل ما بيسدّش الطريق)
(globalThis as any).localStorage.removeItem('agri-update-last-check');
const third = await au.runUpdateCheckWithSchedule({ currentVersionCode: 1070040, now: NOW, check });
assert.strictEqual(runs, 2, 'فحص جديد بعد الخلاص بيتنفّذ');
assert.strictEqual(third.marked, true, 'وبيتسجّل');

// ولما الفحص يرمي، القفل بيتحرر برضه
(globalThis as any).localStorage.removeItem('agri-update-last-check');
let threw = '';
try {
  await au.runUpdateCheckWithSchedule({
    currentVersionCode: 1070040, now: NOW,
    check: async () => { throw new Error('السيرفر وقع'); }
  });
} catch (e: any) { threw = String(e?.message || e); }
assert.strictEqual(threw, 'السيرفر وقع', 'الخطأ بيطلع للمستدعي');
assert.strictEqual(au.isUpdateCheckInFlight(), false, 'والقفل اتحرر حتى بعد خطأ');

console.log('PASS E904: فحص تحديث واحد في اللحظة — النداء التاني بينضم مش بيفتح فحص متوازي، والقفل بيتحرر في كل الحالات');
