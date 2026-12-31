export interface Customer {
  id: string;
  /** E1033: مفتاح نموذج الإضافة — نفس المفتاح = نفس الضغطة، ما يتسجلش مرتين */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  name: string;
  phone: string;
  address: string;
  region: string;
  notes: string;
  status: 'active' | 'inactive';
  representativeId?: string;
  /** رصيد افتتاحي / مديونية تاريخية (موجب = على العميل، سالب = رصيد دائن له) */
  openingBalance: number;
  /** U-057: تاريخ الرصيد الافتتاحي — صف الكشف بياخده بدل تاريخ فاضي */
  openingBalanceDate?: string;
  createdAt: string;
  updatedAt: string;
  /** E106: الحساب متوقّف — مايظهرش في مستندات جديدة، وتاريخه يفضل */
  active?: boolean;
}

export interface Representative {
  id: string;
  /** E1033: مفتاح نموذج الإضافة — نفس المفتاح = نفس الضغطة، ما يتسجلش مرتين */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  name: string;
  phone: string;
  company: string; // اسم الشركة
  region: string;
  notes: string;
  /** BigSim: رصيد افتتاحي من ملف مشترك (موجب = مستحق للمندوب على المحل،
   * سالب = مستحق للمحل عليه) — كان بيستورد ويتسقط من الرصيد بصمت */
  openingBalance?: number;
  openingBalanceDate?: string;
  createdAt: string;
  updatedAt: string;
  /** E106: الحساب متوقّف — مايظهرش في مستندات جديدة، وتاريخه يفضل */
  active?: boolean;
}

export type ProductCategory =
  | 'insecticide'
  | 'fungicide'
  | 'herbicide'
  | 'fertilizer'
  | 'growth_regulator'
  | 'micronutrients'
  | 'foliar_nutrition';

export interface Product {
  id: string;
  /** E1033: مفتاح نموذج الإضافة — نفس المفتاح = نفس الضغطة، ما يتسجلش مرتين */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  name: string;
  tradeName: string;
  activeIngredient: string;
  concentration: string;
  company: string;
  unit: string;
  purchasePrice: number;
  salePrice: number;
  minStock: number;
  currentStock: number;
  category: ProductCategory;
  notes: string;
  /** E105: الصنف متوقّف — مايظهرش في فواتير جديدة، وتاريخه يفضل زي ما هو */
  active?: boolean;
  /** E1040: أُعيد إنشاؤه عند الاستيراد/الاسترجاع لأن مستنداته باقية وهو محذوف */
  repairedOrphan?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** شريحة تكلفة مستهلكة من طبقة بعينها — مصدرها وتاريخها محفوظان (B4/U-059) */
export interface CostSlice {
  quantity: number;
  /** null = مجهولة التكلفة */
  unitCost: number | null;
  /** U-13: صفر مؤكد صراحة (هدية/مجاني) — معروف، بخلاف الفراغ/الصفر القديم المجهول */
  costZeroKnown?: boolean;
  date: string;
  receiptId?: string;
  layerId?: string;
  /** سطر الاستلام/المستند المصدر عند تعدد سطور الصنف */
  sourceLineIndex?: number;
}

export interface InvoiceItem {
  /** تكلفة الشراء وقت البيع. null = التكلفة غير معروفة (لا طبقة ولا سعر شراء مسجَّل) */
  costAtSale?: number | null;
  /** كمية بيعت من غير طبقة تكلفة (تكلفتها غير معروفة) */
  costShortfallQty?: number;
  /** R31: إجمالي تكلفة الوحدات **المعروفة** في السطر ده وقت البيع */
  knownCostTotal?: number;
  /** R31: عدد الوحدات اللي كانت تكلفتها معروفة في السطر */
  knownQty?: number;
  /** R38 (PC-063): السطر فيه وحدات تكلفتها غير معروفة — الربح عليه «غير معروف»، مش صفر */
  costUnknown?: boolean;
  /** شرائح FIFO المستهلكة فعلًا — أساس المرتجع والحذف والتعديل بالمصدر */
  costSlices?: CostSlice[];
  /** U-13: costAtSale=0 هدية مؤكدة معروفة التكلفة، لا فراغ مجهول */
  costZeroKnown?: boolean;
  /** U-09: إجمالي البند هو الحاكم (سعر الوحدة تقريبي) — مرتجع غير مرتبط كسري */
  totalIsGoverning?: boolean;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  total: number;
  /** B2: سطر الفاتورة الأصلية اللي البند مربوط بيه (مرتجع سطرين بسعرين) */
  lineIndex?: number;
  /** 1.7.46: مصدر سعر مرتجع غير مرتبط — آخر فاتورة بيع للعميل أو قيمة يدوية */
  priceSourceInvoiceNumber?: string;
  priceSourceDate?: string;
  priceManual?: boolean;
}

export interface Invoice {
  id: string;
  number: string;
  /** مفتاح منع التكرار القادم من نموذج البيع (لا يُحفظ في قاعدة البيانات) */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  customerId: string;
  customerName: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  total: number;
  notes: string;
  date: string;
  createdAt: string;
  updatedAt: string;
  /** R27 (A-05): مبلغ دُفع زيادة بعد ما الإجمالي اتعدّل لتحت المسدد — متتبَّع مش صامت */
  overpaidGap?: number;
}

export interface Collection {
  id: string;
  /** E1033: مفتاح نموذج الإضافة — نفس المفتاح = نفس الضغطة، ما يتسجلش مرتين */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  /** الفاتورة التي سُجّل معها هذا التحصيل (إن وُجدت) — الربط بالمعرّف لا بنص الملاحظة */
  invoiceId?: string;
  customerId: string;
  customerName: string;
  amount: number;
  date: string;
  notes: string;
  createdAt: string;
  /** R28: تحصيل واحد اتوزّع على أكتر من فاتورة — كل صفوفه بنفس المعرّف ده */
  batchId?: string;
  /** N41-01: صف سداد رصيد افتتاحي صريح — التوزيع بيخصمه فمايكررش الافتتاحي */
  openingSettlement?: boolean;
  /** مصدر الصف (paidNow = «مسدد الآن» مع تعديل فاتورة) */
  source?: string;
  /** E1033-Residual: مفتاح نموذج التعديل اللي ولّد التحصيل ده (مسدد الآن) */
  sourceRequestId?: string;
}

/** 1.7.51: تسوية عميل — خصم صريح من مديونية العميل بلا كاش: مش تحصيل
 *  (الخزنة ما بتتحركش)، ومش بيع/مرتجع/مصروف (المخزون وربح الفواتير
 *  القديمة ما بيتلمسوش). أثرها الوحيد: دائن في كشف العميل. */
export interface CustomerSettlement {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  date: string;
  notes: string;
  createdAt: string;
  updatedAt?: string;
  /** مفتاح منع تكرار الضغطة — محفوظ فيُفحص بعد إعادة التشغيل */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  /** التسوية زادت عن الرصيد وقت تسجيلها واتأكدت صراحة بالرقمين */
  overBalanceConfirmed?: boolean;
  /** قرار المالك 2026-12-30: ربط التسوية بفاتورة اختياري — بلا ربط تخصم
   *  رصيد العميل فقط، وبربط تخصم متبقي الفاتورة كمان (مش تحصيل نقدي). */
  invoiceId?: string;
  invoiceNumber?: string;
}

export interface Return {
  id: string;
  invoiceId: string;
  customerId: string;
  customerName: string;
  /** بنود بأسعار الفاتورة الأصلية + costAtSale للربح الدقيق */
  items: InvoiceItem[];
  total: number;
  /** تكلفة الوحدات المرتجعة (مجموع costAtSale * qty) */
  totalCost: number;
  /** المبلغ الذي دُفع فعلياً نقداً للعميل عند هذا المرتجع (اختياري) */
  refundAmount?: number;
  date: string;
  notes: string;
  createdAt: string;
  /** إلغاء المرتجع: الصف يفضل موسومًا ومش محسوب. 1.7.48 (قرار المالك ٢٩ ديسمبر): التعديل والحذف بقوا متاحين كمان، والتدقيق بيسجّل قبل/بعد */
  cancelledAt?: string;
  cancelReason?: string;
  /** B1/M-028: الفاتورة اتحذفت والمرتجع الملغي فضل في السجل (قرار المالك) —
   * العلم ده بيخلي استرجاع النسخة يقبله بدل ما يرفضه كرابط يتيم */
  invoiceDeleted?: boolean;
  /** B2 (U-051): كاش مرتجع ملغي العميل ما رجّعوش — يفضل مديونية ويتخصم من متاح الكاش */
  cashRefundOutstanding?: number;
  /** U-31: كاش رجّعه العميل فعلًا عند إلغاء المرتجع (جزئي أو كامل) — صريح لا مستنتج */
  cashRefundReturnedAmount?: number;
  /** U-31: مرتجع ملغي قديم فيه كاش مسترد وحالة ردّه غير مسجلة — مراجعة صريحة، لا تخمين */
  cashRefundReviewNeeded?: boolean;
  /** B5/U-086: مفتاح منع تكرار النموذج — محفوظ فيُفحص بعد إعادة التشغيل */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  /** كمية طبقات هذا المرتجع الباقية بعد القص وقت إنشائه، لكل صنف */
  restoredLayerQtyByProduct?: Record<string, number>;
}

/** طبقة مخزون بسعر شراء محدد (FIFO للأرباح) */
export interface InventoryLayer {
  id: string;
  productId: string;
  quantity: number; // المتبقي من الطبقة
  unitCost: number;
  /** X-02 (r49): التكلفة مش مسجَّلة — `unitCost` صفر لأن مفيش رقم، والوسم هو الحقيقة */
  costUnknown?: boolean;
  /** U-13: طبقة هدية تكلفتها صفر مؤكد معروف — ليست costUnknown */
  costZeroKnown?: boolean;
  receiptId: string;
  /** مصدر التكلفة الأصلي لطبقة مستعادة (مرتجع/فاتورة) — لتعديل الاستلام بالمصدر */
  originReceiptId?: string;
  sourceLineIndex?: number;
  date: string;
}

export interface StockReceiptItem {
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number; // سعر الشراء لهذه الكمية
  /** U-13: صفر مؤكد صراحة (هدية من الشركة) — معروف، والفراغ/الصفر بلا علم يبقى مجهولًا */
  costZeroKnown?: boolean;
}

export interface StockReceipt {
  id: string;
  /** E1033: مفتاح نموذج الإضافة — نفس المفتاح = نفس الضغطة، ما يتسجلش مرتين */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  representativeId: string;
  representativeName: string;
  items: StockReceiptItem[];
  totalValue: number; // مجموع quantity * unitCost وقت الاستلام
  paidAmount: number; // المبلغ المسدد في نفس الفاتورة
  date: string;
  notes: string;
  createdAt: string;
  /** R21: عدد الوحدات اللي تكلفتها لسه غير معروفة (r15). كان بيتكتب `as any`
   *  ومحدش بيقراه ⇒ استلام مختلط كان بيطلع «مديون» برقم ناقص. */
  costUnknownQty?: number;
  /** R17: فرق دفع زيادة بعد تعديل إجمالي الاستلام — فلوس اتدفعت فعلًا */
  overpaidGap?: number;
  overpaidNote?: string;
}

export interface Payment {
  id: string;
  /** E1033: مفتاح نموذج الإضافة — نفس المفتاح = نفس الضغطة، ما يتسجلش مرتين */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  /**
   * B5/U-036: مكافأة/خصم مندوب مالي — ينقص المستحق للمندوب كالدفعة، لكنه
   * مش كاش خرج من الخزنة. غيابه = دفعة نقدية (بيانات قديمة).
   */
  kind?: 'cash' | 'bonus' | 'discount';
  /** الاستلام الذي سُجّلت معه الدفعة (إن وُجد) — الربط بالمعرّف لا بنص الملاحظة */
  receiptId?: string;
  /** اسم خارجي/قديم لنفس الربط — يتوحّد لـreceiptId عند الاستيراد (1.7.50) */
  stockReceiptId?: string;
  representativeId: string;
  representativeName: string;
  amount: number;
  date: string;
  notes: string;
  createdAt: string;
}

export interface StockMovement {
  id: string;
  /** وقت إنشاء الحركة — للترتيب الصحيح لحركات نفس اليوم */
  createdAt?: string;
  productId: string;
  productName: string;
  type: 'in' | 'out' | 'return_in' | 'return_out' | 'adjust' | 'opening' | 'opening_adjust';
  /**
   * AGP-085 (r52): اتجاه التسوية. الكمية في حركة التسوية بتتخزن بالقيمة المطلقة،
   * فمن غير الاتجاه ماكانش ممكن نجمع الحركات على الرصيد.
   */
  direction?: 'in' | 'out';
  quantity: number;
  reference: string;
  date: string;
  notes: string;
}

export interface CompanySettings {
  name: string;
  phone: string;
  address: string;
  logo?: string;
  currency: string;
  profitPassword: string;
  /** U-01: تجزئة PBKDF2 لكود استرجاع الأرباح — الكود الصريح ما بيتحفظش، والتجزئة بتسافر في التصدير الشامل */
  profitRecoveryHash?: string;
  /** نسخ احتياطي تلقائي يومي على الهاتف (Capacitor) — مفعَّل بشكل افتراضي */
  mobileAutoBackupEnabled?: boolean;
  /** قفل بصمة عند فتح التطبيق على الهاتف — معطَّل افتراضياً (يفعّله المستخدم بنفسه من الإعدادات) */
  biometricLockEnabled?: boolean;
  /** PH-21: بصمة رقم سري بديل لقفل البرنامج (تجزئة SHA-256، مش الرقم نفسه) */
  appLockPinHash?: string;
  /** AGP-235 (r53): كود دعوة الجهاز — محفوظ في بيانات البرنامج (وقاعدة الهاتف/الكمبيوتر)
   *  عشان `localStorage.clear()` مايغيّرش الكود اللي المستخدم بعته لأصحابه. */
  inviteCode?: string;
  /** تاريخ آخر نسخة احتياطية تلقائية تمت على الهاتف (YYYY-MM-DD) لتفادي التكرار في نفس اليوم */
  lastMobileBackupDate?: string;
  /** E1029 (بند 15): تجزئة كلمة الأرباح اللي اتشفرت بيها نسخة اليوم —
   * تغيّر الكلمة في نفس اليوم يعيد النسخة بالجديدة بدل بقاء القديمة */
  lastMobileBackupPasswordHash?: string;
  archivePaidInvoicesAfter3YearsEnabled?: boolean;
  dailyBackupPlainWarningShown?: boolean;
}

export interface Expense {
  id: string;
  /** E1033: مفتاح نموذج الإضافة — نفس المفتاح = نفس الضغطة، ما يتسجلش مرتين */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  category: string;
  amount: number;
  date: string;
  note: string;
  createdAt: string;
}

export interface LicenseInfo {
  activated: boolean;
  type: 'trial' | 'permanent' | 'yearly';
  machineId: string;
  expiresAt?: string;
  activatedAt?: string;
  /** الكود الموقَّع نفسه — مصدر الحقيقة الذي يُتحقق منه في كل إقلاع */
  licenseCode?: string;
  /** B1/M-027: كود مستورد لم يُفعَّل (غير صالح/جهاز آخر) — معلّق للتفعيل
   * الصريح من الإعدادات، ولا يلغي تفعيل الجهاز الحالي أبداً */
  pendingLicenseCode?: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  details: string;
  timestamp: string;
  /**
   * A-21 (R37): سطر التدقيق لازم يحمل الفلوس — كان `details` رقم المستند بس
   * و`amount` فاضي، فالسجل ما ينفعش مطابقة فلوس.
   */
  amount?: number | null;
  /** الطرف: اسم العميل/المندوب اللي الحركة عليه */
  party?: string;
  /** اتجاه الفلوس: داخل للمحل أو خارج منه */
  direction?: 'in' | 'out';
  /**
   * A-12 (R38): **تاريخ الأثر** — التاريخ اللي الحركة بتأثر بيه في الدفاتر
   * (تاريخ الفاتورة/التحصيل/الاستلام)، مش وقت الضغط على الزرار. سطر التدقيق
   * كان بلا تاريخ أثر خالص، فمطابقة حركة بتاريخ قديم مع سطر السجل كانت مستحيلة.
   */
  effectDate?: string;
}

/** مرتجع بضاعة إلى المندوب (إرجاع جزء من البضاعة المستلمة) */
export interface RepresentativeReturn {
  id: string;
  /** E1033: مفتاح نموذج الإضافة — نفس المفتاح = نفس الضغطة، ما يتسجلش مرتين */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  representativeId: string;
  representativeName: string;
  items: { productId: string; productName: string; quantity: number; unitPrice?: number;
    /** B2/B4: وحدات مجهولة/معروفة وشرائح تكلفة بالمصدر */
    costUnknownQty?: number; knownQty?: number; knownCostTotal?: number; costSlices?: CostSlice[];
    /** 1.7.46: قيمة يدوية إجبارية لوحدات بلا طبقة تكلفة — قيمة تسوية للرصيد، لا تكلفة مخترعة */
    manualUnitValue?: number; manualValueTotal?: number;
    /** U-13: وحدات هدية صفر مؤكد داخل هذا البند */
    costZeroKnown?: boolean }[];
  totalValue: number; // قيمة البضاعة المرجعة (لحساب الرصيد) — المعروفة + اليدوية الموثقة
  /**
   * E-08b (r46): عدد الوحدات اللي تكلفتها غير معروفة في المرتجع ده.
   * كانت بتتحسب صفر بصامت: المحل بيرجّع بضاعة ويتحاسب عليها ٠ والرصيد ما بيتحركش.
   */
  costUnknownQty?: number;
  date: string;
  notes: string;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* بضاعة أول المدة                                                     */
/* ------------------------------------------------------------------ */

export type OpeningDocStatus = 'draft' | 'approved' | 'cancelled';
/** طريقة الإدخال: يدوي / استيراد / مجمّع */
export type OpeningEntryMode = 'manual' | 'import' | 'aggregated';

export interface OpeningStockLine {
  id: string;
  /** '' يعني لسه ما اتربطش بصنف (مسودة) */
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  /** null = «غير معروفة» صريحة، مش صفر */
  unitCost: number | null;
  /** هل التكلفة معروفة؟ لو false فالسطر متوسّم «غير معروف» وده اللي بيحكم */
  costKnown: boolean;
  /** U-13: unitCost=0 هدية مؤكدة معروفة (مع costKnown=true) — الفراغ القديم يبقى مجهولًا */
  costZeroKnown?: boolean;
  supplierCompany: string;
  representativeId: string;
  representativeName: string;
  batchNumber: string;
  expiryDate: string;
  notes: string;
  /** مجموعة المصدر (المجمّع/الاستيراد/يدوي) */
  sourceGroup: string;
  /** بصمة ملف الاستيراد — إعادة نفس الملف لا تضاعف السطور (U-026) */
  importFingerprint?: string;
  /** الطبقة اللي اتكوّنت عند الاعتماد */
  layerId?: string;
  /** الحركة اللي اتسجّلت عند الاعتماد */
  movementId?: string;
}

export interface OpeningStockTakeRow {
  productId: string;
  productName: string;
  oldQty: number;
  newQty: number;
  diff: number;
  unitCost: number | null;
  /** النقص اللي اتخصم من طبقات تكلفتها مش معروفة — التكلفة مالهاش رقم أمين */
  costUnknown?: boolean;
  /** U-13: جرد على طبقة هدية صفر مؤكد */
  costZeroKnown?: boolean;
  /** U-032: أثر الجرد الدقيق على القيمة المعروفة/كمية المجهول (مختلط معروف+مجهول) */
  knownValueDelta?: number;
  unknownQtyDelta?: number;
}

/** تسوية بعد الاعتماد: دفعة إضافية (طبقة جديدة) أو تسوية جرد (الفرق محفوظ) */
export interface OpeningStockAdjustment {
  id: string;
  kind: 'extra_lot' | 'stocktake';
  /** توكن الضغطة — نفس الضغطة مرتين = تسوية واحدة */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  date: string;
  createdAt: string;
  createdBy: string;
  notes: string;
  lines: OpeningStockLine[];
  stocktake: OpeningStockTakeRow[];
  /** كمية وقيمة الطبقات الزائدة عن الرصيد اللي اتشالت (مش تكلفة نقص) */
  phantomQtyTrimmed?: number;
  phantomValueTrimmed?: number;
  /** القيمة المعروفة قبل التسوية وبعدها — الاتنين محفوظين */
  beforeValue: number;
  afterValue: number;
  beforeUnknownLines: number;
  afterUnknownLines: number;
}

export interface OpeningStockDoc {
  id: string;
  /** OPN-YYYYMMDD-0001 */
  number: string;
  /** تاريخ بداية النشاط */
  date: string;
  createdBy: string;
  status: OpeningDocStatus;
  entryMode: OpeningEntryMode;
  lines: OpeningStockLine[];
  adjustments: OpeningStockAdjustment[];
  notes: string;
  createdAt: string;
  approvedAt?: string;
  cancelledAt?: string;
  /** لقطة وقت الاعتماد: القيمة المعروفة وعدد السطور المجهولة */
  approvedValue?: number;
  approvedUnknownLines?: number;
  /** توكن الضغطة اللي أنشأت المستند — نفس الضغطة مرتين = مستند واحد */
  requestId?: string;
  /** E1033-Residual: مفتاح إنشاء ثابت لا يتغيّر بالتعديل — requestId القديم مرآته */
  creationRequestId?: string;
  /** C-16 (r49): اتعمد بتاريخ بعد تاريخ الاعتماد — الكميات دي مش على الرف النهارده */
  futureDate?: boolean;
}

/**
 * E1033-Residual: سجل منع تكرار محفوظ ويسافر في التصدير الشامل —
 * شواهد قبور مفاتيح الإنشاء (حذف الصف ما يبعثش نفس النموذج)،
 * مفاتيح نماذج التعديل، آخر بصمة تعديل لكل هدف، وشواهد حذف.
 * `k` مفتاح نطاقي (نوع+كيان/فعل+هدف+مفتاح نموذج) و`f` بصمة حمولة
 * قانونية مجزّأة — بلا أي بيانات محل أو مبالغ صريحة.
 */
export interface RequestLedgerEntry {
  k: string;
  f: string;
  at: string;
}
