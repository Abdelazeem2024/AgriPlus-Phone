/**
 * إصلاح عيوب المراجع المستقل على 1.7.47 (merged):
 * ١) حرجة: auto/يومية/أمان/إعدادات — الهيدر ملح تجزئة بس، مادة
 *    المفتاح من الكلمة المكتوبة؛ مهاجم بمعلومات الهيدر بس بيفشل،
 *    صح ينجح وغلط/بلا كلمة يفشل، بلا كلمة/افتراضية رفض بلا صريح،
 *    والصيغة القديمة الحاملة للتجزئة بتتقبل استيراداً بس (مكشوفة).
 * ٢) عالية: استيراد أقدم ما بيصفّرش محاولات الأرباح/قفلها ولا يُحيي
 *    كود مطوّر مستعمل، والمسودة العابرة خاصة بالجهاز: مش في التصدير
 *    والاستيراد ما بيمسحهاش ولا بيدهسها؛ فئات/أرشيف/فهرس أمان اتحاد.
 * ٣) متوسطة: بنود/أقسام غير قائمة رفض مسمى بالعربي بلا انهيار خام.
 * ٤) منخفضة: رقم فاتورة مكرر بمسافات/حالة، inert على قفل، مسافة
 *    خارجية حول كود المطوّر مرفوضة (الشكل الحرفي).
 * حدود: Node/jsdom — لا جهاز أندرويد ولا Keystore حقيقي.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, makeData } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const storage: any = await import('../../src/db/storage');
const validation: any = await import('../../src/db/importValidation');
const envelope: any = await import('../../src/lib/backupEnvelope');
const passwordLib: any = await import('../../src/lib/password');
const mobileExport: any = await import('../../src/lib/mobileExport');
const gate: any = await import('../../src/lib/profitGate');
const rec: any = await import('../../src/lib/profitRecovery');

const ls: any = (globalThis as any).localStorage;
const PASSWORD = 'سر-المحل-98765';
const profitHash = await passwordLib.hashPassword(PASSWORD);
const [, hashSalt, hashHex] = profitHash.split('$');
const now = new Date().toISOString();

function seedData(overrides: any = {}) {
  const d = makeData({
    customers: [{ id: 'c1', name: 'عميل أول', phone: '', address: '', openingBalance: 100, createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'صنف أول', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 7, createdAt: now, updatedAt: now }],
    invoices: [{
      id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'عميل أول',
      items: [{ productId: 'p1', productName: 'صنف أول', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }],
      subtotal: 200, discount: 0, total: 200, date: '2026-12-01', createdAt: now, updatedAt: now
    }],
    ...overrides
  });
  d.settings = { name: 'محل الاختبار', phone: '', address: '', currency: 'ج.م', profitPassword: profitHash };
  d.license = { activated: true, type: 'permanent', machineId: 'M1', licenseCode: 'CODE-CURRENT', activatedAt: now };
  return d;
}
assert.strictEqual(storage.saveData(seedData(), { allowEmpty: true }), true, 'حفظ تأسيسي');

/** مهاجم معاه الملف بس: بيجرّب كل قيمة نصية في الهيدر كمادة مفتاح */
async function attackerWithHeaderOnly(file: string): Promise<boolean> {
  const parsed = JSON.parse(file);
  const e = parsed.encryption;
  assert.ok(e, 'مهاجم: فيه تشفير أصلاً');
  const candidates = new Set<string>();
  for (const v of Object.values(e)) if (typeof v === 'string') candidates.add(v);
  for (const v of Object.values(parsed)) if (typeof v === 'string') candidates.add(v);
  if (e.profitHashSalt) candidates.add(`pbkdf2$${e.profitHashSalt}$`);
  const payload = Uint8Array.from(atob(parsed.chunks.join('')), c => c.charCodeAt(0));
  const salt = Uint8Array.from(atob(e.salt), c => c.charCodeAt(0));
  const iv = Uint8Array.from(atob(e.iv), c => c.charCodeAt(0));
  for (const material of candidates) {
    try {
      const base = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(material), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: e.iterations, hash: 'SHA-256' },
        base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, payload);
      return true; // فك بلا كلمة سر = العيب رجع
    } catch { /* متوقع */ }
  }
  return false;
}

async function assertAutoSealed(file: string, label: string) {
  const parsed = JSON.parse(file);
  assert.strictEqual(parsed.kind, 'auto', `${label}: نمط auto`);
  assert.strictEqual(parsed.encryption.profitHash, undefined,
    `${label}: مفيش تجزئة كاملة في الهيدر`);
  assert.strictEqual(parsed.encryption.profitHashSalt, hashSalt,
    `${label}: الهيدر شايل ملح التجزئة بس`);
  assert.ok(!file.includes(profitHash) && !file.includes(hashHex),
    `${label}: لا التجزئة ولا جزؤها السري في نص الملف`);
  assert.ok(!file.includes(PASSWORD) && !file.includes('عميل أول'),
    `${label}: لا كلمة ولا بيانات صريحة`);
  assert.strictEqual(await attackerWithHeaderOnly(file), false,
    `${label}: مهاجم بمعلومات الهيدر بس بيفشل`);
  const decoded = await envelope.decodeBackupEnvelope(file, PASSWORD);
  assert.ok(decoded.innerJson.includes('عميل أول') || decoded.innerJson.includes('سر-يومي'),
    `${label}: كلمة صحيحة تفك`);
  await assert.rejects(envelope.decodeBackupEnvelope(file, 'غلط-تماماً'),
    /كلمة سر/, `${label}: كلمة غلط رفض مسمى`);
  await assert.rejects(envelope.decodeBackupEnvelope(file),
    /كلمة سر/, `${label}: بلا كلمة رفض مسمى`);
}

// ── ١أ) تصدير auto من مسار الإعدادات (exportBackupFile) ──
await assertAutoSealed(await storage.exportBackupFile('auto', { data: seedData() }), 'إعدادات auto');

// ── ١ب) النسخة اليومية التلقائية ──
{
  const writes = new Map<string, string>();
  const orig = { ...mobileExport.mobileBackupFs };
  // محاكاة نظام ملفات كاملة بمعنى Capacitor: الكتابة الذرية الحالية
  // (مؤقت + appendFile بالأجزاء + تحقق + rename للنهائي) لازم تتمثل
  // كلها، وإلا وقعت append/rename على التنفيذ الحقيقي غير المتاح هنا.
  mobileExport.mobileBackupFs.writeFile = async (o: any) => { writes.set(o.path, o.data); };
  mobileExport.mobileBackupFs.appendFile = async (o: any) => {
    writes.set(o.path, (writes.get(o.path) ?? '') + o.data);
  };
  mobileExport.mobileBackupFs.readFile = async (o: any) => {
    if (!writes.has(o.path)) throw new Error(`readFile: ${o.path} غير موجود`);
    return { data: writes.get(o.path) };
  };
  mobileExport.mobileBackupFs.readdir = async (o: any) => ({
    files: [...writes.keys()]
      .filter(p => p.startsWith(`${o.path}/`))
      .map(p => ({ name: p.slice(o.path.length + 1) }))
  });
  mobileExport.mobileBackupFs.deleteFile = async (o: any) => {
    if (!writes.delete(o.path)) throw new Error(`deleteFile: ${o.path} غير موجود`);
  };
  mobileExport.mobileBackupFs.rename = async (o: any) => {
    if (!writes.has(o.from)) throw new Error(`rename: ${o.from} غير موجود`);
    writes.set(o.to, writes.get(o.from)!);
    writes.delete(o.from);
  };
  const complete = JSON.stringify(await storage.buildCompleteBackupAsync(seedData()));
  const res = await mobileExport.autoBackupMobileIfNeeded(complete, '2026-12-29', profitHash);
  assert.strictEqual(res.ok, true, `يومية: اتعملت (${res.message || ''})`);
  assert.strictEqual(writes.size, 1, 'يومية: ملف واحد');
  assert.ok(![...writes.keys()].some(p => p.endsWith('.tmp')),
    'يومية: لا مؤقت باقي بعد إعادة التسمية للنهائي');
  await assertAutoSealed([...writes.values()][0], 'يومية');
  // بلا كلمة: عادية كاملة معلنة (قرار المالك 2026-12-31)؛
  // افتراضية: رفض — كلمة معروفة ما تشفّرش أبدًا وبلا ملف
  writes.clear();
  const noPw = await mobileExport.autoBackupMobileIfNeeded(complete, '2026-12-30', undefined);
  assert.strictEqual(noPw.ok, true, 'يومية بلا كلمة سر: عادية بقرار المالك');
  assert.strictEqual(noPw.plainWithoutPassword, true, 'ومعلّمة عادية');
  assert.ok(String(noPw.message).includes('من غير كلمة مرور'), 'وتنبيه صريح');
  assert.strictEqual(writes.size, 1, 'يومية عادية: ملف واحد نهائي');
  writes.clear();
  const defaultHash = await passwordLib.hashPassword('1234');
  const defPw = await mobileExport.autoBackupMobileIfNeeded(complete, '2026-12-30', defaultHash);
  assert.strictEqual(defPw.ok, false, 'يومية بكلمة افتراضية: رفض');
  assert.strictEqual(writes.size, 0, 'يومية مرفوضة: ولا ملف اتكتب');
  Object.assign(mobileExport.mobileBackupFs, orig);
}

// ── ١ج) نسخة أمان قبل استيراد/مسح ──
{
  const res = await storage.writeSafetyBackup('pre-import', seedData());
  assert.strictEqual(res.ok, true, `أمان: اتعملت (${res.message || ''})`);
  const snapshot = ls.getItem(res.key);
  assert.ok(snapshot, 'أمان: لقطة موجودة');
  await assertAutoSealed(snapshot, 'أمان');
  // بلا كلمة سر: حماية جهاز داخلية، مش صريح أبداً
  const noPwData = seedData();
  noPwData.settings = { ...noPwData.settings, profitPassword: '' };
  const res2 = await storage.writeSafetyBackup('pre-wipe', noPwData);
  assert.strictEqual(res2.ok, true, 'أمان بلا كلمة: اتعملت بحماية داخلية');
  const snap2 = String(ls.getItem(res2.key) || '');
  // هاتف: Keystore أو رفض. ويب/سطح مكتب (بيئة الحارس): داخلي مجرّد
  // الأسرار بتحذير مسجل — الأسرار ممنوعة صريحة في كل طريق.
  assert.ok(snap2 && !snap2.includes('CODE-CURRENT') && !snap2.includes(profitHash),
    'أمان بلا كلمة: لا أسرار صريحة');
  // افتراضية: نفس طريق بلا كلمة، مش auto بكلمة معروفة
  const defData = seedData();
  defData.settings = { ...defData.settings, profitPassword: '1234' };
  const res3 = await storage.writeSafetyBackup('pre-wipe', defData);
  assert.strictEqual(res3.ok, true, 'أمان بافتراضية: حماية داخلية');
  const snap3 = String(ls.getItem(res3.key) || '');
  assert.ok(snap3 && !snap3.includes('CODE-CURRENT'), 'أمان بافتراضية: لا أسرار صريحة');
  assert.ok(!snap3.includes('"kind":"auto"'), 'أمان بافتراضية: مش auto بكلمة معروفة');
}

// ── ١د) صيغة قديمة مكشوفة: قبول استيراد للتوافق بس، وبكلمة مكتوبة ──
{
  const file = await envelope.encodeBackupEnvelope('{"shop":"سر-يومي"}', { kind: 'auto', profitHash });
  const old = JSON.parse(file);
  delete old.encryption.profitHashSalt;
  old.encryption.profitHash = profitHash; // شكل ما قبل الإصلاح حرفياً
  const oldFile = JSON.stringify(old);
  const decoded = await envelope.decodeBackupEnvelope(oldFile, PASSWORD);
  assert.strictEqual(decoded.innerJson, '{"shop":"سر-يومي"}', 'قديم: كلمة صحيحة تفك (توافق)');
  await assert.rejects(envelope.decodeBackupEnvelope(oldFile, 'غلط'), /كلمة سر/, 'قديم: غلط يفشل');
  await assert.rejects(envelope.decodeBackupEnvelope(oldFile), /كلمة سر/, 'قديم: بلا كلمة يفشل');
}

// ── ١هـ) كلمة قديمة صريحة / افتراضية / مشفر عادي ──
{
  const legacyPw = 'كلمة-قديمة-12345';
  const file = await envelope.encodeBackupEnvelope('{"shop":"سر-يومي"}',
    { kind: 'auto', profitHash: legacyPw });
  const parsed = JSON.parse(file);
  assert.strictEqual(parsed.encryption.profitHash, undefined, 'صريحة قديمة: مش في الهيدر');
  assert.ok(parsed.encryption.profitHashSalt, 'صريحة قديمة: ملح بس في الهيدر');
  assert.ok(!file.includes(legacyPw), 'صريحة قديمة: الكلمة مش في نص الملف');
  assert.strictEqual(await attackerWithHeaderOnly(file), false, 'صريحة قديمة: مهاجم هيدر يفشل');
  assert.strictEqual((await envelope.decodeBackupEnvelope(file, legacyPw)).innerJson,
    '{"shop":"سر-يومي"}', 'صريحة قديمة: كتابتها تفك');
  await assert.rejects(envelope.decodeBackupEnvelope(file, 'غلط'), /كلمة سر/, 'صريحة قديمة: غلط يفشل');
  await assert.rejects(
    envelope.encodeBackupEnvelope('{}', { kind: 'auto', profitHash: '1234' }),
    /افتراضية/, 'auto بافتراضية صريحة: رفض مسمى');
  await assert.rejects(
    envelope.encodeBackupEnvelope('{}', { kind: 'encrypted', password: '1234', profitHash: '1234' }),
    /افتراضية/, 'مشفر بافتراضية: رفض مسمى');
  await assert.rejects(
    envelope.encodeBackupEnvelope('{}', { kind: 'auto', profitHash: '' }),
    /كلمة سر/, 'auto بلا كلمة: رفض مسمى');
  const enc = await envelope.encodeBackupEnvelope('{"shop":"سر-يومي"}',
    { kind: 'encrypted', password: PASSWORD, profitHash });
  const encParsed = JSON.parse(enc);
  assert.strictEqual(encParsed.encryption.profitHash, undefined, 'مشفر: لا تجزئة في الهيدر');
  assert.strictEqual(encParsed.encryption.profitHashSalt, undefined, 'مشفر: لا ملح تجزئة في الهيدر');
  assert.strictEqual(await attackerWithHeaderOnly(enc), false, 'مشفر: مهاجم هيدر يفشل');
  assert.strictEqual((await envelope.decodeBackupEnvelope(enc, PASSWORD)).innerJson,
    '{"shop":"سر-يومي"}', 'مشفر: صح يفك');
}

// ── ٢) استيراد أقدم: محاولات/مسودة/فئات/أرشيف/فهرس أمان ──
{
  const todayKey = gate.profitLocalDateKey();
  const lockedUntil = Date.now() + 3600000;
  ls.setItem('agri-profit-attempts', JSON.stringify(
    { fails: 5, lockedUntil, devUsedDates: [todayKey] }));
  ls.setItem('agri-plus-invoice-draft-v1', 'مسودة-حالية-مشفّرة');
  ls.setItem('agri-plus-invoice-draft-key-v1', 'مفتاح-مسودة-حالي');
  ls.setItem('agri-expense-custom-categories', JSON.stringify(['حالية']));
  ls.setItem('agri-plus-audit-archive', JSON.stringify(
    { entries: [{ id: 'a-new', timestamp: '2026-12-29T10:00:00.000Z' }], droppedCount: 2, droppedThrough: null, lastDroppedAt: null }));
  ls.setItem('agri-safety-index-v2', JSON.stringify(
    [{ key: 'agri-plus-pre-import-x', kind: 'pre-import', at: now, bytes: 10, file: 'agri-safety/pre-import-x.json' }]));

  // المسودة مش في أي تصدير شامل
  const ds = storage.collectDeviceState();
  for (const k of storage.DEVICE_LOCAL_TRANSIENT_KEYS) {
    assert.strictEqual(ds.rawLocalStorage[k], undefined, `مسودة: ${k} بره الجمع`);
    assert.ok(storage.DEVICE_STATE_NAMED_EXCEPTIONS.includes(k), `مسودة: ${k} استثناء مسمى`);
  }
  const completeJson = JSON.stringify(await storage.buildCompleteBackupAsync(seedData()));
  assert.ok(!completeJson.includes('مسودة-حالية-مشفّرة')
    && !completeJson.includes('مفتاح-مسودة-حالي'), 'مسودة ومفتاحها مش في الشامل');

  // ملف أقدم: محاولات صفر، فئات/أرشيف أقدم، مسودة غريبة، خام يدهس الكل
  await storage.applyDeviceState({
    profitAttempts: { fails: 0, lockedUntil: 0, devUsedDates: [] },
    expenseCustomCategories: ['قديمة'],
    auditArchive: [{ id: 'a-old', timestamp: '2026-12-01T10:00:00.000Z' }],
    rawLocalStorage: {
      'agri-profit-attempts': JSON.stringify({ fails: 0, lockedUntil: 0, devUsedDates: [] }),
      'agri-expense-custom-categories': JSON.stringify(['قديمة-خام']),
      'agri-plus-audit-archive': JSON.stringify([{ id: 'a-old-raw', timestamp: '2026-12-02T10:00:00.000Z' }]),
      'agri-plus-invoice-draft-v1': 'مسودة-ملف-أقدم',
      'agri-plus-invoice-draft-key-v1': 'مفتاح-ملف-أقدم',
      'agri-safety-index-v2': '[]',
      darkMode: 'true'
    }
  });
  const attempts = gate.readProfitAttemptState();
  assert.strictEqual(attempts.fails, 5, 'محاولات: الأشد فضل، ما اتصفّرش');
  assert.strictEqual(attempts.lockedUntil, lockedUntil, 'قفل المحاولات: فضل');
  assert.ok(attempts.devUsedDates.includes(todayKey), 'كود مطوّر مستعمل: ما رجعش صالح');
  assert.strictEqual(ls.getItem('agri-plus-invoice-draft-v1'), 'مسودة-حالية-مشفّرة',
    'مسودة حالية: ما اتدهستش');
  assert.strictEqual(ls.getItem('agri-plus-invoice-draft-key-v1'), 'مفتاح-مسودة-حالي',
    'مفتاح مسودة حالي: ما اتدهسش');
  const cats = JSON.parse(ls.getItem('agri-expense-custom-categories'));
  for (const c of ['حالية', 'قديمة', 'قديمة-خام']) assert.ok(cats.includes(c), `فئات اتحاد: ${c}`);
  const archiveIds = storage.readAuditArchive().map((r: any) => r.id);
  for (const id of ['a-new', 'a-old', 'a-old-raw']) assert.ok(archiveIds.includes(id), `أرشيف اتحاد: ${id}`);
  assert.ok(String(ls.getItem('agri-safety-index-v2')).includes('pre-import-x'),
    'فهرس أمان حالي: ما اتدهسش');
  assert.strictEqual(ls.getItem('darkMode'), 'true', 'خام عادي لسه بيستبدل');

  // ملف أقدم بلا المفاتيح أصلاً: غيابها ما يمسحش الحالي
  await storage.applyDeviceState({ rawLocalStorage: {} });
  assert.strictEqual(gate.readProfitAttemptState().fails, 5, 'غياب المحاولات: ما اتمسحتش');
  assert.strictEqual(ls.getItem('agri-plus-invoice-draft-v1'), 'مسودة-حالية-مشفّرة',
    'غياب المسودة: ما اتمسحتش');
  assert.ok(JSON.parse(ls.getItem('agri-expense-custom-categories')).includes('حالية'),
    'غياب الفئات: ما اتمسحتش');
  assert.ok(storage.readAuditArchive().some((r: any) => r.id === 'a-new'),
    'غياب الأرشيف: ما اتمسحش');

  // جهاز نظيف: الخام وحده بيرجع المحاولات/الفئات/الأرشيف — والمسودة لا
  ls.setItem('agri-profit-attempts', JSON.stringify({ fails: 0, lockedUntil: 0, devUsedDates: [] }));
  ls.removeItem('agri-expense-custom-categories');
  ls.removeItem('agri-plus-audit-archive');
  ls.removeItem('agri-plus-invoice-draft-v1');
  ls.removeItem('agri-plus-invoice-draft-key-v1');
  await storage.applyDeviceState({
    rawLocalStorage: {
      'agri-profit-attempts': JSON.stringify({ fails: 3, lockedUntil: 0, devUsedDates: [todayKey] }),
      'agri-expense-custom-categories': JSON.stringify(['راجعة']),
      'agri-plus-audit-archive': JSON.stringify([{ id: 'a-back', timestamp: '2026-12-03T10:00:00.000Z' }]),
      'agri-plus-invoice-draft-v1': 'مسودة-ملف',
      'agri-plus-invoice-draft-key-v1': 'مفتاح-ملف'
    }
  });
  assert.strictEqual(gate.readProfitAttemptState().fails, 3, 'نظيف: محاولات رجعت من الخام');
  assert.ok(gate.readProfitAttemptState().devUsedDates.includes(todayKey), 'نظيف: تاريخ كود رجع');
  assert.ok(JSON.parse(ls.getItem('agri-expense-custom-categories')).includes('راجعة'),
    'نظيف: فئات رجعت من الخام');
  assert.ok(storage.readAuditArchive().some((r: any) => r.id === 'a-back'),
    'نظيف: أرشيف رجع من الخام');
  assert.strictEqual(ls.getItem('agri-plus-invoice-draft-v1'), null,
    'نظيف: مسودة ملف ما بتتزرعش (خاصة بجهازها)');
  assert.strictEqual(ls.getItem('agri-plus-invoice-draft-key-v1'), null,
    'نظيف: مفتاح مسودة ملف ما بيتزرعش');
}

// ── ٣) بنود/أقسام غير قائمة: رفض مسمى بالعربي بلا انهيار ──
{
  const badShapes: any[] = ['x', { a: 1 }, 42, true];
  const itemSections: Array<[string, any]> = [
    ['invoices', { id: 'i9', number: 'INV-9', customerId: 'c1', date: '2026-12-01', total: 10 }],
    ['returns', { id: 'r9', customerId: 'c1', date: '2026-12-01', total: 10 }],
    ['stockReceipts', { id: 's9', representativeId: 'rep1', date: '2026-12-01', totalValue: 10 }],
    ['representativeReturns', { id: 'rr9', representativeId: 'rep1', date: '2026-12-01', totalValue: 10 }]
  ];
  for (const [section, row] of itemSections) {
    for (const shape of badShapes) {
      const data = seedData({ representatives: [{ id: 'rep1', name: 'مندوب', createdAt: now, updatedAt: now }] });
      data[section] = [{ ...row, items: shape }];
      const problems = validation.validateImportData(data); // ما يرميش
      assert.ok(problems.some((p: any) => String(p.message).includes('البنود')
        && String(p.message).includes('مش قائمة')),
        `${section}.items=${JSON.stringify(shape)}: رفض مسمى بالعربي`);
      assert.ok(!problems.some((p: any) => /forEach|is not a function/.test(String(p.message))),
        `${section}: لا إنجليزي خام`);
    }
  }
  for (const shape of badShapes) {
    const data = seedData({
      openingStockDocs: [{ id: 'o9', lines: shape, adjustments: shape }]
    });
    const problems = validation.validateImportData(data);
    assert.ok(problems.some((p: any) => String(p.message).includes('سطور أول المدة')
      && String(p.message).includes('مش قائمة')), 'أول مدة lines: رفض مسمى');
    assert.ok(problems.some((p: any) => String(p.message).includes('تسويات')
      && String(p.message).includes('مش قائمة')), 'أول مدة adjustments: رفض مسمى');
    const adjData = seedData({
      openingStockDocs: [{
        id: 'o9',
        lines: [{ productId: 'p1', quantity: 1, unitCost: 10 }],
        adjustments: [{ lines: shape, stocktake: shape }]
      }]
    });
    const adjProblems = validation.validateImportData(adjData);
    assert.ok(adjProblems.some((p: any) => String(p.message).includes('سطور التسوية')),
      'تسوية lines: رفض مسمى');
    assert.ok(adjProblems.some((p: any) => String(p.message).includes('سطور الجرد')),
      'تسوية stocktake: رفض مسمى');
  }
  for (const section of ['invoices', 'returns', 'stockReceipts', 'products', 'expenses']) {
    const data = seedData();
    data[section] = 'x';
    const problems = validation.validateImportData(data);
    assert.ok(problems.some((p: any) => String(p.message).includes('مش قائمة')),
      `قسم ${section} غير قائمة: رفض مسمى`);
  }
  // المعاينة نفسها: رسالة عربية، لا نص استثناء إنجليزي
  const bad = seedData();
  bad.invoices = [{ ...bad.invoices[0], items: 'x' }];
  const preview = await storage.previewImportText(JSON.stringify(bad));
  assert.strictEqual(preview.success, false, 'معاينة بنود نص: مرفوضة');
  assert.ok(preview.message.includes('البنود'), 'معاينة: البنود مسماة بالعربي');
  assert.ok(!/forEach|is not a function|TypeError/.test(preview.message),
    'معاينة: لا إنجليزي خام');
}

// ── ٤أ) رقم فاتورة مكرر بمسافات/حالة أحرف ──
{
  const dup = seedData();
  dup.invoices = [dup.invoices[0], { ...dup.invoices[0], id: 'i2', number: ' inv-1 ' }];
  const problems = validation.validateImportData(dup);
  assert.ok(problems.some((p: any) => String(p.message).includes('مكرر')),
    'INV-1 و« inv-1 »: مكرر مرفوض');
  const ok = seedData();
  ok.invoices = [ok.invoices[0], { ...ok.invoices[0], id: 'i2', number: 'INV-2' }];
  assert.ok(!validation.validateImportData(ok)
    .some((p: any) => String(p.message).includes('مكرر')), 'أرقام مختلفة: لا تكرار');
}

// ── ٤ب) قفل inert: تركيز ما يوصلش لما خلف الطبقة ──
{
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const LockedChildren = (await import('../../src/components/LockedChildren')).default;
  const container = (globalThis as any).document.createElement('div');
  (globalThis as any).document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(LockedChildren, null,
      React.createElement('input', { 'data-testid': 'behind-lock', defaultValue: 'سر' })));
  });
  const wrapper = container.querySelector('[data-testid="locked-children"]');
  assert.ok(wrapper, 'قفل: حاوية موجودة');
  assert.strictEqual(wrapper.inert, true, 'قفل: inert مفعّل على الأطفال');
  assert.strictEqual(wrapper.getAttribute('aria-hidden'), 'true', 'قفل: aria-hidden باقي');
  const input = container.querySelector('[data-testid="behind-lock"]');
  await act(async () => { input.focus(); });
  assert.notStrictEqual((globalThis as any).document.activeElement, input,
    'قفل: تركيز لوحة مفاتيح ما بيثبتش خلف الطبقة');
  await act(async () => { root.unmount(); });
  const appSrc = readFileSync('src/App.tsx', 'utf8');
  const gateSrc = readFileSync('src/components/BiometricGate.tsx', 'utf8');
  assert.ok(appSrc.includes('<LockedChildren>'), 'قفل ترخيص: بيستخدم LockedChildren');
  assert.ok(gateSrc.includes('<LockedChildren>'), 'قفل سكون: بيستخدم LockedChildren');
}

// ── ٤ج) كود مطوّر: مسافة خارجية مرفوضة، الشكل الحرفي بس ──
{
  const secret = 'صناعي1';
  const date = new Date(2026, 11, 29);
  const hash = rec.developerSecretHash(secret);
  const code = rec.developerCodeFor(secret, date);
  assert.strictEqual(rec.verifyDeveloperCode(code, date, hash, secret.length), true,
    'مطوّر: الشكل الحرفي يقبل');
  for (const bad of [` ${code}`, `${code} `, `\t${code}`, `${code}\n`, ` ${code} `]) {
    assert.strictEqual(rec.verifyDeveloperCode(bad, date, hash, secret.length), false,
      'مطوّر: مسافة خارجية مرفوضة');
  }
  const profitsSrc = readFileSync('src/pages/Profits.tsx', 'utf8');
  assert.ok(profitsSrc.includes('verifyDeveloperCode(recoveryInput)'),
    'مطوّر: الصفحة بتمرر الإدخال الخام بلا trim');
}

console.log('e1007 reviewer-fix: auto salt-only header + attacker fails, attempts/draft anti-rollback, import shape Arabic, dup/inert/dev-code exact');
