/**
 * سقوف الأرقام ومدى التواريخ (R38 — قياس المراجع)
 * ===============================================
 * العيب المقاس: سعر **١٠^١٢** اتقبل واتحفظ، وتاريخ **١٩٠٠-٠١-٠١** و
 * **٢١٠٠-١٢-٣١** اتقبلوا واتحفظوا بلا أي تحقق. مفيش أي سقف على الفلوس ولا
 * مدى للتاريخ، فأي دوسة زيادة على صفر بتخلي الفاتورة برقم مستحيل، وأي تاريخ
 * غلط بيفسد ترتيب FIFO والتقارير.
 *
 * القاعدة:
 *  · الفلوس: من صفر لـ**مليار** (١٬٠٠٠٬٠٠٠٬٠٠٠) للقيمة الواحدة. فوق كده مش
 *    محل مبيدات، ده غالباً صفر زيادة.
 *  · الكميات: لحد **مليون** وحدة في السطر.
 *  · التواريخ: من **2000-01-01** لآخر السنة الجاية. التاريخ المستقبلي القريب
 *    ليه قرار المالك (تحذير + «متابعة»)؛ البعيد (٢١٠٠) مش تاريخ عمل أصلاً.
 */
export const MAX_MONEY = 1_000_000_000;
export const MAX_QUANTITY = 1_000_000;
export const DATE_MIN = '2000-01-01';

/** آخر يوم مقبول = ٣١ ديسمبر من السنة الجاية */
export function dateMax(now: Date = new Date()): string {
  return `${now.getFullYear() + 1}-12-31`;
}

/** الفلوس فوق السقف؟ */
export function moneyOverLimit(value: unknown): boolean {
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) > MAX_MONEY;
}

/** الكمية فوق السقف؟ */
export function qtyOverLimit(value: unknown): boolean {
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) > MAX_QUANTITY;
}

/** تاريخ حقيقي في التقويم؟ (شهر ١٢ · يوم موجود في شهره · فبراير في السنة الكبيسة) */
export function isRealCalendarDate(text: string): boolean {
  const parts = String(text || '').slice(0, 10).split('-');
  if (parts.length !== 3) return false;
  const [y, m, d] = parts.map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1 || m < 1 || m > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * التاريخ داخل المدى المقبول؟ (الشكل بيتفحص قبلها بـisValidDateString)
 * R59c (بند ٦): الفحص كان نصّي بحت، فـ«2026-13-45» كان بيعدّي لأن النص بين
 * 2000-01-01 و2027-12-31 حرفياً. الشهر ١٣ واليوم ٤٥ مش تاريخ، مهما كان النص.
 */
export function dateInRange(date: string, now: Date = new Date()): boolean {
  const text = String(date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  if (!isRealCalendarDate(text)) return false;
  return text >= DATE_MIN && text <= dateMax(now);
}

/** رسالة موحّدة للفلوس فوق السقف */
export function moneyLimitMessage(label: string, value: unknown): string {
  return `${label} (${value}) أكبر من الحد المسموح (${MAX_MONEY.toLocaleString('en-US')}). راجع الرقم — غالباً فيه صفر زيادة.`;
}

/** رسالة موحّدة للتاريخ خارج المدى */
export function dateRangeMessage(label: string, date: string): string {
  return `${label}: التاريخ ${date} خارج المدى المقبول (من ${DATE_MIN} لـ${dateMax()}). راجع التاريخ.`;
}
