/**
 * E971 (قرار المالك ١٦ ديسمبر ٢٠٢٦): التصدير/الاستيراد شامل كل كبير وصغير،
 * كل حرف وكل صورة، وكود التفعيل أيضاً.
 *
 * المقاس قبل الإصلاح: التصدير كان بيجرّد كود التفعيل ومعرّف الجهاز وكلمة
 * مرور الأرباح وتجزئة القفل وكود الدعوة (وينكّس قيمها من سجل التدقيق)،
 * والاستيراد كان بيُبقي ترخيص الجهاز وتجربته وأقفاله، وحالة الجهاز
 * الجانبية (وضع ليلي/سجل أخطاء/علامة ساعة/أنكور/عدّاد نقلات) ما بتنتقلش.
 * وكمان طبقة بضاعة أول المدة (receiptId = مستند أول المدة) كانت بتترفض
 * في الاستيراد — تصدير البرنامج نفسه غير قابل للاستيراد.
 *
 * القاعدة بعد الإصلاح:
 *  - الملف بيحمل كل AppData بالحرف + deviceState، مختوماً ببصمة.
 *  - الكود بيتنقل ويتحفظ دايماً؛ التفعيل التلقائي بس بعد تحقق على هوية
 *    الجهاز ده. كود جهاز تاني/منتهي/مزور: محفوظ غير مفعَّل، والتفعيل
 *    بمسار النقل الصريح (موافقة + عدّاد)، والاستيراد ما بيصفّرش عدّاداً.
 *  - ملف قديم مجرَّد بلا كود ما يمسحش ترخيص الجهاز الحالي.
 *  - هوية الجهاز ومفتاح توقيعها برّه الملف عمداً (نقلها يبطل حد النقل).
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { setupDom, makeData } from './lib/harness';
import { mintLicenseCode } from './lib/license-fixtures';

process.env.NODE_ENV = 'test';
setupDom({});
const storage: any = await import('../../src/db/storage');
const ml: any = await import('../../src/lib/mobileLicense');
const passwordLib: any = await import('../../src/lib/password');
// تجزئة حقيقية الشكل (pbkdf2$ملح$تجزئة) — نسخة الأمان auto بترفض التالفة
const SYNTH_PROFIT_HASH = await passwordLib.hashPassword('synthetic-profit-password');

const now = '2026-12-10T10:00:00.000Z';
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const logoHash = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

function synth(license: any): any {
  const d: any = makeData({
    customers: [{ id: 'c1', name: 'عميل «أ»\nسطر ثانٍ', phone: '0100', address: 'عنوان', region: 'منطقة', notes: 'ملاحظة', status: 'inactive', representativeId: 'r1', openingBalance: 123.45, createdAt: now, updatedAt: now, active: false }],
    representatives: [{ id: 'r1', name: 'مندوب', phone: '0111', company: 'شركة', region: 'دلتا', notes: 'ن', createdAt: now, updatedAt: now, active: true }],
    products: [{ id: 'p1', name: 'صنف', tradeName: 'تجاري', activeIngredient: 'مادة', concentration: '10%', company: 'منتجة', unit: 'عبوة', purchasePrice: 60.25, salePrice: 100.5, minStock: 2, currentStock: 7, category: 'fungicide', notes: 'ملاحظة صنف', active: false, createdAt: now, updatedAt: now }],
    invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100.5, total: 201, costAtSale: 60.25, knownCostTotal: 120.5, knownQty: 2 }], subtotal: 201, discount: 1, total: 200, notes: 'فاتورة', date: '2026-12-10', createdAt: now, updatedAt: now }],
    collections: [{ id: 'col1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل', amount: 150, date: '2026-12-10', notes: 'تحصيل', createdAt: now, batchId: 'b1' }],
    returns: [{ id: 'ret1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100.5, total: 100.5, costAtSale: 60.25 }], total: 100.5, totalCost: 60.25, refundAmount: 40, date: '2026-12-11', notes: 'مرتجع', createdAt: now, cancelledAt: '2026-12-12T00:00:00.000Z', cancelReason: 'سبب' }],
    stockReceipts: [{ id: 'sr1', representativeId: 'r1', representativeName: 'مندوب', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60.25 }], totalValue: 602.5, paidAmount: 100, date: '2026-12-09', notes: 'استلام', createdAt: now, overpaidNote: 'لا زيادة' }],
    openingStockDocs: [{ id: 'op1', number: 'OPN-20261201-0001', date: '2026-12-01', createdBy: 'المالك', status: 'approved', entryMode: 'import', lines: [{ id: 'ol1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 5, unitCost: 55, costKnown: true, supplierCompany: 'مورد', representativeId: 'r1', representativeName: 'مندوب', batchNumber: 'BATCH-9', expiryDate: '2027-01-01', notes: 'سطر', sourceGroup: 'استيراد', layerId: 'lay2', movementId: 'mov2' }], adjustments: [], notes: 'أول مدة', createdAt: now, approvedAt: now, approvedValue: 275, approvedUnknownLines: 0 }],
    inventoryLayers: [
      { id: 'lay1', productId: 'p1', quantity: 4, unitCost: 60.25, receiptId: 'sr1', date: '2026-12-09' },
      { id: 'lay2', productId: 'p1', quantity: 3, unitCost: 55, receiptId: 'op1', date: '2026-12-01' }
    ],
    representativeReturns: [{ id: 'rr1', representativeId: 'r1', representativeName: 'مندوب', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 60.25 }], totalValue: 60.25, date: '2026-12-11', notes: 'مرتجع مندوب', createdAt: now }],
    payments: [{ id: 'pay1', receiptId: 'sr1', representativeId: 'r1', representativeName: 'مندوب', amount: 100, date: '2026-12-10', notes: 'دفعة', createdAt: now }],
    stockMovements: [{ id: 'mov1', createdAt: now, productId: 'p1', productName: 'صنف', type: 'in', direction: 'in', quantity: 10, reference: 'sr1', date: '2026-12-09', notes: 'حركة' }],
    auditLogs: [{ id: 'a1', action: 'license_adopt', entity: 'license', entityId: 'SYNTH-MACHINE-1', details: 'نقل ترخيص اصطناعي', timestamp: now, amount: 12.5, party: 'عميل', direction: 'in', effectDate: '2026-12-10' }],
    trialStart: '2026-11-01T00:00:00.000Z', trialPeriodDays: 30
  });
  d.settings = { name: 'محل «النور»', phone: '0123', address: 'شارع', logo: LOGO, currency: 'ج.م', profitPassword: SYNTH_PROFIT_HASH, mobileAutoBackupEnabled: false, biometricLockEnabled: true, appLockPinHash: 'pbkdf2$synthetic-pin', inviteCode: 'SYNTH-INVITE', lastMobileBackupDate: '2026-12-15' };
  d.license = license;
  return d;
}

function seedSideState() {
  const ls = (globalThis as any).localStorage;
  ls.setItem('darkMode', 'false');
  ls.setItem('agri-plus-error-log', JSON.stringify([{ time: now, source: 'synth', message: 'خطأ اصطناعي' }]));
  ls.setItem('agri-plus-clock-mark', JSON.stringify({ lastSeenAt: 1765000000000, consumedDays: 9, rollbackMs: 86400000 }));
  ls.setItem('agri-trial-anchor', JSON.stringify({ firstSeenAt: 1761955200000, lastSeenAt: 1765000000000 }));
  ls.setItem('agri-plus-license-transfers', JSON.stringify({ 'cdeadbeef-10': 2 }));
  ls.setItem('agp-invite-code', 'SYNTH-INVITE');
  ls.setItem('agri-lock-attempts', JSON.stringify({ fails: 3, lockedUntil: 1765003600000 }));
  ls.setItem('agri-update-highest-seen', '1070410');
}

// ── ١) رحلة كاملة: تصدير شامل → مسح → استيراد (كود اصطناعي غير حقيقي) ──
const synthLicense = { activated: true, type: 'yearly', machineId: 'SYNTH-MACHINE-1', expiresAt: new Date(Date.now() + 365 * 86400000).toISOString(), activatedAt: now, licenseCode: 'AGRI2.SYNTHETIC-ONLY.SYNTHETIC-SIG' };
const original = synth(synthLicense);
seedSideState();
(globalThis as any).localStorage.setItem('agri-plus-data', JSON.stringify(original));
storage.restoreMemoryCache?.(null);
assert.strictEqual(storage.saveData(storage.loadData(), { allowEmpty: true }), true, 'حفظ تأسيسي');
const exported = storage.exportToJSON();
const parsed = JSON.parse(exported);
assert.strictEqual(parsed.license.licenseCode, synthLicense.licenseCode, 'كود التفعيل في الملف');
assert.strictEqual(parsed.license.machineId, 'SYNTH-MACHINE-1', 'معرّف الجهاز في الملف');
assert.strictEqual(parsed.settings.profitPassword, SYNTH_PROFIT_HASH, 'كلمة مرور الأرباح في الملف');
assert.strictEqual(parsed.settings.appLockPinHash, 'pbkdf2$synthetic-pin', 'تجزئة القفل في الملف');
assert.strictEqual(parsed.settings.inviteCode, 'SYNTH-INVITE', 'كود الدعوة في الملف');
// B2/M-009: ترحيل دفعة الاستلام القديمة بيضيف سطر تدقيق شرعي في المقدمة
assert.ok(parsed.auditLogs.some((a: any) => a.action === 'license_adopt' && a.entityId === 'SYNTH-MACHINE-1'), 'سجل التدقيق بلا كنس');
assert.strictEqual(logoHash(parsed.settings.logo), logoHash(LOGO), 'الشعار بنفس البصمة');
assert.ok(parsed.deviceState, 'حالة الجهاز في الملف');
assert.strictEqual(parsed.deviceState.darkMode, 'false');
assert.strictEqual(parsed.deviceState.licenseTransfers['cdeadbeef-10'], 2, 'عدّاد النقلات في الملف');
const preview = storage.previewImportFromJSON(exported);
assert.strictEqual(preview.success, true, 'المعاينة ناجحة (طبقة أول المدة مقبولة): ' + preview.message);
assert.strictEqual(preview.hasLicenseCode, true, 'المعاينة بتعلن وجود كود تفعيل');

(globalThis as any).localStorage.clear();
storage.restoreMemoryCache?.(null);
const res = await storage.importFromJSON(exported);
assert.strictEqual(res.success, true, 'الاستيراد ناجح: ' + res.message);
const after = storage.loadData();
for (const k of ['customers', 'representatives', 'products', 'collections', 'stockReceipts',
  'openingStockDocs', 'inventoryLayers', 'representativeReturns', 'payments', 'stockMovements', 'auditLogs']) {
  assert.deepStrictEqual(after[k], original[k], `قسم ${k} رجع بالحرف`);
}
// U-31: مرتجع ملغي قديم كاشه 40 بلا حالة رد مسجلة يرجع بعلم مراجعة صريح فقط،
// بلا مستحق مخمّن — ده الفرق الوحيد المسموح في قسم returns.
assert.deepStrictEqual(after.returns,
  original.returns.map((r: any) => ({ ...r, cashRefundReviewNeeded: true })),
  'قسم returns رجع بالحرف + علم مراجعة U-31');
assert.strictEqual(after.returns[0].cashRefundOutstanding, undefined, 'U-31 بلا مستحق مخمّن');
assert.strictEqual(after.invoices[0].total, 200);
assert.strictEqual(after.invoices[0].remaining, 50, 'المتبقي المشتق متزامن');
assert.deepStrictEqual(after.settings, original.settings, 'الإعدادات كلها رجعت (شعار/أقفال/دعوة)');
assert.strictEqual(logoHash(after.settings.logo), logoHash(LOGO), 'بصمة الشعار بعد الاستيراد');
assert.strictEqual(parsed.trialStart, original.trialStart, 'بداية التجربة في الملف الشامل');
assert.strictEqual(after.trialStart, original.trialStart, 'Band B: بداية التجربة بالأقدم بين الجهاز والملف — الاستيراد ما بيجدّدش تجربة');
assert.strictEqual(after.trialPeriodDays, 30);
assert.strictEqual(after.license.licenseCode, synthLicense.licenseCode, 'الكود اتحفظ بعد الاستيراد');
assert.strictEqual(after.license.activated, false, 'كود توقيعه غير صالح ما بيفعّلش تلقائياً');
assert.ok(String(res.message).includes('مش مفعَّل تلقائياً'), 'الرسالة بتقول إنه مش مفعَّل: ' + res.message);
const ls = (globalThis as any).localStorage;
assert.strictEqual(ls.getItem('darkMode'), 'false', 'الوضع الليلي رجع');
assert.ok(String(ls.getItem('agri-plus-error-log')).includes('خطأ اصطناعي'), 'سجل الأخطاء رجع');
assert.strictEqual(JSON.parse(ls.getItem('agri-plus-clock-mark')).consumedDays, 9, 'علامة الساعة رجعت');
assert.strictEqual(JSON.parse(ls.getItem('agri-trial-anchor')).firstSeenAt, 1761955200000, 'أنكور التجربة رجع');
assert.strictEqual(JSON.parse(ls.getItem('agri-plus-license-transfers'))['cdeadbeef-10'], 2, 'عدّاد النقلات رجع');
assert.strictEqual(ls.getItem('agp-invite-code'), 'SYNTH-INVITE');
assert.strictEqual(JSON.parse(ls.getItem('agri-lock-attempts')).fails, 3, 'محاولات القفل رجعت');
assert.strictEqual(ls.getItem('agri-update-highest-seen'), '1070410');

// ── ٢) الاستيراد ما بينزّلش عدّاداً ولا علامة ساعة (نسخة أقدم فوق أحدث) ──
ls.setItem('agri-plus-license-transfers', JSON.stringify({ 'cdeadbeef-10': 3 }));
ls.setItem('agri-plus-clock-mark', JSON.stringify({ lastSeenAt: 1765100000000, consumedDays: 12, rollbackMs: 172800000 }));
const res2 = await storage.importFromJSON(exported);
assert.strictEqual(res2.success, true, res2.message);
assert.strictEqual(JSON.parse(ls.getItem('agri-plus-license-transfers'))['cdeadbeef-10'], 3, 'عدّاد النقلات ما نزلش بالاستيراد');
assert.strictEqual(JSON.parse(ls.getItem('agri-plus-clock-mark')).consumedDays, 12, 'أيام التجربة المستهلكة ما نزلتش');

// ── ٣) كود صالح على نفس الجهاز بيفعّل؛ كود جهاز تاني بيتحفظ بلا تفعيل ──
const minted = await mintLicenseCode('SYNTH-MACHINE-1');
const verifyWithMinted = (code: string, machineId: string) =>
  ml.verifyMobileLicenseCode(code, machineId, { publicKeyHex: minted.pubkeyHex, productId: minted.productId });
const current: any = synth({ activated: false, type: 'trial', machineId: 'SYNTH-MACHINE-1' });
const sameDevice = await storage.resolveImportedLicense(
  { activated: true, type: 'permanent', machineId: 'SYNTH-MACHINE-1', activatedAt: now, licenseCode: minted.code },
  current, verifyWithMinted);
assert.strictEqual(sameDevice.license.activated, true, 'كود صالح لنفس الجهاز بيفعّل تلقائياً: ' + sameDevice.note);
assert.strictEqual(sameDevice.license.licenseCode, minted.code);

const otherCurrent: any = synth({ activated: false, type: 'trial', machineId: 'OTHER-MACHINE-9' });
const otherDevice = await storage.resolveImportedLicense(
  { activated: true, type: 'permanent', machineId: 'SYNTH-MACHINE-1', activatedAt: now, licenseCode: minted.code },
  otherCurrent, verifyWithMinted);
assert.strictEqual(otherDevice.license.activated, false, 'كود جهاز تاني ما بيفعّلش صامتاً');
assert.strictEqual(otherDevice.license.licenseCode, minted.code, 'لكنه بيتحفظ للتفعيل الصريح');
assert.ok(otherDevice.note.includes('حد النقلات'), 'الرسالة بتشرح مسار النقل: ' + otherDevice.note);

// ── ٤) ملف قديم مجرَّد بلا كود ما يمسحش ترخيص الجهاز، وactivated بلا كود ما يفتحش ──
const activatedCurrent: any = synth(synthLicense);
const legacy = await storage.resolveImportedLicense(
  { activated: true, type: 'yearly', machineId: '' }, activatedCurrent, verifyWithMinted);
assert.strictEqual(legacy.license.licenseCode, synthLicense.licenseCode, 'ترخيص الجهاز الحالي فضل');
const trialCurrent: any = synth({ activated: false, type: 'trial', machineId: 'M1' });
const forged = await storage.resolveImportedLicense(
  { activated: true, type: 'permanent', machineId: 'M1' }, trialCurrent, verifyWithMinted);
assert.strictEqual(forged.license.activated, false, 'activated=true بلا كود ما بيفتحش البرنامج');

// ── ٥) ملف متلاعب فيه لسه بيترفض رغم الشمول ──
const tampered = JSON.parse(exported);
tampered.customers[0].name = 'متلاعب';
const rejected = await storage.importFromJSON(JSON.stringify(tampered));
assert.strictEqual(rejected.success, false, 'بصمة الملف الشامل بتحمي محتواه كله');

console.log('PASS E971: نسخة شاملة (كل حرف وصورة وكود تفعيل) — رحلة كاملة، تفعيل مشروط بالتحقق على الجهاز، عدّادات ما بتنزلش، وملف قديم ما يمسحش الترخيص');
