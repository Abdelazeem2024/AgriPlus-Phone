/**
 * E375 (r49 / D-07): حفظ سطح المكتب «يا الاتنين يا ولا واحد».
 *
 * المقاس على r48: المشرف حاكى `electronAPI.dbSave` بيرجّع
 * `{success:false, error:'SQLITE_REFUSED'}` وبعدين حفظ بيانات فيها عميل جديد:
 *   - `saveData` رجّعت **true**
 *   - المرآة المحلية اتكتبت والعميل الجديد فيها
 *   - SQLite ما اتكتبش ⇒ الطرفين مختلفين، صفر تحذير
 * يعني المحل بياخد «تم الحفظ» والبيانات في مكان واحد بس، وأول ما يفتح من
 * القاعدة العميل يختفي.
 *
 * الحارس ده بيمشي السيناريو على مسار سطح المكتب: القاعدة بترفض ⇒ false
 * ورسالة مسمّاة ومفيش كتابة على المرآة؛ والقاعدة بتقبل ⇒ true والمرآة مكتوبة
 * بنفس المحتوى (مش أكتر ولا أقل).
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';

const KEY = 'agri-plus-data';
const now = '2026-12-14T10:00:00.000Z';
const customer = (id: string, name: string) => ({
  id, name, phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: now, updatedAt: now
});

const seed = makeData({
  savedAt: now,
  customers: [customer('c1', 'عميل قديم')]
});
setupDom({ storage: { [KEY]: JSON.stringify(seed) } });

const failures: string[] = [];
const storage: any = await import('../../src/db/storage');
storage.onSaveFailure((f: any) => failures.push(String(f?.message ?? f)));

// سطح مكتب: dbLoad موجود (يعني isElectron)، والقاعدة بترفض الكتابة
const calls: any[] = [];
let dbMode: 'refuse' | 'accept' = 'refuse';
(globalThis as any).window.electronAPI = {
  dbLoad: () => ({ success: true, data: seed }),
  dbSave: async () => ({ success: false, error: 'SQLITE_REFUSED' }),
  dbSaveSync: (data: any, opts: any) => {
    calls.push({ revision: Number(data?.revision) || 0, customers: (data?.customers || []).length, opts });
    return dbMode === 'refuse'
      ? { success: false, error: 'SQLITE_REFUSED' }
      : { success: true };
  }
};

// ١) القاعدة بترفض ⇒ مفيش «تم الحفظ» ومفيش كتابة على المرآة
const loaded = storage.loadData();
// AGP-091: التحميل نفسه بيثبّت ختم إصدار المخطط على القرص (ترحيل مرة واحدة).
// القياس هنا بيبدأ **بعد** التحميل: الرفض مايزوّدش أي كتابة على المرآة.
const before = (globalThis as any).window.localStorage.getItem(KEY);
const withNew = { ...JSON.parse(JSON.stringify(loaded)), customers: [...loaded.customers, customer('c2', 'عميل جديد')] };
const refused = storage.saveData(withNew as any, { allowEmpty: true });
assert.strictEqual(refused, false, `فشل القاعدة ⇒ saveData بترجّع false، مش true — رجّعت ${refused}`);
assert.strictEqual(calls.length >= 1, true, 'والقاعدة اتنادات قبل أي كتابة محلية (مسار متزامن)');
const afterRefuse = (globalThis as any).window.localStorage.getItem(KEY);
assert.strictEqual(afterRefuse, before, 'المرآة المحلية ما اتكتبتش لما القاعدة رفضت');
assert.ok(!JSON.parse(afterRefuse).customers.some((c: any) => c.id === 'c2'),
  'والعميل الجديد مش في النسخة المحلية (الطرفين متطابقين)');
assert.ok(failures.length >= 1, 'فيه تحذير للمستخدم');
const msg = failures.join('\n');
assert.match(msg, /قاعدة البيانات رفضت الحفظ/, 'والرسالة بتقول إن القاعدة رفضت: ' + msg);
assert.match(msg, /SQLITE_REFUSED/, 'وبتسمّي سبب الرفض: ' + msg);
assert.match(msg, /مفيش حاجة اتكتبت/, 'وبتقول إن مفيش حاجة اتكتبت (مش «تم الحفظ»): ' + msg);

// ٢) القاعدة بتقبل ⇒ true، والمرآة مكتوبة، والاتنين نفس المحتوى
dbMode = 'accept';
failures.length = 0;
const okSave = storage.saveData(withNew as any, { allowEmpty: true });
assert.strictEqual(okSave, true, 'القاعدة قبلت ⇒ saveData true');
const afterOk = JSON.parse((globalThis as any).window.localStorage.getItem(KEY));
assert.ok(afterOk.customers.some((c: any) => c.id === 'c2'), 'والعميل الجديد في المرآة المحلية');
assert.strictEqual(afterOk.customers.length, withNew.customers.length, 'نفس عدد العملاء في الطرفين');
assert.strictEqual(failures.length, 0, 'ومفيش تحذير فشل في المسار الناجح');

// ٣) المسار القديم (preload قديم بلا dbSaveSync) لسه بيحفظ — ما اتقفلش
(globalThis as any).window.electronAPI = { dbLoad: () => ({ success: true, data: seed }), dbSave: async () => ({ success: true }) };
const legacy = storage.saveData({ ...JSON.parse(JSON.stringify(loaded)), notes: 'قديم' } as any, { allowEmpty: true });
assert.strictEqual(legacy, true, 'نسخة قديمة من الـpreload لسه بتحفظ');

console.log('PASS E375: قاعدة ترفض ⇒ false + رسالة مسمّاة + مفيش كتابة محلية · قاعدة تقبل ⇒ true والطرفين متطابقين · المسار القديم شغال');
