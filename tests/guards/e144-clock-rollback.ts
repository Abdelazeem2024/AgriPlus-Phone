/**
 * E144: ترجيع ساعة الجهاز مايمدّدش التجربة ومايرجّعش الترخيص.
 *
 * كان مقاس عند المراجعة: تجربة بدأت يوم ١١ + رجّعت الساعة ٥ أيام ⇒
 * `daysLeft=4 · licenseValid=true`. الحماية دلوقتي: أقصى وقت شوفناه + أقصى
 * أيام استُهلكت بيتسجلوا، والأيام المستهلكة بتاخد الأكبر.
 */
import assert from 'node:assert';
import { setupDom, makeData, STORAGE_KEY } from './lib/harness';

setupDom({});
const DAY = 24 * 60 * 60 * 1000;
const storage: any = await import('../../src/db/storage');
const W = () => (globalThis as any);

const start = Date.parse('2026-12-11T08:00:00.000Z');
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ trialStart: new Date(start).toISOString() })));
W().localStorage.removeItem('agri-plus-clock-mark');

const realNow = Date.now;
let fake = start + 2 * DAY;
Date.now = () => fake;

const d2 = storage.getTrialDaysLeft();
const v2 = storage.isLicenseValid();
assert.strictEqual(d2, 28, 'يوم ٢ من تجربة ٣٠ يوم ⇒ ٢٨ متبقية، طلع ' + d2);
assert.strictEqual(v2, true, 'لسه في التجربة');

// ── ترجيع الساعة ٥ أيام (يوم ٢ ⇒ يوم -٣) ────────────────────────────────
fake = start - 3 * DAY;
const dBack = storage.getTrialDaysLeft();
const vBack = storage.isLicenseValid();
assert.ok(dBack <= d2, 'ترجيع الساعة مايزوّدش الأيام: قبل ' + d2 + ' بعده ' + dBack);
assert.strictEqual(vBack, true, 'لسه داخل التجربة (مافيش مكسب)');

// ── التجربة خلصت، وبعدين الساعة ترجع لورا: ما ترجعش صلاحية ─────────────
fake = start + 31 * DAY;
const dExpired = storage.getTrialDaysLeft();
assert.strictEqual(dExpired, 0, 'يوم ٣١ ⇒ صفر أيام، طلع ' + dExpired);
assert.strictEqual(storage.isLicenseValid(), false, 'التجربة خلصت ⇒ الترخيص غير صالح');

fake = start + 1 * DAY;
const dRollback = storage.getTrialDaysLeft();
assert.strictEqual(dRollback, 0, 'بعد ترجيع الساعة ١٠ أيام الأيام فضلت صفر، طلعت ' + dRollback);
assert.strictEqual(storage.isLicenseValid(), false, 'ترجيع الساعة مايرجّعش الصلاحية');

// ── التسامح: ترجيع ساعة دقايق (توقيت شبكة) مايعاقبش المستخدم ────────────
W().localStorage.removeItem('agri-plus-clock-mark');
fake = start + 1 * DAY;
const t0 = storage.getTrialDaysLeft();
fake = start + 1 * DAY - 60 * 1000; // دقيقة لورا
const t1 = storage.getTrialDaysLeft();
assert.strictEqual(t1, t0, 'ترجيع دقيقة مايغيّرش الحساب: ' + t0 + ' ⇒ ' + t1);

Date.now = realNow;
console.log('PASS E144: ترجيع الساعة مايزوّدش أيام التجربة ومايرجّعش الترخيص المنتهي (يوم٢=28، ترجيع⇒28، منتهي⇒0، ترجيع⇒0)');
