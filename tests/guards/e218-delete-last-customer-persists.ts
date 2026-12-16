/** E218: حذف آخر عميل بيتحفظ فعلاً (الحفظ الفارغ مقصود) ومايرجعش بعد إعادة التشغيل. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
let ok: any;
await app.act(async () => { ok = store.deleteCustomer('c1'); });
assert.strictEqual(ok, true, 'الحذف رجع true');
assert.strictEqual((savedData().customers || []).length, 0, 'العميل مش في البيانات');
// إعادة التشغيل: نقرا اللي على القرص
const raw = JSON.parse(window.localStorage.getItem('agri-plus-data') || '{}');
assert.strictEqual((raw.customers || []).length, 0, 'القرص كمان مفيهوش العميل — مايرجعش بعد إعادة التشغيل');
console.log('PASS E218: حذف آخر عميل اتحفظ على القرص (0 عملاء)');
