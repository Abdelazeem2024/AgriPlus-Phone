/** E246 (R27 / D-05): ملف ناقص مرتجعات المندوبين أو سجل التعديلات ⇒ إقرار صريح بالاسم، مش «تم بنجاح». */
import assert from 'node:assert';
import { setupDom, savedData, makeData } from './lib/harness';
import { previewImportFromJSON, importFromJSON, missingSectionsWithData } from '../../src/db/storage';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  representativeReturns: [{ id: 'rr1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', items: [], totalValue: 100, notes: '', createdAt: now }],
  auditLogs: [{ id: 'a1', action: 'create', entity: 'invoice', entityId: 'i1', details: '', createdAt: now } as any]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });

// ملف تصدير شال القسمين
const file = JSON.stringify({
  customers: [], products: [], invoices: [], representatives: [], collections: [],
  returns: [], stockReceipts: [], payments: [], stockMovements: [], inventoryLayers: [], openingStockDocs: []
});
const preview = previewImportFromJSON(file);
assert.ok(preview.success, 'الملف شكله صالح: ' + preview.message);
assert.ok((preview.present || []).includes('customers'), 'الأقسام الموجودة معروفة');

const missing = missingSectionsWithData(preview.incoming!, preview.current!, preview.present || []);
assert.ok(missing.includes('representativeReturns' as any), 'مرتجعات المندوبين بتتحسب قسم ناقص: ' + missing.join(','));
assert.ok(missing.includes('auditLogs' as any), 'وسجل التعديلات كمان');

const res: any = await importFromJSON(file);
assert.strictEqual(res.success, false, 'الاستيراد مرفوض قبل الإقرار');
assert.ok(res.needsAcknowledgement === true, 'وبيرجّع طلب إقرار');
assert.ok(/مرتجعات المندوبين/.test(res.message), 'والرسالة بتسمّي القسم بالعربي: ' + res.message);
assert.ok(/سجل التعديلات/.test(res.message), 'وبتسمّي سجل التعديلات كمان');
// والبيانات القديمة ما اتلمستش
const d = savedData();
assert.strictEqual((d as any).representativeReturns.length, 1, 'مرتجعات المندوبين لسه موجودة');
assert.strictEqual((d as any).auditLogs.length, 1, 'وسجل التعديلات لسه موجود');
console.log('PASS E246: ملف ناقص القسمين ⇒ مرفوض بإقرار يسمّيهم، والبيانات القديمة ما اتلمستش');
