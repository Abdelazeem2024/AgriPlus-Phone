/**
 * E974 — مراجعة نهائية حفظ/محاسبة (U-039/042، EXP-01، U-023/029/098،
 * U-024/025/059/060/068): تحدّي الإغلاق محليًا بأرقام، لا بعناوين.
 *  - ملفات ما قبل التحديث: سرد/تقليم ٥/استرجاع بمسار الاستيراد/حذف.
 *  - هجرات: تطبيع idempotent، مخطط أحدث لا يُخفَّض، فجوة إصدارات Electron.
 *  - تصدير شامل: رحلة حرف/صورة/كود تفعيل/طبقة أول مدة + يومية سطح مكتب
 *    شاملة + حقول قاعدة سطح المكتب لا تضيع + حفظ ثانٍ لا يبان «معدَّل».
 *  - قديم بلا وسم سعره تحت أدنى مصدر: افتراض آمن مسمّى (مش كشف مؤكد؛
 *    قد يكون خصمًا مشروعًا) ووسم مجهول بلا
 *    اختراع تكلفة، وحذف يحفظ القيمة المعروفة ويقسّم بأأمن افتراض موثق.
 *  - تعديل استلام: ميزانية مستهلك قديم واحدة مشتركة، بلا قرش تقريب.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { valuationSummary, stockReportRows } from '../../src/lib/stockValue';
import { computeProfit } from '../../src/lib/profit';
import { customerBalance } from '../../src/lib/statement';
import { repBalance, legacyRepReturnItemUnknown, legacyAssumedUnknownQty } from '../../src/lib/repBalance';
import { verifyIntegrity } from '../../src/lib/dataIntegrity';
import { movementsForExport } from '../../src/lib/movements';

process.env.NODE_ENV = 'test';
setupDom({});
const storage: any = await import('../../src/db/storage');
const us: any = await import('../../src/lib/updateSafety');
const now = '2026-12-10T00:00:00.000Z';
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
const prod = (stock = 0, purchasePrice = 60) => ({ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice, salePrice: 100, minStock: 0, currentStock: stock, category: 'pesticide', notes: '', createdAt: now, updatedAt: now });
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', company: '', region: '', notes: '', active: true, createdAt: now, updatedAt: now };
const r2 = (n: number) => Math.round(n * 100) / 100;

/* ══ U-039: ملفات ما قبل التحديث — سرد/تقليم/استرجاع/حذف ══ */
{
  const files = new Map<string, string>();
  us.updateBackupIo.listFiles = async () => [...files.keys()];
  us.updateBackupIo.readFile = async (name: string) => {
    if (!files.has(name)) throw new Error('missing');
    return files.get(name);
  };
  us.updateBackupIo.deleteFile = async (name: string) => { files.delete(name); };
  us.updateBackupIo.writeFile = async (name: string, data: string) => { files.set(name, data); };

  const data: any = makeData({ customers: [{ ...cust, name: 'عميل النسخة' }] });
  data.settings = { ...data.settings, logo: LOGO, inviteCode: 'SYNTH-INV' };
  data.license = { activated: true, type: 'yearly', machineId: 'SYNTH-M1', licenseCode: 'AGRI2.SYNTH.SIG' };
  const snapshot = JSON.stringify(storage.buildCompleteBackup(data));
  for (let d = 1; d <= 7; d++) {
    files.set(`agri-plus-pre-update-2026-12-0${d}T00-00-00-000Z.json`, snapshot);
  }
  files.set('ملف-المستخدم.json', '{}');
  let listed = await us.listUpdateBackupFiles();
  assert.strictEqual(listed.length, 7, 'السرد بيجيب ملفات ما قبل التحديث بس');
  assert.strictEqual(listed[0].name, 'agri-plus-pre-update-2026-12-07T00-00-00-000Z.json', 'الأحدث أولًا');
  const removed = await us.pruneUpdateBackupFiles();
  assert.strictEqual(removed.length, 2, 'التقليم لسقف ٥');
  listed = await us.listUpdateBackupFiles();
  assert.strictEqual(listed.length, 5);
  assert.ok(files.has('ملف-المستخدم.json'), 'ملفات المستخدم لا تُمس');
  assert.strictEqual(await us.readUpdateBackupFile('../etc/passwd'), null, 'اسم خارج النمط مرفوض');
  assert.strictEqual(await us.deleteUpdateBackupFile('ملف-المستخدم.json'), false, 'حذف غير نسخنا مرفوض');

  // استرجاع من ملف بعد مسح التخزين المحلي — نفس مسار الاستيراد وبصمته
  (globalThis as any).localStorage.clear();
  storage.restoreMemoryCache(null);
  const res = await us.restoreUpdateBackupFile(listed[0].name);
  assert.strictEqual(res.success, true, 'استرجاع ملف ما قبل التحديث: ' + res.message);
  const after = storage.loadData();
  assert.strictEqual(after.customers[0].name, 'عميل النسخة');
  assert.strictEqual(sha(after.settings.logo), sha(LOGO), 'الصورة بنفس البصمة');
  assert.strictEqual(after.license.licenseCode, 'AGRI2.SYNTH.SIG', 'كود التفعيل محفوظ');
  assert.strictEqual(after.license.activated, false, 'ولا يفعّل تلقائيًا بلا تحقق جهاز');
  assert.strictEqual(await us.deleteUpdateBackupFile(listed[0].name), true, 'حذف صريح');
  assert.strictEqual((await us.listUpdateBackupFiles()).length, 4);
}

/* ══ U-042: تطبيع idempotent + مخطط أحدث لا يُخفَّض ══ */
{
  const legacy: any = makeData({
    customers: [cust],
    invoices: [{ id: 'i1', number: '1', customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }], subtotal: 100, discount: 0, total: 100, paid: 40, date: '2026/12/01', notes: '', createdAt: now, updatedAt: now }],
    returns: [{ id: 'r1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }], total: 100, totalCost: 60, refundAmount: 0, date: '2026-12-02', notes: 'كسور [ملغي 2026-12-03]', createdAt: now }],
    collections: []
  });
  const once = storage.normalizeData(JSON.parse(JSON.stringify(legacy)));
  const rep1 = storage.getLastDateMigrationReport();
  assert.strictEqual(once.invoices[0].date, '2026-12-01', 'تاريخ سلاش اتطبّع');
  assert.ok(once.returns[0].cancelledAt, 'وسم الإلغاء القديم بقى علمًا');
  const twice = storage.normalizeData(JSON.parse(JSON.stringify(once)));
  const rep2 = storage.getLastDateMigrationReport();
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(twice)), JSON.parse(JSON.stringify(once)),
    'التطبيع الثاني لا يغيّر شيئًا (idempotent)');
  assert.strictEqual(rep2.normalized.length, 0, 'ولا تقرير ترحيل ثانٍ');
  assert.ok(rep1.normalized.length >= 1);

  // مخطط أحدث: الرقم والحقول الجديدة يفضلوا، وتحذير صريح، وحفظ لا يخفّض
  const future: any = makeData({ customers: [cust] });
  future.schemaVersion = 99;
  future.futureField = { x: 1 };
  (globalThis as any).localStorage.setItem('agri-plus-data', JSON.stringify(future));
  storage.restoreMemoryCache(null);
  const loaded = storage.loadData();
  assert.strictEqual(Number(loaded.schemaVersion), 99, 'مخطط أحدث لا يُخفَّض عند التحميل');
  assert.deepStrictEqual((loaded as any).futureField, { x: 1 }, 'حقل النسخة الأحدث محفوظ');
  assert.ok(String(storage.getIntegrityNotice() || '').includes('أحدث'), 'تحذير مخطط أحدث ظاهر');
  storage.dismissIntegrityNotice?.();
  assert.strictEqual(storage.saveData(loaded, { allowEmpty: true }), true);
  assert.strictEqual(Number(savedData().schemaVersion), 99, 'ولا يُخفَّض عند الحفظ');
}

/* ══ EXP-01: رحلة تصدير/استيراد شاملة + طبقة أول مدة ══ */
{
  const data: any = makeData({
    customers: [{ ...cust, name: 'عميل «أ»\nسطر', active: false }],
    representatives: [rep], products: [{ ...prod(7), active: false }],
    openingStockDocs: [{ id: 'op1', number: 'OPN-1', date: '2026-12-01', createdBy: 'المالك', status: 'approved', entryMode: 'manual', lines: [{ id: 'ol1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 5, unitCost: 55, costKnown: true, layerId: 'lay2' }], adjustments: [], notes: '', createdAt: now, approvedAt: now, approvedValue: 275, approvedUnknownLines: 0 }],
    inventoryLayers: [
      { id: 'lay1', productId: 'p1', quantity: 4, unitCost: 60, receiptId: 'sr1', date: '2026-12-09', originReceiptId: 'sr1', sourceLineIndex: 0 },
      { id: 'lay2', productId: 'p1', quantity: 3, unitCost: 55, receiptId: 'op1', date: '2026-12-01' },
      { id: 'lay3', productId: 'p1', quantity: 2, unitCost: 0, receiptId: 'op1', date: '2026-12-01', costUnknown: true }
    ],
    stockReceipts: [{ id: 'sr1', representativeId: 'rp1', representativeName: 'مندوب', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], totalValue: 600, paidAmount: 0, date: '2026-12-09', notes: '', createdAt: now }],
    representativeReturns: [{ id: 'rr1', representativeId: 'rp1', representativeName: 'مندوب', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 36, knownQty: 3, knownCostTotal: 180, costUnknownQty: 2, costSlices: [{ quantity: 3, unitCost: 60, date: '2026-12-09', receiptId: 'sr1' }, { quantity: 2, unitCost: null, date: '2026-12-01', receiptId: 'op1' }] }], totalValue: 180, costUnknownQty: 2, date: '2026-12-10', notes: '', createdAt: now }],
    auditLogs: [{ id: 'a1', action: 'create', entity: 'invoice', entityId: 'i1', details: 'د', timestamp: now, amount: 12.5, party: 'عميل', direction: 'in', effectDate: '2026-12-10' }]
  });
  data.settings = { name: 'محل', phone: '', address: '', logo: LOGO, currency: 'ج.م', profitPassword: 'pbkdf2$synth', appLockPinHash: 'pbkdf2$pin', inviteCode: 'SYNTH-INV', biometricLockEnabled: true };
  data.license = { activated: true, type: 'yearly', machineId: 'SYNTH-M1', licenseCode: 'AGRI2.SYNTH.SIG' };
  (globalThis as any).localStorage.setItem('agri-plus-data', JSON.stringify(data));
  storage.restoreMemoryCache(null);
  assert.strictEqual(storage.saveData(storage.loadData(), { allowEmpty: true }), true);
  const exported = storage.exportToJSON();
  const preview = storage.previewImportFromJSON(exported);
  assert.strictEqual(preview.success, true, 'معاينة: طبقة أول المدة مقبولة — ' + preview.message);
  (globalThis as any).localStorage.clear();
  storage.restoreMemoryCache(null);
  const res = await storage.importFromJSON(exported);
  assert.strictEqual(res.success, true, res.message);
  const after = storage.loadData();
  for (const k of ['customers', 'products', 'openingStockDocs', 'inventoryLayers', 'stockReceipts', 'representativeReturns', 'auditLogs']) {
    assert.deepStrictEqual(after[k], data[k], `قسم ${k} بالحرف (شرائح/مجهول/مصدر)`);
  }
  assert.deepStrictEqual(after.settings, data.settings, 'الإعدادات كلها');
  assert.strictEqual(sha(after.settings.logo), sha(LOGO));
  assert.strictEqual(after.license.licenseCode, 'AGRI2.SYNTH.SIG');
  assert.strictEqual(after.license.activated, false, 'تفعيل مشروط بتحقق الجهاز');
}

/* ══ Electron: هجرات فجوة + حقول لا تضيع + يومية شاملة (U-042/EXP-01) ══ */
{
  const require = createRequire(import.meta.url);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-e974-'));
  const { loadDb } = await import('./lib/dbload');
  const { db: dbMod } = loadDb({ userData: tmp });
  const Database = require('./lib/sqlite-shim.cjs');
  const electronPath = require.resolve('electron');
  (require as any).cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { getPath: () => tmp } } };

  // فجوة إصدارات: ٥ مطبقة و٢ لا — ٢ لازم تشتغل (مش «أكبر من الأعلى»)
  const migDb = new Database(path.join(tmp, 'mig.db'));
  migDb.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  migDb.prepare('INSERT INTO schema_migrations VALUES (5, ?, ?)').run('five', now);
  migDb.exec('CREATE TABLE migration_failures (version INTEGER PRIMARY KEY, name TEXT, message TEXT, at TEXT)');
  migDb.prepare('INSERT INTO migration_failures VALUES (2, ?, ?, ?)').run('two', 'فشل قديم', now);
  let ran2 = 0;
  dbMod.runMigrationsWith(migDb, [
    { version: 2, name: 'two', up: (d: any) => { ran2++; d.exec('CREATE TABLE t2 (id INTEGER)'); } },
    { version: 5, name: 'five', up: () => { throw new Error('لا يجب أن تعمل'); } }
  ]);
  assert.strictEqual(ran2, 1, 'هجرة الفجوة اشتغلت مرة');
  assert.strictEqual(migDb.prepare('SELECT COUNT(*) n FROM migration_failures').get().n, 0, 'سجل الفشل اتصفّر بعد النجاح');
  dbMod.runMigrationsWith(migDb, [{ version: 2, name: 'two', up: () => { ran2++; } }]);
  assert.strictEqual(ran2, 1, 'إعادة التشغيل idempotent');
  migDb.close();

  const payload: any = makeData({
    customers: [{ ...cust, active: false }], representatives: [{ ...rep, active: false }],
    products: [{ ...prod(5), active: false }],
    collections: [{ id: 'col1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل', amount: 50, date: '2026-12-10', notes: '', createdAt: now, batchId: 'batch-9' }],
    representativeReturns: [{ id: 'rr1', representativeId: 'rp1', representativeName: 'مندوب', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 36 }], totalValue: 180, costUnknownQty: 2, date: '2026-12-10', notes: '', createdAt: now }],
    payments: [{ id: 'pay1', receiptId: 'sr1', representativeId: 'rp1', representativeName: 'مندوب', amount: 30, date: '2026-12-10', notes: '', createdAt: now, kind: 'bonus' }],
    stockMovements: [{ id: 'm1', productId: 'p1', productName: 'صنف', type: 'in', direction: 'in', quantity: 5, reference: 'sr1', date: '2026-12-10', notes: '', createdAt: now }],
    openingStockDocs: [{ id: 'op1', number: 'OPN-1', date: '2026-12-01', createdBy: 'المالك', status: 'approved', entryMode: 'manual', lines: [{ id: 'ol1', productId: 'p1', quantity: 5, unitCost: 55 }], adjustments: [], notes: '', createdAt: now, approvedAt: now, approvedValue: 275, approvedUnknownLines: 0 }],
    inventoryLayers: [{ id: 'lay1', productId: 'p1', quantity: 5, unitCost: 0, receiptId: 'op1', date: '2026-12-01', costUnknown: true, originReceiptId: 'sr1', sourceLineIndex: 2 }],
    auditLogs: [{ id: 'a1', action: 'create', entity: 'invoice', entityId: 'i1', details: 'د', timestamp: now, amount: 12.5, party: 'عميل', direction: 'in', effectDate: '2026-12-10' }]
  });
  payload.settings = { name: 'محل', phone: '', address: '', logo: LOGO, currency: 'ج.م', profitPassword: 'pbkdf2$synth', appLockPinHash: 'pbkdf2$pin', inviteCode: 'SYNTH-INV', biometricLockEnabled: true };
  payload.license = { activated: false, type: 'trial', machineId: 'SYNTH-M1', licenseCode: 'AGRI2.SYNTH.SIG' };
  payload.savedAt = now;
  // EXP-01 عيب ٨: حقول مستقبلية/بلا عمود + حالة جهاز + قسم علوي مستقبلي
  payload.customers[0].openingBalanceDate = '2026-11-15';
  payload.customers[0].futureCustomerField = { tier: 'gold', tags: ['أ', 'ب'] };
  payload.invoices = [{ id: 'i9', number: 'INV-9', customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }], subtotal: 100, discount: 0, total: 100, paid: 0, remaining: 100, overpaidGap: 7, paymentMethod: 'cash', representativeId: 'rp1', futureInvoiceField: 'حرف-مستقبلي', notes: '', date: '2026-12-10', createdAt: now, updatedAt: now }];
  payload.collections[0].source = 'paidNow';
  payload.collections[0].openingSettlement = true;
  payload.futureTopSection = [{ id: 'f1', note: 'قسم من نسخة أحدث' }];
  payload.schemaVersion = 99;
  payload.revision = 4242;
  payload.deviceState = { darkMode: 'true', licenseTransfers: { 'cdeadbeef-10': 2 }, lockAttempts: { fails: 1, lockedUntil: 1765003600000 }, trialAnchor: { firstSeenAt: 1761955200000, lastSeenAt: 1765000000000 }, updateHighestSeen: 1070410 };
  assert.strictEqual(dbMod.saveAllData(payload, {}).success, true, 'حفظ سطح مكتب أول');
  const loaded = dbMod.loadAllData();
  assert.strictEqual(loaded.customers[0].active, false, 'إيقاف عميل محفوظ');
  assert.strictEqual(loaded.products[0].active, false, 'إيقاف صنف محفوظ');
  assert.strictEqual(loaded.representatives[0].active, false, 'إيقاف مندوب محفوظ');
  assert.strictEqual(loaded.collections[0].batchId, 'batch-9');
  assert.strictEqual(loaded.representativeReturns[0].costUnknownQty, 2, 'مجهول مرتجع المندوب محفوظ');
  assert.strictEqual(loaded.payments[0].kind, 'bonus', 'نوع الدفعة محفوظ');
  assert.strictEqual(loaded.stockMovements[0].direction, 'in');
  assert.strictEqual(loaded.inventoryLayers[0].costUnknown, true, 'وسم مجهول الطبقة محفوظ');
  assert.strictEqual(loaded.inventoryLayers[0].originReceiptId, 'sr1', 'مصدر الطبقة محفوظ');
  assert.strictEqual(loaded.inventoryLayers[0].sourceLineIndex, 2);
  assert.strictEqual(loaded.auditLogs[0].amount, 12.5, 'مبلغ التدقيق محفوظ');
  assert.strictEqual(loaded.auditLogs[0].party, 'عميل');
  assert.strictEqual(loaded.settings.inviteCode, 'SYNTH-INV', 'إعدادات إضافية محفوظة');
  assert.strictEqual(loaded.customers[0].openingBalanceDate, '2026-11-15', 'EXP-01: حقل بلا عمود محفوظ (extra_json)');
  assert.deepStrictEqual(loaded.customers[0].futureCustomerField, { tier: 'gold', tags: ['أ', 'ب'] }, 'EXP-01: حقل كيان مستقبلي بالحرف');
  assert.strictEqual(loaded.invoices[0].overpaidGap, 7, 'EXP-01: overpaidGap فاتورة محفوظ');
  assert.strictEqual(loaded.invoices[0].futureInvoiceField, 'حرف-مستقبلي', 'EXP-01: حقل فاتورة مستقبلي محفوظ');
  assert.strictEqual(loaded.collections[0].source, 'paidNow', 'EXP-01: مصدر تحصيل محفوظ');
  assert.strictEqual(loaded.collections[0].openingSettlement, true, 'EXP-01: وسم سداد افتتاحي محفوظ');
  assert.deepStrictEqual(loaded.futureTopSection, [{ id: 'f1', note: 'قسم من نسخة أحدث' }], 'EXP-01: قسم علوي مستقبلي محفوظ خامًا');
  assert.strictEqual(loaded.schemaVersion, 99, 'EXP-01/U-042: مخطط أحدث لا يُخفَّض في قاعدة سطح المكتب');
  assert.strictEqual(loaded.revision, 4242, 'EXP-01: revision محفوظ');
  assert.strictEqual(loaded.deviceState.licenseTransfers['cdeadbeef-10'], 2, 'EXP-01: deviceState عدّاد نقلات في القاعدة');
  assert.strictEqual(loaded.deviceState.lockAttempts.fails, 1, 'EXP-01: deviceState محاولات قفل');
  assert.strictEqual(loaded.settings.appLockPinHash, 'pbkdf2$pin');
  assert.strictEqual(sha(loaded.settings.logo), sha(LOGO), 'شعار سطح المكتب بالبصمة');
  assert.strictEqual(loaded.license.licenseCode, 'AGRI2.SYNTH.SIG', 'كود التفعيل في قاعدة سطح المكتب');
  // حفظ ثانٍ فوقه: البصمة على المحتوى النهائي فلا «معدَّل من بره» كاذبة
  payload.savedAt = '2026-12-10T01:00:00.000Z';
  assert.strictEqual(dbMod.saveAllData(payload, {}).success, true, 'حفظ ثانٍ لا يُرفض ببصمة ناقصة');
  assert.strictEqual(dbMod.loadAllData().integrity, 'ok', 'بصمة القاعدة سليمة بعد الحفظ');

  // النسخة اليومية شاملة (قرار المالك) — كود تفعيل وأقفال وصورة
  const bk = require('../../electron/backup.cjs');
  const cfg = bk.loadConfig();
  cfg.backupPath = tmp; cfg.enabled = true; cfg.lastBackupDate = ''; bk.saveConfig(cfg);
  const res = bk.maybeRunAutoBackup(() => dbMod.exportJson());
  assert.strictEqual(res.ran, true, 'يومية اتعملت: ' + JSON.stringify(res));
  const daily = JSON.parse(fs.readFileSync(res.filePath, 'utf8'));
  assert.strictEqual(daily.license.licenseCode, 'AGRI2.SYNTH.SIG', 'كود التفعيل في اليومية');
  assert.strictEqual(daily.settings.profitPassword, 'pbkdf2$synth');
  assert.strictEqual(daily.settings.inviteCode, 'SYNTH-INV');
  assert.strictEqual(sha(daily.settings.logo), sha(LOGO));
  assert.ok(String(cfg.lastBackupStatus || bk.loadConfig().lastBackupStatus).includes('حساس'), 'حالة اليومية بتحذّر إن الملف حساس');
  // EXP-01 عيب ٨: اليومية من main فيها deviceState + بصمة شاملة تتحقق
  // بنفس verifyIntegrity بتاع الواجهة، وحقول مستقبلية ما ضاعتش.
  assert.strictEqual(daily.deviceState.licenseTransfers['cdeadbeef-10'], 2, 'يومية main: عدّاد نقلات في deviceState');
  assert.strictEqual(daily.deviceState.trialAnchor.firstSeenAt, 1761955200000, 'يومية main: أنكور تجربة');
  assert.ok(/^[0-9a-f]{64}$/.test(String(daily.integrityHash || '')), 'يومية main: بصمة شاملة موجودة');
  assert.strictEqual(verifyIntegrity(daily), 'ok', 'يومية main: البصمة مطابقة بصيغة الواجهة');
  const tamperedDaily = JSON.parse(JSON.stringify(daily));
  tamperedDaily.deviceState.licenseTransfers['cdeadbeef-10'] = 0;
  assert.strictEqual(verifyIntegrity(tamperedDaily), 'tampered', 'يومية main: تعديل deviceState بيكسر البصمة');
  assert.deepStrictEqual(daily.customers[0].futureCustomerField, { tier: 'gold', tags: ['أ', 'ب'] }, 'يومية main: حقل مستقبلي بالحرف');
  assert.deepStrictEqual(daily.futureTopSection, [{ id: 'f1', note: 'قسم من نسخة أحدث' }], 'يومية main: قسم مستقبلي');
  // رحلة استيراد اليومية في قاعدة سطح مكتب نفسها (importJson) بلا فقد
  const imp = dbMod.importJson(JSON.stringify(daily));
  assert.strictEqual(imp.success, true, 'استيراد يومية main في القاعدة: ' + JSON.stringify(imp));
  const reloaded = dbMod.loadAllData();
  assert.deepStrictEqual(reloaded.customers[0].futureCustomerField, { tier: 'gold', tags: ['أ', 'ب'] }, 'بعد استيراد اليومية: حقل مستقبلي باقٍ');
  assert.strictEqual(reloaded.deviceState.licenseTransfers['cdeadbeef-10'], 2, 'بعد استيراد اليومية: deviceState باقية');
  assert.strictEqual(reloaded.integrity, 'ok', 'بعد استيراد اليومية: بصمة القاعدة سليمة');
  dbMod.closeDb();
}

/* ══ متجر: محاكاة محاسبة × صفحات ══ */
async function boot(seedExtra: any = {}) {
  const seed = makeData({ customers: [cust], representatives: [rep], products: [prod(0)], ...seedExtra });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storage.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  (globalThis as any).window.alert = () => {};
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, ctx: () => app.ctx() as any };
}
const matrix = (d: any) => {
  const profit = computeProfit(d.invoices || [], (d.returns || []).filter((r: any) => !r.cancelledAt), d.products || []);
  const val: any = valuationSummary(d.products, d.inventoryLayers);
  const rows = stockReportRows(d.products, d.inventoryLayers);
  const mv = movementsForExport(d.stockMovements);
  return {
    stock: d.products[0].currentStock,
    layersQty: r2((d.inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity, 0)),
    dashboardValue: val.value, reportValue: r2(rows.reduce((s: number, r: any) => s + r.value, 0)),
    unknownLayerQty: val.unknownQty ?? rows[0]?.unknownQty ?? 0,
    profit: r2(profit.netProfit), profitKnown: profit.known, profitUnknownQty: profit.unknownQty,
    customer: r2(customerBalance('c1', d)),
    rep: r2(repBalance(d, 'rp1').balance), repKnown: repBalance(d, 'rp1').balanceKnown,
    repUnknownQty: repBalance(d, 'rp1').returnsUnknownQty,
    movementsNet: mv.rows.length ? Number(mv.rows[0][4]) : 0
  };
};

/* ── U-023/029/098: قديم مختلط 5@36 (3@60+2 مجهول) بلا وسم ── */
{
  const receipt = { id: 'sr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], totalValue: 600, paidAmount: 0, notes: '', createdAt: now };
  const legacyRet = { id: 'rr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-05', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 36 }], totalValue: 180, notes: '', createdAt: now };
  const det = legacyRepReturnItemUnknown({ stockReceipts: [receipt], openingStockDocs: [] }, legacyRet, legacyRet.items[0]);
  assert.ok(det && Math.abs(det.unknownQty - 2) < 0.001, `افتراض آمن: مجهول مكافئ ٢ — ${JSON.stringify(det)}`);
  assert.strictEqual(det?.basis, 'safe-assumption', 'النتيجة مسمّاة افتراضًا آمنًا مش كشفًا مؤكدًا');
  // عيب ٧: مرتجع مخفّض مشروع 5@50 (أدنى تكلفة 60) بياخد نفس الافتراض
  // الآمن (0.83 مكافئة) — إيجابي كاذب محتمل موثق ومسمّى، مش حقيقة.
  const discounted = { ...legacyRet, id: 'rr-disc', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 50 }], totalValue: 250 };
  const detDisc = legacyRepReturnItemUnknown({ stockReceipts: [receipt], openingStockDocs: [] }, discounted, discounted.items[0]);
  assert.ok(detDisc && Math.abs(detDisc.unknownQty - 0.8333) < 0.001 && detDisc.basis === 'safe-assumption',
    `خصم مشروع: افتراض آمن 0.83 لا كشف مؤكد — ${JSON.stringify(detDisc)}`);
  assert.ok(Math.abs(legacyAssumedUnknownQty({ stockReceipts: [receipt], openingStockDocs: [] }, discounted) - 0.8333) < 0.001,
    'الواجهة تقدر تسمّي الجزء المفترض باسمه');
  const { app, ctx } = await boot({ products: [prod(0)], stockReceipts: [receipt], representativeReturns: [legacyRet] });
  let m = matrix(savedData());
  assert.strictEqual(m.repKnown, false, 'رصيد المندوب مش محسوب — لا رقم واثق');
  assert.strictEqual(m.repUnknownQty, 2, 'المجهول المفترض افتراضًا آمنًا ٢ وحدة في الرصيد');
  let ok: any; await app.act(async () => { ok = ctx().deleteRepresentativeReturn('rr1'); });
  assert.strictEqual(ok, true);
  m = matrix(savedData());
  // لا 5@36 معروفة: 3@60 + 2 مجهولة، القيمة المعروفة 180 محفوظة
  assert.deepStrictEqual([m.stock, m.layersQty, m.dashboardValue, m.reportValue], [5, 5, 180, 180], `حذف قديم مختلط: ${JSON.stringify(m)}`);
  const layers = savedData().inventoryLayers;
  assert.ok(layers.some((l: any) => l.quantity === 3 && l.unitCost === 60), 'معروفة 3@60');
  assert.ok(layers.some((l: any) => l.quantity === 2 && l.costUnknown), 'مجهولة ٢ موسومة');
  assert.strictEqual(m.repKnown, true, 'بعد الحذف الرصيد معروف');
  assert.strictEqual(m.rep, 600, 'مندوب: استلام 600 بلا مرتجع');
  await app.unmount();
}

/* ── U-024/059: FIFO مجهولة أقدم + مرتجع عميل يستعيد بالمصدر ── */
{
  const { app, ctx } = await boot({
    products: [prod(20)],
    inventoryLayers: [
      { id: 'u', productId: 'p1', quantity: 10, unitCost: 0, receiptId: 'op1', date: '2026-01-01', costUnknown: true },
      { id: 'k', productId: 'p1', quantity: 10, unitCost: 70, receiptId: 'sr1', date: '2026-01-02' }
    ],
    stockReceipts: [{ id: 'sr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-01-02', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 70 }], totalValue: 700, paidAmount: 0, notes: '', createdAt: now }],
    openingStockDocs: [{ id: 'op1', number: 'OPN-1', date: '2026-01-01', createdBy: '', status: 'approved', entryMode: 'manual', lines: [], adjustments: [], notes: '', createdAt: now }]
  });
  const act = async (fn: () => any) => { let v: any; await app.act(async () => { v = fn(); }); return v; };
  await act(() => ctx().addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-01-03', notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }], subtotal: 1000, discount: 0, total: 1000 }, 0));
  let m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.dashboardValue, m.profitKnown, m.profitUnknownQty, m.customer],
    [10, 700, false, 10, 1000], `بيع FIFO من المجهولة: ${JSON.stringify(m)}`);
  const invId = savedData().invoices[0].id;
  await act(() => ctx().addReturn({ invoiceId: invId, customerId: 'c1', customerName: 'عميل', date: '2026-01-04', notes: '', total: 1000, refundAmount: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000, lineIndex: 0 }] }));
  m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.layersQty, m.dashboardValue, m.customer], [20, 20, 700, 0],
    `مرتجع كامل يعيد المجهولة مجهولة والمعروفة 700: ${JSON.stringify(m)}`);
  assert.ok(savedData().inventoryLayers.some((l: any) => l.quantity === 10 && l.costUnknown && l.date === '2026-01-01'),
    'المجهولة رجعت بتاريخ مصدرها');
  await app.unmount();
}

/* ── U-025: حذف استلام جزئي مرفوض بلا شبح/سالب، وكامل غير مستهلك يمر ── */
{
  const receipt = { id: 'sr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], totalValue: 600, paidAmount: 0, notes: '', createdAt: now };
  const partial = await boot({ products: [prod(6)], stockReceipts: [receipt], inventoryLayers: [{ id: 'a', productId: 'p1', quantity: 6, unitCost: 60, receiptId: 'sr1', date: '2026-12-01' }] });
  let ok: any; await partial.app.act(async () => { ok = partial.ctx().deleteStockReceipt('sr1', { silent: true }); });
  assert.strictEqual(ok, false, 'جزئي الاستهلاك (٤) مرفوض');
  let m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.layersQty, m.dashboardValue, m.rep], [6, 6, 360, 600], 'بلا تغيير');
  await partial.app.unmount();

  const full = await boot({ products: [prod(10)], stockReceipts: [receipt], inventoryLayers: [{ id: 'a', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'sr1', date: '2026-12-01' }] });
  await full.app.act(async () => { ok = full.ctx().deleteStockReceipt('sr1', { silent: true }); });
  assert.strictEqual(ok, true, 'غير مستهلك يتحذف');
  m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.layersQty, m.dashboardValue, m.rep], [0, 0, 0, 0], `بلا شبح/سالب: ${JSON.stringify(m)}`);
  await full.app.unmount();
}

/* ── U-060/068: تعديل استلام — شرائح + قديم بميزانية واحدة بلا قرش ── */
{
  const receipt = { id: 'sr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', items: [{ productId: 'p1', productName: 'صنف', quantity: 20, unitCost: 60 }], totalValue: 1200, paidAmount: 0, notes: '', createdAt: now };
  const invSliced = { id: 'i1', number: '1', customerId: 'c1', customerName: 'عميل', date: '2026-12-02', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500, costAtSale: 60, knownQty: 5, knownCostTotal: 300, costSlices: [{ quantity: 5, unitCost: 60, date: '2026-12-01', receiptId: 'sr1' }] }], subtotal: 500, discount: 0, total: 500, notes: '', createdAt: now, updatedAt: now };
  const invLegacy = { id: 'i2', number: '2', customerId: 'c1', customerName: 'عميل', date: '2026-12-03', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500, costAtSale: 60 }], subtotal: 500, discount: 0, total: 500, notes: '', createdAt: now, updatedAt: now };
  const rrLegacy = { id: 'rr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-04', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 60 }], totalValue: 300, notes: '', createdAt: now };
  const { app, ctx } = await boot({
    products: [prod(5)], stockReceipts: [receipt], invoices: [invSliced, invLegacy],
    representativeReturns: [rrLegacy],
    inventoryLayers: [{ id: 'a', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'sr1', date: '2026-12-01' }]
  });
  let ok: any;
  await app.act(async () => {
    ok = ctx().updateStockReceipt('sr1', { representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', notes: '', paidAmount: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 20, unitCost: 80 }] });
  });
  assert.strictEqual(ok, true);
  const d = savedData();
  // مستهلك ١٥: شريحة ٥ + قديم فاتورة ٥ (ميزانية) + مرتجع مندوب قديم ٥ —
  // الميزانية المشتركة ١٠ بعد الشرائح، فالكل يتسعّر ٨٠ بلا تخصيص مزدوج
  assert.strictEqual(d.invoices[0].items[0].knownCostTotal, 400, 'شريحة الفاتورة 5@80');
  assert.strictEqual(d.invoices[1].items[0].knownCostTotal, 400, 'فاتورة قديمة وسط شرائح اتسعّرت (لا حبس anySlice)');
  assert.strictEqual(d.representativeReturns[0].totalValue, 400, 'مرتجع مندوب قديم 5@80');
  const m = matrix(d);
  assert.deepStrictEqual([m.stock, m.dashboardValue, m.profit, m.rep], [5, 400, 200, 1200],
    `اتساق صفحات بعد تعديل استلام: ${JSON.stringify(m)}`);
  await app.unmount();
}

console.log('PASS E974: نسخ ملفات ما قبل التحديث + هجرات idempotent/مخطط أحدث + تصدير شامل سطح مكتب/هاتف + قديم مختلط موسوم بلا اختراع + FIFO/حذف/تعديل استلام بمصفوفة صفحات');
