/**
 * B-16: الصنف/المندوب الموقوف مايظهرش في أي قائمة اختيار.
 *
 * العيب المقاس: `StockReceipts.tsx` كان بيفلتر بالبحث بس (بلا شرط `active`)،
 * وقوائم المندوبين كمان — فالصنف الموقوف بيتشترى بيه، والمندوب الموقوف
 * بيتعمله استلام ودفعات ومرتجعات. التصفية كانت متكررة في كل شاشة وكل واحدة
 * بتنسى شرط، فنفس البند بيرجع من باب تاني.
 *
 * القاعدة: مصدر واحد — كل شاشة بتختار منها بتقرا من الدوال دي.
 * `active === false` هو الموقوف (الحقل غايب = شغّال، للتوافق مع بيانات قديمة).
 */
import type { AppData } from '../db/storage';

export const isActiveRow = (row: any): boolean => row?.active !== false;

export function activeProducts(data: Pick<AppData, 'products'>): any[] {
  return (data.products || []).filter(isActiveRow);
}

export function activeRepresentatives(data: Pick<AppData, 'representatives'>): any[] {
  return (data.representatives || []).filter(isActiveRow);
}

/** B5/U-036/U-101: عميل موقوف لا يظهر في تحصيل/مرتجع/تعديل فاتورة جديد */
export function activeCustomers(data: Pick<AppData, 'customers'>): any[] {
  return (data.customers || []).filter((c: any) => (c.status ? c.status === 'active' : c.active !== false));
}
