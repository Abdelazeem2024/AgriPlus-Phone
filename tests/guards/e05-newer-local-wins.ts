/**
 * E05: عند الإقلاع، النسخة الأحدث (بوقت الحفظ) هي التي تفوز — لا تُمسح
 * حفظة محلية أحدث لصالح لقطة أقدم في قاعدة البيانات.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';

const c = (id: string, name: string) => ({
  id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'
});
const localData = makeData({
  savedAt: '2026-12-11T10:00:00.000Z',
  customers: [c('c1', 'قديم'), c('c2', 'فاتورة جديدة')]
});
// النسخة الأقدم في القاعدة هي الوحيدة التي تحمل كود ترخيص — لا يجوز أن يضيع
const dbData = makeData({
  savedAt: '2026-12-10T10:00:00.000Z',
  customers: [c('c1', 'قديم')],
  license: { activated: true, type: 'permanent', machineId: 'M1', licenseCode: 'FAKE-CODE' }
});
const saves: any[] = [];
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(localData) },
  electron: {
    dbLoad: async () => ({ success: true, data: dbData }),
    dbSave: async (d: any) => { saves.push(d); return { success: true }; }
  }
});
const app = await renderApp();
await new Promise(r => setTimeout(r, 60));

assert.strictEqual(app.ctx().data.customers.length, 2, 'النسخة المحلية الأحدث يجب أن تفوز');
assert.ok(saves.some(d => d.customers?.length === 2), 'النسخة الأحدث يجب أن تُدفع إلى قاعدة البيانات');
const keys: string[] = [];
for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)!);
assert.ok(keys.some(k => k.startsWith('agri-plus-recovery-sqlite-')), 'النسخة الأقدم يجب أن تُحفظ للاسترجاع لا تُمحى');
assert.strictEqual(app.ctx().data.license.licenseCode, 'FAKE-CODE', 'كود الترخيص لا يضيع لأن نسخة أحدث لا تحمله');
assert.strictEqual(app.ctx().data.license.activated, false, 'كود غير صالح لا يفعّل البرنامج');
console.log('PASS E05: الأحدث فاز، والخاسر محفوظ للاسترجاع');
await app.unmount();
