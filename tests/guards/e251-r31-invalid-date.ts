/**
 * E251 (R31 / A-06): التاريخ الفاسد مرفوض في **المتجر**، والقديم بيتطبَّع،
 * والاستيراد بيمسّم الصفوف اللي تاريخها غلط.
 *
 * كان الحارس ده بيفحص وجود سطر التطبيع في الشاشات بالـgrep. ده مش قياس:
 * التحصيل والمرتجع كانوا بيقبلوا «2026-13-01» من المتجر ويحفظوه زي ما هو،
 * والحارس كان أخضر. دلوقتي كل فحص هنا سلوكي: بننادي المتجر وبنقرا اللي اتحفظ،
 * وبنستورد ملف حقيقي، وبنحمّل بيانات قديمة بالسلاش.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData, STORAGE_KEY } from './lib/harness';
import { isValidDateStr, normalizeDateStr } from '../../src/lib/utils';

// ── الوحدة ──
for (const bad of ['', '   ', '2026-13-01', '2026-02-30', '2026-1-1', 'abc', '2026/12/01', null, undefined, '2026-00-10']) {
  assert.strictEqual(isValidDateStr(bad as any), false, `تاريخ غير صالح مرفوض: ${String(bad)}`);
}
for (const good of ['2026-12-01', '2024-02-29', '2026-01-31']) {
  assert.strictEqual(isValidDateStr(good), true, `تاريخ صالح مقبول: ${good}`);
}
assert.strictEqual(normalizeDateStr('2026/12/01'), '2026-12-01', 'تاريخ قديم بالسلاش بيتطبَّع مش بيترفض');
assert.strictEqual(normalizeDateStr('2026-1-5'), '2026-01-05', 'وأرقام من غير صفر بادئ كمان');
assert.strictEqual(normalizeDateStr('2026/02/30'), null, 'لكن ٣٠ فبراير مرفوض');
// قرار المالك ١٤ ديسمبر: الصيغة القديمة يوم/شهر/سنة كمان تتطبّع، و«abc» و«2026-13-45» مرفوضين
assert.strictEqual(normalizeDateStr('01/12/2026'), '2026-12-01', 'صيغة يوم/شهر/سنة تتطبّع');
assert.strictEqual(normalizeDateStr('2026-13-45'), null, 'وشهر ١٣ ويوم ٤٥ مالهمش عذر');
assert.strictEqual(normalizeDateStr('abc'), null, 'و«abc» مرفوض');

// ── ١) ترحيل البيانات القديمة: صفوف مخزَّنة بالسلاش بتتطبَّع عند التحميل ──
const now = '2026-12-14T00:00:00.000Z';
const legacy = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'invOld', number: 'INV-OLD', customerId: 'c1', customerName: 'عميل', date: '2026/12/01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    subtotal: 20, discount: 0, total: 20, paid: 0, remaining: 20, paymentMethod: 'cash', notes: '', createdAt: now, updatedAt: now }],
  collections: [{ id: 'colOld', customerId: 'c1', customerName: 'عميل', amount: 5, date: '2026/11/03', notes: '', createdAt: now }]
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(legacy) } });
const storage: any = await import('../../src/db/storage');
const loaded: any = storage.loadData();
const migRep: any = storage.getLastDateMigrationReport();
assert.strictEqual(loaded.invoices[0].date, '2026-12-01', `الفاتورة القديمة اتطبَّعت — طلعت ${loaded.invoices[0].date}`);
assert.strictEqual(loaded.collections[0].date, '2026-11-03', `والتحصيل القديم كمان — طلع ${loaded.collections[0].date}`);
assert.strictEqual(migRep.invoices, 1, `تقرير الترحيل عدّ فاتورة واحدة — طلع ${migRep.invoices}`);
assert.strictEqual(migRep.collections, 1, `وتحصيل واحد — طلع ${migRep.collections}`);

// ── ٢) البوابة في المتجر: خمس دوال بترفض التاريخ الفاسد وما بتحفظش ──
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;
const badDates = ['2026-13-01', '2026-02-30', '', 'abc', '2026-13-45'];

for (const bad of badDates) {
  let r: any;
  await app.act(async () => {
    r = store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: bad, paymentMethod: 'cash',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }], subtotal: 20, discount: 0, total: 20 } as any);
  });
  assert.strictEqual(r, false, `addInvoice بيرفض التاريخ «${bad}»`);
  assert.strictEqual((savedData().invoices || []).filter((i: any) => i.date === bad).length, 0, `ومافيش فاتورة اتحفظت بتاريخ «${bad}»`);

  await app.act(async () => {
    r = store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 10, date: bad, notes: '' } as any);
  });
  assert.strictEqual(r, false, `addCollection بيرفض التاريخ «${bad}»`);

  await app.act(async () => {
    r = store.addReturn({ customerId: 'c1', customerName: 'عميل', date: bad,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }], total: 20, refundAmount: 0, notes: '' } as any);
  });
  assert.strictEqual(r, false, `addReturn بيرفض التاريخ «${bad}»`);

  await app.act(async () => {
    r = store.addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: bad,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }], totalValue: 20 } as any);
  });
  assert.strictEqual(r, false, `addRepresentativeReturn بيرفض التاريخ «${bad}»`);
}
assert.strictEqual((savedData().collections || []).length, 1, 'مفيش تحصيل فاسد اتضاف (القديم بس)');

// تعديل فاتورة بتاريخ فاسد ⇒ false والفاتورة ما اتغيّرتش
{
  const before = savedData().invoices.find((i: any) => i.id === 'invOld');
  let r: any;
  await app.act(async () => { r = store.updateInvoice('invOld', { date: '2026-13-01' } as any); });
  assert.strictEqual(r, false, 'updateInvoice بيرفض التاريخ الفاسد');
  const after = savedData().invoices.find((i: any) => i.id === 'invOld');
  assert.strictEqual(after.date, before.date, 'وتاريخ الفاتورة ما اتغيّرش');
}

// ── ٣) التاريخ القديم بالسلاش من المتجر بيتطبَّع ويتحفظ مطبَّع ──
{
  let r: any;
  await app.act(async () => {
    r = store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026/12/05', paymentMethod: 'cash',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }], subtotal: 20, discount: 0, total: 20 } as any);
  });
  assert.strictEqual(r, true, 'الفاتورة بتاريخ سلاش قديم اتحفظت');
  const saved = (savedData().invoices || []).find((i: any) => i.date === '2026-12-05');
  assert.ok(saved, 'والتاريخ اتحفظ مطبَّع 2026-12-05 مش بالسلاش');
}

// ── ٤) الاستيراد: صف بتاريخ فاسد بيترفض والرسالة بتسمّي الصف ──
{
  const badFile = JSON.stringify({
    ...legacy,
    invoices: [{ ...legacy.invoices[0], date: '2026-13-01', number: 'INV-777' }]
  });
  const preview = storage.previewImportFromJSON(badFile);
  assert.strictEqual(preview.success, false, 'ملف فيه تاريخ فاسد مايتعداش المعاينة');
  const problems: any[] = preview.problems || [];
  assert.ok(problems.some(p => /invoices\[0\]\.date/.test(p.path)), 'المشكلة مسمّاة بمسار الصف');
  assert.ok(/INV-777/.test(JSON.stringify(problems)), 'والرسالة بتسمّي رقم الفاتورة اللي فيها الغلط');
}
console.log('PASS E251: التاريخ الفاسد مرفوض من المتجر في خمس دوال، والقديم بيتطبَّع (تحميل + حفظ)، والاستيراد بيمسّم الصف الغلط');
