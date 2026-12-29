/**
 * E903 (AGP-100): بعد الفتح بالبصمة ورجوع التطبيق من الخلفية — البوابة تقفل،
 * وبتطلب بصمة **جديدة** لما ترجع للواجهة، والرسالة مطابقة للحالة.
 * العيب على r52: relock كان بيحط state='ok' (و'ok' هي اللي بتقع على رسالة
 * «التحقق فشل. جرّب تاني» في الشاشة) وما كانش فيه أي طلب بصمة تاني.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

const W = () => (globalThis as any).window;
const D = () => (globalThis as any).document;

const LOCKED = makeData({
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', biometricLockEnabled: true } as any
});

setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(LOCKED) } });
(globalThis as any).androidBridge = { postMessage: () => {} };
W().androidBridge = (globalThis as any).androidBridge;

const React = await import('react');
const gateMod: any = await import('../../src/components/BiometricGate');
const lockMod: any = await import('../../src/lib/biometricLock');

let verifyCalls = 0;
lockMod.biometricIo.isAvailable = async () => ({ isAvailable: true, biometryType: 3 });
lockMod.biometricIo.verify = async () => { verifyCalls++; return undefined; }; // نجاح

const app = await renderApp(() => React.createElement(gateMod.default, null,
  React.createElement('div', { 'data-testid': 'app' }, 'محتوى البرنامج')));

const content = () => D().querySelector('[data-testid="app"]');
const message = () => (D().querySelector('[data-testid="biometric-message"]')?.textContent || '');

assert.ok(content(), 'بعد التحقق الناجح البرنامج مفتوح');
assert.strictEqual(verifyCalls, 1, 'طلب بصمة واحد عند الفتح');

// ── التطبيق راح للخلفية ───────────────────────────────────────────────
Object.defineProperty(D(), 'hidden', { value: true, configurable: true });
await app.act(async () => {
  D().dispatchEvent(new (W().Event)('visibilitychange'));
  await new Promise(r => setTimeout(r, 30));
});
// ok(!content()) مش strictEqual: تنسيق عنصر DOM في رسالة الفشل بيستهلك الذاكرة (OOM بيخفي السبب)
assert.ok(content() && content().closest('[aria-hidden="true"]'), 'U-10: قفل طبقة تغطية فوق شجرة حية لا فكّها');
assert.strictEqual(verifyCalls, 1, 'وفي الخلفية مفيش طلب بصمة (أندرويد ما بيعرضهاش)');

const bgMsg = message();
assert.ok(!/التحقق فشل/.test(bgMsg), 'رسالة القفل مش رسالة فشل تحقق — ظهر: ' + bgMsg);
assert.ok(/اتقفل|بصمة|الرقم السري/.test(bgMsg), 'والرسالة بتقول إن البرنامج مقفول وطرق الفتح — ظهر: ' + bgMsg);

// ── رجع للواجهة بعد مهلة الإخفاء (U-050): طلب بصمة جديد ─────────────────
const realNow = Date.now;
Date.now = () => realNow() + 31 * 1000;
Object.defineProperty(D(), 'hidden', { value: false, configurable: true });
await app.act(async () => {
  D().dispatchEvent(new (W().Event)('visibilitychange'));
  await new Promise(r => setTimeout(r, 40));
});
Date.now = realNow;
assert.strictEqual(verifyCalls, 2, 'الرجوع للواجهة بعد المهلة بيطلب بصمة جديدة (كان بيفضل على رسالة الفشل)');
assert.ok(content(), 'وبعد البصمة البرنامج بيفتح تاني');

await app.unmount();
console.log('PASS E903: relock بيقفل البوابة برسالة صح، وبيطلب بصمة جديدة لما التطبيق يرجع للواجهة');
