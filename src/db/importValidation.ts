/**
 * التحقق من ملف الاستيراد قبل أي كتابة
 * =====================================
 * المشكلة التي يحلها هذا الملف: المعاينة كانت بتتأكد إن الحقول الرئيسية قوائم
 * وبس. فملف فيه فاتورة بلا بنود، أو فاتورة إجماليها النص "abc"، كان بيتقال
 * عنه «صالح» ويتستورد — وبعدها الكشف بيرمي استثناء والرصيد بيطلع NaN،
 * والاستيراد بيقول «تم الاستيراد بنجاح».
 *
 * القاعدة هنا: أي حقل بيحرّك فلوس لازم يكون رقم حقيقي، وأي مستند بيحرّك مخزون
 * أو فلوس لازم يكون له بنود. الرسالة بتقول مكان المشكلة بالنص (أي قسم، أنهي
 * صف، أنهي حقل) عشان صاحب المتجر يعرف يصلّح الملف بدل ما يخمّن.
 */

import { normalizeDateStr } from '../lib/utils';
import { canonicalProductId } from '../lib/orphanProducts';

// E1040: إصلاح الصنف المحذوف اللي مستنداته باقية جزء من قواعد
// الاستيراد المشتركة (هاتف + سطح مكتب) — مصدر واحد يولّد
// shared/importRules.cjs، ففحص النسخة على الطرفين يحكم بنفس الحكم.
export { repairOrphanProducts, describeRepairedProducts, collectProductRefs, type RepairedProduct } from '../lib/orphanProducts';

export interface ImportProblem {
  /** المسار داخل الملف، مثل invoices[2].total */
  path: string;
  /** وصف عربي للمشكلة */
  message: string;
}

const MONEY = 'رقم';
const isNum = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);

/**
 * Band B/U-02: حد حجم ملف الاستيراد **قبل القراءة**. الحد القديم 20MB كان
 * بيرفض نسخة البرنامج نفسه عند ~50 ألف فاتورة. النسخ الجديدة مضغوطة
 * مقطّعة (backupEnvelope) فحجمها على القرص أصغر بكتير من حمولتها،
 * والحد هنا سقف ملف غريب/قنبلة — 256MB مضغوطة — مش سقف بيانات المحل.
 * الشاشة بتفحص حجم الملف من المنتقي قبل ما تقرا بايت واحد، وهنا فحص
 * احتياطي بتقدير حجم بلا إعادة تسلسل الحمولة كلها (تحليل مرة واحدة).
 */
export const MAX_IMPORT_FILE_BYTES = 256 * 1024 * 1024;

/** U-37: أسماء الأقسام بالعربي — رسالة الاستيراد ما تطبعش مفاتيح إنجليزية */
export const IMPORT_SECTION_LABELS_AR: Record<string, string> = {
  customers: 'العملاء', products: 'الأصناف', invoices: 'الفواتير',
  representatives: 'المندوبين', collections: 'التحصيلات', returns: 'المرتجعات',
  stockReceipts: 'الاستلامات', payments: 'المدفوعات',
  stockMovements: 'حركات المخزون', inventoryLayers: 'طبقات المخزون',
  openingStockDocs: 'مستندات أول المدة', representativeReturns: 'مرتجعات المندوبين',
  auditLogs: 'سجل التعديلات', expenses: 'المصروفات', customerSettlements: 'تسويات العملاء',
  requestLedger: 'سجل منع التكرار',
  settings: 'الإعدادات', license: 'الترخيص', deviceState: 'حالة الجهاز'
};
export const sectionLabelAr = (key: string): string => IMPORT_SECTION_LABELS_AR[key] || 'قسم بيانات';

/** U-37: أسماء الحقول بالعربي في رسائل المشاكل */
const FIELD_LABELS_AR: Record<string, string> = {
  subtotal: 'مجموع البنود', discount: 'الخصم', total: 'الإجمالي', paid: 'المدفوع',
  totalCost: 'التكلفة', refundAmount: 'المبلغ المردود', totalValue: 'القيمة الإجمالية',
  paidAmount: 'المدفوع', costUnknownQty: 'كمية التكلفة غير المعروفة',
  overpaidGap: 'فرق الدفع الزائد', approvedValue: 'القيمة المعتمدة',
  openingBalance: 'الرصيد الافتتاحي', purchasePrice: 'سعر الشراء',
  salePrice: 'سعر البيع', currentStock: 'المخزون الحالي', minStock: 'حد التنبيه',
  quantity: 'الكمية', unitCost: 'التكلفة', amount: 'المبلغ'
};
const fieldAr = (f: string): string => FIELD_LABELS_AR[f] || 'قيمة رقمية';

/** تقدير حجم مُسلسل بلا بناء النص — خروج مبكر فوق السقف */
function approxSerializedBytes(input: any, cap: number): number {
  let total = 0;
  const stack: any[] = [input];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === 'string') total += v.length + 2;
    else if (typeof v === 'number' || typeof v === 'boolean') total += 12;
    else if (Array.isArray(v)) { total += 2; for (const x of v) stack.push(x); }
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) { total += k.length + 4; stack.push(x); }
    }
    if (total > cap) return total;
  }
  return total;
}
export const importFileTooLarge = (bytes: number): boolean =>
  Number.isFinite(bytes) && bytes > MAX_IMPORT_FILE_BYTES;
export const importTooLargeMessage = (bytes: number): string =>
  `الملف كبير جداً (${Math.round(bytes / 1024 / 1024)} ميجا) — الحد الأقصى ${MAX_IMPORT_FILE_BYTES / 1024 / 1024} ميجا. ده غالباً مش ملف نسخة من البرنامج.`;

/** قيمة رقمية أو null — النص الرقمي مقبول (بيتحوّل قبل الحفظ)، والفاصلة الألفية بتتشال */
const DECIMAL_TEXT = /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?$/;
export function parseImportNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!DECIMAL_TEXT.test(t)) return null;
  const n = Number(t.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}
function numOrNull(v: unknown): number | null {
  if (v == null || v === '') return null;
  return parseImportNumber(v);
}
/** عرض قيمة مرفوضة بلا كلمات إنجليزية خام (Infinity/NaN) */
export const importValueLabel = (v: unknown): string =>
  (typeof v === 'number' && !Number.isFinite(v)) || String(v) === 'Infinity' || String(v) === '-Infinity'
    ? 'رقم كبير جدًا' : String(v);

/** تسامح قرش واحد في مطابقة إجمالي مستند بمجموع بنوده (تقريب البنود) */
const TOTAL_TOLERANCE = 0.01;
function checkTotalMatches(
  problems: ImportProblem[], path: string, label: string,
  declared: number | null, computed: number | null
) {
  if (declared == null || computed == null) return;
  if (Math.abs(declared - computed) > TOTAL_TOLERANCE + 1e-9) {
    problems.push({
      path,
      message: `${label}: الإجمالي المكتوب (${declared}) مش مجموع بنوده (${Math.round(computed * 100) / 100}) — الفرق أكبر من قرش`
    });
  }
}
/** رقم مكتوب كنص مقبول للقراءة فقط لو كان رقم فعلاً — بيتحوّل لرقم قبل الحفظ */
export const isNumericLike = (v: unknown): boolean => parseImportNumber(v) != null;

/**
 * D-16 (المراجع): المبلغ السالب كان بيعدّي ويتخزن (فاتورة −٣٠٠ «تم الاستيراد بنجاح»).
 */
function needNonNegative(problems: ImportProblem[], row: any, path: string, field: string, label: string) {
  const v = row?.[field];
  if (v == null) return;
  const n = parseImportNumber(v);
  if (n != null && n < 0) problems.push({ path: `${path}.${field}`, message: `${label} سالب (${n}) — مرفوض` });
}

function needNumber(problems: ImportProblem[], row: any, path: string, field: string, label: string) {
  const v = row?.[field];
  // B1/M-032: null الصريح في حقل فلوس/كمية مش «غائب» — كان بيعدّي
  // ويتصفّر بصمت في الحسابات (رصيد افتتاحي/إجمالي فاتورة يختفي).
  // الرفض صريح وبيسمّي الحقل؛ الغائب فعلاً (ملف قديم) لسه مقبول هنا،
  // والح fields المطلوبة غيابها بيترفض في needRequiredMoney تحت.
  // الاستثناء الوحيد تكلفة مجهولة صريحة ودي بتعدّي على needRequiredNonNegative
  // بـallowNull مش هنا.
  if (v === null) {
    problems.push({ path: `${path}.${field}`, message: `${label}: القيمة null — حقل فلوس فاضي بيتصفّر بصمت، مرفوض` });
    return;
  }
  if (v === undefined) return;
  if (!isNumericLike(v)) problems.push({ path: `${path}.${field}`, message: `${label} «${importValueLabel(v)}» مش ${MONEY}` });
}

/** B1/M-032: حقل فلوس مطلوب — غيابه أو null رفض صريح باسمه */
function needRequiredMoney(problems: ImportProblem[], row: any, path: string, field: string, label: string) {
  const v = row?.[field];
  if (v == null || v === '') {
    problems.push({ path: `${path}.${field}`, message: `${label}: مفيش قيمة — حقل فلوس مطلوب فاضي بيتصفّر بصمت، مرفوض` });
    return;
  }
  if (!isNumericLike(v)) problems.push({ path: `${path}.${field}`, message: `${label} «${importValueLabel(v)}» مش ${MONEY}` });
}

/**
 * U-010: حقل بند بيحرّك مخزون/فلوس — الغياب نفسه مشكلة (بيبقى NaN بعدين)،
 * والسالب مرفوض. `allowNull` لتكلفة «غير معروفة» الصريحة (null مش صفر).
 */
function needRequiredNonNegative(
  problems: ImportProblem[], row: any, path: string, field: string, label: string,
  opts: { allowNull?: boolean } = {}
) {
  const v = row?.[field];
  if (v == null) {
    if (!opts.allowNull) problems.push({ path: `${path}.${field}`, message: `${label}: مفيش قيمة — الحقل الفاضي بيكسر الحساب` });
    return;
  }
  const n = numOrNull(v);
  if (n == null) { problems.push({ path: `${path}.${field}`, message: `${label} «${importValueLabel(v)}» مش ${MONEY}` }); return; }
  if (n < 0) problems.push({ path: `${path}.${field}`, message: `${label} سالب (${n}) — مرفوض` });
}

/**
 * R31 (A-06): تاريخ صف مستورد لازم يكون تاريخ حقيقي.
 * العيب المقاس: ملف فيه فاتورة بتاريخ «2026-13-01» كان بيتستورد زي ما هو،
 * والقوايم والتقارير بتترتب عليه غلط. الرسالة بتسمّي الصف بصاحبه (رقم الفاتورة
 * أو رقم الصف) عشان صاحب المتجر يلاقيه في الملف ويصلّحه.
 */
function needDate(problems: ImportProblem[], row: any, path: string, label: string) {
  const v = row?.date;
  if (v == null || v === '') {
    problems.push({ path: `${path}.date`, message: `${label}: مفيش تاريخ — التاريخ الفاضي بيكسر ترتيب القوايم` });
    return;
  }
  if (!normalizeDateStr(v)) {
    problems.push({ path: `${path}.date`, message: `${label}: التاريخ «${String(v)}» مش تاريخ حقيقي` });
  }
}

function needItems(problems: ImportProblem[], row: any, path: string, label: string) {
  // إصلاح المراجع (عيب ٣): بنود مش قائمة (نص/كائن/رقم) كانت بتنهار
  // TypeError إنجليزي خام عند المرور عليها — رفض مسمى بالعربي هنا،
  // والمرور تحت بيحرس بـitemsOf فمفيش انهيار في أي قسم متداخل.
  if (row?.items !== undefined && !Array.isArray(row.items)) {
    problems.push({ path: `${path}.items`, message: `${label}: البنود في الملف مش قائمة — شكل البنود تالف، مرفوض` });
    return;
  }
  if (!Array.isArray(row?.items) || row.items.length === 0) {
    problems.push({ path: `${path}.items`, message: `${label} بلا بنود — مفيش صنف واحد فيها` });
  }
}

/** بنود صف كقائمة آمنة للمرور — غير القائمة اتسمّت في needItems وترجع فاضية هنا */
function itemsOf(row: any): any[] {
  return Array.isArray(row?.items) ? row.items : [];
}

function rowName(row: any, index: number, label: string): string {
  const id = row?.number || row?.id;
  return id ? `${label} ${id}` : `${label} رقم ${index + 1}`;
}

/**
 * U-010: المطابقة بالاسم (remap) كانت بتحصل في storage **بعد** التحقق،
 * فملف معرّفاته شاردة لكن أسماؤه بتطابق واحد بالظبط — قابل للإصلاح —
 * كان بيترفض في المعاينة قبل ما يوصل للإصلاح. هنا بنفس قاعدة
 * `remapOrphanIds` في storage بالحرف (معرّف موجود مايتلمسش، واسم
 * بيطابق واحد بالظبط بس بيتصلّح) على **نسخة** من الصفوف المتأثرة،
 * فالتحقق بيحكم على الشكل اللي هيتخزن فعلاً، والأصل ما بيتعدّلش.
 * طلب للمنسق/storage: توحيد التنفيذين في مكان واحد ونداء remap قبل
 * validate هناك، وساعتها النسخة دي تبقى بلا أثر.
 */

/**
 * 1.7.50 (sim-500): أسماء خارجية/قديمة لنفس البيانات كانت بتضيع أو تتكرر:
 * - قسم أول المدة `openingInventoryDocs` بدل الداخلي `openingStockDocs`
 *   كان بيعدّي كقسم مجهول فتختفي مستنداته بصمت عند الاستيراد.
 * - دفعة مندوب مربوطة بـ`stockReceiptId` بدل `receiptId`: التحقق كان
 *   بيقبل الاسمين، لكن ترحيل paidAmount القديم كان بيقرا receiptId بس
 *   فيولّد دفعة legacy مكررة بنفس المبلغ (sim-500: 478604.27 مرتين).
 * القاعدة الجذرية: التوحيد مرة واحدة عند حدود الاستيراد/التحميل،
 * والتعارض بين الاسمين رفض مسمّى — لا تخمين ولا عدّ مزدوج.
 */
export function importAliasProblems(input: any): ImportProblem[] {
  const problems: ImportProblem[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return problems;
  for (const key of ['openingInventoryDocs', 'openingInventoryAdjustments']) {
    if (input[key] !== undefined && !Array.isArray(input[key])) {
      problems.push({ path: key, message: `قسم مستندات أول المدة في الملف مش قائمة — شكل القسم تالف، مرفوض` });
    }
  }
  const checkLink = (rows: any, section: string, label: string) => {
    if (!Array.isArray(rows)) return;
    rows.forEach((row: any, i: number) => {
      const a = row?.receiptId == null ? '' : String(row.receiptId);
      const b = row?.stockReceiptId == null ? '' : String(row.stockReceiptId);
      if (a && b && a !== b) {
        problems.push({ path: `${section}[${i}].stockReceiptId`,
          message: `${label} مربوط باستلامين مختلفين في نفس الصف («${a}» و«${b}») — مرفوض لحد ما يتصلّح الربط` });
      }
    });
  };
  checkLink(input.payments, 'payments', 'دفعة');
  checkLink(input.representativeReturns, 'representativeReturns', 'مرتجع مندوب');
  checkLink(input.inventoryLayers, 'inventoryLayers', 'طبقة مخزون');
  // تسوية أول مدة منفصلة بلا مستند معروف: لا تُخمَّن ولا تُبتلع بصمت
  const docs = [
    ...(Array.isArray(input.openingStockDocs) ? input.openingStockDocs : []),
    ...(Array.isArray(input.openingInventoryDocs) ? input.openingInventoryDocs : [])
  ];
  const docIds = new Set(docs.map((d: any) => String(d?.id ?? '')));
  if (Array.isArray(input.openingInventoryAdjustments)) {
    input.openingInventoryAdjustments.forEach((adj: any, i: number) => {
      const ref = adj?.docId ?? adj?.openingDocId ?? adj?.openingStockDocId ?? adj?.openingInventoryDocId;
      if (!ref || !docIds.has(String(ref))) {
        problems.push({ path: `openingInventoryAdjustments[${i}]`,
          message: `تسوية أول مدة مش مربوطة بمستند أول مدة موجود في الملف — مرفوضة بدل ما تضيع أو تتخمّن` });
      }
    });
  }
  return problems;
}

export function normalizeImportAliases(input: any): any {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const d: any = { ...input };
  const canonLink = (rows: any) => Array.isArray(rows) ? rows.map((row: any) => {
    if (!row || typeof row !== 'object') return row;
    const ref = row.receiptId ?? row.stockReceiptId;
    if (ref == null || ref === '') return row;
    const { stockReceiptId: _alias, ...rest } = row;
    return { ...rest, receiptId: ref };
  }) : rows;
  d.payments = canonLink(d.payments);
  d.representativeReturns = canonLink(d.representativeReturns);
  d.inventoryLayers = canonLink(d.inventoryLayers);
  // قسم أول المدة بالاسم الخارجي: يندمج في الداخلي، والمكرر حرفيًا مرة واحدة
  const aliasDocs = Array.isArray(d.openingInventoryDocs) ? d.openingInventoryDocs : null;
  if (aliasDocs) {
    const base = Array.isArray(d.openingStockDocs) ? d.openingStockDocs : [];
    const seen = new Set(base.map((x: any) => JSON.stringify(x)));
    d.openingStockDocs = [...base, ...aliasDocs.filter((x: any) => !seen.has(JSON.stringify(x)))];
    delete d.openingInventoryDocs;
  }
  // تسويات منفصلة مربوطة بمستند: تدخل adjustments بتاعته (نفس الشكل الداخلي)
  if (Array.isArray(d.openingInventoryAdjustments)) {
    const adjs = d.openingInventoryAdjustments;
    if (adjs.length && Array.isArray(d.openingStockDocs)) {
      d.openingStockDocs = d.openingStockDocs.map((doc: any) => {
        const mine = adjs.filter((a: any) =>
          String(a?.docId ?? a?.openingDocId ?? a?.openingStockDocId ?? a?.openingInventoryDocId ?? '') === String(doc?.id ?? ''));
        if (!mine.length) return doc;
        const existing = Array.isArray(doc.adjustments) ? doc.adjustments : [];
        const seen = new Set(existing.map((x: any) => JSON.stringify(x)));
        const add = mine
          .map((a: any) => { const { docId, openingDocId, openingStockDocId, openingInventoryDocId, ...rest } = a; return rest; })
          .filter((x: any) => !seen.has(JSON.stringify(x)));
        return { ...doc, adjustments: [...existing, ...add] };
      });
    }
    // الفاضية/المربوطة اتستهلكت؛ غير المربوطة يرفضها importAliasProblems قبل الحفظ
    if (!adjs.length || Array.isArray(d.openingStockDocs)) delete d.openingInventoryAdjustments;
  }
  // ترميم ربط تسوية بفاتورة عميل تاني أو بتاريخ قبلها (ملفات خارجية
  // ربطت عشوائيًا): الربط يسقط والتسوية تفضل بمبلغها وعميلها — خصم
  // الرصيد كما هو، وبلا أثر متناقض على متبقي فاتورة غير صاحبها.
  // رفض الملف كله كان يضيّع 20 ألف فاتورة سليمة عشان ربط غلط.
  if (Array.isArray(d.customerSettlements) && Array.isArray(d.invoices)) {
    const invById = new Map<string, any>(d.invoices.map((inv: any) => [String(inv?.id), inv]));
    let repaired = 0;
    d.customerSettlements = d.customerSettlements.map((s: any) => {
      if (!s?.invoiceId) return s;
      const inv = invById.get(String(s.invoiceId));
      if (!inv) return s; // يتيم: التحقق يرفضه بالاسم
      const cross = String(inv.customerId) !== String(s.customerId);
      const early = s?.date && inv?.date && String(s.date).slice(0, 10) < String(inv.date).slice(0, 10);
      if (cross || early) {
        repaired++;
        const { invoiceId: _i, invoiceNumber: _n, ...rest } = s;
        return rest;
      }
      if (s.invoiceNumber != null && String(s.invoiceNumber) !== String(inv.number ?? '')) {
        repaired++;
        return { ...s, invoiceNumber: String(inv.number ?? '') };
      }
      return s;
    });
    if (repaired) d.__settlementLinksRepaired = repaired;
  }
  return d;
}

function remappedForValidation(d: any): any {
  const norm = (v: any) => String(v || '').trim().replace(/\s+/g, ' ');
  const pick = (list: any[], id: any, name: any): any => {
    if (id && list.some((x: any) => x?.id === id)) return id;
    const wanted = norm(name);
    if (!wanted) return id;
    const matches = list.filter((x: any) => norm(x?.name) === wanted);
    return matches.length === 1 ? matches[0].id : id;
  };
  const customers = Array.isArray(d.customers) ? d.customers : [];
  const reps = Array.isArray(d.representatives) ? d.representatives : [];
  const fix = (rows: any, list: any[], idField: string, nameField: string) =>
    Array.isArray(rows)
      ? rows.map((row: any) => {
          if (!row || typeof row !== 'object') return row;
          const next = pick(list, row[idField], row[nameField]);
          return next && next !== row[idField] ? { ...row, [idField]: next } : row;
        })
      : rows;
  return {
    ...d,
    invoices: fix(d.invoices, customers, 'customerId', 'customerName'),
    returns: fix(d.returns, customers, 'customerId', 'customerName'),
    collections: fix(d.collections, customers, 'customerId', 'customerName'),
    customerSettlements: fix(d.customerSettlements, customers, 'customerId', 'customerName'),
    stockReceipts: fix(d.stockReceipts, reps, 'representativeId', 'representativeName'),
    representativeReturns: fix(d.representativeReturns, reps, 'representativeId', 'representativeName'),
    payments: fix(d.payments, reps, 'representativeId', 'representativeName')
  };
}

/**
 * يرجّع قائمة المشاكل. قائمة فاضية = الملف سليم من ناحية الأرقام والبنود.
 * بيتنادى من المعاينة (قبل أي كتابة) ومن الاستيراد الفعلي.
 */
export function validateImportData(input: any): ImportProblem[] {
  const problems: ImportProblem[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return [{ path: '(الملف)', message: 'الملف مش كائن بيانات صالح' }];
  }
  // حد الحجم الاحتياطي بتقدير بلا إعادة تسلسل (الشاشة بتفحص قبل القراءة)
  const approxBytes = approxSerializedBytes(input, MAX_IMPORT_FILE_BYTES);
  if (importFileTooLarge(approxBytes)) {
    return [{ path: '(الملف)', message: importTooLargeMessage(approxBytes) }];
  }
  // B1/M-029: قسم غائب = يفضل زي ما هو عند الاستيراد (D-05) — ملف
  // مصروفات بس بلا عملاء صالح. الحاضر بشكل غلط، أو ملف بلا أي قسم، مرفوض.
  if (input.customers !== undefined && !Array.isArray(input.customers)) {
    return [{ path: 'customers', message: 'قائمة العملاء في الملف مش قائمة' }];
  }
  problems.push(...importAliasProblems(input));
  // مفاتيح تسميم النماذج الأولية مرفوضة بالاسم أينما ظهرت (PH-18)
  {
    const stack: any[] = [input]; const seen = new Set<any>(); let guard = 0;
    while (stack.length && guard++ < 200000) {
      const v = stack.pop();
      if (!v || typeof v !== 'object' || seen.has(v)) continue;
      seen.add(v);
      for (const k of Object.keys(v)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
          problems.push({ path: k, message: `الملف فيه مفتاح خاص «${k}» — مرفوض لحماية البيانات` });
        } else stack.push(v[k]);
      }
    }
  }
  input = normalizeImportAliases(input);
  const anySection = ['customers', 'products', 'invoices', 'representatives', 'collections',
    'returns', 'stockReceipts', 'payments', 'expenses', 'representativeReturns',
    'openingStockDocs', 'inventoryLayers', 'stockMovements', 'auditLogs', 'customerSettlements', 'requestLedger']
    .some(k => Array.isArray(input[k]));
  if (!anySection) {
    return [{ path: '(الملف)', message: 'الملف لا يحتوي أي قسم بيانات' }];
  }
  const remapped = remappedForValidation(input);
  // إصلاح المراجع (عيب ٣) بنفس المنطق على مستوى الأقسام: قسم حاضر
  // بشكل مش قائمة (نص/كائن/رقم) رفض مسمى بالعربي وبيتعامل كفاضي في
  // باقي الفحص — مفيش انهيار إنجليزي خام من أي شكل متداخل أو قسمي.
  const SECTION_KEYS = ['customers', 'products', 'invoices', 'representatives',
    'collections', 'returns', 'stockReceipts', 'payments', 'stockMovements',
    'inventoryLayers', 'openingStockDocs', 'representativeReturns',
    'auditLogs', 'expenses', 'customerSettlements', 'requestLedger'];
  const d: any = { ...remapped };
  for (const key of SECTION_KEYS) {
    if (d[key] !== undefined && !Array.isArray(d[key])) {
      problems.push({
        path: key,
        message: `قسم ${sectionLabelAr(key)} في الملف مش قائمة — شكل القسم تالف، مرفوض`
      });
      d[key] = [];
    }
  }

  // مجموعات المعرّفات — بيستخدمها فحص الروابط اليتيمة (D-06)
  const productIds = new Set(((d.products || []) as any[]).map((p2: any) => String(p2?.id ?? '')));
  // قسم الأصناف غائب = بيُبقى الحالي عند الاستيراد، فغياب الصنف من الملف
  // وحده مش يتيم. أما طبقة بلا productId أصلاً فهي قيمة شبحية في كل حال.
  const productsInFile = Array.isArray(input.products);
  const productOrphan = (id: any) => productsInFile && !!id && !productIds.has(String(id));
  const repIds = new Set(((d.representatives || []) as any[]).map((r2: any) => String(r2?.id ?? '')));
  // قسم المندوبين غائب من الملف = بيُبقى الحالي عند الاستيراد، فالربط
  // مايتحكمش عليه من الملف وحده. حاضر (حتى لو فاضي) = الحكم منه.
  const repsInFile = Array.isArray(input.representatives);
  const repOrphan = (id: any) => repsInFile && !!id && !repIds.has(String(id));
  const receiptIds = new Set(((d.stockReceipts || []) as any[]).map((s2: any) => String(s2?.id ?? '')));

  // D-06 (المراجع): معرّفات مكررة وروابط يتيمة ومبالغ سالبة كانت بتعدّي بصمت
  // ورسالة «تم الاستيراد بنجاح» — يعني بيانات مكسورة تدخل وتظهر كأنها سليمة.
  {
    const ID_LISTS: Array<[string, string]> = [
      ['customers', 'عميل'], ['products', 'صنف'], ['invoices', 'فاتورة'], ['collections', 'تحصيل'],
      ['customerSettlements', 'تسوية عميل'],
      ['returns', 'مرتجع'], ['stockReceipts', 'استلام'], ['payments', 'دفعة'], ['representatives', 'مندوب'],
      ['inventoryLayers', 'طبقة مخزون']
    ];
    // E986 (محاكاة عكسية): أقسام كانت بره فحص التكرار — معرّف مكرر في
    // المصروفات/مرتجعات المندوبين/حركات المخزون/أول المدة/سجل التدقيق كان
    // بيعدّي الاستيراد بصمت. هنا التكرار بس هو المشكلة؛ غياب المعرّف في
    // ملف قديم مقبول (لا نكسر استرجاع نسخ قديمة بلا معرّفات في السجل).
    const DUP_ONLY_LISTS: Array<[string, string]> = [
      ['expenses', 'مصروف'], ['representativeReturns', 'مرتجع مندوب'],
      ['stockMovements', 'حركة مخزون'], ['openingStockDocs', 'مستند أول مدة'],
      ['auditLogs', 'سجل تدقيق']
    ];
    for (const [key, label] of DUP_ONLY_LISTS) {
      const rows = Array.isArray((d as any)[key]) ? (d as any)[key] : [];
      const seen = new Set<string>();
      rows.forEach((row: any, i: number) => {
        const id = row?.id == null ? '' : String(row.id);
        if (!id) return;
        const canonical = canonicalProductId(id);
        if (seen.has(canonical)) {
          problems.push({ path: `${key}[${i}]`, message: `${label} بمعرّف مكرر «${id}»` });
        } else seen.add(canonical);
      });
    }
    for (const [key, label] of ID_LISTS) {
      const rows = Array.isArray((d as any)[key]) ? (d as any)[key] : [];
      const seen = new Map<string, number>();
      rows.forEach((row: any, i: number) => {
        const id = row?.id == null ? '' : String(row.id);
        if (!id) { problems.push({ path: `${key}[${i}]`, message: `${label} بدون معرّف` }); return; }
        // معرّفان يختلفان بحالة الأحرف أو مسافات الطرف هما نفس
        // المعرّف — ازدواج صامت كان بيستقر بعد تصدير/إعادة استيراد.
        const canonical = canonicalProductId(id);
        if (seen.has(canonical)) {
          problems.push({ path: `${key}[${i}]`, message: `${label} بمعرّف مكرر «${id}» (أول مرة في ${key}[${seen.get(canonical)}])` });
        } else seen.set(canonical, i);
      });
    }
    const customerIds = new Set(((d.customers || []) as any[]).map(c => String(c?.id ?? '')));
    const invoiceIds = new Set(((d.invoices || []) as any[]).map(i2 => String(i2?.id ?? '')));
    // Band B/U-42: رقم فاتورة مكرر في الاستيراد كان بيعدّي (الفحص على
    // المعرّفات بس) فيبقى رقمان لنفس المستند والمطابقة بالأرقام تكذب.
    // رفض مسمى بالرقم والصفين — التوليد الطبيعي سليم بعدّاده، والاستيراد
    // ما يدخّلش تكراراً صامتاً. رقم فاضي قديم مقبول (بلا رقم أصلاً).
    {
      const byNumber = new Map<string, number>();
      ((d.invoices || []) as any[]).forEach((inv, i) => {
        const num = String(inv?.number ?? '').trim();
        if (!num) return;
        // إصلاح المراجع (عيب ٤): مفتاح المقارنة مطبّع (مسافات طرفية +
        // حالة أحرف) — «INV-1» و« inv-1 » نفس الرقم؛ المعروض زي ما هو.
        const key = num.toUpperCase();
        if (byNumber.has(key)) {
          problems.push({
            path: `invoices[${i}].number`,
            message: `رقم الفاتورة «${num}» مكرر في الملف (فاتورة رقم ${byNumber.get(key)! + 1} وفاتورة رقم ${i + 1}) — مرفوض`
          });
        } else byNumber.set(key, i);
      });
    }
    ((d.invoices || []) as any[]).forEach((inv, i) => {
      if (inv?.customerId && !customerIds.has(String(inv.customerId))) {
        problems.push({ path: `invoices[${i}]`, message: `${rowName(inv, i, 'فاتورة')}: العميل «${inv.customerId}» مش موجود في قائمة العملاء` });
      }
    });
    ((d.collections || []) as any[]).forEach((c, i) => {
      const amt = Number(c?.amount);
      if (Number.isFinite(amt) && amt < 0) {
        problems.push({ path: `collections[${i}]`, message: `${rowName(c, i, 'تحصيل')}: مبلغ سالب (${amt})` });
      }
      if (c?.invoiceId && !invoiceIds.has(String(c.invoiceId))) {
        problems.push({ path: `collections[${i}]`, message: `${rowName(c, i, 'تحصيل')}: مربوط بفاتورة مش موجودة «${c.invoiceId}»` });
      }
      if (c?.customerId && !customerIds.has(String(c.customerId))) {
        problems.push({ path: `collections[${i}]`, message: `${rowName(c, i, 'تحصيل')}: العميل «${c.customerId}» مش موجود` });
      }
    });
    const invoiceById = new Map(((d.invoices || []) as any[]).map((inv: any) => [String(inv?.id), inv]));
    ((d.customerSettlements || []) as any[]).forEach((s, i) => {
      // نفس بوابة المتجر وباقي فلوس الاستيراد: فاصلة آلاف مقبولة،
      // خانتان عشريتان بس، وسقف المليار — لا كسور قرش تدخل الرصيد.
      const amt = parseImportNumber(s?.amount);
      if (amt == null || amt <= 0) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, 'تسوية عميل')}: مبلغ التسوية لازم يكون أكبر من صفر (${s?.amount})` });
      } else if (Math.abs(amt * 100 - Math.round(amt * 100)) > 0.0001) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, 'تسوية عميل')}: مبلغ التسوية بخانتين عشريتين بس (${s?.amount})` });
      } else if (amt > 1_000_000_000) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, 'تسوية عميل')}: مبلغ التسوية فوق الحد المسموح (${s?.amount})` });
      }
      if (!s?.customerId || !customerIds.has(String(s.customerId))) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, 'تسوية عميل')}: العميل «${s?.customerId ?? ''}» مش موجود` });
      }
      if (s?.invoiceId && !invoiceIds.has(String(s.invoiceId))) {
        problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, 'تسوية عميل')}: مربوطة بفاتورة مش موجودة «${s.invoiceId}»` });
      } else if (s?.invoiceId) {
        const inv = invoiceById.get(String(s.invoiceId));
        // ربط بفاتورة عميل تاني: أثر مزدوج متناقض (رصيد واحد ومتبقي آخر)
        if (inv && String(inv.customerId) !== String(s.customerId)) {
          problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, 'تسوية عميل')}: مربوطة بفاتورة عميل تاني — الربط لازم يكون لفاتورة نفس العميل` });
        }
        if (inv && s?.invoiceNumber != null && String(s.invoiceNumber) !== String(inv.number ?? '')) {
          problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, 'تسوية عميل')}: رقم الفاتورة المربوطة (${s.invoiceNumber}) مش مطابق لرقمها الحقيقي (${inv.number})` });
        }
        if (inv && s?.date && inv?.date && String(s.date).slice(0, 10) < String(inv.date).slice(0, 10)) {
          problems.push({ path: `customerSettlements[${i}]`, message: `${rowName(s, i, 'تسوية عميل')}: تاريخ التسوية قبل تاريخ فاتورتها المربوطة` });
        }
      }
    });
    ((d.returns || []) as any[]).forEach((r, i) => {
      if (r?.customerId && !customerIds.has(String(r.customerId))) {
        problems.push({ path: `returns[${i}]`, message: `${rowName(r, i, 'مرتجع')}: العميل «${r.customerId}» مش موجود` });
      }
      // B1/M-028: مرتجع **ملغي** فاتورته اتحذفت (invoiceDeleted) بيبقى في
      // السجل بقرار المالك — استرجاع النسخة لازم يقبله. الساري اليتيم
      // لسه مرفوض، والملغي بلا علم الحذف لسه مرفوض (فساد مش مسار برنامج).
      if (r?.invoiceId && !invoiceIds.has(String(r.invoiceId))
        && !(r.cancelledAt && r.invoiceDeleted)) {
        problems.push({ path: `returns[${i}]`, message: `${rowName(r, i, 'مرتجع')}: مربوط بفاتورة مش موجودة «${r.invoiceId}»` });
      }
    });
  }

  (d.invoices || []).forEach((inv: any, i: number) => {
    const path = `invoices[${i}]`;
    const label = rowName(inv, i, 'فاتورة');
    needDate(problems, inv, path, label);
    needItems(problems, inv, path, label);
    for (const f of ['subtotal', 'discount', 'paid']) needNumber(problems, inv, path, f, `${label}: ${fieldAr(f)}`);
    needRequiredMoney(problems, inv, path, 'total', `${label}: الإجمالي`);
    for (const f of ['subtotal', 'discount', 'total', 'paid']) needNonNegative(problems, inv, path, f, `${label}: ${fieldAr(f)}`);
    itemsOf(inv).forEach((it: any, j: number) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}، بند ${j + 1}`;
      // U-010: كمية/إجمالي بند سالب (أو كمية غائبة) كان بيعدّي — الفحص
      // كان على السعر وإجمالي الفاتورة بس، فبند −٢×١٠٠ بيدخل وينقّص مخزون بالسالب.
      needRequiredNonNegative(problems, it, ip, 'quantity', `${il}: الكمية`);
      needRequiredNonNegative(problems, it, ip, 'unitPrice', `${il}: السعر`);
      needNumber(problems, it, ip, 'total', `${il}: الإجمالي`);
      needNonNegative(problems, it, ip, 'total', `${il}: الإجمالي`);
      // إجمالي البند نفسه = كمية×سعر (بتسامح قرش للتقريب) — بند بإجمالي
      // مخالف كان بيحرّك subtotal برقم والمخزون بكمية تانية.
      {
        const q = numOrNull(it?.quantity); const pr = numOrNull(it?.unitPrice); const t = numOrNull(it?.total);
        if (q != null && pr != null && t != null) {
          checkTotalMatches(problems, `${ip}.total`, il, t, q * pr);
        }
      }
      // D-06e: سطر فاتورة بيشاور على صنف مش موجود — البيع بيتسجل باسم بلا صنف،
      // فالمخزون ماينقصش والتقييم بيغلط.
      if (productOrphan(it?.productId)) {
        problems.push({ path: `${ip}.productId`, message: `${il}: الصنف «${it.productId}» مش موجود في قائمة الأصناف` });
      }
    });
    // U-010: مطابقة إجمالي الفاتورة ببنودها (بتسامح قرش). إجمالي مكتوب
    // غير مجموع البنود كان بيعدّي، فالرصيد والتقارير بيقراوا رقمين مختلفين.
    {
      const items: any[] = Array.isArray(inv?.items) ? inv.items : [];
      const lineValues = items.map((it: any) => {
        const t = numOrNull(it?.total);
        if (t != null) return t;
        const q = numOrNull(it?.quantity); const p = numOrNull(it?.unitPrice);
        return q != null && p != null ? q * p : null;
      });
      const itemsSum = items.length && lineValues.every(v => v != null)
        ? lineValues.reduce((s: number, v: any) => s + v, 0) : null;
      const subtotal = numOrNull(inv?.subtotal);
      const discount = numOrNull(inv?.discount);
      const total = numOrNull(inv?.total);
      checkTotalMatches(problems, `${path}.subtotal`, `${label}: مجموع البنود`, subtotal, itemsSum);
      if (subtotal != null && discount != null && discount > subtotal + TOTAL_TOLERANCE + 1e-9) {
        problems.push({ path: `${path}.discount`, message: `${label}: الخصم (${discount}) أكبر من مجموع البنود (${subtotal})` });
      }
      const expectedTotal = subtotal != null
        ? subtotal - (discount ?? 0)
        : itemsSum != null ? itemsSum - (discount ?? 0) : null;
      checkTotalMatches(problems, `${path}.total`, label, total, expectedTotal);
    }
  });

  (d.returns || []).forEach((r: any, i: number) => {
    const path = `returns[${i}]`;
    const label = rowName(r, i, 'مرتجع');
    needDate(problems, r, path, label);
    needItems(problems, r, path, label);
    for (const f of ['totalCost', 'refundAmount', 'cashRefundOutstanding', 'cashRefundReturnedAmount']) needNumber(problems, r, path, f, `${label}: ${fieldAr(f)}`);
    needRequiredMoney(problems, r, path, 'total', `${label}: الإجمالي`);
    for (const f of ['total', 'totalCost', 'refundAmount', 'cashRefundOutstanding', 'cashRefundReturnedAmount']) needNonNegative(problems, r, path, f, `${label}: ${fieldAr(f)}`);
    // U-31: مردود + مستحق لا يتجاوزا الكاش المسترد أصلًا
    {
      const refund = numOrNull(r?.refundAmount);
      const returned = numOrNull(r?.cashRefundReturnedAmount);
      const outstanding = numOrNull(r?.cashRefundOutstanding);
      if (refund != null && returned != null && outstanding != null
        && returned + outstanding > refund + 0.01) {
        problems.push({ path: `${path}.cashRefundReturnedAmount`,
          message: `${label}: المردود (${returned}) + المستحق (${outstanding}) أكبر من الكاش المسترد (${refund})` });
      }
      if (r?.cashRefundReviewNeeded != null && typeof r.cashRefundReviewNeeded !== 'boolean') {
        problems.push({ path: `${path}.cashRefundReviewNeeded`, message: `${label}: علم مراجعة الكاش لازم يكون صح/غلط` });
      }
    }
    itemsOf(r).forEach((it: any, j: number) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}، بند ${j + 1}`;
      // U-010: نفس ثغرة بنود الفاتورة — كمية/إجمالي مرتجع سالب، وبند على
      // صنف يتيم (المخزون بيرجع لصنف مش موجود)، كانوا بيعدّوا.
      needRequiredNonNegative(problems, it, ip, 'quantity', `${il}: الكمية`);
      needRequiredNonNegative(problems, it, ip, 'unitPrice', `${il}: السعر`);
      needNumber(problems, it, ip, 'total', `${il}: الإجمالي`);
      needNonNegative(problems, it, ip, 'total', `${il}: الإجمالي`);
      if (productOrphan(it?.productId)) {
        problems.push({ path: `${ip}.productId`, message: `${il}: الصنف «${it.productId}» مش موجود في قائمة الأصناف` });
      }
    });
    // إجمالي المرتجع = مجموع بنوده بالبناء في البرنامج. (إجمالي البند نفسه
    // ممكن يفرق عن كمية×سعر بكسور تقريب الخصم، فالمطابقة على المجموع بس.)
    {
      const items: any[] = Array.isArray(r?.items) ? r.items : [];
      const lineValues = items.map((it: any) => {
        const t = numOrNull(it?.total);
        if (t != null) return t;
        const q = numOrNull(it?.quantity); const p = numOrNull(it?.unitPrice);
        return q != null && p != null ? q * p : null;
      });
      const itemsSum = items.length && lineValues.every(v => v != null)
        ? lineValues.reduce((s: number, v: any) => s + v, 0) : null;
      checkTotalMatches(problems, `${path}.total`, label, numOrNull(r?.total), itemsSum);
    }
  });

  (d.collections || []).forEach((c: any, i: number) => {
    const path = `collections[${i}]`;
    needDate(problems, c, path, rowName(c, i, 'تحصيل'));
    needRequiredMoney(problems, c, path, 'amount', `${rowName(c, i, 'تحصيل')}: المبلغ`);
    needNonNegative(problems, c, path, 'amount', `${rowName(c, i, 'تحصيل')}: المبلغ`);
  });

  (d.customerSettlements || []).forEach((s: any, i: number) => {
    const path = `customerSettlements[${i}]`;
    needDate(problems, s, path, rowName(s, i, 'تسوية عميل'));
    needRequiredMoney(problems, s, path, 'amount', `${rowName(s, i, 'تسوية عميل')}: المبلغ`);
  });

  (d.payments || []).forEach((p: any, i: number) => {
    const path = `payments[${i}]`;
    const label = rowName(p, i, 'دفعة');
    needRequiredMoney(problems, p, path, 'amount', `${label}: المبلغ`);
    // AGP-182 (r57): الدفعة السالبة كانت بتعدّي — دفعة «−٥٠٠» بتقلّل فلوس
    // المندوب بصامت وتخلي كشفه يخالف الواقع. نفس قاعدة التحصيل.
    needNonNegative(problems, p, path, 'amount', `${label}: المبلغ`);
    // D-06f: دفعة مربوطة باستلام مش موجود — كاش بيدخل على مستند وهمي
    if (repOrphan(p?.representativeId)) {
      problems.push({ path: `${path}.representativeId`, message: `${label}: المندوب «${p.representativeId}» مش موجود في قائمة المندوبين` });
    }
    const receiptRef = p?.stockReceiptId ?? p?.receiptId;
    if (receiptRef && !receiptIds.has(String(receiptRef))) {
      problems.push({ path: `${path}.stockReceiptId`, message: `${label}: الاستلام «${receiptRef}» مش موجود في قائمة الاستلامات` });
    }
  });

  (d.expenses || []).forEach((e: any, i: number) => {
    const path = `expenses[${i}]`;
    const label = rowName(e, i, 'مصروف');
    needDate(problems, e, path, label);
    needRequiredMoney(problems, e, path, 'amount', `${label}: المبلغ`);
    if (e && isNumericLike(e.amount) && Number(e.amount) <= 0) {
      problems.push({ path: `${path}.amount`, message: `${label}: المبلغ يجب أن يكون أكبر من صفر` });
    }
    if (!String(e?.category ?? '').trim()) {
      problems.push({ path: `${path}.category`, message: `${label}: التصنيف فارغ` });
    }
  });

  // D-06g: حركة مخزون على صنف مش موجود — الحركة بتعدّل رصيد صنف مالوش وجود
  const MOVEMENT_TYPES = new Set(['in', 'out', 'return_in', 'return_out', 'adjust', 'opening', 'opening_adjust']);
  (d.stockMovements || []).forEach((m: any, i: number) => {
    const path = `stockMovements[${i}]`;
    const label = rowName(m, i, 'حركة مخزون');
    if (productOrphan(m?.productId)) {
      problems.push({ path: `${path}.productId`, message: `${label}: الصنف «${m.productId}» مش موجود في قائمة الأصناف` });
    }
    // U-010: حركة بلا كمية/نوع/تاريخ كانت بتعدّي — كمية الحركة في البرنامج
    // دايماً قيمة مطلقة والاتجاه في النوع، فالسالب/الغائب/النوع الغريب فساد.
    needRequiredNonNegative(problems, m, path, 'quantity', `${label}: الكمية`);
    if (!MOVEMENT_TYPES.has(String(m?.type ?? ''))) {
      problems.push({ path: `${path}.type`, message: `${label}: نوع الحركة «${String(m?.type ?? '')}» مش معروف` });
    }
    needDate(problems, m, path, label);
  });

  (d.stockReceipts || []).forEach((s: any, i: number) => {
    const path = `stockReceipts[${i}]`;
    const label = rowName(s, i, 'استلام');
    needDate(problems, s, path, label);
    needItems(problems, s, path, label);
    if (repOrphan(s?.representativeId)) {
      problems.push({ path: `${path}.representativeId`, message: `${label}: المندوب «${s.representativeId}» مش موجود في قائمة المندوبين` });
    }
    // R21: الحقول المخزَّنة اللي كانت بتتكتب `as any` بقت مفحوصة كأرقام
    for (const f of ['totalValue', 'paidAmount', 'costUnknownQty', 'overpaidGap']) needNumber(problems, s, path, f, `${label}: ${fieldAr(f)}`);
    // U-010: totalValue/paidAmount السالبة كانت بتعدّي (فحص رقم بس) —
    // استلام بقيمة سالبة بيقلب رصيد المندوب والتقييم.
    for (const f of ['totalValue', 'paidAmount', 'costUnknownQty', 'overpaidGap']) needNonNegative(problems, s, path, f, `${label}: ${fieldAr(f)}`);
    // D-06c: بند استلام بيشاور على صنف مش موجود في الملف — كان بيعدّي،
    // والبضاعة بتتسجل باسم بلا صنف فالتقييم والرصيد بيحسبوها صفر.
    itemsOf(s).forEach((it: any, j: number) => {
      const pid = it?.productId;
      if (productOrphan(pid)) {
        problems.push({ path: `${path}.items[${j}].productId`, message: `${label}، بند ${j + 1}: الصنف «${pid}» مش موجود في قائمة الأصناف` });
      }
    });
    itemsOf(s).forEach((it: any, j: number) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}، بند ${j + 1}`;
      // U-010: كمية بند استلام سالبة/غائبة كانت بتعدّي. التكلفة null =
      // «غير معروفة» صريحة ومسموحة، والسالبة مرفوضة (D-06b).
      needRequiredNonNegative(problems, it, ip, 'quantity', `${il}: الكمية`);
      needRequiredNonNegative(problems, it, ip, 'unitCost', `${il}: سعر الشراء`, { allowNull: true });
    });
    // إجمالي الاستلام = مجموع كمية×تكلفة بنوده بالبناء (المجهول تكلفته صفر
    // في الإجمالي المعروف)، فالمطابقة بتسامح قرش.
    {
      const items: any[] = Array.isArray(s?.items) ? s.items : [];
      const lineValues = items.map((it: any) => {
        const q = numOrNull(it?.quantity);
        if (q == null) return null;
        return q * (numOrNull(it?.unitCost) ?? 0);
      });
      const itemsSum = items.length && lineValues.every(v => v != null)
        ? lineValues.reduce((sum: number, v: any) => sum + v, 0) : null;
      checkTotalMatches(problems, `${path}.totalValue`, label, numOrNull(s?.totalValue), itemsSum);
    }
  });

  (d.representativeReturns || []).forEach((r: any, i: number) => {
    const path = `representativeReturns[${i}]`;
    const label = rowName(r, i, 'مرتجع مندوب');
    needDate(problems, r, path, label);
    needItems(problems, r, path, label);
    // D-06d: مرتجع مندوب مربوط باستلام أو مندوب مش موجود — كان بيعدّي،
    // فالبضاعة بترجع لمندوب مش في القايمة والرصيد بيتحسب على مستند وهمي.
    if (repOrphan(r?.representativeId)) {
      problems.push({ path: `${path}.representativeId`, message: `${label}: المندوب «${r.representativeId}» مش موجود في قائمة المندوبين` });
    }
    const receiptRef = r?.receiptId ?? r?.stockReceiptId;
    if (receiptRef && !receiptIds.has(String(receiptRef))) {
      problems.push({ path: `${path}.receiptId`, message: `${label}: الاستلام «${receiptRef}» مش موجود في قائمة الاستلامات` });
    }
    needNumber(problems, r, path, 'totalValue', `${label}: الإجمالي`);
    needNumber(problems, r, path, 'totalCost', `${label}: التكلفة`);
    // U-010: إجمالي/تكلفة مرتجع مندوب سالبة، وبنوده بلا أي فحص رقمي أو
    // يتيم صنف — كانت بتعدّي كلها (الفحص كان على الربط بس).
    needNonNegative(problems, r, path, 'totalValue', `${label}: الإجمالي`);
    needNonNegative(problems, r, path, 'totalCost', `${label}: التكلفة`);
    needNonNegative(problems, r, path, 'costUnknownQty', `${label}: كمية التكلفة غير المعروفة`);
    itemsOf(r).forEach((it: any, j: number) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}، بند ${j + 1}`;
      needRequiredNonNegative(problems, it, ip, 'quantity', `${il}: الكمية`);
      needNonNegative(problems, it, ip, 'unitPrice', `${il}: السعر`);
      needNonNegative(problems, it, ip, 'unitCost', `${il}: التكلفة`);
      if (productOrphan(it?.productId)) {
        problems.push({ path: `${ip}.productId`, message: `${il}: الصنف «${it.productId}» مش موجود في قائمة الأصناف` });
      }
    });
    // الإجمالي = مجموع كمية×سعر البنود بالبناء — بس لو كل بند له سعر
    // (ملف قديم بلا أسعار بنود مايتخمنش إجماليه).
    {
      const items: any[] = Array.isArray(r?.items) ? r.items : [];
      const lineValues = items.map((it: any) => {
        const q = numOrNull(it?.quantity);
        const p = numOrNull(it?.unitPrice) ?? numOrNull(it?.unitCost);
        return q != null && p != null ? q * p : null;
      });
      const itemsSum = items.length && lineValues.every(v => v != null)
        ? lineValues.reduce((sum: number, v: any) => sum + v, 0) : null;
      checkTotalMatches(problems, `${path}.totalValue`, label, numOrNull(r?.totalValue), itemsSum);
    }
  });

  // E96: سطر فاضي (null) في الملف مايتقبلش في أي قسم. كان بيعدي المعاينة
  // والقاعدة الاتنين، وبيتخزن كصف فاضي وسط البيانات — نفس الكذبة بحجم أصغر.
  for (const section of ['customers', 'products', 'invoices', 'returns', 'collections',
    'payments', 'stockReceipts', 'representativeReturns', 'stockMovements', 'inventoryLayers', 'auditLogs',
    'openingStockDocs', 'expenses', 'customerSettlements', 'requestLedger']) {
    (d[section] || []).forEach((row: any, i: number) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        problems.push({ path: `${section}[${i}]`, message: `${sectionLabelAr(section)}: سطر رقم ${i + 1} فاضي (مش كائن بيانات)` });
      }
    });
  }

  (d.openingStockDocs || []).forEach((doc: any, i: number) => {
    const path = `openingStockDocs[${i}]`;
    const label = rowName(doc, i, 'بضاعة أول المدة');
    if (doc?.lines !== undefined && !Array.isArray(doc.lines)) {
      problems.push({ path: `${path}.lines`, message: `${label}: سطور أول المدة في الملف مش قائمة — شكل السطور تالف، مرفوض` });
    } else if ((!Array.isArray(doc?.lines) || doc.lines.length === 0) && doc?.status !== 'draft' && doc?.status !== 'cancelled') {
      // مسودة أول مدة فارغة لا تمنع استيراد النسخة الشاملة (عيب حرج PDF-1)؛
      // المعتمد بلا سطور يفضل مرفوضًا لأنه حرّك مخزونًا بلا أصل.
      problems.push({ path: `${path}.lines`, message: `${label} بلا سطور — مفيش صنف واحد فيها` });
    }
    if (doc?.adjustments !== undefined && !Array.isArray(doc.adjustments)) {
      problems.push({ path: `${path}.adjustments`, message: `${label}: تسويات أول المدة في الملف مش قائمة — شكل التسويات تالف، مرفوض` });
    }
    for (const f of ['approvedValue']) needNumber(problems, doc, path, f, `${label}: ${fieldAr(f)}`);
    // U-010: approvedValue/تكلفة سطر سالبة ويتامى سطور أول المدة كانت
    // بتعدّي. productId الفاضي = سطر مسودة لسه ما اتربطش (مش يتيم)،
    // وunitCost null = تكلفة غير معروفة صريحة.
    needNonNegative(problems, doc, path, 'approvedValue', `${label}: القيمة المعتمدة`);
    needNonNegative(problems, doc, path, 'approvedUnknownLines', `${label}: سطور التكلفة غير المعروفة`);
    const checkOpeningLine = (it: any, ip: string, il: string) => {
      needRequiredMoney(problems, it, ip, 'quantity', `${il}: الكمية`);
      needRequiredNonNegative(problems, it, ip, 'unitCost', `${il}: التكلفة`, { allowNull: true });
      if (it && it.quantity != null && isNumericLike(it.quantity) && Number(it.quantity) <= 0) {
        problems.push({ path: `${ip}.quantity`, message: `${il}: الكمية يجب أن تكون أكبر من صفر` });
      }
      if (productOrphan(it?.productId)) {
        problems.push({ path: `${ip}.productId`, message: `${il}: الصنف «${it.productId}» مش موجود في قائمة الأصناف` });
      }
      if (repOrphan(it?.representativeId)) {
        problems.push({ path: `${ip}.representativeId`, message: `${il}: المندوب «${it.representativeId}» مش موجود في قائمة المندوبين` });
      }
    };
    (Array.isArray(doc?.lines) ? doc.lines : []).forEach((it: any, j: number) => {
      const blankDraftLine = doc?.status === 'draft' && it && typeof it === 'object'
        && !String(it.productId || '').trim() && !String(it.productName || '').trim()
        && !(Number(it.quantity) > 0) && !(Number(it.unitCost) > 0);
      if (!blankDraftLine) checkOpeningLine(it, `${path}.lines[${j}]`, `${label}، سطر ${j + 1}`);
    });
    // سطور التسويات بعد الاعتماد نفس القاعدة — كانت بره أي فحص
    (Array.isArray(doc?.adjustments) ? doc.adjustments : []).forEach((adj: any, a: number) => {
      const ap = `${path}.adjustments[${a}]`;
      const al = `${label}، تسوية ${a + 1}`;
      for (const f of ['beforeValue', 'afterValue', 'phantomQtyTrimmed', 'phantomValueTrimmed']) {
        needNonNegative(problems, adj, ap, f, `${al}: ${f}`);
      }
      if (adj?.lines !== undefined && !Array.isArray(adj.lines)) {
        problems.push({ path: `${ap}.lines`, message: `${al}: سطور التسوية في الملف مش قائمة — مرفوض` });
      }
      if (adj?.stocktake !== undefined && !Array.isArray(adj.stocktake)) {
        problems.push({ path: `${ap}.stocktake`, message: `${al}: سطور الجرد في الملف مش قائمة — مرفوض` });
      }
      (Array.isArray(adj?.lines) ? adj.lines : []).forEach((it: any, j: number) => {
        checkOpeningLine(it, `${ap}.lines[${j}]`, `${al}، سطر ${j + 1}`);
      });
      (Array.isArray(adj?.stocktake) ? adj.stocktake : []).forEach((row: any, j: number) => {
        const rp = `${ap}.stocktake[${j}]`;
        const rl = `${al}، جرد ${j + 1}`;
        needRequiredNonNegative(problems, row, rp, 'oldQty', `${rl}: الكمية القديمة`);
        needRequiredNonNegative(problems, row, rp, 'newQty', `${rl}: الكمية الجديدة`);
        needRequiredNonNegative(problems, row, rp, 'unitCost', `${rl}: التكلفة`, { allowNull: true });
        if (productOrphan(row?.productId)) {
          problems.push({ path: `${rp}.productId`, message: `${rl}: الصنف «${row.productId}» مش موجود في قائمة الأصناف` });
        }
      });
    });
  });

  (d.customers || []).forEach((c: any, i: number) => {
    if (!c || typeof c !== 'object') return; // اتغطّى في الفحص العام فوق
    if (!String(c.name ?? '').trim()) {
      problems.push({ path: `customers[${i}].name`, message: `عميل رقم ${i + 1}: بلا اسم` });
    }
    needNumber(problems, c, `customers[${i}]`, 'openingBalance', `${rowName(c, i, 'عميل')}: الرصيد الافتتاحي`);
    if (c.openingBalanceDate != null && c.openingBalanceDate !== '' && !normalizeDateStr(c.openingBalanceDate)) {
      problems.push({ path: `customers[${i}].openingBalanceDate`, message: `${rowName(c, i, 'عميل')}: تاريخ الرصيد الافتتاحي «${String(c.openingBalanceDate)}» مش تاريخ حقيقي` });
    }
    // U-010: عميل مربوط بمندوب مش موجود كان بيعدّي — العميل بيختفي من
    // قوائم مندوبه وبيفضل مربوطاً بوهم. (مفيش اسم مندوب على العميل،
    // فالمطابقة بالاسم مش ممكنة هنا.)
    if (repOrphan(c.representativeId)) {
      problems.push({ path: `customers[${i}].representativeId`, message: `${rowName(c, i, 'عميل')}: المندوب «${c.representativeId}» مش موجود في قائمة المندوبين` });
    }
  });

  // الإعدادات لازم تكون كائن — settings: null كانت بتعدي وتستبدل الإعدادات بلا شيء
  // E96 (تصحيح): `d.settings != null` كانت بتعدّي null بالظبط — الحالة اللي
  // الكومنت فوقها قال إنها اتقفلت. الاستيراد بعدها بيرجّع اسم الشركة الافتراضي
  // وبيمسح كلمة مرور الأرباح. الشرط بقى يرفض null وغير الكائن والمصفوفة.
  if (d.settings === null || (d.settings !== undefined && (typeof d.settings !== 'object' || Array.isArray(d.settings)))) {
    problems.push({ path: 'settings', message: 'الإعدادات في الملف مش كائن بيانات' });
  }
  // النسخة الشاملة: الترخيص وحالة الجهاز كائنات لو حاضرين، والشعار نص
  // (data URL أو رابط) — غير كده الاستيراد هيخزّن شكلاً الشاشات ما تعرفوش.
  if (d.license !== undefined && (typeof d.license !== 'object' || d.license === null || Array.isArray(d.license))) {
    problems.push({ path: 'license', message: 'بيانات الترخيص في الملف مش كائن بيانات' });
  }
  if (d.deviceState !== undefined && (typeof d.deviceState !== 'object' || d.deviceState === null || Array.isArray(d.deviceState))) {
    problems.push({ path: 'deviceState', message: 'حالة الجهاز في الملف مش كائن بيانات' });
  }
  if (d.settings && typeof d.settings === 'object' && d.settings.logo !== undefined
    && d.settings.logo !== null && typeof d.settings.logo !== 'string') {
    problems.push({ path: 'settings.logo', message: 'شعار المحل في الملف مش صورة نصية (data URL)' });
  }

  (d.representatives || []).forEach((r: any, i: number) => {
    if (!r || typeof r !== 'object') return;
    // E986: مندوب بلا اسم كان بيعدّي الاستيراد (العميل بس كان مفحوصًا)
    if (!String(r.name ?? '').trim()) {
      problems.push({ path: `representatives[${i}].name`, message: `مندوب رقم ${i + 1}: بلا اسم` });
    }
    // BigSim: رصيد افتتاحي غير رقمي كان بيعدي ويتسقط من الرصيد بصمت
    if (r.openingBalance !== undefined) {
      needNumber(problems, r, `representatives[${i}]`, 'openingBalance', `${rowName(r, i, 'مندوب')}: الرصيد الافتتاحي`);
    }
    if (r.openingBalanceDate != null && r.openingBalanceDate !== '' && !normalizeDateStr(r.openingBalanceDate)) {
      problems.push({ path: `representatives[${i}].openingBalanceDate`, message: `${rowName(r, i, 'مندوب')}: تاريخ الرصيد الافتتاحي «${String(r.openingBalanceDate)}» مش تاريخ حقيقي` });
    }
  });

  (d.products || []).forEach((p: any, i: number) => {
    const path = `products[${i}]`;
    // E986 (محاكاة عكسية): صنف بلا اسم كان بيعدّي الاستيراد بصمت فيظهر
    // في الفواتير والمخزون بلا هوية — زي العميل بلا اسم بالظبط.
    if (p && typeof p === 'object' && !String(p.name ?? '').trim()) {
      problems.push({ path: `${path}.name`, message: `صنف رقم ${i + 1}: بلا اسم` });
    }
    // الاسم أنفع من المعرّف في رسالة الخطأ — صاحب المتجر بيدوّر على الصنف باسمه
    const label = p?.name ? `صنف «${p.name}»` : rowName(p, i, 'صنف');
    for (const f of ['purchasePrice', 'salePrice', 'currentStock', 'minStock']) needNumber(problems, p, path, f, `${label}: ${fieldAr(f)}`);
    // D-06b (المراجع): تكلفة أو سعر صنف سالب كان بيعدّي الاستيراد بصمت،
    // فيدخل الملف ويسمّم التقييم والأرباح من غير ما حد يعرف منين.
    for (const f of ['purchasePrice', 'salePrice']) needNonNegative(problems, p, path, f, `${label}: ${fieldAr(f)}`);
    // E976: رصيد صنف سالب **حالة شغل معتمدة** (قرار المالك: بيع قبل تسجيل
    // الاستلام بتحذير، والمخزون ينزل سالب ويتوسم «محتاج جرد»). رفضه في
    // الاستيراد كان بيخلي تصدير البرنامج نفسه غير قابل للاسترجاع بعد أي
    // بيع فوق المخزون. الرقم لازم يكون صالحًا (needNumber فوق)، والطبقات
    // نفسها لسه ممنوعة تكون سالبة، والتقييم بيقص على الصفر ويسمّي السالب.
  });

  // AGP-182 (r57): الطبقات كانت بلا أي فحص — كمية سالبة أو طبقة على صنف/استلام
  // مش موجود يخلّي التقييم والفيفو يقراوا من مستند وهمي.
  (d.inventoryLayers || []).forEach((L: any, i: number) => {
    const path = `inventoryLayers[${i}]`;
    const label = rowName(L, i, 'طبقة مخزون');
    needNumber(problems, L, path, 'quantity', `${label}: الكمية`);
    needNonNegative(problems, L, path, 'quantity', `${label}: الكمية`);
    needNumber(problems, L, path, 'unitCost', `${label}: التكلفة`);
    needNonNegative(problems, L, path, 'unitCost', `${label}: التكلفة`);
    // Band B/U-03: طبقة بلا productId كانت بتستورد وتفضل قيمة شبحية في
    // تقييم المخزون بعد بيع الصنف الحقيقي (3@100 بلا صنف = 300 وهمية).
    // رفض مسمى بالكمية والقيمة — لا حذف صامت ولا قبول. الملف المتضرر
    // أصلاً بيترفض هنا وبيتسمى، وإصلاحه قرار صاحب المحل من مصدره.
    if (!L?.productId || !String(L.productId).trim()) {
      const q = numOrNull(L?.quantity); const c = numOrNull(L?.unitCost);
      const value = q != null && c != null ? ` بقيمة ${Math.round(q * c * 100) / 100}` : '';
      problems.push({ path: `${path}.productId`, message: `${label} يتيمة بلا صنف (كمية ${L?.quantity ?? '؟'}${value}) — طبقة مخزون بلا صنف قيمة شبحية، مرفوضة` });
    } else if (productOrphan(L.productId)) {
      problems.push({ path: `${path}.productId`, message: `${label}: الصنف «${L.productId}» مش موجود في قائمة الأصناف — طبقة يتيمة مرفوضة` });
    }
    // مصدر الطبقة مش استلام بس: مستند أول مدة (receiptId = معرّف المستند)
    // ومصادر داخلية (تسوية/استعادة فاتورة أو مرتجع) — رفضها كان بيخلي
    // تصدير البرنامج نفسه غير قابل للاستيراد لو فيه بضاعة أول مدة.
    const openingIds = new Set(((d.openingStockDocs || []) as any[]).map((o: any) => String(o?.id ?? '')));
    const rid = String(L?.receiptId || '');
    const internalSource = rid === 'stock-adjust' || rid === 'stock-opening'
      || /^(inv|ret|repret|adj|opening|stock)-/.test(rid);
    if (rid && !internalSource && !receiptIds.has(rid) && !openingIds.has(rid)) {
      problems.push({ path: `${path}.receiptId`, message: `${label}: مصدرها «${L.receiptId}» مش موجود في الاستلامات ولا مستندات أول المدة` });
    }
  });

  return problems;
}

/** رسالة واحدة قصيرة بتسمّي أول مشكلة وعدد الباقي — للعرض في المعاينة والاستيراد */
export function describeImportProblems(problems: ImportProblem[]): string {
  if (!problems.length) return '';
  const first = problems[0];
  const rest = problems.length > 1 ? ` (وكمان ${problems.length - 1} مشكلة تانية في نفس الملف)` : '';
  return `الملف مش صالح: ${first.message}${rest}`;
}

const MONEY_FIELDS: Record<string, string[]> = {
  invoices: ['subtotal', 'discount', 'total', 'paid', 'overpaidGap'],
  returns: ['total', 'totalCost', 'refundAmount', 'cashRefundOutstanding', 'cashRefundReturnedAmount'],
  collections: ['amount'],
  customerSettlements: ['amount'],
  payments: ['amount'],
  expenses: ['amount'],
  stockReceipts: ['totalValue', 'paidAmount', 'costUnknownQty', 'overpaidGap'],
  representativeReturns: ['totalValue', 'totalCost'],
  customers: ['openingBalance'],
  representatives: ['openingBalance'],
  products: ['purchasePrice', 'salePrice', 'currentStock', 'minStock'],
  inventoryLayers: ['quantity', 'unitCost'],
  openingStockDocs: ['approvedValue'],
  stockMovements: ['quantity']
};

const ITEM_MONEY: Record<string, string[]> = {
  invoices: ['quantity', 'unitPrice', 'total', 'costAtSale'],
  returns: ['quantity', 'unitPrice', 'total', 'costAtSale'],
  stockReceipts: ['quantity', 'unitCost'],
  representativeReturns: ['quantity', 'unitCost', 'unitPrice'],
  openingStockDocs: ['quantity', 'unitCost']
};

/**
 * تحويل الأرقام المكتوبة كنص إلى أرقام — بعد التحقق.
 * الهدف: مفيش مبلغ يتخزن كنص أبداً، حتى لو الملف جاي من أداة بتكتب "150".
 */
export function normalizeImportAmounts(d: any): any {
  if (!d || typeof d !== 'object') return d;
  d = normalizeImportAliases(d);
  for (const [section, fields] of Object.entries(MONEY_FIELDS)) {
    const rows = d[section];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      for (const f of fields) {
        const parsedRow = parseImportNumber(row[f]);
        if (typeof row[f] === 'string' && parsedRow != null) row[f] = parsedRow;
      }
      const itemFields = ITEM_MONEY[section];
      const itemRows = section === 'openingStockDocs' ? row.lines : row.items;
      if (itemFields && Array.isArray(itemRows)) {
        for (const it of itemRows) {
          if (!it || typeof it !== 'object') continue;
          for (const f of itemFields) {
            const parsedItem = parseImportNumber(it[f]);
            if (typeof it[f] === 'string' && parsedItem != null) it[f] = parsedItem;
          }
        }
      }
    }
  }
  return d;
}
