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

/** المسدَّد الحقيقي: مجموع التحصيلات المرتبطة، أو الحقل القديم لو مفيش تحصيلات */
/**
 * المدفوع القديم المكتوب في حقل `paid` (مش ممثَّل في التحصيلات).
 * R10: الحقل بقى **مكتوب بصفر** من كل مسارات الكتابة (`withPaidNow` مش بيكتبه)،
 * فأي قيمة فيه فلوس حقيقية ⇒ بتتحسب **بالمبلغ كله**، مش بالفرق مع التحصيلات.
 * الاستثناء الوحيد: صفوف «مسدد الآن» القديمة اللي كانت بتكتب الحقل مرآة لها.
 */
export function legacyPaidOnInvoice(invoice: Invoice | null | undefined, collections: Collection[] | undefined): number {
  if (!invoice) return 0;
  const fieldPaid = Number((invoice as any).paid) || 0;
  if (fieldPaid <= 0.005) return 0;
  const linked = linkedInvoiceCollections(invoice.id, collections);
  // لو الترحيل اتعمل قبل كده (فيه صف legacy-paid) الحقل بقى أثر — مايتعدّش تاني
  if (linked.some(c => String((c as any).id).startsWith('legacy-paid-'))) return 0;
  // الحقل **مرآة** لمجموع التحصيلات وقت الكتابة. لو مطابق ⇒ مش فلوس زيادة.
  // لو مختلف ⇒ ده مبلغ قديم مستقل (حقل أكبر: دفعة قديمة · أصغر: دفعة مش ممثَّلة)
  // ⇒ بيتحسب **بالمبلغ كله** مرة واحدة.
  const linkedSum = linked.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  if (Math.abs(fieldPaid - linkedSum) > 0.005) return fieldPaid;
  // U-053 (غموض قديم): التساوي وحده مش دليل مرآة — paid قديم ٣٠٠ + تحصيل
  // حقيقي ٣٠٠ كان بيُعدّ مرآة فيضيع ٣٠٠. المرآة الموثقة بس هي صفوف
  // «مسدد الآن» (source/ملاحظة صريحة) اللي الحقل كان بينعكس منها؛
  // غير كده الحقل مبلغ مستقل وبيترحّل لصف legacy-paid مرة واحدة.
  const documentedMirror = linked.length > 0 && linked.every(c =>
    String((c as any).source || '') === 'paidNow'
    || /مسدد الآن|مع فاتورة|مع الفاتورة/.test(String((c as any).notes || '')));
  return documentedMirror ? 0 : fieldPaid;
}

export function invoicePaidTotal(invoice: Invoice | null | undefined, collections: Collection[] | undefined): number {
  if (!invoice) return 0;
  const linked = linkedInvoiceCollections(invoice.id, collections);
  const linkedSum = linked.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  // E195: المدفوع القديم (حقل `paid`) حقيقة حصلت، وبتتجمّع مع التحصيلات —
  // إلا الجزء اللي اترحّل لصف تحصيل (منعاً للعد المزدوج).
  // R10: مصدر واحد — التحصيلات + أي حقل قديم **مش مرآة** (بالمبلغ كله).
  // القاعدة القديمة (الحقل أصغر من التحصيلات ⇒ يتجمّع كله، أكبر ⇒ الفرق) كانت
  // بتعدّ مرتين: «مسدد الآن» 300 + تحصيل 200 ⇒ 800 بدل 500، وحقل 300 + تحصيل 200
  // ⇒ 300 بدل 500. القاعدة الحالية مالهاش اتجاهين: الحقل إما مرآة (صفر) أو فلوس.
  return linkedSum + legacyPaidOnInvoice(invoice, collections);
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
  let migrated = 0;
  let cleared = 0;
  const nextInvoices = invoices.map(inv => {
    const fieldPaid = Number(inv?.paid) || 0;
    if (fieldPaid <= 0.005) return inv;
    const linkedSum = collections
      .filter(c => c && c.invoiceId === inv.id)
      .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
    // R10: الحقل `paid` بقى **مش** مصدر وقت القراءة، فأي قيمة فيه فلوس حقيقية
    // لازم تتحوّل صف تحصيل **بالمبلغ كله** — مش بالفرق. الاتجاهين كانوا بيضيّعوا:
    // حقل 300 + تحصيل 200 كان بيدي 300 (200 ضاعت) · حقل 50 + تحصيل 200 كان يدي 250
    // بس بالقاعدة القديمة اللي كانت بتسقط الحالة.
    // الاستثناء الوحيد: صفوف «مسدد الآن» القديمة اللي كانت بتكتب الحقل كمرآة
    // لها (paid = مجموع صفوف paidNow) ⇒ دي بتتفضّى من غير صف جديد، منعاً للعد المزدوج.
    const gap = Math.round(legacyPaidOnInvoice(inv, collections) * 100) / 100;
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
  returns?: { invoiceId?: string; total?: number; cancelledAt?: string }[]
): number {
  if (!invoice) return 0;
  const total = Number(invoice.total) || 0;
  const returned = (returns || [])
    .filter(r => !r?.cancelledAt && String(r?.invoiceId || '') === String(invoice.id))
    .reduce((s, r) => s + (Number(r?.total) || 0), 0);
  const over = invoicePaidTotal(invoice, collections) + returned - total;
  return Math.round((over > 0 ? over : 0) * 100) / 100;
}

export function invoiceRemaining(
  invoice: Invoice | null | undefined,
  collections: Collection[] | undefined,
  returns?: { invoiceId?: string; total?: number; cancelledAt?: string }[]
): number {
  if (!invoice) return 0;
  const total = Number(invoice.total) || 0;
  const returned = (returns || [])
    .filter(r => !r?.cancelledAt && String(r?.invoiceId || '') === String(invoice.id))
    .reduce((s, r) => s + (Number(r?.total) || 0), 0);
  return Math.max(0, total - invoicePaidTotal(invoice, collections) - returned);
}
