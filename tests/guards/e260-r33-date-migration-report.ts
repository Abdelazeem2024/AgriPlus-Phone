/**
 * E260 (R33، ملاحظة المشرف على r32): الترحيل مايصلّحش في صمت.
 *  - التواريخ القديمة بالسلاش اللي اتطبَّعت بتتعرض على صاحب المحل **بالاسم**
 *    (لأن «12/01/2026» لو كانت مكتوبة شهر/يوم هتتقلب، والفلوس ما بتتأثرش).
 *  - التواريخ المستحيلة (شهر ١٣، يوم ٤٥، نص) مينفعش تتصلّح أوتوماتيك، فبتتبلّغ
 *    بالاسم كمان وتفضل زي ما هي لحد ما صاحب المحل يصحّحها بنفسه.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026/12/01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    subtotal: 20, discount: 0, total: 20, paid: 0, remaining: 20, paymentMethod: 'cash', notes: '', createdAt: now, updatedAt: now }],
  returns: [{ id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '05/11/2026',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }], total: 20, totalCost: 10, notes: '', createdAt: now }],
  // صف بتاريخ مستحيل: مش هيتصلّح، ولازم يتبلّغ
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', amount: 10, date: '2026-13-01', notes: '', createdAt: now }]
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(seeded) } });
const storage: any = await import('../../src/db/storage');
const loaded: any = storage.loadData();
const rep: any = storage.getLastDateMigrationReport();

// ١) اللي اتصلّح: بالاسم وبالقيمة القديمة والجديدة
assert.strictEqual(rep.normalized.length, 2, `صفين اتطبّعوا — طلع ${rep.normalized.length}`);
const invRow = rep.normalized.find((r: any) => /INV-1/.test(r.label));
assert.ok(invRow, 'الفاتورة مسمّاة في التقرير');
assert.strictEqual(invRow.from, '2026/12/01', 'والصيغة القديمة مكتوبة');
assert.strictEqual(invRow.to, '2026-12-01', 'والصيغة الجديدة');
assert.ok(rep.normalized.some((r: any) => /مرتجع/.test(r.label) && r.from === '05/11/2026'), 'والمرتجع كمان بالاسم');
assert.strictEqual(loaded.invoices[0].date, '2026-12-01', 'والفاتورة اتصلّحت فعلاً في البيانات');
assert.strictEqual(loaded.returns[0].date, '2026-11-05', 'والمرتجع ٠٥/١١/٢٠٢٦ = ٥ نوفمبر');

// ٢) المستحيل: مفيش تصحيح صامت، وبيتبلّغ
assert.strictEqual(rep.invalid.length, 1, `صف واحد بتاريخ مستحيل — طلع ${rep.invalid.length}`);
assert.ok(/تحصيل/.test(rep.invalid[0].label), `الصف مسمّى — طلع ${rep.invalid[0].label}`);
assert.strictEqual(rep.invalid[0].date, '2026-13-01', 'والتاريخ الغلط مكتوب زي ما هو');
assert.strictEqual(loaded.collections[0].date, '2026-13-01', 'ومااتغيّرش في البيانات (مفيش تخمين)');

// ٣) النص اللي بيتعرض على صاحب المحل
const text = storage.describeDateMigration(rep);
assert.ok(text && /INV-1/.test(text), `النص بيسمّي الفاتورة — طلع ${text}`);
assert.ok(/2026\/12\/01/.test(text) && /2026-12-01/.test(text), 'وبيعرض قبل/بعد');
assert.ok(/غير صالح/.test(text) && /2026-13-01/.test(text), 'وبيقول إن فيه صف بتاريخ غير صالح بالتاريخ الغلط');
assert.ok(/راجعهم/.test(text), 'وبيطلب مراجعة الصفوف المطبَّعة (احتمال قلب شهر/يوم)');

// ٤) التقرير بيوصل للمستخدم عبر المتجر، وبيتقفل
const app = await renderApp();
const ctx: any = app.ctx();
assert.ok(ctx.dateMigrationNotice && /INV-1/.test(ctx.dateMigrationNotice),
  `المتجر بيوصل التقرير للشاشة — طلع ${String(ctx.dateMigrationNotice).slice(0, 80)}`);
await app.act(async () => { ctx.dismissDateMigrationNotice(); });
assert.strictEqual(app.ctx().dateMigrationNotice, null, 'و«تم» بتقفل التنبيه');
await app.unmount();
console.log('PASS E260: الترحيل بيعرض الصفوف المطبَّعة (قبل ← بعد) والمستحيلة بالاسم، والتقرير بيوصل لصاحب المحل');
