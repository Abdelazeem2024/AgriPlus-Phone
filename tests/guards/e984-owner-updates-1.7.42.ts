/** E984 (1.7.42): تحيات المساعد + جرس الإشعارات (تحديث + إعلانات شركة
 *  موقّعة) + إعدادات بلا شرح + تباين ليلي + أكواد DAYS من التفعيل. */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { setupDom } from './lib/harness';
import { localDay, localYmd } from './lib/localDay';

setupDom({});
process.env.NODE_ENV = 'test';
const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const ls: any = (globalThis as any).localStorage;

// ── ١) التحية بصفة عامة، دون كسر النوايا الحسابية ──────────────────────
const ai: any = await import('../../src/lib/aiEngine');
const emptyData: any = {
  customers: [], representatives: [], products: [], invoices: [], returns: [],
  collections: [], stockReceipts: [], repPayments: [], openingBalances: []
};
for (const g of ['السلام عليكم', 'صباح الخير', 'مساء الخير', 'أخبارك إيه', 'إنت عامل إيه',
  'ازيك', 'أهلاً وسهلاً', 'مرحباً', 'شكراً', 'مع السلامة', 'hello']) {
  const r = ai.understandAndExecute(g, emptyData);
  assert.strictEqual(r.understood, true, `تحية بلا رد: ${g}`);
  assert.strictEqual(r.intent, 'greeting', `تحية لم تُفهم كتحية: ${g}`);
  assert.ok(r.title && r.title.length > 3, `رد تحية فارغ: ${g}`);
}
const salam = ai.understandAndExecute('السلام عليكم', emptyData);
assert.ok(salam.title.includes('وعليكم السلام'), 'رد السلام عليكم صحيح');
const mixed = ai.understandAndExecute('السلام عليكم كام ربح اليوم', emptyData);
assert.strictEqual(mixed.intent, 'profit_summary', 'التحية ما كسرتش نية الربح');
const nonsense = ai.understandAndExecute('وت', emptyData);
assert.strictEqual(nonsense.understood, false, 'الكلام غير المفهوم لسه بيطلب توضيح');

// ── ٢) إعلانات الشركة الموقّعة ───────────────────────────────────────────
const ann: any = await import('../../src/lib/announcements');
assert.strictEqual(ann.announcementsEnabled(), false, 'بلا رابط/مفتاح: الإعلانات معطّلة بأمان');
assert.deepStrictEqual(await ann.refreshAnnouncements(true), [], 'بلا ضبط: صفر طلبات وصفر أخطاء');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pubHex = (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
const items = [{ id: 'a1', title: 'مبيد جديد', body: 'وصل مبيد كذا', date: '2026-12-17' }];
const feedBase = {
  product: 'com.agriplus.app',
  publishedAt: '2026-12-17T00:00:00Z',
  expiresAt: '2027-03-17T00:00:00Z',
  items
};
const payload = ann.announcementPayload(feedBase);
const signature = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64');
const feed = { ...feedBase, signature };
const now = Date.parse('2026-12-20T00:00:00Z');
assert.deepStrictEqual(await ann.verifyAnnouncementFeed(feed, pubHex, now), items, 'إعلان موقّع صحيح يُقبل');
const tampered = { ...feed, items: [{ ...items[0], title: 'مبيد مزوّر' }] };
assert.strictEqual(await ann.verifyAnnouncementFeed(tampered, pubHex, now), null, 'إعلان معدّل يُرفض');
const other = crypto.generateKeyPairSync('ed25519');
const otherHex = (other.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
assert.strictEqual(await ann.verifyAnnouncementFeed(feed, otherHex, now), null, 'مفتاح غريب يُرفض');
assert.strictEqual(await ann.verifyAnnouncementFeed(feed, pubHex, Date.parse('2027-04-01T00:00:00Z')), null,
  'ملف منتهي الصلاحية يُرفض');
assert.strictEqual(await ann.verifyAnnouncementFeed({ ...feed, product: 'x' }, pubHex, now), null,
  'منتج غلط يُرفض');

// الجرس يجمع التحديث + الإعلانات، والضبط متغيرا بناء
const bell = read('src/components/NotificationBell.tsx');
assert.ok(bell.includes('notification-bell') && bell.includes('يوجد تحديث جديد للبرنامج')
  && bell.includes('lastKnownManifest') && bell.includes('refreshAnnouncements'),
  'الجرس: تحديث + إعلانات في مكان واحد');
const wf = read('.github/workflows/build-android.yml');
assert.ok(wf.includes('AGRI_ANNOUNCE_URL') && wf.includes('AGRI_ANNOUNCE_PUBKEY_HEX')
  && wf.includes('VITE_AGRI_ANNOUNCE_URL'), 'رابط/مفتاح الإعلانات متغيرا بناء اختياريان');
assert.ok(read('src/components/TopBar.tsx').includes('NotificationBell'), 'الجرس في الشريط العلوي');

// ── ٣) الإعدادات U-21: نص المالك حرفيًا، بلا مفتاح تحديث تلقائي ────────
const settings = read('src/pages/Settings.tsx');
assert.ok(!settings.includes('التحديث التلقائي')
  && !settings.includes('auto-update-check-toggle'),
  'U-21: لا عنوان ولا مفتاح تحديث تلقائي');
for (const exact of ['البحث عن تحديثات', "'جاري البحث'",
  "none: 'أنت على أحدث نسخة من البرنامج'", 'يوجد تحديث، هل تريد التحديث الآن؟',
  'data-testid="check-for-updates"', 'data-testid="update-confirm"',
  'data-testid="update-later"'])
  assert.ok(settings.includes(exact), 'U-21: موجود حرفيًا: ' + exact);
assert.ok(/>\s*موافق\s*</.test(settings) && />\s*لاحقًا\s*</.test(settings),
  'U-21: موافق/لاحقًا حرفيًا');
assert.ok(!settings.includes('update-privacy-notice') && !settings.includes('UPDATE_PRIVACY_NOTICE'),
  'لا شرح خصوصية في الإعدادات');

// ── ٤) تباين الوضع الليلي (WCAG ≥ 4.5) ──────────────────────────────────
const css = read('src/index.css');
function luminance(hex: string): number {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
for (const [bgClass, bg, textClass, text] of [
  ['bg-amber-50', '#451a03', 'text-amber-800', '#fde68a'],
  ['bg-red-50', '#450a0a', 'text-red-700', '#fecaca'],
  ['bg-emerald-50', '#022c22', 'text-emerald-800', '#a7f3d0'],
  ['bg-blue-50', '#172554', 'text-blue-800', '#bfdbfe']
] as const) {
  assert.ok(css.includes(`.dark .${bgClass}`) && css.includes(bg), `خلفية ليلية لـ${bgClass}`);
  assert.ok(css.includes(`.dark .${textClass}`) && css.includes(text), `نص ليلي لـ${textClass}`);
  assert.ok(contrast(bg, text) >= 4.5, `تباين ${bgClass} الليلي ${contrast(bg, text).toFixed(2)} < 4.5`);
}

// ── ٥) أكواد DAYS: قبول، مدة من التفعيل، انتهاء، بلا تمديد ─────────────
const lic: any = await import('../../src/lib/mobileLicense');
const machine = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
function makeCode(type: string, expiry: string): string {
  const p = ['PROD-002', machine, type, expiry, '20261217', '0', '20261217'].join('|');
  const sig = crypto.sign(null, Buffer.from(p, 'utf8'), privateKey);
  return `AGRI2.${Buffer.from(p, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
}
ls.clear();
const days7 = makeCode('DAYS7', '7');
const accepted = await lic.verifyMobileLicenseCode(days7, machine, { publicKeyHex: pubHex });
assert.strictEqual(accepted.valid, true, 'DAYS7 يُقبل: ' + accepted.message);
const daysLeft = (Date.parse(accepted.expiresAt) - Date.now()) / (24 * 3600 * 1000);
assert.ok(daysLeft > 6.9 && daysLeft <= 7.01, `المدة ٧ أيام من التفعيل (${daysLeft.toFixed(2)})`);
// إعادة الإدخال لا تمدّد: المرساة الأقدم هي الحكم
const again = await lic.verifyMobileLicenseCode(days7, machine, { publicKeyHex: pubHex });
assert.strictEqual(again.expiresAt, accepted.expiresAt, 'إعادة إدخال الكود ما مدّدتش المدة');
// مرساة قديمة (تفعيل من ٨ أيام) ⇒ منتهٍ
const anchors = JSON.parse(ls.getItem(lic.DAYS_ANCHOR_KEY));
for (const k of Object.keys(anchors)) anchors[k] = Date.now() - 8 * 24 * 3600 * 1000;
ls.setItem(lic.DAYS_ANCHOR_KEY, JSON.stringify(anchors));
const expired = await lic.verifyMobileLicenseCode(days7, machine, { publicKeyHex: pubHex });
assert.strictEqual(expired.valid, false, 'DAYS7 بعد ٨ أيام من التفعيل منتهٍ');
assert.strictEqual(expired.reason, 'expired');
// صيغ فاسدة مرفوضة، وPERM/YEAR كما هي
ls.clear();
assert.strictEqual((await lic.verifyMobileLicenseCode(makeCode('DAYS0', '0'), machine, { publicKeyHex: pubHex })).valid, false, 'DAYS0 مرفوض');
assert.strictEqual((await lic.verifyMobileLicenseCode(makeCode('DAYS7', '30'), machine, { publicKeyHex: pubHex })).valid, false, 'DAYS7 بمدة غير مطابقة مرفوض');
assert.strictEqual((await lic.verifyMobileLicenseCode(makeCode('DAYS3651', '3651'), machine, { publicKeyHex: pubHex })).valid, false, 'DAYS3651 فوق الحد مرفوض');
assert.strictEqual((await lic.verifyMobileLicenseCode(makeCode('PERM', 'PERM'), machine, { publicKeyHex: pubHex })).valid, true, 'PERM كما هو');
assert.strictEqual((await lic.verifyMobileLicenseCode(makeCode('YEAR', localYmd(365)), machine, { publicKeyHex: pubHex })).valid, true, 'YEAR كما هو');


// ── ٦) المصروفات: إدخال/تعديل/حذف × كل الصفحات + فترة + تصدير/استيراد ──
const exp: any = await import('../../src/lib/expenses');
const profitLib: any = await import('../../src/lib/profit');
let expenses: any[] = [
  { id: 'x1', category: 'إيجار', amount: 1000, date: '2026-12-01', note: '', createdAt: '2026-12-01T00:00:00Z' },
  { id: 'x2', category: 'نقل وشحن', amount: 250.5, date: '2026-12-15', note: 'شحنة', createdAt: '2026-12-15T00:00:00Z' },
  { id: 'x3', category: 'إيجار', amount: 1000, date: '2026-11-01', note: '', createdAt: '2026-11-01T00:00:00Z' }
];
assert.strictEqual(exp.totalExpenses(expenses), 2250.5, 'إجمالي المصروفات');
assert.strictEqual(exp.totalExpenses(expenses, '2026-12-01', '2026-12-31'), 1250.5, 'مصروفات ديسمبر بالفترة');
assert.deepStrictEqual(exp.expensesByCategory(expenses, '2026-12-01', '2026-12-31'),
  [{ category: 'إيجار', total: 1000, count: 1 }, { category: 'نقل وشحن', total: 250.5, count: 1 }],
  'تصنيف مصروفات الفترة');
// ربح معروف ٢٠٠٠ − مصروفات الفترة ١٢٥٠٫٥ = ٧٤٩٫٥ في كل الصفحات (مصدر واحد)
const baseProfit = profitLib.computeProfit(
  [{ id: 'i1', date: '2026-12-10', total: 3000, discount: 0, items: [{ productId: 'p1', quantity: 10, unitPrice: 300, total: 3000, costAtSale: 100 }] }],
  [], []);
assert.strictEqual(baseProfit.netProfit, 2000, 'ربح قبل المصروفات');
const afterExp = exp.applyExpensesToProfit(baseProfit, exp.totalExpenses(expenses, '2026-12-01', '2026-12-31'));
assert.strictEqual(afterExp.netProfit, 749.5, 'صافي الربح بعد مصروفات الفترة');
assert.strictEqual(afterExp.knownProfit, 749.5, 'المعروف بعد المصروفات نفس الرقم');
// تعديل ثم حذف ينعكسان فوراً على الإجمالي وصافي الربح
expenses = expenses.map(e => e.id === 'x2' ? { ...e, amount: 300 } : e);
assert.strictEqual(exp.totalExpenses(expenses, '2026-12-01', '2026-12-31'), 1300, 'بعد تعديل مصروف');
expenses = expenses.filter(e => e.id !== 'x1');
assert.strictEqual(exp.totalExpenses(expenses, '2026-12-01', '2026-12-31'), 300, 'بعد حذف مصروف');
assert.strictEqual(exp.applyExpensesToProfit(baseProfit, 300).netProfit, 1700, 'الربح رجع بعد الحذف');
// تحقق الإدخال
assert.strictEqual(exp.validateExpense({ category: 'إيجار', amount: 0, date: '2026-12-01' }).ok, false, 'مبلغ صفر مرفوض');
assert.strictEqual(exp.validateExpense({ category: '', amount: 10, date: '2026-12-01' }).ok, false, 'بلا تصنيف مرفوض');
assert.strictEqual(exp.validateExpense({ category: 'إيجار', amount: 10.999, date: '2026-12-01' }).ok, false, '٣ خانات مرفوض');
assert.strictEqual(exp.validateExpense({ category: 'إيجار', amount: 10, date: '2026-13-01' }).ok, false, 'تاريخ فاسد مرفوض');
// المساعد: صافي ربح الشهر بعد المصروفات بنفس الرقم
const todayLocal = localDay(0); // يوم محلي لا UTC: عند حد الشهر فاتورة «النهارده» لازم تقع في شهر المساعد الحالي
const aiData: any = { ...emptyData,
  settings: { profitPassword: 'pbkdf2$seed$hash', profitRecoveryHash: 'pbkdf2$seed' },
  expenses: [
  { id: 'x9', category: 'إيجار', amount: 500, date: todayLocal, note: '', createdAt: '' }
], invoices: [{ id: 'i9', customerId: 'c1', customerName: 'ع', date: todayLocal,
  total: 3000, discount: 0, items: [{ productId: 'p1', quantity: 10, unitPrice: 300, total: 3000, costAtSale: 100 }] }] };
// U-15: مقفول الأول، وبعد الفتح نفس الرقم
const gate984: any = await import('../../src/lib/profitGate');
gate984.lockProfit();
const lockedAiProfit = ai.understandAndExecute('كام ربح الشهر', aiData);
assert.ok(String(lockedAiProfit.summary).includes(gate984.PROFIT_LOCKED_LABEL),
  'U-15: المساعد مقفول قبل الفتح: ' + lockedAiProfit.summary);
gate984.unlockProfit();
const aiProfit = ai.understandAndExecute('كام ربح الشهر', aiData);
assert.ok(aiProfit.stats?.some((st: any) => st.label === 'المصروفات'), 'المساعد يعرض المصروفات');
assert.ok(String(aiProfit.summary).includes('1,500') || String(aiProfit.summary).includes('١٬٥٠٠')
  || aiProfit.stats?.some((st: any) => st.label === 'صافي الربح' && /1,500|١٬٥٠٠/.test(st.value)),
  'المساعد: ٢٠٠٠ − ٥٠٠ = ١٥٠٠');
// تقرير المصروفات بالفترة في التقارير + صفحة المصروفات + القائمة
const reports = read('src/pages/Reports.tsx');
assert.ok(reports.includes('ExpensesPeriodReport') && reports.includes('expenses-report-from')
  && reports.includes('إجمالي المصروفات'), 'تقرير «المصروفات» بالفترة وإجماليه في التقارير');
assert.ok(read('src/pages/Expenses.tsx').includes('expense-save'), 'صفحة المصروفات موجودة');
assert.ok(read('src/components/Sidebar.tsx').includes('/expenses'), 'المصروفات في القائمة');
// تصدير/استيراد يشمل المصروفات بالحرف
const storage: any = await import('../../src/db/storage');
ls.clear(); storage.restoreMemoryCache?.(null);
const seedData = storage.getDefaultData();
seedData.expenses = expenses;
seedData.customers = [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', openingBalance: 0, createdAt: '', updatedAt: '' }];
assert.strictEqual(storage.saveData(seedData, { allowEmpty: true }), true, 'حفظ بذرة المصروفات');
const exported = storage.exportToJSON();
assert.deepStrictEqual(JSON.parse(exported).expenses, expenses, 'المصروفات في ملف التصدير');
ls.clear(); storage.restoreMemoryCache?.(null);
const imp = await storage.importFromJSON(exported);
assert.strictEqual(imp.success, true, 'استيراد ملف المصروفات: ' + imp.message);
assert.deepStrictEqual(storage.loadData().expenses, expenses, 'المصروفات رجعت بالحرف بعد الاستيراد');
// ملف قديم بلا قسم مصروفات لا يمسح الحالية
const legacy = JSON.parse(exported); delete legacy.expenses;
for (const k of Object.keys(legacy)) if (/integrity|fingerprint|seal/i.test(k)) delete legacy[k];
// B1/M-029: المصروفات بقت قسماً محسوباً — غيابها مع وجودها عندك محتاج إقرار صريح
const imp2 = await storage.importFromJSON(JSON.stringify(legacy), { acknowledgeMissing: true });
assert.strictEqual(imp2.success, true, 'ملف قديم بلا مصروفات يُستورد: ' + imp2.message);
assert.deepStrictEqual(storage.loadData().expenses, expenses, 'المصروفات الحالية لم تُمسح');

// ── ٧) صنف سريع + بحث الفاتورة من أول حرف ────────────────────────────────
const ps: any = await import('../../src/lib/productSearch');
const catalog: any[] = [
  { id: 'p1', name: 'أبامكتين ١٫٨٪', company: 'شركة أ', salePrice: 120, currentStock: 5 },
  { id: 'p2', name: 'مانكوزيب', company: 'شركة ب', salePrice: 200, currentStock: 3 },
  { id: 'p3', name: 'أسيتامبريد', company: 'شركة أ', salePrice: 90, currentStock: 0 },
  { id: 'p4', name: 'أبامكتين موقوف', company: '', salePrice: 1, currentStock: 1, active: false }
];
assert.deepStrictEqual(ps.searchProducts(catalog, 'ا').map((p: any) => p.id), ['p1', 'p3', 'p2'],
  'أول حرف «ا» يظهر الأصناف البادئة به (والموقوف لا يظهر)');
assert.deepStrictEqual(ps.searchProducts(catalog, 'أبا').map((p: any) => p.id), ['p1'], 'بحث بالهمزة');
assert.deepStrictEqual(ps.searchProducts(catalog, 'مان').map((p: any) => p.id), ['p2'], 'بحث جزئي');
assert.deepStrictEqual(ps.searchProducts(catalog, ''), [], 'بلا حرف لا نتائج');
assert.ok(read('src/pages/Products.tsx').includes('quick-product-save'), 'إضافة صنف سريعة: اسم + سعر + حفظ');
const newInvoice = read('src/pages/NewInvoice.tsx');
assert.ok(newInvoice.includes('searchProducts') && newInvoice.includes('invoice-quick-add-product')
  && newInvoice.includes('اكتب أول حرف'), 'الفاتورة: أول حرف + إضافة صنف جديد عند غيابه');

console.log('PASS E984: تحيات + جرس (تحديث/إعلانات موقّعة) + إعدادات بلا شرح + تباين ليلي ≥4.5 + DAYS من التفعيل بلا تمديد + مصروفات × صفحات/فترة/تصدير + صنف سريع وبحث أول حرف');
