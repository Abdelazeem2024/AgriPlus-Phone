/**
 * نقطة الحقن الوحيدة للمفتاح العام المعتمد — نسخة الهاتف
 * =========================================================
 * المفتاح العام المعتمد بيوصل بعد كده (من عند عبدالعظيم)، وساعتها مطلوب
 * **تعديل واحد وإعادة بناء**، مش بحث في الكود. الحاجة الوحيدة اللي بتتغير هي
 * قيمة متغيّر البناء، والملف ده هو اللي بيقراها:
 *
 *   متغيّر البناء:  VITE_AGRI_PUBLIC_KEY_HEX   (64 حرف hex — 32 بايت)
 *   معرّف المنتج:   VITE_AGRI_PRODUCT_ID       (إلزامي لو المفتاح مختلف — مفيش افتراضي)
 *
 * على GitHub Actions: متغيّر مستودع (Settings → Variables → Actions) اسمه
 * AGRI_PUBLIC_KEY_HEX. الـworkflow بيوصّله للملف ده، ومفيش أي مكان تاني في
 * الكود بيتقرا منه المفتاح.
 *
 * ليه متغيّر بناء مش سطر في الكود: لأن المفتاح بيتغيّر من غير ما الكود يتغيّر،
 * وأي تعديل في الكود بيفتح باب إن حد ينسى مكان ويبقى فيه مفتاحين شغّالين.
 *
 * ── الفخ اللي الملف ده بقى مقفول عليه (2026-12-12) ──────────────────────────
 * كان الحقن بيستبدل الزوج المضمَّن بأي مفتاح محقون، ومعرّف المنتج بيرجع
 * لافتراضي PROD-006 لو المتغيّر مش متظبَّط. فلو حد ظبَّط AGRI_PUBLIC_KEY_HEX
 * على **نفس** المفتاح المعتمد المضمَّن في الشجرة، كانت النتيجة:
 *   الزوج المضمَّن (PROD-002 + المفتاح المعتمد) بيتشال،
 *   ويتحط مكانه (PROD-006 + نفس المفتاح).
 * المفتاح هو هو، فكل فحص مفتاح في البناء كان بيعدّي، والبناء يبان سليم —
 * وبس يقبل صفر كود حقيقي، لأن أداة البائع بتوقّع PROD-002.
 *
 * القاعدة دلوقتي (والحالة دي مابقتش موجودة أصلاً، مش متحذَّر منها بس):
 *   1) المفتاح المحقون = مفتاح مضمَّن في الشجرة بالحرف → الحقن بيتجاهل
 *      بالكامل، والشجرة بتفضل زي ما هي. نفس المفتاح = مفيش حاجة تتحقن.
 *   2) المفتاح المحقون مختلف → معرّف المنتج **إلزامي** وصريح. مفيش افتراضي،
 *      ومفيش تخمين: لو المتغيّر مش متظبَّط، الملف بيرمي خطأ وقت التحميل
 *      (وبوابة `android/tools/check-key-injection.ts` بتوقف البناء قبلها).
 *   3) مفتاح بصيغة غلط (مش 64 hex) → خطأ صريح كذلك، مش سقوط صامت على الشجرة.
 *
 * ليه رمي خطأ مش تحذير في السجل: البناء اللي بيقبل صفر كود حقيقي بيسلّم
 * للعميل شاشة تفعيل مستحيلة، وده مايتكتشفش إلا عند العميل. الوقوف وقت
 * البناء أرخص بكتير، ورسالة الخطأ بتقول المتغيّر الغلط بالاسم.
 *
 * لو المتغيّر مش موجود خالص (بناء من غير حقن): الملف بيرجّع مصدر «الشجرة»،
 * والتطبيق بيشتغل بمفاتيح الشجرة الحالية زي ما هي. والـworkflow بيقول في
 * سجله — وفي ملخص البناء — إن البناء ده مبني على مفاتيح الشجرة، وإنه بناء
 * تجربة مش البناء النهائي. مفيش مفتاح وهمي (placeholder) بيتقدَّم على إنه حقيقي.
 */
import { TREE_PRODUCTS, type AcceptedProduct } from './treeProducts';

/** شكل المفتاح المقبول: 32 بايت Ed25519 بصيغة hex */
const HEX64 = /^[0-9a-f]{64}$/;
/** شكل معرّف المنتج المقبول: PROD-123 */
const PRODUCT_ID = /^PROD-\d{3}$/;

export type InjectionReason = 'no-variable' | 'same-as-tree' | 'different-key';

export interface KeyInjection {
  /** مصدر المفتاح الشغّال: الشجرة أو مفتاح محقون فعلاً */
  source: 'tree' | 'injected';
  /** المفتاح المحقون المقبول — null لما الحقن يتجاهل */
  key: string | null;
  /** معرّف منتج المفتاح المحقون — null لما الحقن يتجاهل */
  productId: string | null;
  reason: InjectionReason;
}

/**
 * القرار كله في دالة واحدة نقية: بتقرا القيمتين اللي وصلوا من البناء وقايمة
 * الشجرة، وبترجّع الحالة الناتجة أو بترمي خطأ لو الحالة نفسها مش مسموحة.
 * الحراس بينادوا الدالة دي (وبيعدّوا عليها متغيّرات بيئة حقيقية) بدل ما
 * يقروا الكود ويقولوا «لو كان».
 */
export function resolveKeyInjection(
  rawKey: string,
  rawProduct: string,
  tree: AcceptedProduct[] = TREE_PRODUCTS
): KeyInjection {
  const key = String(rawKey ?? '').trim().toLowerCase();
  const product = String(rawProduct ?? '').trim().toUpperCase();

  // 0) مفيش مفتاح محقون: بناء على مفاتيح الشجرة
  if (!key) return { source: 'tree', key: null, productId: null, reason: 'no-variable' };

  // 1) مفتاح بصيغة غلط: كان بيسقط بصمت على الشجرة، وكل كود حقيقي يترفض
  if (!HEX64.test(key)) {
    throw new Error(
      'AGRI_PUBLIC_KEY_HEX بصيغة غلط: لازم 64 حرف hex (32 بايت خام). اللي وصل طوله ' +
      key.length + ' حرف' + (key ? ' وأوله: ' + key.slice(0, 8) : '') +
      '. المفتاح ده مكانش هيتستخدم، والبناء كان هيقبل صفر كود حقيقي — فاتوقف هنا.'
    );
  }

  // 2) نفس المفتاح المضمَّن في الشجرة: مفيش حاجة تتحقن، والشجرة بتفضل زي ما هي
  if (tree.some(p => p.publicKeyHex.trim().toLowerCase() === key)) {
    return { source: 'tree', key: null, productId: null, reason: 'same-as-tree' };
  }

  // 3) مفتاح مختلف: معرّف المنتج إلزامي وصريح، ومفيش افتراضي
  if (!product) {
    throw new Error(
      'AGRI_PUBLIC_KEY_HEX مختلف عن المفتاح المضمَّن في الشجرة، فلازم AGRI_PRODUCT_ID ' +
      'يتحدد صريح. مفيش معرّف افتراضي: الافتراضي كان بيخلي المفتاح المحقون يخص منتج ' +
      'تاني غير اللي أداة البائع بتوقّعه، والبناء يبان سليم ويقبل صفر كود.'
    );
  }
  if (!PRODUCT_ID.test(product)) {
    throw new Error('AGRI_PRODUCT_ID بصيغة غلط: المتوقع PROD-123، واللي وصل: ' + product);
  }

  return { source: 'injected', key, productId: product, reason: 'different-key' };
}

/**
 * قراءة المتغيّر. القراءة المباشرة من import.meta.env مقصودة: Vite بيستبدلها
 * وقت البناء بالقيمة بالحرف، وأي صياغة تانية (زي ?. أو [name]) مابتستبدلش.
 * السطر اللي بعدها بيقرا نفس المتغيّر من بيئة العملية — ده مسار الحراس
 * (tsx) اللي بيشغّلوا نفس الملف ده، فبيقدرون يحقنوا مفتاح فعلاً ويقيسوا
 * النتيجة بدل ما يقرأوا الكود. في البناء المسلَّم `process` مش موجود أصلاً.
 */
function readVar(name: 'VITE_AGRI_PUBLIC_KEY_HEX' | 'VITE_AGRI_PRODUCT_ID'): string {
  let fromBuild = '';
  try {
    fromBuild = String(
      name === 'VITE_AGRI_PUBLIC_KEY_HEX'
        ? import.meta.env.VITE_AGRI_PUBLIC_KEY_HEX
        : import.meta.env.VITE_AGRI_PRODUCT_ID
    );
    if (fromBuild && fromBuild !== 'undefined') return fromBuild;
  } catch {
    // بيئة الاختبار (tsx) مفيهاش import.meta.env
  }
  try {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    if (proc?.env) return String(proc.env[name] ?? '');
  } catch {
    // بيئة مفيهاش process
  }
  return '';
}

/** الحالة الناتجة عن متغيّرات البناء — بترمي خطأ لو الحالة نفسها مش مسموحة */
export const INJECTION: KeyInjection = resolveKeyInjection(
  readVar('VITE_AGRI_PUBLIC_KEY_HEX'),
  readVar('VITE_AGRI_PRODUCT_ID'),
  TREE_PRODUCTS
);

/** المفتاح المعتمد المحقون وقت البناء — أو null لو الحقن اتجاهل/مفيش */
export const INJECTED_KEY: string | null = INJECTION.source === 'injected' ? INJECTION.key : null;

/** معرّف المنتج اللي المفتاح المحقون بيخصه — null لو الحقن اتجاهل/مفيش */
export const INJECTED_PRODUCT_ID: string | null = INJECTION.source === 'injected' ? INJECTION.productId : null;

/** مصدر المفتاح الشغّال دلوقتي — بيتطبع في سجل البناء وفي ملخص الـworkflow */
export const KEY_SOURCE: 'injected' | 'tree' = INJECTION.source;

/** بصمة قصيرة للمفتاح — للعرض في السجلات، مش المفتاح كامل */
export function keyFingerprint(hex: string | null): string {
  if (!hex) return 'بدون';
  return hex.slice(0, 12) + '…' + hex.slice(-8);
}

/**
 * B3/M-060: القايمة المقبولة فعلياً عند التشغيل — مصدر واحد بيقراه
 * المتحقق الكامل (`mobileLicense.ts`) ومتحقق ربط الكود بالهوية
 * (`licenseCodeVerify.ts`) مع بعض. قبل كده التاني كان بيقرا الشجرة بس
 * ويتجاهل المفتاح المحقون، فعند تدوير مفتاح مستقبلي التفعيل يقبل
 * والربط يرفض نفس الكود.
 * مفتاح محقون مختلف بيدخل آخر القايمة بمعرّف منتجه الصريح، وقايمة
 * الشجرة بتفضل زي ما هي عشان أكواد العملاء القديمة ما تبوظش.
 */
export const ACCEPTED_PRODUCTS: AcceptedProduct[] = INJECTED_KEY && INJECTED_PRODUCT_ID
  ? [...TREE_PRODUCTS.filter(p => p.publicKeyHex.trim().toLowerCase() !== INJECTED_KEY.toLowerCase()),
     { productId: INJECTED_PRODUCT_ID, publicKeyHex: INJECTED_KEY, label: 'المفتاح المعتمد (محقون وقت البناء)' }]
  : TREE_PRODUCTS;
