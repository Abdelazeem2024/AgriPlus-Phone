/**
 * E1040: صنف محذوف ومستنداته باقية — الاستيراد يصلّح لا يرفض الكل.
 * صورة المالك 2026-12-31: 11 حركة مخزون على صنف مفقود رفضت الملف
 * كله «(وكمان 10 مشكلة تانية)». الحارس بيمشي الشكل نفسه بالأرقام:
 * دخول 20 وخروج 1×10 = رصيد 10، والصنف يرجع متوقفًا باسمه،
 * والحركات 11 كما هي، والتصدير يعاد استيراده بلا فرق.
 */
import assert from 'node:assert';
import { setupDom, makeData, savedData, renderApp } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
setupDom({ storage: {} });
const storage = await import('../../src/db/storage');
const archive = await import('../../src/lib/archiveData');
const { verifyBackupJson } = await import('../../src/lib/backupVerify');

const MISSING = '2388a660-f17b-4017-ac07-f9da79581dbc';
const prod = (id: string, name: string, stock = 10) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'لتر', purchasePrice: 100, salePrice: 150, minStock: 0,
  currentStock: stock, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
});
const base = (over: any = {}) => {
  const d: any = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [prod('p1', 'مبيد')],
    representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', createdAt: now, updatedAt: now }],
    openingStockDocs: [], expenses: [], customerSettlements: [], requestLedger: [],
    ...over
  });
  d.integrityHash = undefined; d.savedAt = undefined;
  return d;
};
const movement = (i: number, type: string, quantity: number, productId = MISSING, productName = 'كالسيوم') => ({
  id: `1add5428-395a-44ff-a99c-b46085e2287${i}`, productId, productName, type,
  quantity, reference: '', date: '2026-12-01', notes: '', createdAt: now
});

// 1) شكل الصورة بالحرف: 11 حركة، صنف واحد مفقود
{
  const movements = [movement(0, 'in', 20),
    ...Array.from({ length: 10 }, (_, i) => movement(i + 1, 'out', 1))];
  const file = base({ stockMovements: movements });
  const preview = storage.previewImportData(JSON.parse(JSON.stringify(file)));
  assert.strictEqual(preview.success, true, `المعاينة تقبل بالإصلاح — ${preview.message}`);
  assert.ok((preview.warnings || []).some(w => w.includes('كالسيوم')),
    'والتحذير يسمّي الصنف باسمه: ' + JSON.stringify(preview.warnings));
  assert.strictEqual(preview.repairedProducts?.length, 1, 'وصنف واحد مُصلَح');
  assert.strictEqual(preview.repairedProducts?.[0].refs, 11, 'بـ11 مرجعًا كما في الصورة');

  const r = await storage.importFromJSON(JSON.stringify(file),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `الاستيراد ينجح — ${r.message}`);
  assert.ok(r.message.includes('كالسيوم'), 'والنتيجة تعلن الإصلاح بالاسم: ' + r.message);
  const saved = savedData();
  const repaired = saved.products.find((p: any) => p.id === MISSING);
  assert.ok(repaired, 'الصنف رجع بنفس معرّفه');
  assert.strictEqual(repaired.name, 'كالسيوم', 'وباسمه اللقطة');
  assert.strictEqual(repaired.active, false, 'ومتوقفًا فلا يظهر في فواتير جديدة');
  assert.strictEqual(repaired.currentStock, 10, 'ورصيده 20−10×1=10 من حركاته');
  assert.strictEqual(saved.stockMovements.length, 11, 'والحركات 11 كما هي بلا فقد');
  const layerQty = (saved.inventoryLayers || [])
    .filter((l: any) => l.productId === MISSING)
    .reduce((s: number, l: any) => s + Number(l.quantity || 0), 0);
  assert.strictEqual(layerQty, 10, 'وطبقاته 10 مجهولة التكلفة لا صفر معروف');
  assert.ok((saved.inventoryLayers || []).every((l: any) => l.productId !== MISSING || l.costUnknown === true),
    'وتكلفتها مجهولة صريحة');

  // تصدير ثم إعادة استيراد مرتين: صفر فرق في الصنف والحركات والرصيد
  const exported = storage.exportToJSON();
  const check = verifyBackupJson(exported);
  assert.strictEqual(check.ok, true, 'وفحص النسخة يقبلها: ' + check.message);
  for (let round = 0; round < 2; round++) {
    const again = await storage.importFromJSON(exported,
      { allowEmpty: true, acknowledgeMissing: true, acknowledgeLocks: true });
    assert.strictEqual(again.success, true, `إعادة الاستيراد ${round + 1} تنجح — ${again.message}`);
    const s2 = savedData();
    assert.strictEqual(s2.products.filter((p: any) => p.id === MISSING).length, 1,
      'والصنف لا يتكرر');
    assert.strictEqual(s2.products.find((p: any) => p.id === MISSING).currentStock, 10,
      'والرصيد ثابت 10');
    assert.strictEqual(s2.stockMovements.length, 11, 'والحركات ثابتة 11');
  }
}

// 2) كل وجوه اليُتم: بند فاتورة + بند استلام + طبقة + سطر أول مدة
{
  const file = base({
    invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل',
      date: '2026-12-02', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 5, unitPrice: 200, total: 1000, costAtSale: 120 }],
      subtotal: 1000, discount: 0, total: 1000, paid: 0, createdAt: now, updatedAt: now }],
    stockReceipts: [{ id: 'sr1', representativeId: 'rep1', representativeName: 'مندوب',
      date: '2026-12-01', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 20, unitCost: 120 }],
      totalValue: 2400, paidAmount: 0, notes: '', createdAt: now }],
    inventoryLayers: [{ id: 'lay1', productId: MISSING, quantity: 15, unitCost: 120, receiptId: 'sr1', date: '2026-12-01' }],
    openingStockDocs: [{ id: 'op1', status: 'approved', date: '2026-11-01',
      lines: [{ productId: MISSING, productName: 'كالسيوم', quantity: 3, unitCost: 110 }],
      adjustments: [], approvedValue: 330, createdAt: now }]
  });
  const r = await storage.importFromJSON(JSON.stringify(file),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `كل الوجوه تُصلَح — ${r.message}`);
  const saved = savedData();
  const repaired = saved.products.find((p: any) => p.id === MISSING);
  assert.ok(repaired && repaired.active === false, 'الصنف رجع متوقفًا');
  assert.strictEqual(repaired.purchasePrice, 120, 'وسعر شرائه من آخر استلام معروف 120');
  assert.strictEqual(repaired.salePrice, 200, 'وسعر بيعه من فاتورته 200');
  assert.strictEqual(saved.invoices[0].items[0].costAtSale, 120,
    'وتكلفة البيع المختومة لا تُلمس');
  assert.strictEqual(saved.invoices[0].total, 1000, 'وإجمالي الفاتورة كما هو');
}

// 3) استيراد جزئي بلا قسم أصناف ومرجع لصنف مش عندك: لا يتيم يدخل
{
  const reset = await storage.importFromJSON(JSON.stringify(base({})),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(reset.success, true, 'تصفير الحالة الحالية قبل الجزئي');
  const partial: any = base({ stockMovements: [movement(0, 'in', 7)] });
  delete partial.products;
  const preview = storage.previewImportData(JSON.parse(JSON.stringify(partial)));
  assert.strictEqual(preview.success, true, `معاينة الجزئي تقبل — ${preview.message}`);
  assert.ok((preview.warnings || []).some(w => w.includes('كالسيوم')),
    'وتحذّر بالإصلاح قبل الحفظ');
  const r = await storage.importFromJSON(JSON.stringify(partial),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `الجزئي ينجح — ${r.message}`);
  const saved = savedData();
  assert.ok(saved.products.some((p: any) => p.id === 'p1'), 'والأصناف الحالية باقية');
  const repaired = saved.products.find((p: any) => p.id === MISSING);
  assert.ok(repaired && repaired.currentStock === 7, 'والمفقود رجع برصيد حركته 7');
}

// 4) ملف غريب: معرّف قصير بلا اسم لقطة يفضل مرفوضًا بالاسم
{
  const file = base({ stockMovements: [movement(0, 'in', 1, 'pZ', '')] });
  const r = await storage.importFromJSON(JSON.stringify(file),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, 'الغريب بلا اسم ولا UUID مرفوض');
  assert.ok(r.message.includes('pZ'), 'والرسالة تسمّي المرجع: ' + r.message);
}

// 4ب) حركات وحدها صافيها سالب: العجز يفضل سالبًا لا صفرًا مخفيًا
{
  const file = base({ stockMovements: [movement(0, 'in', 5), movement(1, 'out', 8)] });
  const r = await storage.importFromJSON(JSON.stringify(file),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `العجز يُصلَح — ${r.message}`);
  const back = savedData().products.find((p: any) => p.id === MISSING);
  assert.strictEqual(back.currentStock, -3, 'والرصيد −3 كما تقول حركاته');
}

// 4ج) العجز لا يختفي بمرجع جانبي، واستلام أقل من البيع عجز موثّق
{
  const withCancelled = base({
    stockMovements: [movement(0, 'in', 5), movement(1, 'out', 8)],
    invoices: [{ id: 'inv-c', number: 'INV-C', customerId: 'c1', customerName: 'عميل',
      date: '2026-12-02', cancelledAt: now,
      items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 3, unitPrice: 200, total: 600 }],
      subtotal: 600, discount: 0, total: 600, paid: 0, createdAt: now, updatedAt: now }]
  });
  let r = await storage.importFromJSON(JSON.stringify(withCancelled),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `عجز بجانب ملغي يُصلَح — ${r.message}`);
  assert.strictEqual(savedData().products.find((p: any) => p.id === MISSING).currentStock, -3,
    'والعجز −3 لا صفر رغم الفاتورة الملغاة');

  const oversold = base({
    stockReceipts: [{ id: 'sr9', representativeId: 'rep1', representativeName: 'مندوب',
      date: '2026-12-01', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 20, unitCost: 120 }],
      totalValue: 2400, paidAmount: 0, notes: '', createdAt: now }],
    invoices: [{ id: 'inv9', number: 'INV-9', customerId: 'c1', customerName: 'عميل',
      date: '2026-12-02', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 25, unitPrice: 200, total: 5000, costAtSale: 120 }],
      subtotal: 5000, discount: 0, total: 5000, paid: 0, createdAt: now, updatedAt: now }]
  });
  r = await storage.importFromJSON(JSON.stringify(oversold),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `بيع فوق الاستلام يُصلَح — ${r.message}`);
  assert.strictEqual(savedData().products.find((p: any) => p.id === MISSING).currentStock, -5,
    'والرصيد −5 (20−25) لا صفر');
}

// 4د) معاينة جزئية معكوسة: اليتيم من الحالي والملف بلا حركات
{
  const seed = base({ stockMovements: [movement(0, 'in', 10)] });
  delete (seed as any).products;
  let r = await storage.importFromJSON(JSON.stringify(seed),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, 'زرع حركات يتيمة حالية');
  const file: any = base({});
  delete file.stockMovements;
  const preview = storage.previewImportData(JSON.parse(JSON.stringify(file)));
  assert.strictEqual(preview.success, true, `المعاينة تقبل — ${preview.message}`);
  assert.ok((preview.warnings || []).some(w => w.includes('كالسيوم')),
    'وتعلن الإصلاح قبل الحفظ لا في النتيجة بس: ' + JSON.stringify(preview.warnings));
  assert.strictEqual(preview.repairedProducts?.length, 1, 'وصنف واحد في المعاينة');
}

// 4هـ) UUID بحروف كبيرة ومسافات: نفس الصنف لا مكرر
{
  const file = base({
    products: [prod(MISSING, 'كالسيوم', 10)],
    stockMovements: [movement(0, 'in', 7, ` ${MISSING.toUpperCase()} `)]
  });
  const r = await storage.importFromJSON(JSON.stringify(file),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `صورة المعرّف المختلفة تُصلَح — ${r.message}`);
  const matches = savedData().products.filter((p: any) =>
    String(p.id).toLowerCase() === MISSING);
  assert.strictEqual(matches.length, 1, 'وصنف واحد لا مكرر');
  assert.strictEqual(savedData().stockMovements[0].productId, MISSING,
    'والحركة أعيد ربطها بصورة المعرّف الموجودة');
}

// 4و) مرتجع مندوب وحده: سعره من مستنده، وفرق الرصيد عن الحركات مسمّى
{
  const file = base({
    representativeReturns: [{ id: 'rr9', representativeId: 'rep1', representativeName: 'مندوب',
      date: '2026-12-02', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 2, unitPrice: 200, unitCost: 110 }],
      totalValue: 400, totalCost: 220, createdAt: now }]
  });
  let r = await storage.importFromJSON(JSON.stringify(file),
    { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `مرتجع مندوب يتيم يُصلَح — ${r.message}`);
  const back = savedData().products.find((p: any) => p.id === MISSING);
  assert.strictEqual(back.purchasePrice, 110, 'وسعر شرائه 110 من مرتجعه');
  assert.strictEqual(back.salePrice, 200, 'وسعر بيعه 200');

  const gap = base({
    invoices: [{ id: 'inv-g', number: 'INV-G', customerId: 'c1', customerName: 'عميل',
      date: '2026-12-02', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 5, unitPrice: 200, total: 1000, costAtSale: 120 }],
      subtotal: 1000, discount: 0, total: 1000, paid: 0, createdAt: now, updatedAt: now }],
    stockMovements: [movement(0, 'in', 20), movement(1, 'out', 5)]
  });
  const preview = storage.previewImportData(JSON.parse(JSON.stringify(gap)));
  assert.ok((preview.warnings || []).some(w => w.includes('صافي حركات مخزونه 15')),
    'وفرق الرصيد عن دفتر الحركات مسمّى في المعاينة: ' + JSON.stringify(preview.warnings));
}

// 5) أرشيف: صنف اتحذف بعد الأرشفة ثم استرجاع — يرجع متوقفًا،
//    وأرشيف قديم بلا لقطات أصناف يتصلّح من أسماء البنود
{
  const old = base({
    products: [prod('p1', 'مبيد'), prod(MISSING, 'كالسيوم', 0)],
    invoices: [{ id: 'inv-old', number: 'INV-OLD', customerId: 'c1', customerName: 'عميل',
      date: '2022-01-01', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 2, unitPrice: 200, total: 400, costAtSale: 120 }],
      subtotal: 400, discount: 0, total: 400, paid: 0, createdAt: now, updatedAt: now }],
    collections: [{ id: 'col-old', invoiceId: 'inv-old', customerId: 'c1', customerName: 'عميل',
      amount: 400, date: '2022-01-02', notes: '', createdAt: now }],
    stockMovements: [{ ...movement(0, 'out', 2), reference: 'inv-old', date: '2022-01-01' }]
  });
  const plan = archive.planPaidInvoiceArchive(old, '2026-12-31');
  assert.strictEqual(plan.archive.products.length, 1, 'الأرشيف يحمل لقطة الصنف');
  const current = base({}); // الصنف اتحذف بعد الأرشفة
  const merged = archive.mergePaidInvoiceArchive(current, plan.archive);
  const back = merged.data.products.find((p: any) => p.id === MISSING);
  assert.ok(back && back.active === false && back.name === 'كالسيوم',
    'والاسترجاع يعيده متوقفًا باسمه');
  assert.strictEqual(merged.repairedProducts.length, 1, 'ومعلن في النتيجة');
  const again = archive.mergePaidInvoiceArchive(merged.data, plan.archive);
  assert.strictEqual(again.data.products.filter((p: any) => p.id === MISSING).length, 1,
    'واسترجاع ثانٍ لا يكرره');

  const legacy = JSON.parse(JSON.stringify(plan.archive));
  delete legacy.products; delete legacy.counts.products;
  const { computeIntegrityHash } = await import('../../src/lib/dataIntegrity');
  legacy.integrityHash = computeIntegrityHash({ ...legacy, integrityHash: '' });
  const mergedLegacy = archive.mergePaidInvoiceArchive(base({}), legacy);
  const backLegacy = mergedLegacy.data.products.find((p: any) => p.id === MISSING);
  assert.ok(backLegacy && backLegacy.active === false,
    'والأرشيف القديم بلا لقطات يتصلّح من اسم البند');
}

// 6) حذف صنف نظيف عليه طبقة صفرية: الطبقة تتشال معاه لا يتيمة
{
  const seeded = base({
    products: [prod('p1', 'مبيد'), prod('p9', 'صنف نظيف', 0)],
    inventoryLayers: [{ id: 'lay0', productId: 'p9', quantity: 0, unitCost: 50, receiptId: 'stock-adjust', date: '2026-12-01' }]
  });
  const seededImport = await storage.importFromJSON(JSON.stringify(seeded),
    { allowEmpty: true, acknowledgeMissing: true, acknowledgeLocks: true });
  assert.strictEqual(seededImport.success, true, 'زرع سيناريو الحذف: ' + seededImport.message);
  (globalThis as any).window.alert = () => {};
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  let result: any;
  await app.act(async () => { result = app.ctx().deleteProduct('p9'); });
  assert.strictEqual(result, true, 'حذف النظيف ينجح');
  const saved = savedData();
  assert.ok(!saved.products.some((p: any) => p.id === 'p9'), 'والصنف اتحذف');
  assert.ok(!(saved.inventoryLayers || []).some((l: any) => l.productId === 'p9'),
    'وطبقته الصفرية اتشالت معاه — لا يتيم يكسر التصدير الجاي');
}

// 7) جولة اليقين الثانية: بيع فوق الاستلام غطّاه توريد لاحق
//    استلام 20، بيع 25، مرتجع عميل 10 => صافي 5 لا 10 صامتًا
{
  const file = base({
    products: [prod('p1', 'مبيد')],
    stockReceipts: [{ id: 'rc7', representativeId: 'rep1', representativeName: 'مندوب',
      date: '2026-12-01', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 20, unitCost: 120, total: 2400 }],
      total: 2400, paid: 0, createdAt: now, updatedAt: now }],
    invoices: [{ id: 'inv7', number: 'INV7', customerId: 'c1', customerName: 'عميل',
      date: '2026-12-02', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 25, unitPrice: 200, total: 5000, costAtSale: 120 }],
      subtotal: 5000, discount: 0, total: 5000, paid: 0, createdAt: now, updatedAt: now }],
    returns: [{ id: 'ret7', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv7',
      date: '2026-12-03', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 10, unitPrice: 200, total: 2000, costAtSale: 120 }],
      total: 2000, createdAt: now, updatedAt: now }],
    stockMovements: []
  });
  const r = await storage.importFromJSON(JSON.stringify(file),
    { allowEmpty: true, acknowledgeMissing: true, acknowledgeLocks: true });
  assert.strictEqual(r.success, true, 'بيع فوق+مرتجع يُستورد: ' + r.message);
  const saved = savedData();
  const back = saved.products.find((x: any) => x.id === MISSING);
  assert.strictEqual(back.currentStock, 5, 'والرصيد صافي المستندات 5 لا 10');
  const layerQty = (saved.inventoryLayers || [])
    .filter((l: any) => l.productId === MISSING)
    .reduce((a: number, l: any) => a + l.quantity, 0);
  assert.strictEqual(layerQty, 5, 'والطبقات 5 على الرصيد');
  assert.ok(!('repairedStockPending' in back), 'وعلامة المحاذاة اتمسحت');
}

// 8) تصادم معرّفين بحالة الأحرف: مرفوض بالاسم لا ازدواج صامت
{
  const { validateImportData } = await import('../../src/db/importValidation');
  const file = base({ products: [prod(MISSING, 'كالسيوم', 10), prod(MISSING.toUpperCase(), 'كالسيوم', 99)] });
  const problems = validateImportData(file);
  assert.ok(problems.some((x: any) => String(x.message || x).includes('معرّف مكرر')),
    'ازدواج حالة الأحرف مرفوض: ' + JSON.stringify(problems));
}

// 9) جرد أول مدة وحده 5←0 مع حركة opening_adjust المكررة: صفر لا −5
{
  const file = base({
    products: [prod('p1', 'مبيد')],
    openingStockDocs: [{ id: 'op9', representativeId: 'rep1', representativeName: 'مندوب',
      status: 'approved',
      date: '2026-12-01', lines: [{ productId: 'p1', productName: 'مبيد', quantity: 1, unitCost: 100 }],
      adjustments: [{ id: 'adj9', kind: 'stocktake', date: '2026-12-02', createdAt: now, createdBy: '', notes: '', beforeValue: 0, afterValue: 0, beforeUnknownLines: 0, afterUnknownLines: 0,
        lines: [], stocktake: [{ productId: MISSING, productName: 'كالسيوم',
          oldQty: 5, newQty: 0, diff: -5, unitCost: 110 }] }],
      createdAt: now, updatedAt: now }],
    stockMovements: [{ ...movement(9, 'opening_adjust', 5), direction: 'out', date: '2026-12-02' }]
  });
  const r = await storage.importFromJSON(JSON.stringify(file),
    { allowEmpty: true, acknowledgeMissing: true, acknowledgeLocks: true });
  assert.strictEqual(r.success, true, 'جرد وحده يُستورد: ' + r.message);
  const back = savedData().products.find((x: any) => x.id === MISSING);
  assert.strictEqual(back.currentStock, 0, 'والرصيد صفر لا −5 مضاعف');
}

// 10) أرشيف قديم بيع 25 بلا لقطات: الصنف يرجع برصيد صفر لا −25
{
  const old = base({
    products: [prod('p1', 'مبيد'), prod(MISSING, 'كالسيوم', 0)],
    invoices: [{ id: 'inv-old10', number: 'INV-OLD10', customerId: 'c1', customerName: 'عميل',
      date: '2022-01-01', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 25, unitPrice: 200, total: 5000, costAtSale: 120 }],
      subtotal: 5000, discount: 0, total: 5000, paid: 0, createdAt: now, updatedAt: now }],
    collections: [{ id: 'col-old10', invoiceId: 'inv-old10', customerId: 'c1', customerName: 'عميل',
      amount: 5000, date: '2022-01-02', notes: '', createdAt: now }],
    stockMovements: [{ ...movement(0, 'out', 25), reference: 'inv-old10', date: '2022-01-01' }]
  });
  const plan = archive.planPaidInvoiceArchive(old, '2026-12-31');
  const legacy = JSON.parse(JSON.stringify(plan.archive));
  delete legacy.products; delete legacy.counts.products;
  const { computeIntegrityHash } = await import('../../src/lib/dataIntegrity');
  legacy.integrityHash = computeIntegrityHash({ ...legacy, integrityHash: '' });
  const merged = archive.mergePaidInvoiceArchive(base({}), legacy);
  const back = merged.data.products.find((x: any) => x.id === MISSING);
  assert.strictEqual(back.currentStock, 0, 'أرشيف قديم: رصيد صفر كالجديد لا −25');
}

// 11) اسم نفس التاريخ: الأحدث إنشاءً يكسب أيًا كان ترتيب الملف
{
  const mk = (order: any[]) => base({ products: [prod('p1', 'مبيد')], invoices: order });
  const invA = { id: 'invA11', number: 'A', customerId: 'c1', customerName: 'عميل',
    date: '2026-12-01', items: [{ productId: MISSING, productName: 'اسم أقدم', quantity: 1, unitPrice: 200, total: 200, costAtSale: 120 }],
    subtotal: 200, discount: 0, total: 200, paid: 0,
    createdAt: '2026-12-01T09:00:00.000Z', updatedAt: now };
  const invB = { ...invA, id: 'invB11', number: 'B',
    items: [{ ...invA.items[0], productName: 'اسم أحدث' }],
    createdAt: '2026-12-01T10:00:00.000Z' };
  for (const order of [[invA, invB], [invB, invA]]) {
    const r = await storage.importFromJSON(JSON.stringify(mk(order)),
      { allowEmpty: true, acknowledgeMissing: true, acknowledgeLocks: true });
    assert.strictEqual(r.success, true, 'اسم نفس التاريخ يُستورد: ' + r.message);
    const back = savedData().products.find((x: any) => x.id === MISSING);
    assert.strictEqual(back.name, 'اسم أحدث', 'والأحدث إنشاءً يكسب في الترتيبين');
  }
}


// 12) جولة اليقين الثالثة: استرجاع أرشيف فوق رصيد حي حالي لصنف
//     محذوف — الحي لا يُمسح صامتًا (حركة دخول 7 / استلام 10)
{
  const old = base({
    products: [prod('p1', 'مبيد'), prod(MISSING, 'كالسيوم', 0)],
    invoices: [{ id: 'inv-old12', number: 'INV-OLD12', customerId: 'c1', customerName: 'عميل',
      date: '2022-01-01', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 25, unitPrice: 200, total: 5000, costAtSale: 120 }],
      subtotal: 5000, discount: 0, total: 5000, paid: 0, createdAt: now, updatedAt: now }],
    collections: [{ id: 'col-old12', invoiceId: 'inv-old12', customerId: 'c1', customerName: 'عميل',
      amount: 5000, date: '2022-01-02', notes: '', createdAt: now }],
    stockMovements: [{ ...movement(0, 'out', 25), reference: 'inv-old12', date: '2022-01-01' }]
  });
  const plan = archive.planPaidInvoiceArchive(old, '2026-12-31');
  const { computeIntegrityHash } = await import('../../src/lib/dataIntegrity');
  const legacy = JSON.parse(JSON.stringify(plan.archive));
  delete legacy.products; delete legacy.counts.products;
  legacy.integrityHash = computeIntegrityHash({ ...legacy, integrityHash: '' });

  // أرشيف قديم + حركة حية دخول 7 في الحالي => 7 لا صفر
  const currentMove = base({ stockMovements: [{ ...movement(1, 'in', 7), date: '2026-12-10' }] });
  const mergedMove = archive.mergePaidInvoiceArchive(currentMove, legacy);
  assert.strictEqual(
    mergedMove.data.products.find((x: any) => x.id === MISSING).currentStock, 7,
    'أرشيف قديم فوق حركة حية 7: الرصيد 7 لا يُمسح');

  // أرشيف جديد بلقطة + استلام حي 10 في الحالي => 10 لا صفر
  const currentReceipt = base({
    stockReceipts: [{ id: 'rc12', representativeId: 'rep1', representativeName: 'مندوب',
      date: '2026-12-10', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 10, unitCost: 120, total: 1200 }],
      total: 1200, paid: 0, createdAt: now, updatedAt: now }]
  });
  const mergedReceipt = archive.mergePaidInvoiceArchive(currentReceipt, plan.archive);
  assert.strictEqual(
    mergedReceipt.data.products.find((x: any) => x.id === MISSING).currentStock, 10,
    'أرشيف جديد فوق استلام حي 10: الرصيد 10 لا يُمسح');
}


// 13) جولة اليقين الرابعة: طبقة حية وحدها 6 + استرجاع أرشيف
//     (قديم وجديد) — الرصيد 6 كالاستيراد العادي لا صفر متناقض
{
  const old = base({
    products: [prod('p1', 'مبيد'), prod(MISSING, 'كالسيوم', 0)],
    invoices: [{ id: 'inv-old13', number: 'INV-OLD13', customerId: 'c1', customerName: 'عميل',
      date: '2022-01-01', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 25, unitPrice: 200, total: 5000, costAtSale: 120 }],
      subtotal: 5000, discount: 0, total: 5000, paid: 0, createdAt: now, updatedAt: now }],
    collections: [{ id: 'col-old13', invoiceId: 'inv-old13', customerId: 'c1', customerName: 'عميل',
      amount: 5000, date: '2022-01-02', notes: '', createdAt: now }],
    stockMovements: [{ ...movement(0, 'out', 25), reference: 'inv-old13', date: '2022-01-01' }]
  });
  const plan = archive.planPaidInvoiceArchive(old, '2026-12-31');
  const { computeIntegrityHash } = await import('../../src/lib/dataIntegrity');
  const legacy = JSON.parse(JSON.stringify(plan.archive));
  delete legacy.products; delete legacy.counts.products;
  legacy.integrityHash = computeIntegrityHash({ ...legacy, integrityHash: '' });
  const currentLayer = () => base({
    inventoryLayers: [{ id: 'lay13', productId: MISSING, quantity: 6, unitCost: 120,
      receiptId: 'rc-live', date: '2026-12-10' }]
  });
  for (const [label, file] of [['قديم', legacy], ['جديد', plan.archive]] as const) {
    const merged = archive.mergePaidInvoiceArchive(currentLayer(), file);
    const back = merged.data.products.find((x: any) => x.id === MISSING);
    assert.strictEqual(back.currentStock, 6,
      `أرشيف ${label} فوق طبقة حية 6: الرصيد 6 لا صفر`);
    const layerQty = (merged.data.inventoryLayers || [])
      .filter((l: any) => l.productId === MISSING)
      .reduce((a: number, l: any) => a + l.quantity, 0);
    assert.strictEqual(layerQty, 6, `وأرشيف ${label}: الطبقات 6 على الرصيد`);
  }
}


// 14) جولة اليقين الخامسة: طبقة حية 6 + بيع حي 2 بلا توريد +
//     أرشيف — كالاستيراد العادي 6/6 لا −2 فوق طبقات 6
{
  const old = base({
    products: [prod('p1', 'مبيد'), prod(MISSING, 'كالسيوم', 0)],
    invoices: [{ id: 'inv-old14', number: 'INV-OLD14', customerId: 'c1', customerName: 'عميل',
      date: '2022-01-01', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 25, unitPrice: 200, total: 5000, costAtSale: 120 }],
      subtotal: 5000, discount: 0, total: 5000, paid: 0, createdAt: now, updatedAt: now }],
    collections: [{ id: 'col-old14', invoiceId: 'inv-old14', customerId: 'c1', customerName: 'عميل',
      amount: 5000, date: '2022-01-02', notes: '', createdAt: now }],
    stockMovements: [{ ...movement(0, 'out', 25), reference: 'inv-old14', date: '2022-01-01' }]
  });
  const plan = archive.planPaidInvoiceArchive(old, '2026-12-31');
  const { computeIntegrityHash } = await import('../../src/lib/dataIntegrity');
  const legacy = JSON.parse(JSON.stringify(plan.archive));
  delete legacy.products; delete legacy.counts.products;
  legacy.integrityHash = computeIntegrityHash({ ...legacy, integrityHash: '' });
  const currentLive = () => base({
    inventoryLayers: [{ id: 'lay14', productId: MISSING, quantity: 6, unitCost: 120,
      receiptId: 'stock-adjust', date: '2026-12-10' }],
    invoices: [{ id: 'inv-live14', number: 'LIVE14', customerId: 'c1', customerName: 'عميل',
      date: '2026-12-11', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 2, unitPrice: 200, total: 400, costAtSale: 120 }],
      subtotal: 400, discount: 0, total: 400, paid: 0, createdAt: now, updatedAt: now }]
  });
  for (const [label, file] of [['قديم', legacy], ['جديد', plan.archive]] as const) {
    const merged = archive.mergePaidInvoiceArchive(currentLive(), file);
    const back = merged.data.products.find((x: any) => x.id === MISSING);
    assert.strictEqual(back.currentStock, 6,
      `أرشيف ${label} فوق طبقة 6 وبيع حي 2: الرصيد 6 كالاستيراد العادي لا −2`);
  }
}


// 15) جولة اليقين السادسة: طبقة حية 6 + مرتجع عميل 3 + أرشيف
//     — رصيد وطبقات 3/3 كالاستيراد العادي لا 3/6
{
  const old = base({
    products: [prod('p1', 'مبيد'), prod(MISSING, 'كالسيوم', 0)],
    invoices: [{ id: 'inv-old15', number: 'INV-OLD15', customerId: 'c1', customerName: 'عميل',
      date: '2022-01-01', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 25, unitPrice: 200, total: 5000, costAtSale: 120 }],
      subtotal: 5000, discount: 0, total: 5000, paid: 0, createdAt: now, updatedAt: now }],
    collections: [{ id: 'col-old15', invoiceId: 'inv-old15', customerId: 'c1', customerName: 'عميل',
      amount: 5000, date: '2022-01-02', notes: '', createdAt: now }],
    stockMovements: [{ ...movement(0, 'out', 25), reference: 'inv-old15', date: '2022-01-01' }]
  });
  const plan = archive.planPaidInvoiceArchive(old, '2026-12-31');
  const { computeIntegrityHash } = await import('../../src/lib/dataIntegrity');
  const legacy = JSON.parse(JSON.stringify(plan.archive));
  delete legacy.products; delete legacy.counts.products;
  legacy.integrityHash = computeIntegrityHash({ ...legacy, integrityHash: '' });
  const currentLive = () => base({
    inventoryLayers: [{ id: 'lay15', productId: MISSING, quantity: 6, unitCost: 120,
      receiptId: 'stock-adjust', date: '2026-12-10' }],
    returns: [{ id: 'ret-live15', customerId: 'c1', customerName: 'عميل',
      date: '2026-12-11', items: [{ productId: MISSING, productName: 'كالسيوم', quantity: 3, unitPrice: 200, total: 600, costAtSale: 120 }],
      total: 600, createdAt: now, updatedAt: now }]
  });
  for (const [label, file] of [['قديم', legacy], ['جديد', plan.archive]] as const) {
    const merged = archive.mergePaidInvoiceArchive(currentLive(), file);
    const back = merged.data.products.find((x: any) => x.id === MISSING);
    const layerQty = (merged.data.inventoryLayers || [])
      .filter((l: any) => l.productId === MISSING)
      .reduce((a: number, l: any) => a + l.quantity, 0);
    assert.strictEqual(back.currentStock, 3,
      `أرشيف ${label} فوق طبقة 6 ومرتجع 3: الرصيد 3`);
    assert.strictEqual(layerQty, 3,
      `وأرشيف ${label}: الطبقات 3 على الرصيد لا 6 متناقضة`);
  }
}


console.log('PASS E1040: صنف محذوف مستنداته باقية يُصلَح متوقفًا بلا فقد (11 حركة/رصيد 10)، والغريب مرفوض، والأرشيف والحذف بلا يتامى');
