/**
 * U-11: زر رجوع أندرويد. MainActivity بينادي window.__agriAndroidBack
 * قبل الرجوع الافتراضي؛ المعالج بيرجّع true لو تولّى الرجوع بنفسه
 * (تأكيد/خروج)، وfalse/غيابه = الرجوع الافتراضي زي ما هو.
 */
export type AndroidBackHandler = () => boolean;

export function installAndroidBackHandler(handler: AndroidBackHandler): () => void {
  const w: any = globalThis as any;
  const prev = w.__agriAndroidBack;
  w.__agriAndroidBack = () => {
    try { return handler() === true; } catch { return false; }
  };
  return () => {
    if (prev) w.__agriAndroidBack = prev;
    else delete w.__agriAndroidBack;
  };
}
