/**
 * E414 (r56 / AGP-180): الاستيراد بيعلن النجاح قبل تأكيد كتابة قاعدة الهاتف.
 * المقاس على r51: على وضع الهاتف، `importFromJSON` بيرجّع success فوراً
 * (الكتابة مؤجَّلة ١٥٠ مللي في setTimeout)، وبعدها `lastSaveFailure` بيقول
 * «فشل حفظ قاعدة البيانات على الهاتف…». يعني الموظف يشوف «تم الاستيراد بنجاح»
 * وهو لسه على بياناته القديمة في القاعدة.
 *
 * الحارس بيشغّل مسار الهاتف فعلاً (مِفصل اختبار) بكتابة **بتفشل**، وبيقيس إن
 * الاستيراد بيرجّع فشل مسمّى مش نجاح.
 */
import assert from 'node:assert';
import { setupDom, makeData, forceNativeForTest } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
})) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
// مسار الهاتف مفعّل — وكتابة SQLite هتفشل (مفيش بلجن في jsdom)
await forceNativeForTest(true);

const storage: any = await import('../../src/db/storage');
const file: any = {
  customers: [{ id: 'c9', name: 'عميل مستورد', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [], invoices: [], representatives: [], collections: [], returns: [],
  stockReceipts: [], payments: [], stockMovements: [], representativeReturns: [], inventoryLayers: [], auditLogs: [], openingStockDocs: []
};
const res = await storage.importFromJSON(JSON.stringify(file));
assert.strictEqual(res.success, false,
  `كتابة القاعدة على الهاتف فشلت ⇒ الاستيراد لازم يقول فشل، مش «تم الاستيراد بنجاح» — طلع ${JSON.stringify({ success: res.success, message: res.message })}`);
assert.ok(/الهاتف|القاعدة|حفظ/.test(String(res.message || '')),
  'والرسالة بتقول إن الحفظ على القاعدة مااتأكدش: ' + String(res.message));

// تحكّم إيجابي: بلا وضع الهاتف، نفس الملف بيتستورد بنجاح
await forceNativeForTest(false);
const ok: any = await storage.importFromJSON(JSON.stringify(file));
assert.strictEqual(ok.success, true, 'وبلا وضع الهاتف الاستيراد بينجح: ' + JSON.stringify(ok.message));
console.log('PASS e414: الاستيراد بيستنّى تأكيد كتابة القاعدة — فشلها = فشل الاستيراد');
