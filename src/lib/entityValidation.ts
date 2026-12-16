/**
 * E976: بوابة أسماء/أسعار الكيانات (عميل/مندوب/صنف) — مصدر واحد للمتجر والشاشات.
 *
 * السياسة (محاكاة ٢٠٢٦-١٢-١٦، فشلات E28–E32):
 *  · اسم فارغ/مسافات: رفض صريح في المتجر والواجهة — سجل بلا اسم بيضيع في
 *    البحث والكشوف وربط المستندات اليتيمة بالاسم.
 *  · اسم مكرر (نفس الاسم بعد التطبيع): **تحذير تأكيد** مش رفض مطلق — محل
 *    حقيقي عنده عميلين بنفس الاسم وصنفين بنفس الاسم من شركتين، والمنع
 *    المطلق تعقيد على صاحب المحل. اللي ممنوع هو التكرار الصامت بالغلط:
 *    الرسالة بتسمّي الموجود (هاتف/منطقة أو شركة/مادة فعالة) والمستخدم يقرر.
 *    البيانات القديمة/المستوردة اللي فيها مكرر أصلًا ما بتتكسرش: الاستيراد
 *    ما بيعدّيش على البوابة دي، وتعديل سجل مكرر بلا تغيير اسمه ما بيسألش.
 *  · أسعار صنف سالبة/غير رقمية: رفض. الصفر مسموح في المتجر (سعر شراء غير
 *    مسجَّل = تكلفة مجهولة، وسعر بيع صفر قديم/مستورد) — شاشة الأصناف هي اللي
 *    بتطلب سعر بيع أكبر من صفر عند الإدخال اليدوي (E110).
 */
import { hasTooManyDecimals } from './utils';
import { moneyOverLimit, moneyLimitMessage, qtyOverLimit, MAX_QUANTITY } from './limits';

/** الاسم كما يُحفظ: بلا مسافات طرفية ومسافة واحدة بين الكلمات */
export function normalizeEntityName(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * مفتاح مقارنة الأسماء لكشف التكرار: بيطوي اختلافات الكتابة العربية الشائعة
 * (همزات/تاء مربوطة/ألف مقصورة/تشكيل/تطويل) عشان «أحمد» و«احمد» ما يعدّوش
 * كاسمين مختلفين بالغلط. للمقارنة بس — الاسم المحفوظ ما بيتغيّرش.
 */
export function entityNameKey(value: unknown): string {
  return normalizeEntityName(value)
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase();
}

export interface NamedRow { id?: string; name?: unknown }

/** أول سجل موجود بنفس الاسم (بعد التطبيع)، غير السجل نفسه عند التعديل */
export function findDuplicateName<T extends NamedRow>(
  rows: T[] | undefined,
  name: unknown,
  excludeId?: string
): T | undefined {
  const key = entityNameKey(name);
  if (!key) return undefined;
  return (rows || []).find(r => r && r.id !== excludeId && entityNameKey(r.name) === key);
}

/** رسالة تأكيد التكرار — بتسمّي الموجود عشان القرار يكون على بيّنة */
export function duplicateNameWarning(
  kindLabel: string,
  name: string,
  existingDetail?: string
): string {
  return `⚠️ فيه ${kindLabel} موجود بنفس الاسم «${normalizeEntityName(name)}»`
    + (existingDetail ? ` (${existingDetail})` : '')
    + '.\n\nلو ده نفس الشخص/الصنف، الغِ واستخدم الموجود عشان الحساب ما يتقسمش على سجلين. '
    + 'ولو هو فعلًا سجل تاني بنفس الاسم، كمّل وهيتسجل سجل منفصل.\n\nتحب تكمل؟';
}

/**
 * فحص أرقام صنف (سعر بيع/شراء/حد أدنى). بيرجع رسالة الرفض أو null.
 * `onlyChangedFrom`: عند التعديل، قيمة قديمة شاذة ما اتغيّرتش ما تقفلش
 * تعديل باقي الحقول (مفيش خانة سعر شراء في الشاشة أصلًا) — اللي بيترفض هو
 * إدخال/تغيير لقيمة سالبة أو غير رقمية.
 */
export function productNumbersError(
  input: { salePrice?: unknown; purchasePrice?: unknown; minStock?: unknown },
  onlyChangedFrom?: { salePrice?: unknown; purchasePrice?: unknown; minStock?: unknown }
): string | null {
  const moneyFields: Array<['salePrice' | 'purchasePrice', string]> = [
    ['salePrice', 'سعر البيع'],
    ['purchasePrice', 'سعر الشراء']
  ];
  for (const [field, label] of moneyFields) {
    if (input[field] === undefined || input[field] === null) continue;
    if (onlyChangedFrom && Number(input[field]) === Number(onlyChangedFrom[field])) continue;
    const v = Number(input[field]);
    if (!Number.isFinite(v)) return `${label} لازم يكون رقمًا.`;
    if (v < 0) return `${label} مايكونش بالسالب (${v}). صحّح السعر قبل الحفظ.`;
    if (hasTooManyDecimals(v)) return `${label} بخانتين عشريتين بس (زي ٥٠٫٢٥).`;
    if (moneyOverLimit(v)) return moneyLimitMessage(label, v);
  }
  if (input.minStock !== undefined && input.minStock !== null
    && !(onlyChangedFrom && Number(input.minStock) === Number(onlyChangedFrom.minStock))) {
    const v = Number(input.minStock);
    if (!Number.isFinite(v)) return 'الحد الأدنى للمخزون لازم يكون رقمًا.';
    if (v < 0) return `الحد الأدنى للمخزون مايكونش بالسالب (${v}).`;
    if (qtyOverLimit(v)) return `الحد الأدنى للمخزون (${v}) أكبر من الحد المسموح (${MAX_QUANTITY}).`;
  }
  return null;
}
