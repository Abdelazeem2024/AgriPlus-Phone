/**
 * E1000: بقايا جزئية B3–B5 من تحقق 1.7.44 —
 * M-065 استرجاع ErrorBoundary بلا إعادة فتح كاملة، M-082 قفل تصدير
 * OpeningStock CSV + تشخيص الإعدادات، M-084 عدد فواتير المساعد عربي،
 * M-086 حذف «(Device ID)» (ومعها Machine ID)، M-089 عملة العرض في رسائل
 * CustomerReturns/AppContext، F-05 تحيات بكل صورها، F-06 فقرات قصيرة.
 * M-088 متروك عمدًا: appConfirm ما زال window.confirm (تحويل غير متزامن
 * شامل قرار منفصل) — الحارس يوثّق بقاءه ولا يدّعي إغلاقه.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, makeData } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
let checks = 0;
const ok = (c: any, msg: string) => { checks++; assert.ok(c, msg); };
const eq = (a: any, b: any, msg: string) => { checks++; assert.strictEqual(a, b, `${msg}: ${a} ≠ ${b}`); };

// ── M-065: «حاول تاني» يعيد تركيب الشجرة بحالة نظيفة، وإعادة الفتح باقية ──
{
  const app = read('src/App.tsx');
  ok(app.includes('حاول تاني'), 'M-065: زر استرجاع عربي قصير');
  ok(app.includes('error: false, resetKey: s.resetKey + 1'), 'M-065: تصفير حالة الخطأ مع مفتاح إعادة تركيب');
  ok(app.includes('<Fragment key={this.state.resetKey}>'), 'M-065: الشجرة تتركّب من جديد');
  ok(app.includes('location.reload()') && app.includes('إعادة فتح البرنامج'), 'M-065: إعادة الفتح الكاملة باقية لو الخطأ ثابت');
  ok(app.includes('بياناتك محفوظة') && !app.includes('{this.state.error}'), 'M-065: رسالة عربية بلا نص خطأ إنجليزي');
}

// ── M-082: قفل تصدير CSV في OpeningStock (٣ أزرار) وتشخيص الإعدادات ──────
{
  const opening = read('src/pages/OpeningStock.tsx');
  ok(opening.includes('exportingCsvRef') && opening.includes('if (exportingCsvRef.current) return;'),
    'M-082: حارس دوسة مزدوجة فوري لتصدير CSV');
  eq((opening.match(/disabled=\{exportingCsv\}/g) || []).length, 3, 'M-082: أزرار CSV الثلاثة معطّلة أثناء التصدير');
  ok(!/onClick=\{\(\) => downloadText\(/.test(opening), 'M-082: مفيش زر CSV بيصدّر مباشرة بلا قفل');
  eq((opening.match(/onClick=\{\(\) => exportCsv\(/g) || []).length, 3, 'M-082: الأزرار الثلاثة عبر القفل');
  const settings = read('src/pages/Settings.tsx');
  ok(settings.includes('disabled={exportingDiagnostics}') && settings.includes('exportingDiagnosticsRef.current'),
    'M-082: زر التشخيص معطّل ومحروس أثناء التصدير');
  ok(settings.includes("'جاري التصدير' : 'تصدير التشخيص'"), 'M-082: حالة انتظار ظاهرة على زر التشخيص');
}

// ── M-084: عدد الفواتير في المساعد بأرقام عربية ──────────────────────────
const ai: any = await import('../../src/lib/aiEngine');
{
  const invoices = Array.from({ length: 12 }, (_, i) => ({
    id: 'inv' + i, number: 'INV-' + i, customerId: '', customerName: 'نقدي',
    date: '2026-02-01', items: [], subtotal: 100, discount: 0, total: 100,
    notes: '', createdAt: '', updatedAt: ''
  }));
  const r = ai.understandAndExecute('مبيعات كل الفترات كام؟', makeData({ invoices }));
  eq(r.intent, 'sales_summary', 'M-084: نية المبيعات');
  const count = (r.stats || []).find((s: any) => s.label === 'عدد الفواتير');
  eq(count?.value, '١٢', 'M-084: عدد الفواتير عربي مش لاتيني');
  ok(String(r.summary).includes('١٢ فاتورة'), 'M-084: ملخص المبيعات بعدد عربي: ' + r.summary);
  ok(!read('src/lib/aiEngine.ts').includes('String(invoices.length)'), 'M-084: مفيش عدد خام باقي');
}

// ── M-086: لا مصطلح تقني إنجليزي لمعرّف الجهاز ───────────────────────────
{
  const settings = read('src/pages/Settings.tsx');
  const app = read('src/App.tsx');
  ok(!settings.includes('Device ID') && !app.includes('Machine ID'), 'M-086: لا Device ID ولا Machine ID في الواجهة');
  ok(settings.includes('معرّف الجهاز') && app.includes('أرسل معرّف الجهاز للبائع'), 'M-086: التسمية العربية وحدها');
}

// ── M-089: رسائل المرتجعات بعملة العرض، لا «ج.م» مثبتة ──────────────────
{
  const cr = read('src/pages/CustomerReturns.tsx');
  const ctx = read('src/store/AppContext.tsx');
  ok(!cr.includes('ج.م') && !ctx.includes('ج.م'), 'M-089: لا عملة مثبتة في رسائل المرتجعات/المتجر');
  ok((cr.match(/getDisplayCurrency\(\)/g) || []).length >= 2, 'M-089: رسائل فك الربط/السقف بعملة العرض');
  ok((ctx.match(/getDisplayCurrency\(\)/g) || []).length >= 4, 'M-089: رسائل سقوف المرتجع بعملة العرض');
  const utils: any = await import('../../src/lib/utils');
  utils.setDisplayCurrency('ر.س');
  eq(utils.getDisplayCurrency(), 'ر.س', 'M-089: عملة العرض من الإعدادات');
  utils.setDisplayCurrency('ج.م');
}

// ── F-05: تحيات بكل صورها (٤٨ صورة) بلا كسر نية حسابية ───────────────────
{
  const greetings = [
    'وحشتنا', 'يا وحشتنا يا راجل', 'وحشتنا كتير', 'وحشتني',
    'طمنا عليك', 'طمني عليك', 'طمنونا عليكم',
    'الأخبار إيه؟', 'إيه الأخبار', 'أخبارك إيه', 'شو أخبارك', 'أخبار الدنيا إيه',
    'كل سنة وانت طيب', 'كل سنة وأنتم طيبين', 'كل عام وانت بخير', 'كل عام وأنتم بخير',
    'سنة سعيدة', 'عيد ميلاد سعيد', 'عيد مبارك', 'رمضان كريم', 'رمضان مبارك', 'جمعة مباركة',
    'تمام؟', 'كله تمام؟', 'أنت تمام؟',
    'فينك', 'فينك من زمان', 'من زمان ما شفناك', 'غايب ليه',
    'وعليكم السلام', 'صباح الخير عليكم', 'مساء الخير عليكم',
    'يا هلا', 'هلا والله', 'مرحباً بيك',
    'ألف مبروك', 'مبروك', 'بالتوفيق', 'كتر خيرك', 'تسلم إيدك', 'جزاك الله خير',
    'مع ألف سلامة', 'في أمان الله', 'أشوفك على خير', 'سلامات',
    'كيف الأحوال', 'صحتك عاملة إيه', 'وحشتنا😍'
  ];
  ok(greetings.length >= 37, 'F-05: عدد صور التحية المختبرة ' + greetings.length);
  for (const g of greetings) {
    const r = ai.understandAndExecute(g, makeData());
    ok(r.understood && r.intent === 'greeting' && r.title.length > 3, `F-05: تحية بلا رد: «${g}»`);
  }
  // تحية + سؤال حسابي: السؤال يرد، التحية ما تبلعوش
  eq(ai.understandAndExecute('صباح الخير، كام صافي الربح كل الفترات؟', makeData()).intent,
    'profit_summary', 'F-05: ربح بعد تحية');
  eq(ai.understandAndExecute('كل سنة وانت طيب، مبيعات كل الفترات كام؟', makeData()).intent,
    'sales_summary', 'F-05: مبيعات بعد تهنئة');
  eq(ai.understandAndExecute('وحشتنا، التحصيلات كل الفترات كام؟', makeData()).intent,
    'collections_summary', 'F-05: تحصيلات بعد وحشتنا');
  eq(ai.understandAndExecute('أخبار المبيعات إيه كل الفترات؟', makeData()).intent,
    'sales_summary', 'F-05: «أخبار المبيعات» سؤال حسابي مش تحية');
  eq(ai.understandAndExecute('تمام، مبيعات كل الفترات؟', makeData()).intent,
    'sales_summary', 'F-05: «تمام» قبل سؤال ما تبلعوش');
  eq(ai.matchIntent('طمنا عليك، أحمد عليه كام؟').intent, 'customer_debt', 'F-05: مديونية بعد طمنا عليك');
  // المجهول يفضل مجهولًا — التوسيع ما حوّلش الأوامر لتحيات
  eq(ai.understandAndExecute('احذف كل البيانات', makeData()).intent, 'unknown', 'F-05: أمر مجهول يفضل مجهولًا');
  eq(ai.understandAndExecute('تمام احذف كل البيانات من البرنامج دلوقتي', makeData()).intent,
    'unknown', 'F-05: «تمام» في أمر طويل ما تبقاش تحية');
}

// ── F-06: لا فقرة شرح طويلة في الشاشات الخمس — عناوين قصيرة ──────────────
{
  const files = ['src/pages/Profits.tsx', 'src/pages/Rewards.tsx',
    'src/pages/RepresentativeStatement.tsx', 'src/components/AIVoiceSettings.tsx',
    'src/pages/Representatives.tsx'];
  for (const f of files) {
    let inBlockComment = false;
    for (const [i, rawLine] of read(f).split('\n').entries()) {
      // تعليقات الكود مش واجهة — تُستبعد ولو امتدت أسطرًا
      let line = rawLine;
      if (inBlockComment) {
        const end = line.indexOf('*/');
        if (end === -1) continue;
        line = line.slice(end + 2);
        inBlockComment = false;
      }
      const blockStart = line.indexOf('/*');
      if (blockStart !== -1 && line.indexOf('*/', blockStart) === -1) {
        line = line.slice(0, blockStart);
        inBlockComment = true;
      } else {
        line = line.replace(/\/\*[\s\S]*?\*\//g, ' ');
      }
      const s = line.trim();
      if (s.startsWith('//') || s.startsWith('*')) continue;
      for (const m of line.matchAll(/[\u0600-\u06FF][\u0600-\u06FF\s،؛؟.!:()«»\-—/0-9٠-٩]*/g)) {
        ok(m[0].trim().length < 60, `F-06: نص طويل باقي في ${f}:${i + 1} (${m[0].trim().length} حرفًا): ${m[0].trim().slice(0, 80)}`);
      }
    }
  }
  ok(read('src/pages/Profits.tsx').includes('الربح غير معروف، مش صفر'), 'F-06: معنى التكلفة المجهولة باقي بعنوان قصير');
  ok(read('src/pages/Rewards.tsx').includes('الدعوات الوهمية أو المكررة لا تُحتسب'), 'F-06: شرط الدعوة باقي قصيرًا');
  ok(!read('src/components/AIVoiceSettings.tsx').includes('Hugging Face'), 'F-06/M-086: لا اسم تقني في إعدادات الصوت');
}

// ── M-088: متروك وموثّق — لا ادعاء إغلاق ─────────────────────────────────
{
  const dialogs = read('src/lib/dialogs.ts');
  ok(dialogs.includes('window.confirm'), 'M-088: appConfirm ما زال window.confirm (متروك، يحتاج تحويلًا غير متزامن شاملًا)');
}

console.log(`PASS E1000: بقايا B3–B5 — استرجاع خطأ، قفل تصدير CSV/تشخيص، عدد عربي، معرّف جهاز عربي، عملة عرض، تحيات موسّعة، فقرات قصيرة (${checks} فحصًا؛ M-088 متروك موثّق)`);
