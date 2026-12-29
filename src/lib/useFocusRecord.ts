import { useContext, useEffect } from 'react';
import { UNSAFE_LocationContext } from 'react-router-dom';
import { focusIdFromSearch } from './globalSearchTarget';

/**
 * U-17: تركيز سجل جاي من البحث العام — يوسّع القائمة لحد ما يظهر،
 * يمرّر له ويظلّله. بيرجع معرّف التركيز للتلوين.
 */
export function useFocusRecord(
  idsInOrder: string[],
  setVisibleCount: (updater: (v: number) => number) => void
): string {
  // برّه <Router> (رسم صفحة لوحدها/تضمين مستقبلي) useLocation بيرمي
  // وبيوقع الصفحة كلها عشان تظليل سجل — السياق نفسه بيرجع null بأمان،
  // فالتركيز يبقى فاضي والصفحة تشتغل. جوه الراوتر نفس القيمة بالحرف.
  const locationCtx = useContext(UNSAFE_LocationContext);
  const focusId = focusIdFromSearch(locationCtx?.location?.search || '');
  const index = focusId ? idsInOrder.indexOf(focusId) : -1;

  useEffect(() => {
    if (index < 0) return;
    setVisibleCount(v => Math.max(v, index + 1));
  }, [index, setVisibleCount]);

  useEffect(() => {
    if (!focusId || index < 0) return;
    const timer = setTimeout(() => {
      try {
        document.querySelector(`[data-focus-id="${CSS.escape(focusId)}"]`)
          ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch { /* بيئة بلا DOM */ }
    }, 60);
    (timer as any)?.unref?.();
    return () => clearTimeout(timer);
  }, [focusId, index]);

  return focusId;
}

export const FOCUS_ROW_CLASS = 'bg-amber-100 dark:bg-amber-900/40 outline outline-2 outline-amber-400';
