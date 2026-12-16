/**
 * ربط الصفوف القديمة (قبل ما نضيف المعرّفات) — في مسار التحميل المشترك
 * عشان الحاسوب والموبايل يطبقوا نفس القواعد (E29، E34، E67).
 *
 * القاعدة: نطابق النص بعد التطبيع (تشذيب + دمج المسافات + توحيد الأرقام)
 * ولا نخمّن لو فيه أكثر من احتمال: الحالة الغامضة تُترك بلا ربط وتُعدّ.
 */

export interface LegacyLinkReport {
  collectionsLinked: number;
  collectionsAmbiguous: number;
  returnsLinked: number;
  returnsAmbiguous: number;
  paymentsLinked: number;
  paymentsAmbiguous: number;
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** نص موحَّد للمقارنة: مسافات مدموجة، أرقام إنجليزية، بلا علامات زيادة */
export function normalizeNote(value: unknown): string {
  if (value == null) return '';
  let s = String(value);
  s = s.replace(/[٠-٩]/g, d => String(AR_DIGITS.indexOf(d)))
       .replace(/[۰-۹]/g, d => String(FA_DIGITS.indexOf(d)));
  return s.replace(/\s+/g, ' ').trim();
}

/** قوالب الملاحظة اللي البرنامج القديم كان بيكتبها للتحصيل المرتبط */
const COLLECTION_TEMPLATES = ['تحصيل مع فاتورة البيع ', 'تحصيل مع فاتورة '];
const RETURN_TEMPLATES = ['مرتجع مع فاتورة البيع ', 'مرتجع مع فاتورة '];

/**
 * الربط بالقالب اللي البرنامج القديم كتبه فقط — لا أي ملاحظة فيها الرقم.
 * التحصيل الحر اللي المستخدم كتب فيه رقم الفاتورة بيده يفضل حر (E67).
 */
function isLegacyInvoiceNote(note: string, number: string, templates: string[]): boolean {
  const n = normalizeNote(number);
  if (!n) return false;
  return templates.some(t => note === normalizeNote(t + number));
}

/** هل رقم الفاتورة موجود كنص مستقل داخل الملاحظة؟ */
function noteHasNumber(note: string, number: string): boolean {
  const n = normalizeNote(number);
  if (!n) return false;
  const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'u').test(note);
}

/** نص السداد القديم المرتبط باستلام مندوب */
export function legacyPaymentNote(receiptId: string): string {
  return 'سداد مع فاتورة استلام ' + String(receiptId || '').slice(0, 8);
}

function linkByNumber<T extends { invoiceId?: string; notes?: string }>(
  rows: T[], invoices: Array<{ id: string; number: string }>, templates: string[]
): { linked: number; ambiguous: number } {
  let linked = 0, ambiguous = 0;
  for (const row of rows) {
    if (row.invoiceId) continue;
    const note = normalizeNote(row.notes);
    if (!note) continue;
    const hits = invoices.filter(inv => isLegacyInvoiceNote(note, inv.number, templates));
    if (hits.length === 1) { row.invoiceId = hits[0].id; linked++; }
    else if (hits.length > 1) ambiguous++;
  }
  return { linked, ambiguous };
}

/**
 * يربط في مكانه (mutates) ويرجّع الأعداد. يُستدعى من normalizeData،
 * فالمسارين (SQLite على الحاسوب وملف الموبايل) بياخدوا نفس النتيجة.
 */
export function linkLegacyRows(data: any): LegacyLinkReport {
  const invoices = Array.isArray(data?.invoices) ? data.invoices : [];
  const receipts = Array.isArray(data?.stockReceipts) ? data.stockReceipts : [];
  const col = linkByNumber(Array.isArray(data?.collections) ? data.collections : [], invoices, COLLECTION_TEMPLATES);
  const ret = linkByNumber(Array.isArray(data?.returns) ? data.returns : [], invoices, RETURN_TEMPLATES);

  let paymentsLinked = 0, paymentsAmbiguous = 0;
  for (const p of (Array.isArray(data?.payments) ? data.payments : [])) {
    if (p.receiptId) continue;
    const note = normalizeNote(p.notes);
    if (!note) continue;
    const hits = receipts.filter((r: any) =>
      normalizeNote(legacyPaymentNote(r.id)) === note ||
      (r.id && noteHasNumber(note, String(r.id))));
    if (hits.length === 1) { p.receiptId = hits[0].id; paymentsLinked++; }
    else if (hits.length > 1) paymentsAmbiguous++;
  }

  return {
    collectionsLinked: col.linked, collectionsAmbiguous: col.ambiguous,
    returnsLinked: ret.linked, returnsAmbiguous: ret.ambiguous,
    paymentsLinked, paymentsAmbiguous
  };
}

/** كل التحصيلات/المرتجعات المرتبطة بفاتورة: بالمعرّف أو (للقديم) برقم الفاتورة */
export function linkedCollectionsFor(data: any, invoice: { id: string; number: string }): any[] {
  return (data?.collections || []).filter((c: any) =>
    c.invoiceId === invoice.id ||
    (!c.invoiceId && isLegacyInvoiceNote(normalizeNote(c.notes), invoice.number, COLLECTION_TEMPLATES)));
}

export function linkedReturnsFor(data: any, invoice: { id: string; number: string }): any[] {
  return (data?.returns || []).filter((r: any) =>
    r.invoiceId === invoice.id ||
    (!r.invoiceId && isLegacyInvoiceNote(normalizeNote(r.notes), invoice.number, RETURN_TEMPLATES)));
}
