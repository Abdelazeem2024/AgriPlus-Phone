/**
 * بضاعة أول المدة — المنطق كله في مكان واحد
 * ==========================================
 * المشكلة التي يحلها هذا الملف: محل بيفتح البرنامج وعنده بضاعة على الرف من
 * غير فاتورة شراء. البضاعة دي مالهاش تكلفة مسجَّلة، فالبيع منها بيطلع ربحه
 * «غير معروف» (وده صح، أحسن من رقم غلط) — بس مش تجربة كويسة لأول أسبوعين.
 *
 * المستند هنا مش فاتورة شراء ولا بيتسجّل كاستلام (مفيش عدّ مزدوج)، لكن
 * قرار المالك ١٨ ديسمبر ٢٠٢٦ (F-09): السطر المسجَّل تحت مندوب شركة هو
 * بضاعة المحل خدها من الشركة ولسه ما سدّدهاش ⇒ قيمته **دين على المحل
 * للمندوب/الشركة** في رصيد المندوب وكشفه (repBalance)، والدفعات تقلّله.
 * السطر بلا مندوب ما يعملش دين لحد. وظيفته التانية إنه يدخل الكمية كطبقة
 * تكلفة زي أي استلام، فمحرك التكلفة بيتعامل معاها زي البضاعة المشتراة.
 *
 * قاعدة التكلفة غير المعروفة: الكمية تتحسب، القيمة تُستبعد من تقييم المخزون
 * ومن الربح المعروف، والسطر يتسمّى في المستند والحركة والسجل والملخص. الصفر
 * مش بديل عن «غير معروف» في أي مكان.
 */
import type {
  Invoice, InventoryLayer, OpeningStockDoc, OpeningStockLine, OpeningStockTakeRow,
  Product, StockMovement, StockReceipt
} from '../types';
import { dateInRange, dateRangeMessage } from './limits';

/* ------------------------------------------------------------------ */
/* أرقام وأرقام عربية                                                  */
/* ------------------------------------------------------------------ */

const AR_INDIC = /[\u0660-\u0669]/g;
const EXT_AR_INDIC = /[\u06F0-\u06F9]/g;

/**
 * تحويل الأرقام الهندية (٠١٢٣) والفارسية (۰۱۲۳) إلى أرقام عادية، وفواصل
 * الأرقام العربية (٫ العشرية و٬ الآلاف) إلى نظائرها. لازم ده يحصل قبل أي
 * محاولة قراءة رقم، وإلا «١٢٣» تبقى نص مش رقم.
 */
/**
 * AGP-113 (r53): قراءة رقم مكتوب بالعربي أو بالإنجليزي.
 * الشاشة كانت بتشيل الفاصلة: «1,5» ⇒ ١٥ (عشرة أضعاف الكمية، والرصيد يتضخّم).
 * الفاصلة هنا **عشرية** زي المعتاد في مصر، وبتتحوّل نقطة. فاصلة الآلاف
 * (١٬٠٠٠ أو 1,000) بتتشال بس لو مفيش كسر بعدها.
 */
export function parseDecimalInput(input: unknown): number {
  // ٬ فاصل آلاف عربي صريح و٫ عشرية صريحة — لا لبس فيهما.
  const explicit = String(input == null ? '' : input).replace(/\u066C/g, '').replace(/\u066B/g, '.');
  const raw = toAsciiDigits(explicit).trim();
  if (!raw) return NaN;
  let t = raw.replace(/\s/g, '');
  // B4/U-065: «1,234»/«1.234» يدويًا ملتبسة (1234 أم 1.234) — NaN يوقف الحفظ
  // ويسأل، لا قراءة صامتة ×1000. مجموعتا آلاف أو أكثر بلا لبس.
  if (/^-?\d{1,3}[,.]\d{3}$/.test(t)) return NaN;
  if (/^\d{1,3}(,\d{3}){2,}(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else if (t.includes(',') && !t.includes('.')) t = t.replace(/,/g, '.');
  else t = t.replace(/,/g, '');
  return Number(t);
}

/** هل النص رقم ملتبس الفاصل؟ للتنبيه في الشاشات اليدوية */
export function isAmbiguousDecimalInput(input: unknown): boolean {
  if (/[\u066B\u066C]/.test(String(input == null ? '' : input))) return false;
  return /^-?\d{1,3}[,.]\d{3}$/.test(toAsciiDigits(input).trim().replace(/\s/g, ''));
}

export function toAsciiDigits(input: unknown): string {
  return String(input == null ? '' : input)
    .replace(AR_INDIC, c => String(c.charCodeAt(0) - 0x0660))
    .replace(EXT_AR_INDIC, c => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, '.')
    .replace(/\u066C/g, ',')
    .replace(/[\u200e\u200f\u061c]/g, '');
}

const UNKNOWN_WORDS = new Set([
  'غير معروف', 'غير معروفة', 'غيرمعروف', 'مش معروف', 'مش معروفة',
  'مجهول', 'مجهولة', 'unknown', 'n/a', 'na', '?', '—', '-'
]);

export type CostParse =
  | { kind: 'known'; value: number }
  | { kind: 'unknown' }
  | { kind: 'ambiguous'; raw: string; candidates: number[] }
  | { kind: 'error'; message: string };

/**
 * قراءة خلية التكلفة. الأنواع الممكنة:
 *  - رقم صريح (بالعربي أو الهندي أو بفواصل) → معروف
 *  - كلمة «غير معروف» أو ما يشبهها → غير معروف
 *  - رقم ملتبس (1.234 أو 1,234) → نرجّع الاحتمالين ونسأل المستخدم
 *  - نص مش رقم → خطأ بالرسالة
 * الخلية الفاضية مش «غير معروف» بصامت: بنرفضها وبنقول للمستخدم يوسّم السطر.
 */
export function parseOpeningCost(raw: unknown): CostParse {
  const text = toAsciiDigits(raw).replace(/\u00a0/g, ' ').trim();
  if (text === '') {
    return { kind: 'error', message: 'التكلفة فاضية: اكتب رقم، أو وسّم السطر «غير معروف»' };
  }
  if (UNKNOWN_WORDS.has(text.toLowerCase())) return { kind: 'unknown' };
  // أي حروف عربية باقية معناها إن الخلية نص مش رقم
  if (/[\u0600-\u06FF]/.test(text)) {
    return { kind: 'error', message: `«${String(raw).trim()}» مش رقم` };
  }
  const negative = text.startsWith('-');
  const body = negative ? text.slice(1).trim() : text;
  if (body === '') return { kind: 'error', message: `«${String(raw).trim()}» مش رقم` };

  const parsed = parseNumericToken(body, String(raw).trim());
  if (parsed.kind === 'known') {
    if (negative) return { kind: 'error', message: 'التكلفة لا تكون سالبة' };
    if (!(parsed.value >= 0)) return { kind: 'error', message: `«${String(raw).trim()}» مش رقم` };
  }
  return parsed;
}

/** يقرأ رمزاً رقمياً بعد توحيد الأرقام — ويسمّي الالتباس بدل ما يخمّنه */
function parseNumericToken(tok: string, original: string): CostParse {
  const hasComma = tok.includes(',');
  const hasDot = tok.includes('.');

  if (hasComma && hasDot) {
    // الفاصل الأخير هو العلامة العشرية، واللي قبله فاصل آلاف
    const lastComma = tok.lastIndexOf(',');
    const lastDot = tok.lastIndexOf('.');
    const normalized = lastComma > lastDot
      ? tok.replace(/\./g, '').replace(',', '.')
      : tok.replace(/,/g, '');
    return knownOrError(normalized, original);
  }
  if (hasComma) {
    // مجموعتين آلاف أو أكتر: مفيش لبس (1,234,567)
    if (/^\d{1,3}(,\d{3}){2,}$/.test(tok)) return { kind: 'known', value: Number(tok.replace(/,/g, '')) };
    if (/^\d+,\d{1,2}$/.test(tok)) return { kind: 'known', value: Number(tok.replace(',', '.')) };
    // مجموعة واحدة بثلاث أرقام: 1,234 ممكن 1234 وممكن 1.234 — نسأل
    if (/^\d{1,3},\d{3}$/.test(tok)) {
      return {
        kind: 'ambiguous', raw: original,
        candidates: [Number(tok.replace(',', '')), Number(tok.replace(',', '.'))]
      };
    }
    return { kind: 'error', message: `«${original}» مش رقم` };
  }
  if (hasDot) {
    if (/^\d{1,3}(\.\d{3}){2,}$/.test(tok)) return { kind: 'known', value: Number(tok.replace(/\./g, '')) };
    // 1.234 و12.500: ممكن تكون آلاف أو كسر — نسأل
    if (/^\d{1,3}(\.\d{3})$/.test(tok)) {
      return {
        kind: 'ambiguous', raw: original,
        candidates: [Number(tok.replace(/\./g, '')), Number(tok)]
      };
    }
    return knownOrError(tok, original);
  }
  return knownOrError(tok, original);
}

function knownOrError(normalized: string, original: string): CostParse {
  if (!/^\d*\.?\d+$/.test(normalized) && !/^\d+\.$/.test(normalized)) {
    return { kind: 'error', message: `«${original}» مش رقم` };
  }
  const v = Number(normalized);
  if (!Number.isFinite(v)) return { kind: 'error', message: `«${original}» مش رقم` };
  return { kind: 'known', value: v };
}

/* ------------------------------------------------------------------ */
/* رقم المستند وتاريخه                                                 */
/* ------------------------------------------------------------------ */

/** OPN-YYYYMMDD-0001 — تسلسل لكل يوم، مش رقم عشوائي */
export function openingDocNumber(existingNumbers: string[], date: string): string {
  const compact = String(date || '').slice(0, 10).replace(/-/g, '');
  const prefix = `OPN-${compact}-`;
  let max = 0;
  for (const n of existingNumbers || []) {
    if (typeof n !== 'string' || !n.startsWith(prefix)) continue;
    const seq = parseInt(n.slice(prefix.length), 10);
    if (Number.isFinite(seq) && seq > max) max = seq;
  }
  return prefix + String(max + 1).padStart(4, '0');
}

/** تاريخ صحيح بالحرف (2026-02-30 مش صالح حتى لو JS قبله) */
export function isValidDateString(s: unknown): boolean {
  const text = String(s == null ? '' : s).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  return d.toISOString().slice(0, 10) === text; // UTC-UTC-safe: الطرفين UTC، المقارنة سليمة
}

/* ------------------------------------------------------------------ */
/* السياق: أول استخدام / محل شغّال / نشاط قائم                        */
/* ------------------------------------------------------------------ */

export type OpeningContextKind = 'first' | 'working' | 'existing';

export interface OpeningContext {
  kind: OpeningContextKind;
  title: string;
  message: string;
  /** فيه نشاط مسجَّل يستدعي تحذيراً قبل الاعتماد */
  warnBeforeApprove: boolean;
}

export function openingContext(data: {
  invoices?: Invoice[]; stockMovements?: StockMovement[]; stockReceipts?: StockReceipt[];
}): OpeningContext {
  const sales = (data.invoices || []).length;
  const movements = (data.stockMovements || []).length;
  const receipts = (data.stockReceipts || []).length;
  if (sales > 0) {
    return {
      kind: 'existing', warnBeforeApprove: true,
      title: 'نشاط قائم',
      message: `فيه ${sales} فاتورة بيع مسجَّلة بالفعل. بضاعة أول المدة المفروض تكون بداية النشاط، `
        + 'فاعتمادها بعد بيع مسجَّل معناه إن كمية البيع اتخصمت من غير طبقة تكلفة. راجع التاريخ قبل الاعتماد.'
    };
  }
  if (movements > 0 || receipts > 0) {
    return {
      kind: 'working', warnBeforeApprove: true,
      title: 'المحل شغّال قبل كده',
      message: `فيه ${movements} حركة مخزون و${receipts} استلام مسجَّلين. لو البضاعة دي موجودة فعلاً على الرف `
        + 'ومحدش سجّلها، سجّلها؛ لو هي نفسها اللي اتسجلت، ما تسجّلهاش تاني عشان المخزون ما يتضاعفش.'
    };
  }
  return {
    kind: 'first', warnBeforeApprove: false,
    title: 'أول استخدام',
    message: 'مفيش نشاط مسجَّل — دي أول مرة. سجّل البضاعة اللي على الرف بتكلفتها الحقيقية، '
      + 'ولو التكلفة مش معروفة وسّمها «غير معروف» بدل ما تكتب صفر.'
  };
}

/* ------------------------------------------------------------------ */
/* التحقق قبل الاعتماد                                                 */
/* ------------------------------------------------------------------ */

export interface OpeningDocContext {
  products: Product[];
  existingDocs?: OpeningStockDoc[];
  movements?: StockMovement[];
}

export interface OpeningValidation {
  errors: string[];
  warnings: string[];
}

const lineLabel = (line: OpeningStockLine, index: number): string => {
  const name = (line?.productName || '').trim() || 'بدون اسم';
  return `السطر ${index + 1} («${name}»)`;
};

/** U-13: سطر أول مدة مجهول التكلفة؟ الصفر المؤكد (هدية) معروف، والفراغ/الصفر القديم مجهول */
export function isOpeningLineUnknown(line: any): boolean {
  if (!line || line.costKnown === false || line.unitCost == null) return true;
  const c = Number(line.unitCost);
  return !Number.isFinite(c) || c < 0 || (c === 0 && line.costZeroKnown !== true);
}

/** قواعد سطر واحد — بتتشارك بين الاعتماد والدفعة الإضافية عشان مايفترقوش */
export function validateOpeningLine(
  line: OpeningStockLine, index: number, products: Product[]
): string[] {
  const errors: string[] = [];
  const label = lineLabel(line, index);
  const product = products.find(p => p.id === line.productId);
  if (!product) {
    errors.push(`${label}: الصنف غير مسجَّل في الأصناف — سجّله أولاً أو صحّح اسمه`);
  }
  const qty = Number(line.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    errors.push(`${label}: الكمية يجب أن تكون أكبر من صفر`);
  }
  const cost = line.unitCost;
  if (line.costKnown === false) {
    if (cost != null && Number(cost) !== 0) {
      errors.push(`${label}: السطر متوسّم «غير معروف» وفيه تكلفة مخزَّنة (${cost}) — الاتنين مع بعض تعارض`);
    }
  } else {
    if (cost == null || (cost as unknown) === '') {
      errors.push(`${label}: السطر متوسّم «معروفة» بس التكلفة فاضية`);
    } else if (!Number.isFinite(Number(cost))) {
      errors.push(`${label}: التكلفة «${String(cost)}» مش رقم`);
    } else if (Number(cost) < 0) {
      errors.push(`${label}: التكلفة لا تكون سالبة`);
    } else if (Number(cost) === 0 && line.costZeroKnown !== true) {
      errors.push(`${label}: تكلفة صفر لازم تتأكد صراحة «هدية/صفر مؤكد» أو تتوسم «غير معروف» — الصفر وحده مش معروف`);
    } else if (Math.abs(Number(cost) * 100 - Math.round(Number(cost) * 100)) > 1e-6) {
      // A-09 (R37): تكلفة بضاعة أول المدة ٦٠٫٠٠٥ كانت بتتعتمد ok:true — الفلوس بخانتين
      errors.push(`${label}: التكلفة بخانتين عشريتين بس (${cost})`);
    }
  }
  if (line.expiryDate && !isValidDateString(line.expiryDate)) {
    errors.push(`${label}: تاريخ الانتهاء «${line.expiryDate}» غير صالح`);
  }
  return errors;
}

/**
 * بوابات **حفظ المسودة** (R38 — قياس المراجع على r37)
 * =================================================
 * العيب المقاس: تكلفة ٦٠٫٠٠٥ في مسودة أول المدة كانت بتتحفظ بلا كلمة،
 * و«الاعتماد» بس هو اللي كان بيرفضها. يعني الفلوس بثلاث خانات تدخل المسودة
 * وتفضل فيها لحد ما حد يعتمد — وساعتها الرفض يبان كأنه عيب جديد.
 * القاعدة: بوابة **الخانتين العشريتين** على الحفظ كمان، مش على الاعتماد بس —
 * لأن رقم بثلاث خانات بيتخزن فعلاً في المسودة، والاعتماد بعد كده بيرفضه
 * فيبان كأنه عيب جديد. باقي القواعد (سالبة · تعارض الوسم · صنف مش مسجّل ·
 * تاريخ انتهاء غلط · تكلفة فاضية) تفضل على **الاعتماد**: المسودة مساحة شغل
 * ناقصة، والمستخدم لازم يقدر يحفظها ويصلّحها، والاعتماد هو البوابة اللي
 * بتدخل المخزون (e120 بيقيس إن الاعتماد بيرفضها كلها مرة واحدة برسايلها).
 */
export function validateOpeningDraftMoney(lines: OpeningStockLine[]): string[] {
  const errors: string[] = [];
  (lines || []).forEach((line, i) => {
    const label = lineLabel(line, i);
    const cost = line.unitCost;
    if (line.costKnown === false) return;
    if (cost == null || (cost as unknown) === '') return;
    if (!Number.isFinite(Number(cost))) return;   // النص مش رقم — الاعتماد بيرفضه برسالته
    if (Number(cost) < 0) return;                 // السالب — الاعتماد بيرفضه
    if (Math.abs(Number(cost) * 100 - Math.round(Number(cost) * 100)) > 1e-6) {
      errors.push(`${label}: التكلفة بخانتين عشريتين بس (${cost})`);
    }
  });
  return errors;
}

export function validateOpeningDoc(doc: OpeningStockDoc, ctx: OpeningDocContext): OpeningValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const lines = doc.lines || [];

  if (!isValidDateString(doc.date)) {
    errors.push(`التاريخ غير صالح: «${doc.date}» — اكتب تاريخ بداية النشاط`);
  } else if (!dateInRange(doc.date)) {
    // C-16 (R38): تاريخ ٢٠٣٠ كان بيتعتمد ok:true وتدخل الطبقة بتاريخها
    errors.push(dateRangeMessage('تاريخ بضاعة أول المدة', doc.date));
  }

  if (doc.status === 'approved') {
    errors.push('تم اعتماد مستند بضاعة أول المدة مسبقاً. استخدم خيار التسوية أو إضافة دفعة إضافية');
  } else {
    const other = (ctx.existingDocs || []).find(d => d.id !== doc.id && d.status === 'approved');
    if (other) {
      errors.push('تم اعتماد مستند بضاعة أول المدة مسبقاً. استخدم خيار التسوية أو إضافة دفعة إضافية');
    }
    if (doc.status === 'cancelled') {
      errors.push('المستند ملغي — مينفعش يتعتمد');
    }
  }

  if (lines.length === 0) {
    errors.push('أضف صنفاً واحداً على الأقل قبل اعتماد بضاعة أول المدة');
  }

  lines.forEach((line, i) => { errors.push(...validateOpeningLine(line, i, ctx.products)); });

  // التاريخ المفروض يسبق الحركات الموجودة
  const movementDates = (ctx.movements || [])
    .map(m => String(m.date || '').slice(0, 10))
    .filter(d => isValidDateString(d))
    .sort();
  if (movementDates.length && isValidDateString(doc.date) && doc.date > movementDates[0]) {
    warnings.push(
      `تاريخ بضاعة أول المدة (${doc.date}) أحدث من أقدم حركة مسجَّلة (${movementDates[0]}). `
      + 'بضاعة أول المدة المفروض تكون تاريخ بداية النشاط، مش تاريخ النهارده.'
    );
  }

  // تكرار محتمل: نفس الصنف بنفس المندوب والشركة والتشغيلة
  const seen = new Map<string, number>();
  const fingerprint = (l: OpeningStockLine) => [
    l.productId, (l.representativeName || '').trim(), (l.supplierCompany || '').trim(),
    (l.batchNumber || '').trim()
  ].join('|');
  lines.forEach((line, i) => {
    const key = fingerprint(line);
    if (seen.has(key)) {
      warnings.push(`${lineLabel(line, i)} مكرر مع السطر ${(seen.get(key) as number) + 1} — تقدر تدمجهما في سطر واحد`);
    } else {
      seen.set(key, i);
    }
  });
  for (const other of (ctx.existingDocs || [])) {
    if (other.id === doc.id || other.status !== 'approved') continue;
    for (const prev of other.lines || []) {
      lines.forEach((line, i) => {
        if (fingerprint(prev) === fingerprint(line)) {
          warnings.push(`${lineLabel(line, i)} موجود بالفعل في المستند المعتمد ${other.number} — تقدر تدمجه`);
        }
      });
    }
  }

  return { errors, warnings };
}

/* ------------------------------------------------------------------ */
/* الإجماليات والتجميع                                                 */
/* ------------------------------------------------------------------ */

export interface OpeningTotals {
  quantity: number;
  /** قيمة السطور المعروفة فقط */
  knownValue: number;
  /** كمية السطور اللي تكلفتها مش معروفة */
  unknownQty: number;
  unknownLines: number;
  lines: number;
}

export function openingTotals(lines: OpeningStockLine[] | undefined): OpeningTotals {
  const out: OpeningTotals = { quantity: 0, knownValue: 0, unknownQty: 0, unknownLines: 0, lines: 0 };
  for (const line of lines || []) {
    const qty = Number(line.quantity) || 0;
    out.lines += 1;
    out.quantity += qty;
    const cost = line.unitCost;
    if (isOpeningLineUnknown(line)) {
      out.unknownQty += qty;
      out.unknownLines += 1;
    } else {
      out.knownValue += qty * Number(cost);
    }
  }
  return out;
}

export interface OpeningGroup {
  key: string;
  company: string;
  representativeName: string;
  quantity: number;
  knownValue: number;
  unknownLines: number;
  lines: number;
}

/** المجمّع: تجميع السطور حسب (شركة + مندوب) */
export function groupOpeningLines(lines: OpeningStockLine[] | undefined): OpeningGroup[] {
  const map = new Map<string, OpeningGroup>();
  for (const line of lines || []) {
    const company = (line.supplierCompany || '').trim();
    const rep = (line.representativeName || '').trim();
    const key = `${company}|${rep}`;
    let g = map.get(key);
    if (!g) {
      g = { key, company, representativeName: rep, quantity: 0, knownValue: 0, unknownLines: 0, lines: 0 };
      map.set(key, g);
    }
    const qty = Number(line.quantity) || 0;
    g.lines += 1;
    g.quantity += qty;
    const cost = line.unitCost;
    if (isOpeningLineUnknown(line)) {
      g.unknownLines += 1;
    } else {
      g.knownValue += qty * Number(cost);
    }
  }
  return [...map.values()].sort((a, b) => b.knownValue - a.knownValue || a.company.localeCompare(b.company));
}

/** وسم السطر اللي تكلفته مش معروفة — يُستخدم في المستند والحركة والسجل والملخص */
export const UNKNOWN_COST_LABEL = 'تكلفة غير معروفة';

export function openingLineCostLabel(line: OpeningStockLine): string {
  if (isOpeningLineUnknown(line)) return UNKNOWN_COST_LABEL;
  return line.costZeroKnown === true && Number(line.unitCost) === 0 ? '0 (هدية مؤكدة)' : String(line.unitCost);
}

/* ------------------------------------------------------------------ */
/* CSV: قراءة وتصدير وقالب                                            */
/* ------------------------------------------------------------------ */

export const OPENING_CSV_MAX_BYTES = 10 * 1024 * 1024;
export const OPENING_CSV_MAX_LINES = 10000;

/** أسماء الأعمدة المقبولة بالعربي والإنجليزي */
export const OPENING_HEADER_ALIASES: Record<string, string[]> = {
  product: ['الصنف', 'اسم الصنف', 'صنف', 'product', 'item', 'name', 'productname'],
  code: ['الكود', 'كود', 'code', 'sku', 'barcode'],
  quantity: ['الكمية', 'كمية', 'quantity', 'qty', 'count'],
  cost: ['التكلفة', 'تكلفة', 'سعر الشراء', 'تكلفة الوحدة', 'cost', 'unitcost', 'unit cost', 'price'],
  supplier: ['المورد', 'الشركة', 'الشركة الموردة', 'supplier', 'company', 'vendor'],
  representative: ['المندوب', 'rep', 'representative', 'delegate'],
  batch: ['التشغيلة', 'رقم التشغيلة', 'batch', 'lot', 'batchnumber'],
  expiry: ['الانتهاء', 'تاريخ الانتهاء', 'expiry', 'expirydate', 'exp'],
  notes: ['ملاحظات', 'notes', 'note', 'comment'],
  unknown: ['غير معروف', 'غيرمعروف', 'unknown', 'costunknown', 'isunknown']
};

function normalizeHeader(h: string): string {
  return toAsciiDigits(h)
    .toLowerCase()
    .replace(/[\u0640\u064b-\u0652]/g, '')
    .replace(/[\s_\-.]+/g, '')
    .trim();
}

const HEADER_LOOKUP: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const [field, aliases] of Object.entries(OPENING_HEADER_ALIASES)) {
    for (const alias of aliases) out[normalizeHeader(alias)] = field;
  }
  return out;
})();

/** تقسيم سطر CSV مع دعم علامات التنصيص والفواصل داخلها */
function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else quoted = false;
      } else cur += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      out.push(cur); cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function detectDelimiter(firstLine: string): string {
  const counts: Record<string, number> = {
    '\t': (firstLine.match(/\t/g) || []).length,
    ',': (firstLine.match(/,/g) || []).length,
    ';': (firstLine.match(/;/g) || []).length
  };
  let best = ',';
  let max = -1;
  for (const [d, n] of Object.entries(counts)) {
    if (n > max) { max = n; best = d; }
  }
  return best;
}

export interface OpeningCsvRow {
  rowNumber: number;
  values: Record<string, string>;
}

export interface OpeningCsvParse {
  rows: OpeningCsvRow[];
  problems: string[];
  /** الأعمدة اللي اتعرّفنا عليها */
  headers: string[];
}

/**
 * قراءة ملف CSV/TSV: حد 10 ميجا و10 آلاف سطر، عناوين عربي وإنجليزي.
 * الملف اللي عدّى الحدود بيترفض برسالة تقول السبب، مش بيتقصّ بصامت.
 */
export function parseOpeningCsv(text: string, opts: { maxBytes?: number; maxLines?: number } = {}): OpeningCsvParse {
  const maxBytes = opts.maxBytes ?? OPENING_CSV_MAX_BYTES;
  const maxLines = opts.maxLines ?? OPENING_CSV_MAX_LINES;
  const problems: string[] = [];

  const bytes = typeof TextEncoder !== 'undefined'
    ? new TextEncoder().encode(text).length
    : text.length * 2;
  if (bytes > maxBytes) {
    return { rows: [], headers: [], problems: [`الملف أكبر من ${Math.round(maxBytes / (1024 * 1024))} ميجا (${(bytes / (1024 * 1024)).toFixed(1)} ميجا)`] };
  }

  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = clean.split('\n').filter(l => l.trim() !== '');
  if (rawLines.length === 0) return { rows: [], headers: [], problems: ['الملف فاضي'] };

  const delimiter = detectDelimiter(rawLines[0]);
  const headerCells = splitCsvLine(rawLines[0], delimiter).map(h => h.trim());
  const fieldOf: string[] = headerCells.map(h => HEADER_LOOKUP[normalizeHeader(h)] || '');
  if (!fieldOf.includes('product')) {
    return { rows: [], headers: headerCells, problems: ['الملف مالوش عمود «الصنف» (أو item/product)'] };
  }
  if (!fieldOf.includes('quantity')) {
    return { rows: [], headers: headerCells, problems: ['الملف مالوش عمود «الكمية» (أو quantity/qty)'] };
  }

  const dataLines = rawLines.slice(1);
  if (dataLines.length > maxLines) {
    return {
      rows: [], headers: headerCells,
      problems: [`الملف فيه ${dataLines.length} سطر — الحد ${maxLines} سطر`]
    };
  }

  const rows: OpeningCsvRow[] = [];
  dataLines.forEach((line, idx) => {
    const cells = splitCsvLine(line, delimiter);
    // C-13 (R38): «2,5» في ملف بفواصل = خانتين ⇒ كل الأعمدة بعدها بتتحرك بصمت
    // (الكمية ٢ والتكلفة ٥). بنقولها بالاسم بدل ما نقرا صف مش هو اللي مكتوب.
    if (cells.length > headerCells.length) {
      problems.push(`السطر ${idx + 2}: فيه ${cells.length} خانة والعنوان ${headerCells.length} — غالباً فيه فاصلة جوه رقم. حُط الرقم بين علامتي تنصيص ("2,5") أو استخدم فاصلة منقوطة (;) كفاصل للملف.`);
      return;
    }
    const values: Record<string, string> = {};
    fieldOf.forEach((field, ci) => {
      if (!field) return;
      const v = (cells[ci] ?? '').trim();
      if (v !== '') values[field] = v;
    });
    rows.push({ rowNumber: idx + 2, values });
  });

  return { rows, problems, headers: headerCells.filter(Boolean) };
}

export interface OpeningCsvBuild {
  lines: OpeningStockLine[];
  problems: string[];
  /** أرقام ملتبسة محتاجة قرار من المستخدم قبل الاعتماد */
  ambiguities: { rowNumber: number; raw: string; candidates: number[]; key: string; field: 'quantity' | 'cost' }[];
}

/**
 * تحويل صفوف CSV إلى سطور مستند: بنحل الصنف بالاسم أو الكود، والتكلفة بقواعد
 * parseOpeningCost. الالتباس بيتجمع ويرجع للمستخدم يختار، مش بيتخمّن.
 */
export function csvRowsToOpeningLines(
  rows: OpeningCsvRow[],
  products: Product[],
  opts: { idFactory: () => string; choices?: Record<string, number> } = { idFactory: () => '' }
): OpeningCsvBuild {
  const lines: OpeningStockLine[] = [];
  const problems: string[] = [];
  const ambiguities: OpeningCsvBuild['ambiguities'] = [];
  const byName = new Map<string, Product>();
  const byId = new Map<string, Product>();
  for (const p of products || []) {
    byName.set((p.name || '').trim(), p);
    byId.set(p.id, p);
  }

  for (const row of rows) {
    const v = row.values;
    const name = (v.product || '').trim();
    const code = (v.code || '').trim();
    const product = byName.get(name) || byId.get(code) || byId.get(name) || null;
    if (!product) {
      problems.push(`السطر ${row.rowNumber}: الصنف «${name || code || '—'}» غير مسجَّل في الأصناف`);
      continue;
    }
    // C-13 (R38): الكمية كانت `Number(text.replace(/,/g,''))` ⇒ «2,5» بقت **25**
    // (×١٠ صامت). بقت بنفس قارئ التكلفة: «2,5» = ٢٫٥، والنمط الملتبس
    // (١٫٢٣٤ / ١٢٣٤) بيترفض برسالة تسمّي الاحتمالين بدل ما يتخمّن.
    const parsedQty = parseOpeningCost(v.quantity);
    let qty: number;
    if (parsedQty.kind === 'ambiguous') {
      // B4/U-026: الكمية الملتبسة اختيار كالتكلفة، بمفتاح مميز لا يمسح غيره
      const key = `${row.rowNumber}|quantity|${parsedQty.raw}`;
      const chosen = opts.choices?.[key];
      if (chosen == null) {
        ambiguities.push({ rowNumber: row.rowNumber, raw: parsedQty.raw, candidates: parsedQty.candidates, key, field: 'quantity' });
        qty = NaN; // نكمل لاكتشاف التباس التكلفة في نفس السطر مرة واحدة
      } else qty = chosen;
    } else if (parsedQty.kind !== 'known') {
      problems.push(`السطر ${row.rowNumber}: الكمية «${v.quantity}» مش رقم — لازم تكون أكبر من صفر`);
      continue;
    } else qty = parsedQty.value;
    if (!Number.isFinite(qty) || qty <= 0) {
      if (parsedQty.kind !== 'ambiguous') problems.push(`السطر ${row.rowNumber}: الكمية يجب أن تكون أكبر من صفر`);
      // التباس كمية: لا نتوقف قبل فحص التكلفة، لكن لا سطر يُبنى
      if (parsedQty.kind === 'ambiguous' && Number.isNaN(qty)) {
        const rawCost0 = v.cost;
        const parsed0 = rawCost0 != null && rawCost0.trim() !== '' ? parseOpeningCost(rawCost0) : null;
        if (parsed0?.kind === 'ambiguous') {
          const key0 = `${row.rowNumber}|cost|${parsed0.raw}`;
          if ((opts.choices?.[key0] ?? opts.choices?.[`${row.rowNumber}|${parsed0.raw}`]) == null) {
            ambiguities.push({ rowNumber: row.rowNumber, raw: parsed0.raw, candidates: parsed0.candidates, key: key0, field: 'cost' });
          }
        }
      }
      continue;
    }

    const unknownFlag = (v.unknown || '').trim().toLowerCase();
    const taggedUnknown = ['1', 'true', 'yes', 'نعم', 'صح', 'غير معروف', 'unknown'].includes(toAsciiDigits(unknownFlag));
    const rawCost = v.cost;

    let costKnown = true;
    let unitCost: number | null = null;

    if (taggedUnknown) {
      if (rawCost != null && rawCost.trim() !== '' && parseOpeningCost(rawCost).kind !== 'unknown') {
        problems.push(`السطر ${row.rowNumber}: متوسّم «غير معروف» وفيه تكلفة (${rawCost}) — الاتنين مع بعض تعارض`);
        continue;
      }
      costKnown = false;
      unitCost = null;
    } else {
      const parsed = parseOpeningCost(rawCost);
      if (parsed.kind === 'unknown') {
        costKnown = false;
        unitCost = null;
      } else if (parsed.kind === 'ambiguous') {
        const key = `${row.rowNumber}|cost|${parsed.raw}`;
        const chosen = opts.choices?.[key] ?? opts.choices?.[`${row.rowNumber}|${parsed.raw}`];
        if (chosen == null) {
          ambiguities.push({ rowNumber: row.rowNumber, raw: parsed.raw, candidates: parsed.candidates, key, field: 'cost' });
          continue;
        }
        unitCost = chosen;
      } else if (parsed.kind === 'error') {
        problems.push(`السطر ${row.rowNumber}: ${parsed.message}`);
        continue;
      } else {
        unitCost = parsed.value;
      }
    }

    if (v.expiry && !isValidDateString(v.expiry)) {
      problems.push(`السطر ${row.rowNumber}: تاريخ الانتهاء «${v.expiry}» غير صالح`);
      continue;
    }

    lines.push({
      id: opts.idFactory(),
      productId: product.id,
      productName: product.name,
      unit: product.unit || 'عبوة',
      quantity: qty,
      unitCost,
      costKnown,
      // U-13: صفر مكتوب صراحة في CSV = صفر مؤكد؛ الفراغ فوق بقى مجهولًا
      ...(costKnown && unitCost === 0 ? { costZeroKnown: true } : {}),
      supplierCompany: (v.supplier || '').trim(),
      representativeId: '',
      representativeName: (v.representative || '').trim(),
      batchNumber: (v.batch || '').trim(),
      expiryDate: (v.expiry || '').trim(),
      notes: (v.notes || '').trim(),
      sourceGroup: 'استيراد'
    });
  }

  return { lines, problems, ambiguities };
}

/**
 * C-05 (المراجع): خطوة الاستيراد كدالة واحدة — المعاينة وحل الالتباس بيمرّوا من
 * نفس المكان. القاعدة: السطور بتتضاف **مرة واحدة** ولما الملف يبقى جاهز
 * (مفيش مشاكل ولا التباس مفتوح). قبل كده الشاشة كانت بتضيف سطور المعاينة،
 * وبعدها حل الالتباس بيعيد البناء ويضيف تاني ⇒ سطور مكررة في المخزون.
 */
export interface OpeningImportStep extends OpeningCsvBuild {
  ready: boolean;
  /** بصمة محتوى الملف + الاختيارات — إعادة الاستيراد تُكتشف (U-026) */
  fingerprint: string;
}

export function openingImportFingerprint(text: string, choices: Record<string, number> = {}): string {
  const norm = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
    + '|' + Object.keys(choices).sort().map(k => `${k}=${choices[k]}`).join('|');
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < norm.length; i++) {
    h1 = Math.imul(h1 ^ norm.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + norm.charCodeAt(i), 31) >>> 0;
  }
  return `csv-${norm.length}-${h1.toString(16)}-${h2.toString(16)}`;
}

export function openingImportStep(
  text: string,
  products: Product[],
  choices: Record<string, number> = {},
  idFactory: () => string = () => ''
): OpeningImportStep {
  const fingerprint = openingImportFingerprint(text, choices);
  const parsed = parseOpeningCsv(text);
  if (parsed.problems.length) {
    return { lines: [], problems: parsed.problems, ambiguities: [], ready: false, fingerprint };
  }
  const built = csvRowsToOpeningLines(parsed.rows, products, { idFactory, choices });
  const ready = built.lines.length > 0 && built.problems.length === 0 && built.ambiguities.length === 0;
  return { ...built, ready, fingerprint,
    lines: built.lines.map(l => ({ ...l, importFingerprint: fingerprint })) };
}

/** دمج خطوة استيراد في مسودة المستند — ما بتضيفش حاجة غير لما الملف يبقى جاهز */
export function mergeOpeningImport(
  current: OpeningStockLine[],
  step: OpeningImportStep
): { lines: OpeningStockLine[]; added: number; duplicate?: boolean } {
  if (!step.ready) return { lines: current, added: 0 };
  // B4/U-026: نفس الملف بنفس الاختيارات أُضيف قبل كده وسطوره لسه في المسودة
  // ⇒ لا مضاعفة. حذف السطور يحرر البصمة فيسمح بإعادة مقصودة.
  if (step.fingerprint && (current || []).some(l => (l as any).importFingerprint === step.fingerprint)) {
    return { lines: current, added: 0, duplicate: true };
  }
  return { lines: [...current, ...step.lines], added: step.lines.length };
}

/** قالب التحميل — نفس الأعمدة اللي القارئ بيفهمها */
export function openingCsvTemplate(): string {
  const header = [
    'الصنف', 'الكود', 'الكمية', 'التكلفة', 'غير معروف', 'المورد', 'المندوب',
    'التشغيلة', 'الانتهاء', 'ملاحظات'
  ].join(',');
  const sample = [
    'مبيد حشري مثال', '', '10', '25.5', '', 'شركة المورد', 'مندوب 1', 'LOT-1', '2027-06-30', 'بضاعة على الرف',
  ].join(',');
  const unknownSample = [
    'صنف تكلفته مش معروفة', '', '5', '', 'نعم', '', '', '', '', 'اتوسم غير معروف'
  ].join(',');
  return `${header}\n${sample}\n${unknownSample}\n`;
}

function csvCell(value: unknown): string {
  let s = String(value == null ? '' : value);
  // حماية معادلات Excel: خلية نصية تبدأ بـ = + - @ أو tab تُسبق بـ apostrophe؛
  // الرقم السالب الحقيقي (نوعه number) لا يُلمس.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * تصدير المستند CSV. hideMoney بيشيل التكلفة والإجماليات ويسيب الكميات —
 * للمشاركة مع حد مش المفروض يشوف الأرقام المالية.
 */
export function openingDocCsv(doc: OpeningStockDoc, opts: { hideMoney?: boolean } = {}): string {
  const hide = !!opts.hideMoney;
  const header = hide
    ? ['رقم المستند', 'التاريخ', 'الحالة', 'الصنف', 'الوحدة', 'الكمية', 'المورد', 'المندوب', 'التشغيلة', 'الانتهاء', 'ملاحظات']
    : ['رقم المستند', 'التاريخ', 'الحالة', 'الصنف', 'الوحدة', 'الكمية', 'التكلفة', 'غير معروف', 'القيمة', 'المورد', 'المندوب', 'التشغيلة', 'الانتهاء', 'ملاحظات'];
  const rows = [header.map(csvCell).join(',')];
  for (const line of doc.lines || []) {
    const unknown = isOpeningLineUnknown(line);
    const base = [doc.number, doc.date, doc.status, line.productName, line.unit, line.quantity];
    const tail = [line.supplierCompany, line.representativeName, line.batchNumber, line.expiryDate, line.notes];
    const cells = hide
      ? [...base, ...tail]
      : [...base, unknown ? '' : String(line.unitCost), unknown ? 'نعم' : '', unknown ? '' : String((Number(line.unitCost) || 0) * (Number(line.quantity) || 0)), ...tail];
    rows.push(cells.map(csvCell).join(','));
  }
  // U-032: سطور التسويات في CSV زي الطباعة — كانت السطور من الأساس بس
  // والإجمالي شامل التسويات فمفيش جمع بيطابق. دلوقتي كل سطر بيتجمع.
  for (const adj of doc.adjustments || []) {
    for (const line of adj.lines || []) {
      const unknown = isOpeningLineUnknown(line);
      const base = [doc.number, adj.date, 'دفعة إضافية', line.productName, line.unit, line.quantity];
      const tail = [line.supplierCompany, line.representativeName, line.batchNumber, line.expiryDate, line.notes || `دفعة إضافية ${adj.date}`];
      const cells = hide
        ? [...base, ...tail]
        : [...base, unknown ? '' : String(line.unitCost), unknown ? 'نعم' : '', unknown ? '' : String(Math.round((Number(line.unitCost) || 0) * (Number(line.quantity) || 0) * 100) / 100), ...tail];
      rows.push(cells.map(csvCell).join(','));
    }
    for (const row of adj.stocktake || []) {
      const diff = Number(row.diff) || 0;
      if (!diff) continue;
      const unknown = (row as any).costUnknown === true || row.unitCost == null || (Number(row.unitCost) === 0 && (row as any).costZeroKnown !== true) || Number(row.unitCost) < 0;
      const knownDelta = (row as any).knownValueDelta != null
        ? Number((row as any).knownValueDelta)
        : (unknown ? 0 : diff * Number(row.unitCost));
      const base = [doc.number, adj.date, 'تسوية جرد', row.productName, '—', diff];
      const tail = ['', '', '', '', `تسوية جرد ${adj.date} (${row.oldQty}⇒${row.newQty})`];
      const cells = hide
        ? [...base, ...tail]
        : [...base, unknown && knownDelta === 0 ? '' : String(row.unitCost ?? ''), unknown ? 'نعم' : '', String(Math.round(knownDelta * 100) / 100), ...tail];
      rows.push(cells.map(csvCell).join(','));
    }
  }
  if (!hide) {
    // AGP-082: إجمالي CSV من نفس الملخص المشتق (سطور + تسويات) مش من السطور بس
    const t = openingEffectiveTotals(doc);
    rows.push(['', '', '', 'الإجمالي المعروف', '', t.quantity, '', t.unknownLines ? `${t.unknownLines} سطر` : '', String(t.knownValue)].map(csvCell).join(','));
  }
  return rows.join('\n') + '\n';
}

/* ------------------------------------------------------------------ */
/* مساعدة: سطور مسودة جديدة                                            */
/* ------------------------------------------------------------------ */

export function emptyOpeningLine(id: string, unit = 'عبوة'): OpeningStockLine {
  return {
    id, productId: '', productName: '', unit,
    quantity: 1, unitCost: null, costKnown: true,
    supplierCompany: '', representativeId: '', representativeName: '',
    batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي'
  };
}

/** ملخص واحد بيتقال في المستند والسجل والملخص — نفس الأرقام */
/**
 * AGP-082 (r52): الملخص كان بيقرا `doc.lines` بس، فالتسويات بعد الاعتماد
 * (جرد ١٠⇒٧ أو دفعة إضافية) كانت بتتجاهل — الملخص يقول ١٠ وحدة والمخزون ٧.
 */
export function openingEffectiveTotals(doc: OpeningStockDoc): {
  lines: number; quantity: number; knownValue: number; unknownLines: number; unknownQty: number;
  adjustments: number; baseQuantity: number; baseKnownValue: number;
  extraLotsQty: number; extraLotsValue: number; stocktakeDelta: number; stocktakeValueDelta: number;
} {
  // AGP-082 (P-030 / U-032): الملخص كان بياخد `knownValue` من **لقطة** آخر تسوية
  // (`last.afterValue` = تقييم المخزون كله وقتها)، فمستند ٧@٦٠ = ٤٢٠ كان يقول
  // «قيمة معروفة ١٤٢٠» لمجرد وجود مخزون تاني، واللقطة تبقى قديمة بعد أي بيع.
  // و`unknownQty` كان بيصير صفرًا بمجرد وجود تسوية فيُطبع «(٠ وحدة)».
  // القاعدة: كل رقم مشتق من المستند نفسه — سطور + دفعات إضافية + أثر جرد.
  const base = openingTotals(doc.lines);
  const adjustments = Array.isArray(doc.adjustments) ? doc.adjustments : [];
  let quantity = Number(base.quantity) || 0;
  let knownValue = Number(base.knownValue) || 0;
  let unknownQty = Number(base.unknownQty) || 0;
  let unknownLines = Number(base.unknownLines) || 0;
  let extraLotsQty = 0;
  let extraLotsValue = 0;
  let stocktakeDelta = 0;
  let stocktakeValueDelta = 0;

  for (const adj of adjustments) {
    for (const line of adj.lines || []) {
      const q = Number(line.quantity) || 0;
      if (!q) continue;
      quantity += q;
      extraLotsQty += q;
      const unknown = isOpeningLineUnknown(line);
      if (unknown) {
        unknownQty += q;
        unknownLines += 1;
      } else {
        const v = q * Number(line.unitCost);
        knownValue += v;
        extraLotsValue += v;
      }
    }
    for (const row of adj.stocktake || []) {
      const diff = Number(row.diff) || 0;
      if (!diff) continue;
      quantity += diff;
      stocktakeDelta += diff;
      const unknownCost = (row as any).costUnknown === true || row.unitCost == null || (Number(row.unitCost) === 0 && (row as any).costZeroKnown !== true) || Number(row.unitCost) < 0;
      // U-032: الأثر الدقيق المحفوظ وقت الجرد (مختلط معروف+مجهول) بيقدّم على
      // التخمين من unitCost، ونقص المجهول بينقّص unknownQty (كان ثابتًا).
      if ((row as any).knownValueDelta != null || (row as any).unknownQtyDelta != null) {
        const dv = Number((row as any).knownValueDelta) || 0;
        knownValue += dv;
        stocktakeValueDelta += dv;
        unknownQty = Math.max(0, unknownQty + (Number((row as any).unknownQtyDelta) || 0));
      } else if (unknownCost) {
        unknownQty = Math.max(0, unknownQty + diff);
      } else {
        const dv = diff * Number(row.unitCost);
        knownValue += dv;
        stocktakeValueDelta += dv;
      }
    }
  }

  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  return {
    lines: Number(base.lines) || 0,
    quantity: round2(quantity),
    knownValue: round2(knownValue),
    unknownLines,
    unknownQty: round2(unknownQty),
    adjustments: adjustments.length,
    baseQuantity: round2(base.quantity),
    baseKnownValue: round2(base.knownValue),
    extraLotsQty: round2(extraLotsQty),
    extraLotsValue: round2(extraLotsValue),
    stocktakeDelta: round2(stocktakeDelta),
    stocktakeValueDelta: round2(stocktakeValueDelta)
  };
}

export function openingSummary(doc: OpeningStockDoc, opts: { hideMoney?: boolean } = {}): string {
  const t = openingEffectiveTotals(doc);
  const parts = [`${t.lines} سطر`, `كمية افتتاحية صافية ${t.quantity} وحدة`];
  // U-04: القيمة المشتقة من التكلفة بتتقنّع مع بوابة الأرباح المقفولة
  if (opts.hideMoney) parts.push('القيمة مقفولة بكلمة مرور الأرباح');
  else if (t.knownValue > 0) parts.push(`قيمة معروفة ${t.knownValue}`);
  if (t.unknownLines > 0) parts.push(`${t.unknownLines} سطر ${UNKNOWN_COST_LABEL} (${t.unknownQty} وحدة)`);
  if (t.adjustments > 0) parts.push(`${t.adjustments} تسوية`);
  return parts.join(' · ');
}

/** طبقات المخزون اللي هتتكوّن من السطور — مصدر واحد للاعتماد والدفعة الإضافية */
export function openingLayersFor(
  lines: OpeningStockLine[], docId: string, date: string, idFactory: () => string
): InventoryLayer[] {
  return (lines || []).map(line => ({
    id: idFactory(),
    productId: line.productId,
    quantity: Number(line.quantity) || 0,
    // التكلفة المجهولة بتتخزن صفر موسومة، والهدية صفر مؤكد بعلمها (U-13)
    unitCost: isOpeningLineUnknown(line) ? 0 : Number(line.unitCost),
    ...(isOpeningLineUnknown(line) ? { costUnknown: true } : {}),
    ...(!isOpeningLineUnknown(line) && Number(line.unitCost) === 0 ? { costZeroKnown: true } : {}),
    receiptId: docId,
    date
  }));
}

export type { OpeningStockTakeRow };
