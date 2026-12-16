/**
 * E380 (r52 / P-003): استعادة نسخة أقدم من آخر حفظ لازم تنجح.
 *
 * المقاس على r51: صدّر نسخة (revision=R) ⇒ اعمل عملية واحدة (R+1) ⇒ استعد
 * النسخة ⇒ `success:false` برسالة مضللة («مااتحفظش على الجهاز — مساحة ممتلئة»).
 * السبب: بوابة الكاتب القديم (D-12) بترفض أي revision أقل من القرص، و
 * `importFromJSON` بتمرّر `allowStaleWrite: true` والخيار مش مقروء في جسم الدالة.
 *
 * القاعدة: الاستعادة قرار مستخدم صريح ⇒ تتخطى بوابة «نسخة أحدث»، وأي تعديل
 * يدوي على الملف يفضل مرفوض (ده مش استعادة شرعية).
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const cust = (id: string, name: string) => ({ id, name, phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now });

setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({ customers: [cust('c1', 'عميل')] })) } });
const storage: any = await import('../../src/db/storage');
storage.restoreMemoryCache?.(null);

const first = storage.loadData();
first.customers = [...first.customers, cust('c0', 'عميل أول')];
assert.strictEqual(storage.saveData(first, { allowEmpty: true }), true, 'حفظ تأسيسي نجح');
const backup = storage.exportToJSON();
const revAtExport = Number(JSON.parse(backup).revision) || 0;
assert.ok(revAtExport > 0, `النسخة شايلة إصدار حقيقي — طلع ${revAtExport}`);

const live = storage.loadData();
live.customers = [...live.customers, cust('c2', 'عميل جديد')];
assert.strictEqual(storage.saveData(live, { allowEmpty: true }), true, 'الحفظ بعد النسخة نجح');
const revAfter = Number(storage.loadData().revision) || 0;
assert.ok(revAfter > revAtExport, `إصدار القرص اتقدّم (${revAtExport} ⇒ ${revAfter})`);

const restored = await storage.importFromJSON(backup);
assert.strictEqual(restored.success, true,
  `استعادة نسخة أقدم لازم تنجح — طلع ${JSON.stringify({ success: restored.success, message: restored.message })}`);
const after = storage.loadData();
assert.deepStrictEqual((after.customers || []).map((c: any) => c.id).sort(), ['c0', 'c1'],
  `والنسخة المستعادة هي اللي على القرص — طلع ${(after.customers || []).map((c: any) => c.id).join('، ')}`);

const tampered = JSON.parse(backup);
tampered.customers.push(cust('c9', 'متلاعب'));
const rejected = await storage.importFromJSON(JSON.stringify(tampered));
assert.strictEqual(rejected.success, false, 'ملف معدَّل بالإيد يترفض (البصمة مش مطابقة)');

console.log(`PASS E380: نسخة أقدم (${revAtExport}) اتستعادت بعد حفظ (${revAfter}) بلا رسالة مضللة · والملف المعدَّل بالإيد يترفض`);
