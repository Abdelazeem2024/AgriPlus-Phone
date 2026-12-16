/**
 * E975 (عيب ١): قرار بوابة القفل كدالة نقية قابلة للاختبار.
 *
 * العيب المقاس: `enabled/hasPin` كانوا بيتحسموا من مرآة localStorage
 * المجرّدة الأسرار أثناء التحميل، فجهاز بـPIN وبلا بصمة كان بيطلع له
 * زر إنقاذ يفتح التطبيق كله قبل ما البيانات الكاملة توصل.
 *
 * القواعد:
 *  - قبل جاهزية التخزين وفشل تحميل مؤكد: «تحميل» بس — لا PIN، لا
 *    بصمة، لا إنقاذ، لا حسم enabled/hasPin.
 *  - فشل تحميل مؤكد: بصمة لو متاحة، وإنقاذ مقيد (استيراد/استرجاع بس،
 *    مش فتح بيانات) — حتى لو PIN معيّن ومش معروف من المرآة المجرّدة،
 *    لأن الإنقاذ ما بيعرضش بيانات أصلاً.
 *  - بعد الجاهزية: enabled/hasPin من البيانات الكاملة الحقيقية.
 */
export type GatePhase = 'open' | 'loading' | 'locked' | 'load-failed';

export interface GateDecisionInput {
  native: boolean;
  storageReady: boolean;
  /** فشل تحميل مؤكد (محاولة كاملة خلصت بتحذير) — مش مجرد بطء تحميل */
  loadFailed: boolean;
  /** من البيانات الكاملة — بيتجاهل قبل الجاهزية */
  biometricLockEnabled?: boolean;
  appLockPinHash?: string;
  /** U-030: علامة قفل مختومة برّه بيانات التطبيق — أثر بس: تحفظ FLAG_SECURE
   *  وتبقي الإنقاذ مقيدًا، لكنها ما بتفتحش بيانات سليمة مقفلة عمدًا ولا
   *  بتقفل بيانات بلا PIN معروف (ما معهاش تجزئة أصلاً). */
  lockMarkerEnabled?: boolean;
}

export interface GateDecision {
  phase: GatePhase;
  /** القفل مفعَّل فعلاً — false بمعنى «مش معروف» قبل الجاهزية */
  enabled: boolean;
  /** PIN معيّن — ما بيتحسمش قبل الجاهزية */
  hasPin: boolean;
  /** عرض إدخال PIN */
  showPin: boolean;
  /** طلب بصمة دلوقتي */
  requestBiometric: boolean;
  /** إنقاذ مقيد متاح (استيراد/استرجاع فقط) */
  rescueAvailable: boolean;
  /** FLAG_SECURE: أثناء التحميل/الفشل الإعدادات مش معروفة فبنقفل احتياطاً */
  screenSecure: boolean;
}

export function decideGate(input: GateDecisionInput): GateDecision {
  if (!input.native) {
    return {
      phase: 'open', enabled: false, hasPin: false, showPin: false,
      requestBiometric: false, rescueAvailable: false, screenSecure: false
    };
  }
  if (!input.storageReady && !input.loadFailed) {
    return {
      phase: 'loading', enabled: false, hasPin: false, showPin: false,
      requestBiometric: false, rescueAvailable: false, screenSecure: true
    };
  }
  if (!input.storageReady && input.loadFailed) {
    // إنقاذ مقيد (استيراد/استرجاع بس) حتى لو علامة القفل مفعَّلة — الإنقاذ
    // ما بيعرضش بيانات، فمش تجاوز لقفل مقصود على بيانات سليمة
    return {
      phase: 'load-failed', enabled: false, hasPin: false, showPin: false,
      requestBiometric: true, rescueAvailable: true, screenSecure: true
    };
  }
  const hasPin = !!input.appLockPinHash;
  const enabled = input.biometricLockEnabled === true || hasPin;
  return {
    phase: enabled ? 'locked' : 'open',
    enabled,
    hasPin,
    showPin: enabled && hasPin,
    requestBiometric: enabled,
    rescueAvailable: false,
    screenSecure: enabled || input.lockMarkerEnabled === true
  };
}
