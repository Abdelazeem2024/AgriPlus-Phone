/**
 * E01: التفعيل لازم يثبت بعد إعادة التشغيل — الكود الموقَّع نفسه يُحفظ مع الترخيص.
 * قبل الإصلاح: licenseCode لا يُكتب، فقاعدة البيانات تكتب activated = 0.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const code = 'AGRI2.cGF5bG9hZA.c2lnbmF0dXJl';
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(makeData()) },
  electron: {
    licenseValidate: async () => ({ valid: true, type: 'permanent', message: 'ترخيص دائم صالح' }),
    dbLoad: async () => ({ success: false }),
    dbSave: async () => ({ success: true })
  }
});
const app = await renderApp();
let ok = false;
await app.act(async () => {
  const res = await app.ctx().activateLicenseSecure(code, 'MACHINE-1');
  ok = res.ok;
});
assert.strictEqual(ok, true, 'التفعيل نفسه يجب أن ينجح');
const lic = savedData()?.license;
assert.strictEqual(lic?.activated, true, 'الترخيص يجب أن يكون مفعّلاً');
assert.strictEqual(lic?.licenseCode, code, 'الكود الموقَّع نفسه يجب أن يُحفظ مع الترخيص');
console.log('PASS E01: licenseCode محفوظ =', lic.licenseCode);
await app.unmount();
