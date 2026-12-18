/**
 * E976: فشلات محاكاة متعددة الطرق ٢٠٢٦-١٢-١٦ (226/234) — سياسة كل فشل:
 *
 *  E04/F05 بيع فوق المخزون: قرار مالك معتمد (بيع قبل تسجيل الاستلام) — مش
 *    رفض مطلق. تأكيد واضح قبل الحفظ (متاح/مطلوب/فرق/رصيد بعد البيع/تكلفة
 *    الفرق غير معروفة)، رفض التأكيد = لا فاتورة ولا تغيير، وقبوله = مخزون
 *    سالب موسوم «رصيد سالب — محتاج جرد» وسطر costUnknown بتكلفة null،
 *    واستلام لاحق بيظبط الطبقات على الرصيد (مفيش طبقات شبحية).
 *    (المحاكاة ما رصدتش التأكيد لأن confirm عندها بيرجع true بلا تسجيل.)
 *  E19 تحصيل حر فوق الرصيد بلا asAdvance: رفض متجر بلا تغيير. الرصيد
 *    الدائن ما بيحصلش إلا بدفعة مقدمة صريحة، وشاشة التحصيلات بتأكّد
 *    بالأرقام قبل ما تخلق/تكبّر دائنًا. (في المحاكاة كان الرصيد قبل E19
 *    ‏200200 بسبب فاتورة E04 المقبولة بتأكيد، فالتحصيل مكانش فوق الرصيد
 *    أصلًا — هنا الحالة معزولة: مديونية ١٠٠ وتحصيل حر 99999.)
 *  E28/E32 اسم فارغ (عميل/مندوب) + صنف فارغ: رفض متجر وواجهة.
 *  E29/E31 مكرر بنفس الاسم: تأكيد بيسمّي الموجود — إلغاء = لا سجل،
 *    تأكيد = سجل منفصل مشروع (عميلين/صنفين بنفس الاسم حالة حقيقية).
 *    بيانات قديمة/مستوردة فيها مكرر ما بتتكسرش (الاستيراد ما بيعدّيش
 *    على البوابة، وتعديل المكرر بلا تغيير اسمه ما بيسألش).
 *  E30 أسعار سالبة: رفض متجر وواجهة؛ الصفر مسموح في المتجر (غير مسجَّل).
 *  + استيراد رصيد سالب: كان مرفوضًا فتصدير البرنامج نفسه بعد بيع فوق
 *    المخزون ما بيتسترجعش — بقى مقبولًا (طبقات سالبة/أسعار سالبة لسه رفض).
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';
import { entityNameKey, productNumbersError } from '../../src/lib/entityValidation';
import { stockReportRows, valuationSummary } from '../../src/lib/stockValue';
import { validateImportData } from '../../src/db/importValidation';

const now = '2026-12-01T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'أحمد', phone: '0100', address: '', region: 'المنيا', notes: '', status: 'active', openingBalance: 100, openingBalanceDate: '2026-12-01', createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب الشركة', phone: '0111', company: 'شركة أ', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [
    { id: 'p1', name: 'مبيد', tradeName: '', activeIngredient: 'مادة س', concentration: '', company: 'شركة أ', unit: 'عبوة', purchasePrice: 80, salePrice: 200, minStock: 1, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now },
    { id: 'p2', name: 'سماد', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 30, salePrice: 50, minStock: 0, currentStock: 0, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now }
  ],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 80, date: '2026-12-01', receiptId: '' }]
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
const confirms: string[] = [];
let confirmAnswer = true;
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = (m: string) => { confirms.push(String(m)); return confirmAnswer; };

const app = await renderApp();
const store: any = app.ctx();
const call = async (fn: () => any) => { let r: any; await app.act(async () => { r = fn(); }); return r; };
const d = () => savedData();

// ── وحدات التطبيع/الأسعار ────────────────────────────────────────────────
assert.strictEqual(entityNameKey('أحمد'), entityNameKey('احمد'), 'طي الهمزة في مفتاح التكرار');
assert.strictEqual(entityNameKey('فاطمة'), entityNameKey('فاطمه'), 'طي التاء المربوطة');
assert.ok(productNumbersError({ salePrice: -10 }), 'سعر بيع سالب خطأ');
assert.ok(productNumbersError({ purchasePrice: -5 }), 'سعر شراء سالب خطأ');
assert.strictEqual(productNumbersError({ salePrice: 0, purchasePrice: 0, minStock: 0 }), null, 'الصفر = غير مسجَّل، مسموح في المتجر');

// ── E28/E32: اسم فارغ مرفوض متجرًا بلا تغيير ────────────────────────────
assert.strictEqual(await call(() => store.addCustomer({ name: '', phone: '', openingBalance: 0 })), false, 'E28 عميل بلا اسم مرفوض');
assert.strictEqual(await call(() => store.addCustomer({ name: '   ', phone: '1', openingBalance: 0 })), false, 'E28 عميل مسافات مرفوض');
assert.strictEqual(await call(() => store.addRepresentative({ name: '' })), false, 'E32 مندوب بلا اسم مرفوض');
assert.strictEqual(await call(() => store.addProduct({ name: ' ', salePrice: 10, purchasePrice: 5, unit: 'عبوة', minStock: 0 })), false, 'صنف بلا اسم مرفوض');
assert.strictEqual(d().customers.length, 1, 'مفيش عميل فارغ اتسجل');
assert.strictEqual(d().representatives.length, 1, 'مفيش مندوب فارغ اتسجل');
assert.strictEqual(d().products.length, 2, 'مفيش صنف فارغ اتسجل');
assert.ok(alerts.some(a => a.includes('اسم العميل مطلوب')), 'رفض العميل الفارغ برسالة');
assert.strictEqual(await call(() => store.updateCustomer('c1', { name: '' })), false, 'تعديل عميل لاسم فارغ مرفوض');
assert.strictEqual(await call(() => store.updateRepresentative('r1', { name: '  ' })), false, 'تعديل مندوب لاسم فارغ مرفوض');
assert.strictEqual(d().customers[0].name, 'أحمد', 'اسم العميل ثابت بعد الرفض');

// ── E30: أسعار سالبة مرفوضة بلا تغيير ───────────────────────────────────
assert.strictEqual(await call(() => store.addProduct({ name: 'صنف خطأ', salePrice: -10, purchasePrice: -5, unit: 'عبوة', minStock: 0 })), false, 'E30 أسعار سالبة مرفوضة');
assert.strictEqual(await call(() => store.addProduct({ name: 'صنف خطأ ٢', salePrice: 10, purchasePrice: -5, unit: 'عبوة', minStock: 0 })), false, 'سعر شراء سالب وحده مرفوض');
assert.strictEqual(await call(() => store.updateProduct('p1', { salePrice: -1 })), false, 'تعديل سعر بيع لسالب مرفوض');
assert.strictEqual(d().products.length, 2, 'مفيش صنف بأسعار سالبة اتسجل');
assert.strictEqual(d().products.find((p: any) => p.id === 'p1').salePrice, 200, 'سعر p1 ثابت');

// ── E29/E31: مكرر = تأكيد يسمّي الموجود؛ إلغاء بلا سجل، تأكيد بسجل مشروع ──
confirmAnswer = false;
const confirmsBefore = confirms.length;
assert.strictEqual(await call(() => store.addCustomer({ name: 'أحمد', phone: '0222', openingBalance: 0 })), false, 'E29 إلغاء تأكيد المكرر = لا عميل');
assert.strictEqual(d().customers.length, 1, 'مفيش عميل مكرر بعد الإلغاء');
assert.ok(confirms.length > confirmsBefore && confirms.at(-1)!.includes('نفس الاسم') && confirms.at(-1)!.includes('0100'),
  'التأكيد بيسمّي الموجود وهاتفه: ' + confirms.at(-1));
assert.strictEqual(await call(() => store.addCustomer({ name: 'احمد', phone: '0333', openingBalance: 0 })), false,
  'E29 اختلاف همزة ما بيعدّيش كاسم جديد صامت');
assert.strictEqual(await call(() => store.addProduct({ name: 'مبيد', salePrice: 200, purchasePrice: 80, unit: 'عبوة', minStock: 0, company: 'شركة ب' })), false,
  'E31 إلغاء تأكيد صنف مكرر = لا صنف');
assert.strictEqual(d().products.length, 2, 'مفيش صنف مكرر بعد الإلغاء');
assert.ok(confirms.at(-1)!.includes('شركة أ'), 'تأكيد الصنف بيسمّي شركة الموجود');

confirmAnswer = true;
assert.strictEqual(await call(() => store.addCustomer({ name: 'أحمد', phone: '0444', region: 'أسيوط', openingBalance: 0 })), true,
  'E29 تأكيد صريح = عميل تاني بنفس الاسم مشروع');
assert.strictEqual(d().customers.filter((c: any) => c.name === 'أحمد').length, 2, 'عميلان بنفس الاسم بعد تأكيد');
// تعديل المكرر القديم بلا تغيير اسمه ما بيسألش (بيانات قديمة ما بتتكسرش)
const dupId = d().customers.find((c: any) => c.phone === '0444').id;
const confirmsBeforeEdit = confirms.length;
assert.strictEqual(await call(() => store.updateCustomer(dupId, { name: 'أحمد', phone: '0555' })), true, 'تعديل مكرر قديم بيعدّي');
assert.strictEqual(confirms.length, confirmsBeforeEdit, 'بلا سؤال تكرار عند عدم تغيير الاسم');
// إعادة تسمية لاسم موجود بتسأل
confirmAnswer = false;
assert.strictEqual(await call(() => store.updateProduct('p2', { name: 'مبيد' })), false, 'تسمية صنف لاسم موجود وإلغاء التأكيد = رفض');
assert.strictEqual(d().products.find((p: any) => p.id === 'p2').name, 'سماد', 'اسم p2 ثابت');

// ── E04/F05: بيع فوق المخزون — تأكيد، لا رفض مطلق ولا قبول صامت ─────────
confirmAnswer = false;
const invShort = (qty: number, pid = 'p1', price = 200) => ({
  customerId: 'c1', customerName: 'أحمد',
  items: [{ productId: pid, productName: pid === 'p1' ? 'مبيد' : 'سماد', quantity: qty, unitPrice: price, total: qty * price }],
  subtotal: qty * price, discount: 0, total: qty * price, notes: '', date: '2026-12-10'
});
assert.strictEqual(await call(() => store.addInvoice(invShort(15))), false, 'E04 رفض تأكيد النقص = لا فاتورة');
assert.strictEqual(d().invoices.length, 0, 'مفيش فاتورة بعد رفض التأكيد');
assert.strictEqual(d().products.find((p: any) => p.id === 'p1').currentStock, 10, 'المخزون ثابت 10');
const shortageMsg = confirms.at(-1)!;
assert.ok(/المتاح 10/.test(shortageMsg) && /المطلوب 15/.test(shortageMsg) && /الفرق 5/.test(shortageMsg)
  && /الرصيد بعد البيع -5/.test(shortageMsg) && shortageMsg.includes('غير معروفة'),
  'تحذير النقص بيسمّي متاح/مطلوب/فرق/رصيد بعد/تكلفة مجهولة: ' + shortageMsg.replace(/\s+/g, ' ').slice(0, 220));

confirmAnswer = true;
assert.strictEqual(await call(() => store.addInvoice(invShort(3, 'p2'), 600)), true, 'F05 تأكيد النقص = بيع قبل الاستلام مشروع');
assert.strictEqual(d().products.find((p: any) => p.id === 'p2').currentStock, -3, 'المخزون -3 بعد تأكيد');
const shortItem = d().invoices.at(-1).items[0];
assert.strictEqual(shortItem.costUnknown, true, 'سطر النقص موسوم costUnknown');
assert.strictEqual(shortItem.costAtSale, null, 'تكلفة النقص null مش صفر');
assert.strictEqual(shortItem.costShortfallQty, 3, 'كمية النقص المجهولة 3');
const rowP2 = stockReportRows(d().products, d().inventoryLayers).find(r => r.name === 'سماد')!;
assert.ok(rowP2.status.includes('رصيد سالب — محتاج جرد'), 'تقرير المخزون بيوسم السالب: ' + rowP2.status);
assert.strictEqual(valuationSummary(d().products, d().inventoryLayers).value, 800, 'التقييم من طبقات p1 بس (10×80) بلا قيمة وهمية للسالب');

// استلام لاحق بيظبط الطبقات على الرصيد: -3 + 10 = 7، طبقات 7 مش 10
assert.strictEqual(await call(() => store.addStockReceipt({
  representativeId: 'r1', representativeName: 'مندوب الشركة', date: '2026-12-11', notes: '', paidAmount: 0,
  items: [{ productId: 'p2', productName: 'سماد', quantity: 10, unitCost: 40 }]
})), true, 'استلام بعد بيع النقص بيعدّي');
assert.strictEqual(d().products.find((p: any) => p.id === 'p2').currentStock, 7, 'رصيد p2 بقى 7');
const p2Layers = (d().inventoryLayers || []).filter((l: any) => l.productId === 'p2');
assert.strictEqual(p2Layers.reduce((s: number, l: any) => s + l.quantity, 0), 7, 'طبقات p2 = الرصيد 7 (اتقصت 3 النقص)');
assert.strictEqual(p2Layers.reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0), 280, 'قيمة طبقات p2 = 7×40');

// ── E19: تحصيل حر فوق الرصيد بلا asAdvance مرفوض؛ الدائن بمقدمة صريحة بس ──
// مديونية c1 دلوقتي: افتتاحي 100 (فاتورة النقص اتدفعت كاملة مع البيع)
const collectionsBefore = d().collections.length;
assert.strictEqual(await call(() => store.addCollection({ customerId: 'c1', customerName: 'أحمد', amount: 99999, date: '2026-12-12', notes: '' })), false,
  'E19 تحصيل حر 99999 على مديونية 100 بلا مقدمة مرفوض');
assert.strictEqual(d().collections.length, collectionsBefore, 'مفيش تحصيل اتسجل بعد الرفض');
assert.ok(alerts.at(-1)!.includes('دفعة مقدمة'), 'رسالة الرفض بتقول البديل الصريح: ' + alerts.at(-1));
assert.strictEqual(await call(() => store.addCollection({ customerId: 'c1', customerName: 'أحمد', amount: 50, date: '2026-12-12', notes: '' })), true,
  'تحصيل حر داخل المديونية بيعدّي وبيتوزع');
assert.strictEqual(await call(() => store.addCollection(
  { customerId: 'c1', customerName: 'أحمد', amount: 200, date: '2026-12-12', notes: 'عربون' }, { asAdvance: true })), true,
  'دفعة مقدمة صريحة فوق الباقي (50) مشروع — تأكيدها في الواجهة تحت');
const c1Balance = 100 + d().invoices.filter((i: any) => i.customerId === 'c1').reduce((s: number, i: any) => s + i.total, 0)
  - d().collections.filter((c: any) => c.customerId === 'c1').reduce((s: number, c: any) => s + c.amount, 0);
assert.strictEqual(c1Balance, -150, 'الرصيد الدائن -150 من مقدمة صريحة بس، طلع ' + c1Balance);

await app.unmount();

// ── استيراد: سالب/مكرر قديم ما بيتكسرش، أسعار سالبة لسه رفض ─────────────
const legacy = makeData({
  customers: [
    { id: 'c1', name: 'أحمد', phone: '', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now },
    { id: 'c2', name: 'أحمد', phone: '1', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now }
  ],
  products: [
    { id: 'p1', name: 'مبيد', purchasePrice: 80, salePrice: 200, minStock: 0, currentStock: -3, createdAt: now, updatedAt: now },
    { id: 'p2', name: 'مبيد', purchasePrice: 70, salePrice: 190, minStock: 0, currentStock: 5, createdAt: now, updatedAt: now }
  ]
});
assert.deepStrictEqual(validateImportData(legacy), [], 'استيراد مكرر قديم + رصيد سالب معتمد بيعدّي (تصدير البرنامج نفسه قابل للاسترجاع)');
const badPrice = makeData({ products: [{ id: 'p1', name: 'مبيد', purchasePrice: -5, salePrice: -10, minStock: 0, currentStock: 0, createdAt: now, updatedAt: now }] });
assert.ok(validateImportData(badPrice).length > 0, 'استيراد أسعار سالبة لسه مرفوض');

// ── واجهة: رفض بلا قفل نموذج، وتأكيد مقدمة بالأرقام ─────────────────────
const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
assert.ok(read('src/pages/Customers.tsx').includes("appAlert('أدخل اسم العميل')"), 'واجهة العميل: اسم فارغ بتنبيه مش صمت');
const productsPage = read('src/pages/Products.tsx');
assert.ok(productsPage.includes('سعر الشراء مايكونش بالسالب') && /const saved = editing \? updateProduct/.test(productsPage)
  && productsPage.includes('if (saved !== true) return;'), 'واجهة الصنف: سالب مرفوض والنموذج ما يقفلش عند رفض/تكرار المتجر');
const repsPage = read('src/pages/Representatives.tsx');
assert.ok(/const saved = editing/.test(repsPage) && repsPage.includes('if (saved !== true) return;'),
  'واجهة المندوب: النموذج ما يقفلش عند رفض المتجر');
const collectionsPage = read('src/pages/Collections.tsx');
assert.ok(collectionsPage.includes("mode === 'advance'") && collectionsPage.includes('creditAfter')
  && collectionsPage.includes('رصيدًا دائنًا'), 'واجهة التحصيل: مقدمة تخلق دائنًا بتأكيد بالأرقام');
assert.ok(read('src/pages/NewInvoice.tsx').includes('stockShortageWarning'), 'واجهة الفاتورة: تحذير نقص قبل إضافة السطر');

console.log('PASS E976: نقص مخزون بتأكيد موسوم مجهول التكلفة ومخزون سالب متسق طبقات/تقرير/استيراد · تحصيل حر فوق الرصيد مرفوض والدائن بمقدمة صريحة مؤكدة واجهةً · اسم فارغ وأسعار سالبة رفض متجر/واجهة · مكرر بتأكيد يسمّي الموجود بلا كسر قديم/مستورد');
