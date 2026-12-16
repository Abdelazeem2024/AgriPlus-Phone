/**
 * E319 (R38b / D-13 + D-14): بيانات قديمة بلا `trialPeriodDays` تاخد ٣٠ يوم
 * مش ١٠ — والعيل الجديد على سطح المكتب ما ياخدش ١٠ بدل ٣٠.
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';

const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();

function trialLeft(mutate: (d: any) => void) {
  setupDom({ storage: {} });
  return import('../../src/db/storage').then(storage => {
    const d: any = makeData({ license: { activated: false, type: 'trial' } as any });
    d.trialStart = daysAgo(5);
    delete d.trialPeriodDays;
    mutate(d);
    storage.restoreMemoryCache(null as any);
    (globalThis as any).window.localStorage.setItem('agri-plus-data', JSON.stringify(d));
    storage.loadData();
    return storage.getTrialDaysLeft();
  });
}

(async () => {
  // ١) قديم بلا الحقل، بدأ من ٥ أيام ⇒ ٢٥ (٣٠ − ٥)
  assert.strictEqual(await trialLeft(() => {}), 25, 'بيانات قديمة بلا trialPeriodDays ⇒ ٣٠ − ٥ = ٢٥');
  // ٢) قديم بلا الحقل، بدأ من ٢٠ يوم ⇒ ١٠
  assert.strictEqual(await trialLeft((d) => { d.trialStart = daysAgo(20); }), 10, 'بدأ من ٢٠ ⇒ باقي ١٠');
  // ٣) قديم بلا الحقل، بدأ من ٤٠ يوم ⇒ ٠ (خلصت بحق)
  assert.strictEqual(await trialLeft((d) => { d.trialStart = daysAgo(40); }), 0, 'بدأ من ٤٠ ⇒ ٠ (خلصت بحق)');
  // ٤) الحقل موجود بـ٣٠ ⇒ نفس الحساب
  assert.strictEqual(await trialLeft((d) => { d.trialStart = daysAgo(5); d.trialPeriodDays = 30; }), 25, 'الحقل ٣٠ ⇒ ٢٥');
  console.log('PASS E319: البيانات القديمة بلا trialPeriodDays بتاخد ٣٠ يوم من trialStart — مش صفر ولا ١٠');
})();
