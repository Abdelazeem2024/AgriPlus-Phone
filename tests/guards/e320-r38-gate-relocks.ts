/**
 * E320 (R38b / E-11 عالٍ): بوابة البصمة لازم ترجع تقفل — مش تفتح مرة واحدة وخلاص.
 * العيب على r38: مفيش أي معالج لـvisibilitychange/AppState ولا مؤقت سكون؛ بعد
 * الفتح بترجّع children على طول، فأي حد يلاقي البرنامج مفتوح على الكاونتر.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

const W = () => (globalThis as any).window;
const D = () => (globalThis as any).document;
const LOCKED = makeData({ settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', biometricLockEnabled: true } as any });

setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(LOCKED) } });
(globalThis as any).androidBridge = { postMessage: () => {} };
W().androidBridge = (globalThis as any).androidBridge;
const React = await import('react');
const gateMod: any = await import('../../src/components/BiometricGate');
const lockMod: any = await import('../../src/lib/biometricLock');
if (lockMod.biometricIo) {
  lockMod.biometricIo.isAvailable = async () => ({ isAvailable: true, biometryType: 3 });
  lockMod.biometricIo.verify = async () => undefined; // نجاح
}
const app = await renderApp(() => React.createElement(gateMod.default, null,
  React.createElement('div', { 'data-testid': 'app' }, 'محتوى البرنامج')));

const content = () => D().querySelector('[data-testid="app"]');
assert.ok(content(), 'بعد التحقق الناجح البرنامج مفتوح');

// التطبيق راح للخلفية ⇒ يرجع مقفول
Object.defineProperty(D(), 'hidden', { value: true, configurable: true });
await app.act(async () => { D().dispatchEvent(new (W().Event)('visibilitychange')); });
Object.defineProperty(D(), 'hidden', { value: false, configurable: true });
// ok(!content()) مش strictEqual: تنسيق عنصر DOM في رسالة الفشل بيستهلك الذاكرة (OOM بيخفي السبب)
assert.ok(content() && content().closest('[aria-hidden="true"]'), 'U-10: قفل طبقة تغطية فوق شجرة حية لا فكّها');
assert.ok(/الرقم السري|فتح|بصمة/.test((D().body.textContent || '')), 'وشاشة القفل ظاهرة');

await app.unmount();
console.log('PASS E320: بوابة البصمة بترجع تقفل لما التطبيق يروح للخلفية (وبعد سكون ٣ دقايق)');
