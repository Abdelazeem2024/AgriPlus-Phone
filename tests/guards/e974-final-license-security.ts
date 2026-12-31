/**
 * E974: إغلاق كودي لبنود الترخيص/الأمان التسعة (مراجعة نهائية)
 * B6: U-014 نقل بلا حد · U-015 هوية Documents · U-017 تجربة وساعة · U-049 رقم قفل
 * B8: U-016 تخزين غير مشفر · U-030 إنقاذ بصمة · U-047 أذونات · U-050 بصمة/FLAG_SECURE · U-079 أسرار نسخ
 * محاكاة Keystore بمفتاح جهاز وهمي: تغيير المفتاح = جهاز تاني (النسخ لازم يفشل).
 * ما يحتاج جهازاً حقيقياً للإثبات (بلجن أصلي/مانيفست مدمج/بصمة) يبقى جزئياً في التقرير.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createHmac, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { setupDom } from './lib/harness';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
setupDom({});

// ── محاكاة Keystore: مفتاح جهاز واحد، تغييره = جهاز تاني ──────────────────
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

// ── U-016/U-079: تشفير عند الحفظ + تجريد نسخ داخلية، والتصدير الشامل كامل ──
const atRest: any = await import('../../src/lib/atRestCrypto');
const envelope = await atRest.encryptTextAtRest('بيانات المحل السرية');
assert.ok(atRest.isEncryptedEnvelope(envelope), 'U-016: ظرف مشفّر');
assert.ok(!envelope.includes('بيانات'), 'U-016: النص مش صريح في الظرف');
assert.strictEqual(await atRest.decryptTextAtRest(envelope), 'بيانات المحل السرية', 'U-016: فك على نفس الجهاز');
deviceSecret = 'device-B-secret';
assert.strictEqual(await atRest.decryptTextAtRest(envelope), null, 'U-016: نسخ لجهاز تاني ما بيتفكش');
deviceSecret = 'device-A-secret';
assert.strictEqual(await atRest.readStoredText('{"plain":true}'), '{"plain":true}', 'U-016: صريح قديم بيترحّل قراءةً');

const now = new Date().toISOString();
const fullData: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [], invoices: [], collections: [], returns: [], stockReceipts: [],
  representatives: [], representativeReturns: [], payments: [], stockMovements: [],
  openingStockDocs: [], inventoryLayers: [],
  auditLogs: [{ id: 'a1', action: 'x', entity: 'license', entityId: '1', details: 'الكود AGRI2.SECRETCODE-123456789 اتفعّل', timestamp: now }],
  settings: { name: 'محل', profitPassword: 'pbkdf2$120000$aa$bb', appLockPinHash: 'pbkdf2$120000$cc$dd', inviteCode: 'INVITE-SECRET-99' },
  license: { activated: true, type: 'permanent', machineId: 'M1', licenseCode: 'AGRI2.SECRETCODE-123456789' },
  trialStart: now, trialPeriodDays: 30,
  deviceState: { inviteCodeLocal: 'INVITE-SECRET-99', lockAttempts: { fails: 4, lockedUntil: 999 } }
};
const scrubbed = atRest.scrubInternalBackupJson(JSON.stringify(fullData));
for (const secret of ['AGRI2.SECRETCODE', 'pbkdf2$120000$aa', 'pbkdf2$120000$cc', 'INVITE-SECRET']) {
  assert.ok(!scrubbed.includes(secret), 'U-079: النسخة الداخلية بلا سر: ' + secret);
}
assert.ok(scrubbed.includes('عميل'), 'U-079: البيانات نفسها موجودة في النسخة الداخلية');
const { verifyBackupJson } = await import('../../src/lib/backupVerify');
assert.strictEqual(verifyBackupJson(scrubbed).ok, true, 'U-079: النسخة المجرّدة تُسترجع وبصمتها سليمة');
const storage: any = await import('../../src/db/storage');
const ownerExport = JSON.stringify(storage.buildCompleteBackup(fullData));
assert.ok(ownerExport.includes('AGRI2.SECRETCODE'), 'تصدير المالك الشامل بيبقى شامل كود التفعيل بطلبه');

// نسخة يومية داخلية: مجرّدة + مشفّرة في Documents
const mobileExport: any = await import('../../src/lib/mobileExport');
const files = new Map<string, string>();
mobileExport.mobileBackupFs.writeFile = async (o: any) => { files.set(o.path, o.data); };
mobileExport.mobileBackupFs.appendFile = async (o: any) => { files.set(o.path, (files.get(o.path) || '') + o.data); };
mobileExport.mobileBackupFs.rename = async (o: any) => { files.set(o.to, files.get(o.from)); files.delete(o.from); };
mobileExport.mobileBackupFs.readFile = async (o: any) => ({ data: files.get(o.path) });
mobileExport.mobileBackupFs.readdir = async () => ({ files: [...files.keys()].map(name => ({ name: name.split('/').pop() })) });
mobileExport.mobileBackupFs.deleteFile = async (o: any) => { files.delete(o.path); };
// Band B/U-06: اليومية شاملة حرفياً ومشفرة بكلمة سر البرنامج وقابلة للنقل
const autoRes = await mobileExport.autoBackupMobileIfNeeded(
  JSON.stringify(fullData), '2026-12-16', fullData.settings.profitPassword);
assert.strictEqual(autoRes.ok, true, 'Band B: نسخة يومية اتكتبت واتحققت');
const daily = [...files.values()][0];
assert.ok(daily.includes('agri-plus-backup') && !daily.includes('عميل') && !daily.includes('SECRETCODE'),
  'Band B/U-24: اليومية غلاف مشفر وبلا بيانات صريحة');

// ── U-014: حد نقل + عدّاد مختوم + reissueCount + تفعيل مطابق ──────────────
const lic: any = await import('../../src/lib/mobileLicense');
assert.strictEqual(lic.effectiveTransfersUsed(0, { reissueCount: 3 }), 0,
  'E975/عيب٦: reissueCount وحده ما يقفلش عميلاً شرعياً (افتراض موثق قابل للعكس، قرار مالك باقٍ)');
assert.strictEqual(lic.effectiveTransfersUsed(1, { reissueCount: 0 }), 1, 'U-014: عدّاد الجهاز بيتحسب');
assert.strictEqual(lic.checkLicenseTransfer({ hasStoredIdentity: true, previousTransfers: 3, sameDeviceIdentity: true }).ok, true,
  'U-014: تفعيل مطابق على نفس الجهاز ما بيتحجبش بعدّاد التدقيق');
assert.strictEqual(lic.checkLicenseTransfer({ hasStoredIdentity: true, previousTransfers: 3 }).ok, false,
  'U-014: نقلة رابعة مرفوضة');
let ledgerFile = '';
lic.transferLedgerIo.readFile = async () => ledgerFile;
lic.transferLedgerIo.writeFile = async (data: string) => { ledgerFile = data; };
await lic.recordLicenseTransfer('CODE-X');
assert.strictEqual(await lic.licenseTransfersUsed('CODE-X'), 1, 'U-014: نقلة اتسجلت');
assert.ok(ledgerFile.includes('"sig"'), 'U-014: ملف العدّاد مختوم بمفتاح الجهاز');
const tampered = JSON.parse(ledgerFile);
tampered.counts = {}; // تنزيل العدّاد بمدير ملفات
ledgerFile = JSON.stringify(tampered);
(globalThis as any).localStorage.removeItem(lic.TRANSFER_LEDGER_KEY);
assert.strictEqual(await lic.licenseTransfersUsed('CODE-X'), 0,
  'U-014: عدّاد معدَّل ختمه بايظ ما بيتحسبش كحقيقة');
// دمج استيراد ما بينزّلش
await lic.recordLicenseTransfer('CODE-Y');
await lic.mergeTransferLedgerCounts({ [lic.transferCodeKey('CODE-Y')]: 0 });
assert.strictEqual(await lic.licenseTransfersUsed('CODE-Y'), 1, 'U-014: الاستيراد ما بيصفّرش العدّاد');

// ── U-017: مرساة مختومة + ساعة رتيبة ──────────────────────────────────────
const trial: any = await import('../../src/lib/trialAnchor');
let anchorFile = '';
trial.trialAnchorIo.readFile = async () => anchorFile;
trial.trialAnchorIo.writeFile = async (data: string) => { anchorFile = data; };
const t0 = Date.now() - 20 * 24 * 3600 * 1000;
await trial.ensureTrialAnchor(t0, Date.now());
assert.ok(anchorFile.includes('"sig"'), 'U-017: مرساة التجربة مختومة');
const edited = JSON.parse(anchorFile);
edited.firstSeenAt = Date.now(); // تقديم بداية التجربة بمدير ملفات
anchorFile = JSON.stringify(edited);
const anchor = await trial.readTrialAnchor();
assert.ok(anchor && anchor.firstSeenAt <= t0 + 1000, 'U-017: مرساة معدَّلة مرفوضة، البداية الأقدم باقية');
assert.ok(trial.monotonicNowMs(Date.now() - 5 * 24 * 3600 * 1000) >= Date.now() - 60 * 1000,
  'U-017: ترجيع الساعة ما بيرجّعش الوقت الفعّال');
assert.ok(read('src/lib/mobileLicense.ts').includes('monotonicNowMs()'), 'U-017: صلاحية YEAR على الساعة الرتيبة');
assert.ok(read('src/db/storage.ts').includes('monotonicNowMs()'), 'U-017: isLicenseValid على الساعة الرتيبة');

// ── U-015: هوية مختومة لا تُنسخ + بصمة ضعيفة لا تكفي ──────────────────────
const dev: any = await import('../../src/lib/mobileDeviceId');
const docFiles = new Map<string, string>();
let hardwareId = 'HW-DEVICE-A';
dev.mobileDeviceIo.getId = async () => ({ identifier: hardwareId });
dev.mobileDeviceIo.getInfo = async () => ({ manufacturer: 'Acme', model: 'X1', platform: 'android', operatingSystem: 'android' });
dev.mobileDeviceIo.readFile = async (o: any) => {
  if (!docFiles.has(o.path)) throw new Error('not found');
  return { data: docFiles.get(o.path) };
};
dev.mobileDeviceIo.writeFile = async (o: any) => { docFiles.set(o.path, o.data); };
dev.mobileDeviceIo.deleteFile = async (o: any) => { docFiles.delete(o.path); };
const adoptedId = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
await dev.adoptMobileDeviceId(adoptedId);
assert.ok((docFiles.get('agri-plus-device-id.txt') || '').includes('"sig"'), 'U-015: ملف الهوية مختوم Keystore');
assert.ok(!docFiles.has('agri-plus-device-key.json'), 'U-015: مفتاح HMAC الصريح اتشال من Documents بعد الختم');
assert.strictEqual(await dev.getMobileDeviceId(), adoptedId, 'U-015: الهوية على نفس الجهاز ثابتة');
assert.strictEqual(await dev.isAdoptedOnThisHardware(adoptedId), true, 'U-015: تبنّي على نفس العتاد');
// نسخ Documents كله لجهاز تاني (مفتاح Keystore وعتاد مختلفان)
deviceSecret = 'device-B-secret';
hardwareId = 'HW-DEVICE-B';
(globalThis as any).localStorage.clear();
const copiedId = await dev.getMobileDeviceId();
assert.notStrictEqual(copiedId, adoptedId, 'U-015: هوية منسوخة من Documents ما بتتبنّاش على جهاز تاني');
assert.strictEqual(await dev.isAdoptedOnThisHardware(adoptedId), false, 'U-015: علامة تبنّي منسوخة مرفوضة');
deviceSecret = 'device-A-secret';
hardwareId = 'HW-DEVICE-A';

// ── U-049: قفل PIN رتيب + ضعيف لازم يتغيّر ────────────────────────────────
const lock: any = await import('../../src/lib/appLock');
assert.strictEqual(lock.isWeakPin('1234'), true, 'U-049: PIN قديم ٤ أرقام ضعيف');
assert.strictEqual(lock.isWeakPin('482916'), false, 'U-049: PIN قوي مقبول');
for (let i = 0; i < 5; i++) await lock.recordFailedAttemptAsync();
assert.ok(await lock.isLockedOutAsync(), 'U-049: قفل بعد ٥ محاولات');
const realNow = Date.now;
Date.now = () => realNow() + 10 * 60 * 1000; // تقديم ساعة الجهاز ١٠ دقائق
assert.ok(lock.lockoutRemainingMs() > 0, 'U-049: تقديم الساعة ما بيفتحش القفل داخل الجلسة');
Date.now = realNow;
await lock.resetFailedAttemptsAsync();
const gate = read('src/components/BiometricGate.tsx');
assert.ok(gate.includes('mustChangePin') && gate.includes('isWeakPin'), 'U-049: تغيير إجباري للرقم الضعيف عند الفتح');
assert.ok(read('src/pages/Settings.tsx').includes('verifyPin(currentLockPin'), 'U-049: تغيير/مسح PIN بإعادة تحقق');

// ── U-030/U-050: إنقاذ + FLAG_SECURE + مهلة إخفاء ─────────────────────────
assert.ok(gate.includes('biometric-rescue') && gate.includes('gate.rescueAvailable')
  && gate.includes('<RescueImport'),
  'E975/U-030: إنقاذ بعد فشل تحميل مؤكد لشاشة استيراد مقيدة، مش فتح تطبيق أثناء التحميل');
assert.ok(gate.includes('setScreenSecure(gate.screenSecure)'),
  'U-050/E975: FLAG_SECURE طول ما القفل مفعَّل، واحتياطاً أثناء التحميل قبل حسم الإعدادات');
assert.ok(gate.includes('HIDE_GRACE_MS'), 'U-050: مهلة إخفاء قصيرة للمشاركة/المنتقي بلا قفل فوري');
assert.ok(read('android/app/src/main/java/com/agriplus/app/ScreenGuardPlugin.java').includes('FLAG_SECURE'),
  'U-050: البلجن الأصلي بيحط FLAG_SECURE');

// ── U-047: أذونات دنيا في المانيفست وملفات البناء ─────────────────────────
const manifest = read('android/app/src/main/AndroidManifest.xml');
assert.ok(!manifest.includes('requestLegacyExternalStorage'), 'U-047: بلا legacy storage');
for (const perm of ['CAMERA', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'MANAGE_EXTERNAL_STORAGE']) {
  const line = manifest.split('\n').find(l => l.includes('android.permission.' + perm)) || '';
  assert.ok(line.includes('tools:node="remove"'), 'U-047: ' + perm + ' إزالة صريحة من المدمج');
}
// B1/M-033: قراءة التخزين معلنة لأندرويد ١٠ وأقدم بس (مراسي Documents)
{
  const line = manifest.split('\n').find(l => l.includes('android.permission.READ_EXTERNAL_STORAGE')) || '';
  assert.ok(line.includes('maxSdkVersion="29"') && !line.includes('tools:node="remove"'), 'B1/M-033 READ maxSdk29: ' + line);
}
const writeLine = manifest.split('\n').find(l => l.includes('WRITE_EXTERNAL_STORAGE')) || '';
assert.ok(writeLine.includes('maxSdkVersion="29"'), 'U-047: كتابة التخزين لأندرويد ١٠ وأقدم بس');
for (const wf of ['build-android.yml', 'release.yml']) {
  const yml = read('.github/workflows/' + wf);
  assert.ok(!/android\.permission\.(CAMERA|READ_EXTERNAL|WRITE_EXTERNAL)/.test(yml),
    'U-047: workflow ' + wf + ' ما بيحقنش أذونات تخزين/كاميرا');
}
assert.ok(read('android/app/src/main/java/com/agriplus/app/DeviceKeystorePlugin.java').includes('AES/GCM'),
  'U-016: بلجن Keystore فيه AES-GCM لتشفير البيانات');
assert.ok(read('src/db/capacitorDb.ts').includes('encryptTextAtRest'),
  'U-016: صف قاعدة الهاتف مشفّر قبل الكتابة');

console.log('PASS E974: بنود الترخيص/الأمان التسعة — إغلاق كودي مقاس بمحاكاة Keystore وجهاز تانٍ (إثبات الجهاز الحقيقي باقٍ جزئياً)');
