/**
 * E07 (فشل مسح الكل): لو قاعدة البيانات رفضت الحالة الفارغة، الدالة ترجع
 * false والمستخدم يسمع إن بياناته لم تُحذف — لا رسالة نجاح كاذبة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  // R34 (E-05): المسح بكلمة افتراضية مرفوض — البذرة بكلمة حقيقية
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '9977' },
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});
setupDom({
  storage: { 'agri-plus-data': JSON.stringify(seeded) },
  electron: {
    dbLoad: async () => ({ success: false }),
    dbSave: async () => ({ success: false, error: 'رفض الحفظ' }),
    writeFile: async () => ({ success: true }),
    getUserDataPath: async () => '/tmp'
  }
});
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => alerts.push(String(m));
const app = await renderApp();
let ok = true;
await app.act(async () => { ok = await app.ctx().clearAllData('9977', 'حذف'); });
await app.act(async () => { await new Promise(r => setTimeout(r, 50)); });
assert.strictEqual(ok, false, 'مسح الكل يجب أن يرجع false لما القاعدة ترفض');
assert.ok(alerts.some(a => a.includes('لم تُحذف بياناتك')), 'الرسالة يجب أن تقول إن البيانات لم تُحذف');
assert.ok(!alerts.some(a => a.includes('تم حذف جميع البيانات')), 'ما ينفعش تظهر رسالة نجاح');
// الحالة نفسها: البيانات القديمة لسه موجودة محلياً، مش نسخة فاضية أحدث
assert.strictEqual(savedData().customers.length, 1, 'النسخة المحلية يجب أن ترجع لبياناتها القديمة');
assert.strictEqual(app.ctx().data.customers.length, 1, 'الواجهة يجب أن تعرض البيانات القديمة');
console.log('PASS E07: فشل مسح الكل بيترجع false ورسالة صادقة');
await app.unmount();
