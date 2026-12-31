/**
 * Band B (U-02,U-03,U-06,U-07,U-08,U-22,U-24,U-30,U-37,U-42):
 * نسخة شاملة حرفياً بثلاثة أوضاع، استيراد نسخة البرنامج الكبيرة،
 * رفض مسمى للیتيم/المكرر/المعدَّل/المقطوع بلا جزئي، مرساة DAYS
 * بالأقدم، مرآة وصفية وحفظ تفاضلي وسقف/وضع آمن/أرشفة، معاينة أقفال
 * بالاسم، أسماء عربية، أرضية أرقام قديمة.
 * حدود: بيئة Node/jsdom — لا جهاز أندرويد ولا Keystore ولا منتقي ملفات
 * حقيقي؛ مسار الحجم قبل القراءة متغطي بفحص الكود في التقرير.
 */
import assert from 'node:assert';
import { setupDom, makeData, forceNativeForTest } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const storage: any = await import('../../src/db/storage');
const validation: any = await import('../../src/db/importValidation');
const envelope: any = await import('../../src/lib/backupEnvelope');
const mobileLicense: any = await import('../../src/lib/mobileLicense');
const utils: any = await import('../../src/lib/utils');
const archive: any = await import('../../src/lib/archiveData');
const statement: any = await import('../../src/lib/statement');
const passwordLib: any = await import('../../src/lib/password');
const mobileExport: any = await import('../../src/lib/mobileExport');
const atRest: any = await import('../../src/lib/atRestCrypto');

const ls: any = (globalThis as any).localStorage;
const PASSWORD = 'سر-المحل-12345';
const profitHash = await passwordLib.hashPassword(PASSWORD);
const now = new Date().toISOString();
const cust = (id: string, name: string, openingBalance = 0) => ({
  id, name, phone: '', address: '', openingBalance, createdAt: now, updatedAt: now
});
function seedData(overrides: any = {}) {
  const d = makeData({
    customers: [cust('c1', 'عميل أول', 100)],
    products: [{ id: 'p1', name: 'صنف أول', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 7, createdAt: now, updatedAt: now }],
    invoices: [{
      id: 'i1', number: 'INV-261201-0001', customerId: 'c1', customerName: 'عميل أول',
      items: [{ productId: 'p1', productName: 'صنف أول', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
      subtotal: 200, discount: 0, total: 200, date: '2026-12-01', createdAt: now, updatedAt: now
    }],
    collections: [{ id: 'col1', invoiceId: 'i1', customerId: 'c1', customerName: 'عميل أول', amount: 150, date: '2026-12-02', createdAt: now }],
    stockReceipts: [{ id: 'sr1', representativeId: 'r1', representativeName: 'مندوب', items: [{ productId: 'p1', productName: 'صنف أول', quantity: 9, unitCost: 60 }], totalValue: 540, paidAmount: 0, date: '2026-12-01', createdAt: now }],
    representatives: [{ id: 'r1', name: 'مندوب', company: 'شركة', createdAt: now, updatedAt: now, active: true }],
    inventoryLayers: [{ id: 'lay1', productId: 'p1', quantity: 7, unitCost: 60, receiptId: 'sr1', date: '2026-12-01' }],
    ...overrides
  });
  d.settings = {
    name: 'محل الاختبار', phone: '0100', address: '', currency: 'ج.م',
    profitPassword: profitHash, appLockPinHash: 'pbkdf2$pin-hash',
    inviteCode: 'INVITE-1', biometricLockEnabled: true
  };
  d.license = {
    activated: true, type: 'permanent', machineId: 'M1',
    licenseCode: 'CODE-CURRENT', activatedAt: now
  };
  return d;
}
function seedSideState() {
  const sixDaysAgo = Date.now() - 6 * 86400000;
  ls.setItem('agri-plus-days-activation', JSON.stringify({ 'code-days7': sixDaysAgo }));
  ls.setItem('agri-announcements-read', JSON.stringify(['ann-1']));
  ls.setItem('agri-announcements-last-check', '2026-12-29');
  ls.setItem('agri-update-snoozed', JSON.stringify({ version: '1.7.47', until: '2027-01-05' }));
  ls.setItem('agri-update-dismissed', '1.7.47');
  ls.setItem('agri-plus-recovery-2026-12-01', '{"rescue":true}');
  return sixDaysAgo;
}
const anchorAt = seedSideState();
assert.strictEqual(storage.saveData(seedData(), { allowEmpty: true }), true, 'حفظ تأسيسي');
const balanceBefore = statement.customerBalance('c1', storage.loadData());
assert.strictEqual(balanceBefore, 150, 'رصيد: افتتاحي 100 + فاتورة 200 − تحصيل 150');

// ── U-06/U-22/U-07: ثلاثة أوضاع شاملة حرفياً ──
for (const mode of ['plain', 'encrypted', 'plain-json'] as const) {
  const file = await storage.exportBackupFile(mode, { password: PASSWORD });
  assert.ok(!file.includes('عميل أول') || mode === 'plain-json',
    `${mode}: المضغوط/المشفر مش صريح`);
  const preview = await storage.previewImportText(file, PASSWORD);
  assert.strictEqual(preview.success, true, `${mode}: معاينة ناجحة: ${preview.message}`);
  const data = preview.data;
  assert.strictEqual(data.license.licenseCode, 'CODE-CURRENT', `${mode}: التفعيل حرفياً`);
  assert.strictEqual(data.settings.profitPassword, profitHash, `${mode}: كلمة سر الأرباح`);
  assert.strictEqual(data.settings.appLockPinHash, 'pbkdf2$pin-hash', `${mode}: قفل البرنامج`);
  assert.strictEqual(data.settings.inviteCode, 'INVITE-1', `${mode}: كود الدعوة`);
  assert.strictEqual(data.deviceState.daysAnchors['code-days7'], anchorAt, `${mode}: مرساة DAYS`);
  assert.ok(String(data.deviceState.announcements['agri-announcements-read']).includes('ann-1'),
    `${mode}: حالة الإعلانات المقروءة`);
  assert.ok(String(data.deviceState.updateState['agri-update-snoozed']).includes('1.7.47'),
    `${mode}: تأجيل التحديث`);
  assert.ok(data.deviceState.rescueKeys.some((k: string) => k.includes('recovery')),
    `${mode}: مفاتيح الإنقاذ`);
  assert.strictEqual(data.deviceState.rawLocalStorage['agri-plus-recovery-2026-12-01'], undefined,
    `${mode}: محتوى نسخة إنقاذ قديمة ما بيتداخلش (مفتاحها بيسافر فوق)`);
  assert.strictEqual(statement.customerBalance('c1', data), 150, `${mode}: الرصيد في الملف`);
}
// تلقائي: غلاف auto يفك بكلمة السر على جهاز نظيف
{
  const complete = await storage.buildCompleteBackupAsync(storage.loadData());
  const file = await envelope.encodeBackupEnvelope(JSON.stringify(complete),
    { kind: 'auto', profitHash });
  assert.ok(!file.includes('عميل أول') && !file.includes('CODE-CURRENT'), 'auto: لا صريح');
  const decoded = await envelope.decodeBackupEnvelope(file, PASSWORD);
  const data = JSON.parse(decoded.innerJson);
  assert.strictEqual(data.license.licenseCode, 'CODE-CURRENT', 'auto: التفعيل بعد الفك');
  await assert.rejects(envelope.decodeBackupEnvelope(file, 'غلط'),
    /كلمة سر/, 'auto: كلمة غلط رفض مسمى');
  await assert.rejects(
    envelope.encodeBackupEnvelope('{}', { kind: 'auto', profitHash: '' }),
    /كلمة سر/, 'auto بلا كلمة سر برنامج: رفض');
  await assert.rejects(
    envelope.encodeBackupEnvelope('{}', { kind: 'encrypted', profitHash: '', password: 'x' }),
    /كلمة سر/, 'مشفر بلا كلمة سر برنامج: رفض');
}

// ── U-24 + قرار المالك 2026-12-31: تلقائي بلا كلمة سر = عادي كامل
// مع تنبيه؛ وفشل تشفير داخلي = تحذير مسجل ──
{
  const writes: string[] = [];
  const orig = { ...mobileExport.mobileBackupFs };
  const fsStore = new Map<string, string>();
  mobileExport.mobileBackupFs.writeFile = async (o: any) => { writes.push(o.path); fsStore.set(o.path, String(o.data)); };
  mobileExport.mobileBackupFs.appendFile = async (o: any) => { fsStore.set(o.path, (fsStore.get(o.path) || '') + String(o.data)); };
  mobileExport.mobileBackupFs.rename = async (o: any) => { fsStore.set(o.to, fsStore.get(o.from) || ''); fsStore.delete(o.from); };
  mobileExport.mobileBackupFs.readFile = async (o: any) => ({ data: fsStore.get(o.path) ?? '' });
  mobileExport.mobileBackupFs.readdir = async () => ({ files: [...fsStore.keys()].map(name => ({ name: name.split('/').pop() })) });
  mobileExport.mobileBackupFs.deleteFile = async (o: any) => { fsStore.delete(o.path); };
  const plain = await mobileExport.autoBackupMobileIfNeeded('{}', '2026-12-29', undefined);
  assert.strictEqual(plain.ok, true, 'تلقائي بلا كلمة سر: عادي بقرار المالك');
  assert.strictEqual(plain.plainWithoutPassword, true, 'ومعلّم عادي');
  assert.ok(String(plain.message).includes('من غير كلمة مرور'), 'وتنبيه صريح');
  assert.ok([...fsStore.keys()].some(k => k.endsWith('backup-2026-12-29.json')),
    'والملف النهائي اتكتب ذريًا');
  Object.assign(mobileExport.mobileBackupFs, orig);
  atRest.noteEncryptionUnavailable('guard');
  assert.ok(atRest.getEncryptionWarning()?.message.includes('Keystore'),
    'تحذير التشفير ثابت ومسجل');
  atRest.clearEncryptionWarning();
}

// ── U-02: معدَّل/مقطوع يترفض بلا جزئي ──
{
  const file = await storage.exportBackupFile('plain');
  const parsed = JSON.parse(file);
  const tampered = JSON.stringify({
    ...parsed,
    chunks: parsed.chunks.map((c: string, i: number) => i === 0 ? (c[0] === 'A' ? 'B' : 'A') + c.slice(1) : c)
  });
  const truncated = file.slice(0, Math.floor(file.length / 2));
  for (const bad of [tampered, truncated]) {
    const res = await storage.importFromJSON(bad, { acknowledgeMissing: true, acknowledgeLocks: true });
    assert.strictEqual(res.success, false, 'معدَّل/مقطوع مرفوض');
    assert.strictEqual(storage.loadData().invoices.length, 1, 'بلا استيراد جزئي');
    assert.strictEqual(statement.customerBalance('c1', storage.loadData()), 150, 'الرصيد ما اتلمسش');
  }
  assert.strictEqual(validation.importFileTooLarge(300 * 1024 * 1024), true,
    'ملف أجنبي ضخم فوق السقف يترفض قبل القراءة');
  assert.strictEqual(validation.importFileTooLarge(40 * 1024 * 1024), false,
    'نسخة 50 ألف فاتورة المضغوطة ما بتترفضش بالحجم');
}

// ── U-03/U-37: طبقة يتيمة رفض مسمى بالعربي ──
{
  const orphan = seedData({
    inventoryLayers: [{ id: 'layX', quantity: 3, unitCost: 100, receiptId: 'stock-opening', date: '2026-12-01' }]
  });
  const problems = validation.validateImportData(orphan);
  assert.ok(problems.some((p: any) => String(p.message).includes('يتيمة بلا صنف')
    && String(p.message).includes('300')), 'يتيمة بلا صنف: رفض مسمى بقيمتها 300');
  const absent = seedData({
    inventoryLayers: [{ id: 'layY', productId: 'ghost', quantity: 1, unitCost: 10, receiptId: 'r', date: '2026-12-01' }]
  });
  assert.ok(validation.validateImportData(absent)
    .some((p: any) => String(p.message).includes('ghost')), 'صنف غائب: رفض مسمى');
  assert.strictEqual(validation.validateImportData(seedData()).length, 0, 'السليم يعدّي');
  const preview = storage.previewImportData(orphan);
  assert.strictEqual(preview.success, false, 'معاينة اليتيمة مرفوضة');
  assert.ok(!preview.message.includes('inventoryLayers'), 'U-37: لا مفاتيح إنجليزية للمستخدم');
}

// ── U-42: رقم فاتورة مكرر + أرضية صيغ قديمة ──
{
  const dup = seedData();
  dup.invoices = [dup.invoices[0], { ...dup.invoices[0], id: 'i2' }];
  const problems = validation.validateImportData(dup);
  assert.ok(problems.some((p: any) => String(p.message).includes('INV-261201-0001')
    && String(p.message).includes('مكرر')), 'مكرر مرفوض باسمه');
  assert.strictEqual(
    utils.generateInvoiceNumber(['261201-7', 'INV-20261201-9', 'INV-261201-0001'], '2026-12-01'),
    'INV-261201-0010', 'أرضية الصيغ القديمة: اللي بعده 10');
}

// ── U-07: دمج DAYS بالأقدم ولا يتجاوز الآن ──
{
  const merged = await mobileLicense.mergeDaysAnchors(
    { 'code-days7': Date.now(), 'code-future': Date.now() + 86400000 });
  assert.strictEqual(merged['code-days7'], anchorAt, 'الأقدم يكسب — DAYS7 يفضل يوم');
  assert.ok(merged['code-future'] <= Date.now(), 'المستقبل يتقص للآن');
}

// ── U-30 + قاعدة المالك: أقفال بالاسم، تفعيل حالي يفضل ──
{
  const incoming = seedData();
  incoming.settings = { name: 'محل تاني', currency: 'ج.م', profitPassword: '', inviteCode: '' };
  incoming.license = { activated: true, type: 'yearly', machineId: 'M2', licenseCode: 'CODE-OTHER' };
  incoming.deviceState = { rawLocalStorage: {} };
  const locks = storage.describeLockChanges(incoming, storage.loadData());
  const joined = locks.join('\n');
  for (const name of ['كلمة مرور الأرباح', 'قفل البرنامج', 'كود الدعوة', 'التفعيل']) {
    assert.ok(joined.includes(name), `قفل مسمى في المعاينة: ${name}`);
  }
  const noAck = await storage.importFromData(JSON.parse(JSON.stringify(incoming)), {});
  assert.strictEqual(noAck.success, false, 'بلا إقرار أقفال: وقف');
  assert.ok(noAck.lockChanges?.length, 'والأقفال مرجعة بالاسم');
  const res = await storage.importFromData(JSON.parse(JSON.stringify(incoming)),
    { acknowledgeMissing: true, acknowledgeLocks: true });
  assert.strictEqual(res.success, true, `استيراد بإقرار: ${res.message}`);
  const after = storage.loadData();
  assert.strictEqual(after.license.licenseCode, 'CODE-CURRENT', 'تفعيل الجهاز الحالي فضل');
  assert.strictEqual(after.license.pendingLicenseCode, 'CODE-OTHER', 'كود الملف معلّق');
  assert.strictEqual(after.settings.profitPassword, profitHash, 'كلمة أرباح فارغة في الملف ما تمسحش الحالية (PDF-5)');
  // رجوع لحالة الاختبار
  assert.strictEqual(storage.saveData(seedData(), { allowEmpty: true, allowStaleWrite: true }), true);
  seedSideState();
}

// ── U-08: سقف/وضع آمن/أرشفة ──
{
  const big = seedData({
    invoices: Array.from({ length: 200001 }, (_, i) => ({ id: `b${i}`, number: `INV-${i}`, date: '2026-01-01', total: 1, items: [] }))
  });
  assert.strictEqual(storage.getDataCeilingState(big).level, 'safe', 'سقف آمن عند 200 ألف');
  const warn = seedData({
    invoices: Array.from({ length: 80001 }, (_, i) => ({ id: `w${i}`, number: `INV-${i}`, date: '2026-01-01', total: 1, items: [] }))
  });
  assert.strictEqual(storage.getDataCeilingState(warn).level, 'warn', 'تحذير قبل السقف');
  const old = seedData({
    invoices: [
      { id: 'old1', number: 'INV-250101-0005', customerId: 'c1', customerName: 'عميل أول', items: [], subtotal: 500, discount: 0, total: 500, date: '2025-06-01', createdAt: now, updatedAt: now },
      { id: 'old2', number: 'INV-250102-0006', customerId: 'c1', customerName: 'عميل أول', items: [], subtotal: 300, discount: 0, total: 300, date: '2025-06-02', createdAt: now, updatedAt: now }
    ],
    collections: [
      { id: 'oc1', invoiceId: 'old1', customerId: 'c1', amount: 500, date: '2025-06-03', createdAt: now },
      { id: 'oc2', invoiceId: 'old2', customerId: 'c1', amount: 100, date: '2026-02-01', createdAt: now }
    ]
  });
  const before = statement.customerBalance('c1', old);
  const plan = archive.planArchive(old, '2026-01-01');
  assert.strictEqual(plan.counts.invoices, 1, 'فاتورة مربوطة بتحصيل لاحق تفضل');
  assert.strictEqual(statement.customerBalance('c1', plan.remaining), before,
    'رصيد العميل بعد الأرشفة بالظبط');
  assert.strictEqual(plan.remaining.settings.invoiceSeq['250101'], 5, 'أرضية العدّاد محفوظة');
}

// ── U-08: مرآة وصفية على الهاتف ──
{
  await forceNativeForTest(true);
  try {
    assert.strictEqual(storage.saveData(seedData(), { allowEmpty: true, allowStaleWrite: true }), true);
    const mirror = String(ls.getItem('agri-plus-data') || '');
    const parsed = JSON.parse(mirror);
    assert.strictEqual(parsed.__agriMirrorMeta, 1, 'مرآة وصفية');
    assert.ok(mirror.length <= 1024 * 1024, 'مرآة ≤ 1MB');
    assert.ok(!mirror.includes('عميل أول') && !mirror.includes(profitHash)
      && !mirror.includes('CODE-CURRENT'), 'لا صفوف محل ولا أسرار في المرآة');
    assert.strictEqual(parsed.counts.invoices, 1, 'أعداد المرآة صح');
  } finally {
    await forceNativeForTest(false);
    storage.saveData(seedData(), { allowEmpty: true, allowStaleWrite: true });
  }
}

// ── U-08: حفظ تفاضلي — قسم متغيّر بس يتكتب ──
{
  await forceNativeForTest(true);
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE app_data (id INTEGER PRIMARY KEY CHECK (id = 1),
      json_blob TEXT NOT NULL, updated_at TEXT, write_token TEXT);`);
    const cap: any = await import('../../src/db/capacitorDb');
    cap.capacitorDbIo.getConnection = async () => ({
      query: async (sql: string) => ({ values: db.prepare(sql).all() }),
      run: async (sql: string, params: any[]) => ({ changes: { changes: db.prepare(sql).run(...params).changes } }),
      execute: async (sql: string) => { db.exec(sql); }
    });
    const base = seedData({
      invoices: Array.from({ length: 5000 }, (_, i) => ({
        id: `d${i}`, number: `INV-${i}`, customerId: 'c1', items: [],
        subtotal: 10, discount: 0, total: 10, date: '2026-01-01', createdAt: now, updatedAt: now
      }))
    });
    base.savedAt = new Date().toISOString(); base.writeToken = 'diff-1'; base.revision = 1;
    await cap.saveToCapacitor(JSON.stringify(base), { allowStaleWrite: true });
    const first = cap.getLastDifferentialSaveStats();
    assert.ok(first.changedSections.length > 5, 'أول حفظة تكتب الأقسام (ترحيل)');
    const changed = JSON.parse(JSON.stringify(base));
    changed.invoices[0].total = 11;
    changed.savedAt = new Date(Date.now() + 1000).toISOString();
    changed.writeToken = 'diff-2'; changed.revision = 2;
    await cap.saveToCapacitor(JSON.stringify(changed));
    const second = cap.getLastDifferentialSaveStats();
    assert.deepStrictEqual(second.changedSections.sort(), ['__meta__', 'invoices@0'],
      'حفظة تانية: كتلة الفواتير المتغيّرة وmeta بس');
    const loaded = JSON.parse(await cap.loadFromCapacitor());
    assert.strictEqual(loaded.invoices.length, 5000, 'التحميل من الأقسام كامل');
    assert.strictEqual(loaded.invoices[0].total, 11, 'التغيير وصل');
  } finally {
    await forceNativeForTest(false);
  }
}

console.log('PASS e1000 Band B: ثلاثة أوضاع شاملة · رفض مسمى بلا جزئي · DAYS بالأقدم · أقفال بالاسم وتفعيل حالي · سقف/أرشفة/مرآة وصفية');
