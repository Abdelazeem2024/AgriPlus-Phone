/**
 * E420 (AGP-178 · D-NEW-03 · P-005): كتابات التحميل/الهجرة كانت بتكتب الـblob
 * كما هو بعد تعديله في الذاكرة — بلا ختم جديد وبلا `savedAt/revision` — فالإقلاع
 * اللي بعده يشوف «البصمة مش مطابقة» ⇒ لافتة «اتعدّلت من برّه» كاذبة، و`saveData`
 * يرجّع false (الحفظ مقفول) على محل شغال بمجرد تحديث.
 *
 * السيناريو اللي المستخدم بيعمله: بيانات قديمة بتواريخ بصيغة `2026/01/15` ⇒
 * فتح ⇒ (الترحيل بيطبّع ويكتب) ⇒ قفل ⇒ فتح تاني ⇒ المفروض **مفيش لافتة والحفظ شغال**.
 */
import assert from 'node:assert';
import { setupDom, makeData, STORAGE_KEY } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const product = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };

// بيانات قديمة: تواريخ بصيغة سلاش (شكل ما قبل التوحيد) + فاتورة
const legacy: any = makeData({
  customers: [cust], products: [product],
  invoices: [{
    id: 'inv1', number: 'INV-2026-0001', customerId: 'c1', customerName: 'عميل',
    date: '2026/01/15', createdAt: now, updatedAt: now, status: 'active', discount: 0,
    items: [{ id: 'l1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 2, unitPrice: 20, total: 40 }],
    total: 40, paid: 0, remaining: 40
  }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 10, date: '2026/01/20', createdAt: now }]
});

// الملف مختوم على محتواه القديم (زي أي جهاز شغال فعلاً)
setupDom({});
const W = () => (globalThis as any);
W().window.confirm = () => true;
W().window.alert = () => {};
const integrity: any = await import('../../src/lib/dataIntegrity');
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(integrity.withIntegrity(legacy)));

// ── ١) الفتح الأول: الترحيل بيعمل ويكتب ──
const storage: any = await import('../../src/db/storage');
storage.loadData();
await storage.flushMigrationToDisk();
const afterFirstOpen: any = JSON.parse(W().localStorage.getItem(STORAGE_KEY));
assert.strictEqual(integrity.verifyIntegrity(afterFirstOpen), 'ok',
  'الملف اللي اتكتب بعد الترحيل لازم يكون مختوم على محتواه الجديد (كان بيطلع tampered ⇒ لافتة كاذبة)');

// ── ٢) «قفل وفتح»: تحميل من جديد على نفس الملف ──
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(afterFirstOpen) } });
const storage2: any = await import('../../src/db/storage');
const reloaded = storage2.loadData();
assert.strictEqual(storage2.isIntegrityUnverified(), false,
  'الفتح التاني مايفتحش جلسة «بيانات مش موثوقة» (كان بيقفل الحفظ بلا سبب)');
assert.strictEqual(storage2.getIntegrityNotice(), null, 'ومفيش لافتة «اتعدّلت من برّه»');
assert.ok(reloaded.invoices.every((i: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(i.date))),
  'والتواريخ اتطبّعت فعلاً: ' + JSON.stringify(reloaded.invoices.map((i: any) => i.date)));

// ── ٣) الحفظ شغال بعد الترحيل (مش مقفول) ──
const edited: any = storage2.loadData();
edited.customers.push({ ...cust, id: 'c2', name: 'عميل تاني' });
assert.strictEqual(await storage2.saveData(edited), true, 'الحفظ بعد الترحيل لازم ينجح');
const afterSave: any = JSON.parse(W().localStorage.getItem(STORAGE_KEY));
assert.strictEqual(integrity.verifyIntegrity(afterSave), 'ok', 'والملف بعد الحفظ مختوم سليم');
assert.ok(String(afterSave.savedAt || '').length > 0 && Number(afterSave.revision) > 0,
  'والكتابة بترفع savedAt والإصدار: ' + JSON.stringify({ savedAt: afterSave.savedAt, revision: afterSave.revision }));

console.log('PASS e420: كتابة الترحيل مختومة، والفتح اللي بعدها مابيطلعش لافتة كاذبة والحفظ شغال');
