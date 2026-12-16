/**
 * المصادر المقبولة لشعار المحل — مصدر واحد يستخدمه فلتر الصور في pdf.ts
 * وحارس سياسة المحتوى، فمايحصلش تناقض بين اللي الفلتر بيقبله واللي الـCSP بيسمح به.
 */
export const LOGO_ACCEPTED_SCHEMES = ['data', 'https'] as const;

/** regex مبني من نفس القائمة، بدل نص مكتوب بيد */
export function logoSourceRegex(): RegExp {
  const alts = LOGO_ACCEPTED_SCHEMES.map(s => (s === 'data' ? 'data:image\\/(png|jpe?g|gif|webp|svg\\+xml);base64,' : s + ':\\/\\/')).join('|');
  return new RegExp('^(' + alts + ')', 'i');
}

/**
 * التنفيذ الوحيد للقرار: بيرجّع المصدر لو مقبول، و'' لو مش مقبول.
 * pdf.ts بينادي الدالة دي نفسها — مفيش تطبيق تاني للفلتر يقدر يبعد عن التصريح.
 */
export function sanitizeLogoSource(value: string | null | undefined): string {
  if (!value) return '';
  const v = String(value).trim();
  return logoSourceRegex().test(v) ? v : '';
}
