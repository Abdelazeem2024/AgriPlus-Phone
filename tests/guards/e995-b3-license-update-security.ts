/**
 * E995 (Band B3): ترخيص/تحديث/أمان — M-053..M-062, M-069..M-073.
 * - تبنّي صريح دايماً + بوابة من عدّاد النقلات لا التدقيق (M-053/M-059)
 * - أداة الريبو: هاتف PROD-002 بمفتاح الهاتف + DAYS (M-054/M-055/M-058)
 * - التصدير مفتوح بعد الانتهاء بقرار المالك، والإنقاذ شغال (M-056)
 * - إعادة حساب ترخيص/تجربة + شارة «متبقي X يوم تجريبي» (M-057/M-071)
 * - مصدر مفاتيح واحد شامل المحقون (M-060)، مهلة تنزيل بالحجم (M-061)
 * - كاش إعلانات يعاد تحقق توقيعه + صورة داخل التوقيع (M-062)
 * - مفيش ثابت مفتاح حاسوب (M-073)، أذونات مقيدة (M-070)
 * - محاولات قفل الأشد من كل المرايا في التصدير/الاستيراد (M-072)
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setupDom, makeData } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const ls: any = (globalThis as any).localStorage;

const ml: any = await import('../../src/lib/mobileLicense');
const keys: any = await import('../../src/lib/licenseKeys');
const storage: any = await import('../../src/db/storage');

// ── M-073/M-060: مصدر واحد، مفيش ثابت مفتاح حاسوب ───────────────────
assert.strictEqual('PUBLIC_KEY_HEX' in ml, false, 'M-073: ثابت مفتاح الحاسوب اتشال');
assert.deepStrictEqual(ml.ACCEPTED_PRODUCTS, keys.ACCEPTED_PRODUCTS,
  'M-060: المتحقق الكامل بيقرا قايمة licenseKeys نفسها');
assert.ok(read('src/lib/licenseCodeVerify.ts').includes('ACCEPTED_PRODUCTS'),
  'M-060: متحقق الربط بيقرا نفس القايمة (شجرة + محقون)');
assert.strictEqual(ml.ACCEPTED_PRODUCTS[0].productId, 'PROD-002', 'منتج الهاتف PROD-002');

// حقن فعلي في عملية فرعية: كود موقّع بالمفتاح المحقون يتربط بالهوية
{
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubHex = (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
  const machine = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const payload = ['PROD-002', machine, 'PERM', 'PERM', '20261201', '0', '20261201'].join('|');
  const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey);
  const code = `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
  const script = `
    const keys = await import(${JSON.stringify(path.join(root, 'src/lib/licenseKeys.ts'))});
    const ml = await import(${JSON.stringify(path.join(root, 'src/lib/mobileLicense.ts'))});
    const bind = await import(${JSON.stringify(path.join(root, 'src/lib/licenseCodeVerify.ts'))});
    const same = JSON.stringify(keys.ACCEPTED_PRODUCTS) === JSON.stringify(ml.ACCEPTED_PRODUCTS);
    const hasInjected = keys.ACCEPTED_PRODUCTS.some(p => p.publicKeyHex === process.env.TEST_PUB);
    const bound = await bind.verifyCodeBindsToDevice(process.env.TEST_CODE, ${JSON.stringify(machine)});
    console.log(JSON.stringify({ same, hasInjected, bound: bound.ok }));
  `;
  const scriptPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agri-inject-')), 'probe.mts');
  fs.writeFileSync(scriptPath, script);
  const child = spawnSync(path.join(root, 'node_modules/.bin/tsx'),
    [scriptPath],
    { encoding: 'utf8', cwd: root, env: { ...process.env, NODE_ENV: 'test',
      VITE_AGRI_PUBLIC_KEY_HEX: pubHex, VITE_AGRI_PRODUCT_ID: 'PROD-002',
      TEST_PUB: pubHex, TEST_CODE: code } });
  assert.strictEqual(child.status, 0, 'عملية الحقن اشتغلت: ' + child.stderr.slice(0, 300));
  const out = JSON.parse(child.stdout.trim().split('\n').pop() || '{}');
  assert.deepStrictEqual(out, { same: true, hasInjected: true, bound: true },
    'M-060: المفتاح المحقون مقبول في التفعيل والربط معاً من مصدر واحد');
}

// ── M-053/M-059: تبنّي صريح + بوابة من العدّاد ──────────────────────
const freshAdopt = ml.checkLicenseTransfer({
  hasStoredIdentity: false, previousTransfers: 0, adoptionToOtherIdentity: true });
assert.strictEqual(freshAdopt.needsConfirm, true, 'M-053: جهاز جديد + كود هوية تانية = تأكيد صريح، مش صامت');
assert.strictEqual(ml.checkLicenseTransfer({
  hasStoredIdentity: false, previousTransfers: 0, adoptionToOtherIdentity: true, confirmed: true }).ok,
  true, 'بعد التأكيد التبنّي بيكمل (استرجاع فاقد جهازه ما اتكسرش)');
assert.strictEqual(ml.checkLicenseTransfer({
  hasStoredIdentity: true, previousTransfers: 3, sameDeviceIdentity: true }).ok,
  true, 'تفعيل مطابق على نفس الجهاز ما بيتحجبش بالحد');
assert.strictEqual(ml.checkLicenseTransfer({
  hasStoredIdentity: true, previousTransfers: 3, adoptionToOtherIdentity: true, confirmed: true }).ok,
  false, 'حد النقلات على الجهاز بيوقف التبنّي');
const ctxSrc = read('src/store/AppContext.tsx');
assert.ok(ctxSrc.includes('licenseTransfersUsed(code)'), 'M-059: البوابة من عدّاد النقلات المستقل');
assert.ok(!ctxSrc.includes("a.action === 'license_adopt'"), 'M-059: التدقيق مش مصدر حد');

// ── M-057: إعادة حساب دورية/رجوع + شارة التجربة ─────────────────────
assert.ok(ctxSrc.includes('setInterval') && ctxSrc.includes('60 * 1000'),
  'M-057: إعادة حساب كل دقيقة');
assert.ok(ctxSrc.includes("visibilityState === 'visible'") && ctxSrc.includes("addEventListener('focus'"),
  'M-057: إعادة حساب عند الرجوع للواجهة');
assert.ok(ctxSrc.includes('awaitPendingPhoneWrite'), 'M-057: مفيش قطع لحفظ جارٍ قبل القفل');
const topBar = read('src/components/TopBar.tsx');
assert.ok(topBar.includes('متبقي {trialDaysLeft} يوم تجريبي'), 'شارة التجربة بالنص المطلوب');
assert.ok(/data-testid="trial-days-left" className=\{`inline /.test(topBar) && !/trial-days-left" className=\{`[^`]*\bhidden\b/.test(topBar), 'الشارة ظاهرة على الموبايل');

// ── M-056/M-071: التصدير مفتوح بعد الانتهاء، الإنقاذ والتجربة ثابتة ──
const receiverTrialStart = new Date(Date.now() - 40 * 86400000).toISOString();
const expired = makeData({
  customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' }],
  trialStart: receiverTrialStart, trialPeriodDays: 30
});
ls.setItem('agri-plus-data', JSON.stringify(expired));
storage.restoreMemoryCache?.(null);
storage.loadData();
assert.strictEqual(storage.isLicenseValid(), false, 'تجربة منتهية فعلاً');
assert.strictEqual(JSON.parse(storage.exportToJSON()).customers[0].id, 'c1',
  'M-056: التصدير مفتوح عند الانتهاء بقرار المالك');
assert.strictEqual(JSON.parse(await storage.exportToJSONAsync()).customers[0].id, 'c1',
  'M-056: مسار التصدير غير المتزامن مفتوح كمان');

// استيراد إنقاذ شغال وهو منتهي، وتجربة المستقبِل ما بتتغيرش في أي اتجاه
for (const incomingTrial of [new Date().toISOString(), '2020-01-01T00:00:00.000Z']) {
  const rescue = makeData({
    customers: [{ id: 'c2', name: 'عميل إنقاذ', openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' }],
    trialStart: incomingTrial, trialPeriodDays: 30
  });
  const file = JSON.stringify(storage.buildCompleteBackup(rescue));
  const res = await storage.importFromJSON(file, { acknowledgeMissing: true });
  assert.strictEqual(res.success, true, 'M-056: استيراد الإنقاذ شغال عند الانتهاء: ' + res.message);
  // Band B: بداية التجربة بالأقدم — ملف أحدث ما يجدّدش، وملف أقدم
  // يفضل منتهياً؛ المستقبِل ما بياخدش تجربة أجدد من بتاعته أبداً.
  const expectedTrial = Date.parse(incomingTrial) < Date.parse(receiverTrialStart)
    ? incomingTrial : receiverTrialStart;
  assert.strictEqual(storage.loadData().trialStart, expectedTrial,
    'M-071/Band B: تجربة المستقبِل ما بتتجددش بالاستيراد في أي اتجاه');
  assert.strictEqual(storage.loadData().customers[0].id, 'c2', 'بيانات الإنقاذ وصلت');
}
assert.strictEqual(JSON.parse(storage.exportToJSON()).customers[0].id, 'c2', 'التصدير مفتوح بعد إنقاذ بلا ترخيص');

// بعد التفعيل التصدير شغال والبيانات زي ما هي
const activated = { ...storage.loadData(),
  license: { activated: true, type: 'permanent', machineId: 'M1', licenseCode: 'AGRI2.X.Y' } };
assert.strictEqual(storage.saveData(activated, { allowEmpty: true }), true, 'حفظ التفعيل');
const exportedAfter = JSON.parse(storage.exportToJSON());
assert.strictEqual(exportedAfter.customers[0].id, 'c2', 'M-056: بعد التفعيل التصدير شغال والبيانات محفوظة');

// ── M-072: محاولات القفل الأشد من كل المرايا ────────────────────────
const appLock: any = await import('../../src/lib/appLock');
let vaultState: any = { fails: 7, lockedUntil: 1893456000000 };
appLock.lockDurableIo.read = async () => vaultState;
appLock.lockDurableIo.write = async (s: any) => { vaultState = { ...s }; };
appLock.lockDocumentsIo.readFile = async () => null;
appLock.lockDocumentsIo.writeFile = async () => {};
ls.setItem('agri-lock-attempts', JSON.stringify({ fails: 2, lockedUntil: 0 }));
const complete = await storage.buildCompleteBackupAsync(storage.loadData());
assert.strictEqual(complete.deviceState.lockAttempts.fails, 7,
  'M-072: التصدير بيحمل محاولات الـvault الأشد، مش الكاش بس');
await storage.applyDeviceState({ lockAttempts: { fails: 11, lockedUntil: 1893456000000 } });
assert.strictEqual(vaultState.fails, 11, 'M-072: الاستيراد بيكتب الأشد في الـvault كمان');
assert.strictEqual(JSON.parse(ls.getItem('agri-lock-attempts')).fails, 11, 'والكاش متزامن');

// ── M-061: مهلة تنزيل بالحجم + رسالة شبكة مميزة ─────────────────────
const au: any = await import('../../src/lib/appUpdate');
assert.strictEqual(au.downloadTotalMsForSize(0), 120000, 'حد أدنى ١٢٠ ثانية');
const ninetyMb = au.downloadTotalMsForSize(90 * 1024 * 1024);
assert.ok(ninetyMb > 360000 && ninetyMb < 600000,
  `٩٠MB مهلتها ${(ninetyMb / 1000).toFixed(0)} ثانية (كانت ١٢٠ ثابتة)`);
assert.strictEqual(au.downloadTotalMsForSize(10 * 1024 * 1024 * 1024), 30 * 60 * 1000, 'سقف ٣٠ دقيقة');
{
  const realFetch = (globalThis as any).fetch;
  (globalThis as any).fetch = (_url: string, opts: any) => new Promise((_res, rej) => {
    opts.signal.addEventListener('abort', () => rej(new Error('aborted')));
  });
  try {
    const r = await au.downloadBytes('https://example.test/app.apk', 1024,
      { policy: { totalMs: 30, stallMs: 60000, maxAttempts: 1 } });
    assert.strictEqual(r.ok, false, 'مهلة قصيرة بتفشل');
    assert.ok(/شبكة/.test(r.reason) && /مش مشكلة بصمة/.test(r.reason),
      'M-061: رسالة المهلة بتفرّق الشبكة عن البصمة: ' + r.reason);
  } finally { (globalThis as any).fetch = realFetch; }
}

// ── M-062: كاش إعلانات يعاد تحققه + صورة داخل التوقيع ───────────────
const ann: any = await import('../../src/lib/announcements');
{
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubHex = (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
  const items = [{ id: 'a1', title: 'إعلان', body: 'نص', date: '2026-12-18',
    imageUrl: 'https://example.test/ad.png' }];
  const feedBase = { product: 'com.agriplus.app', publishedAt: '2026-12-18T00:00:00Z',
    expiresAt: '2027-03-18T00:00:00Z', items };
  const signature = crypto.sign(null, Buffer.from(ann.announcementPayload(feedBase), 'utf8'),
    privateKey).toString('base64');
  const feed = { ...feedBase, signature };
  const now = Date.parse('2026-12-20T00:00:00Z');
  ls.setItem('agri-announcements-cache', JSON.stringify(feed));
  const cached = await ann.verifiedCachedAnnouncements(pubHex, now);
  assert.deepStrictEqual(cached, items, 'M-062: كاش موقّع سليم بيظهر بصورته');
  const tampered = { ...feed, items: [{ ...items[0], imageUrl: 'https://evil.test/x.png' }] };
  ls.setItem('agri-announcements-cache', JSON.stringify(tampered));
  assert.deepStrictEqual(await ann.verifiedCachedAnnouncements(pubHex, now), [],
    'M-062: تبديل الصورة في الكاش بيكسر التوقيع فما بيظهرش');
  ls.setItem('agri-announcements-cache', JSON.stringify(feed));
  assert.deepStrictEqual(
    await ann.verifiedCachedAnnouncements(pubHex, Date.parse('2027-04-01T00:00:00Z')), [],
    'M-062: كاش منتهي ما بيظهرش');
  ls.setItem('agri-announcements-cache', JSON.stringify(items));
  assert.deepStrictEqual(await ann.verifiedCachedAnnouncements(pubHex, now), [],
    'M-062: كاش قديم بلا توقيع بيترمي');
  const httpFeed = { ...feedBase, items: [{ ...items[0], imageUrl: 'http://example.test/a.png' }], signature };
  assert.strictEqual(await ann.verifyAnnouncementFeed(httpFeed, pubHex, now), null,
    'صورة http مرفوضة');
  // أداة التوقيع بتوقّع الصورة داخل الحمولة
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-ann-'));
  const seed = (privateKey.export({ type: 'pkcs8', format: 'der' }) as Buffer).subarray(-32).toString('hex');
  fs.writeFileSync(path.join(dir, 'input.json'), JSON.stringify({ items }));
  fs.writeFileSync(path.join(dir, 'key.txt'), seed);
  const sign = spawnSync(process.execPath,
    [path.join(root, 'tools/sign-announcements.mjs'),
     path.join(dir, 'input.json'), path.join(dir, 'key.txt'), path.join(dir, 'out.json')],
    { encoding: 'utf8' });
  assert.strictEqual(sign.status, 0, 'أداة التوقيع اشتغلت: ' + sign.stderr);
  const signed = JSON.parse(fs.readFileSync(path.join(dir, 'out.json'), 'utf8'));
  assert.deepStrictEqual(await ann.verifyAnnouncementFeed(signed, pubHex), items,
    'مخرج أداة التوقيع بصورة بيتحقق في البرنامج');
  assert.ok(read('src/components/NotificationBell.tsx').includes('item.imageUrl'),
    'الجرس بيعرض الصورة فوق النص');
}

// ── M-054/M-055/M-058: أداة الريبو تولّد DAYS7 هاتف صحيح في شجرة مؤقتة ──
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-gen-'));
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubHex = (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
  fs.mkdirSync(path.join(dir, 'license-generator'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/lib'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'electron'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'keys/phone'), { recursive: true });
  fs.copyFileSync(path.join(root, 'license-generator/generate.cjs'),
    path.join(dir, 'license-generator/generate.cjs'));
  fs.copyFileSync(path.join(root, 'electron/license.cjs'), path.join(dir, 'electron/license.cjs'));
  fs.writeFileSync(path.join(dir, 'src/lib/treeProducts.ts'),
    `export const TREE_PRODUCTS = [{ productId: 'PROD-002', publicKeyHex: '${pubHex}', label: 'test' }];\n`);
  fs.writeFileSync(path.join(dir, 'keys/phone/private-key.pem'),
    privateKey.export({ type: 'pkcs8', format: 'pem' }) as string);
  const machine = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
  const run = spawnSync(process.execPath,
    [path.join(dir, 'license-generator/generate.cjs'), machine, 'DAYS7',
     '--key-dir', path.join(dir, 'keys/phone')],
    { encoding: 'utf8', env: { ...process.env, AGRI_ISSUED_DIR: path.join(dir, 'issued') } });
  assert.strictEqual(run.status, 0, 'توليد DAYS7 نجح: ' + run.stderr);
  assert.ok(run.stdout.includes(pubHex.slice(0, 12)), 'بصمة المفتاح مطبوعة قبل التسليم');
  const code = (run.stdout.match(/AGRI2\.[A-Za-z0-9_\-.]+\.[A-Za-z0-9_\-]+/) || [])[0];
  assert.ok(code, 'الكود طلع');
  const payload = Buffer.from(code.split('.')[1], 'base64url').toString('utf8');
  assert.ok(payload.startsWith(`PROD-002|${machine}|DAYS7|7|`),
    'M-058: صيغة DAYS7 القانونية: ' + payload);
  const verified = await ml.verifyMobileLicenseCode(code, machine, { publicKeyHex: pubHex });
  assert.strictEqual(verified.valid, true, 'الهاتف بيقبل كود الأداة: ' + verified.message);
  const readme = read('license-generator/README.md');
  assert.ok(!readme.includes('--product PROD-006') && readme.includes('DAYS7'),
    'M-055: الدليل PROD-002 + DAYS، مفيش تعليمة PROD-006');
}

// ── M-069/M-070: قفل مفتاح الاختبار + أذونات مقيدة ──────────────────
assert.ok(read('src/lib/mobileLicense.ts').includes("process.env.NODE_ENV === 'test'"),
  'M-069: مفتاح الاختبار مقفول بوضع الاختبار (إثبات الباندل/APK على البناء النهائي)');
const manifest = read('android/app/src/main/AndroidManifest.xml');
assert.ok(manifest.includes('READ_EXTERNAL_STORAGE" android:maxSdkVersion="29"'), 'قراءة تخزين ≤29 بس');
assert.ok(manifest.includes('WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29"'), 'كتابة تخزين ≤29 بس');
assert.ok(manifest.includes('MANAGE_EXTERNAL_STORAGE" tools:node="remove"'), 'مفيش إدارة تخزين واسعة');

console.log('PASS E995: B3 ترخيص/تحديث/أمان — تبنّي صريح، مولّد هاتف+DAYS، تصدير مفتوح بعد الانتهاء مع إنقاذ، إعادة حساب+شارة، مصدر مفاتيح واحد، مهلة بالحجم، كاش إعلانات متحقَّق+صورة موقّعة، محاولات قفل أشد');
