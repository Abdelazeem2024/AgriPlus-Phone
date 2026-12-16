/**
 * E94: الاستيراد مايعلنش نجاح لو الحفظ في قاعدة البيانات فشل.
 *
 * اللي كان بيحصل: `importFromJSON` كان بيكتب التخزين المحلي الأول، وبعدين
 * يبعت الملف لقاعدة البيانات بـ `.catch(() => {})` من غير انتظار — يعني لو
 * القاعدة رفضت أو وقعت، الرسالة اللي بتوصل للمستخدم «تم الاستيراد بنجاح»
 * والبيانات في القاعدة ناقصة. ده استيراد بيقول إنه نجح وهو مااتطبّقش.
 *
 * الحارس ده بيمشي القناة الحقيقية (importFromJSON) بقاعدة بيانات مستنسخة
 * بترفض وبتوقع، وبيتحقق من: الرسالة، وإن البيانات الحالية مااتغيّرتش، وإن
 * نص التأكيد بيسمّي كل قسم وأرقامه.
 */
import assert from 'node:assert';
import { setupDom, STORAGE_KEY } from './lib/harness';
import { importFromJSON, previewImportFromJSON, describeImportPreview } from '../../src/db/storage';

const now = '2026-12-12T00:00:00.000Z';
const existing = {
  customers: [{ id: 'old-c', name: 'عميل قديم', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [], invoices: [], returns: [], collections: [], stockReceipts: [], payments: [],
  stockMovements: [], inventoryLayers: [], representativeReturns: [], auditLogs: [],
  settings: { name: 'شركة قديمة', phone: '', address: '', currency: 'ج.م', profitPassword: '1234' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now
};
const incomingFile = {
  ...existing,
  customers: [{ ...existing.customers[0], id: 'new-c', name: 'عميل جديد' }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  payments: [{ id: 'pay1', representativeId: 'r1', representativeName: 'مندوب', amount: 50, date: '2026-12-01', notes: '', createdAt: now }]
};

setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(existing) } });
const read = (): any => JSON.parse((globalThis as any).localStorage.getItem(STORAGE_KEY) || 'null');
// AGP-091: أول تحميل بيثبّت ختم إصدار المخطط على القرص مرة واحدة، فالقياس
// بيبدأ بعده — الاستيراد المرفوض نفسه مايزوّدش أي كتابة.
await (await import('../../src/db/storage')).loadData();
const before = read();
const json = JSON.stringify(incomingFile);

// ── 1) القاعدة بترفض الملف: الاستيراد لازم يفشل، والرسالة تسمّي السبب ──
(globalThis as any).window.electronAPI = {
  dbLoad: async () => ({ success: true }), getUserDataPath: async () => '/tmp/e94-userdata', writeFile: async () => ({ success: true }), dbImportJson: async () => ({ success: false, message: 'قاعدة البيانات مشغولة' })
};
const rejected = await importFromJSON(json);
assert.strictEqual(rejected.success, false, 'رفض قاعدة البيانات لازم يوقف الاستيراد');
assert.match(rejected.message, /قاعدة البيانات/, 'والرسالة تقول إن الفشل في قاعدة البيانات: ' + rejected.message);
assert.match(rejected.message, /مشغولة/, 'وتنقل سبب القاعدة نفسه');
assert.ok(!/تم الاستيراد بنجاح/.test(rejected.message), 'وممنوع تقول «تم الاستيراد بنجاح»');
assert.deepStrictEqual(read(), before, 'والتخزين المحلي مااتغيّرش خالص');

// ── 2) القاعدة بترمي استثناء (وقعت): نفس السلوك ──
(globalThis as any).window.electronAPI = {
  dbLoad: async () => ({ success: true }), getUserDataPath: async () => '/tmp/e94-userdata', writeFile: async () => ({ success: true }), dbImportJson: async () => { throw new Error('SQLITE_BUSY'); }
};
const thrown = await importFromJSON(json);
assert.strictEqual(thrown.success, false, 'استثناء القاعدة كمان يوقف الاستيراد');
assert.match(thrown.message, /SQLITE_BUSY|فشل حفظ/, 'والرسالة تسمّي الفشل: ' + thrown.message);
assert.deepStrictEqual(read(), before, 'والتخزين المحلي مااتغيّرش خالص');

// ── 3) القاعدة نجحت: الاستيراد بينجح والبيانات بتتغيّر فعلاً ──
let sentToDb: any = null;
(globalThis as any).window.electronAPI = {
  dbLoad: async () => ({ success: true }), getUserDataPath: async () => '/tmp/e94-userdata', writeFile: async () => ({ success: true }), dbImportJson: async (payload: string) => { sentToDb = payload; return { success: true }; }
};
const ok = await importFromJSON(json);
assert.strictEqual(ok.success, true, 'لما القاعدة تنجح الاستيراد ينجح: ' + ok.message);
assert.ok(sentToDb && sentToDb.includes('عميل جديد'), 'والملف اتبعت لقاعدة البيانات فعلاً');
const after = read();
assert.strictEqual(after.customers[0].id, 'new-c', 'والتخزين المحلي اتغيّر بعد نجاح القاعدة');

// ── 4) نص التأكيد بيسمّي كل قسم بالاسم، والأرقام من الملف ومن الحالي ──
const preview = previewImportFromJSON(json);
assert.strictEqual(preview.success, true, 'الملف سليم: ' + preview.message);
const text = describeImportPreview(preview.incoming!, preview.current!);
for (const label of ['عملاء', 'أصناف', 'فواتير', 'مدفوعات', 'تحصيلات', 'مرتجعات', 'استلامات', 'حركات مخزون', 'مندوبين']) {
  assert.ok(text.includes(label), `نص التأكيد بيذكر «${label}»: ${text}`);
}
assert.match(text, new RegExp(`مدفوعات: في الملف ${preview.incoming!.payments} — عندك حالياً ${preview.current!.payments}`), 'وبيقول رقم الملف ورقم بياناتك لكل قسم: ' + text);
assert.strictEqual(preview.incoming!.payments, 1, 'والرقم اللي في النص هو رقم الملف فعلاً');
assert.ok(!/electronAPI/.test(text), 'نص التأكيد نظيف من التفاصيل التقنية');

console.log('PASS E94: الاستيراد مايقولش نجاح لو القاعدة رفضت أو وقعت، ونص التأكيد بيسمّي كل قسم وأرقامه');
