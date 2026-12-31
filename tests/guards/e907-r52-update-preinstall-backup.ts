/**
 * E907 (AGP-095): نسخة بيانات قبل أي تثبيت — شرط مش محاولة.
 * العيب على r52: appUpdate.ts كان بيستورد @noble/ed25519 و@capacitor/core
 * وfilesystem وpackage.json بس — writeSafetyBackup مش موجود في المسار،
 * فالتطبيق كان بيتثبت فوق نفسه بلا أي نسخة بيانات.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom } from './lib/harness';
import { makeSignedUpdate, stubUpdateFetch, stubUpdateStorage } from './lib/update-fixtures';

setupDom({});
const au: any = await import('../../src/lib/appUpdate');
const us: any = await import('../../src/lib/updateSafety');
const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

const fx = await makeSignedUpdate({ versionCode: 1070500 });
const fetcher = stubUpdateFetch(fx);
stubUpdateStorage(au);
us.updateBackupIo.writeFile = async () => ({}); // مفيش مساحة تطبيق في بيئة الاختبار

const order: string[] = [];
au.updateInstallerIo.canInstall = async () => { order.push('canInstall'); return { allowed: true }; };
au.updateInstallerIo.install = async () => { order.push('install'); return { started: true }; };

// ── ١) مفيش كاتب نسخة ⇒ مفيش تثبيت ────────────────────────────────────
au.setUpdateSafetyWriter(null);
const noWriter = await au.checkForUpdate({ currentVersionCode: 1070000, autoInstall: true });
assert.ok(!order.includes('install'), 'مفيش تثبيت من غير نسخة بيانات');
assert.strictEqual(noWriter.backupFailed, true, 'والحالة معلَّمة إن السبب نسخة البيانات');
assert.ok(/نسخة/.test(String(noWriter.reason)), 'والرسالة بتقول نسخة — ' + noWriter.reason);

// ── ٢) الكاتب رفض (مساحة/فشل) ⇒ مفيش تثبيت ────────────────────────────
au.setUpdateSafetyWriter(async () => ({ ok: false, message: 'مساحة غير كافية' }));
const failed = await au.checkForUpdate({ currentVersionCode: 1070000, autoInstall: true });
assert.ok(!order.includes('install'), 'ولا تثبيت لما النسخة تفشل');
assert.strictEqual(failed.backupFailed, true, 'ومعلَّم بالفشل');
assert.ok(String(failed.reason).includes('مساحة غير كافية'), 'والسبب الحقيقي بيوصل للمستخدم — ' + failed.reason);

// ── ٣) الكاتب نجح ⇒ النسخة قبل التثبيت ────────────────────────────────
order.length = 0;
au.setUpdateSafetyWriter(async () => { order.push('backup'); return { ok: true, key: 'agri-plus-pre-update-x' }; });
const done = await au.checkForUpdate({ currentVersionCode: 1070000, autoInstall: true });
assert.deepStrictEqual(order, ['canInstall', 'backup', 'install'],
  'الترتيب: إذن ⇒ نسخة ⇒ تثبيت — الموجود: ' + order.join(' ⇒ '));
assert.strictEqual(done.state, 'installed-pending', 'والتثبيت اتبدأ — ' + JSON.stringify(done.state));

// ── ٤) الدالة الحقيقية: نسخة داخلية محمية (E975) + سقف ٥ ────────────────
(globalThis as any).localStorage.clear();
const real = await us.writePreUpdateBackup({
  customers: [{ id: 'c1', name: 'عميل' }],
  settings: { name: 'شركة', appLockPinHash: 'deadbeef', profitPassword: 'secret-pass' },
  license: { licenseCode: 'AGRI-CODE', machineId: 'M-1' }
});
assert.strictEqual(real.ok, true, 'النسخة اتكتبت');
const saved = (globalThis as any).localStorage.getItem(real.key!);
// E975 (عيب ٥): نسخة ما قبل التحديث داخلية محمية — مجرّدة الأسرار
// (ومشفّرة لو Keystore متاح)، والبيانات بترجع بفك الحماية على نفس الجهاز
assert.ok(saved && !saved.includes('deadbeef'), 'تجزئة القفل مش صريحة في النسخة الداخلية');
assert.ok(!saved.includes('secret-pass'), 'ولا كلمة سر الأرباح');
assert.ok(!saved.includes('AGRI-CODE'), 'ولا كود التفعيل');
const atRest: any = await import('../../src/lib/atRestCrypto');
const unprotected = await atRest.unprotectInternalBackupJson(saved);
assert.ok(unprotected && unprotected.includes('c1'), 'البيانات نفسها بترجع بفك الحماية على نفس الجهاز');
assert.ok(!unprotected.includes('AGRI-CODE'), 'والمفكوكة مجرّدة الأسرار');
assert.strictEqual((globalThis as any).localStorage.getItem('agri-plus-pre-update-latest'), real.key,
  'وفيه مؤشر على آخر نسخة');

for (let i = 0; i < 8; i++) await us.writePreUpdateBackup({ customers: [] });
const allKeys = us.updateBackupIo.keys().filter((k: string) =>
  k.startsWith('agri-plus-pre-update-') && k !== 'agri-plus-pre-update-latest');
// E1037: السقف على النسخ المنطقية — مفاتيح الأجزاء (#pN) تابعة لنسختها
const keys = allKeys.filter((k: string) => !/#p\d+$/.test(k));
assert.ok(keys.length <= us.MAX_UPDATE_BACKUPS,
  `سقف النسخ ${us.MAX_UPDATE_BACKUPS} — الموجود: ${keys.length}`);
assert.ok(allKeys.filter((k: string) => /#p\d+$/.test(k))
  .every((k: string) => keys.includes(k.replace(/#p\d+$/, ''))),
  'ولا جزء يتيم بلا نسخته');

// ── ٥) الشاشة بتربط الكاتب بالبيانات الحالية ──────────────────────────
const settings = read('src/pages/Settings.tsx');
assert.ok(/setUpdateSafetyWriter\(async \(\) => \{[\s\S]{0,200}writePreUpdateBackup\(data\)/.test(settings),
  'شاشة التحديث بتوصّل نسخة البيانات بالبيانات الحالية قبل أي تثبيت');

fetcher.restore();
console.log('PASS E907: التثبيت بيتوقف لو نسخة البيانات مأخدتش، والنسخة بتتاخد قبل التثبيت ومجرَّدة من الأسرار وبسقف ٥');
