/**
 * E07 (مسح الكل): الاستثناء (allowEmpty) يوصل للجسر فعلاً.
 * ملاحظة: إن القاعدة تبقى فاضية فعلاً يثبته e07-db-empty-overwrite.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  // R34 (E-05): المسح بكلمة افتراضية مرفوض — البذرة بكلمة حقيقية
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '9977' },
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});
const saves: any[] = [];
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(seeded) },
  electron: {
    dbLoad: async () => ({ success: false }),
    dbSave: async (d: any, options: any) => { saves.push({ d, options }); return { success: true }; },
    writeFile: async () => ({ success: true }),
    getUserDataPath: async () => '/tmp'
  }
});
const app = await renderApp();
let ok = false;
await app.act(async () => { ok = await app.ctx().clearAllData('9977', 'حذف'); });
// الحفظ إلى الجسر مؤجل 150 مللي ثانية
await app.act(async () => { await new Promise(r => setTimeout(r, 250)); });
assert.strictEqual(ok, true, 'مسح الكل يجب أن ينجح');
assert.strictEqual(savedData().customers.length, 0, 'الحالة المحلية يجب أن تكون فاضية');
const wipe = saves[saves.length - 1];
assert.strictEqual(wipe.d.customers.length, 0, 'الجسر يجب أن يستقبل حالة فارغة');
assert.strictEqual(wipe.options?.allowEmpty, true, 'الاستثناء (allowEmpty) يجب أن يوصل للجسر');
console.log('PASS E07: مسح الكل يوصل للجسر باستثناء صريح');
await app.unmount();
