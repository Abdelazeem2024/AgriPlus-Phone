/**
 * E155: كشف التلاعب الخفيف — يلاحظ وينبّه، ومستحيل يمنع التفعيل أو يقفل البرنامج.
 *
 * قرار المالك (١٣ ديسمبر): (أ) مقارنة النسخة ببيان التحديث، و(ب) إشارة تعديل
 * تاريخ بداية التجربة — **تنبيه وتسجيل بس**، وبدون قفل.
 * شرط مهم: مفيش بيان ⇒ مفيش تحذير خالص (الإنذار الكاذب بيعلّم العميل يتجاهل).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const ig: any = await import('../../src/lib/integrity');
const DAY = 24 * 60 * 60 * 1000;
const firstSeen = Date.parse('2026-12-13T08:00:00Z');

// ── (أ) النسخة مقابل البيان ─────────────────────────────────────────────
assert.strictEqual(ig.versionSignal(1070060, null), null, 'مفيش بيان ⇒ مفيش تحذير');
assert.strictEqual(ig.versionSignal(1070060, { versionCode: 1070070, version: '1.7.7' }), null,
  'البيان أحدث ⇒ «فيه تحديث متاح»، مش مشكلة');
const older = ig.versionSignal(1070070, { versionCode: 1070060, version: '1.7.6' });
assert.ok(older && older.kind === 'version' && older.severity === 'warn',
  'البيان أقدم من النسخة ⇒ إشارة، طلع ' + JSON.stringify(older));

// ── (ب) تاريخ بداية التجربة ─────────────────────────────────────────────
assert.strictEqual(ig.trialStartSignal(new Date(firstSeen).toISOString(), firstSeen), null,
  'نفس اللحظة ⇒ مفيش إشارة');
const hours = ig.trialStartSignal(new Date(firstSeen + 10 * 60 * 60 * 1000).toISOString(), firstSeen);
assert.ok(hours && hours.severity === 'info' && /ساعات/.test(hours.message),
  'فرق ساعات ⇒ «يمكن تعديل وقت» (info)، طلع ' + JSON.stringify(hours));
const months = ig.trialStartSignal(new Date(firstSeen + 90 * DAY).toISOString(), firstSeen);
assert.ok(months && months.severity === 'warn' && /تعديل في ملف البيانات/.test(months.message),
  'فرق شهور ⇒ «تعديل ملف» (warn) بنص مختلف، طلع ' + JSON.stringify(months));

// ── مفيش قفل: الترخيص والأيام ما بيتغيّروش بوجود الإشارة ────────────────
setupDom({});
const storage: any = await import('../../src/db/storage');
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({
  trialStart: new Date(firstSeen + 90 * DAY).toISOString(), trialPeriodDays: 30
})));
Date.now = () => firstSeen + 91 * DAY;
const daysWithSignal = storage.getTrialDaysLeft();
const validWithSignal = storage.isLicenseValid();
assert.strictEqual(daysWithSignal, 29, 'الأيام محسوبة عادي مع وجود إشارة (٣٠−١=٢٩)، طلعت ' + daysWithSignal);
assert.strictEqual(validWithSignal, true, 'الترخيص لسه صالح — الإشارة مابتمنعش حاجة');

// ── التنبيه في الإعدادات + التسجيل في التدقيق مرة واحدة ─────────────────
const fs = await import('node:fs');
const settings = fs.readFileSync('src/pages/Settings.tsx', 'utf8');
assert.ok(/integrityNotes\.map/.test(settings), 'الإعدادات بتعرض نصوص الإشارات');
assert.ok(/البرنامج شغال عادي والتفعيل مفتوح/.test(settings), 'النص بيقول صريح إن مفيش منع');
assert.ok(/recordIntegritySignal\(x\.kind/.test(settings), 'الإشارة بتتسجّل في التدقيق');
const store = fs.readFileSync('src/store/AppContext.tsx', 'utf8');
assert.ok(/addAudit\('integrity_signal'/.test(store), 'سطر التدقيق موجود');
assert.ok(/map\[kind\] === today/.test(store), 'التسجيل مرة واحدة في اليوم لكل نوع');

await (async () => {
  // مفيش أي استدعاء لمنع التفعيل أو قفل من داخل وحدة الكشف
  const integrity = fs.readFileSync('src/lib/integrity.ts', 'utf8');
  assert.ok(!/return false|throw new Error\('قفل|block/i.test(integrity), 'وحدة الكشف مابترميش ولا بتمنع');
})();

console.log('PASS E155: مفيش بيان=مفيش تحذير · بيان أحدث=تحديث متاح · بيان أقدم=إشارة · ساعات=info وشهور=warn · والأيام ٢٩ والترخيص صالح مع وجود الإشارة');
