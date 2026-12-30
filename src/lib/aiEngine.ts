import { activeReturns } from './returns';
/**
 * محرك الفهم الذكي — Agri Plus AI
 * =================================
 * محرك قواعد (Rules Engine) لفهم الأوامر والأسئلة بالعربية، بدون أي اتصال
 * إنترنت وبدون أي نموذج توليدي ضخم. مصمَّم خصيصاً لمفردات محلات المبيدات
 * الزراعية. الفلسفة: "الفهم قبل التنفيذ" — إذا لم يكن المحرك واثقاً، يطلب
 * توضيحاً بدل التخمين.
 */
import type { AppData } from '../db/storage';
import { computeProfit, profitValueLabel } from './profit';
import { totalExpenses, applyExpensesToProfit } from './expenses';
import { localDateString, formatQuantity, formatCurrency } from './utils';
import { normalizeSearchText } from './searchNormalize';
import { customerBalance, customerLedger, belongsToCustomer, isAmbiguousOrphan } from './statement';
import { repBalance } from './repBalance';
import { profitGateLocked, PROFIT_LOCKED_LABEL } from './profitGate';

// M-064: نفس تطبيع بحث الشاشات (همزات/ة/ى/أرقام عربية) — دالة واحدة
export function normalizeArabic(text: string): string {
  return normalizeSearchText(text);
}

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function similarity(a: string, b: string): number {
  const na = normalizeArabic(a), nb = normalizeArabic(b);
  if (!na || !nb) return 0;
  const dist = levenshtein(na, nb);
  return 1 - dist / Math.max(na.length, nb.length);
}

/**
 * المطابقة الدقيقة أولاً، وبعدها الجزئية. لو أكثر من واحد يطابق، بنرجّع
 * القائمة كلها للمستخدم يختار — مش أول واحد (E25).
 */
export function findMatches<T extends { name: string }>(query: string, list: T[], threshold = 0.55): { exact: T[]; partial: T[] } {
  const nq = normalizeArabic(query);
  if (!nq) return { exact: [], partial: [] };
  const exact = list.filter(item => normalizeArabic(item.name) === nq);
  if (exact.length > 0) return { exact, partial: [] };
  const partial = list.filter(item => {
    const nn = normalizeArabic(item.name);
    if (nn.includes(nq) || nq.includes(nn)) return true;
    return similarity(query, item.name) >= threshold;
  });
  return { exact: [], partial };
}

export function fuzzyFind<T extends { name: string }>(query: string, list: T[], threshold = 0.55): T | null {
  let best: T | null = null;
  let bestScore = threshold;
  const nq = normalizeArabic(query);
  for (const item of list) {
    const nn = normalizeArabic(item.name);
    if (nn.includes(nq) || nq.includes(nn)) return item;
    const score = similarity(query, item.name);
    if (score > bestScore) { bestScore = score; best = item; }
  }
  return best;
}

/** كلمة كاملة، مش جزء من كلمة: «شهر» ما تطابقش «شهرين» (E21) */
function hasWord(n: string, ...words: string[]): boolean {
  return words.some(w => {
    const nw = normalizeArabic(w);
    return new RegExp(`(^|[\\s،.؟!])${nw}($|[\\s،.؟!])`).test(n);
  });
}

const fmtDay = (d: Date) => localDateString(d);

/**
 * الفترة من السؤال. الفروع الصريحة للشهر/السنة السابقة قبل العامة،
 * لأن «الشهر اللي فات» كان بيدخل فرع «الشهر» فيرجّع الشهر الحالي (E21).
 */
function extractDateRange(text: string): { from: string; to: string; label: string } | null {
  const n = normalizeArabic(text);
  const today = new Date();
  const fmt = fmtDay;

  // كل الفترات: لازم المستخدم يقولها بنفسه، مش استنتاج (E23)
  if (hasWord(n, 'كل الفترات', 'الكل', 'اجمالي كلي', 'من الاول')) {
    return { from: '0000-01-01', to: '9999-12-31', label: 'كل الفترات' };
  }

  // الشهر اللي فات: شهر تقويمي كامل (من أول يوم لآخر يوم)
  if (hasWord(n, 'الشهر اللي فات', 'الشهر الماضي', 'الشهر السابق', 'شهر فات', 'شهر سابق')) {
    const from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const to = new Date(today.getFullYear(), today.getMonth(), 0);
    return { from: fmt(from), to: fmt(to), label: 'الشهر اللي فات' };
  }

  // السنة اللي فاتت: سنة تقويمية كاملة
  if (hasWord(n, 'السنه اللي فاتت', 'السنه الماضيه', 'السنه السابقه', 'العام الماضي', 'سنه فاتت')) {
    const y = today.getFullYear() - 1;
    return { from: `${y}-01-01`, to: `${y}-12-31`, label: 'السنة اللي فاتت' };
  }

  if (hasWord(n, 'اليوم', 'النهارده', 'النهاردة')) return { from: fmt(today), to: fmt(today), label: 'اليوم' };
  if (hasWord(n, 'امبارح', 'البارحه', 'الامس')) {
    const y = new Date(today); y.setDate(y.getDate() - 1);
    return { from: fmt(y), to: fmt(y), label: 'أمس' };
  }
  if (hasWord(n, 'الاسبوع', 'هالاسبوع', 'اسبوع')) {
    const from = new Date(today); from.setDate(from.getDate() - 7);
    return { from: fmt(from), to: fmt(today), label: 'آخر أسبوع' };
  }
  if (hasWord(n, 'الشهر', 'هالشهر', 'شهر')) {
    const from = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: fmt(from), to: fmt(today), label: 'هذا الشهر' };
  }
  if (hasWord(n, 'السنه', 'السنة', 'هالسنه', 'العام', 'سنه')) {
    const from = new Date(today.getFullYear(), 0, 1);
    return { from: fmt(from), to: fmt(today), label: 'هذه السنة' };
  }
  return null;
}

export type IntentType =
  | 'profit_summary' | 'customer_debt' | 'customers_with_debt' | 'sales_summary'
  | 'collections_summary' | 'low_stock' | 'top_customers' | 'product_stock' | 'greeting' | 'unknown';

interface IntentPattern { type: IntentType; keywords: string[][]; }

const INTENT_PATTERNS: IntentPattern[] = [
  { type: 'profit_summary', keywords: [['ربح', 'ارباح', 'صافي', 'مكسب', 'كسبنا', 'ربحنا'], []] },
  { type: 'customers_with_debt', keywords: [['عملاء', 'زباين'], ['مديونين', 'مديونيه', 'عليهم', 'متاخرين']] },
  { type: 'sales_summary', keywords: [['مبيعات', 'بيع', 'فواتير', 'بعنا', 'بيعنا'], []] },
  { type: 'collections_summary', keywords: [['تحصيلات', 'تحصيل', 'محصل', 'قبضنا', 'حصلنا'], []] },
  { type: 'low_stock', keywords: [['مخزون', 'اصناف', 'صنف'], ['قارب', 'ناقص', 'اوشك', 'قرب', 'خلص']] },
  { type: 'top_customers', keywords: [['اكثر', 'اكتر', 'افضل', 'اعلى'], ['عملاء', 'عميل']] },
  { type: 'product_stock', keywords: [['رصيد', 'مخزون', 'كميه', 'موجود'], ['صنف', 'منتج']] }
];

// B5/F-05: حدود كلمة — «الله» في التحية كانت بتطابق «له» فتتحول التحية لسؤال مديونية
const DEBT_INQUIRY_RE = /(^|\s)(عليه|عليها|له|مديون|رصيد|حساب|مستحق)(\s|$)|كام\s+(عليه|عليها|له)(\s|$)/;

export function matchIntent(text: string): { intent: IntentType; personQuery?: string } {
  const n = normalizeArabic(text);

  let best: IntentType = 'unknown';
  let bestHits = 0;
  for (const p of INTENT_PATTERNS) {
    let hits = 0;
    for (const group of p.keywords) {
      if (group.length === 0) continue;
      if (group.some(kw => n.includes(normalizeArabic(kw)))) hits++;
    }
    const requiredGroups = p.keywords.filter(g => g.length > 0).length;
    if (hits === requiredGroups && hits > bestHits) { bestHits = hits; best = p.type; }
  }
  if (best !== 'unknown') return { intent: best };

  if (DEBT_INQUIRY_RE.test(n)) {
    const personQuery = text.replace(/(عليه|عليها|له|مديون|رصيد|حساب|مستحق|كام|ايه|قد ايه|\?|؟)/g, ' ').trim();
    if (personQuery) return { intent: 'customer_debt', personQuery };
  }

  return { intent: 'unknown' };
}


/** رد التحية بصفة عامة — لا يتدخل أبداً لو السؤال فيه نية حسابية. */
export function greetingReply(rawText: string): string | null {
  // F-05: علامات الترقيم والإيموجي ما تكسرش حدود الكلمة («وحشتنا😍»)
  const n = normalizeArabic(rawText).replace(/[؟?!.,،؛:«»"']/g, ' ')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return null;
  const words = n.split(' ');
  // F-05: التحية في أي مكان من الجملة («يا وحشتنا يا راجل»)، بحدود كلمة
  // كاملة فما تلقطش جزء كلمة. النية الحسابية بتتفحص قبل التحية أصلاً في
  // understandAndExecute، فتوسيع التحية ما بيبلعش سؤال حسابي.
  const has = (...phrases: string[]) => phrases.some(ph => {
    const np = normalizeArabic(ph);
    return (' ' + n + ' ').includes(' ' + np + ' ');
  });
  if (has('السلام عليكم ورحمه الله وبركاته','السلام عليكم','سلام عليكم','السلام عليك','وعليكم السلام'))
    return 'وعليكم السلام ورحمة الله وبركاته، أهلاً بيك. اسألني عن أرباحك أو مبيعاتك أو مخزونك.';
  if (has('صباح الخير','صباح النور','صباح الفل','صباح الورد','صباحك','صباحو','نهارك ابيض','نهارك سعيد'))
    return 'صباح النور، أهلاً بيك. تحب تعرف إيه عن المحل النهاردة؟';
  if (has('مساء الخير','مساء النور','مساء الفل','مساء الورد','مساءك','مساءو','ليلتك سعيده','ليله سعيده'))
    return 'مساء النور، أهلاً بيك. تحب تعرف إيه عن المحل النهاردة؟';
  if (has('رمضان كريم','رمضان مبارك','مبارك عليك الشهر','تقبل الله'))
    return 'الله أكرم، رمضان مبارك عليك. اسألني عن أي حاجة في بيانات المحل.';
  if (has('كل سنه وانت طيب','كل سنه وانتو طيبين','كل سنه وانتم طيبين','كل عام وانت بخير','كل عام وانتم بخير','سنه سعيده','عيد ميلاد سعيد','عيد سعيد','عيد مبارك','جمعه مباركه'))
    return 'وانت طيب وبخير، تسلم. اسألني عن أي حاجة في بيانات المحل.';
  if (has('الف مبروك','مبروك','بالتوفيق','ربنا يوفقك'))
    return 'الله يبارك فيك، تسلم. اسألني عن أي حاجة في بيانات المحل.';
  if (has('وحشتنا','وحشتني','وحشتوني','فينك','من زمان ما شفناك','غايب ليه'))
    return 'وانت كمان وحشتنا، الحمد لله تمام. اسألني عن أي حاجة في بيانات المحل.';
  if (has('طمنا عليك','طمني عليك','طمنونا عليكم','الاخبار ايه','ايه الاخبار','اخبارك ايه','اخبارك','شو اخبارك','اخبار الدنيا',
          'عامل ايه','عامله ايه','عاملين ايه','ازيك','ازيكم','ازي الحال','كيف حالك','كيف الحال','كيف الاحوال','كيفك','شلونك',
          'انت بخير','صحتك عامله ايه','يومك عامل ايه'))
    return 'الحمد لله تمام، شكراً لسؤالك. اسألني عن أي حاجة في بيانات المحل.';
  if (words.length <= 3 && has('تمام','انت تمام','كله تمام','تمام التمام'))
    return 'تمام الحمد لله. تحب تعرف إيه عن المحل؟';
  if (has('اهلا وسهلا','اهلا بيك','اهلا','مرحبا بيك','مرحبا','يا مرحبا','يا هلا','هلا والله','هلا','هاي','هالو','hello','hi','hey','تحياتي','يومك سعيد','نورت','منور'))
    return 'أهلاً بيك. اسألني عن أرباحك أو مبيعاتك أو مخزونك.';
  if (has('شكرا جزيلا','الف شكر','شكرا ليك','شكرا','متشكر','مشكور','تسلم ايدك','تسلم','يسلمو','كتر خيرك','جزاك الله خيرا','جزاك الله خير','بارك الله فيك','ربنا يخليك','الله يخليك'))
    return 'العفو، في خدمتك دايماً.';
  if (has('مع الف سلامه','مع السلامه','في امان الله','اشوفك على خير','نتقابل على خير','الى اللقاء','سلامات','باي باي','باي','تصبح على خير'))
    return 'مع السلامة، يومك سعيد.';
  if (words.length <= 3 && has('سلام','تحيه','صباح','مساء'))
    return 'أهلاً بيك. اسألني عن أي حاجة في بيانات المحل.';
  return null;
}

export interface AIResult {
  understood: boolean;
  intent: IntentType;
  title: string;
  needsClarification?: string;
  summary?: string;
  stats?: { label: string; value: string; tone?: 'good' | 'bad' | 'neutral' }[];
  table?: { headers: string[]; rows: (string | number)[][] };
}

function money(n: number) {
  // M-089: عملة الإعدادات، مش «جنيه» ثابتة
  return formatCurrency(n);
}

/**
 * B5/U-034: اسم العرض من سجل العميل الحالي، واليتيم بالاسم يلتحق بعميله
 * الوحيد المطابق (نفس belongsToCustomer بتاعة الكشف) — لا صف منفصل بلقطة
 * قديمة. الغامض (اسم مشترك) يفضل منفصلًا وموسومًا، لا يُنسب تخمينًا.
 */
function invoiceCustomerDisplay(inv: any, data: AppData): { key: string; name: string } {
  const direct = (data.customers || []).find((c: any) => c.id === inv.customerId);
  if (direct) return { key: direct.id, name: direct.name };
  const unique = (data.customers || []).filter((c: any) => belongsToCustomer(inv, c as any, data));
  if (unique.length === 1) return { key: unique[0].id, name: unique[0].name };
  const snapshot = String(inv.customerName || 'نقدي');
  return {
    key: 'orphan:' + String(inv.customerId || snapshot),
    name: isAmbiguousOrphan(inv, data) ? `${snapshot} (اسم مشترك — غير مربوط)` : snapshot
  };
}

export function understandAndExecute(rawText: string, data: AppData): AIResult {
  const text = rawText.trim();
  if (!text) {
    return { understood: false, intent: 'unknown', title: 'لم أسمع شيئاً', needsClarification: 'أعد المحاولة من فضلك.' };
  }

  const { intent, personQuery } = matchIntent(text);
  if (intent === 'unknown') {
    const greet = greetingReply(text);
    if (greet) return { understood: true, intent: 'greeting', title: greet };
  }
  const dateRange = extractDateRange(text);

  // أي سؤال عن فترة لازم يكون فيها فترة مفهومة — ممنوع نرد بإجمالي كل
  // التاريخ كأنه إجابة (E23). «كل الفترات» تتقال صراحةً.
  const PERIOD_INTENTS: IntentType[] = ['profit_summary', 'sales_summary', 'collections_summary'];
  if (PERIOD_INTENTS.includes(intent) && !dateRange) {
    return {
      understood: false, intent,
      title: 'أي فترة؟',
      needsClarification: 'محتاج أعرف الفترة قبل ما أجاوب: اليوم، أمس، آخر أسبوع، هذا الشهر، الشهر اللي فات، هذه السنة، أو «كل الفترات».'
    };
  }

  switch (intent) {
    case 'profit_summary': {
      // M-002: المساعد ما يكسرش كلمة سر الأرباح — نفس بوابة صفحة الأرباح
      // والتقارير، وبلا أي رقم ربح/تكلفة في الرد المقفول.
      if (profitGateLocked((data as any).settings)) {
        return {
          understood: true, intent,
          title: 'الأرباح مقفولة',
          summary: `${PROFIT_LOCKED_LABEL} — افتح صفحة الأرباح بكلمة المرور الأول، وبعدها اسألني.`,
          stats: [{ label: 'صافي الربح', value: PROFIT_LOCKED_LABEL, tone: 'neutral' as const }]
        };
      }
      const invoices = dateRange ? data.invoices.filter(i => i.date >= dateRange.from && i.date <= dateRange.to) : data.invoices;
      const returns = dateRange ? activeReturns(data.returns).filter(r => r.date >= dateRange.from && r.date <= dateRange.to) : activeReturns(data.returns);
      // نفس دالة صفحة الأرباح بالضبط — رقم واحد للمحل في كل مكان
      const expensesTotal = totalExpenses((data as any).expenses,
        dateRange?.from, dateRange?.to);
      const profit = applyExpensesToProfit(computeProfit(invoices, returns, data.products), expensesTotal);
      const { sales, cost, returnsTotal, returnsCost, netProfit } = profit;
      const unknownItems = profit.unknownItems;
      const costKnown = profit.known;
      return {
        understood: true, intent,
        title: `صافي الربح — ${dateRange?.label || 'كل الفترات'}`,
        summary: costKnown
          ? `صافي الربح ${dateRange?.label || 'الإجمالي'} هو ${profitValueLabel(profit, money)}، من ${formatQuantity(invoices.length)} فاتورة.`
          : `صافي الربح غير معروف: فيه ${formatQuantity(unknownItems)} بند بدون تكلفة مسجَّلة من ${formatQuantity(invoices.length)} فاتورة — `
            + (profit.hasKnownPart
              ? `المعروف ${money(profit.knownProfit)}، وناقص ${formatQuantity(profit.unknownQty)} وحدة بتكلفة غير معروفة. سجّل تكلفتها الأول.`
              : `ناقص ${formatQuantity(profit.unknownQty)} وحدة بتكلفة غير معروفة. سجّل تكلفتها الأول.`),
        stats: [
          { label: 'المبيعات', value: money(sales) },
          { label: 'التكلفة', value: cost > 0 ? `${money(cost)} (المعروف)` : 'غير معروف' },
          { label: 'المرتجعات', value: money(returnsTotal), tone: 'bad' },
          { label: 'المصروفات', value: money(expensesTotal), tone: 'bad' },
          { label: 'صافي الربح', value: profitValueLabel(profit, money), tone: costKnown ? (netProfit >= 0 ? 'good' : 'bad') : 'neutral' }
        ]
      };
    }

    case 'sales_summary': {
      const invoices = dateRange ? data.invoices.filter(i => i.date >= dateRange.from && i.date <= dateRange.to) : data.invoices;
      const total = invoices.reduce((s, i) => s + i.total, 0);
      return {
        understood: true, intent,
        title: `المبيعات — ${dateRange?.label || 'كل الفترات'}`,
        summary: `إجمالي المبيعات ${dateRange?.label || ''} هو ${money(total)} من ${formatQuantity(invoices.length)} فاتورة.`,
        stats: [
          { label: 'عدد الفواتير', value: formatQuantity(invoices.length) },
          { label: 'إجمالي المبيعات', value: money(total), tone: 'good' }
        ],
        table: {
          headers: ['رقم الفاتورة', 'العميل', 'التاريخ', 'المبلغ'],
          rows: invoices.slice(-15).reverse().map(i => [i.number, invoiceCustomerDisplay(i, data).name, i.date, money(i.total)])
        }
      };
    }

    case 'collections_summary': {
      const cols = dateRange ? data.collections.filter(c => c.date >= dateRange.from && c.date <= dateRange.to) : data.collections;
      const total = cols.reduce((s, c) => s + c.amount, 0);
      return {
        understood: true, intent,
        title: `التحصيلات — ${dateRange?.label || 'كل الفترات'}`,
        summary: `إجمالي ما تم تحصيله ${dateRange?.label || ''} هو ${money(total)}.`,
        stats: [{ label: 'إجمالي التحصيلات', value: money(total), tone: 'good' }]
      };
    }

    case 'customers_with_debt': {
      // R10: المعادلة المكررة هنا كانت بتنسى `cashRefundOutstanding` ⇒ القايمة
      // تقول 1000 والكشف 1200 لنفس العميل في نفس اللحظة. مصدر واحد: customerBalance.
      const rows = data.customers.map(c => {
        const balance = customerBalance(c.id, data);
        return { name: c.name, phone: c.phone, balance };
      }).filter(c => c.balance > 0).sort((a, b) => b.balance - a.balance);

      if (rows.length === 0) {
        return { understood: true, intent, title: 'العملاء المديونون', summary: 'لا يوجد أي عميل عليه مديونية حالياً — ممتاز!' };
      }
      const totalDebt = rows.reduce((s, r) => s + r.balance, 0);
      return {
        understood: true, intent,
        title: 'العملاء المديونون',
        summary: `يوجد ${formatQuantity(rows.length)} عميلاً عليهم مديونية، بإجمالي ${money(totalDebt)}.`,
        stats: [
          { label: 'عدد العملاء المديونين', value: formatQuantity(rows.length) },
          { label: 'إجمالي المديونيات', value: money(totalDebt), tone: 'bad' }
        ],
        table: { headers: ['العميل', 'الهاتف', 'المديونية'], rows: rows.map(r => [r.name, r.phone || '—', money(r.balance)]) }
      };
    }

    case 'customer_debt': {
      const query = personQuery || text;
      const cMatch = findMatches(query, data.customers);
      const rMatch = findMatches(query, data.representatives);
      const cList = cMatch.exact.length ? cMatch.exact : cMatch.partial;
      const rList = rMatch.exact.length ? rMatch.exact : rMatch.partial;
      const names = (list: any[]) => list.slice(0, 6).map(x => x.name).join('، ');

      // أكثر من واحد يطابق: نسأل المستخدم يختار، ما نعرضش رصيد أول واحد (E25)
      if (cList.length > 1) {
        return { understood: false, intent, title: 'أي عميل؟',
          needsClarification: `في ${formatQuantity(cList.length)} عملاء يطابقوا «${query}»: ${names(cList)}. اكتب الاسم بالكامل.` };
      }
      if (cList.length === 0 && rList.length > 1) {
        return { understood: false, intent, title: 'أي مندوب؟',
          needsClarification: `في ${formatQuantity(rList.length)} مندوبين يطابقوا «${query}»: ${names(rList)}. اكتب الاسم بالكامل.` };
      }
      const customer = cList[0] || null;
      const rep = rList[0] || null;
      if (customer && rep && !cMatch.exact.length && !rMatch.exact.length) {
        return { understood: false, intent, title: 'مين تقصد؟',
          needsClarification: `«${query}» يطابق العميل ${customer.name} والمندوب ${rep.name}. أي واحد؟` };
      }

      if (!customer && !rep) {
        return { understood: false, intent, title: 'لم أتعرّف على الاسم', needsClarification: 'من فضلك اذكر اسم العميل أو المندوب بوضوح أكبر.' };
      }

      if (customer) {
        // AGP-084 (r52): الإحصاءات كانت «مشتريات» و«مدفوع» بس، فعميل رصيده ١٠٠٠
        // (افتتاحي/مرتجعات/استرداد) بيطلع «مشتريات ٠ ومدفوع ٠ ورصيد ١٠٠٠» — أرقام
        // ما بتجمعش. بقى كل بند من صفوف الكشف نفسه، والرصيد = مجموعهم.
        const led = customerLedger(customer, data);
        const stats: any[] = [
          { label: 'رصيد افتتاحي', value: money(led.opening) },
          { label: 'فواتير البيع', value: money(led.invoices) },
          { label: 'خصومات', value: money(led.discounts) },
          { label: 'مرتجعات', value: money(led.returns) },
          { label: 'مسترد نقدي', value: money(led.refunds) },
          // AGP-084 (P-032 / U-034): «كاش مرتجع ملغي مستحق» كان بندًا في الرصيد
          // وغير معروض في الإحصاءات ⇒ فاتورة ١٠٠ + مرتجع ١٠٠ بمسترد أُلغي
          // (العميل ما خدش الكاش) كان البنود تجمع ١٠٠ والرصيد المعروض ٢٠٠.
          ...(Math.abs(Number(led.cancelOutstanding) || 0) > 0.005
            ? [{ label: 'كاش مرتجع ملغي مستحق (اتلغى ومااتردش)', value: money(led.cancelOutstanding) }]
            : []),
          { label: 'المدفوع (تحصيلات)', value: money(led.collections + led.legacyPaid) },
          // 1.7.51: التسوية بند مستقل — مش تحصيل، وبدونها البنود ما تجمعش على الرصيد
          ...(Math.abs(Number((led as any).settlements) || 0) > 0.005
            ? [{ label: 'تسويات (خصم من المديونية)', value: money((led as any).settlements) }]
            : []),
          { label: 'الرصيد الحالي', value: money(led.balance), tone: led.balance > 0 ? 'bad' : 'good' }
        ];
        const nonZero = stats;
        return {
          understood: true, intent,
          title: `كشف حساب مبسّط — العميل ${customer.name}`,
          summary: led.balance > 0
            ? `العميل ${customer.name} عليه مديونية قدرها ${money(led.balance)}.`
            : (led.balance < 0 ? `العميل ${customer.name} له رصيد ${money(Math.abs(led.balance))}.` : `لا توجد مديونية على العميل ${customer.name}.`),
          stats: nonZero
        };
      }

      const repFound = rep!;
      // R20 (كسر ١ — سطح المساعد): كان بيحسب بنفسه ويقول «لا يوجد مستحق للمندوب»
      // على استلام تكلفته غير معروفة (٠٫٠٠) ⇒ نفس الحكم الغلط بصيغة أهدى، من غير
      // ما يقرأ `overpaidGap` ولا يعرف إن فيه تكلفة مجهولة. بقى على `repBalance`.
      const repBal = repBalance(data, repFound.id);
      const received = repBal.receivedValue;
      const paid = repBal.paid;
      const balance = repBal.balance;
      // R21c: الشرط كان بيتكرر مرتين في نفس الرد (مرة في الجملة ومرة في اللاحقة)
      return {
        understood: true, intent,
        title: `كشف حساب مبسّط — المندوب ${repFound.name}`,
        // R38b (قاعدة المالك بالنص): المندوب هو مندوب شركة المبيدات اللي المحل
        // بيشتري منها. موجب = **المستحق للمندوب على المحل** (المحل استلم بضاعة
        // أكتر مما سدّد)، سالب = المستحق للمحل على المندوب (سدّد أكتر مما استلم).
        summary: !repBal.balanceKnown
          ? `الرصيد مش محسوب: فيه قيمة غير معروفة (أول مدة ${formatQuantity((repBal as any).openingUnknownQty || 0)} وحدة، استلامات ${formatQuantity(repBal.unknownCostQty)} وحدة، مرتجعات ${formatQuantity(repBal.returnsUnknownQty)} وحدة) — المعروف ${money(balance)}. محتاج تحدد التكلفة الأول.`
          // R38b (تصحيح المالك ٨:٤٧ م): المندوب دائن للمحل — الموجب = المحل استلم
          // بضاعة أكتر مما دفع ⇒ المستحق للمندوب على المحل، والسالب = المحل دفع
          // أكتر مما استلم ⇒ المستحق للمحل على المندوب. نفس صياغة الكشف بالحرف.
          : balance > 0 ? `المستحق للمندوب ${repFound.name} على المحل: ${money(balance)} (بضاعة استلمها المحل ولم تُسدَّد).`
          : balance < 0 ? `المستحق للمحل على المندوب ${repFound.name}: ${money(Math.abs(balance))} (دفع أكتر مما استلم).`
          : `لا يوجد مستحق للمحل ولا للمندوب ${repFound.name} — مسدَّد بالكامل.`,
        stats: [
          ...(Math.abs(Number((repBal as any).openingBalance) || 0) > 0.005
            ? [{ label: 'رصيد افتتاحي', value: money(Number((repBal as any).openingBalance)) }] : []),
          // F-09: أول مدة تحت المندوب بند ظاهر لوحده — من غيره الأرقام ما تجمعش (درس AGP-084)
          ...(Math.abs(Number((repBal as any).openingValue) || 0) > 0.005 || Number((repBal as any).openingUnknownQty) > 0
            ? [{ label: 'بضاعة أول المدة تحت المندوب (دين على المحل)', value: Number((repBal as any).openingUnknownQty) > 0 ? `${money(Number((repBal as any).openingValue) || 0)} (المعروف) — ناقص ${formatQuantity(Number((repBal as any).openingUnknownQty))} وحدة بتكلفة غير معروفة` : money(Number((repBal as any).openingValue) || 0) }]
            : []),
          { label: 'إجمالي البضاعة المستلمة', value: repBal.unknownCostQty > 0 ? `${money(received)} (المعروف) — ناقص ${formatQuantity(repBal.unknownCostQty)} وحدة بتكلفة غير معروفة` : money(received) },
          { label: 'إجمالي المدفوع له نقدًا', value: money((repBal as any).cashPaid ?? paid) },
          ...(Math.abs(Number((repBal as any).bonusTotal) || 0) > 0.005
            ? [{ label: 'مكافآت مندوب (غير نقدية)', value: money(Number((repBal as any).bonusTotal)) }] : []),
          ...(Math.abs(Number((repBal as any).discountTotal) || 0) > 0.005
            ? [{ label: 'خصم مندوب (غير نقدي)', value: money(Number((repBal as any).discountTotal)) }] : []),
          // AGP-084: بند المرتجعات كان غايب ⇒ مستلم ١٠٠٠ ومدفوع ٣٠٠ ورصيد ٥٠٠
          // (مرتجع ٢٠٠ مخفي) والأرقام ما بتجمعش. بقى البند ظاهر.
          ...(Math.abs(Number((repBal as any).returnedValue) || 0) > 0.005
            ? [{ label: 'مرتجعات البضاعة', value: money(Number((repBal as any).returnedValue)) }]
            : []),
          ...(Math.abs(Number((repBal as any).overpaid) || 0) > 0.005
            ? [{ label: 'دفعات زيادة', value: money(Number((repBal as any).overpaid)) }]
            : []),
          { label: 'الرصيد الحالي', value: repBal.balanceKnown ? money(balance) : `${money(balance)} (ناقص)`, tone: repBal.balanceKnown && balance > 0 ? 'bad' : 'good' }
        ]
      };
    }

    case 'low_stock': {
      const rows = data.products.filter(p => p.currentStock <= p.minStock).sort((a, b) => a.currentStock - b.currentStock);
      if (rows.length === 0) {
        return { understood: true, intent, title: 'حالة المخزون', summary: 'كل الأصناف فوق الحد الأدنى — لا يوجد نقص حالياً.' };
      }
      return {
        understood: true, intent,
        title: 'أصناف قاربت على النفاد',
        summary: `يوجد ${formatQuantity(rows.length)} صنفاً وصل أو اقترب من الحد الأدنى للمخزون.`,
        stats: [{ label: 'عدد الأصناف الناقصة', value: formatQuantity(rows.length), tone: 'bad' }],
        table: { headers: ['الصنف', 'الرصيد الحالي', 'الحد الأدنى'], rows: rows.map(p => [p.name, formatQuantity(p.currentStock), formatQuantity(p.minStock)]) }
      };
    }

    case 'product_stock': {
      const pMatch = findMatches(text, data.products);
      const pList = pMatch.exact.length ? pMatch.exact : pMatch.partial;
      if (pList.length > 1) {
        return { understood: false, intent, title: 'أي صنف؟',
          needsClarification: `في ${formatQuantity(pList.length)} أصناف تطابق «${text}»: ${pList.slice(0, 6).map(p => p.name).join('، ')}. اكتب اسم الصنف بالكامل.` };
      }
      const product = pList[0] || null;
      if (!product) {
        return { understood: false, intent, title: 'لم أتعرّف على اسم الصنف', needsClarification: 'من فضلك اذكر اسم الصنف بوضوح أكبر.' };
      }
      return {
        understood: true, intent,
        title: `رصيد المخزون — ${product.name}`,
        summary: `الرصيد الحالي لصنف ${product.name} هو ${formatQuantity(product.currentStock)} وحدة.`,
        stats: [
          { label: 'الرصيد الحالي', value: formatQuantity(product.currentStock), tone: product.currentStock <= product.minStock ? 'bad' : 'good' },
          { label: 'الحد الأدنى', value: formatQuantity(product.minStock) },
          { label: 'سعر البيع', value: money(product.salePrice) }
        ]
      };
    }

    case 'top_customers': {
      // B5/U-034: اليتيم بالاسم كان صفًا منفصلًا بلقطته، والمرتجعات بره
      // الرقم فلا يجمع. دلوقتي: التحاق بالعميل الوحيد المطابق، ومشتريات
      // ومرتجعات وصافٍ ظاهرون يجمعون على بعضهم.
      const map: Record<string, { name: string; gross: number; returns: number; total: number }> = {};
      const bucket = (rec: any) => {
        const d = invoiceCustomerDisplay(rec, data);
        if (!map[d.key]) map[d.key] = { name: d.name, gross: 0, returns: 0, total: 0 };
        return map[d.key];
      };
      for (const inv of data.invoices) {
        const b = bucket(inv);
        b.gross += Number(inv.total) || 0;
      }
      for (const ret of activeReturns(data.returns)) {
        const b = bucket(ret);
        b.returns += Number(ret.total) || 0;
      }
      for (const b of Object.values(map)) b.total = Math.round((b.gross - b.returns) * 100) / 100;
      const rows = Object.values(map).filter(r => r.gross > 0).sort((a, b) => b.total - a.total).slice(0, 10);
      return {
        understood: true, intent,
        title: 'أكثر العملاء شراءً',
        summary: rows.length ? `العميل الأول هو ${rows[0].name} بصافي مشتريات ${money(rows[0].total)} (مشتريات ${money(rows[0].gross)} − مرتجعات ${money(rows[0].returns)}).` : 'لا توجد بيانات كافية بعد.',
        table: {
          headers: ['الترتيب', 'العميل', 'مشتريات', 'مرتجعات', 'صافي المشتريات'],
          rows: rows.map((r, i) => [i + 1, r.name, money(r.gross), money(r.returns), money(r.total)])
        }
      };
    }

    default:
      return {
        understood: false, intent: 'unknown',
        title: 'لم أفهم الطلب بدقة',
        needsClarification: 'جرّب صياغة أوضح، مثل: "كام صافي الربح الشهر ده؟" أو "مين العملاء اللي عليهم فلوس؟" أو "كام رصيد صنف كذا؟"'
      };
  }
}
