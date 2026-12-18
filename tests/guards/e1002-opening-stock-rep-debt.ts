/**
 * E1002 / F-09 (قرار المالك ١٨ ديسمبر ٢٠٢٦): بضاعة أول المدة المسجَّلة
 * تحت مندوب شركة = دين على المحل للمندوب/الشركة (المندوب مندوب الشركة
 * اللي المحل بيشتري منها مبيدات، مش مندوب مبيعات للمحل).
 *
 * العيب المقيس قبل الإصلاح: أول مدة ٢٠×١٥=٣٠٠ تحت المندوب + استلام
 * ١٠٠٠ − دفعة ٥٠٠ كان رصيد المندوب بيطلع ٥٠٠ بدل ٨٠٠ — الدين مختفي
 * من القايمة والكشف والمساعد، والدفعات ما كانتش بتصفّيه لأنه مش موجود.
 *
 * الحارس بيقيس بالأرقام على المتجر الحقيقي: مسودة لا دين، تعديل
 * المسودة، الاعتماد يزود الدين، بلا عدّ مزدوج مع الاستلامات، سطر بلا
 * مندوب بلا دين، مندوب تاني منفصل، دفعة تقلّل، دفعة إضافية تزود،
 * جرد ما يلمسش الدين، مرتجع بضاعة أول مدة يعدّي السقف ويقلّل الدين،
 * مجهول التكلفة يمنع الحكم، إلغاء/حذف مسودة، المعتمد ما يتلغيش ولا
 * يتحذف، التصدير/الاستيراد يحمل الدين، وافتتاحي العميل زي ما هو.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { repBalance, repOpeningRows } from '../../src/lib/repBalance';
import { customerLedger } from '../../src/lib/statement';
import { exportToJSON, importFromJSON, restoreMemoryCache } from '../../src/db/storage';
import { understandAndExecute } from '../../src/lib/aiEngine';

const now = '2026-01-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});
const rep = (id: string, name: string) => ({
  id, name, phone: '', company: 'شركة مبيدات', region: '', notes: '', createdAt: now, updatedAt: now
});
const line = (id: string, productId: string, productName: string, quantity: number,
  unitCost: number | null, representativeId = '', representativeName = '') => ({
  id, productId, productName, unit: 'عبوة', quantity, unitCost,
  costKnown: unitCost != null, supplierCompany: representativeId ? 'شركة مبيدات' : '',
  representativeId, representativeName, batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي'
});

const seeded = makeData({
  products: [product('p1', 'صنف 1'), product('p2', 'صنف 2')],
  representatives: [rep('r1', 'مندوب الشركة'), rep('r2', 'مندوب تاني')],
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', openingBalance: 700, createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const bal = (id = 'r1') => repBalance(savedData(), id);
let checks = 0;
const eq = (got: any, want: any, msg: string) => { checks++; assert.strictEqual(got, want, `${msg} — طلع ${got} والمفروض ${want}`); };

// استلام حقيقي ١٠٠×١٠=١٠٠٠ ومدفوع منه ٥٠٠ ⇒ المستحق للمندوب ٥٠٠
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب الشركة', date: '2026-01-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 100, unitCost: 10 }], paidAmount: 500
  } as any);
});
eq(bal().balance, 500, 'بعد الاستلام والدفعة: ١٠٠٠−٥٠٠');
eq(bal().openingValue, 0, 'لسه مفيش أول مدة');

// مسودة أول مدة تحت المندوب: ٣٠×١٥ — المسودة لسه ما دخلتش فلا دين
let docId = '';
await app.act(async () => { docId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(docId, { lines: [line('l1', 'p1', 'صنف 1', 30, 15, 'r1', 'مندوب الشركة')] });
});
eq(bal().balance, 500, 'المسودة ما تعملش دين');

// تعديل المسودة قبل الاعتماد: ٢٠×١٥ تحت r1 ‏(=٣٠٠) + ٥×٢٠ تحت r1 ‏(=١٠٠)
// + ٧×١٠ بلا مندوب (بلا دين) + ٣×١٠ تحت r2 ‏(=٣٠ له هو بس)
await app.act(async () => {
  app.ctx().updateOpeningDoc(docId, {
    lines: [
      line('l1', 'p1', 'صنف 1', 20, 15, 'r1', 'مندوب الشركة'),
      line('l2', 'p2', 'صنف 2', 5, 20, 'r1', 'مندوب الشركة'),
      line('l3', 'p1', 'صنف 1', 7, 10),
      line('l4', 'p1', 'صنف 1', 3, 10, 'r2', 'مندوب تاني')
    ]
  });
});
const receiptsBefore = savedData().stockReceipts.length;
const paymentsBefore = savedData().payments.length;
await app.act(async () => { eq(app.ctx().approveOpeningDoc(docId).ok, true, 'اعتماد أول المدة نجح'); });

// الدين: ٥٠٠ + ٤٠٠ أول مدة تحت r1 = ٩٠٠ (التعديل اتحسب: مش ٣٠×١٥)
eq(bal().openingValue, 400, 'أول مدة تحت r1: ٣٠٠+١٠٠، والسطر بلا مندوب برّه');
eq(bal().balance, 900, 'المستحق للمندوب على المحل بعد الاعتماد');
eq(bal('r2').balance, 30, 'مندوب تاني له ٣٠ بس — ما اختلطش بـr1');
eq(savedData().stockReceipts.length, receiptsBefore, 'ما اتسجّلش استلام — مفيش عدّ مزدوج');
eq(savedData().payments.length, paymentsBefore, 'ما اتسجّلتش دفعة وهمية');
eq(savedData().products.find((p: any) => p.id === 'p1').currentStock, 130, 'مخزون p1: ١٠٠+٢٠+٧+٣');
eq(savedData().products.find((p: any) => p.id === 'p2').currentStock, 5, 'مخزون p2: ٥');

// سطور الكشف من نفس المصدر: صف واحد دائن ٤٠٠ بتاريخ المستند
const rows = repOpeningRows(savedData(), { id: 'r1', name: 'مندوب الشركة' });
eq(rows.length, 1, 'صف كشف أول مدة واحد لـr1');
eq(rows[0].value, 400, 'قيمة صف الكشف = دين أول المدة');
eq(rows[0].date, '2026-01-01', 'صف الكشف بتاريخ المستند');

// دفعة للمندوب تقلّل الدين كله (أول مدة + استلام): ٩٠٠−٤٠٠=٥٠٠
await app.act(async () => {
  eq(app.ctx().addPayment({
    representativeId: 'r1', representativeName: 'مندوب الشركة', date: '2026-01-05',
    amount: 400, notes: 'سداد جزء من أول المدة والاستلام', kind: 'cash'
  } as any), true, 'دفعة المندوب اتسجّلت');
});
eq(bal().balance, 500, 'الدفعة قلّلت المستحق: ٩٠٠−٤٠٠');

// دفعة إضافية على المستند المعتمد تحت r1: ٢×٢٠=٤٠ بضاعة جديدة منه ⇒ ٥٤٠
await app.act(async () => {
  const r = app.ctx().addOpeningExtraLot(docId, [line('l5', 'p2', 'صنف 2', 2, 20, 'r1', 'مندوب الشركة')], { date: '2026-01-06' });
  eq(r.ok, true, 'الدفعة الإضافية نجحت: ' + (r.errors || []).join('،'));
});
eq(bal().openingValue, 440, 'أول مدة بعد الدفعة الإضافية: ٤٠٠+٤٠');
eq(bal().balance, 540, 'الدفعة الإضافية زوّدت الدين');

// تسوية جرد (عدّ المخزون ١٣٠⇒١٢٨) تصحيح عدّ مش شراء ولا ردّ ⇒ الدين ثابت
await app.act(async () => {
  const r = app.ctx().addOpeningStocktake(docId, [{ productId: 'p1', newQty: 128 }], { date: '2026-01-07' });
  eq(r.ok, true, 'تسوية الجرد نجحت: ' + (r.errors || []).join('،'));
});
eq(bal().balance, 540, 'الجرد ما لمسش دين المندوب');
eq(savedData().products.find((p: any) => p.id === 'p1').currentStock, 128, 'المخزون اتصحّح بالجرد');

// مرتجع بضاعة أول مدة للمندوب: p2 كله من أول المدة (٧ وحدات، صفر
// استلامات) — السقف لازم يعدّيه، وقيمته ٧×٢٠=١٤٠ تقلّل الدين ⇒ ٤٠٠
await app.act(async () => {
  eq(app.ctx().addRepresentativeReturn({
    representativeId: 'r1', representativeName: 'مندوب الشركة', date: '2026-01-08', notes: '',
    items: [{ productId: 'p2', productName: 'صنف 2', quantity: 7 }], totalValue: 0
  } as any), true, 'مرتجع بضاعة أول مدة اتقبل (السقف شمل أول المدة)');
});
eq(savedData().representativeReturns[0].totalValue, 140, 'قيمة المرتجع بتكلفة أول المدة ٧×٢٠');
eq(bal().balance, 400, 'المرتجع قلّل المستحق: ٥٤٠−١٤٠');

// مجهول التكلفة تحت المندوب (دفعة إضافية ٦ وحدات بلا تكلفة) —
// الرصيد «مش محسوب» مش رقم ناقص واثق
await app.act(async () => {
  const r = app.ctx().addOpeningExtraLot(docId, [line('l6', 'p1', 'صنف 1', 6, null, 'r1', 'مندوب الشركة')], { date: '2026-01-09' });
  eq(r.ok, true, 'دفعة المجهول الإضافية نجحت: ' + (r.errors || []).join('،'));
});
eq(bal().openingUnknownQty, 6, 'مجهول أول المدة ٦ وحدات');
eq(bal().balanceKnown, false, 'الرصيد مش محسوب مع مجهول أول المدة');
eq(bal().balance, 400, 'المعروف ثابت ٤٠٠ والمجهول مش صفر مخترع');

// المعتمد ما يتلغيش ولا يتحذف — الدين ما يختفيش من باب خلفي
await app.act(async () => { eq(app.ctx().cancelOpeningDoc(docId).ok, false, 'إلغاء المعتمد مرفوض'); });
await app.act(async () => { eq(app.ctx().deleteOpeningDoc(docId).ok, false, 'حذف المعتمد مرفوض'); });
eq(bal().balance, 400, 'الدين ثابت بعد محاولتي الإلغاء والحذف');

// مسودة تحت المندوب ثم إلغاء، ومسودة تانية ثم حذف: لا أثر على الدين
let draftId = '';
await app.act(async () => { draftId = app.ctx().createOpeningDoc({ date: '2026-01-10' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(draftId, { lines: [line('l7', 'p1', 'صنف 1', 10, 15, 'r1', 'مندوب الشركة')] });
  eq(app.ctx().cancelOpeningDoc(draftId).ok, true, 'إلغاء المسودة نجح');
});
let draft2Id = '';
await app.act(async () => { draft2Id = app.ctx().createOpeningDoc({ date: '2026-01-10' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(draft2Id, { lines: [line('l8', 'p1', 'صنف 1', 10, 15, 'r1', 'مندوب الشركة')] });
  eq(app.ctx().deleteOpeningDoc(draft2Id).ok, true, 'حذف المسودة نجح');
});
eq(bal().balance, 400, 'إلغاء/حذف المسودات ما حرّكش الدين');
eq(bal().openingValue, 440, 'أول مدة المعتمدة بس هي اللي في الدين');

// التصدير يحمل مستندات أول المدة بسطور المندوب، والاستيراد يرجّع الدين زي ما هو
const exported = JSON.parse(exportToJSON());
checks++; assert.ok(Array.isArray(exported.openingStockDocs) && exported.openingStockDocs.length >= 1,
  'التصدير فيه مستندات أول المدة');
eq(repBalance(exported, 'r1').balance, 400, 'دين المندوب في الملف المصدَّر');
eq(repBalance(exported, 'r1').openingValue, 440, 'أول مدة تحت المندوب في الملف المصدَّر');
const imp = await importFromJSON(JSON.stringify(exported), { acknowledgeMissing: true });
checks++; assert.ok(imp.success, 'الاستيراد نجح: ' + imp.message);
eq(bal().balance, 400, 'الدين بعد الاستيراد زي قبله بالضبط');
eq(bal().openingUnknownQty, 6, 'مجهول أول المدة نجا من التصدير/الاستيراد');

// افتتاحي العميل ما اتلمسش: ٧٠٠ دين على العميل زي ما هو
const cust = savedData().customers.find((c: any) => c.id === 'c1');
eq(cust.openingBalance, 700, 'رصيد العميل الافتتاحي ثابت');
eq(customerLedger(cust, savedData()).balance, 700, 'كشف العميل: الافتتاحي ٧٠٠ بس');

await app.unmount();

// ── الأسطح المرئية: الكشف والقائمة والمساعد بيقولوا نفس الدين ──
// أول مدة ٢٠×١٥=٣٠٠ + استلام ١٠٠٠ − دفعة ٥٠٠ = ٨٠٠ مستحق للمندوب
{
  const seed: any = makeData({
    products: [product('p1', 'صنف 1')],
    representatives: [rep('r1', 'مندوب الشركة')]
  });
  seed.openingStockDocs = [{
    id: 'opn1', number: 'OPN-20260101-0001', date: '2026-01-01', createdBy: '', status: 'approved',
    entryMode: 'manual', notes: '', createdAt: now, approvedAt: now, adjustments: [],
    lines: [line('l1', 'p1', 'صنف 1', 20, 15, 'r1', 'مندوب الشركة')]
  }];
  seed.stockReceipts = [{
    id: 'rec1', representativeId: 'r1', representativeName: 'مندوب الشركة', date: '2026-01-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 100, unitCost: 10 }], totalValue: 1000, paidAmount: 500
  }];
  seed.payments = [{ id: 'pay1', representativeId: 'r1', representativeName: 'مندوب الشركة', amount: 500, date: '2026-01-03', notes: '', kind: 'cash', createdAt: now }];
  eq(repBalance(seed, 'r1').balance, 800, 'بذرة الأسطح: ٣٠٠+١٠٠٠−٥٠٠');

  const ai: any = understandAndExecute('كشف حساب المندوب مندوب الشركة', seed);
  checks++; assert.ok(ai && /800|٨٠٠/.test(JSON.stringify(ai)), 'المساعد بيقول ٨٠٠: ' + JSON.stringify(ai).slice(0, 200));
  checks++; assert.ok(JSON.stringify(ai).includes('أول المدة'), 'المساعد بيظهر بند أول المدة لوحده');

  restoreMemoryCache(null as any);
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  restoreMemoryCache(seed);
  const React = await import('react');
  const { MemoryRouter, Routes, Route } = await import('react-router-dom');
  const Stmt = (await import('../../src/pages/RepresentativeStatement')).default;
  const app2 = await renderApp(() => React.createElement(MemoryRouter, { initialEntries: ['/representatives/r1/statement'] },
    React.createElement(Routes, null, React.createElement(Route, { path: '/representatives/:id/statement', element: React.createElement(Stmt) }))));
  const stmtText = ((globalThis as any).document.body.textContent || '').replace(/\s+/g, ' ');
  checks++; assert.ok(stmtText.includes('بضاعة أول المدة'), 'الكشف فيه سطر بضاعة أول المدة');
  checks++; assert.ok(/800|٨٠٠/.test(stmtText), 'الكشف بيقول الرصيد ٨٠٠: ' + stmtText.slice(0, 300));
  checks++; assert.ok(stmtText.includes('المستحق للمندوب على المحل'), 'الكشف بيقول الاتجاه: دين على المحل للمندوب');
  await app2.unmount();

  restoreMemoryCache(null as any);
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  restoreMemoryCache(seed);
  const List = (await import('../../src/pages/Representatives')).default;
  const app3 = await renderApp(() => React.createElement(MemoryRouter, null, React.createElement(List)));
  const listText = ((globalThis as any).document.body.textContent || '').replace(/\s+/g, ' ');
  checks++; assert.ok(/800|٨٠٠/.test(listText), 'قائمة المندوبين بتقول ٨٠٠: ' + listText.slice(0, 300));
  await app3.unmount();
}

console.log(`PASS E1002/F-09: أول مدة تحت المندوب دين على المحل — ${checks} فحصًا رقميًا (٩٠٠ بعد الاعتماد، دفعة/مرتجع يقلّلوا، جرد لا يلمس، مجهول يمنع الحكم، تصدير/استيراد يحمل الدين)`);
