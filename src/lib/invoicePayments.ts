/**
 * المسدَّد الحقيقي على الفاتورة = **مجموع التحصيلات المرتبطة بها**.
 * ================================================================
 * عيب مقاس (مراجعة مستقلة ١٣ ديسمبر): الشاشة والمتجر كانوا بيعتمدوا على حقل
 * `invoice.paid`، والفاتورة اللي بتتعمل من الشاشة بتسجّل التحصيل في جدول
 * التحصيلات **مش** في الحقل. ففاتورة ٣٠٠ عليها تحصيل ١٠٠ كانت بتظهر «متبقي ٣٠٠»
 * و«مسدد الآن» يقبل ٢٥٠ فيبقى المسدَّد ٣٥٠ على فاتورة ٣٠٠.
 *
 * القاعدة:
 *  - فيه تحصيلات مرتبطة ⇒ المجموع بتاعهم هو المسدَّد (والحقل مايتضافش فوقهم).
 *  - مفيش تحصيلات (بيانات قديمة) ⇒ الحقل `paid` للتوافق.
 */
import type { Collection, Invoice } from '../types';

/** التحصيلات المرتبطة بفاتورة بعينها */
export function linkedInvoiceCollections(invoiceId: string, collections: Collection[] | undefined): Collection[] {
  if (!invoiceId) return [];
  return (collections || []).filter(c => c && (c as any).invoiceId === invoiceId);
}

/**
 * U-12: فهرس تحصيلات/مرتجعات لكل فاتورة يُبنى مرة واحدة O(C+R).
 * كان حساب المتبقي لكل فاتورة يمسح كل التحصيلات والمرتجعات، ففتح/حفظ/
 * تصدير 10k فاتورة تربيعي (6.5ث مقاسة). الفهرس يحفظ نفس الدلالات حرفيًا:
 * المدفوع القديم (legacy) ومرآة «مسدد الآن» الموثقة والدفعة الزيادة
 * والمرتجع الملغي خارج الحساب.
 */
export interface InvoicePaymentEntry {
  linkedSum: number;
  linkedCount: number;
  hasLegacyPaidRow: boolean;
  allDocumentedMirror: boolean;
  returnedActive: number;
  /** تسويات عميل مربوطة بالفاتورة (قرار المالك: الربط اختياري) */
  settledActive: number;
}
export interface InvoicePaymentIndex {
  byInvoice: Map<string, InvoicePaymentEntry>;
  legacyPaid(invoice: Invoice | null | undefined): number;
  paidTotal(invoice: Invoice | null | undefined): number;
  returned(invoice: Invoice | null | undefined): number;
  remaining(invoice: Invoice | null | undefined): number;
  overpaid(invoice: Invoice | null | undefined): number;
}

const isDocumentedMirrorRow = (c: any): boolean =>
  String(c?.source || '') === 'paidNow'
  || /مسدد الآن|مع فاتورة|مع الفاتورة/.test(String(c?.notes || ''));

export function buildInvoicePaymentIndex(
  collections: Collection[] | undefined,
  returns?: { invoiceId?: string; total?: number; cancelledAt?: string }[],
  settlements?: { invoiceId?: string; amount?: number }[]
): InvoicePaymentIndex {
  const byInvoice = new Map<string, InvoicePaymentEntry>();
  const entry = (id: string): InvoicePaymentEntry => {
    let e = byInvoice.get(id);
    if (!e) {
      e = { linkedSum: 0, linkedCount: 0, hasLegacyPaidRow: false, allDocumentedMirror: true, returnedActive: 0, settledActive: 0 };
      byInvoice.set(id, e);
    }
    return e;
  };
  for (const c of collections || []) {
    if (!c || !(c as any).invoiceId) continue;
    const e = entry(String((c as any).invoiceId));
    e.linkedSum += Number((c as any).amount) || 0;
    e.linkedCount += 1;
    if (String((c as any).id).startsWith('legacy-paid-')) e.hasLegacyPaidRow = true;
    if (!isDocumentedMirrorRow(c)) e.allDocumentedMirror = false;
  }
  for (const r of returns || []) {
    if (!r || r.cancelledAt || !r.invoiceId) continue;
    entry(String(r.invoiceId)).returnedActive += Number(r.total) || 0;
  }
  for (const s of settlements || []) {
    if (!s || !s.invoiceId) continue;
    entry(String(s.invoiceId)).settledActive += Number(s.amount) || 0;
  }
  const legacyPaid = (invoice: Invoice | null | undefined): number => {
    if (!invoice) return 0;
    const fieldPaid = Number((invoice as any).paid) || 0;
    if (fieldPaid <= 0.005) return 0;
    const e = byInvoice.get(String(invoice.id));
    if (e?.hasLegacyPaidRow) return 0;
    const linkedSum = e?.linkedSum || 0;
    if (Math.abs(fieldPaid - linkedSum) > 0.005) return fieldPaid;
    const documentedMirror = !!e && e.linkedCount > 0 && e.allDocumentedMirror;
    return documentedMirror ? 0 : fieldPaid;
  };
  const paidTotal = (invoice: Invoice | null | undefined): number => {
    if (!invoice) return 0;
    return (byInvoice.get(String(invoice.id))?.linkedSum || 0) + legacyPaid(invoice);
  };
  const returned = (invoice: Invoice | null | undefined): number =>
    invoice ? (byInvoice.get(String(invoice.id))?.returnedActive || 0) : 0;
  return {
    byInvoice, legacyPaid, paidTotal, returned,
    remaining: (invoice) => invoice
      ? Math.max(0, (Number(invoice.total) || 0) - paidTotal(invoice) - returned(invoice)
        - (byInvoice.get(String(invoice.id))?.settledActive || 0)) : 0,
    overpaid: (invoice) => {
      if (!invoice) return 0;
      const over = paidTotal(invoice) + returned(invoice)
        + (byInvoice.get(String(invoice.id))?.settledActive || 0) - (Number(invoice.total) || 0);
      return Math.round((over > 0 ? over : 0) * 100) / 100;
    }
  };
}

/** المسدَّد الحقيقي: مجموع التحصيلات المرتبطة، أو الحقل القديم لو مفيش تحصيلات */
/**
 * المدفوع القديم المكتوب في حقل `paid` (مش ممثَّل في التحصيلات).
 * R10: الحقل بقى **مكتوب بصفر** من كل مسارات الكتابة (`withPaidNow` مش بيكتبه)،
 * فأي قيمة فيه فلوس حقيقية ⇒ بتتحسب **بالمبلغ كله**، مش بالفرق مع التحصيلات.
 * الاستثناء الوحيد: صفوف «مسدد الآن» القديمة اللي كانت بتكتب الحقل مرآة لها.
 */
export function legacyPaidOnInvoice(invoice: Invoice | null | undefined, collections: Collection[] | undefined): number {
  return buildInvoicePaymentIndex(collections).legacyPaid(invoice);
}

export function invoicePaidTotal(invoice: Invoice | null | undefined, collections: Collection[] | undefined): number {
  return buildInvoicePaymentIndex(collections).paidTotal(invoice);
}

/**
 * E200: ترحيل الحقل القديم `paid` مرة واحدة عند التحميل.
 * القاعدة اللي طلبها المراجع: مصدر واحد للقراءة. أي `paid` قديم مش ممثَّل في
 * التحصيلات بيتحوّل لصف تحصيل (بنفس تاريخ الفاتورة) والحقل بيتفضّى، فأي قراءة
 * بعد كده بتشوف التحصيلات بس — مفيش تخمين وقت القراءة ومفيش عد مزدوج.
 */
export function migrateLegacyPaidField<T extends { invoices?: any[]; collections?: any[] }>(input: T): T {
  const invoices = (input.invoices || []) as any[];
  if (!invoices.length) return input;
  const collections = [...((input.collections || []) as any[])];
  // U-12: فهرس واحد بدل مسح التحصيلات لكل فاتورة
  const payIndex = buildInvoicePaymentIndex(collections as any);
  let migrated = 0;
  let cleared = 0;
  const nextInvoices = invoices.map(inv => {
    const fieldPaid = Number(inv?.paid) || 0;
    if (fieldPaid <= 0.005) return inv;
    const linkedSum = payIndex.byInvoice.get(String(inv.id))?.linkedSum || 0;
    // R10: الحقل `paid` بقى **مش** مصدر وقت القراءة، فأي قيمة فيه فلوس حقيقية
    // لازم تتحوّل صف تحصيل **بالمبلغ كله** — مش بالفرق. الاتجاهين كانوا بيضيّعوا:
    // حقل 300 + تحصيل 200 كان بيدي 300 (200 ضاعت) · حقل 50 + تحصيل 200 كان يدي 250
    // بس بالقاعدة القديمة اللي كانت بتسقط الحالة.
    // الاستثناء الوحيد: صفوف «مسدد الآن» القديمة اللي كانت بتكتب الحقل كمرآة
    // لها (paid = مجموع صفوف paidNow) ⇒ دي بتتفضّى من غير صف جديد، منعاً للعد المزدوج.
    const gap = Math.round(payIndex.legacyPaid(inv) * 100) / 100;
    if (gap > 0.005) {
      collections.push({
        id: 'legacy-paid-' + inv.id,
        invoiceId: inv.id,
        customerId: inv.customerId,
        customerName: inv.customerName,
        amount: gap,
        date: inv.date || '',
        method: 'cash',
        notes: 'ترحيل المدفوع السابق على الفاتورة (قبل نظام التحصيلات)',
        createdAt: new Date().toISOString()
      });
      migrated += 1;
      const e = payIndex.byInvoice.get(String(inv.id));
      if (e) { e.linkedSum += gap; e.linkedCount += 1; e.hasLegacyPaidRow = true; e.allDocumentedMirror = false; }
      else payIndex.byInvoice.set(String(inv.id), { linkedSum: gap, linkedCount: 1, hasLegacyPaidRow: true, allDocumentedMirror: false, returnedActive: 0, settledActive: 0 });
    }
    cleared += 1;
    const paid = linkedSum + Math.max(0, gap);
    return { ...inv, paid: 0, remaining: Math.max(0, (Number(inv.total) || 0) - paid) };
  });
  if (!cleared) return input;
  return { ...input, invoices: nextInvoices, collections } as T;
}

/**
 * المتبقي الحقيقي على الفاتورة.
 *
 * R25: كانت بتحسب `total − المدفوع` **بلا مرتجعات** ⇒ ٧٠٠ مقابل ٥٠٠ في الشاشة
 * لنفس الفاتورة (دالة كامنة بتحسب غلط = فخ للجولة الجاية). بقت تخصم المرتجعات
 * السارية لما تتمرّر، و`syncInvoiceRemaining` بيستخدمها فبقى فيه مصدر واحد.
 */
/**
 * AGP-191 (r57): الزايد على الفاتورة = المسدد + قيمة المرتجعات السارية − الإجمالي.
 * الصيغة اللي كانت في المتجر `paid − returned − total` بإشارة مقلوبة (اتنسخت من
 * نمط الاستلامات اللي مالوش مرتجعات): فاتورة ١٠٠٠ · مسدد ٩٠٠ · مرتجع ٢٠٠ كانت
 * بتطلع −٣٠٠ بدل +١٠٠ ⇒ مفيش تنبيه ومفيش رصيد دائن مسجَّل، والعميل مدين للبرنامج
 * بمبلغ هو مش مدين بيه. مصدر واحد للرقم ده.
 */
export function invoiceOverpaid(
  invoice: Invoice | null | undefined,
  collections: Collection[] | undefined,
  returns?: { invoiceId?: string; total?: number; cancelledAt?: string }[],
  settlements?: { invoiceId?: string; amount?: number }[]
): number {
  return buildInvoicePaymentIndex(collections, returns, settlements).overpaid(invoice);
}

export function invoiceRemaining(
  invoice: Invoice | null | undefined,
  collections: Collection[] | undefined,
  returns?: { invoiceId?: string; total?: number; cancelledAt?: string }[],
  settlements?: { invoiceId?: string; amount?: number }[]
): number {
  return buildInvoicePaymentIndex(collections, returns, settlements).remaining(invoice);
}

/** توافق Band B: نفس فهرس U-12 الواحد، بلا تعريف مكرر. */
export function legacyPaidFromIndex(invoice: any, index: InvoicePaymentIndex): number {
  return index.legacyPaid(invoice);
}
export function invoicePaidFromIndex(invoice: any, index: InvoicePaymentIndex): number {
  return index.paidTotal(invoice);
}
export function invoiceRemainingFromIndex(invoice: any, index: InvoicePaymentIndex): number {
  return index.remaining(invoice);
}
export function invoiceOverpaidFromIndex(invoice: any, index: InvoicePaymentIndex): number {
  return index.overpaid(invoice);
}
