/**
 * سجل أخطاء محلي + ملف تشخيص
 * ==========================
 * بنسجّل آخر 200 خطأ، والعميل يصدّرهم من الإعدادات ويبعتهم.
 *
 * U-23: الرسالة كانت بتتسجل وتتصدّر حرفيًا، فممكن تحمل اسم عميل/مبلغ/
 * مسار ملف لحد غريب. دلوقتي السياق الحساس بيتنقّى **وقت التسجيل**
 * وعند قراءة سجل قديم/بناء التشخيص كمان: مقتبسات، أسماء بعد كلمات
 * سياق (عميل/مندوب/مورد/صنف)، أرقام ومبالغ، مسارات وروابط وبريد
 * ورموز طويلة. اللي يفضل: وصف عام ومواضع كود (ملف:سطر).
 * والإعدادات بتحذّر قبل التصدير للمشاركة.
 */
import type { AppData } from '../db/storage';
import { getLastLegacyLinkReport } from '../db/storage';
import { version as appVersion } from '../../package.json';

export interface ErrorEntry {
  time: string;
  source: string;
  message: string;
  stack?: string;
}

const STORAGE_KEY = 'agri-plus-error-log';
const MAX_ENTRIES = 200;
const REDACTED = '[محذوف]';

/** تنقية سياق حساس من رسالة خطأ — أسماء/مبالغ/مسارات ما تسافرش */
export function sanitizeDiagnosticText(input: unknown): string {
  let text = String(input ?? '');
  text = text.replace(/«[^»]*»|"[^"\n]*"|'[^'\n]*'/g, REDACTED);
  text = text.replace(/https?:\/\/\S+/g, REDACTED);
  text = text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, REDACTED);
  text = text.replace(/[A-Za-z]:\\[^\s"']+/g, REDACTED);
  text = text.replace(/(?:file:\/\/)?(?:\/[\w.\-~%]+)+\/?/g, REDACTED);
  // أسماء بعد كلمات سياق: «العميل أحمد محمد» ⇒ «العميل [محذوف]»
  text = text.replace(
    /(العميل|عميل|المندوب|مندوب|المورد|مورد|الصنف|صنف|الاسم|اسم|المحل|محل)\s+[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+){0,2}/g,
    `$1 ${REDACTED}`
  );
  text = text.replace(/[A-Za-z0-9+/=_-]{24,}/g, REDACTED);
  // أرقام ومبالغ وهواتف (عربي/هندي/إنجليزي، بفواصل وعشرية)
  text = text.replace(/[0-9\u0660-\u0669\u06F0-\u06F9][0-9\u0660-\u0669\u06F0-\u06F9.,٬٫_-]*/g, '[رقم]');
  return text.slice(0, 1000);
}

/** stack: أسماء دوال وملف:سطر بس — المسار الكامل بيتمسح */
export function sanitizeDiagnosticStack(input: unknown): string | undefined {
  if (!input) return undefined;
  const lines = String(input).split('\n').slice(0, 30).map(line => {
    if (!/^\s*at\s/.test(line)) return sanitizeDiagnosticText(line);
    return line
      .replace(/(?:file:\/\/)?(?:\/[\w.\-~%]+)+\//g, '')
      .replace(/[A-Za-z]:\\(?:[^\s\\]+\\)+/g, '')
      .replace(/https?:\/\/\S+?\//g, '')
      .slice(0, 300);
  });
  return lines.join('\n').slice(0, 4000);
}

function sanitizeEntry(entry: any): ErrorEntry {
  return {
    time: String(entry?.time || ''),
    source: sanitizeDiagnosticText(entry?.source || ''),
    message: sanitizeDiagnosticText(entry?.message || 'خطأ غير معروف'),
    stack: sanitizeDiagnosticStack(entry?.stack)
  };
}

export function logError(source: string, error: unknown): void {
  try {
    const err = error as any;
    const entry = sanitizeEntry({
      time: new Date().toISOString(),
      source,
      message: String(err?.message || err || 'خطأ غير معروف'),
      stack: err?.stack ? String(err.stack) : undefined
    });
    const list = getErrorLog();
    list.unshift(entry);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_ENTRIES)));
  } catch {
    /* لا يجوز أن يسقط التسجيل نفسه التطبيق */
  }
}

export function getErrorLog(): ErrorEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    // سجل قديم قبل التنقية بيتنقّى عند القراءة — التصدير ما يحملش الخام
    return Array.isArray(parsed) ? parsed.map(sanitizeEntry) : [];
  } catch {
    return [];
  }
}

export function clearErrorLog(): void {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}

/** ملف تشخيص واحد: نسخة البرنامج، وضع التخزين، إحصاءات البيانات، وآخر الأخطاء */
export function buildDiagnostics(data: AppData | null, extra: Record<string, string> = {}): string {
  return JSON.stringify({
    generatedAt: new Date().toISOString(),
    app: 'Agri Plus',
    version: appVersion,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    storageMode: extra.storageMode || '',
    counts: data ? {
      customers: data.customers?.length || 0,
      products: data.products?.length || 0,
      invoices: data.invoices?.length || 0,
      collections: data.collections?.length || 0,
      returns: data.returns?.length || 0,
      stockMovements: data.stockMovements?.length || 0
    } : null,
    legacyLink: getLastLegacyLinkReport(),
    errors: getErrorLog()
  }, null, 2);
}

/** تسجيل تلقائي لأي خطأ غير ملتقط — يُستدعى مرة عند بدء التطبيق */
export function installGlobalErrorLogging(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', (event) => {
    logError('window.error', event.error || event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    logError('unhandledrejection', (event as PromiseRejectionEvent).reason);
  });
}
