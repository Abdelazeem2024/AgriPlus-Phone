/**
 * E418 (r56 / AGP-088 · D-NEW-09 · P-036): نسخ الأمان (قبل الاستيراد/قبل المسح)
 * كانت بتتكتب على الجهاز ومفيش **أي** طريق يرجّعها من البرنامج — يعني «شبكة
 * أمان» مش موجودة إلا لو المستخدم فتح أدوات المطور. وكمان كانت بتتخزن في نفس
 * حصة localStorage اللي فيها قاعدة البيانات على الهاتف، بسقف **عدد** (١٠) من
 * غير سقف **حجم** ⇒ عشر نسخ من قاعدة كبيرة = الحفظ نفسه يقع بمساحة ممتلئة.
 *
 * الحارس بيقيس: (١) النسخة بتظهر في القايمة اللي الشاشة بتقراها، (٢) الاسترجاع
 * بيرجّع البيانات فعلاً وبيرجعها مختومة، (٣) بعد استيرادات كتير: العدد والسقف
 * محترمين، (٤) والاسترجاع بيمر على فحوصات الاستيراد (ملف مرفوض = مفيش كتابة).
 * المقاس على r51: مفيش قايمة ولا استرجاع أصلاً ⇒ أحمر.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const customer = (id: string, name: string) => ({ id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now });

setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(makeData({ customers: [customer('c1', 'عميل أول')] })) } });
const app = await renderApp();
const storage: any = await import('../../src/db/storage');
const integrity: any = await import('../../src/lib/dataIntegrity');

// ── ١) نسخة أمان بتتاخد قبل الاستيراد وبتظهر في القايمة ──
const file = JSON.stringify({ ...makeData({ customers: [customer('c9', 'عميل مستورد')] }) });
const imp = await storage.importFromJSON(file);
assert.strictEqual(imp.success, true, 'الاستيراد نجح: ' + imp.message);

const list = storage.listSafetyBackups();
assert.ok(Array.isArray(list) && list.length > 0, 'فيه قايمة نسخ أمان بتقراها الشاشة');
const pre = list.find((b: any) => b.kind === 'pre-import');
assert.ok(pre, 'ونسخة «قبل الاستيراد» موجودة فيها: ' + JSON.stringify(list));
assert.ok(pre.bytes > 0, 'والقايمة بتقول حجم النسخة: ' + pre.bytes);
assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(pre.at), 'وبتقول وقتها: ' + pre.at);

// ── ٢) الاسترجاع بيرجّع البيانات اللي كانت قبل الاستيراد، ومختومة ──
const restored = await storage.restoreSafetyBackup(pre.key);
assert.strictEqual(restored.success, true, 'الاسترجاع نجح: ' + restored.message);
const after = savedData() || {};
assert.ok(after.customers.some((c: any) => c.id === 'c1'), 'العميل القديم رجع: ' + JSON.stringify(after.customers.map((c: any) => c.id)));
assert.ok(!after.customers.some((c: any) => c.id === 'c9'), 'واللي جاء بالاستيراد مشي');
assert.strictEqual(integrity.verifyIntegrity(after), 'ok', 'والبيانات المسترجعة مختومة سليمة');

// ── ٣) مفتاح مش من نسخ الأمان = مرفوض (مفيش استرجاع من أي مفتاح) ──
const bad = await storage.restoreSafetyBackup(STORAGE_KEY);
assert.strictEqual(bad.success, false, 'الاسترجاع من مفتاح تاني مرفوض: ' + bad.message);

// ── ٤) سقف العدد والحجم بعد استيرادات كتير ──
for (let i = 0; i < 14; i++) {
  await storage.importFromJSON(JSON.stringify({ ...makeData({ customers: [customer('c1', 'عميل أول'), customer('cx' + i, 'عميل ' + i)] }) }));
}
const list2 = storage.listSafetyBackups();
const perKind = (k: string) => list2.filter((b: any) => b.kind === k).length;
assert.ok(perKind('pre-import') <= storage.MAX_SAFETY_BACKUPS,
  `عدد نسخ «قبل الاستيراد» محترم السقف: ${perKind('pre-import')} ≤ ${storage.MAX_SAFETY_BACKUPS}`);
const totalBytes = list2.filter((b: any) => b.kind === 'pre-import').reduce((s: number, b: any) => s + b.bytes, 0);
const budget = storage.SAFETY_BACKUP_BUDGET_BYTES;
assert.ok(totalBytes <= budget, `الحجم الكلي محترم الميزانية: ${totalBytes} ≤ ${budget}`);

await app.unmount();
console.log('PASS e418: نسخ الأمان ليها طريق استرجاع من البرنامج، وسقف عدد وحجم');
