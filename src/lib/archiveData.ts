/**
 * Band B/U-02+U-08: أرشفة السنوات القديمة.
 * ============================================================
 * المجموعة المغلقة اللي بتتشال: فواتير/تحصيلات/مرتجعات/مصروفات/تدقيق/
 * حركات مخزون قبل تاريخ القطع، بشرط إن مفيش تحصيل أو مرتجع لاحق مربوط
 * بالفاتورة (دي تفضل). الإيصالات والمدفوعات ومرتجعات المندوب والأصناف
 * وطبقات المخزون والمستندات الافتتاحية بتفضل — أساس المخزون وديون
 * المندوب ما يتلمسوش.
 *
 * أرصدة العملاء بتتحفظ بطريقة الفرق: الرصيد قبل، نشيل، الرصيد بعد،
 * والفرق يروح للرصيد الافتتاحي — وبعدها تحقق لكل عميل بفرق لا يتجاوز
 * قرشاً، وإلا الأرشفة كلها بتترفض بلا تطبيق.
 *
 * ترتيب الواجهة إلزامي: ملف الأرشيف الشامل يتصدّر ويتأكد الأول، وبعدها
 * بس الباقي يتطبق. أرقام الفواتير: أرضية العدّاد بتتحفظ قبل الشيل.
 */
import { customerBalance } from './statement';
import { invoiceSeqFloorByDay } from './utils';

export interface ArchivePlan {
  cutoff: string;
  remaining: any;
  counts: Record<string, number>;
  totalRemoved: number;
}

const dateOf = (row: any): string => String(row?.date || row?.createdAt || '').slice(0, 10);

export function planArchive(data: any, cutoff: string): ArchivePlan {
  const invoices: any[] = data.invoices || [];
  const collections: any[] = data.collections || [];
  const returns: any[] = data.returns || [];
  const linkedLater = new Set<string>();
  for (const row of [...collections, ...returns, ...((data.customerSettlements || []) as any[])]) {
    if (row?.invoiceId && dateOf(row) >= cutoff) linkedLater.add(String(row.invoiceId));
  }
  const archivedInvoiceIds = new Set<string>();
  for (const inv of invoices) {
    if (dateOf(inv) && dateOf(inv) < cutoff && !linkedLater.has(String(inv.id))) {
      archivedInvoiceIds.add(String(inv.id));
    }
  }
  const keepLinked = (row: any): boolean => {
    if (!dateOf(row) || dateOf(row) >= cutoff) return true;
    if (!row?.invoiceId) return false;
    // مربوط بفاتورة مؤرشفة = يتشال معاها؛ مربوط بفاتورة باقية = يفضل
    return !archivedInvoiceIds.has(String(row.invoiceId));
  };
  const remaining: any = { ...data };
  const counts: Record<string, number> = {};
  const strip = (key: string, keep: (row: any) => boolean) => {
    const rows: any[] = Array.isArray(data[key]) ? data[key] : [];
    remaining[key] = rows.filter(keep);
    counts[key] = rows.length - remaining[key].length;
  };
  strip('invoices', inv => !archivedInvoiceIds.has(String(inv.id)));
  strip('collections', keepLinked);
  // تسوية قديمة تتشال مع الفترة وأثرها يترحّل للافتتاحي بفرق الرصيد،
  // والمربوطة بفاتورة باقية تفضل معاها (keepLinked) لا يتيمة الربط.
  strip('customerSettlements', keepLinked);
  strip('returns', keepLinked);
  strip('expenses', row => !dateOf(row) || dateOf(row) >= cutoff);
  strip('auditLogs', row => !dateOf(row) || dateOf(row) >= cutoff);
  strip('stockMovements', row => !dateOf(row) || dateOf(row) >= cutoff);

  // أرضية عدّاد أرقام الفواتير قبل ما القديم يتشال
  const floor = invoiceSeqFloorByDay([
    ...invoices.map((i: any) => String(i?.number || '')),
    ...((data.auditLogs || []).map((a: any) => String(a?.details || '')))
  ]);
  const counters: Record<string, number> = {
    ...((data.settings?.invoiceSeq || {}) as Record<string, number>)
  };
  for (const [day, seq] of Object.entries(floor)) {
    counters[day] = Math.max(Number(counters[day]) || 0, seq);
  }
  remaining.settings = { ...(data.settings || {}), invoiceSeq: counters };

  // أرصدة العملاء بطريقة الفرق + تحقق كامل
  const customers: any[] = data.customers || [];
  remaining.customers = customers.map((c: any) => ({ ...c }));
  for (const customer of remaining.customers) {
    const before = customerBalance(String(customer.id), data);
    const after = customerBalance(String(customer.id), remaining);
    const delta = Math.round((before - after) * 100) / 100;
    if (delta !== 0) {
      customer.openingBalance = Math.round(
        ((Number(customer.openingBalance) || 0) + delta) * 100) / 100;
    }
  }
  for (const customer of remaining.customers) {
    const before = customerBalance(String(customer.id), data);
    const after = customerBalance(String(customer.id), remaining);
    if (Math.abs(before - after) > 0.01) {
      throw new Error(
        `الأرشفة اترفضت: رصيد العميل «${customer.name || customer.id}» كان هيتغيّر `
        + `من ${before} إلى ${after}. لم يتم حذف أي حاجة.`);
    }
  }
  const totalRemoved = Object.values(counts).reduce((a, b) => a + b, 0);
  return { cutoff, remaining, counts, totalRemoved };
}
