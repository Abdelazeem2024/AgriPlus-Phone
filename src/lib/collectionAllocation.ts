/**
 * توزيع التحصيل — مصدر واحد (B3 / N41-01 / U-021)
 * =================================================
 * العيب الجديد في 1.7.41: التوزيع كان بيبدأ كل مرة بسداد الرصيد الافتتاحي
 * كاملًا من حقل العميل الخام، فافتتاحي ٥٠٠ + فاتورة ١٠٠٠ وتحصيلان ٥٠٠+٥٠٠
 * كانوا صفّي افتتاحي والفاتورة ما تتسددش. الحقل الخام ما بينقصش بالسداد؛
 * اللي بينقص هو **المتبقي من الافتتاحي** = الافتتاحي − صفوف سداد الافتتاحي
 * المسجلة − أي تحصيل حر/مقدمة غير مربوط (فلوس وصلت فعلًا وبتغطي أقدم دين).
 */
import type { Collection } from '../types';

export const roundMoney = (n: number): number =>
  Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;

/** صف سداد افتتاحي: الوسم الصريح، أو صفوف 1.7.41 القديمة بملاحظتها */
export function isOpeningSettlement(c: Collection | any): boolean {
  if (!c || c.invoiceId) return false;
  if (c.openingSettlement === true) return true;
  return /(^|—\s*)سداد رصيد افتتاحي\s*$/.test(String(c.notes || '').trim());
}

export function openingSettledAmount(customerId: string, collections: Collection[] | undefined): number {
  return roundMoney((collections || [])
    .filter(c => c && String(c.customerId) === String(customerId) && isOpeningSettlement(c))
    .reduce((s, c) => s + (Number(c.amount) || 0), 0));
}

/** تحصيلات حرة/مقدمة غير مربوطة بفاتورة ومش سداد افتتاحي موسوم */
export function unlinkedCollectionAmount(customerId: string, collections: Collection[] | undefined): number {
  return roundMoney((collections || [])
    .filter(c => c && String(c.customerId) === String(customerId) && !c.invoiceId && !isOpeningSettlement(c))
    .reduce((s, c) => s + (Number(c.amount) || 0), 0));
}

/**
 * المتبقي الحقيقي من الرصيد الافتتاحي الموجب.
 * الافتتاحي السالب رصيد دائن للعميل — مفيش «سداد» عليه.
 */
export function openingBalanceRemaining(
  customer: { id: string; openingBalance?: number } | null | undefined,
  collections: Collection[] | undefined
): number {
  if (!customer) return 0;
  const opening = roundMoney(Number(customer.openingBalance) || 0);
  if (opening <= 0) return 0;
  const covered = openingSettledAmount(customer.id, collections)
    + unlinkedCollectionAmount(customer.id, collections);
  return Math.max(0, roundMoney(opening - covered));
}

export interface AllocationSlice { kind: 'opening' | 'invoice'; invoiceId?: string; amount: number }

/**
 * توزيع مبلغ على الافتتاحي المتبقي ثم الفواتير الأقدم — بالقرش،
 * فمفيش كسور float (0.199999…) ومفيش جزء بيضيع: left لازم يبقى صفر
 * وإلا المبلغ أكبر من القابل للتوزيع وبيترفض قبل الكتابة.
 */
export function allocateCollection(
  amount: number,
  openingRemaining: number,
  openInvoices: { id: string; remaining: number }[]
): { slices: AllocationSlice[]; left: number; allocatable: number } {
  let left = roundMoney(amount);
  const slices: AllocationSlice[] = [];
  const openingTake = Math.min(roundMoney(openingRemaining), left);
  if (openingTake > 0.005) {
    slices.push({ kind: 'opening', amount: roundMoney(openingTake) });
    left = roundMoney(left - openingTake);
  }
  for (const inv of openInvoices || []) {
    if (left <= 0.005) break;
    const take = Math.min(roundMoney(inv.remaining), left);
    if (take > 0.005) {
      slices.push({ kind: 'invoice', invoiceId: inv.id, amount: roundMoney(take) });
      left = roundMoney(left - take);
    }
  }
  const allocatable = roundMoney(roundMoney(openingRemaining)
    + (openInvoices || []).reduce((s, x) => s + roundMoney(x.remaining), 0));
  return { slices, left: roundMoney(left), allocatable };
}
