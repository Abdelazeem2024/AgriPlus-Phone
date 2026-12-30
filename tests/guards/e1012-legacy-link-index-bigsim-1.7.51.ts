/**
 * E1012 (BigSim 20,009 فاتورة، 2026-12-30): ربط الصفوف القديمة كان
 * يفلتر كل الفواتير ويطبّع «قالب+رقم» لكل واحدة مقابل كل تحصيل بلا
 * معرّف (1664×20009) ⇒ normalizeData ‏112 ثانية والاستيراد 82 ثانية
 * على كود الهاتف. الإصلاح فهرس برقم الفاتورة المطبّع مرة واحدة.
 * الدلالات ثابتة حرفيًا: قالب قديم فقط، رقم مكرر = غموض بلا ربط،
 * أرقام عربية تتطابق، وتداخل القالبين يُعدّ احتمالين.
 */
import assert from 'node:assert';
import { linkLegacyRows, linkedCollectionsFor } from '../../src/lib/legacyLink';

const invoices: any[] = [
  { id: 'a', number: 'INV-1' },
  { id: 'b', number: 'INV-2' },
  { id: 'c', number: 'INV-2' },
  { id: 'd', number: 'البيع INV-9' },
  { id: 'e', number: 'INV-9' },
  { id: 'f', number: 'INV-٣' }
];
const data: any = {
  invoices,
  collections: [
    { id: 'c1', notes: 'تحصيل مع فاتورة البيع INV-1' },
    { id: 'c2', notes: 'تحصيل مع فاتورة INV-2' },
    { id: 'c3', notes: 'تحصيل مع فاتورة البيع INV-9' },
    { id: 'c4', notes: 'تحصيل' },
    { id: 'c5', notes: 'دفعت INV-1 النهارده' },
    { id: 'c6', notes: 'تحصيل مع فاتورة INV-3' },
    { id: 'c7', invoiceId: 'b', notes: 'تحصيل مع فاتورة INV-1' }
  ],
  returns: [{ id: 'r1', notes: 'مرتجع مع فاتورة INV-1' }],
  stockReceipts: [{ id: 'rcp-12345678' }, { id: 'rcp-87654321' }],
  payments: [
    { id: 'p1', notes: 'سداد مع فاتورة استلام rcp-1234' },
    { id: 'p2', notes: 'دفعة للمندوب' },
    { id: 'p3', notes: 'سداد rcp-87654321 كامل' },
    { id: 'p4', notes: 'سداد xrcp-87654321' }
  ]
};
const rep = linkLegacyRows(data);
assert.equal(data.collections[0].invoiceId, 'a', 'قالب البيع يربط');
assert.equal(data.collections[1].invoiceId, undefined, 'رقم مكرر = غموض بلا تخمين');
assert.equal(data.collections[2].invoiceId, undefined, 'تداخل القالبين احتمالان');
assert.equal(data.collections[3].invoiceId, undefined, 'ملاحظة عامة لا تربط');
assert.equal(data.collections[4].invoiceId, undefined, 'رقم حر في الملاحظة لا يربط (E67)');
assert.equal(data.collections[5].invoiceId, 'f', 'أرقام عربية تتطابق بعد التطبيع');
assert.equal(data.collections[6].invoiceId, 'b', 'معرّف موجود لا يُلمس');
assert.equal(data.returns[0].invoiceId, 'a', 'مرتجع قديم يربط');
assert.equal(rep.collectionsLinked, 2);
assert.equal(rep.collectionsAmbiguous, 2);
assert.equal(rep.returnsLinked, 1);
assert.equal(data.payments[0].receiptId, 'rcp-12345678', 'سداد قديم يربط');
assert.equal(data.payments[1].receiptId, undefined);
assert.equal(data.payments[2].receiptId, 'rcp-87654321', 'معرّف مستقل في الملاحظة يربط');
assert.equal(data.payments[3].receiptId, undefined, 'معرّف ملتصق بحرف لا يربط');
assert.equal(linkedCollectionsFor(data, invoices[0]).length, 1, 'قراءة فاتورة واحدة نفس القاعدة');

// الحجم الحقيقي: 20,009 فاتورة و1,664 تحصيلًا بلا معرّف بملاحظة عامة
const big: any = {
  invoices: Array.from({ length: 20009 }, (_, i) => ({ id: 'inv-' + i, number: 'INV-' + i })),
  collections: Array.from({ length: 1664 }, (_, i) => ({ id: 'col-' + i, notes: 'تحصيل' })),
  returns: [], stockReceipts: [], payments: []
};
const t0 = performance.now();
const bigRep = linkLegacyRows(big);
const ms = performance.now() - t0;
assert.equal(bigRep.collectionsLinked, 0);
assert.ok(ms < 2000, `ربط 20 ألف فاتورة لازم يبقى خطيًا — أخد ${Math.round(ms)}ms`);
console.log(`PASS E1012: ربط قديم مفهرس (قالب/غموض/أرقام عربية/تداخل) · 20009 فاتورة في ${Math.round(ms)}ms`);
