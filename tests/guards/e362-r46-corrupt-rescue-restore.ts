/**
 * E362 (r46 / D-08b): بيانات تالفة ⇒ لافتة ظاهرة + **مسار استرجاع واحد** —
 * اللي البرنامج بيقوله للمحل هو اللي بيحصل.
 *
 * تصحيح r47 (ملاحظة المشرف على r46 في كروم حقيقي): اللافتة والزرارين كانوا
 * شغالين في r46. الحارس ده مش «إصلاح» — هو **قفل على السلوك الموجود**، وبيمنع
 * رجوع ميكانيزم تاني (استرجاع داخلي بيكتب على المفتاح الرئيسي) جنب اللافتة.
 *
 * المسارات اللي بيتعدّدها:
 *   ١) localStorage تالف  → نسخة إنقاذ + لافتة بتسمّيها
 *   ٢) تحميل سليم         → صفر لافتة
 *   ٣) المسار اللي البرنامج بيقوله (الإعدادات ← استيراد JSON) موجود ومربوط
 *   ٤) مسار التحميل التاني (SQLite/الهاتف) بيمر على نفس الدالة — مش نسخة تانية
 *   ٥) مفيش ميكانيزم استرجاع تاني في الكود
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const store = new Map<string, string>();
const g = globalThis as any;
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() { return store.size; },
  clear: () => store.clear()
};

const now = '2026-12-14T00:00:00.000Z';
const corrupt = '{"customers":[{"id":"c1","name":"عميل الإصلاح","phone":"","address":"","region":"","notes":"","status":"active","openingBalance":0,"createdAt":"' + now + '","updatedAt":"' + now + '"}],"invoices":[{"id":"i1","total":170}';
store.set('agri-plus-data', corrupt);

const storage: any = await import('../../src/db/storage');
(storage as any).restoreMemoryCache?.(null);
(storage as any).dismissIntegrityNotice?.();

// ١) localStorage تالف: البرنامج بيفتح، النسخة الخام بتتحفظ بالحرف، وفيه لافتة
const opened = storage.loadData();
assert.ok(opened, 'البرنامج بيفتح على بيانات تالفة');

const keys = storage.listCorruptRescueKeys();
assert.strictEqual(keys.length, 1, `نسخة إنقاذ واحدة — طلع ${keys.length}`);
assert.strictEqual(store.get(keys[0]), corrupt, 'وفيها النص التالف بالحرف — مفيش مسح صامت');

const notice = storage.getIntegrityNotice();
assert.ok(notice && notice.length > 20, `فيه لافتة — ${notice}`);
assert.ok(notice!.includes(keys[0]), 'واللافتة بتسمّي النسخة بالاسم اللي على الجهاز');
assert.ok(/احتياطية/.test(notice!), 'وبتقول يعمل إيه: يرجع لنسخة احتياطية');
assert.ok(!/هيترجع تلقائ|هيتصلح تلقائ/.test(notice!), 'وما تدّعيش استرجاع تلقائي مش موجود');

// ٢) تحميل سليم: صفر لافتة — يعني التحميل السليم ما بيعملش لافتة،
//    واللافتة القديمة بتشيلها بـ«إخفاء التحذير» ومش بترجع لوحدها.
store.set('agri-plus-data', JSON.stringify({ customers: [], products: [], invoices: [] }));
(storage as any).restoreMemoryCache?.(null);
(storage as any).dismissIntegrityNotice?.();
storage.loadData();
assert.strictEqual(storage.getIntegrityNotice(), null, 'التحميل السليم بلا لافتة');
assert.strictEqual(storage.listCorruptRescueKeys().length, 1,
  'والتحميل السليم ما بيعملش نسخة إنقاذ زيادة');

// ٣) الزرار بيعمل اللي اللافتة بتقوله: اللافتة بتقول «احتياطية» ⇒ الزرار يودّي
//    على الاستيراد في الإعدادات، ومفيش زرار تالت ولا كتابة مباشرة على المفتاح.
const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
const bannerStart = app.indexOf('const integrityBanner =');
assert.ok(bannerStart > 0, 'فيه لافتة في الشاشة');
const banner = app.slice(bannerStart, app.indexOf('if (!storageReady)', bannerStart));
const bannerButtons = banner.match(/<button/g) || [];
assert.strictEqual(bannerButtons.length, 2,
  `اللافتة فيها زرارين بس (استرجاع احتياطية + إخفاء) — طلع ${bannerButtons.length}`);
assert.ok(/navigate\('\/settings'\)/.test(banner), 'وزرار الاسترجاع بيفتح الاستيراد في الإعدادات');
assert.ok(/إخفاء التحذير/.test(banner), 'وزرار إخفاء التحذير موجود');
assert.ok(!/localStorage|setItem|restoreCorruptRescue/.test(banner),
  'واللافتة نفسها مش بتكتب على التخزين — الاسترجاع بيمر على مسار الاستيراد');
assert.ok(!/restore-corrupt-rescue/.test(app), 'مفيش زرار استرجاع تاني في الشاشة');

const routes = app;
assert.ok(/path="\/settings"/.test(routes), 'مسار /settings متسجّل');
const settings = readFileSync(new URL('../../src/pages/Settings.tsx', import.meta.url), 'utf8');
assert.ok(/handleImport/.test(settings) && /type="file"/.test(settings),
  'وفي الإعدادات استيراد JSON فعلي — الزرار بيوصّل لحاجة موجودة');

// ٤) مسار التحميل التاني (SQLite/الهاتف) بيمر على نفس الدالة، مش نسخة تانية
const src = readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
const rescueCalls = (src.match(/rescueCorruptRaw\(raw\)/g) || []).length;
assert.strictEqual(rescueCalls, 1, `إنقاذ البيانات بيتنادى من مكان واحد — طلع ${rescueCalls}`);
const asyncStart = src.indexOf('async function loadDataAsyncInner');
assert.ok(asyncStart > 0, 'فيه مسار تحميل تاني (SQLite)');
assert.ok(/const local = loadData\(\);/.test(src.slice(asyncStart, asyncStart + 400)),
  'والمسار التاني بيمر على loadData الأول ⇒ نفس الإنقاذ واللافتة، مش نسخة تانية');

// ٥) مفيش ميكانيزم استرجاع تاني في الكود (لا دالة، لا إصلاح أقواس، لا زرار)
assert.strictEqual(typeof storage.restoreCorruptRescue, 'undefined',
  'مفيش دالة استرجاع داخلية بتكتب على المفتاح الرئيسي');
assert.strictEqual(typeof storage.repairTruncatedJson, 'undefined',
  'ومفيش إصلاح JSON مبتور موازي للاستيراد');
const ctx = readFileSync(new URL('../../src/store/AppContext.tsx', import.meta.url), 'utf8');
assert.ok(!/restoreCorruptRescue/.test(ctx), 'والواجهة مش بتعرض مسار استرجاع تاني');

console.log('PASS E362: تالف ⇒ لافتة بتسمّي النسخة + زرار واحد يودّي على الاستيراد، سليم ⇒ صفر لافتة، ومفيش مسار استرجاع تاني');
