/**
 * E942 (AGP-082 / P-030 / U-032): ملخص الافتتاحي كان بيتجاهل التسويات في
 * القايمة وCSV وPDF، و`knownValue` كان **لقطة** لتقييم المخزون كله وقت التسوية.
 *
 * المقاس على r59d: مستند افتتاحي ٧@٦٠ = ٤٢٠، ثم جرد ٧⇒١٠ ⇒
 *  - الملخص يقول ١٠/٦٠٠ والقايمة وCSV وPDF يقولون ٧/٤٢٠.
 *  - ولو فيه مخزون تاني ١٠٠٠، الملخص يقول «قيمة معروفة ١٤٢٠» لسبع وحدات.
 *  - و`unknownQty` بيصير ٠ بمجرد وجود تسوية ⇒ «N سطر غير معروف (٠ وحدة)».
 */
import assert from 'node:assert';
import { openingEffectiveTotals, openingSummary, openingDocCsv } from '../../src/lib/openingStock';

const now = '2026-12-15T00:00:00.000Z';
const line = (over: any = {}) => ({
  id: 'l1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 7, unitCost: 60, costKnown: true,
  supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '', expiryDate: '', notes: '',
  sourceGroup: 'يدوي', ...over
});
const doc: any = {
  id: 'op1', number: 'OPN-1', date: '2026-12-01', status: 'approved', entryMode: 'manual',
  lines: [line()], adjustments: [], createdAt: now, updatedAt: now
};

// ── ١) قبل أي تسوية: ٧ وحدات / ٤٢٠ ──
let t = openingEffectiveTotals(doc);
assert.strictEqual(t.quantity, 7, `٧ وحدات — طلع ${t.quantity}`);
assert.strictEqual(t.knownValue, 420, `قيمة ٤٢٠ — طلعت ${t.knownValue}`);

// ── ٢) جرد ٧⇒١٠ (فرق +٣ بتكلفة ٦٠): الصافي ١٠ و٦٠٠ ──
const withStocktake: any = {
  ...doc,
  adjustments: [{
    id: 'adj1', kind: 'stocktake', date: '2026-12-05', createdAt: now, createdBy: '', notes: '',
    lines: [], stocktake: [{ productId: 'p1', productName: 'صنف', oldQty: 7, newQty: 10, diff: 3, unitCost: 60 }],
    beforeValue: 0, afterValue: 1420, beforeUnknownLines: 0, afterUnknownLines: 0
  }]
};
t = openingEffectiveTotals(withStocktake);
assert.strictEqual(t.quantity, 10, `بعد الجرد ١٠ وحدات — طلع ${t.quantity}`);
assert.strictEqual(t.knownValue, 600,
  `وقيمة المستند ٦٠٠ (٤٢٠ + ٣×٦٠) مش لقطة المخزون ١٤٢٠ — طلعت ${t.knownValue}`);
assert.strictEqual(t.adjustments, 1, 'وتسوية واحدة مسمّاة');
assert.ok(/1 تسوية/.test(openingSummary(withStocktake)), 'والملخص بيسمّي التسوية');
assert.ok(/10 وحدة/.test(openingSummary(withStocktake)), `والملخص بيقول ١٠ وحدة — ${openingSummary(withStocktake)}`);
assert.ok(/600/.test(openingSummary(withStocktake)), `وقيمة ٦٠٠ — ${openingSummary(withStocktake)}`);

// ── ٣) CSV: صف الإجمالي بنفس رقم الملخص ──
const csv = openingDocCsv(withStocktake);
const totalRow = csv.trim().split('\n').pop() || '';
assert.ok(/الإجمالي المعروف/.test(totalRow), 'فيه صف إجمالي');
assert.ok(/,10,/.test(totalRow), `صف الإجمالي فيه ١٠ وحدات — ${totalRow}`);
assert.ok(/,600$/.test(totalRow) || /,600,/.test(totalRow), `وقيمة ٦٠٠ — ${totalRow}`);

// ── ٤) سطر مجهول + تسوية: unknownQty ما يتصفّرش ──
const mixed: any = {
  ...doc,
  lines: [line(), line({ id: 'l2', productId: 'p2', productName: 'صنف ٢', quantity: 4, unitCost: null, costKnown: false })],
  adjustments: withStocktake.adjustments
};
t = openingEffectiveTotals(mixed);
assert.strictEqual(t.unknownQty, 4, `٤ وحدات مجهولة لسه معلنة — طلع ${t.unknownQty}`);
assert.ok(/\(4 وحدة\)/.test(openingSummary(mixed)), `والملخص بيقول ٤ مش ٠ — ${openingSummary(mixed)}`);

// ── ٥) دفعة إضافية: تزيد الكمية والقيمة ──
const withLot: any = {
  ...doc,
  adjustments: [{
    id: 'adj2', kind: 'extra_lot', date: '2026-12-06', createdAt: now, createdBy: '', notes: '',
    lines: [line({ id: 'l3', quantity: 2, unitCost: 70 })], stocktake: [],
    beforeValue: 0, afterValue: 9999, beforeUnknownLines: 0, afterUnknownLines: 0
  }]
};
t = openingEffectiveTotals(withLot);
assert.strictEqual(t.quantity, 9, `٧ + ٢ = ٩ — طلع ${t.quantity}`);
assert.strictEqual(t.knownValue, 560, `٤٢٠ + ٢×٧٠ = ٥٦٠ — طلعت ${t.knownValue}`);

// ── تحكّم إيجابي: مستند بلا تسويات زي ما هو ──
const plain = openingEffectiveTotals({ ...doc });
assert.strictEqual(plain.knownValue, 420, 'التحكّم: بلا تسويات ٤٢٠');
assert.strictEqual(plain.adjustments, 0, 'وبلا تسويات');

console.log('PASS E942: ملخص الافتتاحي مشتق من المستند (سطور + دفعات + جرد) في الشاشة وCSV وPDF');
