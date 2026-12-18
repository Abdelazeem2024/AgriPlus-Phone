/**
 * M-006: نتيجة مميزة لحجب الكتابة المكررة.
 * الحارس كان بيرجّع نتيجة العملية الأولى (true غالبًا) فالشاشة تقفل كأن
 * التانية اتسجلت. دلوقتي بيرجّع 'duplicate': الشاشة تفضل مفتوحة بمدخلاتها،
 * ومن غير رسالة فشل تانية (تنبيه الحجب نفسه ظهر خلاص).
 */
export const DUPLICATE_WRITE = 'duplicate' as const;
export type WriteResult = boolean | typeof DUPLICATE_WRITE;

/** نجاح حقيقي بس — 'duplicate' وfalse الاتنين مش نجاح. */
export function isWriteSuccess(result: unknown): boolean {
  return result === true;
}
