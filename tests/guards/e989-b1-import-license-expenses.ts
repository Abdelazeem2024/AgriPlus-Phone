/**
 * B1 (M-026..M-032, M-037, M-041, M-047, M-049..M-051):
 * استيراد ما يلغي تفعيل، مصروفات بس تستورد، null فلوس يترفض، مرتجع
 * ملغي بفاتورة محذوفة يسترجع، صف تالف يتحجر، تدقيق بسقف وأرشيف،
 * تقليم نسخ أمان لحد الميزانية فعلاً.
 */
import assert from 'node:assert';
import { setupDom, makeData, STORAGE_KEY } from './lib/harness';

setupDom({});
const ls = (globalThis as any).localStorage;
const storage: any = await import('../../src/db/storage');
const iv: any = await import('../../src/db/importValidation');
const cust = (id: string, name: string, extra: any = {}) => ({ id, name, phone: '', address: '', balance: 0, openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01', ...extra });
function seed(data: any) {
  const d = { ...makeData({}), ...data, savedAt: new Date().toISOString(), revision: 5, writeToken: 'seed-token' };
  ls.setItem(STORAGE_KEY, JSON.stringify(d));
  storage.restoreMemoryCache(JSON.parse(JSON.stringify(d)));
  return d;
}

// ── M-027/M-036: الاستيراد ما يلغي التفعيل ──────────────────────────
const current = seed({
  customers: [cust('c1', 'أحمد')],
  license: { activated: true, type: 'permanent', machineId: 'M-DEVICE-1', licenseCode: 'CURRENT-CODE' }
});
const invalidVerify = async () => ({ valid: false, message: 'كود جهاز تاني' });
let r = await storage.resolveImportedLicense(
  { activated: true, type: 'permanent', machineId: 'OTHER', licenseCode: 'WRONG-CODE' }, current, invalidVerify);
assert.strictEqual(r.license.activated, true, 'كود غلط ما لغاش التفعيل');
assert.strictEqual(r.license.licenseCode, 'CURRENT-CODE', 'كود الجهاز فضل');
assert.strictEqual(r.license.machineId, 'M-DEVICE-1', 'machineId ما اتغيّرش');
assert.strictEqual(r.license.pendingLicenseCode, 'WRONG-CODE', 'المستورد اتحفظ معلّقاً');
r = await storage.resolveImportedLicense({ activated: false, type: 'trial', machineId: '' }, current, invalidVerify);
assert.strictEqual(r.license.activated, true, 'ملف غير مفعَّل بلا كود ما لغاش التفعيل');
assert.strictEqual(r.license.licenseCode, 'CURRENT-CODE');
r = await storage.resolveImportedLicense(
  { activated: true, licenseCode: 'BOOM-CODE' }, current,
  async () => { throw new Error('قراءة فاشلة'); });
assert.strictEqual(r.license.activated, true, 'فشل التحقق ما لغاش التفعيل (M-036)');
assert.strictEqual(r.license.pendingLicenseCode, 'BOOM-CODE');

// ── M-029/M-026/M-047: مصروفات بس + عنوان صادق ──────────────────────
const expenseFile = JSON.stringify({
  expenses: [{ id: 'e1', category: 'نقل', amount: 50, date: '2026-12-01', note: '' }]
});
const preview = storage.previewImportFromJSON(expenseFile);
assert.strictEqual(preview.success, true, 'ملف مصروفات بس صالح: ' + preview.message);
assert.strictEqual(preview.incoming.expenses, 1, 'المصروفات في العدّ');
assert.ok(preview.present.includes('expenses'), 'والمصروفات في present');
const desc = storage.describeImportPreview(preview.incoming, preview.current, preview.present);
assert.ok(desc.includes('مصروفات'), 'المعاينة بتسمّي المصروفات');
assert.ok(!desc.includes('هيستبدل بياناتك بالكامل'), 'العنوان ما بيكذبش (M-047)');
assert.ok(desc.includes('الغائبة هتفضل'), 'العنوان بيوصف بقاء الغائب');
const imported = await storage.importFromJSON(expenseFile, { acknowledgeMissing: true });
assert.strictEqual(imported.success, true, 'استيراد مصروفات بس نجح: ' + imported.message);
assert.strictEqual(storage.loadData().expenses.length, 1, 'المصروف وصل');
assert.strictEqual(storage.loadData().expenses[0].amount, 50);
assert.strictEqual(storage.loadData().customers.length, 1, 'العملاء الغائبون ما اتمسحوش');
assert.strictEqual(storage.loadData().license.activated, true, 'والتفعيل فضل بعد الاستيراد');

// ── M-032: null في الفلوس يترفض باسمه ───────────────────────────────
const nullFile: any = makeData({
  customers: [cust('c1', 'أحمد', { openingBalance: null })],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 10, salePrice: 20, currentStock: 5, minStock: 0 }],
  invoices: [{ id: 'i1', number: '1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    subtotal: 20, discount: 0, total: null, paid: null }]
});
const nullProblems = iv.validateImportData(nullFile);
const nullPaths = nullProblems.map((p: any) => p.path);
assert.ok(nullPaths.includes('customers[0].openingBalance'), 'openingBalance=null مرفوض: ' + nullPaths.join(','));
assert.ok(nullPaths.includes('invoices[0].total'), 'invoice total=null مرفوض');
assert.ok(nullPaths.includes('invoices[0].paid'), 'invoice paid=null مرفوض');
// تكلفة مجهولة صريحة null لسه مسموحة
const unknownCost: any = makeData({
  representatives: [{ id: 'rep1', name: 'مندوب' }],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 0, salePrice: 20, currentStock: 5, minStock: 0 }],
  stockReceipts: [{ id: 'r1', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: null }],
    totalValue: 0, paidAmount: 0 }]
});
assert.ok(!iv.validateImportData(unknownCost).some((p: any) => /unitCost/.test(p.path)),
  'unitCost=null (مجهولة صريحة) مسموحة');

// ── M-028: مرتجع ملغي بفاتورة محذوفة يسترجع، الساري اليتيم يترفض ────
const retBase = { id: 'ret1', invoiceId: 'gone', customerId: 'c1', customerName: 'أحمد',
  date: '2026-12-02', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
  total: 20, totalCost: 10, notes: '', createdAt: '2026-12-02' };
const withRet = (ret: any) => makeData({
  customers: [cust('c1', 'أحمد')],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 10, salePrice: 20, currentStock: 5, minStock: 0 }],
  returns: [ret]
});
assert.ok(!iv.validateImportData(withRet({ ...retBase, cancelledAt: '2026-12-03', invoiceDeleted: true }))
  .some((p: any) => /فاتورة مش موجودة/.test(p.message)), 'ملغي+invoiceDeleted يسترجع');
assert.ok(iv.validateImportData(withRet({ ...retBase }))
  .some((p: any) => /فاتورة مش موجودة/.test(p.message)), 'ساري يتيم يترفض');
assert.ok(iv.validateImportData(withRet({ ...retBase, cancelledAt: '2026-12-03' }))
  .some((p: any) => /فاتورة مش موجودة/.test(p.message)), 'ملغي بلا علم حذف يترفض');

// ── M-037/M-041: صف null يتحجر ولا يرجع للقرص ──────────────────────
const corrupt: any = makeData({ customers: [cust('c1', 'أحمد'), null], invoices: [null] });
const normalized = storage.normalizeData(corrupt);
assert.strictEqual(normalized.customers.length, 1, 'الصف السليم فضل');
assert.strictEqual(normalized.invoices.length, 0, 'الصف التالف اتشال من الشغل');
const q = storage.getLastQuarantineReport();
assert.ok(q && q.count === 2, 'تقرير الحجر بعدد الصفوف: ' + JSON.stringify(q));
assert.ok(q.rescueKey && ls.getItem(q.rescueKey), 'نسخة إنقاذ محجورة موجودة على الجهاز');
assert.ok(storage.isQuarantinePendingAck(), 'إعادة الكتابة التلقائية واقفة قبل الإقرار');
storage.dismissIntegrityNotice();
assert.ok(!storage.isQuarantinePendingAck(), 'الإقرار بيفتح الكتابة تاني');
// قسم مش قائمة ما يرميش ولا يفتح فاضي بصمت
const badSection = storage.normalizeData({ ...makeData({ customers: [cust('c1', 'أحمد')] }), invoices: {} });
assert.strictEqual(badSection.customers.length, 1, 'قسم تالف ما مسحش الباقي');
assert.ok(storage.getLastQuarantineReport().sections.includes('invoices'), 'والقسم التالف متسمّي');
storage.dismissIntegrityNotice();

// ── M-049: سقف التدقيق + أرشيف يسافر ────────────────────────────────
const manyAudit = Array.from({ length: storage.AUDIT_LOG_CAP }, (_, i) => ({
  id: 'a' + i, action: 'x', entity: 'y', entityId: 'z', details: 'd' + i,
  timestamp: '2026-01-01T00:00:00.000Z', amount: 1
}));
seed({ customers: [cust('c1', 'أحمد')], auditLogs: manyAudit });
ls.removeItem(storage.AUDIT_ARCHIVE_KEY);
assert.strictEqual(storage.addAudit('create', 'customer', 'c1', 'جديد'), true);
assert.strictEqual(storage.loadData().auditLogs.length, storage.AUDIT_LOG_CAP, 'السجل عند السقف');
assert.strictEqual(storage.readAuditArchive().length, 1, 'الأقدم اترحّل للأرشيف قبل القص');
assert.strictEqual(storage.collectDeviceState().auditArchive.length, 1, 'الأرشيف يسافر في التصدير الشامل');

// ── M-050: فئات مصروفات مخصصة تسافر وترجع باتحاد ────────────────────
ls.setItem('agri-expense-custom-categories', JSON.stringify(['فئة خاصة']));
assert.deepStrictEqual(storage.collectDeviceState().expenseCustomCategories, ['فئة خاصة']);
ls.setItem('agri-expense-custom-categories', JSON.stringify(['محلية']));
await storage.applyDeviceState({ expenseCustomCategories: ['مستوردة'] });
assert.deepStrictEqual(JSON.parse(ls.getItem('agri-expense-custom-categories')).sort(),
  ['محلية', 'مستوردة'].sort(), 'الاستيراد اتحاد مش مسح');

// ── M-051: تقليم نسخ الأمان لحد الميزانية فعلاً ─────────────────────
for (let i = 0; i < 11; i++) {
  ls.setItem(`agri-plus-pre-wipe-2026-01-${String(i + 1).padStart(2, '0')}T00-00-00-000Z`, 'x');
}
const realGet = storage.safetyBackupIo.getItem;
storage.safetyBackupIo.getItem = (k: string) => (k.startsWith('agri-plus-pre-wipe-') ? 'x'.repeat(3000000) : realGet(k));
const removed = storage.pruneSafetyBackups('pre-wipe');
storage.safetyBackupIo.getItem = realGet;
const leftKeys = [];
for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.startsWith('agri-plus-pre-wipe-2')) leftKeys.push(k); }
assert.strictEqual(leftKeys.length, 1, `التقليم وصل لنسخة واحدة ضمن الميزانية (اتشال ${removed.length})، باقي ${leftKeys.length}`);

console.log('PASS e989 B1: تفعيل ما يتلغيش · مصروفات بس تستورد والغائب يفضل · null فلوس يترفض · ملغي محذوف الفاتورة يسترجع · حجر صفوف تالفة · تدقيق بسقف/أرشيف · تقليم لحد الميزانية');
