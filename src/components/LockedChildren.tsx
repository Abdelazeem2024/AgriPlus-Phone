import React, { type ReactNode } from 'react';

/**
 * إصلاح المراجع (عيب ٥): شجرة حية تحت طبقة قفل (سكون/ترخيص منتهي).
 * aria-hidden + pointer-events بيحجبوا اللمس وقارئ الشاشة بس — Tab
 * ولوحة مفاتيح خارجية كانت بتوصل لحقول النموذج خلف القفل وتكتب فيها.
 * inert بيطلع الشجرة من ترتيب التركيز والتفاعل كله، وبديل التركيز
 * (blur فوري عند أي focus يدخل) بيغطي بيئة ما بتدعمش inert.
 * الشجرة ما بتتفكش: النموذج المفتوح يفضل زي ما هو بعد الفتح.
 */
export default function LockedChildren({ children }: { children: ReactNode }) {
  return (
    <div
      aria-hidden="true"
      data-testid="locked-children"
      style={{ pointerEvents: 'none' }}
      ref={(el) => { if (el) (el as any).inert = true; }}
      onFocusCapture={(e) => {
        const t = e.target as HTMLElement | null;
        if (t && typeof t.blur === 'function') t.blur();
      }}
    >
      {children}
    </div>
  );
}
