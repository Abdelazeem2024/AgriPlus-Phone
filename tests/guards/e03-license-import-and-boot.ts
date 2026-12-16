/**
 * E03: ملف الاستيراد ما يقدرش يكتب حالة التفعيل، والترخيص بدون كود موقَّع
 * لا يُقبل عند الإقلاع.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const trialStart = '2026-01-01T00:00:00.000Z';
const seeded = makeData({
  license: { activated: true, type: 'permanent', machineId: 'FORGED' },
  trialStart
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// 1) ترخيص مخزَّن بلا كود موقَّع لا يُقبل
assert.strictEqual(app.ctx().data.license.activated, false, 'ترخيص بلا كود موقَّع يجب أن يُرفض عند الإقلاع');

// 2) ملف استيراد فيه حقول ترخيص لا يغيّر ترخيص الجهاز ولا تاريخ التجربة
const { importFromJSON } = await import('../../src/db/storage');
const incoming = {
  customers: [{ id: 'c9', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: trialStart, updatedAt: trialStart }],
  license: { activated: true, type: 'permanent', machineId: 'FORGED' },
  trialStart: '2000-01-01T00:00:00.000Z'
};
const res = await importFromJSON(JSON.stringify(incoming));
assert.strictEqual(res.success, true, 'الاستيراد نفسه يجب أن ينجح');
assert.strictEqual(savedData().license.activated, false, 'الاستيراد يجب ألا يفعّل البرنامج');
assert.strictEqual(savedData().trialStart, trialStart, 'الاستيراد يجب ألا يغيّر تاريخ بدء التجربة');
console.log('PASS E03: الترخيص لا يأتي من ملف، والبوت يتحقق من الكود');
await app.unmount();
