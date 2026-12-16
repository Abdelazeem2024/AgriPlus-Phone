/**
 * سجل أخطاء محلي + ملف تشخيص
 * ==========================
 * كل خطأ في التشغيل كان بيروح للكونسول بس، فلو العميل قال «البرنامج بيعمل
 * حاجة غريبة» مفيش أثر يتقرأ. هنا بنسجّل آخر 200 خطأ في المتصفح/الهاتف،
 * ومعاهم بيانات التشخيص، ويقدر العميل يصدّرهم من الإعدادات ويبعتهم.
 */
import type { AppData } from '../db/storage';
import { getLastLegacyLinkReport } from '../db/storage';
// رقم النسخة من package.json نفسه — مش من متغير بيئة غير معرَّف
import { version as appVersion } from '../../package.json';

export interface ErrorEntry {
  time: string;
  source: string;
  message: string;
  stack?: string;
}

const STORAGE_KEY = 'agri-plus-error-log';
const MAX_ENTRIES = 200;

export function logError(source: string, error: unknown): void {
  try {
    const err = error as any;
    const entry: ErrorEntry = {
      time: new Date().toISOString(),
      source,
      message: String(err?.message || err || 'خطأ غير معروف'),
      stack: err?.stack ? String(err.stack).slice(0, 4000) : undefined
    };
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
    return Array.isArray(parsed) ? parsed : [];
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
    // ربط الصفوف القديمة: كام اتربط وكام فضل غامض (ده اللي العميل لازم يعرفه)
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
