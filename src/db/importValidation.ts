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

export interface ImportProblem {
  /** المسار داخل الملف، مثل invoices[2].total */
  path: string;
  /** وصف عربي للمشكلة */
  message: string;
}

const MONEY = 'رقم';
const isNum = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);

/**
 * U-010: حد حجم ملف الاستيراد. ماكانش فيه أي حد — ملف ضخم (أو مش ملف
 * البرنامج أصلاً) بيتحلّل ويتفحص ويتحفظ لحد ما يعلّق أو يملأ التخزين.
 * ٢٠ ميجا أكبر بكتير من نسخة محل حقيقية، وأصغر من اللي يعلّق الهاتف.
 * الشاشة بتفحص الحجم قبل القراءة، وهنا فحص احتياطي على طول النص
 * المُسلسل لأي مستدعي مباشر (المعاينة/الاستيراد/التحقق من نسخة).
 */
export const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024;
export const importFileTooLarge = (bytes: number): boolean =>
  Number.isFinite(bytes) && bytes > MAX_IMPORT_FILE_BYTES;
export const importTooLargeMessage = (bytes: number): string =>
  `الملف كبير جداً (${Math.round(bytes / 1024 / 1024)} ميجا) — الحد الأقصى ${MAX_IMPORT_FILE_BYTES / 1024 / 1024} ميجا. ده غالباً مش ملف نسخة من البرنامج.`;

/** قيمة رقمية أو null — النص الرقمي مقبول (بيتحوّل قبل الحفظ)، والفاصلة الألفية بتتشال */
function numOrNull(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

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
export const isNumericLike = (v: unknown): boolean =>
  isNum(v) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));

/**
 * D-16 (المراجع): المبلغ السالب كان بيعدّي ويتخزن (فاتورة −٣٠٠ «تم الاستيراد بنجاح»).
 */
function needNonNegative(problems: ImportProblem[], row: any, path: string, field: string, label: string) {
  const v = row?.[field];
  if (v == null) return;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  if (Number.isFinite(n) && n < 0) problems.push({ path: `${path}.${field}`, message: `${label} سالب (${n}) — مرفوض` });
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
  if (!isNumericLike(v)) problems.push({ path: `${path}.${field}`, message: `${label} «${String(v)}» مش ${MONEY}` });
}

/** B1/M-032: حقل فلوس مطلوب — غيابه أو null رفض صريح باسمه */
function needRequiredMoney(problems: ImportProblem[], row: any, path: string, field: string, label: string) {
  const v = row?.[field];
  if (v == null || v === '') {
    problems.push({ path: `${path}.${field}`, message: `${label}: مفيش قيمة — حقل فلوس مطلوب فاضي بيتصفّر بصمت، مرفوض` });
    return;
  }
  if (!isNumericLike(v)) problems.push({ path: `${path}.${field}`, message: `${label} «${String(v)}» مش ${MONEY}` });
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
  if (n == null) { problems.push({ path: `${path}.${field}`, message: `${label} «${String(v)}» مش ${MONEY}` }); return; }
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
  if (!Array.isArray(row?.items) || row.items.length === 0) {
    problems.push({ path: `${path}.items`, message: `${label} بلا بنود — مفيش صنف واحد فيها` });
  }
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
  // حد الحجم الاحتياطي (الشاشة بتفحص قبل القراءة أصلاً)
  try {
    const serialized = JSON.stringify(input);
    if (serialized && importFileTooLarge(serialized.length)) {
      return [{ path: '(الملف)', message: importTooLargeMessage(serialized.length) }];
    }
  } catch { /* غير قابل للتسلسل — باقي الفحوصات هتسمّي المشكلة */ }
  // B1/M-029: قسم غائب = يفضل زي ما هو عند الاستيراد (D-05) — ملف
  // مصروفات بس بلا عملاء صالح. الحاضر بشكل غلط، أو ملف بلا أي قسم، مرفوض.
  if (input.customers !== undefined && !Array.isArray(input.customers)) {
    return [{ path: 'customers', message: 'قائمة العملاء في الملف مش قائمة' }];
  }
  const anySection = ['customers', 'products', 'invoices', 'representatives', 'collections',
    'returns', 'stockReceipts', 'payments', 'expenses', 'representativeReturns',
    'openingStockDocs', 'inventoryLayers', 'stockMovements', 'auditLogs']
    .some(k => Array.isArray(input[k]));
  if (!anySection) {
    return [{ path: '(الملف)', message: 'الملف لا يحتوي أي قسم بيانات' }];
  }
  const d = remappedForValidation(input);

  // مجموعات المعرّفات — بيستخدمها فحص الروابط اليتيمة (D-06)
  const productIds = new Set(((d.products || []) as any[]).map((p2: any) => String(p2?.id ?? '')));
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
        if (seen.has(id)) {
          problems.push({ path: `${key}[${i}]`, message: `${label} بمعرّف مكرر «${id}»` });
        } else seen.add(id);
      });
    }
    for (const [key, label] of ID_LISTS) {
      const rows = Array.isArray((d as any)[key]) ? (d as any)[key] : [];
      const seen = new Map<string, number>();
      rows.forEach((row: any, i: number) => {
        const id = row?.id == null ? '' : String(row.id);
        if (!id) { problems.push({ path: `${key}[${i}]`, message: `${label} بدون معرّف` }); return; }
        if (seen.has(id)) {
          problems.push({ path: `${key}[${i}]`, message: `${label} بمعرّف مكرر «${id}» (أول مرة في ${key}[${seen.get(id)}])` });
        } else seen.set(id, i);
      });
    }
    const customerIds = new Set(((d.customers || []) as any[]).map(c => String(c?.id ?? '')));
    const invoiceIds = new Set(((d.invoices || []) as any[]).map(i2 => String(i2?.id ?? '')));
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
    for (const f of ['subtotal', 'discount', 'paid']) needNumber(problems, inv, path, f, `${label}: ${f}`);
    needRequiredMoney(problems, inv, path, 'total', `${label}: الإجمالي`);
    for (const f of ['subtotal', 'discount', 'total', 'paid']) needNonNegative(problems, inv, path, f, `${label}: ${f}`);
    (inv?.items || []).forEach((it: any, j: number) => {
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
      if (it?.productId && !productIds.has(String(it.productId))) {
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
    for (const f of ['totalCost', 'refundAmount']) needNumber(problems, r, path, f, `${label}: ${f}`);
    needRequiredMoney(problems, r, path, 'total', `${label}: الإجمالي`);
    for (const f of ['total', 'totalCost', 'refundAmount']) needNonNegative(problems, r, path, f, `${label}: ${f}`);
    (r?.items || []).forEach((it: any, j: number) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}، بند ${j + 1}`;
      // U-010: نفس ثغرة بنود الفاتورة — كمية/إجمالي مرتجع سالب، وبند على
      // صنف يتيم (المخزون بيرجع لصنف مش موجود)، كانوا بيعدّوا.
      needRequiredNonNegative(problems, it, ip, 'quantity', `${il}: الكمية`);
      needRequiredNonNegative(problems, it, ip, 'unitPrice', `${il}: السعر`);
      needNumber(problems, it, ip, 'total', `${il}: الإجمالي`);
      needNonNegative(problems, it, ip, 'total', `${il}: الإجمالي`);
      if (it?.productId && !productIds.has(String(it.productId))) {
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
    if (m?.productId && !productIds.has(String(m.productId))) {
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
    for (const f of ['totalValue', 'paidAmount', 'costUnknownQty', 'overpaidGap']) needNumber(problems, s, path, f, `${label}: ${f}`);
    // U-010: totalValue/paidAmount السالبة كانت بتعدّي (فحص رقم بس) —
    // استلام بقيمة سالبة بيقلب رصيد المندوب والتقييم.
    for (const f of ['totalValue', 'paidAmount', 'costUnknownQty', 'overpaidGap']) needNonNegative(problems, s, path, f, `${label}: ${f}`);
    // D-06c: بند استلام بيشاور على صنف مش موجود في الملف — كان بيعدّي،
    // والبضاعة بتتسجل باسم بلا صنف فالتقييم والرصيد بيحسبوها صفر.
    (s?.items || []).forEach((it: any, j: number) => {
      const pid = it?.productId;
      if (pid && !productIds.has(String(pid))) {
        problems.push({ path: `${path}.items[${j}].productId`, message: `${label}، بند ${j + 1}: الصنف «${pid}» مش موجود في قائمة الأصناف` });
      }
    });
    (s?.items || []).forEach((it: any, j: number) => {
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
    (r?.items || []).forEach((it: any, j: number) => {
      const ip = `${path}.items[${j}]`;
      const il = `${label}، بند ${j + 1}`;
      needRequiredNonNegative(problems, it, ip, 'quantity', `${il}: الكمية`);
      needNonNegative(problems, it, ip, 'unitPrice', `${il}: السعر`);
      needNonNegative(problems, it, ip, 'unitCost', `${il}: التكلفة`);
      if (it?.productId && !productIds.has(String(it.productId))) {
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
    'openingStockDocs', 'expenses']) {
    (d[section] || []).forEach((row: any, i: number) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        problems.push({ path: `${section}[${i}]`, message: `${section}: سطر رقم ${i + 1} فاضي (مش كائن بيانات)` });
      }
    });
  }

  (d.openingStockDocs || []).forEach((doc: any, i: number) => {
    const path = `openingStockDocs[${i}]`;
    const label = rowName(doc, i, 'بضاعة أول المدة');
    if (!Array.isArray(doc?.lines) || doc.lines.length === 0) {
      problems.push({ path: `${path}.lines`, message: `${label} بلا سطور — مفيش صنف واحد فيها` });
    }
    for (const f of ['approvedValue']) needNumber(problems, doc, path, f, `${label}: ${f}`);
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
      if (it?.productId && !productIds.has(String(it.productId))) {
        problems.push({ path: `${ip}.productId`, message: `${il}: الصنف «${it.productId}» مش موجود في قائمة الأصناف` });
      }
      if (repOrphan(it?.representativeId)) {
        problems.push({ path: `${ip}.representativeId`, message: `${il}: المندوب «${it.representativeId}» مش موجود في قائمة المندوبين` });
      }
    };
    (doc?.lines || []).forEach((it: any, j: number) => {
      checkOpeningLine(it, `${path}.lines[${j}]`, `${label}، سطر ${j + 1}`);
    });
    // سطور التسويات بعد الاعتماد نفس القاعدة — كانت بره أي فحص
    (doc?.adjustments || []).forEach((adj: any, a: number) => {
      const ap = `${path}.adjustments[${a}]`;
      const al = `${label}، تسوية ${a + 1}`;
      for (const f of ['beforeValue', 'afterValue', 'phantomQtyTrimmed', 'phantomValueTrimmed']) {
        needNonNegative(problems, adj, ap, f, `${al}: ${f}`);
      }
      (adj?.lines || []).forEach((it: any, j: number) => {
        checkOpeningLine(it, `${ap}.lines[${j}]`, `${al}، سطر ${j + 1}`);
      });
      (adj?.stocktake || []).forEach((row: any, j: number) => {
        const rp = `${ap}.stocktake[${j}]`;
        const rl = `${al}، جرد ${j + 1}`;
        needRequiredNonNegative(problems, row, rp, 'oldQty', `${rl}: الكمية القديمة`);
        needRequiredNonNegative(problems, row, rp, 'newQty', `${rl}: الكمية الجديدة`);
        needRequiredNonNegative(problems, row, rp, 'unitCost', `${rl}: التكلفة`, { allowNull: true });
        if (row?.productId && !productIds.has(String(row.productId))) {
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
    for (const f of ['purchasePrice', 'salePrice', 'currentStock', 'minStock']) needNumber(problems, p, path, f, `${label}: ${f}`);
    // D-06b (المراجع): تكلفة أو سعر صنف سالب كان بيعدّي الاستيراد بصمت،
    // فيدخل الملف ويسمّم التقييم والأرباح من غير ما حد يعرف منين.
    for (const f of ['purchasePrice', 'salePrice']) needNonNegative(problems, p, path, f, `${label}: ${f}`);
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
    if (L?.productId && !productIds.has(String(L.productId))) {
      problems.push({ path: `${path}.productId`, message: `${label}: الصنف «${L.productId}» مش موجود في قائمة الأصناف` });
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
  returns: ['total', 'totalCost', 'refundAmount'],
  collections: ['amount'],
  payments: ['amount'],
  expenses: ['amount'],
  stockReceipts: ['totalValue', 'paidAmount', 'costUnknownQty', 'overpaidGap'],
  representativeReturns: ['totalValue', 'totalCost'],
  customers: ['openingBalance'],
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
  for (const [section, fields] of Object.entries(MONEY_FIELDS)) {
    const rows = d[section];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      for (const f of fields) {
        if (typeof row[f] === 'string' && row[f].trim() !== '' && Number.isFinite(Number(row[f]))) {
          row[f] = Number(row[f]);
        }
      }
      const itemFields = ITEM_MONEY[section];
      const itemRows = section === 'openingStockDocs' ? row.lines : row.items;
      if (itemFields && Array.isArray(itemRows)) {
        for (const it of itemRows) {
          if (!it || typeof it !== 'object') continue;
          for (const f of itemFields) {
            if (typeof it[f] === 'string' && it[f].trim() !== '' && Number.isFinite(Number(it[f]))) {
              it[f] = Number(it[f]);
            }
          }
        }
      }
    }
  }
  return d;
}
