/**
 * سطور الفاتورة في شاشة التعديل (R31 / A-02)
 * ==========================================
 * العيب المقاس: الشاشة كانت بتفتكر السطر بمعرّف **الصنف** (`item.productId`).
 * فاتورة فيها سطرين لنفس الصنف بسعرين (6@20 و6@25) كان تعديل كمية السطر
 * التاني بيغيّر الأول كمان، وحذفه بيحذف الاتنين — يعني الفاتورة بتتغيّر في
 * سطور مش المستخدم قصدها.
 *
 * القاعدة: كل سطر له `lineId` داخلي (مش بيتحفظ)، والتعديل والحذف والدمج
 * بيتعاملوا بيه. والدمج بيحصل بس لما الصنف **والسعر** يتطابقوا.
 */
export interface EditableLine {
  lineId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export function setLineQuantity<T extends EditableLine>(lines: T[], lineId: string, quantity: number): T[] {
  return lines.map(l => (l.lineId === lineId ? { ...l, quantity, total: quantity * l.unitPrice } : l));
}

export function removeLine<T extends EditableLine>(lines: T[], lineId: string): T[] {
  return lines.filter(l => l.lineId !== lineId);
}

/** يرجّع السطر اللي المفروض يتجمّع فيه — نفس الصنف **ونفس السعر** بس */
export function findMergeTarget<T extends EditableLine>(lines: T[], productId: string, unitPrice: number): T | undefined {
  return lines.find(l => l.productId === productId && Number(l.unitPrice) === Number(unitPrice));
}
