/** E238 (R19): قفل برقم سري بديل (PH-21) + كشف المندوب من الدالة المشتركة + تحذير النسخة اليومية (S1). */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { hashPin, verifyPin, isValidPin } from '../../src/lib/appLock';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { repBalance } from '../../src/lib/repBalance';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// ── PH-21: رقم سري بديل — دالة حقيقية مقاسة ──────────────────────────────
const h = await hashPin('4821');
// R38b (E-02/E-04): التجزئة بقت PBKDF2 بملح — مش sha256 خام ٦٤ حرف.
assert.ok(/^pbkdf2\$\d+\$[0-9a-f]+\$[0-9a-f]{64}$/.test(h), `التخزين مُجزَّأ PBKDF2 بملح — طلع ${h.slice(0, 40)}`);
// الرقم نفسه مش مخزَّن: بنفحص الحقول لا جزءًا نصيًا — الملح/التجزئة hex
// عشوائيين وممكن يحتوا «4821» بالصدفة فيقع الحارس رغم سلامة التخزين.
const hParts = h.split('$');
assert.strictEqual(hParts.length, 4, 'الصيغة المخزنة ٤ حقول بس: pbkdf2$iterations$salt$hash');
assert.ok(hParts.every(p => p !== '4821'), 'ولا حقل من الحقول هو الرقم نفسه');
assert.strictEqual(hParts[2].length, 32, 'الملح ١٦ بايت hex');
assert.strictEqual(hParts[3].length, 64, 'التجزئة ٣٢ بايت hex');
const h2 = await hashPin('4821');
assert.notStrictEqual(h2, h, 'نفس الرقم مرتين ⇒ ملح مختلف وتجزئة مختلفة (مش نص ثابت)');
assert.strictEqual(await verifyPin('4821', h), true, 'الرقم الصح بيفتح');
assert.strictEqual(await verifyPin('4822', h), false, 'الرقم الغلط ما بيفتحش');
assert.strictEqual(await verifyPin('', h), false, 'الخالي ما بيفتحش');
assert.strictEqual(await verifyPin('4821', undefined), false, 'لو مفيش رقم متعيَّن ما بيفتحش بالرقم');
// AGP-099 (البناء الثاني): الحد الأدنى بقى ٦ خانات ومنع المتسلسل/المكرر —
// القرار ده بيحل محل قاعدة «٤ أرقام» بتاعة R19. التحقق نفسه (verifyPin) ما اتغيرش.
assert.strictEqual(isValidPin('482190'), true, 'رقم ٦ خانات مقبول');
assert.strictEqual(isValidPin('4821'), false, '٤ أرقام مرفوضة (AGP-099)');
assert.strictEqual(isValidPin('12'), false, 'أقل من ٦ مرفوض');
assert.strictEqual(await verifyPin('4821', await hashPin(' 4821 ')), true, 'المسافات بتتطهر (والملح بيمنع مقارنة التجزئتين)');
// رقمين مختلفين ⇒ تجزئتين مختلفتين
assert.notStrictEqual(await hashPin('1111'), await hashPin('2222'), 'كل رقم ليه تجزئة مختلفة');

const gate = read('src/components/BiometricGate.tsx');
assert.ok(/from '\.\.\/lib\/appLock'/.test(gate), 'البوابة بتستورد تحقّق الرقم السري');
assert.ok(/data-testid="app-lock-pin"/.test(gate), 'وفيها خانة إدخال الرقم السري على الشاشة');
assert.ok(/verifyPinWithUpgrade\(pin, data\.settings\?\.appLockPinHash\)/.test(gate), 'والفتح بيتحقق من الرقم المشترك (وبيرقّي التجزئة القديمة — AGP-099)');
assert.ok(/setUnlocked\(true\)/.test(gate), 'والفتح بيحصل من البوابة نفسها');
// الحالة اللي كانت بتقفل المستخدم بره: مفيش بصمة ومفيش بديل ⇒ لسه مقفول برسالة
assert.ok(/unavailable/.test(gate), 'حالة «مفيش بصمة» لسه موجودة');

const settings = read('src/pages/Settings.tsx');
assert.ok(/hashPin\(lockPin\)/.test(settings), 'الإعدادات بتخزّن تجزئة الرقم السري');
assert.ok(/appLockPinHash: undefined/.test(settings), 'وفيها مسح للرقم السري');
assert.ok(/isValidPin\(lockPin\)/.test(settings), 'وبترفض الرقم الضعيف (٦ خانات على الأقل — AGP-099)');
// S1: تحذير إن النسخة اليومية جوه مجلد التطبيق وبتتمسح مع الحذف
assert.ok(/مجلد المستندات \(AgriPlus-Backups\)/.test(settings), 'مكان النسخة اليومية معلن في الإعدادات (Documents بعد B1/M-040)');
assert.ok(/قبل الحذف: نسخة احتياطية برّه الجهاز/.test(settings), 'والتحذير القصير بيقول نسخة برّه الجهاز قبل الحذف');

// ── R19: كشف المندوب بياخد الرصيد من الدالة المشتركة ─────────────────────
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 70, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 70 }], paidAmount: 350 } as any);
});
const rec = savedData().stockReceipts[0];
await app.act(async () => {
  store.updateStockReceipt(rec.id, { representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitCost: 70 }], paidAmount: 350 } as any);
});
const d = savedData();
assert.strictEqual(repBalance(d, 'r1').balance, -140, 'الرصيد المشترك −140 (فرق الدفع الزيادة)');
const stmt = read('src/pages/RepresentativeStatement.tsx');
assert.ok(/from '\.\.\/lib\/repBalance'/.test(stmt), 'الكشف بيستورد دالة الرصيد المشتركة');
assert.ok(/const shared = repBalance\(data, rep\.id\)/.test(stmt), 'وبيناديها للرصيد الختامي');
// (r53 / AGP-124): الرصيد الختامي = رقم الدالة المشتركة **لما الفترة مفتوحة**.
// لو المستخدم حاطّ «إلى تاريخ»، الختامي بقى لحد آخر صف معروض (والرصيد الكلي
// بيتعرض تحته بالاسم) — عشان الصفوف والرصيد ما يتناقضوش.
// AGP-124 (P-073): الحساب انتقل لدالة واحدة `statementPeriod` في repBalance،
// والقاعدة زي ما هي: الختامي = رقم الدالة المشتركة لما مفيش «إلى»، والرصيد
// الكلي بيتعرض منفصل ومسمّى.
assert.ok(/statementPeriod\(allRows, \{[\s\S]{0,200}allTimeBalance: shared\.balance/.test(stmt),
  'الرصيد الختامي جاي من الدالة المشتركة لما مفيش حدّ أخير للفترة (وبدونه يبقى لحد التاريخ)');
assert.ok(/balanceAllTime: period\.balanceAllTime/.test(stmt), 'والرصيد الكلي بيتعرض منفصل ومسمّى');
assert.ok(!/balance: opening \+ totalDebit - totalCredit/.test(stmt), 'مفيش معادلة رصيد محلية في الكشف');
console.log('PASS E238: رقم سري بديل مقاس (الصح يفتح والغلط لأ) + الكشف على repBalance + تحذير النسخة اليومية');
