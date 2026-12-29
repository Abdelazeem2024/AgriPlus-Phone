/**
 * U-35/U-38: فترة مقلوبة ما تتصدّرش، والرصيد بيتسمّى «حتى تاريخ»
 * لما الفترة ليها نهاية، والعنوان قصير واحد بلا تكرار فترة/هاتف.
 */
export function periodInverted(fromDate?: string, toDate?: string): boolean {
  return !!(fromDate && toDate && fromDate > toDate);
}

/** تسمية رصيد الكشف: «الرصيد الحالي» بس لو مفيش نهاية فترة أقدم */
export function balanceAsOfLabel(toDate: string | undefined, format: (d: string) => string): string {
  return toDate ? `الرصيد حتى ${format(toDate)}` : 'الرصيد الحالي';
}

/**
 * عنوان تقرير قصير: الاسم بس. الفترة/الهاتف مكانهم سطر واحد تحت
 * العنوان (subtitle)، مش مكررين جوّه العنوان نفسه.
 */
export function shortReportTitle(base: string, name?: string): string {
  const b = String(base || '').trim();
  const n = String(name || '').trim();
  return n ? `${b} — ${n}` : b;
}

/** سطر الفترة الوحيد تحت العنوان */
export function periodSubtitle(
  fromDate: string | undefined,
  toDate: string | undefined,
  format: (d: string) => string,
  phoneLabel?: string,
  phone?: string
): string {
  const period = (fromDate || toDate)
    ? `الفترة: ${fromDate ? format(fromDate) : 'من البداية'} إلى ${toDate ? format(toDate) : 'لحد النهاردة'}`
    : 'الفترة: كل الفترات';
  return phone ? `${period} | ${phoneLabel || 'الهاتف'}: ${phone}` : period;
}
