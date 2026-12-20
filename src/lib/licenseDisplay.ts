/**
 * حالة الترخيص المعروضة — مصدر واحد لكل الشاشات.
 * الدائم بلا عدّاد أبداً (لا 999)، والتجريبي والمؤقت بعدّاد حقيقي،
 * والمنتهي يقال صراحة بدل اختفاء الشارة.
 */
export interface LicenseBadge {
  kind: 'activated' | 'temporary' | 'trial' | 'expired' | 'activation-expired';
  text: string;
  hint: string;
  days: number | null;
}

export function licenseBadge(
  license: { activated?: boolean; type?: string; expiresAt?: string } | null | undefined,
  trialDaysLeft: number
): LicenseBadge {
  const rawDays = Math.floor(Number(trialDaysLeft) || 0);
  if (license?.activated) {
    const type = String(license.type || '').trim().toLowerCase();
    const timed = type === 'yearly' || type === 'temporary' || /^days\d+$/.test(type)
      || (!!license.expiresAt && type !== 'permanent' && type !== 'full' && type !== 'lifetime');
    if (!timed) {
      return { kind: 'activated', text: 'البرنامج مفعّل ✓', hint: '', days: null };
    }
    const expiryMs = license.expiresAt ? Date.parse(license.expiresAt) : NaN;
    const days = Number.isFinite(expiryMs) ? Math.ceil((expiryMs - Date.now()) / 86400000) : 0;
    if (days <= 0) {
      return { kind: 'activation-expired', text: 'انتهى التفعيل', hint: 'اطلب كود التفعيل من البائع.', days: 0 };
    }
    return {
      kind: 'temporary',
      text: `البرنامج مفعّل — متبقي ${days} ${days === 1 ? 'يوم' : 'أيام'}`,
      hint: '',
      days
    };
  }
  const days = Math.max(0, rawDays);
  if (days <= 0) {
    return { kind: 'expired', text: 'انتهت الفترة التجريبية', hint: 'اطلب كود التفعيل من البائع.', days: 0 };
  }
  return {
    kind: 'trial',
    text: `نسخة تجريبية — متبقي ${days} ${days === 1 ? 'يوم' : 'أيام'}`,
    hint: 'اطلب كود التفعيل قبل انتهائها.',
    days
  };
}
