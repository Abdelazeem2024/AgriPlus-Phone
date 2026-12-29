/**
 * M-064: بحث عربي مطبّع واحد لكل الشاشات والمنتقيات.
 * «احمد» يلاقي «أحمد»، «مدرسه» تلاقي «مدرسة»، «عبد الله» تلاقي
 * «عبدالله»، وأرقام الهاتف بالأرقام العربية أو اللاتينية سواء.
 */
export function normalizeSearchText(text: unknown): string {
  return String(text ?? '')
    .replace(/[أإآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىي]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/ـ/g, '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const compact = (s: string) => s.replace(/\s+/g, '');
const digitsOnly = (s: string) => s.replace(/\D/g, '');

/** مطابقة بحث: أي حقل من الحقول يطابق الاستعلام بعد التطبيع. */
export function matchesSearch(query: unknown, ...fields: unknown[]): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  const cq = compact(q);
  const dq = digitsOnly(q);
  return fields.some(f => {
    const v = normalizeSearchText(f);
    if (!v) return false;
    if (v.includes(q) || compact(v).includes(cq)) return true;
    // هاتف/رقم فاتورة: الأرقام بس، بلا مسافات أو شرطات
    return dq.length >= 2 && digitsOnly(v).includes(dq);
  });
}

/** U-28: نص بحث مجهّز مرة لكل سجل — القائمة لا تطبّع كل رسم */
export interface PreparedSearchField { text: string; compactText: string; digits: string }
export function prepareSearchFields(...fields: unknown[]): PreparedSearchField[] {
  return fields.map(f => {
    const text = normalizeSearchText(f);
    return { text, compactText: compact(text), digits: digitsOnly(text) };
  }).filter(f => f.text);
}
export function matchesPreparedSearch(query: unknown, prepared: PreparedSearchField[]): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  const cq = compact(q);
  const dq = digitsOnly(q);
  return prepared.some(f => f.text.includes(q) || f.compactText.includes(cq)
    || (dq.length >= 2 && f.digits.includes(dq)));
}
