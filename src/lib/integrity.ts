/**
 * كشف التلاعب الخفيف (قرار المالك ١٣ ديسمبر): **يلاحظ وينبّه، مش يمنع**.
 * =====================================================================
 * البرنامج ما بيقفلش، وما بيمنعش التفعيل، وما بيعرضش شاشة توقف — عميل دافع
 * مايتحبسش بسبب إنذار غلط (مضاد فيروسات، تحديث نظام، ساعة غلط).
 *
 * اللي بيتقاس فعلاً على الهاتف:
 *  (أ) النسخة المثبتة مقابل بيان التحديث الموقّع — **بس** لو فيه بيان اتقرأ فعلاً.
 *      مفيش نت أو لسه مافيش فحص ⇒ مفيش تحذير خالص (الإنذار الكاذب أسوأ من مفيش).
 *  (ب) تعديل بيانات التشغيل: تاريخ بداية التجربة بعد أول تشغيل — إشارة، مش منع.
 */

export type IntegrityKind = 'version' | 'trial-start' | 'device-identity';

export interface IntegritySignal {
  kind: IntegrityKind;
  severity: 'info' | 'warn';
  message: string;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * (أ) مقارنة النسخة بالبيان.
 * - مفيش بيان ⇒ null (مفيش تحذير، ومفيش قلق).
 * - البيان أحدث ⇒ null: ده «فيه تحديث متاح»، وضع طبيعي مش مشكلة.
 * - البيان أقدم من النسخة المثبتة ⇒ إشارة: النسخة اللي على الجهاز مش النسخة المعلنة.
 */
export function versionSignal(
  currentVersionCode: number,
  manifest: { versionCode: number; version: string } | null | undefined
): IntegritySignal | null {
  if (!manifest || !Number.isFinite(Number(manifest.versionCode))) return null;
  const m = Number(manifest.versionCode);
  const cur = Number(currentVersionCode);
  if (!Number.isFinite(cur) || cur <= 0) return null;
  if (m > cur) return null; // تحديث متاح — طبيعي
  if (m < cur) {
    return {
      kind: 'version',
      severity: 'warn',
      message: `النسخة المثبتة (${cur}) أحدث من آخر إصدار معلن في البيان (${m}). لو ما حدّثتش البرنامج من عندك، ده معناه إن الملفات اتغيّرت.`
    };
  }
  return null;
}

/**
 * (ب) تاريخ بداية التجربة مقابل أول مرة شاف فيها البرنامج الجهاز.
 * فرق شهور = تعديل ملف بيانات، مش مستخدم بيغيّر ساعته. فرق ساعات = ممكن ساعة.
 */
export function trialStartSignal(trialStart: string, firstSeenAt: number | null | undefined): IntegritySignal | null {
  if (!trialStart || !firstSeenAt) return null;
  const startMs = Date.parse(trialStart);
  if (!Number.isFinite(startMs) || !Number.isFinite(firstSeenAt) || firstSeenAt <= 0) return null;
  const later = startMs - Number(firstSeenAt); // موجب = البداية أحدث من أول مشاهدة
  if (later > 30 * DAY) {
    return {
      kind: 'trial-start',
      severity: 'warn',
      message: 'تاريخ بداية التجربة أحدث من أول تشغيل بأكثر من شهر — ده تعديل في ملف البيانات، مش تغيير في ساعة الجهاز.'
    };
  }
  if (later > 6 * 60 * 60 * 1000) {
    return {
      kind: 'trial-start',
      severity: 'info',
      message: 'تاريخ بداية التجربة أحدث من أول تشغيل بساعات — يمكن يكون تعديل وقت الجهاز.'
    };
  }
  return null;
}

/** كل الإشارات المتاحة الآن (فاضية = مفيش حاجة تلفت النظر) */
/**
 * AGP-187: ملف هوية الجهاز اللي في المستندات اتعدّل أو جاي من جهاز تاني.
 * الإصلاح مش بيتبنّى الملف بصمت — بيرجع لهوية العتاد ويرفع الإشارة دي.
 */
export function identitySignal(input: { untrusted?: boolean; message?: string }): IntegritySignal | null {
  if (!input?.untrusted) return null;
  return {
    kind: 'device-identity',
    severity: 'warn',
    message: input.message || 'ملف هوية الجهاز مش موقّع أو اتعدّل — الهوية المعتمدة هي هوية العتاد.'
  };
}

export function integritySignals(input: {
  currentVersionCode: number;
  manifest?: { versionCode: number; version: string } | null;
  trialStart?: string;
  firstSeenAt?: number | null;
  identityUntrusted?: boolean;
  identityMessage?: string;
}): IntegritySignal[] {
  const out: IntegritySignal[] = [];
  const v = versionSignal(input.currentVersionCode, input.manifest || null);
  if (v) out.push(v);
  const t = trialStartSignal(input.trialStart || '', input.firstSeenAt ?? null);
  if (t) out.push(t);
  const id = identitySignal({ untrusted: input.identityUntrusted, message: input.identityMessage });
  if (id) out.push(id);
  return out;
}
