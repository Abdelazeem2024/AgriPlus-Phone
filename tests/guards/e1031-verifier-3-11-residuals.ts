/** E1031: بقايا المحقق العدائي على بندي 3 و11 بعد e1030
 * (قاعدة اليقين أو التأكد، 2026-12-30) — تشغيل فعلي بالأرقام:
 * 3أ استلام قديم تالف طبقته مفقودة فوق فائض: الشفاء من سجله بتأكيد
 * مسمّى أو رفض مسمّى، لا نجاح صامت ناقص ولا «اتباعت» كاذبة.
 * 3ب مرتجع عميل مرتبط فوق فائض: تعديل/حذف/إلغاء صادق يحفظ أرقام
 * الفائض. 3ج تعديل رصيد صريح: تأكيد القص يسمّي المعروف المقصوص
 * بقيمته والمجهول معًا، والإلغاء لا يحفظ.
 * 11 حقول متخطاة (inviteCode/تجزئة استرجاع/*Id/costSlices) لا تكبر
 * 500 ألف في الوضع الآمن من المتجر ولا من saveData مباشرة، التدقيق
 * محدوّد بالتدوير مع عدّاد قص صريح، والتقدير ببايتات UTF-8.
 * تشغيل قسم واحد: tsx e1031... 3|11 (للضبط السلبي). */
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

// ── 3: تالف قديم + مرتجع فوق فائض + قص رصيد صريح ──
if (run('3')) {
  const st: any = await import('../../src/db/storage');
  const baseShop = (over: any = {}) => makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 0, createdAt: now }],
    openingStockDocs: [{ id: 'o1', status: 'approved', date: '2026-01-01', approvedValue: 600,
      lines: [{ productId: 'p1', quantity: 10, unitCost: 60, layerId: 'l1' }] }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'o1', date: '2026-01-01' }],
    representatives: [{ id: 'r1', name: 'مندوب', openingBalance: 0, createdAt: now }],
    customerSettlements: [], auditLogs: [], ...over
  });
  async function seed(shop: any) {
    setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
    hookDialogs();
    const res = await st.importFromJSON(JSON.stringify(shop), { acknowledgeMissing: true, acknowledgeLocks: true });
    eq(res.success, true, 'seed import: ' + res.message);
    return renderApp();
  }
  // حالة العيب القديم بالحرف: رصيد 3 وطبقات فائض 10×60 وسجل استلام 3×80 بلا طبقة له
  const damagedShop = () => {
    const shop = baseShop();
    shop.products[0].currentStock = 3;
    shop.stockReceipts = [{ id: 'rc-damaged', representativeId: 'r1', representativeName: 'مندوب',
      date: '2026-12-01', items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 3, unitCost: 80 }],
      totalValue: 240, paidAmount: 0, notes: '', createdAt: now }];
    return shop;
  };
  const receiptPayload = (q: number, c: number) => ({
    representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'كالسيوم', quantity: q, unitCost: c }], paidAmount: 0, notes: ''
  });

  { // 3أ-1: تعديل تكلفة 80←90 يشفي الهوية: قيمة 870 لا 600، بتأكيد مسمّى
    const app = await seed(damagedShop());
    let d = savedData();
    eq(stockOf(d), 3, '3a seed stock 3'); eq(layerQty(d), 10, '3a seed layers 10');
    eq(layerValue(d), 600, '3a seed value 600');
    confirms.length = 0;
    let r: any;
    await app.act(async () => { r = app.ctx().updateStockReceipt('rc-damaged', receiptPayload(3, 90)); });
    eq(r, true, '3a cost edit saved: ' + JSON.stringify(alerts));
    ok(confirms.some(c => c.includes('طبقة الاستلام') && c.includes('مفقودة') && c.includes('3')),
      '3a heal confirmed by name with qty: ' + JSON.stringify(confirms).slice(0, 400));
    d = savedData();
    eq(stockOf(d), 3, '3a stock 3 after cost edit');
    eq(layerQty(d), 13, '3a layers 13 after cost edit (10 surplus + 3 healed)');
    eq(layerValue(d), 870, '3a value 870 after cost edit (600+270, not silent 600)');
    const own = d.inventoryLayers.filter((l: any) => l.receiptId === 'rc-damaged');
    eq(own.length, 1, '3a one healed receipt layer');
    eq(own[0].quantity, 3, '3a healed layer qty 3'); eq(own[0].unitCost, 90, '3a healed layer cost 90');
    ok((d.auditLogs || []).some((a: any) => String(a.details || '').includes('طبقة الاستلام')),
      '3a heal named in audit');
    // تصدير/استيراد وإعادة فتح: نفس الأرقام
    const parts = await st.exportBackupFileParts('plain-json');
    const res = await st.importFromJSON(parts.join(''), { acknowledgeMissing: true, acknowledgeLocks: true });
    eq(res.success, true, '3a round-trip: ' + res.message);
    d = savedData();
    eq(layerQty(d), 13, '3a layers 13 after round-trip');
    eq(layerValue(d), 870, '3a value 870 after round-trip');
    await app.unmount();
    const app2 = await renderApp();
    eq(layerValue(savedData()), 870, '3a value 870 after reopen');
    await app2.unmount();
  }
  { // 3أ-2: إلغاء تأكيد الشفاء = لا حفظ إطلاقًا
    const app = await seed(damagedShop());
    confirmAnswer = false;
    let r: any;
    await app.act(async () => { r = app.ctx().updateStockReceipt('rc-damaged', receiptPayload(3, 90)); });
    eq(r, false, '3a cancelled heal refused');
    confirmAnswer = true;
    const d = savedData();
    eq(stockOf(d), 3, '3a cancel stock 3 unchanged');
    eq(layerQty(d), 10, '3a cancel layers 10 unchanged');
    eq(layerValue(d), 600, '3a cancel value 600 unchanged');
    eq(d.stockReceipts[0].items[0].unitCost, 80, '3a cancel receipt cost 80 unchanged');
    await app.unmount();
  }
  { // 3أ-3: تعديل كمية 3←5 يشفي: قيمة 1000 لا 760
    const app = await seed(damagedShop());
    let r: any;
    await app.act(async () => { r = app.ctx().updateStockReceipt('rc-damaged', receiptPayload(5, 80)); });
    eq(r, true, '3a qty edit saved: ' + JSON.stringify(alerts));
    const d = savedData();
    eq(stockOf(d), 5, '3a stock 5 after qty edit');
    eq(layerQty(d), 15, '3a layers 15 after qty edit (10+5)');
    eq(layerValue(d), 1000, '3a value 1000 after qty edit (600+400, not 760)');
    await app.unmount();
  }
  { // 3أ-4: حذف التالف لا يُرفض «اتباعت» كاذبًا: يرجع رصيد 0 وطبقات 10 وقيمة 600
    const app = await seed(damagedShop());
    alerts.length = 0; confirms.length = 0;
    let r: any;
    await app.act(async () => { r = app.ctx().deleteStockReceipt('rc-damaged'); });
    eq(r, true, '3a damaged delete saved (not falsely sold): ' + JSON.stringify(alerts));
    ok(!alerts.some(a => a.includes('اتباعت')), '3a delete no false sold claim');
    ok(confirms.some(c => c.includes('طبقة الاستلام') && c.includes('مفقودة')),
      '3a delete heal confirmed by name');
    const d = savedData();
    eq(stockOf(d), 0, '3a stock 0 after delete');
    eq(layerQty(d), 10, '3a layers 10 after delete');
    eq(layerValue(d), 600, '3a value 600 after delete');
    eq(d.stockReceipts.length, 0, '3a receipt gone');
    await app.unmount();
  }
  { // 3أ-5: مستهلك فعلًا بشرائح فوق فائض: الحذف رفض «اتباعت» صادق، والتكلفة تتعدل
    const app = await seed(baseShop());
    const ctx: any = app.ctx();
    let rid: string;
    {
      let r: any;
      await app.act(async () => {
        r = ctx.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-30',
          items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 3, unitCost: 70 }], paidAmount: 0, notes: '' });
      });
      eq(r, true, '3a5 receipt saved');
      rid = savedData().stockReceipts[0].id;
    }
    let sold: any;
    await app.act(async () => {
      sold = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 12, unitPrice: 100, total: 1200 }],
        subtotal: 1200, discount: 0, total: 1200 }, 0, { requestId: 'e1031-sale12' });
    });
    eq(sold, true, '3a5 sale 12 saved');
    alerts.length = 0;
    let r: any;
    await app.act(async () => { r = ctx.deleteStockReceipt(rid); });
    eq(r, false, '3a5 consumed receipt delete refused');
    ok(alerts.some(a => a.includes('اتباعت')), '3a5 refusal truthfully names sold: ' + JSON.stringify(alerts));
    eq(savedData().stockReceipts.length, 1, '3a5 receipt kept');
    await app.unmount();
  }

  // 3ب: بيع 2 من فائض 10×60 ثم مرتجع مرتبط 1 — تعديل/حذف/إلغاء
  async function seedSurplusReturn() {
    const app = await seed(baseShop());
    const ctx: any = app.ctx();
    let sold: any;
    await app.act(async () => {
      sold = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 2, unitPrice: 100, total: 200 }],
        subtotal: 200, discount: 0, total: 200 }, 0, { requestId: 'e1031-surplus-sale-' + Math.random() });
    });
    eq(sold, true, '3b surplus sale 2 saved');
    let d = savedData();
    eq(stockOf(d), -2, '3b stock -2 after sale'); eq(layerQty(d), 8, '3b layers 8 after sale');
    const invId = d.invoices[0].id;
    let returned: any;
    await app.act(async () => {
      returned = ctx.addReturn({ customerId: 'c1', customerName: 'عميل', invoiceId: invId, date: '2026-12-30',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100 }],
        total: 100, refundAmount: 0, notes: '' }, { requestId: 'e1031-ret-' + Math.random() });
    });
    eq(returned, true, '3b linked return 1 saved: ' + JSON.stringify(alerts));
    d = savedData();
    eq(stockOf(d), -1, '3b stock -1 after return');
    eq(layerQty(d), 9, '3b layers 9 after return');
    eq(layerValue(d), 540, '3b value 540 after return');
    return { app, invId, retId: d.returns[0].id };
  }
  const returnPayload = (invId: string, q: number) => ({
    customerId: 'c1', customerName: 'عميل', invoiceId: invId, date: '2026-12-30',
    items: [{ productId: 'p1', productName: 'كالسيوم', quantity: q, unitPrice: 100, total: q * 100 }],
    total: q * 100, refundAmount: 0, notes: ''
  });
  { // تعديل المرتجع 1←2: رصيد 0 وطبقات 10 وقيمة 600
    const { app, invId, retId } = await seedSurplusReturn();
    alerts.length = 0;
    let r: any;
    await app.act(async () => { r = app.ctx().updateReturn(retId, returnPayload(invId, 2)); });
    eq(r, true, '3b return edit 1->2 saved (not falsely sold): ' + JSON.stringify(alerts));
    const d = savedData();
    eq(stockOf(d), 0, '3b stock 0 after return edit to 2');
    eq(layerQty(d), 10, '3b layers 10 after return edit to 2');
    eq(layerValue(d), 600, '3b value 600 after return edit to 2');
    eq(d.returns[0].items[0].quantity, 2, '3b return qty 2 saved');
    await app.unmount();
  }
  { // تعديل بنفس الكمية 1: نفس الأرقام بلا حبس
    const { app, invId, retId } = await seedSurplusReturn();
    let r: any;
    await app.act(async () => { r = app.ctx().updateReturn(retId, returnPayload(invId, 1)); });
    eq(r, true, '3b return edit same qty saved: ' + JSON.stringify(alerts));
    const d = savedData();
    eq(stockOf(d), -1, '3b stock -1 after same-qty edit');
    eq(layerQty(d), 9, '3b layers 9 after same-qty edit');
    eq(layerValue(d), 540, '3b value 540 after same-qty edit');
    await app.unmount();
  }
  { // حذف المرتجع: يرجع لما قبل المرتجع رصيد -2 وطبقات 8 وقيمة 480
    const { app, retId } = await seedSurplusReturn();
    alerts.length = 0;
    let r: any;
    await app.act(async () => { r = app.ctx().deleteReturn(retId); });
    eq(r, true, '3b return delete saved (not falsely sold): ' + JSON.stringify(alerts));
    const d = savedData();
    eq(stockOf(d), -2, '3b stock -2 after return delete');
    eq(layerQty(d), 8, '3b layers 8 after return delete');
    eq(layerValue(d), 480, '3b value 480 after return delete');
    eq(d.returns.length, 0, '3b return gone');
    await app.unmount();
  }
  { // إلغاء المرتجع فوق الفائض: نفس أرقام السحب، والسجل موسوم
    const { app, retId } = await seedSurplusReturn();
    let r: any;
    await app.act(async () => { r = app.ctx().cancelReturn(retId, 'تصحيح'); });
    eq(r, true, '3b return cancel saved: ' + JSON.stringify(alerts));
    const d = savedData();
    eq(stockOf(d), -2, '3b stock -2 after cancel');
    eq(layerQty(d), 8, '3b layers 8 after cancel');
    eq(layerValue(d), 480, '3b value 480 after cancel');
    ok(!!d.returns[0].cancelledAt, '3b cancelled record kept marked');
    await app.unmount();
  }
  { // مرتجع اتباع فعلًا بعدها: التعديل/الحذف رفض صادق بلا تغيير
    const app = await seed(baseShop({ products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 10, createdAt: now }] }));
    const ctx: any = app.ctx();
    let sold: any;
    await app.act(async () => {
      sold = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 2, unitPrice: 100, total: 200 }],
        subtotal: 200, discount: 0, total: 200 }, 0, { requestId: 'e1031-normal-sale' });
    });
    eq(sold, true, '3b-normal sale saved');
    const invId = savedData().invoices[0].id;
    let returned: any;
    await app.act(async () => {
      returned = ctx.addReturn({ customerId: 'c1', customerName: 'عميل', invoiceId: invId, date: '2026-12-30',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100 }],
        total: 100, refundAmount: 0, notes: '' }, { requestId: 'e1031-normal-ret' });
    });
    eq(returned, true, '3b-normal return saved');
    const retId = savedData().returns[0].id;
    // بيع كل الرف بعد المرتجع (رصيد 9) — طبقة المرتجع اتستهلكت فعلًا
    await app.act(async () => {
      sold = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 9, unitPrice: 100, total: 900 }],
        subtotal: 900, discount: 0, total: 900 }, 0, { requestId: 'e1031-normal-sale2' });
    });
    eq(sold, true, '3b-normal sell-all saved');
    eq(stockOf(savedData()), 0, '3b-normal stock 0');
    alerts.length = 0;
    let r: any;
    await app.act(async () => { r = ctx.deleteReturn(retId); });
    eq(r, false, '3b-normal truly-sold return delete refused');
    ok(alerts.some(a => a.includes('اتباع')), '3b-normal refusal names sold truthfully: ' + JSON.stringify(alerts));
    eq(savedData().returns.length, 1, '3b-normal return kept');
    await app.unmount();
  }

  { // 3ج: رصيد صريح 0←2 فوق فائض 7×45 — التأكيد يسمّي المعروف 5×45=225 والمجهول 2
    const shop = baseShop({
      openingStockDocs: [{ id: 'o1', status: 'approved', date: '2026-01-01', approvedValue: 315,
        lines: [{ productId: 'p1', quantity: 7, unitCost: 45, layerId: 'l1' }] }],
      inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 7, unitCost: 45, receiptId: 'o1', date: '2026-01-01' }]
    });
    const app = await seed(shop);
    confirms.length = 0;
    let r: any;
    await app.act(async () => { r = app.ctx().updateProduct('p1', { currentStock: 2 }); });
    eq(r, true, '3c explicit balance edit saved after confirm');
    ok(confirms.some(c => c.includes('225') && c.includes('5')),
      '3c confirmation names known trimmed 5 value 225: ' + JSON.stringify(confirms).slice(0, 500));
    ok(confirms.some(c => c.includes('غير معروفة') && c.includes('2')),
      '3c confirmation names unknown trimmed 2: ' + JSON.stringify(confirms).slice(0, 500));
    let d = savedData();
    eq(stockOf(d), 2, '3c stock 2');
    eq(layerQty(d), 2, '3c layers 2');
    eq(layerValue(d), 90, '3c value 90 (2x45)');
    await app.unmount();
    // إلغاء التأكيد: الفائض يفضل كاملًا
    const app2 = await seed(shop);
    confirmAnswer = false;
    await app2.act(async () => { r = app2.ctx().updateProduct('p1', { currentStock: 2 }); });
    eq(r, false, '3c cancelled trim refused');
    confirmAnswer = true;
    d = savedData();
    eq(stockOf(d), 0, '3c cancel stock 0 unchanged');
    eq(layerQty(d), 7, '3c cancel layers 7 preserved');
    eq(layerValue(d), 315, '3c cancel value 315 preserved');
    await app2.unmount();
  }
}

// ── 11: حقول متخطاة + تدوير تدقيق + UTF-8 ──
if (run('11')) {
  const st: any = await import('../../src/db/storage');
  // UTF-8: عربي 5000 حرف = 10000 بايت، وإيموجي 1000 = 4000 بايت
  const small: any = { settings: { name: 'محل', logo: '' }, auditLogs: [] };
  const arabic: any = { settings: { name: 'محل', logo: 'ع'.repeat(5000) }, auditLogs: [] };
  eq(st.estimateDataBytes(arabic) - st.estimateDataBytes(small), 10000,
    'UTF8 estimate delta Arabic 5000 = 10000 bytes');
  eq(st.measureDataGrowth(small, arabic).stringDelta, 10000, 'UTF8 growth stringDelta 10000');
  eq(st.measureDataGrowth(small, arabic).byteDelta, 10000, 'UTF8 growth byteDelta 10000');
  const emoji: any = { settings: { name: 'محل', logo: '😀'.repeat(1000) }, auditLogs: [] };
  eq(st.estimateDataBytes(emoji) - st.estimateDataBytes(small), 4000,
    'UTF8 estimate delta emoji 1000 = 4000 bytes');
  // عربي كثيف يعبر السقف ببايتاته لا بحروفه: أرضية 550 ألف تسوية + شعار عربي 10 ملايين حرف
  const floorShop: any = { customerSettlements: Array.from({ length: 550000 }, () => ({})),
    settings: { name: 'محل', logo: '' }, auditLogs: [] };
  const arabicBig: any = { ...floorShop, settings: { name: 'محل', logo: 'ع'.repeat(10000000) } };
  eq(st.estimateDataBytes(arabicBig) - st.estimateDataBytes(floorShop), 20000000,
    'UTF8 Arabic 10M chars over floor = 20M bytes');
  eq(st.getDataCeilingState(arabicBig).level, 'safe', 'Arabic bytes cross safe ceiling');

  // قياس نمو الحقول المتخطاة: 500 ألف في أيٍّ منها نمو مسمّى
  const invWith = (patch: any) => ({ invoices: [{ id: 'i1', customerId: 'c1', items: [{ productId: 'p1', quantity: 1, ...patch }] }] });
  const skippedCases: Array<[string, any, any]> = [
    ['inviteCode', { settings: { inviteCode: '' } }, { settings: { inviteCode: 'x'.repeat(500000) } }],
    ['profitRecoveryHash', { settings: { profitRecoveryHash: '' } }, { settings: { profitRecoveryHash: 'x'.repeat(500000) } }],
    ['customerId *Id', invWith({}), { invoices: [{ id: 'i1', customerId: 'x'.repeat(500000), items: [] }] }],
    ['costSlices string', invWith({ costSlices: [{ quantity: 1, unitCost: 60, note: '' }] }),
      invWith({ costSlices: [{ quantity: 1, unitCost: 60, note: 'x'.repeat(500000) }] })],
    ['costSlices many', invWith({ costSlices: [] }),
      invWith({ costSlices: Array.from({ length: 100000 }, () => ({ quantity: 1, unitCost: 60 })) })],
    ['audit details 500k', { auditLogs: [] }, { auditLogs: [{ id: 'a1', details: 'x'.repeat(500000) }] }],
    ['licenseCode 500k', { license: { licenseCode: '' } }, { license: { licenseCode: 'x'.repeat(500000) } }],
    ['trialStart 500k', { trialStart: '' }, { trialStart: 'x'.repeat(500000) }],
    ['movements many', { stockMovements: [] },
      { stockMovements: Array.from({ length: 100000 }, (_, i) => ({ id: 'm' + i, productId: 'p1', quantity: 1, notes: 'حركة' })) }],
    ['layers many', { inventoryLayers: [] },
      { inventoryLayers: Array.from({ length: 100000 }, (_, i) => ({ id: 'l' + i, productId: 'p1', quantity: 1, unitCost: 60 })) }],
    ['layer note 500k', { inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 1, unitCost: 60, note: '' }] },
      { inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 1, unitCost: 60, note: 'x'.repeat(500000) }] }]
  ];
  for (const [label, before, after] of skippedCases) {
    const g = st.measureDataGrowth(before, after);
    eq(g.grows, true, label + ' 500k is growth');
    ok((g.skippedDelta || 0) > 400000 || g.stringDelta > 400000,
      label + ' skipped delta named large: ' + JSON.stringify(g));
  }
  // قيم نظامية صغيرة مشروعة لا تُحسب نموًا
  eq(st.measureDataGrowth({ settings: { inviteCode: '' } },
    { settings: { inviteCode: 'AGP-INVITE-123456' } }).grows, false, 'short inviteCode not growth');
  eq(st.measureDataGrowth({ settings: { profitRecoveryHash: '' } },
    { settings: { profitRecoveryHash: 'h'.repeat(200) } }).grows, false, 'recovery hash 200 not growth');
  eq(st.measureDataGrowth(
    { invoices: [{ id: 'i1', items: [{ productId: 'p1', quantity: 1, costSlices: [{ quantity: 1, unitCost: 60 }] }] }] },
    { invoices: [{ id: 'i1', items: [{ productId: 'p1', quantity: 1, costSlices: [{ quantity: 1, unitCost: 65 }] }] }] }).grows,
    false, 'normal costSlice correction not growth');

  async function ceilingShop(docs: number, extra: any = {}) {
    const data = makeData({
      customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
      products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 100, createdAt: now }],
      inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 100, unitCost: 60, date: '2026-01-01' }],
      invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-29', notes: '',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
        subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, createdAt: now }],
      expenses: [{ id: 'e1', category: 'نقل', amount: 10, date: '2026-12-29', note: '', createdAt: now }],
      customerSettlements: [],
      openingStockDocs: Array.from({ length: docs }, () => ({})), auditLogs: [], ...extra
    });
    setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(data) } });
    eq(st.saveData(data, { allowEmpty: true, allowStaleWrite: true }), true, 'seed ceiling shop');
    hookDialogs();
    return renderApp();
  }
  {
    // وضع آمن فعلي: كل حقل متخطى 500 ألف يترفض من المتجر بلا تغيير
    const app = await ceilingShop(230000);
    const ctx: any = app.ctx();
    eq(st.getDataCeilingState(ctx.data).level, 'safe', 'safe level');
    const est0 = st.estimateDataBytes(savedData());
    const attempts: Array<[string, () => any, () => boolean]> = [
      ['inviteCode 500k', () => ctx.updateSettings({ inviteCode: 'x'.repeat(500000) }),
        () => !(savedData().settings.inviteCode || '')],
      ['profitRecoveryHash 500k', () => ctx.updateSettings({ profitRecoveryHash: 'x'.repeat(500000) }),
        () => !(savedData().settings.profitRecoveryHash || '')],
      ['settings machineId 500k', () => ctx.updateSettings({ machineId: 'x'.repeat(500000) }),
        () => !(savedData().settings.machineId || '')],
      ['layer note via settings-like write', () => ctx.updateSettings({ lastMobileBackupPasswordHash: 'x'.repeat(500000) }),
        () => !(savedData().settings.lastMobileBackupPasswordHash || '')]
    ];
    for (const [label, attempt, unchanged] of attempts) {
      alerts.length = 0;
      let r: any;
      await app.act(async () => { r = attempt(); });
      eq(r, false, label + ' blocked in safe mode');
      ok(alerts.some(a => a.includes('وضع آمن') && a.includes('أرشفة')),
        label + ' block names archiving: ' + JSON.stringify(alerts).slice(0, 300));
      ok(unchanged(), label + ' unchanged after block');
    }
    eq(st.estimateDataBytes(savedData()), est0, 'estimate unchanged after blocked skipped writes');
    // saveData مباشرة بنفس الحقول: البوابة في التخزين نفسها
    const direct = savedData();
    direct.settings = { ...direct.settings, inviteCode: 'y'.repeat(500000) };
    eq(st.saveData(direct), false, 'direct saveData inviteCode 500k blocked in safe mode');
    ok(!(savedData().settings.inviteCode || ''), 'direct inviteCode unchanged');
    const direct2 = savedData();
    direct2.invoices = direct2.invoices.map((i: any) => ({ ...i, customerId: 'y'.repeat(500000) }));
    eq(st.saveData(direct2), false, 'direct saveData *Id 500k blocked in safe mode');
    eq(savedData().invoices[0].customerId, 'c1', 'direct *Id unchanged');
    const direct3 = savedData();
    direct3.invoices = direct3.invoices.map((i: any) => ({ ...i, items: i.items.map((it: any) => ({
      ...it, costSlices: [{ quantity: 1, unitCost: 60, note: 'y'.repeat(500000) }] })) }));
    eq(st.saveData(direct3), false, 'direct saveData costSlices 500k blocked in safe mode');
    ok(!JSON.stringify(savedData().invoices[0].items).includes('y'.repeat(1000)),
      'direct costSlices unchanged');
    // عبر المتجر: تعديل فاتورة بشرائح مصنوعة لا يحفظ النص الضخم (إعادة تسعير/بوابة)
    let rs: any;
    await app.act(async () => {
      rs = ctx.updateInvoice('inv1', {
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100,
          costSlices: [{ quantity: 1, unitCost: 60, note: 'x'.repeat(500000) }] }],
        subtotal: 100, discount: 0, total: 100 });
    });
    ok(!JSON.stringify(savedData().invoices[0].items).includes('x'.repeat(1000)),
      'store costSlices 500k not saved (result ' + rs + ')');
    // قيم صغيرة مشروعة تعدّي في الوضع الآمن
    let r: any;
    await app.act(async () => { r = ctx.updateSettings({ inviteCode: 'AGP-INVITE-123456' }); });
    eq(r, true, 'short inviteCode allowed in safe mode: ' + JSON.stringify(alerts));
    eq(savedData().settings.inviteCode, 'AGP-INVITE-123456', 'short inviteCode saved');
    await app.act(async () => { r = ctx.updateSettings({ profitRecoveryHash: 'h'.repeat(200) }); });
    eq(r, true, 'recovery hash 200 allowed in safe mode');
    await app.unmount();
  }
  {
    // تدقيق محدوّد: عند السقف والأرشيف مليان، 30 تصحيحًا لا يكبّر المجموع
    const auditSeed = Array.from({ length: st.AUDIT_LOG_CAP }, (_, i) => ({
      id: 'a' + i, action: 'update', entity: 'expense', entityId: 'e1',
      details: 'تصحيح قديم ' + i, timestamp: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString()
    }));
    const app = await ceilingShop(620000, { auditLogs: auditSeed });
    const archiveSeed = Array.from({ length: st.AUDIT_ARCHIVE_CAP }, (_, i) => ({
      id: 'arch' + i, action: 'update', entity: 'expense', entityId: 'e1',
      details: 'أرشيف ' + i, timestamp: new Date(Date.UTC(2025, 0, 1) + i * 1000).toISOString()
    }));
    (globalThis as any).localStorage.setItem(st.AUDIT_ARCHIVE_KEY,
      JSON.stringify({ entries: archiveSeed, droppedCount: 0, droppedThrough: null, lastDroppedAt: null }));
    const ctx: any = app.ctx();
    eq(st.getDataCeilingState(ctx.data).level, 'safe', 'audit safe level');
    const est0 = st.estimateDataBytes(savedData());
    for (let i = 0; i < 30; i++) {
      let r: any;
      await app.act(async () => {
        r = ctx.updateExpense('e1', { category: 'نقل', amount: 10 + (i % 2), date: '2026-12-29', note: '', requestId: 'e1031-correction-' + i });
      });
      eq(r, true, 'correction ' + i + ' allowed in safe mode');
    }
    const d = savedData();
    eq(d.auditLogs.length, st.AUDIT_LOG_CAP, 'audit main bounded at cap after 30 corrections');
    const arch = st.readAuditArchiveState();
    eq(arch.entries.length, st.AUDIT_ARCHIVE_CAP, 'audit archive bounded at cap');
    ok(arch.droppedCount >= 30, 'audit dropped counted explicitly: ' + arch.droppedCount);
    // E1037: التدقيق/الأرشيف محدوّدان بالسقف، وكل تصحيح بيضيف سطر
    // سجل منع تكرار واحد بس (محدوّد بسقف المتجر) — النمو لكل تصحيح
    // سطر صغير معروف، مش نمو بيانات مفتوح.
    ok((d.requestLedger || []).length <= 31,
      'ledger at most one entry per correction: ' + (d.requestLedger || []).length);
    ok(st.estimateDataBytes(d) - est0 < 6000,
      'estimate bounded after 30 corrections: delta ' + (st.estimateDataBytes(d) - est0));
    // كتابة مباشرة بسجل تدقيق ضخم العدد تُدوَّر لا تُحفظ كاملة
    const direct = savedData();
    direct.auditLogs = Array.from({ length: st.AUDIT_LOG_CAP + 5000 }, (_, i) => ({
      id: 'bulk' + i, action: 'update', entity: 'expense', entityId: 'e1',
      details: 'bulk ' + i, timestamp: new Date(Date.UTC(2026, 6, 1) + i * 1000).toISOString()
    }));
    eq(st.saveData(direct), true, 'direct bulk audit write rotated, not refused');
    eq(savedData().auditLogs.length, st.AUDIT_LOG_CAP, 'bulk audit bounded at cap on disk');
    eq(st.readAuditArchiveState().entries.length, st.AUDIT_ARCHIVE_CAP, 'bulk archive bounded');
    await app.unmount();
  }
}

console.log(`e1031-verifier-3-11-residuals${only ? '-' + only : ''}: ${n} checks PASS`);
process.exit(0);
