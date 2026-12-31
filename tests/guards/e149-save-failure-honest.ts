/**
 * E149: saveData ترد بصدق لما الكتابة تفشل.
 *
 * العيب اللي اتقاس: الكتابة المحلية كانت بتفشل (مساحة ممتلئة/تخزين مقفول)،
 * الفشل بيتسجّل في lastSaveFailure، و`saveData` **بترجع true** — فالمتصل مايعرفش.
 * بعد الإصلاح: الكتابة المحلية الفاشلة ⇒ false، والمتجر بيطلّع تنبيه للمستخدم
 * حتى من مسار ما بيقراش القيمة الراجعة.
 *
 * طريقة محاكاة فشل الكتابة: تعطيل JSON.stringify (اللي بيمسك مساحة/دائرة/بايتات
 * غير قابلة للتحويل) — أصدق من محاولة استبدال setItem بتاع jsdom.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const storage: any = await import('../../src/db/storage');
const data = makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '', address: '', balance: 0, createdAt: '2026-12-13', updatedAt: '2026-12-13' }]
});

// ── ١) الحفظ ناجح ⇒ true ومفيش فشل مسجَّل ────────────────────────────────
const ok = storage.saveData(data);
assert.strictEqual(ok, true, 'حفظ ناجح ⇒ true، طلع ' + ok);
assert.strictEqual(storage.getLastSaveFailure(), null, 'مفيش فشل مسجَّل بعد حفظ ناجح');

// ── ٢) الكتابة المحلية بتفشل ⇒ false + الفشل مسجَّل ─────────────────────
const realStringify = JSON.stringify;
(W().JSON as any).stringify = () => { throw new Error('QuotaExceededError'); };
let failedReturn: any = null;
let failedThrew = '';
try {
  failedReturn = storage.saveData({ ...data, customers: [...data.customers, { id: 'c2', name: 'سامي', phone: '', address: '', balance: 0, createdAt: '2026-12-13', updatedAt: '2026-12-13' }] });
} catch (e: any) {
  failedThrew = String(e?.message || e);
}
(W().JSON as any).stringify = realStringify;

assert.strictEqual(failedThrew, '', 'saveData مابترميش استثناء — بترجع قيمة');
assert.strictEqual(failedReturn, false, 'كتابة محلية فاشلة ⇒ false (كانت بترجع true)، طلعت ' + failedReturn);
const failure = storage.getLastSaveFailure();
assert.ok(failure && /تعذّر حفظ/.test(String(failure.message || '')),
  'الفشل متسجَّل برسالة للمستخدم: ' + JSON.stringify(failure));

// ── ٣) الحفظ رجع يشتغل ⇒ true والفشل بيتشال ─────────────────────────────
const okAgain = storage.saveData(data);
assert.strictEqual(okAgain, true, 'بعد ما الكتابة رجعت ⇒ true');

// ── ٤) المتجر: تنبيه للمستخدم لما الحفظ يفشل ───────────────────────────
setupDom({});
W().window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({})));
const alerts: string[] = [];
W().window.alert = (m: string) => alerts.push(String(m));
W().window.confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();
(W().JSON as any).stringify = () => { throw new Error('QuotaExceededError'); };
await app.act(async () => {
  ctx.addCustomer({ name: 'عميل جديد', phone: '', address: '', balance: 0 } as any);
  await new Promise(r => setTimeout(r, 40));
});
(W().JSON as any).stringify = realStringify;
assert.ok(alerts.some(a => /تعذّر الحفظ|تعذّر حفظ البيانات/.test(a)),
  'المتجر بيعرّف المستخدم إن الحفظ فشل، التنبيهات: ' + JSON.stringify(alerts.slice(0, 2)));
await app.unmount();

console.log('PASS E149: حفظ ناجح=true · كتابة فاشلة=false (كانت true) والفشل متسجَّل · رجوع الحفظ=true · والمتجر بينبّه المستخدم');
