/**
 * E419 (AGP-006 · AGP-008 · P-001 · P-003): «تصدير البرنامج نفسه مايتستوردش» و
 * «استعادة أي نسخة أقدم من آخر حفظ بتفشل دايماً».
 *
 * العيبان الاتنين كانوا في نفس المكان: البصمة بتتحسب على المحتوى قبل تجريد
 * الأسرار (فتنكسر)، وبوابة «الكاتب القديم» بترفض أي `revision` أقل من اللي على
 * القرص حتى لما الاستعادة متعمَّدة (`allowStaleWrite` كان معلن ومش مقروء).
 *
 * الحارس بيقيس الحاجتين مع بعض، بالسيناريو اللي المستخدم بيعمله فعلاً:
 * بيانات فيها أسرار حقيقية (كلمة أرباح + PIN + كود ترخيص + معرّف جهاز) و`revision`
 * حقيقي ⇒ تصدير ⇒ عملية تانية بعدها ⇒ استرجاع التصدير ⇒ لازم ينجح ويرجّع
 * البيانات القديمة، **وبدون** ما الحماية تتفتح للكاتب القديم العادي.
 */
import assert from 'node:assert';
import { setupDom, makeData, STORAGE_KEY } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const cust = (id: string, name: string) => ({ id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now });

setupDom({});
const W = () => (globalThis as any);
W().window.confirm = () => true;
W().window.alert = () => {};
const seed: any = makeData({ customers: [cust('c1', 'عميل أول')] });
seed.revision = 56;
seed.savedAt = now;
seed.settings.profitPassword = 'hash$real';
seed.settings.appLockPinHash = 'pbkdf2$120000$aabb$ccdd';
seed.license = { activated: true, type: 'permanent', machineId: 'dev-1', activatedAt: now, licenseCode: 'AGRI2.real.sig' };
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));

const storage: any = await import('../../src/db/storage');
const integrity: any = await import('../../src/lib/dataIntegrity');

// ── ١) التصدير نفسه: الأسرار بتتشال والبصمة سليمة على المحتوى المجرَّد ──
// بند 6: المختوم مجمّد — الإضافة بنسخ-عند-الكتابة زي المتجر
const d1 = { ...storage.loadData(), customers: [...storage.loadData().customers, cust('c2', 'حفظ أول')] };
assert.strictEqual(await storage.saveData(d1), true, 'حفظ أول');
const exported = storage.exportToJSON();
const exp: any = JSON.parse(exported);
assert.ok(exp.settings.profitPassword, 'كلمة سر الأرباح في النسخة الشاملة (شمول المالك)');
assert.ok(exp.settings.appLockPinHash, 'تجزئة PIN في النسخة الشاملة');
assert.ok(exp.license.licenseCode, 'كود التفعيل في النسخة الشاملة');
assert.ok(exp.license.machineId, 'معرّف الجهاز في النسخة الشاملة');
assert.strictEqual(integrity.verifyIntegrity(exp), 'ok',
  'بصمة الملف المصدَّر سليمة على محتواه الشامل (الختم بعد بناء النسخة الكاملة)');

// ── ٢) عملية تانية بعد التصدير (إصدار أحدث على القرص) ──
await new Promise(r => setTimeout(r, 15));
const d2 = { ...storage.loadData(), customers: [...storage.loadData().customers, cust('c3', 'حفظ تاني')] };
assert.strictEqual(await storage.saveData(d2), true, 'حفظ تاني');
const diskRev = storage.loadData().revision;
assert.ok(diskRev > Number(exp.revision), `القرص أحدث من الملف المصدَّر (${diskRev} > ${exp.revision})`);

// ── ٣) استعادة النسخة الأقدم المتعمَّدة: لازم تنجح ──
const restored = await storage.importFromJSON(exported, { acknowledgeMissing: true });
assert.strictEqual(restored.success, true, 'استعادة نسخة أقدم من آخر حفظ لازم تنجح: ' + restored.message);
const after = storage.loadData();
const ids = after.customers.map((c: any) => c.id);
assert.deepStrictEqual(ids, ['c1', 'c2'], 'والبيانات رجعت لحالة الملف: ' + JSON.stringify(ids));
assert.ok(Number(after.revision) > diskRev, 'والإصدار طلع فوق اللي على القرص (مفيش رجوع للخلف): ' + after.revision);
assert.strictEqual(integrity.verifyIntegrity(after), 'ok', 'وبعد الاستعادة البيانات مختومة سليمة');

// ── ٤) تحكّم: الكاتب القديم العادي لسه مرفوض (الحماية مااتفتحتش) ──
const stale: any = JSON.parse(JSON.stringify(storage.loadData()));
stale.revision = 1;                      // نسخة قديمة جداً
stale.customers.push(cust('c9', 'كتابة قديمة'));
const staleOk = await storage.saveData(stale);
assert.strictEqual(staleOk, false, 'حفظ عادي بنسخة أقدم من القرص لسه مرفوض');
assert.ok(String(storage.getLastSaveFailure() || '').length > 0, 'ومعاه سبب مكتوب للمستخدم');

console.log('PASS e419: تصدير البرنامج بيتستورد، والاستعادة المتعمَّدة لنسخة أقدم بتنجح، والكاتب القديم العادي لسه مرفوض');
