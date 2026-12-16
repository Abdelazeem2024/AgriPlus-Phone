/**
 * E126: استيراد بضاعة أول المدة من ملف CSV/TSV.
 *
 * اللي بيحميه الحارس: العناوين بالعربي والإنجليزي، والقالب بيرجع يتقرا،
 * وحدود الملف (10 ميجا و10 آلاف سطر) بترفض برسالة مش بتقصّ بصامت، والصنف
 * اللي مش مسجّل بيترفض باسم سطره، والرقم الملتبس بيتسأل عنه مش بيتخمّن،
 * والتكلفة اللي مش معروفة بتوصل «غير معروفة» مش صفر.
 */
import assert from 'node:assert';
import {
  parseOpeningCsv, csvRowsToOpeningLines, openingCsvTemplate, openingDocCsv,
  OPENING_CSV_MAX_LINES, OPENING_CSV_MAX_BYTES, openingTotals
} from '../../src/lib/openingStock';

const now = '2026-12-01T00:00:00.000Z';
const products = [
  { id: 'p1', name: 'مبيد حشري', unit: 'عبوة', company: '' },
  { id: 'p2', name: 'سماد ورقى', unit: 'كيس', company: '' }
].map(p => ({
  ...p, tradeName: '', activeIngredient: '', concentration: '', purchasePrice: 0, salePrice: 100,
  minStock: 0, currentStock: 0, category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
}));

// ── 1) القالب بيرجع يتقرا ──
const template = openingCsvTemplate();
const tParsed = parseOpeningCsv(template);
assert.strictEqual(tParsed.problems.length, 0, 'القالب سليم: ' + JSON.stringify(tParsed.problems));
assert.strictEqual(tParsed.rows.length, 2, 'وفيه سطرين مثال');
// أعمدة القالب اتقرت صح: القيم نفسها وصلت للحقول
assert.strictEqual(tParsed.rows[0].values.product, 'مبيد حشري مثال', 'عمود الصنف');
assert.strictEqual(tParsed.rows[0].values.quantity, '10', 'عمود الكمية');
assert.strictEqual(tParsed.rows[0].values.cost, '25.5', 'عمود التكلفة');
assert.strictEqual(tParsed.rows[0].values.supplier, 'شركة المورد', 'عمود المورد');
assert.strictEqual(tParsed.rows[0].values.batch, 'LOT-1', 'عمود التشغيلة');
assert.strictEqual(tParsed.rows[0].values.expiry, '2027-06-30', 'عمود الانتهاء');
assert.strictEqual(tParsed.rows[1].values.unknown, 'نعم', 'عمود «غير معروف»');

// والقالب بأسماء مثال مش مسجّلة بيترفض باسم السطر — مش بيدخل صنف مخترع
const tBuilt = csvRowsToOpeningLines(tParsed.rows, products, { idFactory: () => 'x' + Math.random() });
assert.strictEqual(tBuilt.lines.length, 0, 'أسماء المثال مش مسجّلة فما دخلتش');
assert.strictEqual(tBuilt.problems.length, 2, 'وسطرين مرفوضين');
assert.ok(tBuilt.problems[0].includes('غير مسجَّل'), 'برسالة بتسمّي السبب: ' + tBuilt.problems[0]);

// ونفس القالب بأسماء موجودة فعلاً بيدخل
const realRows = tParsed.rows.map((r, i) => ({
  rowNumber: r.rowNumber,
  values: { ...r.values, product: i === 0 ? 'مبيد حشري' : 'سماد ورقى' }
}));
const realBuilt = csvRowsToOpeningLines(realRows, products, { idFactory: () => 'x' + Math.random() });
assert.strictEqual(realBuilt.lines.length, 2, 'بأسماء موجودة السطرين دخلوا: ' + JSON.stringify(realBuilt.problems));
assert.strictEqual(realBuilt.lines[0].unitCost, 25.5, 'بتكلفة 25.5');
assert.strictEqual(realBuilt.lines[0].quantity, 10, 'وكمية 10');
assert.strictEqual(realBuilt.lines[1].costKnown, false, 'والسطر المتوسّم «غير معروف» وصل غير معروف');
assert.strictEqual(realBuilt.lines[1].unitCost, null, 'مش صفر');

// ── 2) عناوين إنجليزي، وعمود «غير معروف» ──
const english = [
  'item,qty,cost,unknown,supplier,rep,batch,expiry,notes',
  'مبيد حشري,10,25.5,,شركة أ,مندوب 1,L1,2027-06-30,سليم',
  'سماد ورقى,5,,yes,,,,,مش معروفة التكلفة',
  'مبيد حشري,3,7,,شركة ب,,,,'
].join('\n');
const eParsed = parseOpeningCsv(english);
assert.strictEqual(eParsed.problems.length, 0, 'العناوين الإنجليزي اتعرّفنا عليها: ' + JSON.stringify(eParsed.problems));
const eBuilt = csvRowsToOpeningLines(eParsed.rows, products, { idFactory: () => 'y' + Math.random() });
assert.strictEqual(eBuilt.lines.length, 3, 'تلات سطور اتقبلوا: ' + JSON.stringify(eBuilt.problems));
assert.strictEqual(eBuilt.lines[0].costKnown, true, 'السطر الأول تكلفته معروفة');
assert.strictEqual(eBuilt.lines[0].unitCost, 25.5, 'وبقيمتها');
assert.strictEqual(eBuilt.lines[1].costKnown, false, 'واللي متوسّم «غير معروف» فضل غير معروف');
assert.strictEqual(eBuilt.lines[1].unitCost, null, 'ومش صفر');
assert.strictEqual(eBuilt.lines[1].quantity, 5, 'والكمية اتحسبت');

// ── 3) TSV وBOM والفاصلة المنقوطة ──
const tsv = '\uFEFFالصنف\tالكمية\tالتكلفة\nمبيد حشري\t4\t9\n';
const tsvParsed = parseOpeningCsv(tsv);
assert.strictEqual(tsvParsed.rows.length, 1, 'TSV اتقرا');
assert.strictEqual(csvRowsToOpeningLines(tsvParsed.rows, products, { idFactory: () => 'z' }).lines[0].quantity, 4, 'وكميته');
const semi = 'الصنف;الكمية;التكلفة\nمبيد حشري;2;3\n';
assert.strictEqual(csvRowsToOpeningLines(parseOpeningCsv(semi).rows, products, { idFactory: () => 'w' }).lines[0].quantity, 2,
  'الفاصلة المنقوطة كمان');

// ── 4) الاقتباس والفواصل جوه النص ──
const quoted = 'الصنف,الكمية,التكلفة,ملاحظات\n"مبيد حشري",2,3,"دفعة أولى, ناقصة"\n';
const qBuilt = csvRowsToOpeningLines(parseOpeningCsv(quoted).rows, products, { idFactory: () => 'q' });
assert.strictEqual(qBuilt.lines[0].notes, 'دفعة أولى, ناقصة', 'الفاصلة جوه علامات التنصيص فضلت نص: ' + qBuilt.lines[0].notes);

// ── 5) رقم ملتبس: بيتسأل، ومش بيتخمّن ──
const ambiguous = 'الصنف,الكمية,التكلفة\nمبيد حشري,2,"1,234"\n';
const aParsed = parseOpeningCsv(ambiguous);
const aBuilt = csvRowsToOpeningLines(aParsed.rows, products, { idFactory: () => 'a' });
assert.strictEqual(aBuilt.lines.length, 0, 'السطر الملتبس ما دخلش بالسكوت');
assert.strictEqual(aBuilt.ambiguities.length, 1, 'اتجمع كسؤال للمستخدم');
assert.deepStrictEqual(aBuilt.ambiguities[0].candidates, [1234, 1.234], 'بالاحتمالين');
const chosen = csvRowsToOpeningLines(aParsed.rows, products, {
  idFactory: () => 'a',
  choices: { [`${aBuilt.ambiguities[0].rowNumber}|1,234`]: 1.234 }
});
assert.strictEqual(chosen.lines.length, 1, 'بعد ما المستخدم اختار، السطر دخل');
assert.strictEqual(chosen.lines[0].unitCost, 1.234, 'بالقيمة اللي اختارها');

// ── 6) كمية غلط وتاريخ انتهاء غلط ──
const bad = 'الصنف,الكمية,التكلفة,الانتهاء\nمبيد حشري,0,5,\nمبيد حشري,2,5,2026-13-45\n';
const badBuilt = csvRowsToOpeningLines(parseOpeningCsv(bad).rows, products, { idFactory: () => 'b' });
assert.strictEqual(badBuilt.lines.length, 0, 'السطور الغلط ما دخلتش');
assert.ok(badBuilt.problems.some(p => p.includes('أكبر من صفر')), 'كمية صفر مرفوضة');
assert.ok(badBuilt.problems.some(p => p.includes('تاريخ الانتهاء')), 'تاريخ انتهاء غلط مرفوض');

// ── 7) الحدود: 10 آلاف سطر و10 ميجا ──
const tooMany = ['الصنف,الكمية,التكلفة']
  .concat(Array.from({ length: OPENING_CSV_MAX_LINES + 1 }, () => 'مبيد حشري,1,1'))
  .join('\n');
const manyParsed = parseOpeningCsv(tooMany);
assert.strictEqual(manyParsed.rows.length, 0, 'أكتر من 10 آلاف سطر مرفوض');
assert.ok(manyParsed.problems[0].includes(String(OPENING_CSV_MAX_LINES)), 'والرسالة بتقول الحد: ' + manyParsed.problems[0]);

const huge = 'الصنف,الكمية,التكلفة\n' + 'مبيد حشري,1,1\n'.repeat(10) + 'x'.repeat(OPENING_CSV_MAX_BYTES);
const hugeParsed = parseOpeningCsv(huge);
assert.strictEqual(hugeParsed.rows.length, 0, 'أكبر من 10 ميجا مرفوض');
assert.ok(hugeParsed.problems[0].includes('ميجا'), 'والرسالة بتقول الحجم: ' + hugeParsed.problems[0]);

// ملف بلا عمود كمية
const noQty = parseOpeningCsv('الصنف,التكلفة\nمبيد حشري,5\n');
assert.ok(noQty.problems[0].includes('الكمية'), 'ملف بلا كمية مرفوض برسالة: ' + noQty.problems[0]);

// ── 8) التصدير: مع الأرقام وبإخفائها ──
const doc = {
  id: 'd1', number: 'OPN-20260101-0001', date: '2026-01-01', createdBy: 'صاحب المحل',
  status: 'approved', entryMode: 'manual', notes: '', createdAt: now, adjustments: [],
  lines: [
    { id: 'l1', productId: 'p1', productName: 'مبيد حشري', unit: 'عبوة', quantity: 10, unitCost: 25.5, costKnown: true,
      supplierCompany: 'شركة أ', representativeId: '', representativeName: 'مندوب 1', batchNumber: 'L1', expiryDate: '', notes: '', sourceGroup: 'يدوي' },
    { id: 'l2', productId: 'p2', productName: 'سماد ورقى', unit: 'كيس', quantity: 5, unitCost: null, costKnown: false,
      supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي' }
  ]
} as any;
const full = openingDocCsv(doc);
assert.ok(full.includes('التكلفة'), 'التصدير الكامل فيه التكلفة');
assert.ok(full.includes('25.5'), 'وبقيمتها');
assert.ok(full.includes('نعم'), 'والسطر المجهول متوسّم');
assert.ok(full.includes('255'), 'والإجمالي المعروف 255');
const hidden = openingDocCsv(doc, { hideMoney: true });
assert.ok(!hidden.includes('التكلفة'), 'الإخفاء بيشيل عمود التكلفة');
assert.ok(!hidden.includes('25.5'), 'وبيشيل القيمة');
assert.ok(hidden.includes('مبيد حشري'), 'وبيسيب الأصناف');
assert.ok(hidden.includes('10'), 'والكميات');
assert.strictEqual(openingTotals(doc.lines).knownValue, 255, 'الملخص 255');

console.log('PASS E126: استيراد CSV بيتقبل بعناوين عربي وإنجليزي وTSV، بيرفض اللي مش مسجّل والغلط، بيسأل عن الملتبس، والتقييد بالحجم والسطور برسالة');
