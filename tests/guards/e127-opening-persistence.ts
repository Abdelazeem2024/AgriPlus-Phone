/**
 * E127: بضاعة أول المدة بتفضل موجودة بعد الإغلاق — على الحاسوب (قاعدة
 * SQLite) وعلى الموبايل (نفس كائن البيانات المحفوظ كـ JSON).
 *
 * الجزء الأول بيستخدم electron/db.cjs الحقيقي: حفظ ثم تحميل في نفس العملية،
 * والوثيقة والتسويات بترجع زي ما هي. الجزء التاني بياخد نفس النص اللي
 * التطبيق بيكتبه على الموبايل ويمرّره على نفس دالة التحميل (normalizeData)،
 * وبيتحقق إن نفس القواعد بتشتغل على اللي رجع — مش تنفيذ موازي.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { loadDb, emptyData } from './lib/dbload';
import { normalizeData } from '../../src/db/storage';
import { validateOpeningDoc } from '../../src/lib/openingStock';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});
const line = (over: Record<string, unknown> = {}) => ({
  id: `l-${Math.random().toString(36).slice(2, 8)}`,
  productId: 'p1', productName: 'صنف 1', unit: 'عبوة', quantity: 10,
  unitCost: 12, costKnown: true, supplierCompany: 'شركة أ', representativeId: '',
  representativeName: 'مندوب 1', batchNumber: 'L1', expiryDate: '2027-01-01', notes: '', sourceGroup: 'يدوي',
  ...over
});

/* ── 1) الحاسوب: قاعدة البيانات الحقيقية ── */
{
  const { db } = loadDb();
  const saved = db.saveAllData(emptyData({
    products: [product('p1', 'صنف 1')],
    openingStockDocs: [{
      id: 'doc-1', number: 'OPN-20260101-0001', date: '2026-01-01', createdBy: 'صاحب المحل',
      status: 'approved', entryMode: 'manual', notes: 'ملاحظة',
      lines: [line({ id: 'l1', quantity: 10, unitCost: 12 }), line({ id: 'l2', quantity: 5, unitCost: null, costKnown: false })],
      adjustments: [{
        id: 'adj-1', kind: 'stocktake', date: '2026-02-01', createdAt: now, createdBy: 'صاحب المحل',
        notes: 'جرد', lines: [],
        stocktake: [{ productId: 'p1', productName: 'صنف 1', oldQty: 15, newQty: 14, diff: -1, unitCost: null }],
        beforeValue: 120, afterValue: 108, beforeUnknownLines: 1, afterUnknownLines: 1
      }],
      createdAt: now, approvedAt: now, approvedValue: 120, approvedUnknownLines: 1
    }]
  }));
  assert.strictEqual(saved.success, true, 'الحفظ نجح: ' + JSON.stringify(saved));

  const loaded = db.loadAllData();
  assert.strictEqual(loaded.openingStockDocs.length, 1, 'المستند رجع بعد التحميل');
  const doc = loaded.openingStockDocs[0];
  assert.strictEqual(doc.number, 'OPN-20260101-0001', 'برقمه');
  assert.strictEqual(doc.status, 'approved', 'وبحالته');
  assert.strictEqual(doc.createdBy, 'صاحب المحل', 'وباسم اللي أنشأه');
  assert.strictEqual(doc.lines.length, 2, 'وسطوره');
  assert.strictEqual(doc.lines[0].unitCost, 12, 'بتكلفته');
  assert.strictEqual(doc.lines[1].costKnown, false, 'والسطر المجهول فضل مجهول');
  assert.strictEqual(doc.lines[1].unitCost, null, 'مش صفر بعد الحفظ والتحميل');
  assert.strictEqual(doc.adjustments.length, 1, 'والتسوية محفوظة');
  assert.strictEqual(doc.adjustments[0].stocktake[0].oldQty, 15, 'بالرصيد القديم');
  assert.strictEqual(doc.adjustments[0].stocktake[0].newQty, 14, 'والجديد');
  assert.strictEqual(doc.approvedValue, 120, 'وقيمة الاعتماد');
  assert.strictEqual(loaded.products[0].currentStock, 0, 'والمنتج نفسه زي ما هو (المخزون بيتحسب من الحركات عند الاستخدام)');
}

/* ── 2) الموبايل: نفس النص المحفوظ، ونفس قواعد التحميل ── */
const seeded = makeData({ products: [product('p1', 'صنف 1')] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

let docId = '';
await app.act(async () => { docId = app.ctx().createOpeningDoc({ date: '2026-01-01', createdBy: 'صاحب المحل' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(docId, { lines: [line({ quantity: 10, unitCost: 12 }), line({ quantity: 5, unitCost: null, costKnown: false })] });
});
await app.act(async () => { assert.strictEqual(app.ctx().approveOpeningDoc(docId).ok, true, 'الاعتماد نجح'); });

// ده بالحرف اللي التطبيق بيكتبه على الموبايل: JSON.stringify(AppData)
const phoneBlob = JSON.stringify(savedData());
assert.ok(phoneBlob.includes('openingStockDocs'), 'المستند داخل النص المحفوظ على الموبايل');

// وده بالحرف اللي بيتعمل عند التحميل على الموبايل
const reloaded = normalizeData(JSON.parse(phoneBlob));
const phoneDoc = reloaded.openingStockDocs.find(d => d.id === docId);
assert.ok(phoneDoc, 'المستند موجود بعد التحميل');
assert.strictEqual(phoneDoc.status, 'approved', 'وبحالته المعتمدة');
assert.strictEqual(phoneDoc.lines.length, 2, 'وسطوره');
assert.strictEqual(phoneDoc.lines[1].costKnown, false, 'والتكلفة المجهولة فضلت مجهولة');
assert.strictEqual(reloaded.products.find(p => p.id === 'p1').currentStock, 15, 'والرصيد 15 زي الحاسوب');
assert.strictEqual(reloaded.inventoryLayers.filter(l => l.productId === 'p1').length, 2, 'والطبقتين موجودين');

// ونفس القواعد بتشتغل على البيانات اللي رجعت من الموبايل
const phoneCheck = validateOpeningDoc(
  { ...phoneDoc, id: 'second', number: 'OPN-20260102-0001', status: 'draft' } as any,
  { products: reloaded.products, existingDocs: reloaded.openingStockDocs, movements: reloaded.stockMovements }
);
assert.ok(phoneCheck.errors.includes('تم اعتماد مستند بضاعة أول المدة مسبقاً. استخدم خيار التسوية أو إضافة دفعة إضافية'),
  'نفس قاعدة «معتمد واحد» بتشتغل على بيانات الموبايل: ' + JSON.stringify(phoneCheck.errors));

// وملف الشاشة والمنطق مالهمش فرع منصة — نفس الكود بيشتغل على الاتنين
for (const file of ['src/lib/openingStock.ts', 'src/pages/OpeningStock.tsx']) {
  const src = fs.readFileSync(file, 'utf8');
  for (const forbidden of ['isCapacitorNative', 'electronAPI', 'Capacitor']) {
    assert.ok(!src.includes(forbidden), `${file} فيه فرع منصة «${forbidden}» — المفروض نفس الكود على الحاسوب والموبايل`);
  }
}

await app.unmount();
console.log('PASS E127: المستند والتسويات بيرجعوا بعد الحفظ والتحميل على الحاسوب والموبايل، وبنفس القواعد — مفيش تنفيذ موازي');
