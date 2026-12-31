/**
 * E975: إصلاح عيوب المراجعة المستقلة ١ و٢ و٥ و٦ (هاتف 1.7.41)
 * ١) مرآة مجرّدة × شاهد هوية HMAC وبوابة قفل/إنقاذ أثناء التحميل
 * ٢) فقد مفتاح Keystore: إنقاذ صريح ومنع دهس/حفظ فوق قرص مشفّر
 * ٥) نسخ داخلية (قبل تحديث/recovery/corrupt) محمية، بلا نسخة كل فتح
 * ٦) reissueCount لا يقفل عميلاً شرعياً افتراضياً (قرار مالك باقٍ)
 * محاكاة Keystore بمفتاح جهاز وهمي؛ تغييره = مفتاح ضاع/جهاز تاني.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createHmac, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { setupDom, makeData, forceNativeForTest } from './lib/harness';
import { mintLicenseCode } from './lib/license-fixtures';

process.env.NODE_ENV = 'test';
const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
setupDom({});
const ls: any = (globalThis as any).localStorage;
await forceNativeForTest(true);

// ── محاكاة Keystore ────────────────────────────────────────────────────────
let deviceSecret = 'device-A-secret';
const ks: any = await import('../../src/lib/keystoreBridge');
ks.keystoreIo.isAvailable = async () => ({ available: true, level: 'tee' });
ks.keystoreIo.sign = async (payload: string) =>
  createHmac('sha256', deviceSecret).update(payload).digest('base64');
ks.keystoreIo.verify = async (payload: string, sig: string) =>
  sig === createHmac('sha256', deviceSecret).update(payload).digest('base64');
ks.keystoreIo.encrypt = async (plaintext: string) => {
  const key = createHmac('sha256', deviceSecret).update('data').digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return Buffer.concat([iv, ct]).toString('base64');
};
ks.keystoreIo.decrypt = async (ciphertext: string) => {
  const key = createHmac('sha256', deviceSecret).update('data').digest();
  const raw = Buffer.from(ciphertext, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]).toString('utf8');
};
ks.keystoreIo.appSignature = async () => 'cert-fingerprint-A';
const atRest: any = await import('../../src/lib/atRestCrypto');
const now = new Date().toISOString();
const cust = (id: string, name: string) => ({
  id, name, phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now
});

// ══ عيب ١ب: بوابة قفل — PIN بلا بصمة أثناء تحميل بطيء ══
{
  const { decideGate } = await import('../../src/lib/appLockGate');
  // تحميل بطيء: PIN معيّن فعلاً لكن البيانات الكاملة لسه ما وصلتش
  const slow = decideGate({
    native: true, storageReady: false, loadFailed: false,
    biometricLockEnabled: true, appLockPinHash: 'pbkdf2$hash'
  });
  assert.strictEqual(slow.phase, 'loading', 'عيب١: تحميل بطيء = انتظار مقفول');
  assert.strictEqual(slow.showPin, false, 'عيب١: لا PIN قبل الجاهزية');
  assert.strictEqual(slow.rescueAvailable, false, 'عيب١: لا إنقاذ أثناء التحميل');
  assert.strictEqual(slow.requestBiometric, false, 'عيب١: لا بصمة قبل حسم الإعدادات');
  assert.strictEqual(slow.enabled, false, 'عيب١: enabled مش محسوم من المرآة');
  assert.strictEqual(slow.hasPin, false, 'عيب١: hasPin مش محسوم من المرآة');
  assert.strictEqual(slow.screenSecure, true, 'عيب١: FLAG_SECURE احتياطاً أثناء التحميل');
  // فشل مؤكد: إنقاذ مقيد بس، وبرضه لا PIN من مرآة مجرّدة
  const failed = decideGate({
    native: true, storageReady: false, loadFailed: true,
    biometricLockEnabled: true, appLockPinHash: 'pbkdf2$hash'
  });
  assert.strictEqual(failed.phase, 'load-failed');
  assert.strictEqual(failed.rescueAvailable, true, 'عيب١: إنقاذ بعد فشل مؤكد بس');
  assert.strictEqual(failed.showPin, false, 'عيب١: لا PIN بلا بيانات كاملة');
  // جاهزية كاملة: PIN الحقيقي بيظهر والقفل شغال، بلا إنقاذ
  const ready = decideGate({
    native: true, storageReady: true, loadFailed: false,
    biometricLockEnabled: false, appLockPinHash: 'pbkdf2$hash'
  });
  assert.strictEqual(ready.phase, 'locked', 'عيب١: PIN وحده يقفل بعد الجاهزية (R20)');
  assert.strictEqual(ready.showPin, true);
  assert.strictEqual(ready.rescueAvailable, false);
  const open = decideGate({ native: true, storageReady: true, loadFailed: false });
  assert.strictEqual(open.phase, 'open', 'عيب١: بلا قفل بعد الجاهزية بيفتح');
  // وجه مصدر: زر الإنقاذ بيفتح شاشة مقيدة مش الأطفال
  const gate = read('src/components/BiometricGate.tsx');
  assert.ok(gate.includes('setShowRescue(true)') && gate.includes('<RescueImport'),
    'عيب١: الإنقاذ شاشة استيراد مقيدة');
  assert.ok(!/biometric-rescue[\s\S]{0,200}setUnlocked\(true\)/.test(gate),
    'عيب١: زر الإنقاذ ما بيفتحش التطبيق');
  assert.ok(gate.includes("gate.phase === 'loading'"), 'عيب١: مرحلة تحميل مقفولة في البوابة');
}

// ══ عيب ٦: reissueCount لا يستهلك نقلات افتراضياً ══
{
  const lic: any = await import('../../src/lib/mobileLicense');
  assert.strictEqual(lic.REISSUE_COUNT_COUNTS_AS_TRANSFER, false,
    'عيب٦: الافتراض الموثق القابل للعكس = إعادة الإصدار مش نقلة');
  assert.strictEqual(lic.effectiveTransfersUsed(0, { reissueCount: 3 }), 0,
    'عيب٦: بائع أعاد الإصدار ٣ مرات بلا نقل = العميل مش مقفول');
  assert.strictEqual(lic.effectiveTransfersUsed(2, { reissueCount: 3 }), 2,
    'عيب٦: النقلات الفعلية المسجلة بس اللي تتحسب');
  assert.strictEqual(lic.effectiveTransfersUsed(3, { reissueCount: 0 }), 3,
    'عيب٦: حد النقلات الفعلية لسه شغال');
}

// ══ عيب ١أ: ترحيل هوية عميل HMAC بشاهد من ذاكرة ما بعد التحميل ══
const dev: any = await import('../../src/lib/mobileDeviceId');
{
  const ADOPTED = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const deviceKey = 'AB'.repeat(32);
  const hmac = (key: string, msg: string) => createHmac('sha256', key).update(msg).digest('hex');
  const docFiles = new Map<string, string>();
  dev.mobileDeviceIo.getId = async () => ({ identifier: 'HW-DEVICE-A' });
  dev.mobileDeviceIo.getInfo = async () => ({ manufacturer: 'Acme', model: 'X1', platform: 'android', operatingSystem: 'android' });
  dev.mobileDeviceIo.readFile = async (o: any) => {
    if (!docFiles.has(o.path)) throw new Error('not found');
    return { data: docFiles.get(o.path) };
  };
  dev.mobileDeviceIo.writeFile = async (o: any) => { docFiles.set(o.path, o.data); };
  dev.mobileDeviceIo.deleteFile = async (o: any) => { docFiles.delete(o.path); };
  const seedFiles = () => {
    docFiles.clear();
    docFiles.set('agri-plus-device-key.json', JSON.stringify({ v: 1, k: deviceKey }));
    docFiles.set('agri-plus-device-id.txt', JSON.stringify({
      v: 2, id: ADOPTED,
      macs: [{ k: 'device', mac: hmac('device:' + deviceKey, ADOPTED) }]
    }));
    docFiles.set('agri-plus-device-history.json', JSON.stringify({
      v: 1, ids: [ADOPTED], mac: hmac('history:' + deviceKey, ADOPTED)
    }));
  };
  const real = await mintLicenseCode(ADOPTED);
  dev.identityBindingIo.verifyCodeBinding = async (code: string, id: string) => {
    const v: any = await import('../../src/lib/licenseCodeVerify');
    return v.verifyCodeBindsToDevice(code, id, { publicKeyHex: real.pubkeyHex, productId: real.productId });
  };
  // مرآة هاتف مجرّدة زي ما النسخة الجديدة بتكتبها: بلا licenseCode/PIN
  ls.clear();
  ls.setItem('agri-plus-data', JSON.stringify({
    license: { activated: true, type: 'permanent', machineId: ADOPTED },
    settings: { biometricLockEnabled: true }, customers: [cust('c1', 'عميل')]
  }));
  assert.ok(!ls.getItem('agri-plus-data').includes(real.code), 'عيب١: المرآة مجرّدة فعلاً');
  // بلا شاهد ذاكرة: HMAC وحده على جهاز Keystore ما بيكفيش
  seedFiles();
  dev.clearLicenseWitness();
  const noWitness = await dev.getMobileDeviceId();
  assert.notStrictEqual(noWitness, ADOPTED, 'عيب١: HMAC بلا شاهد مستقل مرفوض');
  assert.strictEqual(dev.getIdentityIntegritySignal()?.untrusted, true, 'عيب١: إشارة نزاهة ظاهرة');
  // شاهد من بيانات قاعدة كاملة محمّلة في الذاكرة (مش المرآة): الترحيل بيشتغل
  seedFiles();
  ls.removeItem('agri-device-id');
  dev.rememberLicenseWitness({ activated: true, machineId: ADOPTED, licenseCode: real.code });
  assert.strictEqual(dev.identityBindingIo.getLicenseCode(), real.code,
    'عيب١: الشاهد من الذاكرة رغم مرآة مجرّدة');
  const migrated = await dev.getMobileDeviceId();
  assert.strictEqual(migrated, ADOPTED, 'عيب١: هوية عميل HMAC اترحّلت وما سقطتش لهوية العتاد');
  assert.ok((docFiles.get('agri-plus-device-history.json') || '').includes('"sig"'),
    'عيب١: سجل HMAC اتعاد ختمه بـKeystore بعد شاهد الترحيل');
  assert.ok((docFiles.get('agri-plus-device-id.txt') || '').includes('"sig"'),
    'عيب١: ملف الهوية اتعاد ختمه بـKeystore');
  assert.ok(!docFiles.has('agri-plus-device-key.json'),
    'عيب١: مفتاح HMAC الصريح اتشال بعد الختم');
  dev.clearLicenseWitness();
}

// ══ عيب ٢: فقد مفتاح Keystore — قرص مشفّر ما بيتهدسش وإنقاذ صريح ══
const capDb: any = await import('../../src/db/capacitorDb');
const storage: any = await import('../../src/db/storage');
let diskRow: { json_blob: string; updated_at: string } | null = null;
capDb.capacitorDbIo.getConnection = async () => ({
  query: async () => ({ values: diskRow ? [{ ...diskRow }] : [] }),
  run: async (_sql: string, params: any[]) => {
    diskRow = { json_blob: String(params[0]), updated_at: String(params[1]) };
    return { changes: { changes: 1 } };
  }
});
{
  const complete = makeData({
    customers: [cust('c1', 'عميل القاعدة')],
    settings: { name: 'محل', profitPassword: 'pbkdf2$secret-profit', appLockPinHash: 'pbkdf2$secret-pin', biometricLockEnabled: true },
    license: { activated: true, type: 'permanent', machineId: 'M1', licenseCode: 'AGRI2.SECRET-CODE-123' },
    savedAt: now, revision: 5
  });
  diskRow = { json_blob: await atRest.encryptTextAtRest(JSON.stringify(complete)), updated_at: now };
  const encryptedRow = diskRow.json_blob;
  // المفتاح ضاع (سر جهاز مختلف): الفك بيفشل
  deviceSecret = 'device-B-secret-after-key-loss';
  await assert.rejects(() => capDb.loadFromCapacitor(),
    (e: any) => capDb.isKeystoreDecryptError(e), 'عيب٢: خطأ فك مميز مش عام');
  assert.strictEqual(capDb.hasUndecryptableBlobOnDisk(), true, 'عيب٢: حالة قرص ما بيتفكش معلّمة');
  assert.strictEqual(capDb.getSessionBaseline(), 0, 'عيب٢: الأساس مجهول');
  await assert.rejects(
    () => capDb.saveToCapacitor(JSON.stringify(makeData({ customers: [cust('c2', 'دهس')] }))),
    (e: any) => capDb.isKeystoreDecryptError(e), 'عيب٢: حفظ عادي فوق قرص مشفّر ممنوع');
  assert.strictEqual(diskRow.json_blob, encryptedRow, 'عيب٢: القرص المشفّر ما اتلمسش');

  // تكامل التخزين: حالة إنقاذ صريحة + رسالة استيراد + منع حفظ + استيراد بينقذ
  ls.clear();
  ls.setItem('agri-plus-data', atRest.scrubInternalBackupJson(JSON.stringify(complete)));
  storage.restoreMemoryCache(null);
  const loaded = await storage.loadDataAsync();
  assert.ok(loaded, 'عيب٢: التحميل بيرجع بلا انهيار');
  assert.strictEqual(storage.getStorageRescueState()?.kind, 'keystore-decrypt-failed',
    'عيب٢: حالة إنقاذ صريحة في التخزين');
  assert.ok(String(storage.getLastLoadWarning()).includes('تصدير شامل'),
    'عيب٢: الرسالة بتوجّه لاستيراد التصدير الشامل: ' + storage.getLastLoadWarning());
  assert.strictEqual(storage.saveData(makeData({ customers: [cust('c3', 'حفظ ممنوع')] })), false,
    'عيب٢: saveData العادي ممنوع أثناء الإنقاذ');
  assert.strictEqual(diskRow.json_blob, encryptedRow, 'عيب٢: القرص لسه ما اتدهسش');
  const rescueImport = makeData({
    customers: [cust('c9', 'عميل الإنقاذ')],
    settings: { name: 'محل' },
    license: { activated: false, type: 'trial', machineId: '' }
  });
  const res = await storage.importFromJSON(JSON.stringify(rescueImport), { acknowledgeMissing: true });
  assert.strictEqual(res.success, true, 'عيب٢: استيراد التصدير بينقذ: ' + res.message);
  assert.strictEqual(storage.getStorageRescueState(), null, 'عيب٢: حالة الإنقاذ اتقفلت بعد الاستيراد');
  assert.notStrictEqual(diskRow.json_blob, encryptedRow, 'عيب٢: blob جديد اتكتب بمفتاح حالي');
  const reloaded = await capDb.loadFromCapacitor();
  assert.ok(String(reloaded).includes('عميل الإنقاذ'), 'عيب٢: القاعدة الجديدة بتتفك وتتقرا');
  // Java: الفك ما بيولّدش مفتاحاً جديداً عند غياب alias
  const java = read('android/app/src/main/java/com/agriplus/app/DeviceKeystorePlugin.java');
  const decryptBody = java.slice(java.indexOf('public void decrypt'), java.indexOf('appSignature'));
  assert.ok(decryptBody.includes('existingDataKey()'), 'عيب٢: Java decrypt بيقرا مفتاحاً موجوداً بس');
  assert.ok(!decryptBody.includes('ensureDataKey()'), 'عيب٢: Java decrypt ما بيولّدش مفتاحاً قبل الفشل');
}

// ══ عيب ٥: نسخ داخلية محمية + لا recovery كل فتح + خام تالف منقّح ══
{
  // ما قبل التحديث: محمي في المكانين وقابل لاسترجاع نفس الجهاز
  const us: any = await import('../../src/lib/updateSafety');
  const files = new Map<string, string>();
  us.updateBackupIo.requireBoth = true;
  us.updateBackupIo.writeFile = async (n: string, d: string) => { files.set(n, d); return {}; };
  us.updateBackupIo.readFile = async (n: string) => files.get(n) || '';
  us.updateBackupIo.listFiles = async () => [...files.keys()];
  us.updateBackupIo.deleteFile = async (n: string) => { files.delete(n); };
  const data: any = makeData({
    customers: [cust('c1', 'عميل قبل التحديث')],
    settings: { name: 'محل', profitPassword: 'pbkdf2$secret-profit', appLockPinHash: 'pbkdf2$secret-pin' },
    license: { activated: true, type: 'permanent', machineId: 'M1', licenseCode: 'AGRI2.SECRET-CODE-123' }
  });
  const written = await us.writePreUpdateBackup(data);
  assert.strictEqual(written.ok, true, 'عيب٥: نسخة قبل تحديث اتكتبت بمكانين: ' + JSON.stringify(written));
  const storedLocal = ls.getItem(written.key);
  const storedFile = files.get(written.key + '.json');
  for (const stored of [storedLocal, storedFile]) {
    assert.ok(atRest.isEncryptedEnvelope(stored), 'عيب٥: نسخة قبل التحديث مشفّرة');
    for (const secret of ['SECRET-CODE', 'secret-profit', 'secret-pin', 'عميل قبل التحديث']) {
      assert.ok(!stored.includes(secret), 'عيب٥: لا سر/بيانات صريحة في النسخة: ' + secret);
    }
  }
  const readBack = await us.readUpdateBackupFile(written.key + '.json');
  assert.ok(readBack.includes('عميل قبل التحديث'), 'عيب٥: فك على نفس الجهاز بيرجع البيانات');
  assert.ok(!readBack.includes('SECRET-CODE') && !readBack.includes('secret-pin'),
    'عيب٥: المفكوكة مجرّدة الأسرار');
  const restored = await us.restoreUpdateBackupFile(written.key + '.json');
  assert.strictEqual(restored.success, true, 'عيب٥: استرجاع قبل التحديث على نفس الجهاز: ' + restored.message);
  assert.strictEqual(storage.loadData().customers[0].name, 'عميل قبل التحديث');
  us.updateBackupIo.requireBoth = false;
  // تصدير المالك اليدوي الشامل يبقى كاملاً حساساً
  assert.ok(JSON.stringify(storage.buildCompleteBackup(data)).includes('SECRET-CODE'),
    'عيب٥: تصدير المالك الشامل كامل زي ما طلب');

  // لا نسخة recovery كل فتح بسبب مرآة مجرّدة
  const recoveryKeys = () => {
    const out: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.startsWith('agri-plus-recovery-')) out.push(k);
    }
    return out;
  };
  for (const k of recoveryKeys()) ls.removeItem(k);
  const dbData: any = makeData({
    customers: [cust('c1', 'عميل ثابت')],
    settings: { name: 'محل', profitPassword: 'pbkdf2$secret-profit', appLockPinHash: 'pbkdf2$secret-pin', biometricLockEnabled: true },
    license: { activated: true, type: 'permanent', machineId: 'M1', licenseCode: 'AGRI2.SECRET-CODE-123' },
    savedAt: now, revision: 7
  });
  diskRow = { json_blob: await atRest.encryptTextAtRest(JSON.stringify(dbData)), updated_at: now };
  ls.setItem('agri-plus-data', atRest.scrubInternalBackupJson(JSON.stringify(dbData)));
  storage.restoreMemoryCache(null);
  await storage.loadDataAsync();
  assert.strictEqual(recoveryKeys().length, 0,
    'عيب٥: مرآة مجرّدة = قاعدة كاملة بلا أسرار ⇒ مفيش recovery كل فتح');
  // اختلاف بيانات حقيقي: نسخة واحدة محمية، وتكرار الفتح ما بيكررهاش
  const dbData2 = { ...dbData, customers: [cust('c1', 'عميل اتغيّر')], savedAt: new Date(Date.now() + 60000).toISOString(), revision: 8 };
  diskRow = { json_blob: await atRest.encryptTextAtRest(JSON.stringify(dbData2)), updated_at: dbData2.savedAt };
  // Band B: المرآة الوصفية قاعدة-أولاً بلا محتوى؛ كشف الخاسر بيتم
  // على مرآة كاملة قديمة لسه ما اتحوّلتش.
  ls.setItem('agri-plus-data', atRest.scrubInternalBackupJson(JSON.stringify(dbData)));
  storage.restoreMemoryCache(null);
  await storage.loadDataAsync();
  assert.strictEqual(recoveryKeys().length, 1, 'عيب٥: الخاسر الحقيقي اتحفظ مرة واحدة');
  const recoveryStored = ls.getItem(recoveryKeys()[0]);
  assert.ok(atRest.isEncryptedEnvelope(recoveryStored), 'عيب٥: نسخة recovery مشفّرة');
  assert.ok(!recoveryStored.includes('SECRET-CODE') && !recoveryStored.includes('عميل ثابت'),
    'عيب٥: recovery بلا أسرار/بيانات صريحة');
  storage.restoreMemoryCache(null);
  await storage.loadDataAsync();
  assert.strictEqual(recoveryKeys().length, 1, 'عيب٥: فتح تاني ما بيكررش recovery');

  // خام تالف: منقّح فوراً ومشفّر في مكانه، واسترجاعه يترفض بصراحة
  const corruptRaw = '{"customers":[{"id":"c1","name":"عميل"}],'
    + '"license":{"licenseCode":"AGRI2.SECRET-CODE-123"},'
    + '"settings":{"appLockPinHash":"pbkdf2$secret-pin","profitPassword":"secret-profit"';
  ls.setItem('agri-plus-data', corruptRaw);
  storage.restoreMemoryCache(null);
  storage.loadData();
  const rescueKey = storage.getCorruptRescueKey();
  assert.ok(rescueKey && ls.getItem(rescueKey), 'عيب٥: نسخة إنقاذ الخام اتعملت');
  assert.ok(!ls.getItem(rescueKey).includes('SECRET-CODE')
    && !ls.getItem(rescueKey).includes('secret-pin'),
  'عيب٥: الخام التالف منقّح الأسرار فوراً');
  await new Promise(r => setTimeout(r, 30));
  assert.ok(atRest.isEncryptedEnvelope(ls.getItem(rescueKey)),
    'عيب٥: نسخة إنقاذ الخام اتشفّرت في مكانها');
  const badRestore = await storage.restoreSafetyBackup(rescueKey);
  assert.strictEqual(badRestore.success, false, 'عيب٥: خام تالف ما بيتستوردش كذباً');
}

// ══ إعادة مراجعة A: شاهد من مرآة قديمة كاملة في فروع المرآة-تكسب ══
// قاعدة فارغة (بلا صف / صف فارغ) + مرآة كاملة بالكود + هوية HMAC متبنّاة:
// الشاهد يُزرع قبل enforceLicenseIntegrity فالهوية ما تسقطش للعتاد.
// (الكود مفتاحه اختباري، فـenforce الحقيقي بيرفض التوقيع ويسيب الكود
// محفوظاً — المقاس هنا الشاهد والهوية وmachineId، مش activated.)
{
  const ADOPTED = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const deviceKey = 'AB'.repeat(32);
  const hmac = (key: string, msg: string) => createHmac('sha256', key).update(msg).digest('hex');
  const docFiles = new Map<string, string>();
  dev.mobileDeviceIo.getId = async () => ({ identifier: 'HW-DEVICE-A' });
  dev.mobileDeviceIo.getInfo = async () => ({ manufacturer: 'Acme', model: 'X1', platform: 'android', operatingSystem: 'android' });
  dev.mobileDeviceIo.readFile = async (o: any) => {
    if (!docFiles.has(o.path)) throw new Error('not found');
    return { data: docFiles.get(o.path) };
  };
  dev.mobileDeviceIo.writeFile = async (o: any) => { docFiles.set(o.path, o.data); };
  dev.mobileDeviceIo.deleteFile = async (o: any) => { docFiles.delete(o.path); };
  const seedFiles = () => {
    docFiles.clear();
    docFiles.set('agri-plus-device-key.json', JSON.stringify({ v: 1, k: deviceKey }));
    docFiles.set('agri-plus-device-id.txt', JSON.stringify({
      v: 2, id: ADOPTED,
      macs: [{ k: 'device', mac: hmac('device:' + deviceKey, ADOPTED) }]
    }));
    docFiles.set('agri-plus-device-history.json', JSON.stringify({
      v: 1, ids: [ADOPTED], mac: hmac('history:' + deviceKey, ADOPTED)
    }));
  };
  const real = await mintLicenseCode(ADOPTED);
  dev.identityBindingIo.verifyCodeBinding = async (code: string, id: string) => {
    const v: any = await import('../../src/lib/licenseCodeVerify');
    return v.verifyCodeBindsToDevice(code, id, { publicKeyHex: real.pubkeyHex, productId: real.productId });
  };
  const mirrorFull = (name: string, savedAt: string, revision: number) => makeData({
    customers: [cust('c1', name)],
    settings: { name: 'محل', appLockPinHash: 'pbkdf2$pin', biometricLockEnabled: true },
    license: { activated: true, type: 'permanent', machineId: ADOPTED, licenseCode: real.code },
    savedAt, revision
  });
  const runBranch = async (label: string, setupDisk: () => void, mirror: any) => {
    seedFiles();
    ls.clear();
    ls.setItem('agri-plus-data', JSON.stringify(mirror));
    setupDisk();
    dev.clearLicenseWitness();
    storage.restoreMemoryCache(null);
    const loaded = await storage.loadDataAsync();
    assert.strictEqual(dev.identityBindingIo.getLicenseCode(), real.code,
      `إعادة مراجعة A (${label}): الشاهد اتزرع من المرآة القديمة الكاملة`);
    assert.strictEqual(await dev.getMobileDeviceId(), ADOPTED,
      `إعادة مراجعة A (${label}): هوية HMAC المتبنّاة ما سقطتش للعتاد`);
    assert.strictEqual(loaded.license?.licenseCode, real.code,
      `إعادة مراجعة A (${label}): الكود باقٍ في البيانات المحمّلة`);
    assert.strictEqual(loaded.license?.machineId, ADOPTED,
      `إعادة مراجعة A (${label}): فحص الترخيص شاف الهوية المتبنّاة مش العتاد`);
    return loaded;
  };
  const old = new Date(Date.now() - 3600_000).toISOString();
  // ١) قاعدة فارغة بلا صف أصلاً (أول تشغيل/نقل من مرآة)
  const noRow = await runBranch('قاعدة بلا صف', () => { diskRow = null; },
    mirrorFull('عميل مرآة كاملة', now, 3));
  assert.strictEqual(noRow.customers[0].name, 'عميل مرآة كاملة',
    'إعادة مراجعة A: بيانات المرآة هي المحمّلة');
  // ٢) صف قاعدة فارغ السجلات والمرآة فيها بيانات وكود
  await runBranch('صف قاعدة فارغ', () => {
    diskRow = {
      json_blob: JSON.stringify(makeData({ savedAt: old, revision: 1 })),
      updated_at: old
    };
  }, mirrorFull('عميل مرآة كاملة', now, 3));
  // ٣) مرآة أحدث تكسب قاعدة فيها بيانات أقدم بلا كود
  const mirrorWins = await runBranch('مرآة تكسب', () => {
    diskRow = {
      json_blob: JSON.stringify(makeData({
        customers: [cust('c0', 'عميل قاعدة أقدم')], savedAt: old, revision: 1
      })),
      updated_at: old
    };
  }, mirrorFull('عميل مرآة أحدث', now, 9));
  assert.strictEqual(mirrorWins.customers[0].name, 'عميل مرآة أحدث',
    'إعادة مراجعة A: المرآة الأحدث كسبت فعلاً');
  // ٤) فشل تحميل القاعدة عام: المرآة المصدر الوحيد قبل enforce
  const goodConn = capDb.capacitorDbIo.getConnection;
  capDb.capacitorDbIo.getConnection = async () => { throw new Error('db open failed'); };
  try {
    await runBranch('فشل تحميل', () => { /* القاعدة ما بتردش */ },
      mirrorFull('عميل مرآة كاملة', now, 3));
  } finally {
    capDb.capacitorDbIo.getConnection = goodConn;
  }
  // ٥) activated:false مع بقاء الكود: يزرع ولا يمسح؛ مرآة مجرّدة زرع-فقط
  // ما تمسحش؛ إلغاء صريح بلا كود من بيانات كاملة يمسح
  dev.clearLicenseWitness();
  dev.rememberLicenseWitness({ activated: false, type: 'trial', machineId: ADOPTED, licenseCode: real.code });
  assert.strictEqual(dev.identityBindingIo.getLicenseCode(), real.code,
    'إعادة مراجعة A: كود باقٍ مع activated:false يزرع الشاهد ولا يمسحه');
  dev.rememberLicenseWitness({ activated: false, type: 'trial', machineId: ADOPTED }, true);
  assert.strictEqual(dev.identityBindingIo.getLicenseCode(), real.code,
    'إعادة مراجعة A: مرآة مجرّدة (زرع-فقط) ما تمسحش الشاهد');
  dev.rememberLicenseWitness({ activated: false, type: 'trial', machineId: ADOPTED });
  assert.strictEqual(dev.identityBindingIo.getLicenseCode(), null,
    'إعادة مراجعة A: إلغاء صريح بلا كود من بيانات كاملة يمسح الشاهد');
}

// ══ Band B: نسخ قبل استيراد/مسح شاملة مشفرة بكلمة سر البرنامج ══
{
  const { hashPassword } = await import('../../src/lib/password');
  const { decodeBackupEnvelope } = await import('../../src/lib/backupEnvelope');
  const realHash = await hashPassword('سر-المحل-12345');
  const mk = (name: string) => makeData({
    customers: [cust('c1', name)],
    settings: { name: 'محل', profitPassword: realHash, appLockPinHash: 'pbkdf2$secret-pin' },
    license: { activated: true, type: 'permanent', machineId: 'M1', licenseCode: 'AGRI2.SECRET-CODE-123' }
  });
  const preImport = await storage.writeSafetyBackup('pre-import', mk('عميل قبل الاستيراد'));
  const preWipe = await storage.writeSafetyBackup('pre-wipe', mk('عميل قبل المسح'));
  assert.strictEqual(preImport.ok, true, 'Band B: نسخة قبل استيراد اتكتبت');
  assert.strictEqual(preWipe.ok, true, 'Band B: نسخة قبل مسح اتكتبت');
  for (const [res, name] of [[preImport, 'عميل قبل الاستيراد'], [preWipe, 'عميل قبل المسح']] as const) {
    const stored = ls.getItem(res.key);
    assert.ok(stored && stored.includes('agri-plus-backup'),
      `Band B: نسخة ${res.key} غلاف مشفر مش صريحة`);
    for (const plain of [name, 'SECRET-CODE', 'secret-pin']) {
      assert.ok(!stored.includes(plain), `Band B: لا صريح في النسخة: ${plain}`);
    }
    const raw = (await decodeBackupEnvelope(stored, 'سر-المحل-12345')).innerJson;
    assert.ok(raw.includes(name), 'Band B: الفك بكلمة سر البرنامج بيرجع البيانات');
    assert.ok(raw.includes('SECRET-CODE'), 'Band B: المفكوكة شاملة حرفياً');
  }
  const restoredImport = await storage.restoreSafetyBackup(preImport.key, { password: 'سر-المحل-12345', acknowledgeLocks: true });
  assert.strictEqual(restoredImport.success, true,
    'Band B: استرجاع قبل-استيراد المشفّرة: ' + restoredImport.message);
  assert.strictEqual(storage.loadData().customers[0].name, 'عميل قبل الاستيراد',
    'Band B: بيانات قبل الاستيراد رجعت فعلاً');
  const restoredWipe = await storage.restoreSafetyBackup(preWipe.key, { password: 'سر-المحل-12345', acknowledgeLocks: true });
  assert.strictEqual(restoredWipe.success, true,
    'Band B: استرجاع قبل-مسح المشفّرة: ' + restoredWipe.message);
  assert.strictEqual(storage.loadData().customers[0].name, 'عميل قبل المسح',
    'Band B: بيانات قبل المسح رجعت فعلاً');
  const storageSrc = read('src/db/storage.ts');
  assert.ok(storageSrc.includes("encodeBackupEnvelopeParts(innerParts, { kind: 'auto', profitHash })"),
    'Band B: writeSafetyBackup بيشفر بكلمة سر البرنامج');
}

console.log('PASS E975: عيوب المراجعة المستقلة ١ و٢ و٥ و٦ + إعادة مراجعة A/B — شاهد هوية من الذاكرة والمرآة القديمة الكاملة، بوابة بلا حسم قبل الجاهزية، إنقاذ مقيد، فقد مفتاح بلا دهس، نسخ داخلية محمية (قبل استيراد/مسح مشفّرة)، وreissueCount لا يقفل شرعياً');
