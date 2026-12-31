/** E1029: عيوب المحقق العدائي المستقل على بنود 3+11+12+15+17
 * (قاعدة اليقين أو التأكد، 2026-12-30) — تشغيل فعلي بالأرقام:
 * 3 فائض الطبقات ينجو من تعديل/حذف البيع، 11 تقدير الحجم يرى كل
 * الأقسام والوضع الآمن يقفل النمو من أي باب، 12 نسخة الأمان وما قبل
 * التحديث على أجزاء حقيقية، 15 النسخ اليومي ذري ويعيد نفسه عند تغيّر
 * كلمة الأرباح، 17 صفر الجرد المكتوب يؤكَّد كالمجهول.
 * تشغيل قسم واحد: tsx e1029... 3|11|12|15|17 (للضبط السلبي). */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY, forceNativeForTest } from './lib/harness';
import { localDay } from './lib/localDay';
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

// ── 3: فائض 10×60 فوق رصيد 0 — بيع وتعديل سعر وكمية وحذف ──
if (run('3')) {
  const shop = makeData({
    customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }],
    products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 0, createdAt: now }],
    openingStockDocs: [{ id: 'o1', status: 'approved', date: '2026-01-01', approvedValue: 600,
      lines: [{ productId: 'p1', quantity: 10, unitCost: 60, layerId: 'l1' }] }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'o1', date: '2026-01-01' }],
    representatives: [{ id: 'r1', name: 'مندوب', openingBalance: 0, createdAt: now }],
    auditLogs: []
  });
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
  hookDialogs();
  const app = await renderApp();
  const ctx: any = app.ctx();
  const item = (q: number, price: number) => [{ productId: 'p1', productName: 'كالسيوم', quantity: q, unitPrice: price, total: q * price }];
  let sold: any;
  await app.act(async () => {
    sold = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
      items: item(1, 100), subtotal: 100, discount: 0, total: 100 }, 0, { requestId: 'e1029-surplus' });
  });
  eq(sold, true, 'surplus sale saved');
  let d = savedData();
  eq(d.products[0].currentStock, -1, 'stock -1 after sale');
  eq(layerQty(d), 9, 'layers 9 after sale');
  const invId = d.invoices[0].id;
  // تعديل سعر فقط: الطبقات لا تُمسح
  let edited: any;
  await app.act(async () => {
    edited = ctx.updateInvoice(invId, { items: item(1, 110), subtotal: 110, discount: 0, total: 110 });
  });
  eq(edited, true, 'price-only edit saved');
  d = savedData();
  eq(d.products[0].currentStock, -1, 'stock -1 after price edit');
  eq(layerQty(d), 9, 'layers 9 after price edit (not erased)');
  eq(d.invoices[0].items[0].costAtSale, 60, 'cost 60 after price edit');
  // تعديل كمية 1←3: طبقات 7 لا 0
  await app.act(async () => {
    edited = ctx.updateInvoice(invId, { items: item(3, 110), subtotal: 330, discount: 0, total: 330 });
  });
  eq(edited, true, 'qty edit saved');
  d = savedData();
  eq(d.products[0].currentStock, -3, 'stock -3 after qty edit');
  eq(layerQty(d), 7, 'layers 7 after qty edit (not erased)');
  // تصدير/استيراد في الحالة دي: نفس الأرقام
  const st: any = await import('../../src/db/storage');
  const parts = await st.exportBackupFileParts('plain-json');
  const res = await st.importFromJSON(parts.join(''), { acknowledgeMissing: true, acknowledgeLocks: true });
  eq(res.success, true, 'export/import round-trip: ' + res.message);
  d = savedData();
  eq(d.products[0].currentStock, -3, 'stock -3 after round-trip');
  eq(layerQty(d), 7, 'layers 7 after round-trip');
  await app.act(async () => { ctx.refresh(); });
  // حذف الفاتورة: الفائض يرجع كاملًا 10 لا 0
  let deleted: any;
  await app.act(async () => { deleted = ctx.deleteInvoice(invId); });
  eq(deleted, true, 'invoice deleted');
  d = savedData();
  eq(d.products[0].currentStock, 0, 'stock 0 after delete');
  eq(layerQty(d), 10, 'layers 10 after delete (540 not erased)');
  eq(d.inventoryLayers.reduce((a: number, l: any) => a + l.quantity * l.unitCost, 0), 600, 'layer value 600 after delete');
  // بيع فائض ثم مرتجعه: يرجع 10 كاملة لا 9
  await app.act(async () => {
    sold = ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-30',
      items: item(1, 100), subtotal: 100, discount: 0, total: 100 }, 100, { requestId: 'e1029-surplus-2' });
  });
  eq(sold, true, 'second surplus sale saved');
  const inv2 = savedData().invoices[0].id;
  let returned: any;
  await app.act(async () => {
    returned = ctx.addReturn({ customerId: 'c1', customerName: 'عميل', invoiceId: inv2, date: '2026-12-30',
      items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100 }],
      total: 100, refundAmount: 100, notes: '' }, { requestId: 'e1029-ret' });
  });
  eq(returned, true, 'surplus return saved');
  d = savedData();
  eq(d.products[0].currentStock, 0, 'stock 0 after surplus return');
  eq(layerQty(d), 10, 'layers 10 after surplus return (not trimmed to 9)');
  // استلام فوق الفائض لا يبتلعه: رصيد 0+2=2 وطبقات 10+2=12
  let receipt: any;
  await app.act(async () => {
    receipt = ctx.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-30',
      items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 2, unitCost: 70 }], paidAmount: 0, notes: '' });
  });
  eq(receipt, true, 'receipt over surplus saved');
  d = savedData();
  eq(d.products[0].currentStock, 2, 'stock 2 after receipt');
  eq(layerQty(d), 12, 'layers 12 after receipt (surplus preserved)');
  await app.unmount();
}

// ── 11: تقدير الحجم + نمو الوضع الآمن من كل باب ──
if (run('11')) {
  const st: any = await import('../../src/db/storage');
  const line = () => ({ productId: 'p1', productName: 'صنف بضاعة أول مدة', quantity: 5, unitCost: 60,
    supplierCompany: 'شركة موردة', representativeName: 'مندوب الشركة', batchNumber: 'B-12345', notes: 'ملاحظة سطر' });
  const big: any = makeData({
    settings: { name: 'محل', logo: 'x'.repeat(30 * 1024 * 1024), profitPassword: '' },
    openingStockDocs: Array.from({ length: 1000 }, (_, i) => ({ id: 'o' + i, status: 'approved', date: '2026-01-01',
      lines: Array.from({ length: 100 }, line) })),
    stockReceipts: Array.from({ length: 1000 }, (_, i) => ({ id: 'r' + i, date: '2026-01-01',
      items: Array.from({ length: 100 }, line) }))
  });
  const actual = JSON.stringify(big).length;
  const est = st.estimateDataBytes(big);
  ok(actual > 50 * 1024 * 1024, 'fixture actual JSON >50MB: ' + actual);
  ok(est > 40 * 1024 * 1024, `estimator sees logo+lines (actual ${actual}, est ${est})`);
  ok(st.getDataCeilingState(big).level !== 'ok', 'ceiling not ok for 59MB-class data: ' + st.getDataCeilingState(big).level);

  async function ceilingShop(settlements: number) {
    const data = makeData({
      customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }],
      products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 100, createdAt: now }],
      inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 100, unitCost: 60, date: '2026-01-01' }],
      invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-29',
        items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
        subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, createdAt: now }],
      expenses: [{ id: 'e1', category: 'نقل', amount: 10, date: '2026-12-29', note: '', createdAt: now }],
      customerSettlements: Array.from({ length: settlements }, () => ({})),
      auditLogs: []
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
    let r: any;
    await app.act(async () => { r = ctx.addExpense({ category: 'نقل', amount: 50, date: '2026-12-30', note: 'جديد' }); });
    eq(r, false, 'expense blocked in safe mode');
    ok(alerts.some(a => a.includes('وضع آمن') && a.includes('أرشفة')), 'expense block names archiving: ' + JSON.stringify(alerts));
    eq((savedData().expenses || []).length, 1, 'expense not saved in safe mode');
    alerts.length = 0;
    await app.act(async () => { r = ctx.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 10, date: '2026-12-30', notes: '' }); });
    eq(r, false, 'collection blocked in safe mode');
    eq((savedData().collections || []).length, 0, 'collection not saved in safe mode');
    alerts.length = 0;
    await app.act(async () => {
      r = ctx.updateInvoice('inv1', { items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 50, unitPrice: 100, total: 5000 }],
        subtotal: 5000, discount: 0, total: 5000 });
    });
    eq(r, false, 'invoice qty edit 1->50 blocked in safe mode');
    eq(savedData().invoices[0].items[0].quantity, 1, 'invoice qty unchanged in safe mode');
    eq(savedData().products[0].currentStock, 100, 'stock unchanged in safe mode');
    ok(alerts.some(a => a.includes('أرشفة')), 'qty edit block names archiving: ' + JSON.stringify(alerts));
    // تصحيح بلا نمو (سعر فقط) وحذف وتصدير شغالين
    alerts.length = 0; confirms.length = 0;
    await app.act(async () => {
      r = ctx.updateInvoice('inv1', { items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 110, total: 110 }],
        subtotal: 110, discount: 0, total: 110 });
    });
    eq(r, true, 'price-only correction allowed in safe mode: ' + JSON.stringify({alerts, confirms}));
    await app.act(async () => { r = ctx.deleteExpense('e1'); });
    eq(r, true, 'deletion allowed in safe mode');
    eq((savedData().expenses || []).length, 0, 'expense deleted in safe mode');
    const parts = await st.exportBackupFileParts('plain');
    ok(parts.join('').startsWith('{"format":"agri-plus-backup"'), 'export works in safe mode');
    // أرشفة: خطة تشيل القديم وتتطبق بالاستيراد رغم الوضع الآمن
    const arch: any = await import('../../src/lib/archiveData');
    const dated = { ...savedData(),
      customerSettlements: savedData().customerSettlements.map(() => ({ date: '2025-01-01', amount: 0, customerId: 'c1' })) };
    const plan = arch.planArchive(dated, '2027-01-01');
    // نسخة أمان ما قبل الاستيراد في ذاكرة: حصة jsdom مش مقياس هاتف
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
    // تحذير قبل السقف: نمو غير الفواتير يؤكَّد مرة واحدة في الجلسة
    const app = await ceilingShop(230000);
    const ctx: any = app.ctx();
    eq(st.getDataCeilingState(ctx.data).level, 'warn', 'warn level');
    let r1: any, r2: any;
    await app.act(async () => { r1 = ctx.addExpense({ category: 'نقل', amount: 51, date: '2026-12-30', note: 'أ' }); });
    await app.act(async () => { r2 = ctx.addExpense({ category: 'نقل', amount: 52, date: '2026-12-30', note: 'ب' }); });
    eq(r1, true, 'warn expense 1 saved after confirm');
    eq(r2, true, 'warn expense 2 saved');
    eq(confirms.filter(c => c.includes('تنبيه حجم')).length, 1, 'warn confirm once per session for growth paths');
    await app.unmount();
  }
}

// ── 12: نسخة الأمان وما قبل التحديث على أجزاء حقيقية ──
if (run('12')) {
  const jp: any = await import('../../src/lib/jsonParts');
  const boxed = { s: new String('نص'), n: new Number(5), b: new Boolean(true) };
  eq(jp.stringifyJsonParts(boxed).join(''), JSON.stringify(boxed), 'boxed primitives match JSON.stringify');

  const st: any = await import('../../src/db/storage');
  const pw: any = await import('../../src/lib/password');
  const hash = await pw.hashPassword('سر-المحل-123');
  // شعار غير قابل للانضغاط عملياً، وإلا الظرف بيصغّره وما يثبتش التقطيع
  let seed = 0x12345678;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let payload = '';
  for (let i = 0; i < 800000; i++) {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    payload += alphabet[(seed >>> 26) & 63];
  }
  const logo = 'data:image/png;base64,' + payload;
  const shop = makeData({
    customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }],
    settings: { name: 'محل', logo, profitPassword: hash }
  });
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
  hookDialogs();
  const setLens: number[] = [];
  const origSet = st.safetyBackupIo.setItem;
  st.safetyBackupIo.setItem = (k: string, v: string) => { setLens.push(String(v).length); return origSet(k, v); };
  try {
    const backup = await st.writeSafetyBackup('pre-wipe', shop);
    eq(backup.ok, true, 'safety backup written: ' + backup.message);
    ok(setLens.length > 1, 'safety backup written in multiple parts: ' + setLens.length);
    ok(Math.max(...setLens) <= 262144, 'every safety part bounded: ' + Math.max(...setLens));
    const list = st.listSafetyBackups();
    eq(list.length, 1, 'one safety backup listed (chunks not listed separately)');
    ok(list[0].bytes > 800000, 'listed bytes carry full size: ' + list[0].bytes);
    const restored = await st.restoreSafetyBackup(backup.key, { password: 'سر-المحل-123', acknowledgeLocks: true });
    eq(restored.success, true, 'safety backup restores: ' + restored.message);
    eq(savedData().settings.logo, logo, 'logo literal round-trip through safety parts');
    eq(savedData().customers[0].name, 'عميل', 'customer round-trip through safety parts');
  } finally { st.safetyBackupIo.setItem = origSet; }

  const us: any = await import('../../src/lib/updateSafety');
  const files = new Map<string, string>(); const local = new Map<string, string>();
  const writeLens: number[] = [];
  const origIo = { ...us.updateBackupIo };
  us.updateBackupIo.requireBoth = true;
  us.updateBackupIo.setItem = (k: string, v: string) => { writeLens.push(String(v).length); local.set(k, v); };
  us.updateBackupIo.getItem = (k: string) => local.get(k) ?? null;
  us.updateBackupIo.removeItem = (k: string) => { local.delete(k); };
  us.updateBackupIo.keys = () => [...local.keys()];
  us.updateBackupIo.writeFile = async (name: string, data: string) => { writeLens.push(data.length); files.set(name, data); };
  us.updateBackupIo.appendFile = async (name: string, data: string) => {
    writeLens.push(data.length); files.set(name, (files.get(name) || '') + data);
  };
  us.updateBackupIo.readFile = async (name: string) => files.get(name) || '';
  us.updateBackupIo.listFiles = async () => [...files.keys()];
  us.updateBackupIo.deleteFile = async (name: string) => { files.delete(name); };
  us.updateBackupIo.statFile = async (name: string) => (files.get(name) || '').length;
  try {
    const res = await us.writePreUpdateBackup(shop);
    eq(res.ok, true, 'pre-update backup written: ' + res.message);
    ok(writeLens.length > 2, 'pre-update written in parts: ' + writeLens.length);
    ok(Math.max(...writeLens) <= 262144, 'every pre-update part bounded: ' + Math.max(...writeLens));
    const raw = await us.readUpdateBackupFile(res.key + '.json');
    ok(raw && raw.includes('عميل'), 'pre-update file readable');
    eq(JSON.parse(raw).settings.logo, logo, 'logo literal round-trip through pre-update parts');
    ok(!raw.includes(hash), 'pre-update internal copy scrubbed of profit hash');
  } finally { Object.assign(us.updateBackupIo, origIo); }
}

// ── 17: صفر الجرد المكتوب ──
if (run('17')) {
  const shop = makeData({
    products: [{ id: 'p1', name: 'سماد', unit: 'شيكارة', purchasePrice: 200, salePrice: 300, currentStock: 3, createdAt: now }],
    openingStockDocs: [{ id: 'o1', number: 'OPEN-1', status: 'approved', date: '2026-01-01',
      lines: [{ id: 'ol1', productId: 'p1', productName: 'سماد', unit: 'شيكارة', quantity: 3, unitCost: 200, costKnown: true }] }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 3, unitCost: 200, receiptId: 'o1', date: '2026-01-01' }],
    auditLogs: []
  });
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
  hookDialogs();
  // استيراد فعلي: ذاكرة التخزين من قسم سابق ما تسرّبش لهذا القسم
  const st17: any = await import('../../src/db/storage');
  await st17.importFromJSON(JSON.stringify(shop), { acknowledgeMissing: true, acknowledgeLocks: true });
  const app = await renderApp();
  const ctx: any = app.ctx();
  let res: any;
  await app.act(async () => {
    res = ctx.addOpeningStocktake('o1', [{ productId: 'p1', newQty: 8, unitCost: 0 }], { requestId: 'e1029-zero-1' });
  });
  eq(res.ok, false, 'written zero without confirmation rejected');
  ok(res.errors.some((e: string) => e.includes('سماد') && e.includes('صفر')), 'zero rejection names product+zero: ' + JSON.stringify(res.errors));
  eq(savedData().products[0].currentStock, 3, 'zero stocktake saves nothing unconfirmed');
  await app.act(async () => {
    res = ctx.addOpeningStocktake('o1', [{ productId: 'p1', newQty: 8, unitCost: 0 }],
      { requestId: 'e1029-zero-2', confirmUnknownIncrease: true });
  });
  eq(res.ok, true, 'written zero confirmed saves: ' + JSON.stringify(res.errors));
  let d = savedData();
  eq(d.products[0].currentStock, 8, 'stock 8 after confirmed zero');
  ok(d.inventoryLayers.some((l: any) => l.quantity === 5 && l.costUnknown === true && !l.costZeroKnown),
    'confirmed zero records unknown layer 5 (not known zero)');
  // صفر هدية صريح بعلمه: معروف بلا تأكيد مجهول
  await app.act(async () => {
    res = ctx.addOpeningStocktake('o1', [{ productId: 'p1', newQty: 10, unitCost: 0, costZeroKnown: true }],
      { requestId: 'e1029-zero-3' });
  });
  eq(res.ok, true, 'explicit gift zero saves without unknown confirm');
  d = savedData();
  eq(d.products[0].currentStock, 10, 'stock 10 after gift zero');
  ok(d.inventoryLayers.some((l: any) => l.quantity === 2 && l.costZeroKnown === true && !l.costUnknown),
    'gift layer 2 known zero');
  await app.unmount();
}

// ── 15: نسخ يومي ذري + إعادة عند تغيّر الكلمة ──
if (run('15')) {
  const me: any = await import('../../src/lib/mobileExport');
  eq(me.shouldRunMobileBackup({ lastMobileBackupDate: '2026-12-30', lastMobileBackupPasswordHash: 'h1' }, '2026-12-30', 'h1'), false,
    'same day same password: no rerun');
  eq(me.shouldRunMobileBackup({ lastMobileBackupDate: '2026-12-30', lastMobileBackupPasswordHash: 'h1' }, '2026-12-30', 'h2'), true,
    'same day password changed: rerun');
  eq(me.shouldRunMobileBackup({ lastMobileBackupDate: '2026-12-30' }, '2026-12-30', 'h1'), true,
    'legacy same-day backup without recorded hash: rerun once');
  const pw: any = await import('../../src/lib/password');
  const hash = await pw.hashPassword('سر-المحل-123');
  const files = new Map<string, string>();
  const origFs = { ...me.mobileBackupFs };
  let failAppend = true;
  me.mobileBackupFs.writeFile = async (o: any) => { files.set(o.path, o.data); };
  me.mobileBackupFs.appendFile = async (o: any) => {
    if (failAppend) { files.set(o.path, (files.get(o.path) || '') + o.data.slice(0, 546)); throw new Error('disk full mid-append'); }
    files.set(o.path, (files.get(o.path) || '') + o.data);
  };
  me.mobileBackupFs.readFile = async (o: any) => ({ data: files.get(o.path) || '' });
  me.mobileBackupFs.readdir = async () => ({ files: [...files.keys()].map(p => ({ name: p.split('/').pop() })) });
  me.mobileBackupFs.deleteFile = async (o: any) => { files.delete(o.path); };
  me.mobileBackupFs.rename = async (o: any) => {
    const from = o.from || o.path; const to = o.to || o.newPath;
    if (!files.has(from)) throw new Error('rename source missing');
    files.set(to, files.get(from)!); files.delete(from);
  };
  try {
    const bigParts = [JSON.stringify({ customers: [{ id: 'c1', name: 'عميل' }], pad: 'x'.repeat(600000) })];
    const failed = await me.autoBackupMobileIfNeeded(bigParts, '2026-12-30', hash);
    eq(failed.ok, false, 'append failure reported not saved');
    eq(files.size, 0, 'no partial named backup and no temp left: ' + [...files.keys()].join(','));
    failAppend = false;
    const done = await me.autoBackupMobileIfNeeded(bigParts, '2026-12-30', hash);
    eq(done.ok, true, 'daily backup succeeds after failure: ' + done.message);
    eq(files.size, 1, 'exactly one final backup file');
    ok([...files.keys()][0].endsWith('backup-2026-12-30.json'), 'final backup name: ' + [...files.keys()][0]);
    const env: any = await import('../../src/lib/backupEnvelope');
    const decoded = await env.decodeBackupEnvelope([...files.values()][0], 'سر-المحل-123');
    eq(JSON.parse(decoded.innerJson).pad.length, 600000, 'daily backup literal round-trip');
  } finally { Object.assign(me.mobileBackupFs, origFs); }

  // تكامل: نسخة اليوم موجودة بالكلمة القديمة، تغيير الكلمة يعيدها بالجديدة
  const hash1 = await pw.hashPassword('كلمة-أولى-123');
  const hash2 = await pw.hashPassword('كلمة-ثانية-456');
  const todayStr = localDay(0); // تاريخ نسخة اليوم محلي زي المنتج
  const shop = makeData({
    customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }],
    settings: { name: 'محل', currency: 'ج.م', profitPassword: hash1,
      lastMobileBackupDate: todayStr, lastMobileBackupPasswordHash: hash1 }
  });
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
  hookDialogs();
  const st15: any = await import('../../src/db/storage');
  await st15.importFromJSON(JSON.stringify(shop), { acknowledgeMissing: true, acknowledgeLocks: true });
  await forceNativeForTest(true);
  const { DatabaseSync } = await import('node:sqlite');
  const simDb = new DatabaseSync(':memory:');
  simDb.exec(`CREATE TABLE app_data (id INTEGER PRIMARY KEY CHECK (id = 1),
    json_blob TEXT NOT NULL, updated_at TEXT, write_token TEXT);`);
  const capSim: any = await import('../../src/db/capacitorDb');
  capSim.capacitorDbIo.getConnection = async () => ({
    query: async (sql: string) => ({ values: simDb.prepare(sql).all() }),
    run: async (sql: string, params: any[]) => ({ changes: { changes: simDb.prepare(sql).run(...params).changes } }),
    execute: async (sql: string) => { simDb.exec(sql); }
  });
  const files2 = new Map<string, string>();
  me.mobileBackupFs.writeFile = async (o: any) => { files2.set(o.path, o.data); };
  me.mobileBackupFs.appendFile = async (o: any) => { files2.set(o.path, (files2.get(o.path) || '') + o.data); };
  me.mobileBackupFs.readFile = async (o: any) => ({ data: files2.get(o.path) || '' });
  me.mobileBackupFs.readdir = async () => ({ files: [...files2.keys()].map(p => ({ name: p.split('/').pop() })) });
  me.mobileBackupFs.deleteFile = async (o: any) => { files2.delete(o.path); };
  me.mobileBackupFs.rename = async (o: any) => {
    const from = o.from || o.path; const to = o.to || o.newPath;
    files2.set(to, files2.get(from)!); files2.delete(from);
  };
  try {
    const app = await renderApp();
    await app.act(async () => { await new Promise(r => setTimeout(r, 500)); });
    eq(files2.size, 0, 'no rerun while password unchanged');
    await app.act(async () => { app.ctx().updateSettings({ profitPassword: hash2 }); });
    await app.act(async () => { await new Promise(r => setTimeout(r, 1200)); });
    eq(files2.size, 1, 'password change reruns same-day backup');
    const env: any = await import('../../src/lib/backupEnvelope');
    const content = [...files2.values()][0];
    const decoded = await env.decodeBackupEnvelope(content, 'كلمة-ثانية-456');
    eq(JSON.parse(decoded.innerJson).customers[0].name, 'عميل', 'rerun backup decrypts with new password');
    let oldFailed = false;
    try { await env.decodeBackupEnvelope(content, 'كلمة-أولى-123'); } catch { oldFailed = true; }
    ok(oldFailed, 'rerun backup no longer decrypts with old password');
    await app.unmount();
  } finally {
    Object.assign(me.mobileBackupFs, origFs);
    await forceNativeForTest(false);
  }
}

console.log(`e1029-adversarial-residuals${only ? '-' + only : ''}: ${n} checks PASS`);
process.exit(0);
