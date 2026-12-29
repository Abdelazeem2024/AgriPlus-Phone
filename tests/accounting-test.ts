/**
 * اختبار المحاسبة — على كود البرنامج الحقيقي
 * ==========================================
 * النسخة القديمة (tests/accounting-test.mjs) كانت تعرّف نسختها الخاصة من
 * المتجر والبيع والمرتجع والحذف، فتختبر حسابها هي لا حساب البرنامج.
 * هذا الملف يشغّل AppProvider الحقيقي ويمرّر العمليات على دوال المتجر نفسها.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './guards/lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 100, salePrice: 30, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }],
  inventoryLayers: [
    { id: 'l1', productId: 'p1', quantity: 5, unitCost: 10, receiptId: 'r1', date: '2026-01-01' },
    { id: 'l2', productId: 'p1', quantity: 5, unitCost: 20, receiptId: 'r2', date: '2026-02-01' }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const layerQty = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity, 0);

// 1) بيع 7 من طبقتين: 5×10 + 2×20 = 90
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 7, unitPrice: 30, total: 210 }],
    subtotal: 210, discount: 0, total: 210, notes: '', date: '2026-03-01'
  });
});
let d = savedData();
const invoiceId = d.invoices[0].id;
assert.strictEqual(d.invoices[0].items[0].costAtSale, 90 / 7, 'تكلفة البيع = 90 موزعة على 7');
assert.strictEqual(d.products[0].currentStock, 3, 'المخزون بعد البيع = 3');
assert.strictEqual(layerQty(d), 3, 'الطبقات بعد البيع = 3');

// 2) حذف الفاتورة يرجّع الكمية وتكلفتها الأصلية
await app.act(async () => { app.ctx().deleteInvoice(invoiceId); });
d = savedData();
assert.strictEqual(d.products[0].currentStock, 10, 'المخزون يرجع 10 بعد الحذف');
assert.strictEqual(layerQty(d), 10, 'الطبقات ترجع 10 بعد الحذف');
const layerValue = d.inventoryLayers.reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);
assert.strictEqual(layerValue, 150, 'قيمة الطبقات ترجع 150 (5×10 + 5×20)');

// 3) بيع ثم مرتجع: المرتجع يحمل تكلفة الفاتورة ويعيد طبقة
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 7, unitPrice: 30, total: 210 }],
    subtotal: 210, discount: 0, total: 210, notes: '', date: '2026-03-02'
  });
});
const second = savedData().invoices[0];
await app.act(async () => {
  app.ctx().addReturn({
    invoiceId: second.id, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 30, total: 60 }],
    total: 60, date: '2026-03-03', notes: ''
  });
});
d = savedData();
assert.strictEqual(d.returns[0].items[0].costAtSale, 10, 'B4: المرتجع بشريحة FIFO الأولى 2@10 لا بمتوسط الفاتورة');
assert.strictEqual(d.returns[0].totalCost, 20, 'إجمالي تكلفة المرتجع 2×10');
assert.strictEqual(d.products[0].currentStock, 5, 'المخزون بعد البيع 7 والمرتجع 2 = 5');
assert.strictEqual(layerQty(d), 5, 'الطبقات = 5');

// 4) تكلفة مجهولة تبقى null والربح «غير معروف»
await app.act(async () => {
  app.ctx().addProduct({
    name: 'صنف بلا تكلفة', tradeName: '', activeIngredient: '', concentration: '', company: '',
    unit: 'عبوة', purchasePrice: 0, salePrice: 50, minStock: 0, category: 'insecticide', notes: ''
  });
});
const noCost = savedData().products.find((p: any) => p.name === 'صنف بلا تكلفة');
await app.act(async () => {
  app.ctx().updateProduct(noCost.id, { currentStock: 3 });
});
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: noCost.id, productName: 'صنف بلا تكلفة', quantity: 1, unitPrice: 50, total: 50 }],
    subtotal: 50, discount: 0, total: 50, notes: '', date: '2026-03-04'
  });
});
const last = savedData().invoices[savedData().invoices.length - 1];
assert.strictEqual(last.items[0].costAtSale, null, 'التكلفة المجهولة تُخزَّن null');
const { understandAndExecute } = await import('../src/lib/aiEngine');
// U-15: بلا كلمة أرباح المساعد مقفول — هنا بنعيّن ونفتح عشان نقيس الربح
await app.act(async () => { app.ctx().updateSettings({ profitPassword: 'pbkdf2$seed' }); });
(await import('../src/lib/profitGate')).unlockProfit();
const answer = understandAndExecute('صافي الربح كل الفترات', savedData());
assert.ok(String(answer.summary).includes('غير معروف'), 'المساعد يقول إن الربح غير معروف');


// 5) E177 — بضاعة أول المدة مش بتتحسب مرتين: تكلفتها 1150 وبتتخصم مرة واحدة.
// نفس سيناريو الكمبيوتر: بضاعة أول المدة ١١٥ × ١٠ = 1150 ⇒ اعتماد ⇒ بيع الكل
// ⇒ sales=2300، cost=1150، net=1150. لو الإخلاء/التكلفة اتخصمت غلط الرقم
// بيطلع 2300 (التكلفة ما اتخصمتش) أو 0 (اتخصمت مرتين) — والحارس ده بيفشل.
{
  const { computeProfit } = await import('../src/lib/profit');
  const { activeReturns } = await import('../src/lib/returns');
  const store = app.ctx() as any;
  const product = savedData().products.find((x: any) => x.name === 'صنف بضاعة أول المدة');
  if (!product) {
    await app.act(async () => {
      await store.addProduct({
        name: 'صنف بضاعة أول المدة', tradeName: '', activeIngredient: '', concentration: '', company: '',
        unit: 'عبوة', purchasePrice: 0, salePrice: 20, minStock: 0, category: 'insecticide', notes: ''
      });
    });
  }
  const pid = savedData().products.find((x: any) => x.name === 'صنف بضاعة أول المدة').id;
  let docId = '';
  await app.act(async () => { docId = store.createOpeningDoc({ date: '2026-04-01' }).id; });
  await app.act(async () => {
    store.updateOpeningDoc(docId, { lines: [{ id: 'k', productId: pid, productName: 'صنف بضاعة أول المدة', unit: 'عبوة',
      quantity: 115, unitCost: 10, costKnown: true, supplierCompany: '', representativeId: '', representativeName: '',
      batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي' }] });
  });
  await app.act(async () => { assert.strictEqual(store.approveOpeningDoc(docId).ok, true, 'اعتماد بضاعة أول المدة'); });
  const opened = savedData();
  const layerValue = (opened.inventoryLayers || []).filter((l: any) => l.productId === pid)
    .reduce((t: number, l: any) => t + l.quantity * l.unitCost, 0);
  assert.strictEqual(layerValue, 1150, `طبقات بضاعة أول المدة = 115 × 10 = 1150، طلعت ${layerValue}`);

  // بيع الكل: 115 × 20 = 2300
  const invoiceCountBefore = savedData().invoices.length;
  await app.act(async () => {
    store.addInvoice({ customerId: 'c1', customerName: 'عميل',
      items: [{ productId: pid, productName: 'صنف بضاعة أول المدة', quantity: 115, unitPrice: 20, total: 2300 }],
      subtotal: 2300, discount: 0, total: 2300, notes: '', date: '2026-04-05' });
  });
  const sold = savedData();
  const fresh = sold.invoices.slice(invoiceCountBefore);
  const line = fresh[fresh.length - 1].items[0];
  assert.strictEqual(line.costAtSale, 10, 'تكلفة البيع من بضاعة أول المدة = 10 للوحدة (FIFO من طبقتها)');
  // الربح على فواتير السيناريو لوحده: الفواتير اللي قبله في الملف ده مش جزء منه
  const pr = computeProfit(fresh, [], sold.products);
  assert.strictEqual(pr.sales, 2300, `المبيعات 2300، طلعت ${pr.sales}`);
  assert.strictEqual(pr.cost, 1150, `التكلفة 1150 (مرة واحدة)، طلعت ${pr.cost}`);
  assert.strictEqual(pr.netProfit, 1150, `صافي الربح 1150 — مش 2300 (تكلفة ما اتخصمتش) ولا 0 (اتخصمت مرتين)، طلع ${pr.netProfit}`);
  assert.strictEqual(pr.known, true, 'الربح معروف: كل بنود البيع بتكلفة');
  assert.strictEqual(sold.products.find((x: any) => x.id === pid).currentStock, 0, 'المخزون صفر بعد بيع الكل');
  const left = (sold.inventoryLayers || []).filter((l: any) => l.productId === pid).reduce((t: number, l: any) => t + l.quantity, 0);
  assert.strictEqual(left, 0, `طبقات الصنف صفر بعد بيع الكل، فاضل ${left}`);
}

console.log('PASS accounting: ٥ حالات — البيع والمرتجع والحذف والتكلفة المجهولة، وE177 بضاعة أول المدة مش بتتحسب مرتين (net=1150 مش 2300)');
await app.unmount();
