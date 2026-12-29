/**
 * E997 (Band B5): مزايا التحديث القادم F-01..F-08 بنص المالك.
 * B3 عمل صورة الإعلان وشارة التجربة، B4 قصّر الشرح والتباين — هنا تحقق
 * سلوكي وإكمال F-04، لا تكرار.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setupDom, makeData } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// ── F-01: صورة إعلان موقّعة من الأداة للجرس، والقديم بلا صورة يتحقق ──
const ann: any = await import('../../src/lib/announcements');
{
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubHex = (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
  const seed = (privateKey.export({ type: 'pkcs8', format: 'der' }) as Buffer).subarray(-32).toString('hex');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-b5-ann-'));
  fs.writeFileSync(path.join(dir, 'key.txt'), seed);
  const signViaTool = (items: any[]) => {
    fs.writeFileSync(path.join(dir, 'input.json'), JSON.stringify({ items }));
    const r = spawnSync(process.execPath,
      [path.join(root, 'tools/sign-announcements.mjs'),
       path.join(dir, 'input.json'), path.join(dir, 'key.txt'), path.join(dir, 'out.json')],
      { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, 'F-01: أداة التوقيع: ' + r.stderr);
    return JSON.parse(fs.readFileSync(path.join(dir, 'out.json'), 'utf8'));
  };
  const withImg = [{ id: 'a1', title: 'عنوان', body: 'نص', date: '2026-12-18',
    imageUrl: 'https://example.test/ad.png' }];
  const signedImg = signViaTool(withImg);
  assert.deepStrictEqual(await ann.verifyAnnouncementFeed(signedImg, pubHex), withImg,
    'F-01: ملف الأداة بصورة يتحقق في البرنامج');
  const tampered = { ...signedImg, items: [{ ...withImg[0], imageUrl: 'https://evil.test/x.png' }] };
  assert.strictEqual(await ann.verifyAnnouncementFeed(tampered, pubHex), null,
    'F-01: تبديل الصورة يكسر التوقيع');
  const noImg = [{ id: 'a0', title: 'قديم', body: 'بلا صورة', date: '2026-12-17' }];
  const signedOld = signViaTool(noImg);
  assert.deepStrictEqual(await ann.verifyAnnouncementFeed(signedOld, pubHex), noImg,
    'F-01: ملف بلا صورة يتحقق بنفس الصيغة القديمة');
  const bell = read('src/components/NotificationBell.tsx');
  assert.ok(bell.indexOf('item.imageUrl') > -1
    && bell.indexOf('item.imageUrl') < bell.indexOf('{item.title}'),
    'F-01: الصورة في الجرس فوق العنوان/النص');
}

// ── F-02: «متبقي X يوم تجريبي» أعلى الشاشة، عدّ يومي ─────────────────
{
  const top = read('src/components/TopBar.tsx');
  assert.ok(top.includes('متبقي {trialDaysLeft} يوم تجريبي'), 'F-02: النص حرفياً');
  assert.ok(!/trial-days-left" className="[^"]*\bhidden\b/.test(top), 'F-02: ظاهرة على الموبايل');
  assert.ok(read('src/store/AppContext.tsx').includes('setInterval(() => { void recompute(); }, 60 * 1000)'),
    'F-02: إعادة حساب دورية فالعدّ ينقص يومياً بلا إعادة فتح');
  const storage: any = await import('../../src/db/storage');
  const start = Date.UTC(2026, 11, 1);
  const day = 24 * 60 * 60 * 1000;
  // ٣٠ يوم تجريبي: يوم البدء متبقي ٣٠، بعده بيوم ٢٩، وبعد ٢٩ يوم متبقي ١
  for (const [elapsed, left] of [[0, 30], [1, 29], [29, 1], [30, 0]] as const) {
    const mark = storage.noteClockObservation(start, start + elapsed * day);
    assert.strictEqual(30 - mark.consumedDays, left, `F-02: بعد ${elapsed} يوم متبقي ${left}`);
  }
}

// ── F-03/F-06: لا شرح، وتباين الليلي ─────────────────────────────────
{
  const settings = read('src/pages/Settings.tsx');
  assert.ok(!settings.includes('بلا كود تفعيل ولا أسرار أقفال'), 'F-03: فقرة شرح نسخ قبل التحديث محذوفة');
  assert.ok(!settings.includes('auto-update-check-toggle'),
    'U-21: لا مفتاح تحديث تلقائي — حماية صامتة ونص المالك بس');
  assert.ok(settings.includes('text-slate-900 dark:text-slate-100">نسخ ملفات قبل التحديث'),
    'F-03: عنوان نسخ الملفات بتباين صريح');
  const css = read('src/index.css');
  assert.ok(/\.dark span[^}]*color: #f1f5f9 !important/.test(css), 'F-03: قاعدة ليلي فاتحة للنصوص');
  const gone: Record<string, string[]> = {
    'src/pages/CustomerReturns.tsx': ['يعيد الكمية للمخزون ويخصم من رصيد العميل', 'سيتم إعادة الكمية إلى المخزون'],
    'src/pages/RepresentativeReturns.tsx': ['يخصم من رصيده ومن المخزون', 'سيتم خصم الكمية من المخزون'],
    'src/pages/NewInvoice.tsx': ['ابحث عن العميل والأصناف ثم أضف البنود'],
    'src/pages/OpeningStock.tsx': ['البضاعة اللي على الرف أول ما تبدأ'],
    'src/pages/StockReceipts.tsx': ['استلام أصناف من المندوب + تسجيل المبلغ'],
    'src/pages/EditInvoice.tsx': ['يتم تسوية المخزون تلقائياً'],
  };
  for (const [f, subs] of Object.entries(gone))
    for (const x of subs) assert.ok(!read(f).includes(x), `F-06: شرح محذوف من ${f}: ${x}`);
}

// ── F-04: زر ونصوص حرفية، فحص بلا تثبيت ثم موافق = تنزيل/تثبيت ───────
{
  const settings = read('src/pages/Settings.tsx');
  for (const exact of ['البحث عن تحديثات', "'جاري البحث'",
    "none: 'أنت على أحدث نسخة من البرنامج'", 'يوجد تحديث، هل تريد التحديث الآن؟',
    'data-testid="update-confirm"', 'data-testid="update-later"'])
    assert.ok(settings.includes(exact), 'F-04: موجود حرفياً: ' + exact);
  assert.ok(/>\s*موافق\s*</.test(settings) && />\s*لاحقًا\s*</.test(settings), 'F-04: موافق/لاحقًا');
  assert.ok(!settings.includes('تنزيل وتثبيت التحديث') && !settings.includes('بيفحص التحديث')
    && !settings.includes('تخطي الإصدار ده'), 'F-04: لا اسم/نص قديم ولا زر زائد');
  assert.ok(settings.includes('runUpdateFlow(false)') && settings.includes('runUpdateFlow(true)')
    && settings.includes('autoInstall: install'), 'F-04: فحص أولاً، التثبيت بعد موافق بس');
  const au = read('src/lib/appUpdate.ts');
  assert.ok(au.includes('autoInstall: opts.autoInstall !== false'), 'F-04: الافتراضي تثبيت، والفحص صريح');
  assert.ok(au.includes("opts.autoInstall !== false && running.outcome.state === 'available'"),
    'F-04: موافق بعد فحص مجدول ما يرجعش «فيه تحديث» بلا تثبيت');
}

// ── F-05 + تقوية آمنة: تحيات بكل الصور ومرادفات لهجة ─────────────────
const ai: any = await import('../../src/lib/aiEngine');
{
  const greetings = ['السلام عليكم', 'السلام عليكم ورحمة الله وبركاته', 'سلام عليكم',
    'صباح الخير', 'صباح النور', 'صباح الفل', 'مساء الخير', 'مساء النور',
    'أخبارك إيه؟', 'اخبارك', 'عامل إيه', 'عاملة إيه', 'عاملين إيه', 'إزيك', 'إزيكم',
    'إزي الحال', 'كيف حالك', 'أهلاً وسهلاً', 'أهلاً بيك', 'مرحباً', 'هلا', 'هاي',
    'شكراً', 'متشكر', 'تسلم', 'مع السلامة', 'تصبح على خير', 'طمني عليك', 'وحشتني',
    'نورت', 'صباحو', 'السلام عليكم أخبارك إيه', 'صباح الخير يا صاحبي'];
  for (const g of greetings) {
    const r = ai.understandAndExecute(g, makeData());
    assert.ok(r.understood && r.intent === 'greeting' && r.title.length > 3,
      `F-05: تحية بلا رد: «${g}»`);
  }
  // تحية + سؤال حسابي: السؤال يرد، ما يضيعش في التحية
  const mixed = ai.understandAndExecute('السلام عليكم كام صافي الربح كل الفترات؟', makeData());
  assert.strictEqual(mixed.intent, 'profit_summary', 'F-05: سؤال الربح بعد التحية يرد');
  // مرادفات لهجة آمنة (إضافة كلمات مفتاحية بس، نفس الحسابات)
  assert.strictEqual(ai.matchIntent('كسبنا كام كل الفترات').intent, 'profit_summary', 'لهجة: كسبنا');
  assert.strictEqual(ai.matchIntent('بعنا بكام كل الفترات').intent, 'sales_summary', 'لهجة: بعنا');
  assert.strictEqual(ai.matchIntent('قبضنا كام كل الفترات').intent, 'collections_summary', 'لهجة: قبضنا');
}

// ── F-07: المصروفات تنقص صافي الربح في كل مكان، بالأرقام ─────────────
{
  const { computeProfit } = await import('../../src/lib/profit');
  const { totalExpenses, applyExpensesToProfit } = await import('../../src/lib/expenses');
  const products = [{ id: 'p1', name: 'صنف', purchasePrice: 600 }] as any;
  const invoices = [{ id: 'i1', number: '1', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 1000, total: 1000, costAtSale: 600 }],
    subtotal: 1000, discount: 0, total: 1000, notes: '', date: '2026-12-10', createdAt: '', updatedAt: '' }] as any;
  const expenses = [
    { id: 'e1', category: 'إيجار', amount: 150, date: '2026-12-10', note: '' },
    { id: 'e2', category: 'نقل وشحن', amount: 50, date: '2026-11-01', note: '' }] as any;
  const gross = computeProfit(invoices, [], products);
  assert.strictEqual(gross.netProfit, 400, 'F-07: قبل المصروفات ١٠٠٠-٦٠٠=٤٠٠');
  assert.strictEqual(applyExpensesToProfit(gross, totalExpenses(expenses)).netProfit, 200,
    'F-07: الكل ٤٠٠-٢٠٠=٢٠٠');
  assert.strictEqual(
    applyExpensesToProfit(gross, totalExpenses(expenses, '2026-12-01', '2026-12-31')).netProfit, 250,
    'F-07: فترة ديسمبر ٤٠٠-١٥٠=٢٥٠ (مصروف نوفمبر برّه)');
  const data = makeData({ products, invoices, expenses,
    settings: { name: 'محل', phone: '', address: '', currency: 'ج.م',
      profitPassword: 'pbkdf2$seed$hash', profitRecoveryHash: 'pbkdf2$seed' } });
  // U-15: مقفول الأول — المساعد ما يقولش ٢٠٠ قبل الفتح
  const gate: any = await import('../../src/lib/profitGate');
  gate.lockProfit();
  assert.strictEqual(gate.profitGateLocked(data.settings), true, 'F-07/U-15: مقفول قبل الفتح');
  const lockedAnswer = ai.understandAndExecute('صافي الربح كل الفترات', data);
  const lockedStat = String(lockedAnswer.stats?.find((s: any) => s.label === 'صافي الربح')?.value || '');
  assert.ok(lockedStat.includes(gate.PROFIT_LOCKED_LABEL) && !lockedStat.includes('٢٠٠'),
    'F-07/U-15: الرد المقفول بلا رقم: ' + lockedStat);
  gate.unlockProfit();
  const answer = ai.understandAndExecute('صافي الربح كل الفترات', data);
  const stat = String(answer.stats?.find((s: any) => s.label === 'صافي الربح')?.value || '');
  assert.ok(stat.includes('٢٠٠'), 'F-07: المساعد يقول ٢٠٠ بعد المصروفات: ' + stat);
  for (const f of ['src/pages/Profits.tsx', 'src/pages/Reports.tsx', 'src/lib/aiEngine.ts'])
    assert.ok(read(f).includes('applyExpensesToProfit'), `F-07: ${f} من الدالة المركزية`);
}

// ── F-08: أكواد DAYS ─────────────────────────────────────────────────
{
  const lic: any = await import('../../src/lib/mobileLicense');
  assert.strictEqual(lic.parseDaysType('DAYS7', '7'), 7, 'F-08: DAYS7 مقبول');
  assert.strictEqual(lic.parseDaysType('DAYS30', '30'), 30, 'F-08: DAYS30 مقبول');
  assert.strictEqual(lic.parseDaysType('DAYS7', '30'), null, 'F-08: مدة غير مطابقة مرفوضة');
  assert.strictEqual(lic.parseDaysType('DAYS0', '0'), null, 'F-08: صفر مرفوض');
  assert.strictEqual(lic.parseDaysType('DAYS3651', '3651'), null, 'F-08: فوق الحد مرفوض');
}

console.log('PASS E997: F-01 صورة موقّعة/قديم يتحقق، F-02 عدّ تجريبي، F-03/F-06 لا شرح وتباين، F-04 زر حرفي، F-05 تحيات، F-07 مصروفات بالأرقام، F-08 DAYS');
