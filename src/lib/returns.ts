/**
 * المرتجع الملغي — صف بيفضل في السجل، وحساباته بتتشال.
 * ====================================================
 * قرار المالك (١٣ ديسمبر): المرتجع مايتحذفش. الصف بيفضل موسوم `[ملغي …] السبب`،
 * والمخزون والرصيد والأرباح بيرجعوا لحالتهم قبل المرتجع. أي قارئ بيحسب فلوس أو
 * مخزون لازم يمر من هنا، وإلا الصف الملغي هيفضل محسوب في رقم ويظهر في شاشة.
 */
export function isCancelledReturn(ret: { cancelledAt?: string } | null | undefined): boolean {
  return !!ret && !!ret.cancelledAt;
}

/** المرتجعات السارية بس (بدون الملغية) */
export function activeReturns<T extends { cancelledAt?: string }>(returns: T[] | undefined): T[] {
  return (returns || []).filter((r) => !r.cancelledAt);
}

/** وسم الصف في الشاشات: «[ملغي 2026-12-13] السبب» */
export function cancelledReturnLabel(ret: { cancelledAt?: string; cancelReason?: string }): string {
  if (!ret.cancelledAt) return '';
  const day = String(ret.cancelledAt).slice(0, 10);
  const reason = (ret.cancelReason || '').trim();
  return reason ? `[ملغي ${day}] ${reason}` : `[ملغي ${day}]`;
}
