/**
 * E06: رد قاعدة البيانات بالفشل (success:false) فشل تحميل أيضاً، لا رجوع
 * صامت لنسخة محلية.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const c = (id: string) => ({
  id, name: 'عميل ' + id, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'
});
const local = makeData({ savedAt: '2026-12-10T10:00:00.000Z', customers: [c('c1')] });
let calls = 0;
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(local) },
  electron: {
    dbLoad: async () => { calls++; return { success: false, error: 'SQLITE_CORRUPT' }; },
    dbSave: async () => ({ success: true })
  }
});
const app = await renderApp();
await app.act(async () => { await new Promise(r => setTimeout(r, 100)); });
assert.strictEqual(app.ctx().storageReady, false, 'رد بالفشل ما يفتحش الشاشات');
assert.ok(app.ctx().storageWarning, 'لازم تحذير');
await app.act(async () => { await new Promise(r => setTimeout(r, 2200)); });
assert.ok(calls >= 2, 'لازم إعادة محاولة');
assert.strictEqual(app.ctx().storageReady, false, 'لسه مقفول لحد ما التحميل ينجح');
console.log('PASS E06: رد بالفشل = فشل مغلق وإعادة محاولة');
await app.unmount();
