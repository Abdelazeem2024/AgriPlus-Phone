import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// M-089: عملة الإعدادات هي عملة العرض في كل الشاشات — المتجر بيضبطها
// من الإعدادات، وكل نداء بلا عملة صريحة بيقراها من هنا (مصدر واحد).
let displayCurrency = 'ج.م';
export function setDisplayCurrency(currency: unknown): void {
  const c = String(currency ?? '').trim();
  displayCurrency = c ? c.slice(0, 12) : 'ج.م';
}
export function getDisplayCurrency(): string { return displayCurrency; }

export function formatCurrency(amount: number, currency?: string): string {
  currency = (currency && String(currency).trim()) || displayCurrency;
  const text = new Intl.NumberFormat('ar-EG', {
    style: 'decimal',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount) + ' ' + currency;
  // M-010: عزل bidi للسالب بس — علامة السالب كانت بتظهر في آخر الرقم
  // بصريًا في سياق RTL فيتقرى الرصيد الدائن موجبًا. العزل بيخلي الرقم
  // وإشارته وحدة واحدة. الموجب زي ما هو بالحرف (مقارنات الشاشات).
  return amount < 0 ? '\u2066' + text + '\u2069' : text;
}

/**
 * M-010: رصيد بتسمية صريحة جنب الرقم — السالب لوحده مش كفاية.
 * الموجب مدين/مستحق، والسالب دائن، بصياغة كل سطح (عميل/مندوب).
 */
export function formatBalance(
  amount: number,
  labels: { debit: string; credit: string; zero?: string } = { debit: 'مدين', credit: 'دائن', zero: 'مسدد' }
): string {
  if (amount > 0.005) return `${formatCurrency(amount)} ${labels.debit}`;
  if (amount < -0.005) return `${formatCurrency(Math.abs(amount))} ${labels.credit}`;
  return `${formatCurrency(0)} ${labels.zero || 'مسدد'}`;
}

/**
 * M-084: كمية بأرقام عربية موحدة — كسور حقيقية أصغر من عشريتين
 * (٠٫٠٠٠١) ما بتتخفاش، والكسر الطويل الخام ما بيظهرش كما هو.
 */
export function formatQuantity(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'غير معروف';
  return new Intl.NumberFormat('ar-EG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4
  }).format(n);
}

export function formatDate(date: string | Date): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  // M-065: تاريخ فاسد يتوسم صراحة بدل ما يرمي ويقفل البرنامج كله
  if (!d || Number.isNaN(d.getTime())) return 'تاريخ غير صالح';
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(d);
}

export function formatDateTime(date: string | Date): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (!d || Number.isNaN(d.getTime())) return 'تاريخ غير صالح';
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(d);
}

export function generateId(): string {
  return crypto.randomUUID();
}

/**
 * أقل كمية مقبولة في أي خانة كمية (R34).
 * العيب المقاس: الخانات كانت `min={1}`، فكتابة ٠٫٥ (نص كيلو) بترجع **١** عند
 * الـblur بصمت — والفاتورة تتسجّل بضعف الكمية والمخزون يقل غلط. الكميات الكسرية
 * مسموحة في كل المسارات، فالحد الأدنى رقم موجب صغير مش ١.
 */
export const MIN_QUANTITY = 0.0001;

/**
 * فلوس بخانتين عشريتين بس (R35 / A-09).
 * العيب المقاس: ٩٩٫٩٩٩ اتحفظت واتقبل عليها تحصيل ⇒ متبقي ٠٫٠٠١ مش قابل للسداد
 * بالقرش، والقوايم بتعرض أرقام مالهاش وجود في النقدية. الفلوس بتترفض بأكثر من
 * خانتين — مفيش تقريب صامت لفلوس.
 */
export function hasTooManyDecimals(value: unknown, places = 2): boolean {
  const n = Number(value);
  if (!Number.isFinite(n)) return false;
  const scaled = Math.round(n * Math.pow(10, places));
  return Math.abs(n * Math.pow(10, places) - scaled) > 1e-6;
}

/** تاريخ اليوم بالتوقيت المحلي (مش UTC) بصيغة YYYY-MM-DD */
/**
 * تاريخ صالح بصيغة YYYY-MM-DD (R31 / A-06)
 * ========================================
 * العيب المقاس: تاريخ فاضي أو نص غير صالح كان بيتحفظ زي ما هو، والقوائم
 * (المبيعات، الكشف، التقارير) بتقارن النصوص فبتطلع مقلوبة أو فاضية.
 */
/**
 * تطبيع تاريخ لـYYYY-MM-DD — بيقبل الشكل بالشرطة أو بالسلاش (بيانات قديمة
 * ومستوردة بتستخدم `2026/12/01`) وبيرجّع null لو مش تاريخ حقيقي.
 * (R31: الفحص الحرفي كان هيمنع حفظ فاتورة قديمة تاريخها بسلاش.)
 */
export function normalizeDateStr(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  // R31 (قرار المالك ١٤ ديسمبر): صيغتان قديمتان معقولتان لازم تتطبّعا مش تترفض:
  // 2026/12/01 (سنة أول) و 01/12/2026 (يوم أول — الشكل الشائع في مصر).
  const ymd = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  // يوم أول: 12/01/2026 = ١٢ يناير
  const dmy = ymd ? null : raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!ymd && !dmy) return null;
  const y = Number(ymd ? ymd[1] : dmy![3]);
  const mo = Number(ymd ? ymd[2] : dmy![2]);
  const d = Number(ymd ? ymd[3] : dmy![1]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function isValidDateStr(value: unknown): boolean {
  const v = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function localDateString(d: Date = new Date()): string {
  const y = d.getFullYear().toString().padStart(4, '0');
  const m = (d.getMonth() + 1).toString().padStart(2, '0');
  const day = d.getDate().toString().padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Band B/U-42: تسلسل رقم فاتورة من أي صيغة قديمة لنفس اليوم.
 * الصيغ المعروفة: INV-YYMMDD-NNNN (الحالية)، INV-YYYYMMDD-NNNN،
 * YYMMDD-NNNN، YYYYMMDD-NNNN، وبفواصل / أو _ بدل الشرطة. الصيغة
 * القديمة ما تدخلش العدّ كانت بتخلي فاتورة جديدة تتصدر برقم بجانب
 * قديم بنفس التسلسل. بيرجع التسلسل أو 0 لو الرقم مش لليوم ده.
 */
export function invoiceSeqForDay(number: unknown, invoiceDateIso: string): number {
  const iso = String(invoiceDateIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 0;
  const yymmdd = iso.slice(2).replace(/-/g, '');
  const yyyymmdd = iso.replace(/-/g, '');
  const n = String(number ?? '').trim().toUpperCase();
  const patterns = [
    new RegExp(`^INV[-_/]${yymmdd}[-_/](\\d+)$`),
    new RegExp(`^INV[-_/]${yyyymmdd}[-_/](\\d+)$`),
    new RegExp(`^${yymmdd}[-_/](\\d+)$`),
    new RegExp(`^${yyyymmdd}[-_/](\\d+)$`)
  ];
  for (const re of patterns) {
    const m = re.exec(n);
    if (m) {
      const seq = parseInt(m[1], 10);
      return Number.isFinite(seq) && seq > 0 ? seq : 0;
    }
  }
  return 0;
}

/** أرضية تسلسل كل يوم من أرقام موجودة (كل الصيغ) — لعدّاد الاستيراد */
export function invoiceSeqFloorByDay(numbers: unknown[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const raw of numbers) {
    const n = String(raw ?? '').trim().toUpperCase();
    const m = /^(?:INV[-_/])?(\d{6}|\d{8})[-_/](\d+)$/.exec(n);
    if (!m) continue;
    const dayKey = m[1].length === 8 ? m[1].slice(2) : m[1];
    const seq = parseInt(m[2], 10);
    if (Number.isFinite(seq) && seq > (out[dayKey] || 0)) out[dayKey] = seq;
  }
  return out;
}

/**
 * رقم فاتورة متسلسل لكل يوم: INV-YYMMDD-0001 ثم 0002 ...
 * نأخذ أعلى رقم مستخدم في نفس اليوم من الفواتير الموجودة ونزيد عليه واحداً،
 * فلا يتكرر الرقم أبداً (بدل الرقم العشوائي الذي كان يتكرر بلا فحص).
 */
export function generateInvoiceNumber(existingNumbers: string[] = [], invoiceDate?: string, floorSeq = 0): string {
  // E95: رقم الفاتورة بياخد تاريخ الفاتورة نفسها، مش تاريخ النهاردة.
  const iso = typeof invoiceDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(invoiceDate)
    ? invoiceDate.slice(0, 10)
    : localDateString();
  const prefix = `INV-${iso.slice(2).replace(/-/g, '')}-`;
  let max = Number.isFinite(floorSeq) ? Math.max(0, Math.floor(floorSeq)) : 0;
  for (const n of existingNumbers) {
    const seq = invoiceSeqForDay(n, iso);
    if (seq > max) max = seq;
  }
  return prefix + String(max + 1).padStart(4, '0');
}

export const PRODUCT_CATEGORIES: Record<string, string> = {
  insecticide: 'مبيد حشري',
  fungicide: 'مبيد فطري',
  herbicide: 'مبيد حشائش',
  fertilizer: 'سماد',
  growth_regulator: 'منظم نمو',
  micronutrients: 'عناصر صغرى',
  foliar_nutrition: 'تغذية ورقية'
};
