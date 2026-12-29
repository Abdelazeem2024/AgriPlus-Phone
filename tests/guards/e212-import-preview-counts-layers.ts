/** E212: معاينة الاستيراد بتعدّ وتسمّي طبقات التكلفة ومستندات أول المدة. */
import assert from 'node:assert';
import { previewImportFromJSON, describeImportPreview } from '../../src/db/storage';
// AGP-182 (r57): الفيكستشر كان بيحط طبقة على صنف مش موجود واستلام مش موجود —
// والاستيراد بقى يرفض ده (وهو الصح). الفيكستشر اتصلّح: الصنف موجود والاستلام فاضي.
const withLayers = { customers: [], products: [{ id: 'p1', name: 'صنف' }], invoices: [], representatives: [], collections: [], returns: [], stockReceipts: [], payments: [], stockMovements: [], inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, date: '2026-12-01', receiptId: '' }], openingStockDocs: [] };
const noLayers = { customers: [], products: [{ id: 'p1', name: 'صنف' }], invoices: [], representatives: [], collections: [], returns: [], stockReceipts: [], payments: [], stockMovements: [] };
const a = previewImportFromJSON(JSON.stringify(withLayers));
assert.ok(a.success, 'الملف اللي فيه طبقات مقبول');
assert.strictEqual(a.incoming.inventoryLayers, 1, `المعاينة بتعدّ الطبقات — طلعت ${a.incoming.inventoryLayers}`);
const b = previewImportFromJSON(JSON.stringify(noLayers));
const text = describeImportPreview(b.incoming, a.incoming, b.present);
assert.ok(/طبقات/.test(text), 'نص التأكيد بيذكر الطبقات: ' + text.slice(0, 400));
assert.ok(/طبقات المخزون/.test(text), 'Band B/U-37 الاسم العربي واضح في النص');
assert.ok(/مستندات أول المدة/.test(text), 'ومستندات أول المدة كمان');
assert.ok(/هيتمسح/.test(text.split('طبقات')[1] || ''), 'ولازم يقول إن طبقاتك هيتمسح لو الملف مفيهاش');
console.log('PASS E212: المعاينة بتعدّ الطبقات (1) والنص بيحذّر إنها هتتمسح');
