/**
 * Band A (U-01/U-04/U-05/U-14/U-15/U-19/U-23/U-39): استرجاع أرباح،
 * بوابة تكلفة مقفولة افتراضيًا، حد محاولات دائم، نسخ فعلي، تشخيص
 * منقّى، وتباين داكن. أرقام مشغّلة على الكود الحقيقي.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
setupDom({});
const W = () => (globalThis as any);

const gate: any = await import('../../src/lib/profitGate');
const rec: any = await import('../../src/lib/profitRecovery');
const pw: any = await import('../../src/lib/password');
const clip: any = await import('../../src/lib/clipboard');
const opening: any = await import('../../src/lib/openingStock');
const errlog: any = await import('../../src/lib/errorLog');
const storage: any = await import('../../src/db/storage');
const atRest: any = await import('../../src/lib/atRestCrypto');
const profitLib: any = await import('../../src/lib/profit');

/* ── U-15: بلا كلمة/افتراضية = مقفول، وبعد الفتح بس بيفتح ─────────── */
assert.strictEqual(gate.profitGateLocked({ profitPassword: '' }), true, 'U-15 نظيف مقفول');
assert.strictEqual(gate.profitGateLocked({}), true, 'U-15 بلا إعدادات مقفول');
assert.strictEqual(gate.profitGateLocked({ profitPassword: '1234' }), true, 'U-15 افتراضية مقفولة');
gate.lockProfit();
assert.strictEqual(gate.profitGateLocked({ profitPassword: 'pbkdf2$x$y' }), true, 'معيّنة ومقفولة');
gate.unlockProfit();
assert.strictEqual(gate.profitGateLocked({ profitPassword: 'pbkdf2$x$y' }), false, 'بعد الفتح مفتوحة');
assert.strictEqual(gate.profitGateLocked({ profitPassword: '' }), true, 'فتح جلسة ما بيفتحش بلا كلمة');
gate.lockProfit();

/* ── U-14: حد أدنى 4 بقرار المالك 2026-12-29، والحالية لسه بتفتح ──── */
assert.strictEqual(rec.MIN_NEW_PROFIT_PASSWORD, 4, 'حد كلمة الأرباح الأدنى 4');
// 3 مرفوضة بالرسالة اللي بتقول 4، و4 عادية (أرقام أو أحرف) مقبولة
for (const short of ['123', 'abc', '']) {
  assert.match(rec.describeNewProfitPasswordProblem(short) || '', /4 أرقام أو أحرف على الأقل/,
    `جديدة أقل من 4 مرفوضة: «${short}»`);
}
assert.strictEqual(rec.describeNewProfitPasswordProblem('4829'), null, 'PIN عادي 4 أرقام مقبول');
assert.strictEqual(rec.describeNewProfitPasswordProblem('ab9x'), null, 'جديدة 4 أحرف مقبولة');
assert.strictEqual(rec.describeNewProfitPasswordProblem('abcde'), null, 'جديدة 5 مقبولة');
assert.strictEqual(rec.describeNewProfitPasswordProblem('سر-المحل-9'), null, 'جديدة أطول مقبولة');
// الضعيف الواضح بس مرفوض: 1234 الافتراضية القديمة، المكرر، المتسلسل الشهير
for (const weak of ['1234', '1111', '0000', 'aaaa', '123456', 'password']) {
  assert.ok(rec.describeNewProfitPasswordProblem(weak), `ضعيفة واضحة مرفوضة: ${weak}`);
}
// نفس البوابة في المسارات الثلاثة: تعيين أول مرة + تغيير + استرجاع
// (عميل/مطوّر بيوصلوا لنفس شاشة الكلمة الجديدة)، ونص الواجهة بيقول 4
{
  const profitsSrc = read('src/pages/Profits.tsx');
  for (const handler of ['handleSetup', 'handleRecoveryNewPassword', 'handleChangePassword']) {
    const at = profitsSrc.indexOf(`const ${handler}`);
    assert.ok(at >= 0 && profitsSrc.slice(at, at + 900).includes('describeNewProfitPasswordProblem('),
      `${handler} على بوابة الحد الأدنى 4`);
  }
  assert.strictEqual(
    profitsSrc.split('كلمة المرور الجديدة (4 أرقام أو أحرف على الأقل)').length - 1, 3,
    'placeholder الـ4 في التعيين والاسترجاع والتغيير');
  // قفل التطبيق ما اتضعفش: لسه 6 (أرباح بس اللي بقت 4)
  assert.match(read('src/lib/appLock.ts'), /PIN_MIN_LENGTH = 6/, 'PIN قفل التطبيق لسه 6');
}
{
  const oldHash = await pw.hashPassword('1234');
  assert.strictEqual((await pw.verifyPassword('1234', oldHash)).ok, true, 'حالية قصيرة ما اتكسرتش');
}

/* ── U-14/U-01: عدّاد دائم، قفل متصاعد، إعادة تشغيل ما بتصفّرش ───── */
{
  W().localStorage.removeItem(gate.PROFIT_ATTEMPTS_KEY);
  const t0 = Date.now();
  let state: any;
  for (let i = 0; i < 10; i++) state = gate.recordProfitFailure(t0 + i);
  assert.strictEqual(state.fails, 10, '١٠ محاولات مسجلة');
  assert.ok(gate.profitLockoutRemainingMs(t0 + 10) > 0, '١٠ غلط = قفل');
  // «إعادة تشغيل»: قراءة جديدة من التخزين الدائم
  assert.strictEqual(gate.readProfitAttemptState().fails, 10, 'إعادة التشغيل ما بتصفّرش');
  assert.ok(JSON.parse(W().localStorage.getItem(gate.PROFIT_ATTEMPTS_KEY)).fails === 10, 'دائم في التخزين');
  gate.markDeveloperCodeUsed('2026-12-29');
  gate.resetProfitFailures();
  assert.strictEqual(gate.readProfitAttemptState().fails, 0, 'نجاح بيصفّر العدّاد');
  assert.strictEqual(gate.isDeveloperCodeUsed('2026-12-29'), true, 'تاريخ المطوّر ما بيتصفّرش بالنجاح');
}

/* ── U-01: كود عميل قوي، هاش فقط، جديد يبطل القديم ───────────────── */
{
  const codes = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const c = rec.generateCustomerRecoveryCode();
    assert.match(c, /^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/, 'صيغة كود قوية');
    codes.add(c);
  }
  assert.strictEqual(codes.size, 200, '٢٠٠ كود عشوائي بلا تكرار');
  const code = rec.generateCustomerRecoveryCode();
  const hash = await rec.hashCustomerRecoveryCode(code);
  assert.ok(hash.startsWith('pbkdf2$') && !hash.includes(code.replace(/-/g, '')), 'هاش فقط بلا صريح');
  assert.strictEqual(await rec.verifyCustomerRecoveryCode(code, hash), true, 'الكود بيفتح');
  assert.strictEqual(await rec.verifyCustomerRecoveryCode(code.toLowerCase().replace(/-/g, ' '), hash), true, 'بلا شرطات/صغير بيفتح');
  assert.strictEqual(await rec.verifyCustomerRecoveryCode('AAAA-AAAA-AAAA-AAAA', hash), false, 'غلط مرفوض');
  // كلمة جديدة بعد الاسترجاع + كود جديد: القديم يبطل
  const newCode = rec.generateCustomerRecoveryCode();
  const newHash = await rec.hashCustomerRecoveryCode(newCode);
  assert.strictEqual(await rec.verifyCustomerRecoveryCode(code, newHash), false, 'القديم بطل بعد الجديد');
  assert.strictEqual(await rec.verifyCustomerRecoveryCode(newCode, newHash), true, 'الجديد شغال');
}

/* ── U-01: مطوّر يومي — محاكاة ٢٠ تاريخ: ٢٠ قبول و٤٠ رفض ─────────── */
{
  const secret = 'T3ST99'; // ثابت صناعي للاختبار بس
  const hash = rec.developerSecretHash(secret);
  const dates = [
    [2026, 1, 1], [2026, 1, 31], [2026, 2, 28], [2024, 2, 29], [2026, 3, 15],
    [2026, 4, 30], [2026, 5, 9], [2026, 6, 21], [2026, 7, 4], [2026, 8, 19],
    [2026, 9, 30], [2026, 10, 11], [2026, 11, 25], [2026, 12, 28], [2026, 12, 31],
    [2027, 1, 1], [2027, 2, 14], [2027, 6, 6], [2027, 9, 9], [2027, 12, 29]
  ];
  let accepted = 0, rejected = 0;
  // مثال المالك: 28/12 ⇒ 28+12+5=45 ملزوقة مباشرة
  assert.strictEqual(rec.developerDailySuffix(new Date(2026, 11, 28)), '45', 'مثال 28/12=45');
  for (const [y, m, d] of dates) {
    const date = new Date(y, m - 1, d, 12);
    const code = rec.developerCodeFor(secret, date);
    W().localStorage.removeItem(gate.PROFIT_ATTEMPTS_KEY);
    const key = gate.profitLocalDateKey(date);
    // قبول مرة واحدة في تاريخه (نفس شرط صفحة الاسترجاع)
    if (rec.verifyDeveloperCode(code, date, hash, secret.length) && !gate.isDeveloperCodeUsed(key)) {
      accepted++; gate.markDeveloperCodeUsed(key);
    }
    // رفض ١: نفس الكود في يوم تاني
    const otherDay = new Date(y, m - 1, d === 1 ? 2 : d - 1, 12);
    if (!rec.verifyDeveloperCode(code, otherDay, hash, secret.length)) rejected++;
    // رفض ٢: إعادة استعمال في نفس التاريخ
    if (!(rec.verifyDeveloperCode(code, date, hash, secret.length) && !gate.isDeveloperCodeUsed(key))) rejected++;
    // صور قديمة مرفوضة: شرطة / رقم تحقق ملزوق
    assert.strictEqual(rec.verifyDeveloperCode(secret + '-' + rec.developerDailySuffix(date), date, hash, secret.length), false, 'شرطة مرفوضة');
    assert.strictEqual(rec.verifyDeveloperCode(code + '7', date, hash, secret.length), false, 'رقم تحقق مرفوض');
    assert.strictEqual(rec.verifyDeveloperCode(secret + ' ' + rec.developerDailySuffix(date), date, hash, secret.length), false, 'مسافة مرفوضة');
  }
  assert.strictEqual(accepted, 20, `قبول ٢٠/٢٠ (فعلي ${accepted})`);
  assert.strictEqual(rejected, 40, `رفض ٤٠/٤٠ (فعلي ${rejected})`);
  // الكود الحقيقي المضمّن ببصمة: ثابت صناعي ما بيعدّيش
  assert.strictEqual(rec.verifyDeveloperCode(rec.developerCodeFor(secret, new Date())), false, 'صناعي ما بيفتحش الحقيقي');
}

/* ── U-01: هاش في التصدير الشامل، ومجرّد من الداخلية، ودمج بالأشد ── */
{
  const recoveryHash = await rec.hashCustomerRecoveryCode(rec.generateCustomerRecoveryCode());
  W().localStorage.setItem(gate.PROFIT_ATTEMPTS_KEY,
    JSON.stringify({ fails: 2, lockedUntil: 0, devUsedDates: ['2026-12-28'] }));
  const data: any = makeData({
    openingStockDocs: [],
    settings: { name: 'محل', phone: '', address: '', currency: 'ج.م',
      profitPassword: 'pbkdf2$synthetic', profitRecoveryHash: recoveryHash }
  });
  const full = storage.buildCompleteBackup(data);
  const fullJson = JSON.stringify(full);
  assert.ok(fullJson.includes(recoveryHash), 'هاش الاسترجاع في الشامل مش متعقّم');
  assert.strictEqual(full.deviceState.profitAttempts.fails, 2, 'محاولات في deviceState الشامل');
  const scrubbed = atRest.scrubInternalBackupJson(fullJson);
  assert.ok(!scrubbed.includes(recoveryHash), 'الداخلية المجرّدة بلا هاش استرجاع');
  assert.ok(!scrubbed.includes('profitAttempts'), 'الداخلية بلا حالة محاولات');
  // استيراد أقدم ما بيصفّرش ولا بيحيي: أشد/اتحاد
  await storage.applyDeviceState({ profitAttempts: { fails: 1, lockedUntil: 0, devUsedDates: ['2026-12-29'] } });
  let merged = gate.readProfitAttemptState();
  assert.strictEqual(merged.fails, 2, 'أقدم ما صفّرش المحاولات');
  assert.deepStrictEqual(merged.devUsedDates, ['2026-12-28', '2026-12-29'], 'اتحاد تواريخ المطوّر');
  await storage.applyDeviceState({ profitAttempts: { fails: 9, lockedUntil: Date.now() + 60000, devUsedDates: [] } });
  merged = gate.readProfitAttemptState();
  assert.strictEqual(merged.fails, 9, 'الأشد بيكسب');
  gate.resetProfitFailures();
}

/* ── U-04: أول مدة ١٠٠×٥٠=٥٠٠٠ مقنّعة طباعة/CSV/ملخص عند القفل ───── */
{
  const doc: any = { number: 'OPN-1', date: '2026-01-01', status: 'approved',
    lines: [{ productName: 'صنف', unit: 'عبوة', quantity: 100, unitCost: 50, costKnown: true,
      supplierCompany: '', representativeName: '', batchNumber: '', expiryDate: '', notes: '' }],
    adjustments: [] };
  const openCsv = opening.openingDocCsv(doc, { hideMoney: false });
  assert.ok(openCsv.includes(',50,') && openCsv.includes('5000'), 'مفتوحة: ٥٠ و٥٠٠٠ ظاهرة');
  const lockedCsv = opening.openingDocCsv(doc, { hideMoney: true });
  assert.ok(!lockedCsv.includes('50') && !lockedCsv.includes('5000'), 'مقفولة: CSV بلا تكلفة/قيمة');
  assert.ok(opening.openingSummary(doc).includes('5000'), 'ملخص مفتوح فيه القيمة');
  assert.ok(!opening.openingSummary(doc, { hideMoney: true }).includes('5000'), 'ملخص مقفول بلا قيمة');
  const src = read('src/pages/OpeningStock.tsx');
  assert.ok(/useProfitGateLocked/.test(src) && /profitGateLocked\(data\.settings\)/.test(src),
    'شاشة أول المدة على البوابة بفحص طازج للطباعة/CSV');
  assert.ok(/maskMoney\(formatCurrency\(t\.knownValue/.test(src), 'قيمة القائمة مقنّعة');
  assert.ok(/existingLocked/.test(src), 'خلية تكلفة محفوظة مقنّعة/معطّلة مقفولًا');
  const custRet = read('src/pages/CustomerReturns.tsx');
  assert.ok(/profitLocked \? PROFIT_MASKED_VALUE : formatCurrency\(Number\(\(r as any\)\.totalCost\)\)/.test(custRet),
    'تكلفة مرتجع العميل مقنّعة (فئة الأسطح)');
}

/* ── U-19: نسخ فعلي فقط — منع = فشل، سماح = لصق حرفي ─────────────── */
{
  let pasted = '';
  const okRes = await clip.copyText('AGP-TEST-123', {
    clipboard: { writeText: async (t: string) => { pasted = t; } }, document: null
  });
  assert.deepStrictEqual([okRes.ok, pasted], [true, 'AGP-TEST-123'], 'سماح: لصق حرفي');
  const denied = await clip.copyText('x', {
    clipboard: { writeText: async () => { throw new Error('denied'); } }, document: null
  });
  assert.strictEqual(denied.ok, false, 'منع الحافظة = فشل صريح بلا نجاح كاذب');
  const execFalse = await clip.copyText('x', {
    clipboard: null,
    document: { body: { appendChild() {} }, createElement: () => ({
      value: '', style: {}, setAttribute() {}, select() {}, setSelectionRange() {}, remove() {}
    }), execCommand: () => false }
  });
  assert.strictEqual(execFalse.ok, false, 'execCommand false = فشل');
  for (const f of ['src/pages/Settings.tsx', 'src/pages/Rewards.tsx', 'src/pages/Profits.tsx']) {
    assert.ok(!/navigator\.clipboard\.writeText/.test(read(f)), `${f} بلا نسخ مباشر بلا تأكيد`);
    assert.ok(/copyText/.test(read(f)), `${f} على مساعد النسخ الواحد`);
  }
  assert.ok(/✓ تم النسخ/.test(read('src/pages/Profits.tsx')), 'كود الاسترجاع: ✓ تم النسخ');
}

/* ── U-23: تشخيص بلا أسماء/مبالغ/مسارات + تحذير قبل المشاركة ────── */
{
  W().localStorage.removeItem('agri-plus-error-log');
  errlog.logError('test', new Error(
    'فشل حفظ فاتورة العميل أحمد محمد بمبلغ 12345.50 في /home/shop/secret.db وبريد a@b.com وهاتف 01001234567'));
  // سجل قديم خام قبل التنقية بيتنقّى عند القراءة/التصدير
  const legacy = JSON.parse(W().localStorage.getItem('agri-plus-error-log'));
  legacy.push({ time: '2026-01-01', source: 'old', message: 'الصنف مبيد سري بسعر 999 في C:\\shop\\db.sqlite' });
  W().localStorage.setItem('agri-plus-error-log', JSON.stringify(legacy));
  const diag = errlog.buildDiagnostics(null);
  for (const leak of ['أحمد', '12345', '/home/shop', 'a@b.com', '01001234567', 'مبيد سري', '999', 'C:\\\\shop']) {
    assert.ok(!diag.includes(leak), `تشخيص بلا «${leak}»`);
  }
  assert.ok(diag.includes('فشل حفظ فاتورة'), 'الوصف العام باقي للتشخيص');
  assert.ok(/راجعه بنفسك قبل ما تشاركه/.test(read('src/pages/Settings.tsx')), 'تحذير قبل مشاركة التشخيص');
}

/* ── U-39: تباين داكن ≥4.5 محسوب، وقاعدة صريحة ───────────────────── */
{
  const lum = (hex: string) => {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  assert.ok(ratio('#64748b', '#0f172a') < 4.5, 'قبل: 3.75 فاشل (إعادة إنتاج)');
  assert.ok(ratio('#cbd5e1', '#0f172a') >= 4.5, `بعد على #0f172a: ${ratio('#cbd5e1', '#0f172a').toFixed(2)}`);
  assert.ok(ratio('#cbd5e1', '#1e293b') >= 4.5, `بعد على #1e293b: ${ratio('#cbd5e1', '#1e293b').toFixed(2)}`);
  assert.ok(/\.dark \.text-slate-300, \.dark \.text-gray-300 \{\s*color: #cbd5e1/.test(read('src/index.css')),
    'قاعدة داكنة صريحة لـ slate-300');
}

/* ── U-01 واجهة: تعيين/قديم/نسيان/حاسمة/مكانين (فحص مصدر) ────────── */
{
  const src = read('src/pages/Profits.tsx');
  for (const needle of ['نسيت كلمة المرور؟', 'احفظ الكود في مكانين آمنين',
    'لو نسيت كلمة المرور وضاع الكود، مفيش دخول', 'profit_recovery_code_issued_existing',
    'markDeveloperCodeUsed', 'recordProfitFailure', 'profit_unlock_failed',
    'profit_recovery_failed', 'كلمة مرور جديدة']) {
    assert.ok(src.includes(needle), `Profits فيها: ${needle}`);
  }
  assert.ok(src.split('\n').filter(l => l.includes('مطوّر'))
    .every(l => l.trim().startsWith('//') || l.includes('استرجاع') && l.includes("'")),
    'ذكر المطوّر تعليق/تدقيق بس، لا تلميح واجهة');
}

/* ── U-05 متجر: مقفول مرفوض بلا تغيير، مفتوح يصحح وربح ٢٩٠٠ ──────── */
{
  gate.lockProfit();
  W().localStorage.removeItem(gate.PROFIT_ATTEMPTS_KEY);
  const now = '2026-12-16T10:00:00.000Z';
  const seed = makeData({
    openingStockDocs: [],
    settings: { name: 'محل', phone: '', address: '', currency: 'ج.م',
      profitPassword: await pw.hashPassword('سر-المحل-9') },
    representatives: [{ id: 'rp1', name: 'مندوب', phone: '', createdAt: now }],
    products: [{ id: 'p1', name: 'صنف', purchasePrice: 0, salePrice: 300, currentStock: 0, minStock: 0, createdAt: now }],
    stockReceipts: [{ id: 'sr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 0 }],
      totalValue: 0, paidAmount: 0, costUnknownQty: 10, notes: '', createdAt: now }],
    inventoryLayers: [],
    invoices: [{ id: 'inv1', number: '1', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 300, total: 3000,
        costUnknown: true, costShortfallQty: 10,
        costSlices: [{ quantity: 10, unitCost: null, date: '2026-12-01', receiptId: 'sr1' }] }],
      subtotal: 3000, discount: 0, total: 3000, paid: 0, createdAt: now, updatedAt: now }],
    savedAt: now, revision: 5, writeToken: 'band-a-seed'
  });
  W().localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
  const app = await renderApp();
  const ctx: any = app.ctx();
  let res: any;
  await app.act(async () => {
    res = ctx.correctUnknownCost('receipt:sr1:0', { unitCost: 10, sourceNote: 'فاتورة مورد' });
  });
  assert.strictEqual(res.ok, false, 'U-05 مقفول: المتجر بيرفض');
  let data = storage.loadData();
  assert.strictEqual(data.stockReceipts[0].items[0].unitCost, 0, 'مقفول: مفيش تغيير تكلفة');
  assert.ok(data.auditLogs.some((a: any) => a.action === 'unknown_cost_correction_rejected_locked'),
    'رفض مقفول متدقق');
  // فتح البوابة ثم التصحيح: بيع ١٠×٣٠٠=٣٠٠٠، تكلفة ١٠×١٠=١٠٠، ربح ٢٩٠٠
  gate.unlockProfit();
  await app.act(async () => {
    res = ctx.correctUnknownCost('receipt:sr1:0', { unitCost: 10, sourceNote: 'فاتورة مورد رقم ١' });
  });
  assert.strictEqual(res.ok, true, `U-05 مفتوح يعمل: ${res.message}`);
  data = storage.loadData();
  const profit = profitLib.computeProfit(data.invoices, data.returns, data.products);
  assert.deepStrictEqual([profit.known, profit.netProfit], [true, 2900], 'ربح ٣٠٠٠−١٠٠=٢٩٠٠');
  assert.ok(data.auditLogs.some((a: any) => /تصحيح تكلفة مجهولة/.test(a.details || '')),
    'تصحيح مفتوح متدقق بمصدره');
  gate.lockProfit();
  await app.unmount();
}

/* ── محاكاة عشوائية: ٣٠٠ عملية فشل/نجاح/تعليم/دمج بلا كسر ثوابت ── */
{
  W().localStorage.removeItem(gate.PROFIT_ATTEMPTS_KEY);
  let seed = 123456789;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let expectedDev = new Set<string>();
  let now = Date.now();
  for (let i = 0; i < 300; i++) {
    now += 1000;
    const op = Math.floor(rnd() * 4);
    if (op === 0) gate.recordProfitFailure(now);
    else if (op === 1) gate.resetProfitFailures();
    else if (op === 2) {
      const key = `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`;
      gate.markDeveloperCodeUsed(key); expectedDev.add(key);
    } else {
      const before = gate.readProfitAttemptState();
      const merged = gate.mergeProfitAttemptState({ fails: Math.floor(rnd() * 12), lockedUntil: 0, devUsedDates: [] });
      assert.ok(merged.fails >= before.fails, 'دمج ما بينزّلش المحاولات');
    }
    const s = gate.readProfitAttemptState();
    assert.ok(s.fails >= 0 && s.lockedUntil >= 0, 'ثوابت حالة المحاولات');
    for (const d of expectedDev) assert.ok(s.devUsedDates.includes(d), 'تاريخ مطوّر ما بيضيعش');
  }
  assert.ok(expectedDev.size > 10, `تواريخ مطوّر متراكمة: ${expectedDev.size}`);
  gate.resetProfitFailures();
}

console.log('PASS E1005 Band A: U-01 استرجاع (٢٠/٢٠ قبول، ٤٠/٤٠ رفض) U-04/U-05/U-14/U-15/U-19/U-23/U-39');
