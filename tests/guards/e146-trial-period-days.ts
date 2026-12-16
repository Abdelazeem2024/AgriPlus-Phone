/**
 * E146: مدة التجربة ٣٠ يوم للجهاز الجديد، ومن غير هدية للقديم.
 *
 * قرار المالك (١٣ ديسمبر): التجربة في الهاتف تبقى ٣٠ يوم زي الكمبيوتر — بس أي
 * جهاز عنده بيانات من قبل التغيير ما ياخدش ٢٠ يوم زيادة.
 * التنفيذ: `trialPeriodDays` بيتكتب وقت إنشاء البيانات (٣٠). بيانات قديمة مفيهاش
 * الحقل ⇒ ١٠ (fallback)، فالمتبقي = ١٠ − المستهلك.
 *
 * ليه الحارس بيشغّل كل حالة في عملية فرعية: وحدة `storage` بتحتفظ بذاكرة داخلية
 * (memoryCache) بين الحالات، فالحالة التانية كانت بتقرا بيانات الأولى. مفيش
 * «باب للاختبار» في كود الإنتاج عشان نصفّرها — كل حالة في عملية نضيفة.
 */
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';

const CASE = process.env.E146_CASE || '';

if (CASE) {
  // ── وضع الحالة الواحدة (عملية فرعية) ──────────────────────────────────
  const { setupDom, makeData, STORAGE_KEY } = await import('./lib/harness');
  setupDom({});
  const DAY = 24 * 60 * 60 * 1000;
  const storage: any = await import('../../src/db/storage');
  const W = () => (globalThis as any);
  const start = Date.parse('2026-12-13T08:00:00.000Z');
  const realNow = Date.now;
  const plan: Record<string, { data: any; now: number; rollbackTo?: number }> = {
    // ١) جهاز جديد: ٣٠ يوم
    '1': { data: { trialStart: new Date(start).toISOString(), trialPeriodDays: 30 }, now: start + 60_000 },
    // ٢) قديم بدأ من ٤ أيام ومفيهوش الحقل ⇒ ٢٦ (٣٠ − ٤)
    '2': { data: { trialStart: new Date(start - 4 * DAY).toISOString() }, now: start },
    // ٣) قديم بدأ من ٣٥ يوم ⇒ ٠ ومقفول
    '3': { data: { trialStart: new Date(start - 35 * DAY).toISOString() }, now: start },
    // ٤) قديم منتهي + ترجيع الساعة ٥ أيام ⇒ يفضل ٠ ومقفول
    '4': { data: { trialStart: new Date(start - 35 * DAY).toISOString() }, now: start, rollbackTo: start - 5 * DAY },
    // ٥) قديم في أول يومه (مفيش حقل) ⇒ ٣٠
    '5': { data: { trialStart: new Date(start).toISOString() }, now: start + 60_000 }
  };
  const p = plan[CASE];
  W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData(p.data)));
  Date.now = () => p.now;
  const first = { left: storage.getTrialDaysLeft(), valid: storage.isLicenseValid() };
  let after: any = null;
  if (p.rollbackTo) {
    Date.now = () => p.rollbackTo!;
    after = { left: storage.getTrialDaysLeft(), valid: storage.isLicenseValid() };
  }
  Date.now = realNow;
  console.log('RESULT ' + JSON.stringify({ case: CASE, first, after }));
  process.exit(0);
}

// ── وضع المنسّق: كل حالة في عملية لوحدها ─────────────────────────────────
const self = process.argv[1];
function runCase(id: string): { first: { left: number; valid: boolean }; after: any } {
  const out = execFileSync('npx', ['tsx', self], {
    env: { ...process.env, E146_CASE: id },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const line = out.split('\n').find(l => l.startsWith('RESULT '));
  assert.ok(line, 'الحالة ' + id + ' ما رجّعتش نتيجة');
  return JSON.parse(String(line).slice(7));
}

const c1 = runCase('1');
assert.strictEqual(c1.first.left, 30, 'جديد ⇒ ٣٠ يوم، طلع ' + c1.first.left);
assert.strictEqual(c1.first.valid, true, 'جديد ⇒ الترخيص صالح');

const c2 = runCase('2');
assert.strictEqual(c2.first.left, 26, 'قديم ٤ أيام ⇒ ٢٦ متبقي (قاعدة ٣٠ يوم)، طلع ' + c2.first.left);

const c3 = runCase('3');
assert.strictEqual(c3.first.left, 0, 'قديم ٣٥ يوم ⇒ ٠، طلع ' + c3.first.left);
assert.strictEqual(c3.first.valid, false, 'قديم ٣٥ يوم ⇒ الترخيص مقفول');

const c4 = runCase('4');
assert.strictEqual(c4.first.left, 0, 'منتهي قبل الترجيع ⇒ ٠');
assert.strictEqual(c4.after.left, 0, 'بعد ترجيع الساعة ٥ أيام ⇒ ٠ (مافتحش)، طلع ' + c4.after.left);
assert.strictEqual(c4.after.valid, false, 'وبعد الترجيع الترخيص لسه مقفول');

const c5 = runCase('5');
assert.strictEqual(c5.first.left, 30, 'قديم في أول يومه ⇒ ٣٠ (قاعدة المراجع)، طلع ' + c5.first.left);

console.log('PASS E146: جديد=30 · قديم ٤ أيام=26 · قديم ٣٥ يوم=0 ومقفول · منتهي+ترجيع=0 · قديم أول يوم=30');
