/** E1030: عيبا المحقق العدائي المستقل الأخير على بندي 3 و11
 * (قاعدة اليقين أو التأكد، 2026-12-30) — تشغيل فعلي بالأرقام:
 * 3 تعديل/حذف استلام فوق فائض طبقات يحفظ هوية طبقة الفائض وطبقة
 * الاستلام معًا في كل المسارات، 11 نمو البايتات بالتعديل (شعار/نصوص/
 * إعدادات) لا يختفي تحت أرضية السجلات وبوابة الوضع الآمن تسمي
 * الأرشفة، والتصحيح والحذف والتصدير والأرشفة شغالين.
 * تشغيل قسم واحد: tsx e1030... 3|11 (للضبط السلبي). */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: any, l: string) => { n++; assert.strictEqual(a, b, `${l}: ${a} !== ${b}`); };
const only = process.argv[2] || '';
const run = (s: string) => !only || only === s;
const now = '2026-12-30T00:00:00.000Z';
const alerts: string[] = []; const confirms: string[] = [];
let confirmAnswer = true;
function hookDialogs() {
  alerts.length = 0; confirms.length = 0; confirmAnswer = true;
  (globalThis as any).window.alert = (m: string) => alerts.push(String(m));
  (globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return confirmAnswer; };
}
const layerQty = (d: any, pid = 'p1') =>
  (d.inventoryLayers || []).filter((l: any) => l.productId === pid)
    .reduce((a: number, l: any) => a + (Number(l.quantity) || 0), 0);
const layerValue = (d: any, pid = 'p1') =>
  (d.inventoryLayers || []).filter((l: any) => l.productId === pid)
    .reduce((a: number, l: any) => a + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);
const stockOf = (d: any, pid = 'p1') => d.products.find((p: any) => p.id === pid)?.currentStock;

// ── 3: فائض 10×60 فوق رصيد 0 + استلام — تعديل/حذف بكل المسارات ──
if (run('3')) {
  const st: any = await import('../../src/db/storage');
  const surplusShop = () => makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [
      { id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 0, createdAt: now },
      { id: 'p2', name: 'سماد', unit: 'شيكارة', purchasePrice: 50, salePrice: 90, currentStock: 0, createdAt: now }
    ],
    openingStockDocs: [{ id: 'o1', status: 'approved', date: '2026-01-01', approvedValue: 600,
      lines: [{ productId: 'p1', quantity: 10, unitCost: 60, layerId: 'l1' }] }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'o1', date: '2026-01-01' }],
    representatives: [{ id: 'r1', name: 'مندوب', openingBalance: 0, createdAt: now }],
    customerSettlements: [], auditLogs: []
  });
  async function seedSurplus() {
    const shop = surplusShop();
    setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
    hookDialogs();
    const res = await st.importFromJSON(JSON.stringify(shop), { acknowledgeMissing: true, acknowledgeLocks: true });
    eq(res.success, true, 'seed surplus import: ' + res.message);
    const app = await renderApp();
    eq(stockOf(savedData()), 0, 'seed stock 0');
    eq(layerQty(savedData()), 10, 'seed surplus layers 10');
    eq(layerValue(savedData()), 600, 'seed surplus value 600');
    return app;
  }
  const receiptPayload = (items: any[], extra: any = {}) => ({
    representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-30',
    items, paidAmount: 0, notes: '', ...extra
  });
  const line = (q: number, c: number, pid = 'p1', name = 'كالسيوم') =>
    ({ productId: pid, productName: name, quantity: q, unitCost: c });
  async function addReceipt(app: any, items: any[]) {
    let r: any;
    await app.act(async () => { r = app.ctx().addStockReceipt(receiptPayload(items)); });
    eq(r, true, 'receipt over surplus saved: ' + JSON.stringify(alerts));
    return savedData().stockReceipts[savedData().stockReceipts.length - 1].id;
  }
  async function editReceipt(app: any, id: string, items: any[], extra: any = {}) {
    let r: any;
    await app.act(async () => { r = app.ctx().updateStockReceipt(id, receiptPayload(items, extra)); });
    return r;
  }

  { // أ: استلام +3×70 ثم تعديل تكلفة فقط 70←80 + تصدير/استيراد وإعادة فتح
    const app = await seedSurplus();
    const rid = await addReceipt(app, [line(3, 70)]);
    let d = savedData();
    eq(stockOf(d), 3, 'A stock 3 after receipt');
    eq(layerQty(d), 13, 'A layers 13 after receipt');
    eq(layerValue(d), 810, 'A value 810 after receipt');
    eq(await editReceipt(app, rid, [line(3, 80)]), true, 'A cost edit saved');
    d = savedData();
    eq(stockOf(d), 3, 'A stock 3 after cost edit');
    eq(layerQty(d), 13, 'A layers 13 after cost edit (receipt layer not erased)');
    eq(layerValue(d), 840, 'A value 840 after cost edit (600+240)');
    const own = d.inventoryLayers.filter((l: any) => l.receiptId === rid);
    eq(own.length, 1, 'A one receipt layer');
    eq(own[0].quantity, 3, 'A receipt layer qty 3');
    eq(own[0].unitCost, 80, 'A receipt layer cost 80');
    const surplus = d.inventoryLayers.filter((l: any) => l.receiptId === 'o1');
    eq(surplus.reduce((a: number, l: any) => a + l.quantity, 0), 10, 'A surplus layer 10 preserved');
    eq(d.stockReceipts[0].items[0].unitCost, 80, 'A receipt record 3x80');
    // تصدير/استيراد ثم إغلاق/فتح: نفس الأرقام
    const parts = await st.exportBackupFileParts('plain-json');
    const res = await st.importFromJSON(parts.join(''), { acknowledgeMissing: true, acknowledgeLocks: true });
    eq(res.success, true, 'A export/import: ' + res.message);
    d = savedData();
    eq(stockOf(d), 3, 'A stock 3 after round-trip');
    eq(layerQty(d), 13, 'A layers 13 after round-trip');
    eq(layerValue(d), 840, 'A value 840 after round-trip');
    await app.unmount();
    const app2 = await renderApp();
    d = savedData();
    eq(layerQty(d), 13, 'A layers 13 after reopen');
    eq(layerValue(d), 840, 'A value 840 after reopen');
    await app2.unmount();
  }
  { // ب: تعديل كمية 3←1
    const app = await seedSurplus();
    const rid = await addReceipt(app, [line(3, 70)]);
    eq(await editReceipt(app, rid, [line(1, 70)]), true, 'B qty edit saved');
    const d = savedData();
    eq(stockOf(d), 1, 'B stock 1');
    eq(layerQty(d), 11, 'B layers 11 (not 10)');
    eq(layerValue(d), 670, 'B value 670 (600+70)');
    await app.unmount();
  }
  { // ج: تعديل كمية 3←5
    const app = await seedSurplus();
    const rid = await addReceipt(app, [line(3, 70)]);
    eq(await editReceipt(app, rid, [line(5, 70)]), true, 'C qty edit saved');
    const d = savedData();
    eq(stockOf(d), 5, 'C stock 5');
    eq(layerQty(d), 15, 'C layers 15 (not 10)');
    eq(layerValue(d), 950, 'C value 950 (600+350)');
    await app.unmount();
  }
  { // د: بيع 1 من الفائض ثم استلام +3 وتعديله 3←1 ثم حذف الاستلام
    const app = await seedSurplus();
    const ctx: any = app.ctx();
    let sold: any;
    await app.act(async () => {
      sold = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100 }],
        subtotal: 100, discount: 0, total: 100 }, 0, { requestId: 'e1030-sale' });
    });
    eq(sold, true, 'D surplus sale saved');
    let d = savedData();
    eq(stockOf(d), -1, 'D stock -1 after sale');
    eq(layerQty(d), 9, 'D layers 9 after sale');
    const rid = await addReceipt(app, [line(3, 70)]);
    d = savedData();
    eq(stockOf(d), 2, 'D stock 2 after receipt');
    eq(layerQty(d), 12, 'D layers 12 after receipt');
    eq(await editReceipt(app, rid, [line(1, 70)]), true, 'D qty edit saved');
    d = savedData();
    eq(stockOf(d), 0, 'D stock 0 after edit 3->1');
    eq(layerQty(d), 10, 'D layers 10 after edit (not 9)');
    eq(layerValue(d), 610, 'D value 610 (9x60+1x70)');
    alerts.length = 0;
    let deleted: any;
    await app.act(async () => { deleted = ctx.deleteStockReceipt(rid); });
    eq(deleted, true, 'D receipt delete succeeds (not falsely refused as sold): ' + JSON.stringify(alerts));
    d = savedData();
    eq(stockOf(d), -1, 'D stock -1 after receipt delete (back to post-sale)');
    eq(layerQty(d), 9, 'D layers 9 after receipt delete');
    eq(layerValue(d), 540, 'D value 540 after receipt delete');
    eq(d.stockReceipts.length, 0, 'D receipt gone');
    await app.unmount();
  }
  { // هـ: حذف استلام بلا تعديل فوق الفائض
    const app = await seedSurplus();
    const rid = await addReceipt(app, [line(3, 70)]);
    let deleted: any;
    await app.act(async () => { deleted = app.ctx().deleteStockReceipt(rid); });
    eq(deleted, true, 'E receipt delete saved');
    const d = savedData();
    eq(stockOf(d), 0, 'E stock 0');
    eq(layerQty(d), 10, 'E surplus layers 10 back');
    eq(layerValue(d), 600, 'E value 600');
    await app.unmount();
  }
  { // و: سطرا نفس الصنف — هوية كل سطر في التعديل
    const app = await seedSurplus();
    const rid = await addReceipt(app, [line(2, 70), line(1, 80)]);
    let d = savedData();
    eq(layerQty(d), 13, 'F layers 13');
    eq(layerValue(d), 820, 'F value 820 (600+140+80)');
    eq(await editReceipt(app, rid, [line(2, 75), line(1, 85)]), true, 'F cost edit saved');
    d = savedData();
    eq(layerQty(d), 13, 'F layers 13 after cost edit');
    eq(layerValue(d), 835, 'F value 835 (600+150+85)');
    const own = d.inventoryLayers.filter((l: any) => l.receiptId === rid)
      .sort((a: any, b: any) => a.sourceLineIndex - b.sourceLineIndex);
    eq(own.length, 2, 'F two receipt layers');
    eq(own[0].quantity, 2, 'F line0 qty 2'); eq(own[0].unitCost, 75, 'F line0 cost 75');
    eq(own[1].quantity, 1, 'F line1 qty 1'); eq(own[1].unitCost, 85, 'F line1 cost 85');
    eq(await editReceipt(app, rid, [line(1, 75), line(1, 85)]), true, 'F qty edit saved');
    d = savedData();
    eq(stockOf(d), 2, 'F stock 2');
    eq(layerQty(d), 12, 'F layers 12');
    eq(layerValue(d), 760, 'F value 760 (600+75+85)');
    await app.unmount();
  }
  { // ز: نقل سطر الاستلام لصنف آخر — فائض الأول يفضل وطبقة الثاني تتولد
    const app = await seedSurplus();
    const rid = await addReceipt(app, [line(3, 70)]);
    eq(await editReceipt(app, rid, [line(3, 70, 'p2', 'سماد')]), true, 'G product-change edit saved');
    const d = savedData();
    eq(stockOf(d, 'p1'), 0, 'G p1 stock 0');
    eq(layerQty(d, 'p1'), 10, 'G p1 surplus layers 10 preserved');
    eq(layerValue(d, 'p1'), 600, 'G p1 value 600');
    eq(stockOf(d, 'p2'), 3, 'G p2 stock 3');
    eq(layerQty(d, 'p2'), 3, 'G p2 layers 3');
    eq(layerValue(d, 'p2'), 210, 'G p2 value 210');
    await app.unmount();
  }
  { // ح: استلام مجهول التكلفة فوق الفائض — تعديل كمية يبقي المجهول مسمى
    const app = await seedSurplus();
    const rid = await addReceipt(app, [line(3, 0)]);
    let d = savedData();
    eq(layerQty(d), 13, 'H layers 13');
    ok(d.inventoryLayers.some((l: any) => l.receiptId === rid && l.quantity === 3 && l.costUnknown === true),
      'H unknown receipt layer 3 named');
    eq(await editReceipt(app, rid, [line(2, 0)]), true, 'H qty edit saved');
    d = savedData();
    eq(stockOf(d), 2, 'H stock 2');
    eq(layerQty(d), 12, 'H layers 12 (10 surplus + 2 unknown)');
    eq(layerValue(d), 600, 'H known value 600');
    ok(d.inventoryLayers.some((l: any) => l.receiptId === rid && l.quantity === 2 && l.costUnknown === true),
      'H unknown receipt layer 2 after edit');
    await app.unmount();
  }
  { // ط: نقل تاريخ الاستلام فوق الفائض بلا بيع — الهوية تفضل
    const app = await seedSurplus();
    const rid = await addReceipt(app, [line(3, 70)]);
    eq(await editReceipt(app, rid, [line(3, 70)], { date: '2026-12-29' }), true, 'I date edit saved');
    const d = savedData();
    eq(stockOf(d), 3, 'I stock 3');
    eq(layerQty(d), 13, 'I layers 13 after date edit');
    eq(layerValue(d), 810, 'I value 810 after date edit');
    await app.unmount();
  }
  { // ي: إلغاء تعديل صفر مكتوب — لا حفظ إطلاقًا
    const app = await seedSurplus();
    const rid = await addReceipt(app, [line(3, 70)]);
    confirmAnswer = false;
    eq(await editReceipt(app, rid, [line(3, 0)]), false, 'J cancelled zero-cost edit refused');
    confirmAnswer = true;
    const d = savedData();
    eq(layerQty(d), 13, 'J layers 13 unchanged');
    eq(layerValue(d), 810, 'J value 810 unchanged');
    eq(d.stockReceipts[0].items[0].unitCost, 70, 'J receipt cost 70 unchanged');
    await app.unmount();
  }
  { // ك: استلام مستهلك جزئيًا فوق الفائض (بيع 12) — تعديل تكلفته وحذفه
    const app = await seedSurplus();
    const ctx: any = app.ctx();
    const rid = await addReceipt(app, [line(3, 70)]);
    let sold: any;
    await app.act(async () => {
      sold = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 12, unitPrice: 100, total: 1200 }],
        subtotal: 1200, discount: 0, total: 1200 }, 0, { requestId: 'e1030-sale12' });
    });
    eq(sold, true, 'K sale 12 saved');
    let d = savedData();
    eq(stockOf(d), -9, 'K stock -9 after sale 12');
    eq(layerQty(d), 1, 'K layers 1 (receipt remainder)');
    eq(layerValue(d), 70, 'K value 70');
    eq(await editReceipt(app, rid, [line(3, 80)]), true, 'K cost edit saved');
    d = savedData();
    eq(stockOf(d), -9, 'K stock -9 after cost edit');
    eq(layerQty(d), 1, 'K layers 1 after cost edit (not erased)');
    eq(layerValue(d), 80, 'K value 80 after cost edit');
    const slices = d.invoices[0].items[0].costSlices || [];
    eq(slices.filter((s: any) => s.receiptId === rid)
      .reduce((a: number, s: any) => a + s.quantity * s.unitCost, 0), 160, 'K sold slices repriced 2x80');
    alerts.length = 0;
    let deleted: any;
    await app.act(async () => { deleted = ctx.deleteStockReceipt(rid); });
    eq(deleted, false, 'K consumed receipt delete refused');
    ok(alerts.some(a => a.includes('اتباعت')), 'K refusal names sold goods: ' + JSON.stringify(alerts));
    d = savedData();
    eq(layerQty(d), 1, 'K layers unchanged after refused delete');
    eq(d.stockReceipts.length, 1, 'K receipt kept after refused delete');
    await app.unmount();
  }
}

// ── 11: نمو البايتات بالتعديل فوق أرضية السجلات + بوابة الوضع الآمن ──
if (run('11')) {
  const st: any = await import('../../src/db/storage');
  // قياس مباشر: أرضية 620 ألف تسوية ≈136.4MB، شعار +500k فوقها
  const floorShop: any = { customerSettlements: Array.from({ length: 620000 }, () => ({})),
    settings: { name: 'محل', logo: '' }, auditLogs: [] };
  const estBefore = st.estimateDataBytes(floorShop);
  ok(estBefore >= 136400000, 'floor estimate >=136.4M bytes: ' + estBefore);
  const logoShop: any = { ...floorShop, settings: { name: 'محل', logo: 'x'.repeat(500000) } };
  eq(st.estimateDataBytes(logoShop) - estBefore, 500000, 'estimate grows exactly by logo bytes over floor');
  const g1 = st.measureDataGrowth(floorShop, logoShop);
  eq(g1.byteDelta, 500000, 'measureDataGrowth byteDelta 500000 over floor');
  eq(g1.stringDelta, 500000, 'measureDataGrowth stringDelta 500000 over floor');
  eq(g1.grows, true, 'logo growth over floor grows');
  // نفس الشعار في محل صغير: نفس الفرق بالحرف
  const small: any = { settings: { name: 'محل', logo: '' }, auditLogs: [] };
  const smallLogo: any = { settings: { name: 'محل', logo: 'x'.repeat(500000) }, auditLogs: [] };
  eq(st.measureDataGrowth(small, smallLogo).byteDelta, 500000, 'small shop logo byteDelta 500000');
  eq(st.estimateDataBytes(smallLogo) - st.estimateDataBytes(small), 500000, 'small shop estimate delta 500000');
  // كل أبواب النص: اسم عميل/ملاحظات/إعدادات/صنف/ملاحظة مصروف
  const textCases: Array<[string, any, any, number]> = [
    ['customer name 4->5000', { customers: [{ id: 'c1', name: 'abcd' }] }, { customers: [{ id: 'c1', name: 'x'.repeat(5000) }] }, 4996],
    ['customer notes +5000', { customers: [{ id: 'c1', name: 'c', notes: '' }] }, { customers: [{ id: 'c1', name: 'c', notes: 'x'.repeat(5000) }] }, 5000],
    ['invoice notes +5000', { invoices: [{ id: 'i1', notes: '', items: [] }] }, { invoices: [{ id: 'i1', notes: 'x'.repeat(5000), items: [] }] }, 5000],
    ['settings name 5000', { settings: { name: 'abcd' } }, { settings: { name: 'x'.repeat(5000) } }, 4996],
    ['product name 5000', { products: [{ id: 'p1', name: 'abcd' }] }, { products: [{ id: 'p1', name: 'x'.repeat(5000) }] }, 4996],
    ['product notes +5000', { products: [{ id: 'p1', name: 'p', notes: '' }] }, { products: [{ id: 'p1', name: 'p', notes: 'x'.repeat(5000) }] }, 5000],
    ['expense note +500', { expenses: [{ id: 'e1', note: '' }] }, { expenses: [{ id: 'e1', note: 'x'.repeat(500) }] }, 500]
  ];
  for (const [label, before, after, delta] of textCases) {
    const overFloorBefore = { ...floorShop, ...before };
    const overFloorAfter = { ...floorShop, ...after };
    const g = st.measureDataGrowth(overFloorBefore, overFloorAfter);
    eq(g.stringDelta, delta, label + ' stringDelta over floor');
    eq(g.grows, true, label + ' grows over floor');
    eq(st.estimateDataBytes(overFloorAfter) - st.estimateDataBytes(overFloorBefore), delta,
      label + ' estimate delta over floor');
  }
  // تصحيح بلا نمو نصي لا يُحسب نموًا: سعر، تقصير اسم، تدقيق، ترخيص، كلمة أرباح
  eq(st.measureDataGrowth(
    { invoices: [{ id: 'i1', total: 100, items: [{ quantity: 1, unitPrice: 100 }] }] },
    { invoices: [{ id: 'i1', total: 110, items: [{ quantity: 1, unitPrice: 110 }] }] }).grows,
    false, 'price correction is not growth');
  eq(st.measureDataGrowth(
    { customers: [{ id: 'c1', name: 'عميل طويل' }] },
    { customers: [{ id: 'c1', name: 'عمر' }] }).grows,
    false, 'shortening a name is not growth');
  eq(st.measureDataGrowth(
    { auditLogs: [] },
    { auditLogs: [{ id: 'a1', details: 'x'.repeat(5000) }] }).grows,
    false, 'audit log entry is not user growth');
  eq(st.measureDataGrowth(
    { license: { activated: false }, settings: { profitPassword: '' } },
    { license: { activated: true, licenseCode: 'x'.repeat(300) }, settings: { profitPassword: 'h'.repeat(200) } }).grows,
    false, 'license/password bounded fields are not growth');

  async function ceilingShop(settlements: number) {
    const data = makeData({
      customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
      products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 100, createdAt: now }],
      inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 100, unitCost: 60, date: '2026-01-01' }],
      invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-29', notes: '',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
        subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, createdAt: now }],
      expenses: [{ id: 'e1', category: 'نقل', amount: 10, date: '2026-12-29', note: '', createdAt: now }],
      customerSettlements: Array.from({ length: settlements }, () => ({})),
      openingStockDocs: [], auditLogs: []
    });
    setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(data) } });
    eq(st.saveData(data, { allowEmpty: true, allowStaleWrite: true }), true, 'seed ceiling shop');
    hookDialogs();
    return renderApp();
  }
  {
    const app = await ceilingShop(620000);
    const ctx: any = app.ctx();
    eq(st.getDataCeilingState(ctx.data).level, 'safe', 'safe level');
    const est0 = st.estimateDataBytes(savedData());
    const attempts: Array<[string, () => any, () => boolean]> = [
      ['logo +500k', () => ctx.updateSettings({ logo: 'x'.repeat(500000) }),
        () => !(savedData().settings.logo || '')],
      ['customer name 5000', () => ctx.updateCustomer('c1', { name: 'x'.repeat(5000) }),
        () => savedData().customers[0].name === 'عميل'],
      ['customer notes +5000', () => ctx.updateCustomer('c1', { notes: 'x'.repeat(5000) }),
        () => !(savedData().customers[0].notes || '')],
      ['invoice notes +5000', () => ctx.updateInvoice('inv1', { notes: 'x'.repeat(5000) }),
        () => !(savedData().invoices[0].notes || '')],
      ['settings name 5000', () => ctx.updateSettings({ name: 'x'.repeat(5000) }),
        () => savedData().settings.name !== 'x'.repeat(5000)],
      ['product name 5000', () => ctx.updateProduct('p1', { name: 'x'.repeat(5000) }),
        () => savedData().products[0].name === 'كالسيوم'],
      ['expense note +500', () => ctx.updateExpense('e1',
        { category: 'نقل', amount: 10, date: '2026-12-29', note: 'x'.repeat(500) }),
        () => !(savedData().expenses[0].note || '')]
    ];
    for (const [label, attempt, unchanged] of attempts) {
      alerts.length = 0;
      let r: any;
      await app.act(async () => { r = attempt(); });
      eq(r, false, label + ' blocked in safe mode');
      ok(alerts.some(a => a.includes('وضع آمن') && a.includes('أرشفة')),
        label + ' block names archiving: ' + JSON.stringify(alerts).slice(0, 200));
      ok(unchanged(), label + ' unchanged after block');
    }
    eq(st.estimateDataBytes(savedData()), est0, 'estimate unchanged after all blocked text edits');
    // تصحيحات بلا نمو + كلمة أرباح + تصدير شغالين في الوضع الآمن
    let r: any;
    await app.act(async () => {
      r = ctx.updateInvoice('inv1', { items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 110, total: 110 }],
        subtotal: 110, discount: 0, total: 110 });
    });
    eq(r, true, 'price correction allowed in safe mode: ' + JSON.stringify(alerts));
    eq(savedData().invoices[0].total, 110, 'corrected total 110 saved');
    await app.act(async () => {
      r = ctx.updateExpense('e1', { category: 'نقل', amount: 12, date: '2026-12-29', note: '' });
    });
    eq(r, true, 'expense amount correction allowed in safe mode');
    eq(savedData().expenses[0].amount, 12, 'corrected expense 12 saved');
    await app.act(async () => { r = ctx.updateSettings({ profitPassword: 'h'.repeat(200) }); });
    eq(r, true, 'setting profit password allowed in safe mode');
    const parts = await st.exportBackupFileParts('plain');
    ok(parts.join('').startsWith('{"format":"agri-plus-backup"'), 'export works in safe mode');
    // حذف شغال
    await app.act(async () => { r = ctx.deleteExpense('e1'); });
    eq(r, true, 'expense deletion allowed in safe mode');
    eq((savedData().expenses || []).length, 0, 'expense deleted');
    await app.act(async () => { r = ctx.deleteInvoice('inv1'); });
    eq(r, true, 'invoice deletion allowed in safe mode: ' + JSON.stringify(alerts));
    eq(savedData().invoices.length, 0, 'invoice deleted');
    // أرشفة شغالة وتتطبق فعلًا
    const arch: any = await import('../../src/lib/archiveData');
    const dated = { ...savedData(),
      customerSettlements: savedData().customerSettlements.map(() => ({ date: '2025-01-01', amount: 0, customerId: 'c1' })) };
    const plan = arch.planArchive(dated, '2027-01-01');
    const mem = new Map<string, string>();
    const origIo = { ...st.safetyBackupIo };
    st.safetyBackupIo.setItem = (k: string, v: string) => { mem.set(k, v); };
    st.safetyBackupIo.getItem = (k: string) => mem.get(k) ?? null;
    st.safetyBackupIo.removeItem = (k: string) => { mem.delete(k); };
    ok(plan.totalRemoved > 0, 'archive plan removes old records: ' + plan.totalRemoved);
    const applied = await st.importFromData(plan.remaining, { acknowledgeMissing: true, acknowledgeLocks: true });
    Object.assign(st.safetyBackupIo, origIo);
    eq(applied.success, true, 'archiving applies in safe mode: ' + applied.message);
    await app.unmount();
  }
  {
    // تحذير قبل السقف: نمو نصي يؤكَّد مرة واحدة ثم يتحفظ
    const app = await ceilingShop(230000);
    const ctx: any = app.ctx();
    eq(st.getDataCeilingState(ctx.data).level, 'warn', 'warn level');
    let r: any;
    await app.act(async () => { r = ctx.updateSettings({ logo: 'x'.repeat(500000) }); });
    eq(r, true, 'warn logo saved after confirm');
    eq((savedData().settings.logo || '').length, 500000, 'warn logo saved literally');
    eq(confirms.filter(c => c.includes('تنبيه حجم')).length, 1, 'warn text growth confirmed once');
    await app.unmount();
  }
}

console.log(`e1030-final-verifier-3-11${only ? '-' + only : ''}: ${n} checks PASS`);
process.exit(0);
