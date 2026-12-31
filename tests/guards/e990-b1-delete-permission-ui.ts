/**
 * B1 (M-028/M-030/M-031/M-033/M-039/M-040/M-042..M-046):
 * حذف فاتورة عليها مرتجع ملغي يخلي النسخة قابلة للاسترجاع، حذف استلام
 * ينضف دفعاته ويفك ربط مرتجع المندوب، إذن المستندات بيطلب، تقليم ما
 * قبل التحديث قبل الكتابة، ونصوص/خلفية النماذج ما بتكذبش ولا تضيّع.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
setupDom({});
const W = () => (globalThis as any);
const seed = makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '', address: '', balance: 0, openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', createdAt: '2026-01-01' }],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 10, salePrice: 20, currentStock: 10, minStock: 0, createdAt: '2026-01-01' }],
  invoices: [{ id: 'i1', number: '1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 20, total: 40, costAtSale: 10 }],
    subtotal: 40, discount: 0, total: 40, paid: 0, createdAt: '2026-12-01' }],
  returns: [{ id: 'ret1', invoiceId: 'i1', customerId: 'c1', customerName: 'أحمد', date: '2026-12-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20, costAtSale: 10 }],
    total: 20, totalCost: 10, notes: '', createdAt: '2026-12-02',
    cancelledAt: '2026-12-03T00:00:00.000Z', cancelReason: 'غلطة' }],
  stockReceipts: [{ id: 'r1', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 10 }],
    totalValue: 50, paidAmount: 0, createdAt: '2026-12-01' }],
  payments: [{ id: 'pay1', representativeId: 'rep1', representativeName: 'مندوب', amount: 30,
    date: '2026-12-01', receiptId: 'r1', notes: '', createdAt: '2026-12-01' }],
  representativeReturns: [{ id: 'rr1', representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 10, unitCost: 10 }],
    totalValue: 10, totalCost: 10, receiptId: 'r1', notes: '', createdAt: '2026-12-02' }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', receiptId: 'r1', quantity: 5, unitCost: 10, date: '2026-12-01' }],
  savedAt: new Date().toISOString(), revision: 5, writeToken: 'seed-token'
});
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
W().window.confirm = () => true;
W().window.alert = () => {};
const app = await renderApp();
const ctx: any = app.ctx();
const iv: any = await import('../../src/db/importValidation');
const storage: any = await import('../../src/db/storage');

// M-031: ربط مرتجع مندوب باستلام غير موجود مرفوض من الباب
assert.strictEqual(ctx.addRepresentativeReturn({
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-04',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 10 }],
  totalValue: 10, receiptId: 'nope', notes: ''
}), false, 'receiptId غير موجود مرفوض');

// M-028: حذف فاتورة عليها مرتجع ملغي
await app.act(async () => { assert.strictEqual(ctx.deleteInvoice('i1'), true, 'حذف الفاتورة نجح'); });
let data = storage.loadData();
assert.strictEqual(data.invoices.length, 0);
assert.strictEqual(data.returns.length, 1, 'المرتجع الملغي فضل في السجل');
assert.strictEqual(data.returns[0].invoiceDeleted, true, 'بعلم invoiceDeleted');
assert.ok(!iv.validateImportData(JSON.parse(JSON.stringify(data)))
  .some((p: any) => /فاتورة مش موجودة/.test(p.message)), 'تصدير المحل قابل للاسترجاع بعد الحذف');

// M-030/M-031: حذف استلام paidAmount=0 ودفعته مربوطة
await app.act(async () => { assert.strictEqual(ctx.deleteStockReceipt('r1'), true, 'حذف الاستلام نجح'); });
data = storage.loadData();
assert.strictEqual(data.stockReceipts.length, 0);
assert.strictEqual(data.payments.length, 0, 'الدفعة المرتبطة اتمسحت رغم paidAmount=0');
assert.strictEqual(data.representativeReturns.length, 1, 'مرتجع المندوب فضل');
assert.ok(!data.representativeReturns[0].receiptId, 'وربطه بالاستلام المحذوف اتفك');
assert.ok(data.auditLogs.some((a: any) => a.action === 'delete' && a.entity === 'stockReceipt'
  && Number(a.amount) === 30), 'التدقيق شايل مبلغ الدفعات الممسوحة');
assert.ok(!iv.validateImportData(JSON.parse(JSON.stringify(data)))
  .some((p: any) => /مش موجود/.test(p.message)), 'النسخة بعد الحذفين قابلة للاسترجاع');
await app.unmount();

// ── M-033: إذن المستندات ─────────────────────────────────────────────
const manifest = read('android/app/src/main/AndroidManifest.xml');
const readLine = manifest.split('\n').find(l => l.includes('READ_EXTERNAL_STORAGE')) || '';
assert.ok(readLine.includes('maxSdkVersion="29"') && !readLine.includes('tools:node="remove"'),
  'READ معلن لأندرويد ١٠ وأقدم: ' + readLine.trim());
const dp: any = await import('../../src/lib/documentsPermission');
dp.documentsPermissionIo.isNative = () => true;
let asked = 0;
dp.documentsPermissionIo.check = async () => 'prompt';
dp.documentsPermissionIo.request = async () => { asked++; return 'granted'; };
dp.resetDocumentsPermissionCache();
assert.strictEqual(await dp.ensureDocumentsPermission(), true, 'الإذن اتطلب واتمنح');
assert.strictEqual(asked, 1, 'طلب واحد وقت الحاجة');
dp.documentsPermissionIo.request = async () => 'denied';
dp.resetDocumentsPermissionCache();
assert.strictEqual(await dp.ensureDocumentsPermission(), false, 'الرفض بيرجع false صريح مش ابتلاع');

// ── M-042: تقليم ما قبل التحديث قبل الكتابة ──────────────────────────
const ls = W().localStorage;
for (let i = 0; i < 5; i++) ls.setItem(`agri-plus-pre-update-2026-01-0${i + 1}T00-00-00-000Z`, '{}');
const us: any = await import('../../src/lib/updateSafety');
const fileStore = new Map<string, string>();
for (let i = 0; i < 5; i++) fileStore.set(`agri-plus-pre-update-2026-01-0${i + 1}.json`, '{}');
us.updateBackupIo.requireBoth = true;
const realSet = us.updateBackupIo.setItem;
us.updateBackupIo.setItem = (k: string, v: string) => {
  const keys = us.updateBackupIo.keys().filter((x: string) =>
    x.startsWith('agri-plus-pre-update-') && !x.endsWith('latest'));
  if (k.startsWith('agri-plus-pre-update-') && !k.endsWith('latest') && !keys.includes(k) && keys.length >= 5) {
    throw new Error('QuotaExceededError');
  }
  return realSet(k, v);
};
us.updateBackupIo.writeFile = async (n: string, d: string) => { fileStore.set(n, d); return {}; };
us.updateBackupIo.readFile = async (n: string) => fileStore.get(n) || '';
us.updateBackupIo.listFiles = async () => [...fileStore.keys()];
us.updateBackupIo.deleteFile = async (n: string) => { fileStore.delete(n); };
const preRes = await us.writePreUpdateBackup(makeData({ customers: [{ id: 'c1', name: 'عميل' }] }));
assert.strictEqual(preRes.ok, true, 'نسخة ما قبل التحديث نجحت رغم امتلاء السقف: ' + JSON.stringify(preRes));
assert.ok(us.updateBackupIo.keys().filter((k: string) =>
  k.startsWith('agri-plus-pre-update-') && !k.endsWith('latest')).length <= 5, 'المحلي ضمن السقف');
assert.ok(fileStore.size <= 5, 'وملفات Data ضمن السقف');

// ── M-039/M-040/M-044/M-045/M-046: نصوص ومسارات ──────────────────────
const settings = read('src/pages/Settings.tsx');
assert.ok(!settings.includes('بما فيها الإعدادات وكود التفعيل'), 'M-039: الإعدادات ما توعدش بكود في نسخة داخلية');
assert.ok(!settings.includes('بلا كود تفعيل ولا أسرار أقفال'), 'B5/F-03: شرح نسخ قبل التحديث اتحذف بنص المالك');
assert.ok(!settings.includes('جوه مجلد التطبيق نفسه'), 'M-040: مكان اليومية مش Android/data كذباً');
assert.ok(settings.includes('مجلد المستندات (AgriPlus-Backups)'), 'M-040: المكان الحقيقي متسمّي');
assert.ok(settings.includes('pending-license-use'), 'M-027: زر الكود المعلّق موجود');
const ctxSrc = read('src/store/AppContext.tsx');
assert.ok(!ctxSrc.includes('النسخة اليومية شاملة زي التصدير اليدوي'), 'M-040: تعليق اليومية اتصحح');
assert.ok(ctxSrc.includes('awaitPendingPhoneWrite'), 'M-043: التفعيل بيستنى تأكيد قاعدة الهاتف');
const appSrc = read('src/App.tsx');
// U-21: فحص صامت بلا بانر — التسوية بتتنادى، والإشعار بيودي للإعدادات،
// والجديد بيبان في الجرس؛ لا نص بانر فوق الشاشات.
assert.ok(appSrc.includes('reconcilePendingUpdate(currentVersionCode())'),
  'M-044/U-21: تسوية التحديث المعلّق بتتنادى عند الفتح');
assert.ok(appSrc.includes('consumeOpenUpdate()') && appSrc.includes("navigate('/settings')"),
  'M-044/U-21: إشعار التحديث بيودي للإعدادات');
assert.ok(!appSrc.includes('التحديث ما اكتملش'),
  'U-21: لا بانر «التحديث ما اكتملش» فوق الشاشات');
assert.ok(settings.includes('البحث عن تحديثات')
  && settings.includes('يوجد تحديث، هل تريد التحديث الآن؟')
  && !settings.includes('auto-update-check-toggle'),
  'U-21: الإعدادات بنص المالك حرفيًا وبلا مفتاح تحديث تلقائي');
for (const page of ['Customers', 'Products', 'Collections', 'CustomerReturns',
  'RepresentativeReturns', 'Representatives', 'StockReceipts', 'RepPayments', 'Profits']) {
  const src = read(`src/pages/${page}.tsx`);
  const backdrop = src.split('\n').find(l => l.includes('fixed inset-0')) || '';
  assert.ok(!backdrop.includes('onClick'), `M-045: خلفية ${page} ما تقفلش النموذج`);
}
const mobileExport = read('src/lib/mobileExport.ts');
assert.ok(mobileExport.includes('encodeBackupEnvelopeParts') && mobileExport.includes("kind: plain ? 'plain' : 'auto'"), 'Band B/U-06: اليومية شاملة مشفرة بكلمة سر البرنامج قبل الكتابة (وعادية معلنة بلا كلمة)');

console.log('PASS e990 B1: حذف فاتورة/استلام يخلي النسخة قابلة للاسترجاع · إذن مستندات يطلب · تقليم قبل كتابة ما قبل التحديث · نصوص صادقة وخلفية ما تضيّعش إدخال');
