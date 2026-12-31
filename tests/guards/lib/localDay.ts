/**
 * تاريخ محلي لتركيبات الحراس — نفس صيغة المنتج (localDateString في
 * src/lib/utils: سنة-شهر-يوم بمكونات محلية). ممنوع اشتقاق «النهارده/بكرة/
 * مستقبل» من toISOString: ده يوم UTC، وفي مصر (+٢) أول ساعتين بعد نص
 * الليل بيبقى امبارح، وعند حد الشهر/السنة بيقلب حراس سليمة حمراء في CI
 * (e984/e1033/e21 في بناء 1.7.59، 2027-01-01). e1036 بيمنع رجوع النمط.
 * بلا أي استيراد قصداً: e1039 بيشغّل e1036 على نسخة شجرة بلا node_modules،
 * فاستيراد utils (clsx/tailwind-merge) كان بيكسره بـERR_MODULE_NOT_FOUND.
 */
export function localDateString(d: Date = new Date()): string {
  const y = d.getFullYear().toString().padStart(4, '0');
  const m = (d.getMonth() + 1).toString().padStart(2, '0');
  const day = d.getDate().toString().padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** يوم محلي بصيغة YYYY-MM-DD، بإزاحة أيام تقويمية محلية من base. */
export function localDay(offsetDays = 0, base: Date = new Date()): string {
  const d = new Date(base);
  d.setDate(d.getDate() + offsetDays);
  return localDateString(d);
}

/** يوم محلي بصيغة YYYYMMDD (حقول أكواد التفعيل). */
export function localYmd(offsetDays = 0, base: Date = new Date()): string {
  return localDay(offsetDays, base).replace(/-/g, '');
}
