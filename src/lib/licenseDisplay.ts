/**
 * E103: حالة الترخيص المعروضة — مصدر واحد.
 *
 * أثناء التجربة `isLicenseValid()` بترجّع true (لأنها بتحسب صحة التجربة كمان)،
 * فالشاشة كانت بتعرض «البرنامج مفعّل ✓» وتخفي عدّاد الأيام. الحالة الحقيقية
 * هي `license.activated`، مش «صالح».
 */
export interface LicenseBadge {
  kind: 'activated' | 'trial' | 'expired';
  text: string;
  hint: string;
}

export function licenseBadge(license: { activated?: boolean } | null | undefined, trialDaysLeft: number): LicenseBadge {
  if (license?.activated) {
    return { kind: 'activated', text: 'البرنامج مفعّل ✓', hint: '' };
  }
  const days = Math.max(0, Math.floor(Number(trialDaysLeft) || 0));
  if (days <= 0) {
    return { kind: 'expired', text: 'انتهت الفترة التجريبية', hint: 'اطلب كود التفعيل من البائع.' };
  }
  return {
    kind: 'trial',
    text: `نسخة تجريبية — متبقي ${days} ${days === 1 ? 'يوم' : 'أيام'}`,
    hint: 'بعد انتهاء الأيام دي البرنامج هيطلب كود تفعيل. اطلب الكود قبل ما تخلص بالفترة اللي تناسبك.'
  };
}
