/**
 * E159: استيراد نسخة بيانات قديمة ما يغيّرش مدة تجربة **الجهاز**.
 *
 * العيب اللي اتقاس (مراجعة مستقلة، SHA 32c3654b): استيراد نسخة محلية سليمة
 * بعميل واحد ومن غير `trialPeriodDays` (شكل النسخ القديمة) ⇒ الاستيراد قال
 * «تم الاستيراد بنجاح»، والحقل اختفى، والمتبقي بقى ١٠ فوراً على جهاز جديد
 * لسه في الـ٣٠.
 *
 * القاعدة: الاستيراد ما يغيّر مدة تجربة الجهاز في أي اتجاه — لا ينقصها ولا يزوّدها.
 */
import assert from 'node:assert';
import { setupDom, makeData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const storage: any = await import('../../src/db/storage');
const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-12-13T08:00:00.000Z');
const realNow = Date.now;
Date.now = () => now;

function fresh(overrides: any) {
  W().localStorage.clear();
  W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData(overrides)));
}

// ── ١) جهاز جديد (٣٠) + استيراد ملف قديم بلا trialPeriodDays ⇒ يفضل ٣٠ ──
fresh({ trialStart: new Date(now).toISOString(), trialPeriodDays: 30 });
const before1 = storage.getTrialDaysLeft();
assert.strictEqual(before1, 30, 'قبل الاستيراد ٣٠، طلع ' + before1);
const oldFile = JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' }],
  trialStart: '2026-01-01T00:00:00.000Z'
}));
const res1 = await storage.importFromJSON(oldFile);
assert.ok(res1.success !== false, 'الاستيراد عدّى: ' + JSON.stringify(res1));
const after1 = storage.getTrialDaysLeft();
assert.strictEqual(after1, 30, 'بعد استيراد ملف قديم ⇒ لسه ٣٠ (كان ١٠)، طلع ' + after1);
assert.strictEqual(storage.isLicenseValid(), true, 'والترخيص لسه صالح');

// ── ٢) استيراد ملف فيه مدة أقل (١٠) ⇒ ما يقللهاش ───────────────────────
fresh({ trialStart: new Date(now).toISOString(), trialPeriodDays: 30 });
const smaller = JSON.stringify(makeData({
  customers: [{ id: 'c2', name: 'سامي', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' }],
  trialStart: '2026-01-01T00:00:00.000Z',
  trialPeriodDays: 10
}));
const res2 = await storage.importFromJSON(smaller);
assert.ok(res2.success !== false, 'الاستيراد التاني عدّى: ' + JSON.stringify(res2));
const after2 = storage.getTrialDaysLeft();
assert.strictEqual(after2, 30, 'ملف فيه ١٠ ما قلّلش مدة الجهاز (٣٠)، طلع ' + after2);

Date.now = realNow;
console.log('PASS E159: استيراد ملف قديم بلا الحقل ⇒ المتبقي فضل ٣٠ (كان ١٠) · واستيراد ملف فيه ١٠ ⇒ فضل ٣٠');
