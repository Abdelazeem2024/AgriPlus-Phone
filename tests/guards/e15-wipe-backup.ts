/**
 * E15: مسح الكل بياخد نسخة كاملة قبله، وبيطلب كلمة تأكيد مكتوبة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  // R34 (E-05): المسح بكلمة افتراضية مرفوض — البذرة بكلمة حقيقية
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '9977' },
  customers: [{ id: 'c1', name: 'عميل قديم', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(seeded) },
  electron: { dbLoad: async () => ({ success: false }), dbSave: async () => ({ success: true }), writeFile: async () => ({ success: true }), getUserDataPath: async () => '/tmp' }
});
const app = await renderApp();
// 1) نسخة تفشل (مساحة ممتلئة) → المسح يتوقف
const { safetyBackupIo } = await import('../../src/db/storage');
const realSet = safetyBackupIo.setItem;
safetyBackupIo.setItem = (k: string, v: string) => {
  if (String(k).includes('pre-wipe')) throw new Error('QuotaExceededError');
  return realSet(k, v);
};
let blocked = true;
await app.act(async () => { blocked = await app.ctx().clearAllData('9977', 'حذف'); });
safetyBackupIo.setItem = realSet;
assert.strictEqual(blocked, false, 'فشل النسخة لازم يوقف المسح');
assert.strictEqual(savedData().customers.length, 1, 'البيانات باقية لما النسخة تفشل');

let wrong = true;
await app.act(async () => { wrong = await app.ctx().clearAllData('9977', 'مسح'); });
assert.strictEqual(wrong, false, 'كلمة تأكيد غلط ما تمسحش');
assert.strictEqual(savedData().customers.length, 1, 'البيانات باقية بعد كلمة غلط');
assert.strictEqual(localStorage.getItem('agri-plus-pre-wipe-latest'), null, 'ما تتاخدش نسخة قبل التأكيد الصحيح');

let ok = false;
await app.act(async () => { ok = await app.ctx().clearAllData('9977', 'حذف'); });
await app.act(async () => { await new Promise(r => setTimeout(r, 250)); });
assert.strictEqual(ok, true, 'المسح بكلمة صحيحة ينجح');
assert.strictEqual(savedData().customers.length, 0, 'البيانات اتمسحت');
const key = localStorage.getItem('agri-plus-pre-wipe-latest');
assert.ok(key, 'لازم تكون فيه نسخة قبل المسح');
// Band B: نسخة الأمان غلاف مشفر بكلمة سر البرنامج
const { decodeBackupEnvelope } = await import('../../src/lib/backupEnvelope');
const backup = JSON.parse((await decodeBackupEnvelope(localStorage.getItem(key!)!, '9977')).innerJson);
assert.strictEqual(backup.customers.length, 1, 'النسخة فيها بيانات المحل قبل المسح');
console.log('PASS E15: نسخة قبل المسح وكلمة تأكيد مكتوبة');
await app.unmount();
