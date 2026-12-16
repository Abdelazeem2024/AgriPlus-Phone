/**
 * E120: قواعد التحقق قبل اعتماد بضاعة أول المدة — كل قاعدة برسالتها.
 *
 * الرسالة جزء من العيب مش تجميل: صاحب المحل اللي بيقرا «الكمية يجب أن تكون
 * أكبر من صفر» بيعرف يصلّح، واللي بيقرا «خطأ» بيقفل البرنامج.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { parseOpeningCost, toAsciiDigits, isValidDateString } from '../../src/lib/openingStock';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});
const line = (over: Record<string, unknown> = {}) => ({
  id: `l-${Math.random().toString(36).slice(2, 8)}`,
  productId: 'p1', productName: 'صنف 1', unit: 'عبوة', quantity: 5,
  unitCost: 10, costKnown: true, supplierCompany: '', representativeId: '',
  representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي',
  ...over
});

/* ── 1) قراءة الأرقام: عربي/هندي/ملتبس/مش رقم ── */
assert.strictEqual(toAsciiDigits('١٢٣'), '123', 'الأرقام الهندية بتتحول لعادية');
assert.strictEqual(toAsciiDigits('۱۲۳'), '123', 'والفارسية كمان');
assert.deepStrictEqual(parseOpeningCost('١٢٣'), { kind: 'known', value: 123 }, '١٢٣ = 123');
assert.deepStrictEqual(parseOpeningCost('١٢٣٫٤٥'), { kind: 'known', value: 123.45 }, 'الفاصلة العشرية العربية');
assert.deepStrictEqual(parseOpeningCost('غير معروف'), { kind: 'unknown' }, 'كلمة غير معروف');
assert.deepStrictEqual(parseOpeningCost('unknown'), { kind: 'unknown' }, 'وبالإنجليزي');
assert.strictEqual(parseOpeningCost('').kind, 'error', 'الخلية الفاضية مرفوضة، مش «غير معروف» بصامت');
assert.strictEqual(parseOpeningCost('abc').kind, 'error', 'النص اللي مش رقم مرفوض');
assert.strictEqual(parseOpeningCost('-5').kind, 'error', 'التكلفة السالبة مرفوضة');

const amb1 = parseOpeningCost('1,234');
assert.strictEqual(amb1.kind, 'ambiguous', '«1,234» ملتبس: ألف ومئتين أم 1.234؟');
if (amb1.kind === 'ambiguous') {
  assert.deepStrictEqual(amb1.candidates, [1234, 1.234], 'بنعرض الاحتمالين للمستخدم يختار');
}
const amb2 = parseOpeningCost('1.234');
assert.strictEqual(amb2.kind, 'ambiguous', '«1.234» ملتبس كمان');
assert.strictEqual(parseOpeningCost('12.50').kind, 'known', '«12.50» مش ملتبس — عشري واضح');
assert.strictEqual(parseOpeningCost('0.75').kind, 'known', '«0.75» عشري واضح');

assert.strictEqual(isValidDateString('2026-02-30'), false, '30 فبراير مش تاريخ صالح');
assert.strictEqual(isValidDateString('2026-02-28'), true, '28 فبراير صالح');

/* ── 2) قواعد الاعتماد على المتجر الحقيقي ── */
const seeded = makeData({ products: [product('p1', 'صنف 1')] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// مستند فاضي
let emptyId = '';
await app.act(async () => { emptyId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
let res = app.ctx().approveOpeningDoc(emptyId);
assert.strictEqual(res.ok, false, 'مستند فاضي مايتعتمدش');
assert.ok(res.errors.includes('أضف صنفاً واحداً على الأقل قبل اعتماد بضاعة أول المدة'),
  'برسالة واضحة، طلعت: ' + JSON.stringify(res.errors));

// تاريخ غير صالح: الحفظ نفسه بيرفضه (فالمستند مايتسجّلش بتاريخ غلط أصلاً)
let badDateId = '';
await app.act(async () => { badDateId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
let dateRes: { ok: boolean; error?: string } = { ok: true };
await app.act(async () => { dateRes = app.ctx().updateOpeningDoc(badDateId, { date: '2026-02-30' }); });
assert.strictEqual(dateRes.ok, false, 'تعديل بتاريخ غير صالح مرفوض');
assert.ok((dateRes.error || '').includes('التاريخ غير صالح'), 'والرسالة بتقول التاريخ: ' + dateRes.error);
assert.strictEqual(savedData().openingStockDocs.find((d: any) => d.id === badDateId).date, '2026-01-01',
  'والتاريخ القديم ما اتغيّرش لتاريخ غلط');

// ونفس القاعدة على مستوى التحقق نفسه (مستند جاي من ملف استيراد)
const { validateOpeningDoc } = await import('../../src/lib/openingStock');
const dateCheck = validateOpeningDoc(
  { id: 'x', number: 'OPN-20260230-0001', date: '2026-02-30', createdBy: '', status: 'draft', entryMode: 'manual',
    lines: [line({ quantity: 1, unitCost: 5 })], adjustments: [], notes: '', createdAt: now } as any,
  { products: [product('p1', 'صنف 1')] }
);
assert.ok(dateCheck.errors.some(e => e.includes('التاريخ غير صالح')),
  'التحقق نفسه بيرفض التاريخ الغلط: ' + JSON.stringify(dateCheck.errors));

// صنف مش مسجّل + كمية صفر + تكلفة سالبة + تعارض الوسم
let badId = '';
await app.act(async () => { badId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(badId, {
    lines: [
      line({ productId: 'ghost', productName: 'صنف مش مسجّل', quantity: 5, unitCost: 10 }),
      line({ productId: 'p1', productName: 'صنف 1', quantity: 0, unitCost: 10 }),
      line({ productId: 'p1', productName: 'صنف 1', quantity: 2, unitCost: -3 }),
      line({ productId: 'p1', productName: 'صنف 1', quantity: 2, unitCost: 50, costKnown: false }),
      line({ productId: 'p1', productName: 'صنف 1', quantity: 2, unitCost: null, costKnown: true }),
      line({ productId: 'p1', productName: 'صنف 1', quantity: 2, unitCost: 10, expiryDate: '2026-13-40' })
    ]
  });
});
res = app.ctx().approveOpeningDoc(badId);
assert.strictEqual(res.ok, false, 'المستند الغلط مايتعتمدش');
const joined = res.errors.join(' | ');
assert.ok(joined.includes('الصنف غير مسجَّل'), 'صنف مش مسجّل مرفوض: ' + joined);
assert.ok(joined.includes('الكمية يجب أن تكون أكبر من صفر'), 'الكمية صفر مرفوضة');
assert.ok(joined.includes('التكلفة لا تكون سالبة'), 'التكلفة السالبة مرفوضة');
assert.ok(joined.includes('تعارض'), '«غير معروف» مع قيمة مخزّنة = تعارض');
assert.ok(joined.includes('معروفة» بس التكلفة فاضية'), '«معروفة» بلا تكلفة = مرفوض');
assert.ok(joined.includes('تاريخ الانتهاء'), 'تاريخ انتهاء غلط = مرفوض');
assert.strictEqual(savedData().openingStockDocs.find((d: any) => d.id === badId).status, 'draft',
  'الرفض مايغيّرش حالة المستند');

// اعتماد سليم ثم محاولة اعتماد تاني
let goodId = '';
await app.act(async () => { goodId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(goodId, { lines: [line({ quantity: 5, unitCost: 10 })] });
});
assert.strictEqual(app.ctx().approveOpeningDoc(goodId).ok, true, 'المستند السليم بيتعتمد');
res = app.ctx().approveOpeningDoc(goodId);
assert.strictEqual(res.ok, false, 'اعتماد تاني لنفس المستند مرفوض');
assert.ok(res.errors.includes('تم اعتماد مستند بضاعة أول المدة مسبقاً. استخدم خيار التسوية أو إضافة دفعة إضافية'),
  'وبالرسالة المطلوبة نصاً، طلعت: ' + JSON.stringify(res.errors));

// مستند تاني بعد وجود معتمد
let secondId = '';
await app.act(async () => { secondId = app.ctx().createOpeningDoc({ date: '2026-01-02' }).id; });
await app.act(async () => { app.ctx().updateOpeningDoc(secondId, { lines: [line({ quantity: 1, unitCost: 5 })] }); });
res = app.ctx().approveOpeningDoc(secondId);
assert.strictEqual(res.ok, false, 'مستند تاني مايتعتمدش لو فيه معتمد');
assert.ok(res.errors.includes('تم اعتماد مستند بضاعة أول المدة مسبقاً. استخدم خيار التسوية أو إضافة دفعة إضافية'),
  'بنفس الرسالة اللي بتوجّه للتسوية');

// تنبيه التاريخ الأحدث من أقدم حركة
let lateId = '';
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب', date: '2026-01-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 1, unitCost: 5 }]
  } as any);
});
await app.act(async () => { lateId = app.ctx().createOpeningDoc({ date: '2026-06-01' }).id; });
await app.act(async () => { app.ctx().updateOpeningDoc(lateId, { lines: [line({ quantity: 1, unitCost: 5 })] }); });
const lateCheck = app.ctx().approveOpeningDoc(lateId);
assert.ok(lateCheck.warnings.some(w => w.includes('أحدث من أقدم حركة')),
  'تاريخ أحدث من أقدم حركة لازم ينبّه: ' + JSON.stringify(lateCheck.warnings));

await app.unmount();
console.log('PASS E120: كل قواعد التحقق بترفض برسالتها — التاريخ والصنف والكمية والتكلفة والوسم والاعتماد المسبق، والأرقام العربية والملتبسة بتتقرا صح');
