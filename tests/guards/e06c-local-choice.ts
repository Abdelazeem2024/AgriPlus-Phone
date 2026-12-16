/**
 * E06: اختيار المستخدم «المتابعة على النسخة المحلية» يثبت — لا تُغلق الشاشات
 * كل ثانية ونصف بسبب إعادة المحاولة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

let calls = 0;
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(makeData()) },
  electron: {
    dbLoad: async () => { calls++; return { success: false, error: 'down' }; },
    dbSave: async () => ({ success: true })
  }
});
const app = await renderApp();
await app.act(async () => { await new Promise(r => setTimeout(r, 100)); });
await app.act(async () => { app.ctx().continueOnLocalCopy(); });
assert.strictEqual(app.ctx().storageReady, true);
assert.strictEqual(app.ctx().storageWarning, null);
const afterChoice = calls;
await app.act(async () => { await new Promise(r => setTimeout(r, 2000)); });
assert.strictEqual(app.ctx().storageReady, true, 'الشاشات تفضل مفتوحة');
assert.strictEqual(app.ctx().storageWarning, null, 'التحذير يفضل مختفي');
assert.strictEqual(calls, afterChoice, 'إعادة المحاولة التلقائية تتوقف بعد اختيار المستخدم');
console.log('PASS E06: اختيار النسخة المحلية يثبت ويوقف إعادة المحاولة');
await app.unmount();
