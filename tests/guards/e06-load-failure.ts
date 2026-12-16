/**
 * E06: فشل تحميل قاعدة البيانات ما بيفتحش الشاشات على نسخة محلية قديمة بصمت.
 * البرنامج بيعرض رسالة، بيعيد المحاولة، وبياخد الأحدث لما تنجح.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const c = (id: string, name: string) => ({
  id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'
});
const local = makeData({ savedAt: '2026-12-10T10:00:00.000Z', customers: [c('c1', 'قديم')] });
const remote = makeData({ savedAt: '2026-12-11T10:00:00.000Z', customers: [c('c1', 'قديم'), c('c2', 'أحدث')] });
let calls = 0;
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(local) },
  electron: {
    dbLoad: async () => {
      calls++;
      if (calls === 1) throw new Error('db unavailable');
      return { success: true, data: remote };
    },
    dbSave: async () => ({ success: true })
  }
});
const app = await renderApp();
await app.act(async () => { await new Promise(r => setTimeout(r, 100)); });
assert.strictEqual(app.ctx().storageReady, false, 'ما تفتحش الشاشات على بيانات قديمة');
assert.ok(app.ctx().storageWarning, 'لازم تظهر رسالة للمستخدم');
await app.act(async () => { await new Promise(r => setTimeout(r, 2200)); });
assert.strictEqual(app.ctx().storageReady, true, 'بعد نجاح المحاولة الشاشات تفتح');
assert.strictEqual(app.ctx().storageWarning, null, 'الرسالة تختفي بعد النجاح');
assert.strictEqual(app.ctx().data.customers.length, 2, 'البيانات الأحدث هي اللي تتحمّل');
console.log('PASS E06: فشل التحميل مغلق مع رسالة وإعادة محاولة');
await app.unmount();
