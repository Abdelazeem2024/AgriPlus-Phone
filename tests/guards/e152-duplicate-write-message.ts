/**
 * E152: الكتابة المتطابقة المحجوبة بيقول للمستخدم إنها ما اتسجلتش.
 *
 * العيب اللي اتقاس: الحارس العام (guarded) كان بيبلع الكتابة المتطابقة في نافذة
 * ١٢٠٠ مللي **بصمت** ويرجّع نتيجة الأولى. تحصيلان متطابقان فعلاً في نفس الثانية
 * (٥٠ جنيه مرتين) كان واحد بس يتسجّل والمستخدم ما يعرفش.
 * بعد الإصلاح: التانية لسه محجوبة (ده المقصود)، بس بيظهر تنبيه صريح يقول إنها ما
 * اتسجلتش وإزاي يسجّلها لو كان قاصد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const customer = { id: 'c1', name: 'أحمد', phone: '', address: '', balance: 100, createdAt: '2026-12-13', updatedAt: '2026-12-13' } as any;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ customers: [customer] })));
W().window.confirm = () => true;
const alerts: string[] = [];
W().window.alert = (m: string) => alerts.push(String(m));

const app = await renderApp();
const ctx: any = app.ctx();
const collection = { customerId: 'c1', customerName: 'أحمد', amount: 50, date: '2026-12-13', method: 'cash', notes: '' } as any;

await app.act(async () => {
  ctx.addCollection({ ...collection }, { asAdvance: true });
  ctx.addCollection({ ...collection }, { asAdvance: true }); // نفس الضغطة بالظبط في نفس اللحظة
  await new Promise(r => setTimeout(r, 50));
});
let saved: any = savedData() || {};
assert.strictEqual((saved.collections || []).length, 1, 'التانية محجوبة ⇒ تحصيل واحد (مقصود)');
assert.ok(alerts.some(a => /اتسجلت مرة واحدة/.test(a)),
  'والمستخدم اتبلّغ إن التانية ما اتسجلتش، التنبيهات: ' + JSON.stringify(alerts.slice(0, 2)));

// بعد ما النافذة تعدّي، نفس التحصيل يتسجّل عادي (الحجب مش دائم)
await new Promise(r => setTimeout(r, 1300));
await app.act(async () => {
  ctx.addCollection({ ...collection }, { asAdvance: true });
  await new Promise(r => setTimeout(r, 50));
});
saved = savedData() || {};
assert.strictEqual((saved.collections || []).length, 2, 'بعد النافذة ⇒ التحصيل التاني بيتسجّل، العدد: ' + (saved.collections || []).length);

await app.unmount();
console.log('PASS E152: ضغطتان متطابقتان ⇒ تحصيل واحد + تنبيه «اتسجلت مرة واحدة» · وبعد ١.٣ ثانية نفس التحصيل بيتسجّل');
