/**
 * U-16: موعد انتهاء الترخيص/التجربة كمصدر واحد للتحذير والقفل.
 * تحذير قبل ساعة، والقفل في موعده بلا تأجيل مفتوح. الدائم بلا موعد.
 */
export const LICENSE_WARN_MS = 60 * 60 * 1000;

export interface LicenseExpiryInput {
  license?: { activated?: boolean; type?: string; expiresAt?: string } | null;
  trialStart?: string;
  trialPeriodDays?: number;
  /** بداية التجربة الفعلية (الأقدم بين الملف والأنكور) لو محسوبة برّه */
  trialStartMs?: number;
}

export function licenseExpiryMs(input: LicenseExpiryInput): number | null {
  const lic = input.license;
  if (lic?.activated) {
    const type = String(lic.type || '').toLowerCase();
    if (type === 'permanent' || type === 'full' || type === 'lifetime') return null;
    const ms = lic.expiresAt ? Date.parse(lic.expiresAt) : NaN;
    return Number.isFinite(ms) ? ms : null;
  }
  const start = input.trialStartMs && input.trialStartMs > 0
    ? input.trialStartMs
    : Date.parse(String(input.trialStart || ''));
  if (!Number.isFinite(start)) return null;
  const days = Number(input.trialPeriodDays ?? 30);
  if (!Number.isFinite(days) || days <= 0) return null;
  return start + days * 24 * 60 * 60 * 1000;
}

export type LicensePhase = 'open' | 'warn' | 'expired';

export function licensePhase(expiryMs: number | null, nowMs: number): LicensePhase {
  if (expiryMs == null) return 'open';
  if (nowMs >= expiryMs) return 'expired';
  if (expiryMs - nowMs <= LICENSE_WARN_MS) return 'warn';
  return 'open';
}

/** دقائق متبقية للتحذير (١..٦٠) */
export function licenseWarnMinutes(expiryMs: number, nowMs: number): number {
  return Math.max(1, Math.ceil((expiryMs - nowMs) / 60000));
}
