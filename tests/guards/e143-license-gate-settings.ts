/**
 * E143: الترخيص المنتهي مايقفلش شاشة الإعدادات ولا مكان إدخال الكود.
 *
 * طلب المالك (١٣ ديسمبر): العميل اللي الترخيص بتاعه انتهى لازم يقدر يدخل كود
 * التفعيل. البوابة في `App.tsx` بتحجب كل الشاشات عند انتهاء الترخيص **إلا**
 * `/settings`، والحارس ده بيقيسها على التطبيق الحقيقي:
 *  - تجربة منتهية على `/` ⇒ رسالة الانتهاء ظاهرة (البرنامج مقفول فعلاً).
 *  - تجربة منتهية على `/settings` ⇒ شاشة الإعدادات بتفتح، وخانة كود التفعيل
 *    وزرار التفعيل موجودين (يعني العميل يقدر يدفع ويفعّل).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

const W = () => (globalThis as any).window;
const D = () => (globalThis as any).document;

// تجربة بدأت سنة ٢٠٢٠ ⇒ منتهية
const expired = makeData({
  trialStart: '2020-01-01T00:00:00.000Z',
  license: { activated: false, type: 'trial', machineId: '' }
});

async function renderAt(path: string) {
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(expired) } });
  W().alert = () => {};
  W().confirm = () => true;
  const React = await import('react');
  const { MemoryRouter } = await import('react-router-dom');
  const { default: App } = await import('../../src/App');
  const Wrap = () => React.createElement(MemoryRouter, { initialEntries: [path] }, React.createElement(App));
  const app = await renderApp(Wrap);
  // شاشة البداية (Splash) بتاخد ١٥٠٠ + ٣٠٠ مللي — نستنى تعديها
  const { act } = await import('react');
  await act(async () => { await new Promise(r => setTimeout(r, 2200)); });
  return app;
}

// ── ١) شاشة عادية: البرنامج مقفول ──────────────────────────────────────
let app = await renderAt('/');
const lockedText = (D().body.textContent || '');

assert.ok(lockedText.includes('انتهت الفترة التجريبية') || lockedText.includes('انتهت صلاحية'),
  'شاشة عادية بترخيص منتهي: رسالة الانتهاء ظاهرة');
await app.unmount();

// ── ٢) الإعدادات: بتفتح وفيها مكان إدخال الكود ─────────────────────────
app = await renderAt('/settings');
const settingsText = (D().body.textContent || '');
assert.ok(!settingsText.includes('انتهت صلاحية الاستخدام'),
  'شاشة الإعدادات مش مقفولة بترخيص منتهي (مفيش رسالة الحجب)');
const inputs = [...D().querySelectorAll('input')];
const codeInput = inputs.find((i: any) =>
  String(i.placeholder || '').includes('كود') || String(i.value || '').includes('AGRI'));
assert.ok(codeInput || settingsText.includes('كود التفعيل'),
  'مكان إدخال كود التفعيل موجود في الإعدادات، الخانات: ' + JSON.stringify(inputs.map((i: any) => i.placeholder).slice(0, 12)));
const activateBtn = [...D().querySelectorAll('button')].find((b: any) =>
  /تفعيل/.test(String(b.textContent || '')));
assert.ok(activateBtn, 'وزرار التفعيل موجود');
await app.unmount();

console.log('PASS E143: الترخيص المنتهي بيقفل الشاشات العادية ويسيب /settings مفتوحة بخانة كود التفعيل وزراره');
