/**
 * E905 (AGP-093): إذن التثبيت بيتسأل **قبل** التنزيل، والزرار اللي بيفتح إعدادات
 * التثبيت بقى موصول.
 * العيب على r52: الترتيب كان تنزيل + تحقق (:296) وبعدها canInstall (:302)،
 * وopenInstallSettings معرّفة في البلجن والجافا وبلا أي مستدعي.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom } from './lib/harness';
import { makeSignedUpdate, stubUpdateFetch, stubUpdateStorage, stubInstaller } from './lib/update-fixtures';

setupDom({});
const au: any = await import('../../src/lib/appUpdate');
const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

const fx = await makeSignedUpdate({ versionCode: 1070500 });
const fetcher = stubUpdateFetch(fx);
stubUpdateStorage(au);
// AGP-095: نسخة الأمان مزيّفة هنا — الحارس ده بيقيس الإذن لوحده
au.setUpdateSafetyWriter(async () => ({ ok: true }));

// ── ١) من غير إذن: مفيش أي تنزيل ──────────────────────────────────────
const order: string[] = [];
au.updateInstallerIo.canInstall = async () => { order.push('canInstall'); return { allowed: false }; };
au.updateInstallerIo.install = async () => { order.push('install'); return { started: true }; };

const res = await au.checkForUpdate({ currentVersionCode: 1070000, autoInstall: true });
assert.strictEqual(fetcher.apkFetches(), 0,
  'مافيش تنزيل قبل إذن التثبيت — عدد تنزيلات APK: ' + fetcher.apkFetches() + ' (كان بينزّل الأول)');
assert.strictEqual(res.state, 'available', 'الحالة: فيه تحديث بس محتاج إذن — ' + JSON.stringify(res.state));
assert.strictEqual(res.needsPermission, true, 'ومعلَّم إن السبب إذن التثبيت (عشان يظهر الزرار)');
assert.ok(!order.includes('install'), 'ومفيش أي محاولة تثبيت');

// ── ٢) بإذن: تنزيل، وبعدين تثبيت — والترتيب محفوظ ─────────────────────
const order2: string[] = [];
au.updateInstallerIo.canInstall = async () => { order2.push('canInstall'); return { allowed: true }; };
au.updateInstallerIo.install = async () => { order2.push('install'); return { started: true }; };
const res2 = await au.checkForUpdate({ currentVersionCode: 1070000, autoInstall: true });
assert.strictEqual(fetcher.apkFetches(), 1, 'بإذن: التنزيل حصل');
assert.strictEqual(res2.state, 'installed-pending', 'والتثبيت اتبدأ — ' + JSON.stringify(res2.state));
assert.deepStrictEqual(order2, ['canInstall', 'install'], 'الترتيب: إذن ⇒ ... ⇒ تثبيت — الموجود: ' + order2.join(' ⇒ '));

// ── ٣) الترتيب في المصدر نفسه (فحص ثابت مكمّل) ────────────────────────
const src = read('src/lib/appUpdate.ts');
const body = src.slice(src.indexOf('export async function checkForUpdate'));
const iCan = body.indexOf('canInstallUpdate()');
const iDl = body.indexOf('downloadAndVerify(gate.manifest');
assert.ok(iCan > 0 && iDl > 0, 'الاتنين موجودين في المسار');
assert.ok(iCan < iDl, 'الإذن مكتوب قبل التنزيل في الكود (كان بعد)');

// ── ٤) الزرار: openInstallSettings بقى موصول ومستدعى ──────────────────
assert.strictEqual(typeof au.openInstallSettings, 'function', 'فيه دالة مفتوحة للشاشة');
let openedCalls = 0;
au.updateInstallerIo.openInstallSettings = async () => { openedCalls++; };
const opened = await au.openInstallSettings();
assert.strictEqual(openedCalls, 1, 'الدالة بتنادي البلجن');
assert.strictEqual(opened.ok, true, 'وبترجّع نتيجة مفهومة');
const settings = read('src/pages/Settings.tsx');
assert.ok(/au\.openInstallSettings\(\)/.test(settings), 'شاشة الإعدادات بتنادي openInstallSettings');
assert.ok(/updateNeedsPermission/.test(settings), 'وفيه زرار بيظهر لما الحالة محتاجة إذن');
const java = read('android/app/src/main/java/com/agriplus/app/UpdateInstallerPlugin.java');
assert.ok(/public void openInstallSettings\(PluginCall call\)/.test(java), 'الجافا فيها الدالة (كانت بلا مستدعي)');

fetcher.restore();
console.log('PASS E905: إذن التثبيت بيتسأل قبل أي تنزيل، والزرار اللي بيفتح إعدادات التثبيت بقى موصول بالشاشة');
