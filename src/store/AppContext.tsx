import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import type { AppData } from '../db/storage';
import { customerBalance, cashRefundAvailability } from '../lib/statement';
import { listSafetyBackups, restoreSafetyBackup as restoreSafetyBackupDb, loadData, loadDataAsync, saveData, saveDataToSqlite, flushToSqlite, addAudit, getTrialDaysLeft, isLicenseValid, getStorageMode, getLastLoadWarning, writeSafetyBackup, onSaveFailure, stripSecretsForExport, buildCompleteBackupAsync, exportBackupFileParts, restoreMemoryCache, getIntegrityNotice, dismissIntegrityNotice as dismissIntegrityNoticeDb, onDataImported, getLastDateMigrationReport, describeDateMigration, getLastCancelledReturnMigrationReport, getCurrentRevision, getStorageRescueState, awaitPendingPhoneWrite, getDataCeilingState, getLastSaveFailure, measureDataGrowth } from '../db/storage';
import { isCapacitorNative } from '../db/capacitorDb';
import { verifyMobileLicenseCode } from '../lib/mobileLicense';
import { hasStoredMobileIdentity, adoptMobileDeviceId } from '../lib/mobileDeviceId';
import { checkLicenseTransfer, peekLicenseMachineId, licenseTransfersUsed } from '../lib/mobileLicense';
import { applyUnknownCostCorrection, type CostCorrectionInput } from '../lib/unknownCostFix';
import { issueLicenseTransferToken, redeemLicenseTransferToken, isTransferredOut } from '../lib/licenseTransfer';
import { autoBackupMobileIfNeeded, shouldRunMobileBackup } from '../lib/mobileExport';
import type {
  Customer, Representative, Product, Invoice, Collection, Return,
  StockReceipt, Payment, RepresentativeReturn, CompanySettings, InventoryLayer,
  OpeningStockDoc, OpeningStockLine, OpeningStockAdjustment, OpeningStockTakeRow, OpeningEntryMode, Expense,
  CustomerSettlement
} from '../types';
import { generateId, generateInvoiceNumber, invoiceSeqForDay, localDateString, normalizeDateStr, hasTooManyDecimals, setDisplayCurrency, getDisplayCurrency } from '../lib/utils';
import { appAlert, appConfirm } from '../lib/dialogs';
import { validateExpense } from '../lib/expenses';
import { normalizeNote, legacyPaymentNote, linkedCollectionsFor, linkedReturnsFor } from '../lib/legacyLink';
import { verifyPassword, isDefaultPassword } from '../lib/password';
import { profitGateLocked, PROFIT_LOCKED_LABEL, profitLockoutRemainingMs, profitLockoutMessage, recordProfitFailure, resetProfitFailures } from '../lib/profitGate';
import { priceReturnItems, invoiceLineNets, invoiceLineNetsByIndex, returnedByLine, unlinkedReturnCaps } from '../lib/returnPricing';
import { consumeLayers, sortLayersFifo, summarizeSlices, previewLayerCost } from '../lib/layerCost';
import { belongsToRep, representativeReturnUnknownQty, legacyRepReturnItemUnknown, repOpeningRows, repSourceReceiptIds } from '../lib/repBalance';
import { saleCostWarnings, shortageMap } from '../lib/saleCostWarnings';
import { moneyOverLimit, qtyOverLimit, dateInRange, moneyLimitMessage, dateRangeMessage, MAX_QUANTITY } from '../lib/limits';
import { openingDocNumber, isValidDateString, validateOpeningDoc, validateOpeningDraftMoney, validateOpeningLine, openingTotals, openingSummary, openingContext, UNKNOWN_COST_LABEL, toAsciiDigits } from '../lib/openingStock';
import { valueLayers, stockShortages, stockShortageWarning } from '../lib/stockValue';
import { migrateLegacyPaidField, invoicePaidTotal, linkedInvoiceCollections, invoiceRemaining, invoiceOverpaid, buildInvoicePaymentIndex } from '../lib/invoicePayments';
import { activeReturns } from '../lib/returns';
import { allocateCollection, openingBalanceRemaining, roundMoney } from '../lib/collectionAllocation';
import { normalizeEntityName, entityNameKey, findDuplicateName, duplicateNameWarning, productNumbersError } from '../lib/entityValidation';
import { DUPLICATE_WRITE, runOnceInFlight, payloadFingerprint, type WriteResult } from '../lib/duplicateWrite';
import { replayFifoForProducts } from '../lib/fifoReplay';
import { itemCostDetail, isKnownUnitCost } from '../lib/costs';
import { computeProfit, profitValueLabel } from '../lib/profit';
import { totalExpenses, applyExpensesToProfit } from '../lib/expenses';

interface AppContextType {
  data: AppData;
  refresh: () => void;
  // Customers
  addCustomer: (c: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>) => WriteResult;
  updateCustomer: (id: string, c: Partial<Customer>) => WriteResult;
  deleteCustomer: (id: string) => WriteResult;
  setCustomerActive: (id: string, active: boolean) => void;
  // Representatives
  addRepresentative: (r: Omit<Representative, 'id' | 'createdAt' | 'updatedAt'>) => WriteResult;
  updateRepresentative: (id: string, r: Partial<Representative>) => WriteResult;
  deleteRepresentative: (id: string) => WriteResult;
  setRepresentativeActive: (id: string, active: boolean) => void;
  // Products
  addProduct: (p: Omit<Product, 'id' | 'createdAt' | 'updatedAt' | 'currentStock'>) => WriteResult;
  updateProduct: (id: string, p: Partial<Product>) => WriteResult;
  deleteProduct: (id: string) => WriteResult;
  /** إيقاف/تشغيل صنف (E105) */
  setProductActive: (id: string, active: boolean) => void;
  // Invoices
  /** كشف التلاعب الخفيف: تسجيل إشارة في التدقيق (بدون أي منع) */
  recordIntegritySignal: (kind: string, message: string) => void;
  addInvoice: (inv: Omit<Invoice, 'id' | 'number' | 'createdAt' | 'updatedAt'>, paidAmount: number | undefined, options: { requestId: string; paidDate?: string }) => boolean;
  updateInvoice: (id: string, inv: Partial<Invoice>, opts?: { paidNow?: number; paidDate?: string; requestId?: string }) => WriteResult;
  deleteInvoice: (id: string) => WriteResult;
  // Collections
  addCollection: (c: Omit<Collection, 'id' | 'createdAt'>, opts?: { asAdvance?: boolean }) => WriteResult;
  deleteCollection: (id: string) => WriteResult;
  // 1.7.51: تسوية عميل — خصم من المديونية بلا كاش (مش تحصيل/بيع/مرتجع/مصروف)
  addCustomerSettlement: (s: Omit<CustomerSettlement, 'id' | 'createdAt' | 'updatedAt'>) => WriteResult;
  updateCustomerSettlement: (id: string, s: Omit<CustomerSettlement, 'id' | 'createdAt' | 'updatedAt'>) => WriteResult;
  deleteCustomerSettlement: (id: string) => WriteResult;
  // Expenses
  addExpense: (e: Omit<Expense, 'id' | 'createdAt'>) => WriteResult;
  updateExpense: (id: string, e: Omit<Expense, 'id' | 'createdAt'>) => WriteResult;
  deleteExpense: (id: string) => WriteResult;
  // Returns
  addReturn: (r: Omit<Return, 'id' | 'createdAt' | 'totalCost'>, options: { requestId: string }) => boolean;
  /** 1.7.48 (قرار المالك ٢٩ ديسمبر): تعديل مرتجع عميل — استبدال كامل بنفس المعرّف */
  updateReturn: (id: string, r: Omit<Return, 'id' | 'createdAt' | 'totalCost'>) => WriteResult;
  deleteReturn: (id: string) => WriteResult;
  /** إلغاء مرتجع. لو اتدفع كاش، لازم قرار صريح: العميل رجّع المبلغ؟ (مفيش اختيار بدال المستخدم) */
  cancelReturn: (id: string, reason: string, opts?: { cashReturned?: boolean; cashReturnedAmount?: number }) => WriteResult;
  /** U-31: حسم كاش مرتجع ملغي قديم قيد المراجعة بمبلغ مردود صريح (جزئي/كامل/صفر) */
  resolveCancelledReturnCash: (id: string, returnedAmount: number) => WriteResult;
  // Stock Receipts
  addStockReceipt: (s: Omit<StockReceipt, 'id' | 'createdAt' | 'totalValue'> & { paidAmount?: number }) => WriteResult;
  deleteStockReceipt: (id: string, options?: { silent?: boolean }) => WriteResult;
  updateStockReceipt: (id: string, s: Omit<StockReceipt, 'id' | 'createdAt' | 'totalValue'>) => WriteResult;
  // بضاعة أول المدة (مستند منفصل مش استلام؛ سطره تحت مندوب = دين على المحل له، F-09)
  createOpeningDoc: (input?: { date?: string; createdBy?: string; entryMode?: OpeningEntryMode; notes?: string; lines?: OpeningStockLine[]; requestId?: string }) => OpeningStockDoc;
  updateOpeningDoc: (id: string, patch: Partial<OpeningStockDoc>) => { ok: boolean; error?: string };
  deleteOpeningDoc: (id: string) => { ok: boolean; error?: string };
  approveOpeningDoc: (id: string, opts?: { warningsSeen?: boolean }) => { ok: boolean; errors: string[]; warnings: string[] };
  /** AGP-114: تحذيرات الاعتماد **قبل** أي كتابة — نفس فحص approveOpeningDoc */
  previewOpeningDoc: (id: string) => { ok: boolean; errors: string[]; warnings: string[]; isFutureDoc: boolean };
  /** AGP-088: نسخ الأمان الموجودة على الجهاز (قبل الاستيراد/قبل المسح) — للاسترجاع */
  safetyBackups: () => { key: string; kind: 'pre-import' | 'pre-wipe'; at: string; bytes: number }[];
  /** AGP-088: استرجاع نسخة أمان عبر مسار الاستيراد نفسه */
  restoreSafetyBackup: (key: string, opts?: { password?: string; acknowledgeLocks?: boolean }) => Promise<{ success: boolean; message: string; summary?: any; needsPassword?: boolean; needsAcknowledgement?: boolean; lockChanges?: string[] }>;
  cancelOpeningDoc: (id: string) => { ok: boolean; error?: string };
  addOpeningExtraLot: (docId: string, lines: OpeningStockLine[], meta?: { date?: string; createdBy?: string; notes?: string; requestId?: string }) => { ok: boolean; errors: string[] };
  addOpeningStocktake: (docId: string, rows: { productId: string; newQty: number; unitCost?: number | null; costZeroKnown?: boolean }[], meta?: { date?: string; createdBy?: string; notes?: string; requestId?: string; confirmUnknownIncrease?: boolean }) => { ok: boolean; errors: string[] };
  // Payments
  addPayment: (p: Omit<Payment, 'id' | 'createdAt'>) => WriteResult;
  deletePayment: (id: string, options?: { silent?: boolean }) => WriteResult;
  updatePayment: (id: string, p: Omit<Payment, 'id' | 'createdAt'>) => WriteResult;
  // Representative Returns (مرتجعات المندوبين)
  addRepresentativeReturn: (r: Omit<RepresentativeReturn, 'id' | 'createdAt'>) => WriteResult;
  /** 1.7.48 (قرار المالك ٢٩ ديسمبر): تعديل مرتجع مندوب — استبدال كامل بنفس المعرّف */
  updateRepresentativeReturn: (id: string, r: Omit<RepresentativeReturn, 'id' | 'createdAt'>) => WriteResult;
  deleteRepresentativeReturn: (id: string) => WriteResult;
  // Settings
  updateSettings: (s: Partial<CompanySettings>) => void;
  clearAllData: (password: string, confirmWord?: string) => Promise<boolean>;
  // License
  trialDaysLeft: number;
  licenseValid: boolean;
  /** هل انتهى تحميل البيانات من التخزين؟ (تستخدمه بوابة الترخيص) */
  storageReady: boolean;
  /** E975: فشل تحميل مؤكد (محاولة كاملة خلصت) — غير بطء التحميل العادي */
  storageLoadFailed: boolean;
  /** E975: إنقاذ فقد مفتاح Keystore — لا متابعة على مرآة ولا حفظ عادي */
  storageRescueKind: 'keystore-decrypt-failed' | null;
  /** تحذير التحميل: قاعدة البيانات ما استجابتش والبرنامج على نسخة محلية */
  storageWarning: string | null;
  /** R15: لافتة تعديل البيانات — ظاهرة وقابلة للتجاهل، مش بوابة تمنع الفتح */
  integrityNotice: string | null;
  /** R33: تقرير تصحيح التواريخ عند التحميل — بيسمّي الصفوف، ومفيش تصحيح صامت */
  dateMigrationNotice: string | null;
  dismissDateMigrationNotice: () => void;
  dismissIntegrityNotice: () => void;
  /** يسمح للمستخدم بالمتابعة صراحةً على النسخة المحلية */
  continueOnLocalCopy: () => void;
  /** إعادة محاولة تحميل قاعدة البيانات بعد اختيار النسخة المحلية */
  retryLoadFromDatabase: () => void;
  /** وضع التخزين الحالي */
  storageMode: 'sqlite' | 'capacitor-sqlite' | 'localStorage';
  activateLicense: (code: string, machineId: string) => boolean;
  activateLicenseSecure: (code: string, machineId: string, opts?: { transferAlreadyConfirmed?: boolean }) => Promise<{ ok: boolean; message: string }>;
  /** U-014: إلغاء التفعيل على الهاتف نفسه (كان «متاح على الحاسوب بس») */
  deactivateLicense: () => { ok: boolean; message: string };
  /** U-014: إصدار رمز نقل موقّع — بيعطّل الترخيص على الجهاز ده فورًا */
  issueLicenseTransfer: () => Promise<{ ok: boolean; message: string; token?: string }>;
  /** U-014: استعمال رمز نقل + كود التفعيل على الجهاز ده (أو الرجوع للأصلي) */
  redeemLicenseTransfer: (token: string, code: string, machineId: string) => Promise<{ ok: boolean; message: string }>;
  /** U-023/029/098: تصحيح يدوي موثّق لتكلفة مجهولة قديمة — بلا تخمين */
  correctUnknownCost: (issueId: string, input: CostCorrectionInput) => { ok: boolean; message: string; duplicate?: boolean };
  /** U-01/U-14: سطر تدقيق لأحداث بوابة الأرباح (فتح/استرجاع/محاولات) بلا أي سر */
  recordProfitAudit: (action: string, details: string) => boolean;
  // Dark mode
  darkMode: boolean;
  toggleDarkMode: () => void;
}

const AppContext = createContext<AppContextType | null>(null);

/** مفاتيح نماذج البيع التي تم حفظها في هذه الجلسة — تمنع الفاتورة المكررة من دوسة مزدوجة */
const usedInvoiceRequestIds = new Set<string>();
const usedReturnRequestIds = new Set<string>();

/** تكلفة الوحدة وقت البيع — null يعني «غير معروفة» ولا يجوز اعتبارها صفراً */
function unitCostFrom(knownCost: number, unknownQty: number, quantity: number, _purchasePrice?: number): number | null {
  if (quantity <= 0) return 0;
  // E61: أي كمية مش مغطاة بطبقة تكلفة معناها إن التكلفة غير معروفة.
  // قبل كده كانت بتتحسب بسعر الشراء الحالي بصمت فيطلع ربح مقبول الشكل وغلط.
  if (unknownQty > 0) return null;
  return knownCost / quantity;
}

/** يعيد طبقة تكلفة للصنف عند إلغاء بيع أو مرتجع (حتى لا تضيع التكلفة الأصلية) */
function restoreLayer(
  layers: InventoryLayer[],
  item: { productId: string; quantity: number; costAtSale?: number | null; knownCostTotal?: number; knownQty?: number },
  date: string,
  receiptId: string,
  _purchasePrice?: number,
  opts: { skipUnknown?: boolean } = {}
) {
  // R30 (C-02): تكلفة مجهولة كانت بترجع كطبقة **بسعر الشراء الحالي** ⇒ المجهول
  // بيتحوّل «معروف» برقم مخترع. دلوقتي ترجع بصفر = غير معروفة (زي ما كانت).
  //
  // R31: السطر المختلط (وحدات معروفة + وحدات مجهولة) كان بيرجع كله بصفر ⇒
  // التقييم من ٣٠٠ لـ٠ وضاع الجزء المعروف. بقى بيرجع **طبقتين**: المعروفة بسعرها
  // والمجهولة بصفر.
  const qty = Number(item.quantity) || 0;
  // B4/U-059: الشرائح ترجع بتاريخ ومصدر كل طبقة أصلية — لا بتاريخ الفاتورة
  // ولا بمتوسط. المجهولة ترجع مجهولة (إلا skipUnknown في إعادة بناء تعديل).
  const slices = (item as any).costSlices as any[] | undefined;
  if (Array.isArray(slices) && slices.length) {
    let covered = 0;
    for (const sl of slices) {
      const q = Math.min(Math.max(0, Number(sl.quantity) || 0), Math.max(0, qty - covered));
      if (q <= 0.00001) continue;
      covered += q;
      const known = isKnownUnitCost(sl.unitCost, sl.costZeroKnown, sl.costUnknown);
      // مجهولة من طبقة حقيقية (layerId) ترجع؛ نقص بلا طبقة لا يخترع طبقة.
      if (!known && opts.skipUnknown && !(sl as any).layerId) continue;
      layers.push({
        id: generateId(), productId: item.productId, quantity: q,
        unitCost: known ? Number(sl.unitCost) : 0,
        costUnknown: known ? undefined : true,
        ...(known && Number(sl.unitCost) === 0 ? { costZeroKnown: true } : {}),
        receiptId, originReceiptId: sl.receiptId || undefined,
        sourceLineIndex: sl.sourceLineIndex,
        date: /\d{4}-\d{2}-\d{2}/.test(String(sl.date || '')) ? String(sl.date) : date
      } as any);
    }
    if (qty - covered > 0.00001 && !opts.skipUnknown) {
      layers.push({ id: generateId(), productId: item.productId, quantity: qty - covered, unitCost: 0, costUnknown: true, receiptId, date } as any);
    }
    return;
  }
  if (isKnownUnitCost(item.costAtSale, (item as any).costZeroKnown, (item as any).costUnknown)
    && !(Number((item as any).costShortfallQty) > 0)) {
    layers.push({ id: generateId(), productId: item.productId, quantity: qty, unitCost: item.costAtSale,
      ...((item as any).costZeroKnown === true && Number(item.costAtSale) === 0 ? { costZeroKnown: true } : {}),
      receiptId, date } as any);
    return;
  }
  let knownQty = Math.min(qty, Math.max(0, Number(item.knownQty) || 0));
  let knownTotal = Math.max(0, Number(item.knownCostTotal) || 0);
  const rawKnownQty = Math.max(0, Number(item.knownQty) || 0);
  if (rawKnownQty > qty && rawKnownQty > 0) knownTotal = knownTotal * (qty / rawKnownQty);
  if (!(knownQty > 0 && (knownTotal > 0 || (item as any).costZeroKnown === true))) {
    const shortfall = Math.min(qty, Math.max(0, Number((item as any).costShortfallQty) || 0));
    if (Number(item.costAtSale) > 0 && shortfall > 0 && shortfall < qty) {
      knownQty = qty - shortfall;
      knownTotal = knownQty * Number(item.costAtSale);
    }
  }
  if (knownQty > 0 && (knownTotal > 0 || (item as any).costZeroKnown === true)) {
    // B2 (U-097): تقريب سعر الوحدة كان بيخترع/يضيّع قروش: كسري 1.5 بإجمالي
    // 100 ⇒ طبقة 100.005، وإجمالي صغير 0.02 لثلاث وحدات ⇒ وحدة بسعر صفر
    // تتحوّل «مجهولة». الطبقة المعروفة بسعر الوحدة الدقيق (الإجمالي/الكمية)
    // فمجموعها = الإجمالي المعروف بالظبط مهما كانت الكمية كسرية أو صغيرة.
    layers.push({ id: generateId(), productId: item.productId, quantity: knownQty, unitCost: knownTotal / knownQty,
      ...(knownTotal === 0 ? { costZeroKnown: true } : {}), receiptId, date } as any);
    if (qty - knownQty > 0.00001 && !opts.skipUnknown) {
      layers.push({ id: generateId(), productId: item.productId, quantity: qty - knownQty, unitCost: 0, costUnknown: true, receiptId, date });
    }
    return;
  }
  // F-9(P) (R38): في **إعادة تسعير فاتورة معدَّلة** الوحدات المجهولة عمرها ما
  // استهلكت طبقة، فإرجاعها كطبقة بسعر صفر بيخليها تتسحب **قبل** طبقات حقيقية
  // (تاريخ الفاتورة أقدم) ⇒ البند يتسعّر من صفر بدل تكلفة الاستلام المعروفة
  // (مقاس: بيع ١×١٠٠ بلا رصيد، ثم استلام ٢@٤٠، ثم تعديل ⇒ الربح ١٠٠ بدل ٦٠).
  // في المسار ده بنرجّع الجزء المعروف بس، والباقي يفضل «مجهول» بالعدّ.
  if (opts.skipUnknown) return;
  layers.push({ id: generateId(), productId: item.productId, quantity: qty, unitCost: 0, costUnknown: true, receiptId, date });
}


/**
 * يظبط طبقات صنف على الرصيد الفعلي: أي كمية في الطبقات أكبر من الرصيد بتتشال
 * من الأقدم أولاً، وبيرجّع الكمية والقيمة اللي اتشالت.
 * ليه: جرد لصفر وصنف رصيده ٥ وطبقاته ١٠ كان بيخصم فرق الرصيد بس (٥) ويسيب
 * الـ٥ الزيادة في الطبقات ⇒ تقييم فيه ٥٠ مش موجودة على الرف.
 */
/**
 * B4/U-024/085: لا إعادة تسعير مجهول على نسخة طبقات — كانت تستهلك نفس
 * الطبقة في فاتورتين (استهلاك مزدوج) وتغيّر ربح فترة ماضية بتعديل وصفي.
 * المجهول يفضل مجهولًا حتى تصحيح مصدره (استلام/جرد) بعملية صريحة.
 */
/**
 * AGP-115 (P-064 / U-067): الطبقة **الشبحية** = طبقة مصدرها مش موجود (استلام أو
 * مستند أول مدة اتحذف). الترتيب القديم كان «مجهولة قبل معروفة دائمًا»، فالقص
 * بيشيل الطبقة الحقيقية المجهولة ويسيب الشبحية المعروفة ⇒ تقييم «معروف» لبضاعة
 * مجهولة. لو المصادر اتبعتت، الترتيب بقى: شبحية ← مجهولة ← معروفة (FIFO).
 */
function layerSourceMissing(layer: InventoryLayer, sources?: { stockReceipts?: any[]; openingStockDocs?: any[] }) {
  if (!sources) return false;
  const rid = String((layer as any).receiptId || '');
  if (!rid) return false; // بيانات قديمة بلا مصدر — مش شبحية
  // مصادر داخلية مش استلامات: تسوية · أول مدة · استعادة طبقات فاتورة/مرتجع.
  // (استعادة حذف الفاتورة بتعمل `inv-<id>` — لو اعتبرناها شبحية كان القص بياكلها
  // وده اللي كسّر e406: قيمة المخزون رجعت ٣٣٫٣٤ بدل ١٠٠.)
  if (rid === 'stock-adjust' || rid === 'stock-opening') return false;
  if (/^(inv|ret|repret|adj|opening|stock)-/.test(rid)) return false;
  const receipts = sources.stockReceipts || [];
  const openings = sources.openingStockDocs || [];
  return !receipts.some((r: any) => r && r.id === rid) && !openings.some((d: any) => d && d.id === rid);
}

/**
 * E1029 (بند 3): فائض الطبقات القائم قبل العملية (طبقات فوق الرصيد،
 * زي رصيد 0 وطبقات 10×60 من استيراد متناقض) مش «وهمي» من العملية
 * الحالية — القص العرضي في تعديل/حذف بيع أو مرتجع أو استلام كان
 * بيقص لحد max(0, الرصيد) فيبتلع الفائض المعروف كله صامتًا
 * (حذف بيع 1 مسح 540). القص العرضي دلوقتي يستهدف الرصيد النهائي
 * + الفائض القائم قبل العملية، فيشيل بس الشبحي اللي العملية نفسها
 * صنعته (إرجاع وحدات بلا طبقة أصلًا). الجرد/التسوية الصريحة وحدها
 * تقص للرصيد الفعلي لأنها إعلان حقيقة الرف.
 */
function layerSurplusBefore(state: any, productId: string): number {
  const stock = Number((state?.products || []).find((x: any) => x.id === productId)?.currentStock) || 0;
  // E1037: الطبقة الشبحية (مصدرها محذوف) مش بضاعة حقيقية — ما تدخلش
  // في الفائض المحفوظ، فتتقص بتأكيد في أي عملية (AGP-115) بدل ما
  // تعيش للأبد فوق الرصيد وتخترع تقييمًا معروفًا لبضاعة مش موجودة.
  const total = (state?.inventoryLayers || [])
    .filter((l: any) => l.productId === productId && Number(l.quantity) > 0
      && !layerSourceMissing(l, state))
    .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
  // رصيد سالب وطبقات باقية: العجز كان مغطى بطبقات فائض اتستهلكت
  // (بيع 1 من رصيد 0/طبقات 10 ⇒ ‎-1/9 والفائض الأصلي 10) فالفائض
  // = الطبقات − الرصيد. طبقات صفر ورصيد سالب = عجز مكشوف بلا فائض،
  // والشبحي اللي الإرجاع بيصنعه يتقص زي ما كان.
  if (total <= 0.00001) return 0;
  return Math.max(0, total - stock);
}

/**
 * E1031 (بند 3ب): سحب مرتجع عميل فوق فائض طبقات — الرصيد وحده مش
 * مقياس وجود بضاعة المرتجع. بيع 2 من فائض 10×60 (رصيد −2 وطبقات 8)
 * ومرتجع مرتبط 1 (رصيد −1 وطبقات 9) كان تعديله/حذفه يترفض
 * «اتباعت بعد المرتجع» رغم إن طبقة المرتجع سليمة والفائض يغطي عجز
 * الرصيد، فصاحب المحل محبوس برسالة غير حقيقية. السحب عكسٌ لهوية
 * المرتجع: يعدّي لو طبقته الباقية سليمة والطبقات كلها تغطي المطلوب
 * والفائض القائم يغطي عجز الرصيد، فيرجع بالحالة لما قبل المرتجع
 * بالحرف. المستهلك فعلًا (طبقته ناقصة) يفضل مرفوضًا مسمّى.
 */
function returnWithdrawalCovered(
  state: any, ret: any, productId: string,
  needQty: number, effectiveNeed: number, available: number
): boolean {
  if (effectiveNeed <= 0.00001) return true;
  if (available >= effectiveNeed - 0.00001) return true;
  const remainingRet = (state?.inventoryLayers || [])
    .filter((l: any) => l.productId === productId && l.receiptId === 'ret-' + ret.id)
    .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
  const recorded = ret?.restoredLayerQtyByProduct as Record<string, number> | undefined;
  const restoredQty = recorded && Object.prototype.hasOwnProperty.call(recorded, productId)
    ? Number(recorded[productId]) || 0 : null;
  const ownIntact = restoredQty != null
    ? remainingRet >= restoredQty - 0.00001
    : remainingRet >= needQty - 0.00001;
  const totalLayers = (state?.inventoryLayers || [])
    .filter((l: any) => l.productId === productId && Number(l.quantity) > 0)
    .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
  const surplus = totalLayers > 0.00001 ? Math.max(0, totalLayers - available) : 0;
  return ownIntact && totalLayers >= effectiveNeed - 0.00001
    && surplus >= effectiveNeed - available - 0.00001;
}

function trimPhantomLayers(
  layers: InventoryLayer[],
  productId: string,
  targetQty: number,
  sources?: { stockReceipts?: any[]; openingStockDocs?: any[] }
): { qty: number; value: number; unknownQty: number } {
  // R26: ترتيب حتمي (تاريخ ثم ترتيب الإدخال) — مش id عشوائي
  const fifo = sortLayersFifo(layers.filter(l => l.productId === productId && l.quantity > 0));
  // تسوية لتحت (المراجع): الخصم كان FIFO، والطبقة المعروفة هي الأقدم، فبتتاكل
  // المعروفة الأول وتسيب المجهولة ⇒ 5@60 + 3@0 ⇒ 8→2 طلّعت 2@0 (المحل دافع
  // ٦٠ والبرنامج بيقول التكلفة صفر ⇒ ربح أكبر من الحقيقة). في **التسوية** بنخصم
  // المجهولة الأول؛ البيع بيفضل FIFO على التكلفة الفعلية.
  const productLayers = [
    ...fifo.filter(l => layerSourceMissing(l, sources)),
    ...fifo.filter(l => !layerSourceMissing(l, sources) && !(Number(l.unitCost) > 0)),
    ...fifo.filter(l => !layerSourceMissing(l, sources) && Number(l.unitCost) > 0)
  ];

  const total = productLayers.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
  let extra = total - targetQty;
  let value = 0;
  let unknownQty = 0;
  let qty = 0;
  for (const layer of productLayers) {
    if (extra <= 0.00001) break;
    const take = Math.min(layer.quantity, extra);
    layer.quantity -= take;
    extra -= take;
    qty += take;
    const cost = Number(layer.unitCost) || 0;
    if (cost > 0) value += take * cost;
    else unknownQty += take;
  }
  return { qty, value, unknownQty };
}


/** E1031 (بند 3ج): ملحوظة قص تسمّي المعروف بقيمته والمجهول معًا —
 * تعديل رصيد صريح 0←2 فوق فائض 7×45 قصّ معروف 5×45=225 ومجهول 2،
 * والتأكيد القديم سمّى المجهول بس فالمعروف راح صامتًا. */
function trimNote(name: string, trimmed: { qty: number; value: number; unknownQty: number }): string {
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const knownQty = Math.max(0, trimmed.qty - trimmed.unknownQty);
  const parts: string[] = [];
  if (knownQty > 0.00001) parts.push(`معروفة ${r2(knownQty)} وحدة بقيمة ${r2(trimmed.value)}`);
  if (trimmed.unknownQty > 0.00001) parts.push(`تكلفة غير معروفة ${r2(trimmed.unknownQty)} وحدة`);
  return `${name}: ${parts.join(' + ')}`;
}
/** B4/U-093+E1031: أي قص طبقات (معروف أو مجهول) يُعلن قبل الحفظ
 * مع تراجع (إلغاء = لا حفظ أصلًا والطبقات تفضل كاملة) */
function confirmTrimUnknown(notes: string[]): boolean {
  const list = notes.filter(Boolean);
  if (!list.length) return true;
  return appConfirm(
    `تنبيه قبل الحفظ: طبقات أكبر من الرصيد هتتقص (${list.join(' · ')}).\n`
    + 'القص بيظبط التقييم على الرصيد الفعلي ومش بيغيّر كمية الصنف.\n\nموافق = حفظ مع القص · إلغاء = تراجع بلا أي حفظ.'
  );
}

/** كمية مستهلكة من استلام بعينه: شرائح المصدر أولًا، ثم طبقاته المتبقية مجمّعة */
function consumedFromReceipt(data: any, receipt: any, productId: string): number {
  let sliced = 0;
  const scan = (items: any[]) => {
    for (const it of items || []) {
      if (it.productId !== productId) continue;
      for (const sl of it.costSlices || []) {
        if (sl.receiptId === receipt.id) sliced += Number(sl.quantity) || 0;
      }
    }
  };
  for (const inv of data.invoices || []) scan(inv.items);
  for (const r of data.returns || []) if (!r.cancelledAt) { /* مرتجع العميل يعيد لا يستهلك */ }
  for (const r of data.representativeReturns || []) scan(r.items);
  // مرتجعات عميل سارية أعادت جزءًا من شرائح الاستلام للرف
  let returned = 0;
  for (const r of data.returns || []) {
    if (r.cancelledAt) continue;
    for (const it of r.items || []) {
      if (it.productId !== productId) continue;
      for (const sl of it.costSlices || []) if (sl.receiptId === receipt.id) returned += Number(sl.quantity) || 0;
    }
  }
  const totalQty = (receipt.items || []).filter((i: any) => i.productId === productId)
    .reduce((sum: number, i: any) => sum + (Number(i.quantity) || 0), 0);
  const remaining = (data.inventoryLayers || [])
    .filter((l: any) => (l.receiptId === receipt.id || l.originReceiptId === receipt.id) && l.productId === productId)
    .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
  const byLayers = Math.max(0, totalQty - remaining);
  const bySlices = Math.max(0, sliced - returned);
  // كامل الاستهلاك بلا طبقات وبلا شرائح (قديم): طبقات غيره تفسّر الرصيد كله
  const product = (data.products || []).find((x: any) => x.id === productId);
  const allLayers = (data.inventoryLayers || []).filter((l: any) => l.productId === productId)
    .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
  const stock = Number(product?.currentStock) || 0;
  if (remaining <= 0.00001 && bySlices <= 0.00001 && totalQty > 0
    && allLayers >= Math.max(0, stock) - 0.00001 && stock < totalQty + allLayers - 0.00001
    && (data.stockReceipts || []).some((r: any) => r.id !== receipt.id
      && (r.items || []).some((i: any) => i.productId === productId))) {
    return totalQty;
  }
  return Math.min(totalQty, Math.max(byLayers, bySlices));
}

/**
 * E1031 (بند 3أ): هوية طبقة استلام في بيانات قديمة تالفة. حالة
 * العيب القديم: رصيد 3 وطبقات فائض 10×60 وسجل استلام 3×80 بلا
 * طبقة له — تعديل تكلفته نجح صامتًا بقيمة 600 لا 870، وتعديل
 * كميته صنع طبقة الفرق بس (760 لا 1000)، وحذفه اترفض «اتباعت»
 * كاذبًا. الجذر: غياب الطبقة اتفسّر استهلاكًا كاملًا بلا دليل.
 * الهوية هنا بالأدلة بس: باقي طبقاته (بمصدره أو أصل مرتجع منه)
 * + شرائح مستهلكة صافية باسمه + أقصى استهلاك ممكن من بيوع بلا
 * شرائح/تسويات خروج. اللي فوق كده كمية طبقة مفقودة بتناقض
 * حتمي — تُشفى من سجل الاستلام نفسه (كمية/تكلفة/تاريخ مسجلة،
 * لا قيمة مخترعة) بتأكيد مسمّى قبل الحفظ، والإلغاء لا يحفظ.
 * المستهلك فعلًا بشرائح أو بيوع مفسّرة لا يُشفى ولا يرجع.
 */
interface ReceiptLayerIdentity {
  productId: string; name: string; totalQty: number; remainingQty: number;
  slicedNetQty: number; maxConsumedQty: number; missingQty: number;
  stock: number; layerQty: number;
}
function receiptLayerIdentity(data: any, receipt: any, productId: string): ReceiptLayerIdentity {
  const eps = 0.00001;
  const lines = (receipt?.items || []).filter((i: any) => i.productId === productId);
  const totalQty = lines.reduce((sum: number, i: any) => sum + (Number(i.quantity) || 0), 0);
  const remainingQty = (data?.inventoryLayers || [])
    .filter((l: any) => l.productId === productId
      && (l.receiptId === receipt.id || l.originReceiptId === receipt.id))
    .reduce((sum: number, l: any) => sum + Math.max(0, Number(l.quantity) || 0), 0);
  let slicedGross = 0; let slicedReturned = 0;
  let totalSlicedGross = 0; let totalSlicedReturned = 0;
  let soldGross = 0; let returnedQty = 0;
  const scanSold = (rows: any[]) => {
    for (const row of rows || []) {
      if (row?.cancelledAt) continue;
      for (const it of row?.items || []) {
        if (it.productId !== productId) continue;
        soldGross += Number(it.quantity) || 0;
        for (const sl of it.costSlices || []) {
          totalSlicedGross += Number(sl.quantity) || 0;
          if (sl.receiptId === receipt.id) slicedGross += Number(sl.quantity) || 0;
        }
      }
    }
  };
  scanSold(data?.invoices || []);
  scanSold(data?.representativeReturns || []);
  for (const row of data?.returns || []) {
    if (row?.cancelledAt) continue;
    for (const it of row?.items || []) {
      if (it.productId !== productId) continue;
      returnedQty += Number(it.quantity) || 0;
      for (const sl of it.costSlices || []) {
        totalSlicedReturned += Number(sl.quantity) || 0;
        if (sl.receiptId === receipt.id) slicedReturned += Number(sl.quantity) || 0;
      }
    }
  }
  const slicedNetQty = Math.max(0, slicedGross - slicedReturned);
  const netSoldQty = Math.max(0, soldGross - returnedQty);
  const totalSlicedNetQty = Math.max(0, totalSlicedGross - totalSlicedReturned);
  // بيوع بلا شرائح ممكن تكون من الاستلام ده — أقصى تفسير ممكن،
  // فالشفاء لا يرجّع بضاعة بيعة قديمة مفسّرة بالكمية.
  const unaccountedSoldQty = Math.max(0, netSoldQty - totalSlicedNetQty);
  // تسويات خروج صريحة (جرد/رصيد) ممكن تكون خصمت طبقة الاستلام
  let adjustOutQty = 0;
  for (const m of data?.stockMovements || []) {
    if (m?.productId !== productId) continue;
    if ((m.type === 'adjust' || m.type === 'opening_adjust') && m.direction === 'out') {
      adjustOutQty += Number(m.quantity) || 0;
    }
  }
  let maxConsumedQty = Math.min(totalQty, slicedNetQty + unaccountedSoldQty + adjustOutQty);
  const product0 = (data?.products || []).find((x: any) => x.id === productId);
  const layerQty0 = (data?.inventoryLayers || [])
    .filter((l: any) => l.productId === productId && Number(l.quantity) > 0)
    .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
  // استهلاك جزئي عادي بلا سجل بيع (استلام 10 وباقي طبقته 6 والرصيد
  // 6 والطبقات 6): النقص مفسّر بنزول الرصيد والطبقات معًا وبلا
  // فائض، فلا شفاء ولا تناقض — الشفاء للفائض/المفقود كليًا بس.
  if (remainingQty > eps && layerQty0 <= (Number(product0?.currentStock) || 0) + eps) {
    maxConsumedQty = Math.max(maxConsumedQty, Math.min(totalQty, totalQty - remainingQty));
  }
  const missingQty = Math.max(0, totalQty - remainingQty - maxConsumedQty);
  const product = (data?.products || []).find((x: any) => x.id === productId);
  const layerQty = (data?.inventoryLayers || [])
    .filter((l: any) => l.productId === productId && Number(l.quantity) > 0)
    .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
  return {
    productId, name: lines[0]?.productName || product?.name || productId,
    totalQty, remainingQty, slicedNetQty, maxConsumedQty,
    missingQty: missingQty > eps ? missingQty : 0,
    stock: Number(product?.currentStock) || 0, layerQty
  };
}
/** طبقات شفاء من سجل الاستلام نفسه، موزعة على سطوره بترتيبها */
function receiptHealLayers(data: any, receipt: any, identities: ReceiptLayerIdentity[]): any[] {
  const healed: any[] = [];
  for (const identity of identities) {
    if (!(identity.missingQty > 0.00001)) continue;
    let left = identity.missingQty;
    (receipt?.items || []).forEach((item: any, itemIdx: number) => {
      if (item.productId !== identity.productId || left <= 0.00001) return;
      const lineRemaining = (data?.inventoryLayers || [])
        .filter((l: any) => l.productId === identity.productId
          && (l.receiptId === receipt.id || l.originReceiptId === receipt.id)
          && l.sourceLineIndex === itemIdx)
        .reduce((sum: number, l: any) => sum + Math.max(0, Number(l.quantity) || 0), 0);
      const capacity = Math.max(0, (Number(item.quantity) || 0) - lineRemaining);
      const qty = Math.min(capacity > 0.00001 ? capacity : left, left);
      if (!(qty > 0.00001)) return;
      left -= qty;
      const unitCost = Number(item.unitCost) || 0;
      healed.push({
        id: generateId(), productId: identity.productId, quantity: qty, unitCost,
        costUnknown: (!(unitCost > 0) && item.costZeroKnown !== true) || undefined,
        ...(item.costZeroKnown === true && unitCost === 0 ? { costZeroKnown: true } : {}),
        receiptId: receipt.id, sourceLineIndex: itemIdx, date: receipt.date
      });
    });
  }
  return healed;
}
function confirmReceiptHeal(identities: ReceiptLayerIdentity[]): boolean {
  const missing = identities.filter(i => i.missingQty > 0.00001);
  if (!missing.length) return true;
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const lines = missing.map(i =>
    `«${i.name}»: سجل الاستلام ${r2(i.totalQty)} وحدة، باقي طبقة الاستلام ${r2(i.remainingQty)}، `
    + `والمستهلك المفسّر بالأدلة ${r2(i.maxConsumedQty)} — طبقة الاستلام مفقودة ${r2(i.missingQty)} وحدة `
    + `(الرصيد ${r2(i.stock)} وطبقات الصنف ${r2(i.layerQty)})`);
  return appConfirm(
    '⚠️ تناقض بيانات قديمة: طبقة الاستلام مفقودة\n\n' + lines.join('\n')
    + '\n\nموافق = إعادة بناء طبقة الاستلام المفقودة من سجل الاستلام نفسه (نفس الكمية والتكلفة والتاريخ المسجلة، بلا أي قيمة مخترعة) ثم إكمال العملية بالأرقام الصحيحة.'
    + '\nإلغاء = تراجع بلا أي حفظ، والبيانات تفضل زي ما هي لحد ما تتصحح بجرد صريح أو استرجاع نسخة سليمة.'
  );
}

/** آخر سعر شراء معروف من استلامات باقية (الأحدث تاريخًا ثم إنشاءً) */
function lastKnownPurchasePrice(receipts: any[], productId: string): number | null {
  const rows: { date: string; createdAt: string; idx: number; cost: number }[] = [];
  (receipts || []).forEach((r: any, ri: number) => {
    (r.items || []).forEach((it: any, ii: number) => {
      if (it.productId === productId && Number(it.unitCost) > 0) {
        rows.push({ date: String(r.date || ''), createdAt: String(r.createdAt || ''), idx: ri * 1000 + ii, cost: Number(it.unitCost) });
      }
    });
  });
  if (!rows.length) return null;
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.idx - b.idx);
  return rows[rows.length - 1].cost;
}

/** رقم من نص عربي أو لاتيني — null لو مش رقم مفهوم (مش صفر صامت) */
function strictNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = toAsciiDigits(String(value)).replace(/[\s,\u066C]/g, '');
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<AppData>(loadData());
  // M-089: عملة الإعدادات توصل لكل عرض قبل رسم الأبناء
  setDisplayCurrency((data as any)?.settings?.currency);
  // أحدث حالة في الذاكرة — persist بيحدّثها فوراً، فالنداءات المتتابعة في نفس
  // اللحظة بتشوف شغل بعضها بدل ما تمسحه.
  const dataRef = useRef<AppData>(data);
  dataRef.current = data;
  const [darkMode, setDarkMode] = useState(() => {
    // الوضع الداكن افتراضي دائماً عند أول تشغيل / بعد التحديث
    if (!localStorage.getItem('agri-dark-default-v175')) {
      localStorage.setItem('agri-dark-default-v175', '1');
      localStorage.setItem('darkMode', 'true');
      return true;
    }
    const v = localStorage.getItem('darkMode');
    return v === null ? true : v === 'true';
  });
  const [trialDaysLeft, setTrialDaysLeft] = useState(getTrialDaysLeft());
  const [licenseValid, setLicenseValid] = useState(isLicenseValid());
  const [storageReady, setStorageReady] = useState(getStorageMode() === 'localStorage');
  const [storageLoadFailed, setStorageLoadFailed] = useState(false);
  const [storageRescueKind, setStorageRescueKind] = useState<'keystore-decrypt-failed' | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [integrityNotice, setIntegrityNotice] = useState<string | null>(getIntegrityNotice());
  // R33: الترحيل بيحصل جوّه loadData (قبل أول رسم)، فالتقرير جاهز هنا
  const [dateMigrationNotice, setDateMigrationNotice] = useState<string | null>(() => {
    const parts: string[] = [];
    const dates = describeDateMigration(getLastDateMigrationReport());
    if (dates) parts.push(dates);
    // A-07 (R37): المرتجعات القديمة الموسومة «[ملغي …]» بلا علم — الترحيل بيقول عدّها
    const canc = getLastCancelledReturnMigrationReport();
    if (canc && canc.cancelled > 0) {
      parts.push(`اتعرّف على ${canc.cancelled} مرتجع ملغي قديم من الملاحظات (ماكانش ليه علم إلغاء) — راجعهم: ${canc.labels.slice(0, 5).join(' · ')}${canc.labels.length > 5 ? ` و${canc.labels.length - 5} كمان` : ''}.`);
    }
    return parts.length ? parts.join('\n\n') : null;
  });
  // فشل الحفظ كان بيتكتب في الكونسول بس. دلوقتي بيوصل للمستخدم مرة واحدة
  // برسالة واضحة، وبيفضل ظاهر كتحذير تخزين لحد ما حفظ بعده ينجح.
  const saveFailureAlerted = useRef(false);
  // PDF-11: تحذير الاقتراب من سقف الحجم مرة واحدة في الجلسة عند أول
  // فاتورة جديدة — مش مخفي في الإعدادات بس، ومش إزعاج مع كل فاتورة.
  const ceilingWarnedRef = useRef(false);
  useEffect(() => {
    onSaveFailure((failure) => {
      setStorageWarning(failure.message);
      if (!saveFailureAlerted.current) {
        saveFailureAlerted.current = true;
        appAlert('⚠️ الحفظ على الجهاز فشل\n\n' + failure.message + '\n\nاعمل نسخة احتياطية فوراً من الإعدادات، ومتقفلش التطبيق قبل ما تحل المشكلة.');
      }
    });
    return () => onSaveFailure(null);
  }, []);
  // R18: الاستيراد الناجح بيوصل للمتجر فورًا — مفيش reload ولا حالة قديمة في الذاكرة
  useEffect(() => {
    onDataImported((imported) => {
      // E1037: محل جديد بالاستيراد — مفاتيح/نوافذ تكرار المحل القديم
      // ما تحجبش عمليات مشروعة في الجديد (السجل المحفوظ يسافر مع
      // البيانات نفسها ويفضل حارسه).
      usedInvoiceRequestIds.clear();
      usedReturnRequestIds.clear();
      // مسح ذاكرة الجلسة للاستيراد بس — الحفظ العادي عمره ما يمسحها
      const dupWindow = recentWritesRef.current; dupWindow.clear();
      const dupForms = usedFormRequestIdsRef.current; dupForms.clear();
      dataRef.current = imported;
      setData({ ...imported });
      // B3/M-057: الاستيراد ممكن يبدّل حالة الترخيص/التجربة — إعادة حساب فورية
      setTrialDaysLeft(getTrialDaysLeft());
      setLicenseValid(isLicenseValid());
      setStorageWarning(null);
      // E975: استيراد إنقاذ ناجح بيقفل حالة الفشل/الإنقاذ
      setStorageLoadFailed(false);
      setStorageRescueKind(null);
      setStorageReady(true);
    });
    return () => onDataImported(() => { /* لا شيء */ });
  }, []);
  // المستخدم اختار صراحةً العمل على النسخة المحلية: نوقف إعادة المحاولة
  // التلقائية حتى لا تُغلق الشاشات كل ثانية ونصف
  const localCopyChosenRef = useRef(false);
  const reloadRef = useRef<(() => void) | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // تحميل البيانات من SQLite عند التشغيل في Electron
  useEffect(() => {
    let cancelled = false;
    const finish = (d: typeof data) => {
      if (cancelled) return;
      setData(d);
      setTrialDaysLeft(getTrialDaysLeft());
      setLicenseValid(isLicenseValid());
      setStorageLoadFailed(false);
      setStorageRescueKind(null);
      setStorageReady(true);
    };

    // فشل مغلق: لو قاعدة البيانات ما استجابتش، لا نفتح الشاشات على نسخة
    // محلية قديمة بصمت — نعرض رسالة ونعيد المحاولة، والمستخدم يقدر يختار
    // المتابعة صراحةً على النسخة المحلية.
    const load = async () => {
      try {
        const d = await loadDataAsync();
        if (cancelled) return;
        const warning = getLastLoadWarning();
        if (warning) {
          if (localCopyChosenRef.current) return;
          setStorageWarning(warning);
          setStorageReady(false);
          setStorageLoadFailed(true);
          const rescue = getStorageRescueState();
          setStorageRescueKind(rescue ? rescue.kind : null);
          // E975 (عيب ٢): فقد مفتاح Keystore ما بيتصلّحش بإعادة محاولة
          // تلقائية كل ثانية ونص — شاشة إنقاذ صريحة، وإعادة المحاولة
          // يدوية من زرارها بعد الاستيراد/إصلاح السبب.
          if (!rescue) retryTimerRef.current = setTimeout(load, 1500);
          return;
        }
        setStorageWarning(null);
        setIntegrityNotice(getIntegrityNotice());
        finish(d);
      } catch (e) {
        console.error(e);
        if (cancelled) return;
        setStorageWarning('تعذّر تحميل البيانات. جاري إعادة المحاولة...');
        setStorageReady(false);
        setStorageLoadFailed(true);
        retryTimerRef.current = setTimeout(load, 1500);
      }
    };
    reloadRef.current = () => { load(); };
    load();

    const onLeave = () => {
      try { flushToSqlite(); } catch { /* ignore */ }
    };
    // E10: مستمع مسمّى حتى يُزال عند الخروج، وإلا تتراكم المستمعات
    // ويتكرر الحفظ لنفس التغيير
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onLeave();
    };
    window.addEventListener('beforeunload', onLeave);
    window.addEventListener('pagehide', onLeave);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      window.removeEventListener('beforeunload', onLeave);
      window.removeEventListener('pagehide', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      onLeave();
    };
  }, []);

  // B3/M-057: حالة الترخيص/التجربة كانت بتتحسب عند التحميل بس — جهاز
  // مفتوح يفضل شغال بعد الانتهاء وعدّاد التجربة ما ينقصش. إعادة حساب
  // كل دقيقة وعند الرجوع للواجهة (visibility/focus). قبل قلب الحالة
  // لغير صالحة بنستنى أي كتابة هاتف معلّقة تخلص، فمفيش حفظ بيتقطع.
  useEffect(() => {
    let alive = true;
    let flipping = false;
    const recompute = async () => {
      if (!alive || flipping) return;
      const days = getTrialDaysLeft();
      const valid = isLicenseValid();
      setTrialDaysLeft(days);
      setLicenseValid(prev => {
        if (prev && !valid && !flipping) {
          flipping = true;
          void awaitPendingPhoneWrite().catch(() => false).then(() => {
            flipping = false;
            if (alive) setLicenseValid(isLicenseValid());
          });
          return prev; // لحد ما الحفظ المعلّق يخلص
        }
        return valid;
      });
    };
    const timer = setInterval(() => { void recompute(); }, 60 * 1000);
    // E998: في Node (الحراس) المؤقّت كان بيمنع العملية تخلص أصلاً لو الحارس
    // ما فكّش الرسمة — البناء على GitHub يعلّق عند أول حارس كده (e177).
    // unref موجود في Node بس؛ في المتصفح/الهاتف الرقم مالوش unref فلا أثر.
    (timer as any)?.unref?.();
    const onVisible = () => { if (document.visibilityState === 'visible') void recompute(); };
    const onFocus = () => { void recompute(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const refresh = useCallback(() => {
    const d = loadData();
    setData(d);
    setTrialDaysLeft(getTrialDaysLeft());
    setLicenseValid(isLicenseValid());
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('darkMode', String(darkMode));
  }, [darkMode]);

  // نسخة احتياطية تلقائية يومية على الهاتف — كانت الدالة موجودة ولا أحد يناديها،
  // والمفتاح في الإعدادات كان معروضاً ومعلَّماً بلا أي نسخة فعلية
  useEffect(() => {
    if (!isCapacitorNative()) return;
    if (!storageReady) return;
    const today = localDateString();
    if (!shouldRunMobileBackup(dataRef.current.settings, today,
      dataRef.current.settings?.profitPassword || undefined)) return;
    let cancelled = false;
    (async () => {
      // Band B/U-06: النسخة اليومية شاملة حرفياً ومشفرة بكلمة سر
      // البرنامج وقابلة للنقل — وبلا كلمة سر بتترفض بلا ملف صريح.
      // PDF-15: الفحص قبل بناء الحمولة (بناء نسخة كاملة عشان تترفض
      // هدر ذاكرة)، والحمولة على أجزاء (PDF-12) لا نص كامل.
      const profitHash = dataRef.current.settings?.profitPassword || undefined;
      const { ensureDocumentsPermission } = await import('../lib/documentsPermission');
      await ensureDocumentsPermission().catch(() => false);
      const result = await autoBackupMobileIfNeeded(
            await exportBackupFileParts('plain-json', { data: dataRef.current }), today, profitHash);
      if (!cancelled && result.ok) {
        const plainWarningAlreadyShown = Boolean(dataRef.current.settings?.dailyBackupPlainWarningShown);
        updateSettings({ lastMobileBackupDate: today, lastMobileBackupPasswordHash: profitHash || '',
          ...(result.plainWithoutPassword ? { dailyBackupPlainWarningShown: true } : {}) });
        if (result.plainWithoutPassword && !plainWarningAlreadyShown) {
          appAlert(result.message || 'النسخة اليومية اتحفظت عادية من غير كلمة مرور.');
        }
      } else if (!cancelled && !result.ok) {
        // تنبيه واحد في اليوم لكل حالة كلمة — تغيّر الكلمة حالة جديدة
        const alertKey = today + '|' + (profitHash ? 'pw' + profitHash.slice(-8) : 'nopw');
        let lastAlert = '';
        try { lastAlert = localStorage.getItem('agri-auto-backup-alert-date') || ''; } catch { /* ignore */ }
        if (lastAlert !== alertKey) {
          try { localStorage.setItem('agri-auto-backup-alert-date', alertKey); } catch { /* ignore */ }
          appAlert(result.message || 'النسخة اليومية ما اتحفظتش — راجع إذن التخزين ومساحة الجهاز.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [storageReady, dataRef.current.settings?.mobileAutoBackupEnabled, dataRef.current.settings?.lastMobileBackupDate, dataRef.current.settings?.lastMobileBackupPasswordHash, dataRef.current.settings?.profitPassword]);

  /**
   * نداءان في نفس اللحظة كانوا بيبنوا على نفس اللقطة، فالكتابة التانية بتمسح
   * الأولى (تحصيل ١٠٠ + ٢٠٠ ⇒ سجل واحد بـ٢٠٠). الحل: كل حفظ بيتدمج على **أحدث**
   * حالة في الذاكرة، مش على لقطة الرسمة. أي مفتاح اتغيّر في النداء ده بيتاخد من
   * newData، والباقي بيتاخد من الحالة الحالية.
   */
  let lastSaveAlertAt = 0;
  const persist = (newData: AppData, options?: { allowEmpty?: boolean; allowWhenLocked?: boolean; allowCeilingGrowth?: boolean }): boolean => {
    // قفل الترخيص في طبقة البيانات لا الشاشة (PDF-19): منتهي = لا كتابة
    // بيانات محل، والإعدادات/الترخيص/التدقيق بس تعدّي (صفحة التفعيل).
    if (!options?.allowWhenLocked && !isLicenseValid()) {
      const allowed = new Set(['settings', 'license', 'trialStart', 'trialPeriodDays', 'auditLogs', 'savedAt', 'revision', 'integrityHash']);
      const changed = Object.keys(newData as any).filter(k => !allowed.has(k)
        && (newData as any)[k] !== (dataRef.current as any)[k]);
      if (changed.length) {
        appAlert('انتهت فترة التجربة/الترخيص — التسجيل مقفول لحد التفعيل من الإعدادات. ما اتسجلش حاجة.');
        return false;
      }
    }
    // R13 + بند 6: لقطة التراجع هي الحالة المختومة نفسها بالمرجع —
    // أقسامها مجمّدة من الحفظة اللي فاتت وعمليات المتجر تبني قوائم/
    // صفوفاً جديدة (نسخ عند الكتابة)، فلا تعديل في المكان يلوّثها،
    // ولا نسخ عميق للمحل كله في كل حفظة. لو الحفظ فشل، الذاكرة
    // والكاش بترجع لها بالكامل — مفيش «هتتحفظ بعدين».
    const snapshot = dataRef.current;
    const latest = dataRef.current;
    const merged: AppData = { ...latest };
    for (const key of Object.keys(newData) as (keyof AppData)[]) {
      if ((newData as any)[key] !== (data as any)[key]) {
        (merged as any)[key] = (newData as any)[key];
      }
    }
    // E1029 (بند 11): بوابة النمو في المتجر على كل باب حفظ — الوضع
    // الآمن كان بيقفل فاتورة جديدة بس، والمصروف والتحصيل وتعديل
    // كمية فاتورة كانوا بيكبّروا البيانات فوق السقف. هنا: نمو عند
    // السقف يترفض برسالة تسمي الأرشفة قبل أي كتابة، ونمو عند
    // التحذير يؤكَّد مرة واحدة في الجلسة (نفس علم تحذير الفاتورة)،
    // والحذف والأرشفة والتصحيح بلا نمو يعدّوا. saveData وراها
    // نفس البوابة لأي كتابة برّه المتجر.
    if (!options?.allowCeilingGrowth) {
      const prevCeiling = getDataCeilingState(latest);
      if (prevCeiling.level !== 'ok') {
        const growth = measureDataGrowth(latest, merged);
        if (growth.grows) {
          const nextCeiling = prevCeiling.level === 'safe' ? prevCeiling : getDataCeilingState(merged);
          if (prevCeiling.level === 'safe' || nextCeiling.level === 'safe') {
            appAlert('⛔ ' + (nextCeiling.level === 'safe' ? nextCeiling : prevCeiling).message
              + '\n\nالتغيير ده ما اتسجلش. اعمل أرشفة للسنوات القديمة من «الإعدادات ← أرشفة السنوات القديمة» وبعدها سجّله.');
            return false;
          }
          if (!ceilingWarnedRef.current) {
            if (!appConfirm('⚠️ ' + prevCeiling.message + '\n\nتكمل التسجيل ده؟')) return false;
            ceilingWarnedRef.current = true;
          }
        }
      } else {
        // قفزة واحدة من «تمام» لفوق السقف (شعار ضخم مثلًا) ما تعدّيش
        // بلا كلمة: نفس رفض الوضع الآمن وطريق الأرشفة/تصغير الصور.
        const nextCeiling = getDataCeilingState(merged);
        if (nextCeiling.level === 'safe' && measureDataGrowth(latest, merged).grows) {
          appAlert('⛔ ' + nextCeiling.message
            + '\n\nالتغيير ده ما اتسجلش. أرشف سنوات قديمة من «الإعدادات ← أرشفة السنوات القديمة» أو صغّر الصور/الشعار وبعدها سجّله.');
          return false;
        }
      }
    }
    // D-12: الكتابة من البرنامج بتحمل أحدث إصدار (النسخة الأقدم بترفض في storage)
    (merged as any).revision = Math.max(Number((merged as any).revision) || 0, getCurrentRevision());
    const saved = saveData(merged, options);
    if (!saved) {
      dataRef.current = snapshot;
      restoreMemoryCache(snapshot);
      setData({ ...snapshot });
    } else {
      // B1/M-052: saveData بيختم نسخة من الحمولة والكاش هو النسخة
      // المختومة — المتجر لازم يتبع الكاش، وإلا سطر تدقيق اتكتب في
      // الكاش يندهس بالحفظة اللي بعدها من حالة المتجر الأقدم.
      const sealedState = loadData();
      dataRef.current = sealedState;
      setData({ ...sealedState });
    }
    // لو الحفظ فشل، المستخدم لازم يسمع — حتى من مسار ما بيقرأش القيمة الراجعة.
    // (تنبيه واحد كل دقيقة عشان مايتحولش لإزعاج في حلقة حفظ فاشلة)
    if (!saved) {
      const nowMs = Date.now();
      if (nowMs - lastSaveAlertAt > 60000) {
        lastSaveAlertAt = nowMs;
        // PDF-11: سبب الرفض الحقيقي (وضع آمن/قفل/نسخة أحدث) مش «مساحة
        // ممتلئة» العامة — الرسالة المضللة كانت بتخفي طريق الحل.
        const reason = getLastSaveFailure()?.message;
        appAlert(reason
          ? 'تعذّر الحفظ: ' + reason + '\nالتغيير ما اتحفظش ورجعنا لآخر حالة محفوظة.'
          : 'تعذّر حفظ البيانات على الجهاز (مساحة ممتلئة أو تخزين مقفول). التغيير ما اتحفظش ورجعنا لآخر حالة محفوظة — فضّي مساحة وعيد العملية.');
      }
    }
    return saved;
  };

  // U-020: كتابة التدقيق بتتفحص. العملية اتحفظت فعلًا، ففشل سطر التدقيق
  // بيتقال صراحة (مش نجاح وهمي ومش إعادة محاولة تكرر العملية).
  const auditChecked = (...args: Parameters<typeof addAudit>): boolean => {
    const ok = addAudit(...args);
    if (!ok) appAlert('العملية اتحفظت، لكن سطر التدقيق ما اتكتبش على الجهاز. راجع مساحة التخزين — ما تعيدش العملية عشان ما تتكررش.');
    return ok;
  };

  // Customers
  const addCustomer = (c: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>): boolean => {
    // E976 (E28/E29): اسم فارغ كان بيتحفظ من المتجر (الواجهة بس اللي بتمنع)،
    // وعميل مكرر بنفس الاسم بيعدّي صامت فيتقسم حسابه على سجلين.
    const customerName = normalizeEntityName((c as any).name);
    if (!customerName) { appAlert('اسم العميل مطلوب — مفيش حفظ لعميل بلا اسم.'); return false; }
    const dupCustomer: any = findDuplicateName(dataRef.current.customers, customerName);
    if (dupCustomer && !appConfirm(duplicateNameWarning('عميل', customerName,
      [dupCustomer.phone ? `هاتف ${dupCustomer.phone}` : '', dupCustomer.region || ''].filter(Boolean).join(' · ')))) return false;
    c = { ...c, name: customerName };
    const now = new Date().toISOString();
    // AGP-105 (P-053 / A-07): الرصيد الافتتاحي كان بلا خانات ولا سقف — افتتاحي
    // ١٠٠٫٠٠٥ بيعمل كشف بكسور قرش للأبد. نفس بوابة الفلوس بتاعة الفواتير.
    if (c.openingBalance != null) {
      const ob = Number(c.openingBalance);
      if (!Number.isFinite(ob)) { appAlert('الرصيد الافتتاحي لازم يكون رقمًا.'); return false; }
      if (hasTooManyDecimals(ob)) { appAlert('الرصيد الافتتاحي بخانتين عشريتين بس (زي ١٠٠٫٥٠).'); return false; }
      if (moneyOverLimit(ob)) { appAlert(moneyLimitMessage('الرصيد الافتتاحي', ob)); return false; }
    }
    // B5/U-055: تاريخ افتتاحي بالسلاش كان بيقع صامتًا لتاريخ النهارده
    const openingDate = normalizeDateStr((c as any).openingBalanceDate) || localDateString();
    if (!requireDate(openingDate, 'تاريخ الرصيد الافتتاحي')) return false;
    // A-18: active بيتحسب من status في مكان واحد — مفيش حقلين يتناقضوا
    const customer: Customer = {
      ...c,
      openingBalance: c.openingBalance ?? 0,
      openingBalanceDate: openingDate,
      ...(c.status ? { active: c.status !== 'inactive' } : {}),
      id: generateId(), createdAt: now, updatedAt: now
    };
    const newData = { ...data, customers: [...dataRef.current.customers, customer] };
    // U-020: فشل الحفظ كان بيعلن نجاح وبيكتب تدقيق إنشاء
    if (!persist(newData)) return false;
    const obVal = Number(customer.openingBalance) || 0;
    auditChecked('create', 'customer', customer.id,
      obVal !== 0 ? `${customer.name}: رصيد افتتاحي ${obVal} بتاريخ ${openingDate}` : customer.name,
      obVal !== 0 ? { amount: Math.abs(obVal), party: customer.name, direction: obVal > 0 ? 'in' : 'out', effectDate: openingDate } : undefined);
    return true;
  };

  /**
   * AGP-059 (r52): الاسم على المستند نسخة من الحقيقة اللي في سجل العميل/المندوب/
   * الصنف — إعادة التسمية لازم تنعكس على كل المستندات، وإلا الفاتورة والكشف
   * والتقرير بيطبعوا اسم مش موجود في القايمة. المرجع هو المعرّف مش الاسم.
   * (الورق المطبوع قبل التغيير مش بيتغيّر — ده طبيعي.)
   */
  // B5/U-036/U-101: الموقوف تعريفه واحد في المتجر كله — status مرجع العميل
  // (active مرآته)، وactive === false للمندوب/الصنف. غياب الحقل = نشط (قديم).
  const isInactiveCustomer = (c: any) => !!c && (c.status ? c.status !== 'active' : c.active === false);
  const isInactiveRow = (r: any) => !!r && r.active === false;
  const normPartyName = (v: any) => String(v || '').trim().replace(/\s+/g, ' ');

  const renameInDocs = (kind: 'customer' | 'representative' | 'product', id: string, name: string, base: any, oldName = '') => {
    const nm = String(name || '').trim();
    if (!nm || !id) return {};
    const patch: any = {};
    const old = normPartyName(oldName);
    // B5/U-031/U-072: السجل اليتيم (معرّفه لطرف محذوف/فاضي) مطابقته بالاسم
    // الحالي فقط، فإعادة التسمية كانت بتكسرها ويخرج من الرصيد/الكشف بصمت.
    // اليتيم اللي اسمه = الاسم القديم يلحق الجديد؛ وسجل طرف تاني موجود
    // مايتلمسش حتى لو اسمه مطابق.
    const orphanByName = (recId: any, recName: any, liveIds: Set<string>) =>
      !!old && (!recId || !liveIds.has(recId)) && normPartyName(recName) === old;
    if (kind === 'customer') {
      const live = new Set<string>((base.customers || []).map((c: any) => c.id));
      const fix = (rows: any[]) => (rows || []).map((r: any) =>
        (r.customerId === id || orphanByName(r.customerId, r.customerName, live)) ? { ...r, customerName: nm } : r);
      patch.invoices = fix(base.invoices);
      patch.returns = fix(base.returns);
      patch.collections = fix(base.collections);
      patch.customerSettlements = fix(base.customerSettlements);
    } else if (kind === 'representative') {
      const live = new Set<string>((base.representatives || []).map((c: any) => c.id));
      const fix = (rows: any[]) => (rows || []).map((r: any) =>
        (r.representativeId === id || orphanByName(r.representativeId, r.representativeName, live)) ? { ...r, representativeName: nm } : r);
      patch.stockReceipts = fix(base.stockReceipts);
      patch.representativeReturns = fix(base.representativeReturns);
      patch.payments = fix(base.payments);
      // سطور أول المدة وتسوياتها: اسم المندوب قد يكون نصًا فقط بلا معرّف
      const fixLine = (l: any) => (l && (l.representativeId === id || orphanByName(l.representativeId, l.representativeName, live)))
        ? { ...l, representativeName: nm } : l;
      patch.openingStockDocs = (base.openingStockDocs || []).map((d: any) => ({
        ...d,
        lines: (d.lines || []).map(fixLine),
        adjustments: (d.adjustments || []).map((a: any) => ({ ...a, lines: (a.lines || []).map(fixLine) }))
      }));
    } else {
      const live = new Set<string>((base.products || []).map((c: any) => c.id));
      const fixItem = (it: any) => (it && (it.productId === id || orphanByName(it.productId, it.productName, live)))
        ? { ...it, productName: nm } : it;
      const fixItems = (rows: any[]) => (rows || []).map((r: any) =>
        Array.isArray(r?.items) ? { ...r, items: r.items.map(fixItem) } : r);
      patch.invoices = fixItems(base.invoices);
      patch.stockReceipts = fixItems(base.stockReceipts);
      patch.returns = fixItems(base.returns);
      patch.representativeReturns = fixItems(base.representativeReturns);
      patch.openingStockDocs = (base.openingStockDocs || []).map((d: any) => ({
        ...d,
        lines: (d.lines || []).map(fixItem),
        stocktake: (d.stocktake || []).map(fixItem),
        adjustments: (d.adjustments || []).map((a: any) => ({
          ...a, lines: (a.lines || []).map(fixItem), stocktake: (a.stocktake || []).map(fixItem)
        }))
      }));
      patch.stockMovements = (base.stockMovements || []).map((m: any) =>
        (m.productId === id || orphanByName(m.productId, m.productName, live)) ? { ...m, productName: nm } : m);
    }
    return patch;
  };

  const updateCustomer = (id: string, updates: Partial<Customer>): boolean => {
    const before = (dataRef.current.customers || []).find(c => c.id === id);
    // E976: نفس بوابة الإضافة من باب التعديل — اسم فارغ مرفوض، وإعادة تسمية
    // لاسم عميل تاني بتسأل. تعديل سجل مكرر قديم بلا تغيير اسمه ما بيسألش.
    if ((updates as any).name !== undefined) {
      const nextName = normalizeEntityName((updates as any).name);
      if (!nextName) { appAlert('اسم العميل مطلوب — مفيش حفظ لعميل بلا اسم.'); return false; }
      if (entityNameKey(nextName) !== entityNameKey(before?.name)) {
        const dup: any = findDuplicateName(dataRef.current.customers, nextName, id);
        if (dup && !appConfirm(duplicateNameWarning('عميل', nextName,
          [dup.phone ? `هاتف ${dup.phone}` : '', dup.region || ''].filter(Boolean).join(' · ')))) return false;
      }
    }
    // AGP-011 (r52): الرصيد الافتتاحي حركة فلوس — كان بيتغيّر في أي وقت بصامت
    // (١٠٠ ⇒ ٥٠٠ خلى الرصيد ٢٠٠ ⇒ ٦٠٠ بلا كلمة). بقى بيسأل ويسمّي الرقمين.
    if (before && (updates as any).openingBalance !== undefined && (updates as any).openingBalance !== null) {
      // AGP-105 (P-053): التعديل كان بيسأل بس وما بيفحصش الخانات ولا السقف —
      // ١٠٠٫٠٠٥ كان بيتقبل بعد تأكيد. الفحص قبل السؤال.
      const obNext = Number((updates as any).openingBalance);
      if (!Number.isFinite(obNext)) { appAlert('الرصيد الافتتاحي لازم يكون رقمًا.'); return false; }
      if (hasTooManyDecimals(obNext)) { appAlert('الرصيد الافتتاحي بخانتين عشريتين بس (زي ١٠٠٫٥٠).'); return false; }
      if (moneyOverLimit(obNext)) { appAlert(moneyLimitMessage('الرصيد الافتتاحي', obNext)); return false; }
      const prevOpening = Number((before as any).openingBalance) || 0;
      const nextOpening = Number((updates as any).openingBalance) || 0;
      if (Math.abs(nextOpening - prevOpening) >= 0.005) {
        // U-057: بعد أول مستند (فاتورة/تحصيل/مرتجع) الافتتاحي مقفول —
        // تغييره بعدها بيقلب كشوف وفترات اتقفلت. التصحيح بتحصيل/تسوية
        // صريحة بتاريخها، مش بإعادة كتابة بداية الحساب.
        const docCount = (dataRef.current.invoices || []).filter((i: any) => i.customerId === id).length
          + (dataRef.current.collections || []).filter((c2: any) => c2.customerId === id).length
          + (dataRef.current.returns || []).filter((r: any) => r.customerId === id).length
          + (dataRef.current.customerSettlements || []).filter((x: any) => x.customerId === id).length;
        if (docCount > 0) {
          appAlert(`الرصيد الافتتاحي للعميل «${before.name}» مقفول: عليه ${docCount} مستند مسجل بالفعل. تغييره دلوقتي بيقلب الكشف والفترات اللي فاتت. لو فيه تصحيح، سجّله تحصيلًا أو دفعة مقدمة بتاريخ النهارده عشان يبان في الكشف.`);
          return false;
        }
        const ok = appConfirm(
          `تغيير الرصيد الافتتاحي للعميل «${before.name}» من ${prevOpening} إلى ${nextOpening} (الفرق ${roundMoney(nextOpening - prevOpening)}).\n\n`
          + 'الموجب مديونية على العميل والسالب رصيد دائن له. تغييره بيغيّر رصيده وكل تقرير فيه، وبعد أول مستند بيبقى مقفول. متأكد؟'
        );
        if (!ok) return false;
      }
    }
    if (before && (updates as any).openingBalanceDate
      && String((updates as any).openingBalanceDate).slice(0, 10) !== String((before as any).openingBalanceDate || '').slice(0, 10)) {
      const nextDate = String((updates as any).openingBalanceDate).slice(0, 10);
      if (!requireDate(nextDate, 'تاريخ الرصيد الافتتاحي', { unchangedFrom: (before as any).openingBalanceDate })) return false;
      const docCount = (dataRef.current.invoices || []).filter((i: any) => i.customerId === id).length
        + (dataRef.current.collections || []).filter((c2: any) => c2.customerId === id).length
        + (dataRef.current.returns || []).filter((r: any) => r.customerId === id).length
          + (dataRef.current.customerSettlements || []).filter((x: any) => x.customerId === id).length;
      if (docCount > 0) {
        appAlert(`تاريخ الرصيد الافتتاحي للعميل «${before.name}» مقفول: عليه ${docCount} مستند مسجل بالفعل.`);
        return false;
      }
    }
    // A-18: نفس قاعدة الإضافة — status هو المرجع وactive بيتحسب منه
    const synced = {
      ...((updates as any).status
        ? { ...updates, active: (updates as any).status !== 'inactive' }
        : updates),
      ...((updates as any).name !== undefined ? { name: String((updates as any).name || '').trim() } : {})
    };
    const renamedTo = String((synced as any).name || '').trim();
    const docPatch = before && renamedTo && renamedTo !== String(before.name || '')
      ? renameInDocs('customer', id, renamedTo, dataRef.current, before.name)
      : {};
    const newData = {
      ...data,
      ...docPatch,
      customers: dataRef.current.customers.map(c => c.id === id ? { ...c, ...synced, updatedAt: new Date().toISOString() } : c)
    };
    // U-020: فشل الحفظ مايتكتبش تدقيق نجاح
    if (!persist(newData)) return false;
    // U-057: تدقيق الافتتاحي بالفرق واتجاهه وقبل/بعد وتاريخ الافتتاحي —
    // كان amount = القيمة الجديدة وdirection=in دائمًا فمطابقة الفلوس غلط.
    let meta: any = undefined;
    let details = updates.name || before?.name || id;
    const nextOpening = (updates as any).openingBalance;
    if (before && nextOpening !== undefined && nextOpening !== null) {
      const prevOpening = Number((before as any).openingBalance) || 0;
      const nextVal = Number(nextOpening) || 0;
      const diff = roundMoney(nextVal - prevOpening);
      if (Math.abs(diff) >= 0.005) {
        const effectDate = isValidDateString(String((updates as any).openingBalanceDate || (before as any).openingBalanceDate || ''))
          ? String((updates as any).openingBalanceDate || (before as any).openingBalanceDate).slice(0, 10)
          : localDateString();
        meta = { amount: Math.abs(diff), party: updates.name || before.name || id, direction: diff > 0 ? 'in' : 'out', effectDate };
        details = `${before.name}: رصيد افتتاحي ${prevOpening} ← ${nextVal} (فرق ${diff})`;
      }
    }
    auditChecked('update', 'customer', id, details, meta);
    return true;
  };

  // E106: حذف عميل عليه رصيد كان بيمسح الفلوس من البرنامج: الفاتورة تفضل في
  // القائمة، وكشف الحساب يقول «العميل مش موجود»، والرصيد يختفي من كل مكان.
  // نفس قاعدة الصنف: اللي عليه فلوس أو مستندات مايتحذفش، والبديل إيقافه.
  const customerUsage = (id: string) => {
    const customer = dataRef.current.customers.find(c => c.id === id);
    const balance = customerBalance(id, data);
    const invoices = (dataRef.current.invoices || []).filter((i: any) => i.customerId === id).length;
    const collections = (dataRef.current.collections || []).filter((c: any) => c.customerId === id).length;
    // المرتجع الملغي مابيمنعش حذف عميل — الصف موجود للسجل بس، وحساباته متشالة
    const returns = activeReturns(dataRef.current.returns as any).filter((r: any) => r.customerId === id).length;
    // AGP-090 (P-038): بس الصف الملغي بيفضل **يتيمًا** بعد الحذف، والتصدير
    // بيرفض الملف اللي فيه روابط يتيمة ⇒ العميل مايتحذفش وهو ساحب سجل ملغي.
    const cancelledReturnRows = (dataRef.current.returns || []).filter((r: any) => r.cancelledAt && r.customerId === id);
    const cancelledReturns = cancelledReturnRows.length;
    const settlements = (dataRef.current.customerSettlements || []).filter((x: any) => x.customerId === id).length;
    return { name: customer?.name || '', balance, invoices, collections, returns, cancelledReturns, cancelledReturnRows, settlements };
  };

  const deleteCustomer = (id: string): boolean => {
    const u = customerUsage(id);
    const blockers: string[] = [];
    if (Math.abs(u.balance) >= 0.01) blockers.push(`عليه رصيد ${u.balance.toFixed(2)}`);
    if (u.invoices) blockers.push(`ظاهر في ${u.invoices} فاتورة`);
    if (u.collections) blockers.push(`له ${u.collections} تحصيل`);
    if (u.returns) blockers.push(`له ${u.returns} مرتجع`);
    if ((u as any).settlements) blockers.push(`له ${(u as any).settlements} تسوية عميل`);
    if ((u as any).cancelledReturns) {
      // قرار المشرف: المنع يفضل، بشرط إن الرسالة تسمّي المستند المانع وتدّي خطوة.
      const names = (u as any).cancelledReturnRows
        .slice(0, 3)
        .map((r: any) => `مرتجع ${r.date} (${String(r.id).slice(0, 8)})`)
        .join(' · ');
      blockers.push(`عليه ${(u as any).cancelledReturns} مرتجع ملغي: ${names}`);
    }
    if (blockers.length) {
      appAlert(
        `مش ممكن حذف العميل «${u.name}»:\n` + blockers.map(b => '• ' + b).join('\n') +
        '\n\nحذفه بيمسح الرصيد والمستندات من البرنامج ويخلّي فواتيره بلا صاحب.\n' +
        ((u as any).cancelledReturns
          // أمانة: مفيش شاشة بتحذف مرتجعًا ملغيًا، فالوعد بحذفه الأول يبقى فخ.
          ? 'الخطوة: الغِ الحذف، أو أوقف العميل — مايظهرش في فواتير جديدة وحسابه وتاريخه يفضلوا.\n'
            + 'ملحوظة: الحذف النهائي مش متاح لعميل عنده سجل مرتجع ملغي (المستند بيفضل للسجل).'
          : 'الخطوة: الغِ الحذف وخلّي العميل في البرنامج، أو أوقف العميل — مايظهرش في فواتير جديدة وحسابه وتاريخه يفضلوا.')
      );
      return false;
    }
    if (!appConfirm(`⚠️ حذف العميل «${u.name}»\n\nمفيش عليه رصيد ولا مستندات.\nهل أنت متأكد؟`)) return false;
    // PH-36: حذف آخر عميل كان بيترفض في الحفظ (حالة فارغة فوق بيانات) والشاشة
    // بتقول اتحذف ⇒ يرجع بعد إعادة التشغيل. الحذف عملية مقصودة: allowEmpty.
    const savedDelete = persist({ ...data, customers: dataRef.current.customers.filter(c => c.id !== id) }, { allowEmpty: true });
    if (!savedDelete) {
      appAlert('العميل ما اتحذفش من الجهاز (تعذّر الحفظ). لسه موجود — جرّب تاني.');
      return false;
    }
    addAudit('delete', 'customer', id, u.name);
    return true;
  };

  /** إيقاف عميل: مايظهرش في فواتير جديدة، وحسابه يفضل */
  const setCustomerActive = (id: string, active: boolean) => {
    const curCust: any = dataRef.current.customers.find(c => c.id === id);
    if (curCust && (curCust.status ? curCust.status === 'active' : curCust.active !== false) === active) return true;
    // الحقلين بيتحركوا مع بعض: active (E106) و status (الحقل القديم) — عشان
    // مفيش مكان في البرنامج يشوف حالة ويشوف التانية عكسها.
    const savedActive = persist({ ...data, customers: dataRef.current.customers.map(c => c.id === id ? { ...c, active, status: active ? 'active' : 'inactive' } as any : c) });
    if (!savedActive) return false;
    addAudit(active ? 'activate' : 'deactivate', 'customer', id, dataRef.current.customers.find(c => c.id === id)?.name || id);
    return true;
  };

  // Representatives
  const validateRepOpening = (balance: any, date: any): string | null => {
    if (balance !== undefined && balance !== null && balance !== '') {
      const n = Number(balance);
      if (!Number.isFinite(n)) return 'الرصيد الافتتاحي للمندوب لازم يكون رقمًا.';
      if (hasTooManyDecimals(n)) return 'الرصيد الافتتاحي للمندوب بخانتين عشريتين بس.';
      if (moneyOverLimit(n)) return moneyLimitMessage('الرصيد الافتتاحي للمندوب', n);
    }
    if (date !== undefined && date !== null && date !== '' && !normalizeDateStr(String(date))) {
      return 'تاريخ الرصيد الافتتاحي للمندوب مش صالح.';
    }
    return null;
  };
  const addRepresentative = (r: Omit<Representative, 'id' | 'createdAt' | 'updatedAt'>): boolean => {
    // E976 (E32): مندوب بلا اسم كان بيتحفظ من المتجر؛ والمكرر بيسأل زي العميل.
    const repName = normalizeEntityName((r as any).name);
    if (!repName) { appAlert('اسم المندوب مطلوب — مفيش حفظ لمندوب بلا اسم.'); return false; }
    const dupRep: any = findDuplicateName(dataRef.current.representatives, repName);
    if (dupRep && !appConfirm(duplicateNameWarning('مندوب', repName,
      [dupRep.phone ? `هاتف ${dupRep.phone}` : '', dupRep.company || ''].filter(Boolean).join(' · ')))) return false;
    const obErr = validateRepOpening((r as any).openingBalance, (r as any).openingBalanceDate);
    if (obErr) { appAlert(obErr); return false; }
    const now = new Date().toISOString();
    const rep: Representative = { ...r, name: repName, id: generateId(), createdAt: now, updatedAt: now };
    if (!persist({ ...data, representatives: [...dataRef.current.representatives, rep] })) return false;
    addAudit('create', 'representative', rep.id, rep.name);
    return true;
  };

  const updateRepresentative = (id: string, updates: Partial<Representative>): boolean => {
    const before = (dataRef.current.representatives || []).find(r => r.id === id);
    const renamedTo = normalizeEntityName((updates as any).name);
    // E976: اسم فارغ مرفوض من باب التعديل كمان، والتسمية لاسم مندوب تاني بتسأل.
    if ((updates as any).name !== undefined) {
      if (!renamedTo) { appAlert('اسم المندوب مطلوب — مفيش حفظ لمندوب بلا اسم.'); return false; }
      if (entityNameKey(renamedTo) !== entityNameKey(before?.name)) {
        const dup: any = findDuplicateName(dataRef.current.representatives, renamedTo, id);
        if (dup && !appConfirm(duplicateNameWarning('مندوب', renamedTo,
          [dup.phone ? `هاتف ${dup.phone}` : '', dup.company || ''].filter(Boolean).join(' · ')))) return false;
      }
    }
    if ((updates as any).name !== undefined) updates = { ...updates, name: renamedTo };
    if ((updates as any).openingBalance !== undefined || (updates as any).openingBalanceDate !== undefined) {
      const obErr = validateRepOpening(
        (updates as any).openingBalance !== undefined ? (updates as any).openingBalance : (before as any)?.openingBalance,
        (updates as any).openingBalanceDate !== undefined ? (updates as any).openingBalanceDate : (before as any)?.openingBalanceDate);
      if (obErr) { appAlert(obErr); return false; }
    }
    const isRename = !!(before && renamedTo && renamedTo !== String(before.name || ''));
    const docPatch = isRename ? renameInDocs('representative', id, renamedTo, dataRef.current, before!.name) : {};
    // AGP-122 (P-071 / U-072): مطابقة السجلات اليتيمة (اللي `representativeId`
    // بتاعها لمندوب اتحذف) بتعتمد على **الاسم**. إعادة تسمية المندوب كانت بتكسر
    // المطابقة ⇒ الرصيد والكشف يسيبوا السجل اليتيم، وسقف المرتجع يرفضه.
    // القاعدة: الاسم القديم على السجل اليتيم بيتحدّث مع المندوب.
    const orphanPatch: any = {};
    if (isRename) {
      const oldName = String(before!.name || '').trim().replace(/\s+/g, ' ');
      const norm = (v: any) => String(v || '').trim().replace(/\s+/g, ' ');
      const repIds = new Set((dataRef.current.representatives || []).map((r: any) => r.id));
      const isOrphan = (rec: any) => {
        const rid = rec && rec.representativeId;
        return !!rid && !repIds.has(rid);
      };
      // سجل المندوب نفسه (معرّفه = المندوب اللي بيتغيّر) بيتحدّث دايمًا — قرار
      // المالك في AGP-059/e382: الاسم على المستند يتبع السجل الحالي. السجل
      // اليتيم بيتحدّث بالاسم. وسجل مندوب **تاني** لسه موجود مايتلمسش حتى لو
      // اسمه القديم مطابق.
      const mine = (rec: any) => !!(rec && rec.representativeId === id);
      const renameList = (list: any[] | undefined) => (list || []).map((rec: any) =>
        (mine(rec) || (isOrphan(rec) && norm(rec.representativeName) === oldName))
          ? { ...rec, representativeName: renamedTo }
          : rec);
      orphanPatch.stockReceipts = renameList(docPatch.stockReceipts || dataRef.current.stockReceipts);
      orphanPatch.representativeReturns = renameList(docPatch.representativeReturns || dataRef.current.representativeReturns);
      orphanPatch.payments = renameList(docPatch.payments || dataRef.current.payments);
      orphanPatch.openingStockDocs = ((docPatch.openingStockDocs || (dataRef.current as any).openingStockDocs) || []).map((d: any) => ({
        ...d,
        lines: (d.lines || []).map((it: any) =>
          (it && it.representativeId && (it.representativeId === id
            || (!repIds.has(it.representativeId) && norm(it.representativeName) === oldName)))
            ? { ...it, representativeName: renamedTo } : it),
        adjustments: (d.adjustments || []).map((a: any) => ({
          ...a,
          lines: (a.lines || []).map((it: any) =>
            (it && it.representativeId && (it.representativeId === id
              || (!repIds.has(it.representativeId) && norm(it.representativeName) === oldName)))
              ? { ...it, representativeName: renamedTo } : it)
        }))
      }));
    }
    const savedRepUpdate = persist({
      ...data,
      ...docPatch,
      ...orphanPatch,
      representatives: dataRef.current.representatives.map(r => r.id === id ? { ...r, ...updates, updatedAt: new Date().toISOString() } : r)
    });
    if (!savedRepUpdate) return false;
    if (isRename) {
      addAudit('update', 'representative', id,
        `إعادة تسمية مندوب: «${before!.name}» ← «${renamedTo}» — وتحديث اسم السجلات اليتيمة المطابقة`);
    }
    const obBefore = Number((before as any)?.openingBalance) || 0;
    const obAfter = (updates as any).openingBalance !== undefined ? Number((updates as any).openingBalance) || 0 : obBefore;
    if (Math.abs(obAfter - obBefore) > 0.0001) {
      addAudit('update', 'representative', id,
        `تعديل رصيد افتتاحي مندوب «${before?.name || id}»: ${obBefore} ← ${obAfter}`);
    }
    return true;
  };

  // E107: نفس القاعدة للمندوب — حذفه كان بيسيب استلاماته ودفعاته بلا صاحب
  // ورصيده يختفي.
  const deleteRepresentative = (id: string): boolean => {
    const rep = dataRef.current.representatives.find(r => r.id === id);
    const receipts = (dataRef.current.stockReceipts || []).filter((s2: any) => s2.representativeId === id).length;
    const payments = (dataRef.current.payments || []).filter((p: any) => p.representativeId === id).length;
    const repReturns = (dataRef.current.representativeReturns || []).filter((r: any) => r.representativeId === id).length;
    // AGP-090 (P-038 / U-041): حذف المندوب كان بيفحص مستنداته هو بس، ومش بيفحص
    // عملاء مربوطين بيه (`customers.representativeId`) ولا سطور أول المدة —
    // فبيبقى فيه يتامى بيشاوروا على مندوب مش موجود.
    const linkedCustomerRows = (dataRef.current.customers || []).filter((c: any) => c.representativeId === id);
    const linkedCustomers = linkedCustomerRows.length;
    const openingDocRows = ((dataRef.current as any).openingStockDocs || []).filter((d: any) =>
      (d.lines || []).some((it: any) => it.representativeId === id)
      || (d.adjustments || []).some((a: any) => (a.lines || []).some((it: any) => it.representativeId === id))
    );
    const openingLines = openingDocRows.length;
    const blockers: string[] = [];
    if (receipts) blockers.push(`له ${receipts} استلام`);
    if (payments) blockers.push(`له ${payments} دفعة`);
    if (repReturns) blockers.push(`له ${repReturns} مرتجع`);
    if (linkedCustomers) {
      blockers.push(`مربوط بيه ${linkedCustomers} عميل: ${linkedCustomerRows.slice(0, 3).map((c: any) => c.name).join(' · ')}`);
    }
    if (openingLines) {
      blockers.push(`مذكور في ${openingLines} مستند أول مدة: ${openingDocRows.slice(0, 3).map((d: any) => `${d.number || d.id} (${d.date})`).join(' · ')}`);
    }
    // رصيد افتتاحي وحده فلوس حقيقية في رصيده — حذفه كان بيمسحها بصمت
    const repOpening = Number((rep as any)?.openingBalance) || 0;
    if (Math.abs(repOpening) >= 0.005) {
      blockers.push(`له رصيد افتتاحي ${repOpening} — صفّره من تعديل المندوب الأول لو غلط`);
    }
    if (blockers.length) {
      appAlert(
        `مش ممكن حذف المندوب «${rep?.name || ''}»:\n` + blockers.map(b => '• ' + b).join('\n') +
        '\n\nحذفه بيسيب مستنداته بلا صاحب ورصيده يختفي من البرنامج.\n' +
        'الخطوة: الغِ الحذف، أو أوقف المندوب — مايظهرش في استلامات جديدة وحسابه يفضل زي ما هو.\n' +
        'ولو المانع «عميل مربوط»: افتح شاشة العملاء وغيّر مندوب العميل، وبعدها احذف.'
      );
      return false;
    }
    if (!appConfirm(`⚠️ حذف المندوب «${rep?.name || ''}»\n\nمفيش عليه مستندات.\nهل أنت متأكد؟`)) return false;
    // PH-36: نتيجة الحفظ كانت بتتجاهل هنا كمان — «اتحذف» والراجل يرجع بعد
    // إعادة التشغيل. allowEmpty لأن حذف آخر مندوب عملية مقصودة.
    const savedRep = persist({ ...data, representatives: dataRef.current.representatives.filter(r => r.id !== id) }, { allowEmpty: true });
    if (!savedRep) {
      appAlert('المندوب ما اتحذفش من الجهاز (تعذّر الحفظ). لسه موجود — جرّب تاني.');
      return false;
    }
    addAudit('delete', 'representative', id, rep?.name || '');
    return true;
  };

  /** إيقاف مندوب */
  const setRepresentativeActive = (id: string, active: boolean) => {
    const curRep: any = dataRef.current.representatives.find(r => r.id === id);
    if (curRep && (curRep.active !== false) === active) return true;
    return persist({ ...data, representatives: dataRef.current.representatives.map(r => r.id === id ? { ...r, active } : r) });
  };

  // Products
  const addProduct = (p: Omit<Product, 'id' | 'createdAt' | 'updatedAt' | 'currentStock'>): boolean => {
    // E976 (E30/E31): سعر بيع/شراء سالب وصنف مكرر بنفس الاسم كانوا بيتحفظوا
    // من المتجر صامت. السالب/الفارغ رفض، والمكرر تأكيد بيسمّي الموجود.
    const productName = normalizeEntityName((p as any).name);
    if (!productName) { appAlert('اسم الصنف مطلوب — مفيش حفظ لصنف بلا اسم.'); return false; }
    const priceError = productNumbersError(p as any);
    if (priceError) { appAlert(priceError); return false; }
    const dupProduct: any = findDuplicateName(dataRef.current.products, productName);
    if (dupProduct && !appConfirm(duplicateNameWarning('صنف', productName,
      [dupProduct.company || '', dupProduct.activeIngredient || ''].filter(Boolean).join(' · ')))) return false;
    const now = new Date().toISOString();
    const product: Product = { ...p, name: productName, id: generateId(), currentStock: 0, createdAt: now, updatedAt: now };
    if (!persist({ ...data, products: [...dataRef.current.products, product] })) return false;
    addAudit('create', 'product', product.id, product.name);
    return true;
  };

  const updateProduct = (id: string, updates: Partial<Product>): boolean => {
    const before = dataRef.current.products.find(p => p.id === id);
    // E976: نفس بوابة الإضافة من باب التعديل. قيمة قديمة شاذة ما اتغيّرتش
    // (سعر شراء سالب من بيانات قديمة، ومفيش خانة له في الشاشة) ما تقفلش
    // تعديل باقي الحقول — المرفوض هو تغييرها لقيمة سالبة/غير رقمية.
    if ((updates as any).name !== undefined) {
      const nextName = normalizeEntityName((updates as any).name);
      if (!nextName) { appAlert('اسم الصنف مطلوب — مفيش حفظ لصنف بلا اسم.'); return false; }
      if (entityNameKey(nextName) !== entityNameKey(before?.name)) {
        const dup: any = findDuplicateName(dataRef.current.products, nextName, id);
        if (dup && !appConfirm(duplicateNameWarning('صنف', nextName,
          [dup.company || '', dup.activeIngredient || ''].filter(Boolean).join(' · ')))) return false;
      }
    }
    const priceError = productNumbersError(updates as any, before as any);
    if (priceError) { appAlert(priceError); return false; }
    // تسوية الجرد من شاشة الأصناف كانت بتغيّر الرصيد وتسيب الطبقات زي ما هي:
    // صنف مخزونه ٥ وطبقاته ٥×١٠ اتسوّى لصفر، فالمخزون بقى صفر والقيمة فضلت ٥٠
    // (بضاعة وهمية). دلوقتي الطبقات بتتظبط مع الرصيد الجديد: النقص بيتخصم FIFO،
    // والزيادة بتتضاف بطبقة بسعر الشراء (أو طبقة تكلفتها غير معروفة لو السعر مش
    // مسجَّل — ما بنخترعش رقم).
    // R13: نسخة **عميقة** — consumeLayers بتنقص الطبقة في نفس الكائن، فالنسخة
    // السطحية بتخلي اللقطة/الرجوع ياكل الطبقة (مخزون 10 وطبقات 8 وقيمة 480 بدل 600)
    let layers: InventoryLayer[] = (dataRef.current.inventoryLayers || []).map(l => ({ ...l }));
    let stockAdjusted = false;
    if (updates.currentStock != null && before && Number.isFinite(Number(updates.currentStock))) {
      const target = Number(updates.currentStock);
      const current = Number(before.currentStock) || 0;
      const diff = target - current;
      if (Math.abs(diff) > 0.00001) {
        stockAdjusted = true;
        if (diff < 0) {
          // تسوية لتحت: المجهولة الأول (المراجع) — البيع بيفضل FIFO
          consumeLayers(layers, id, Math.abs(diff), { preferUnknown: true });
          layers = layers.filter(l => l.quantity > 0.00001);
        } else {
          // R31: زيادة يدوية بلا تكلفة مسجَّلة ⇒ طبقة **غير معروفة** (صفر)،
          // مش سعر الشاشة. (نفس قاعدة C-02/C-08: مفيش تخمين من سعر.)
          const unitCost = 0;
          layers.push({
            id: generateId(),
            productId: id,
            quantity: diff,
            unitCost,
            costUnknown: true,
            date: localDateString(),
            receiptId: 'stock-adjust'
          });
        }
        // C-12 (R38): التسوية من رصيد **سالب** لرصيد موجب كانت بتضيف الطبقات
        // بقدر الفرق كله. من −٥ لـ٣ الفرق ٨، فالطبقات تبقى ٨ والرصيد ٣ ⇒ ٥
        // وحدات وهمية في التقييم وفي أي بيع بعدها. الطبقات تتظبط على الرصيد
        // النهائي (نفس trimPhantomLayers اللي الاستلام والجرد بيستخدموها).
        const trimmedAdjust = trimPhantomLayers(layers, id, Math.max(0, target), dataRef.current);
        if (trimmedAdjust.qty > 0.00001 && !confirmTrimUnknown([trimNote(before.name, trimmedAdjust)])) return false;
        layers = layers.filter(l => l.quantity > 0.00001);
      }
    }
    // R10: تسوية الرصيد كانت بتغيّر المخزون والطبقات وتكتب سطر تدقيق، لكن **مفيش
    // حركة مخزون** ⇒ تقرير الحركة يطلع ناقص والرصيد مش مفسَّر. النوع `adjust`
    // موجود في الأنواع ومحدش كان بيكتبه.
    const movements = [...(dataRef.current.stockMovements || [])];
    if (stockAdjusted && before) {
      const delta = (Number(updates.currentStock) || 0) - (Number(before.currentStock) || 0);
      movements.push({
        id: generateId(),
        createdAt: new Date().toISOString(),
        productId: id,
        productName: before.name,
        type: 'adjust',
        direction: delta > 0 ? 'in' : 'out',
        quantity: Math.abs(delta),
        reference: 'adjust-' + id,
        date: localDateString(),
        notes: `تسوية مخزون من شاشة الأصناف: ${Number(before.currentStock) || 0} ← ${Number(updates.currentStock)}`
      });
    }
    // AGP-059: اسم الصنف على المستندات بيتبع السجل
    const prodRenamedTo = String((updates as any).name || '').trim();
    if ((updates as any).name !== undefined) updates = { ...updates, name: prodRenamedTo };
    const prodDocPatch = before && prodRenamedTo && prodRenamedTo !== String(before.name || '')
      ? renameInDocs('product', id, prodRenamedTo, dataRef.current, before.name)
      : {};
    const savedProductUpdate = persist({
      ...data,
      ...prodDocPatch,
      products: dataRef.current.products.map(p => p.id === id ? { ...p, ...updates, updatedAt: new Date().toISOString() } : p),
      inventoryLayers: layers,
      stockMovements: movements
    });
    if (!savedProductUpdate) return false;
    if (stockAdjusted) {
      addAudit('update', 'product', id,
        `تسوية رصيد: ${Number(before?.currentStock) || 0} ← ${Number(updates.currentStock)} (الطبقات اتظبطت)`);
    }
    return true;
  };

  // E105: حذف صنف كان بيتم بدوسة واحدة على أيقونة السلة، من غير أي تأكيد —
  // صنف عليه 40 علبة مخزون واستلام ومبيعات كان بيختفي، والمخزون يضيع معاه
  // والاستلام والفاتورة يفضلوا بيشاوروا عليه. دلوقتي: صنف ليه مخزون أو حركات
  // أو ظاهر في أي مستند **مايتحذفش**، والرسالة بتقول الأرقام والمستندات،
  // والبديل هو الإيقاف. الصنف النضيف بيتحذف بعد تأكيد.
  const productUsage = (id: string) => {
    const product = dataRef.current.products.find(p => p.id === id);
    const invoices = (dataRef.current.invoices || []).filter((i: any) => (i.items || []).some((it: any) => it.productId === id));
    const returns = activeReturns(dataRef.current.returns as any).filter((r: any) => (r.items || []).some((it: any) => it.productId === id));
    const receipts = (dataRef.current.stockReceipts || []).filter((s2: any) => (s2.items || []).some((it: any) => it.productId === id));
    const repReturns = (dataRef.current.representativeReturns || []).filter((r: any) => (r.items || []).some((it: any) => it.productId === id));
    const movements = (dataRef.current.stockMovements || []).filter((m: any) => m.productId === id);
    // AGP-090 (P-038 / U-041): حذف الصنف كان بيفحص المرتجعات **السارية** بس،
    // فطبقة تكلفة يتيمة أو مرتجع ملغي كانوا بيفضلوا يشاوروا على صنف مش موجود
    // (طبقة يتيمة = تقييم بضاعة وهمية، وتمرّ في الاستيراد).
    const orphanLayerRows = (dataRef.current.inventoryLayers || [])
      .filter((l: any) => l.productId === id && Number(l.quantity) > 0.00001);
    const orphanLayers = orphanLayerRows.length;
    const cancelledReturnRowsP = (dataRef.current.returns || [])
      .filter((r: any) => r.cancelledAt && (r.items || []).some((it: any) => it.productId === id));
    const cancelledReturns = cancelledReturnRowsP.length;
    // AGP-090 (r52): الصنف اللي ليه سطر في مستند أول مدة (أو جردها) كان بيتحذف
    // والرسالة تقول «مفيش عليه مخزون ولا حركات ولا مستندات» ⇒ سطر يتيم في
    // المستند. المستندات بتتفحص زي أي مستند تاني.
    const openingDocs = ((dataRef.current as any).openingStockDocs || []).filter((d: any) =>
      (d.lines || []).some((it: any) => it.productId === id)
      || (d.stocktake || []).some((it: any) => it.productId === id)
      || (d.adjustments || []).some((a: any) => (a.lines || []).some((it: any) => it.productId === id)
        || (a.stocktake || []).some((it: any) => it.productId === id))
    );
    return {
      stock: Number(product?.currentStock) || 0,
      invoices: invoices.length, returns: returns.length, receipts: receipts.length,
      repReturns: repReturns.length, movements: movements.length,
      openingDocs: openingDocs.length,
      orphanLayers,
      cancelledReturns,
      orphanLayerRows,
      cancelledReturnRowsP
    };
  };

  const deleteProduct = (id: string): boolean => {
    const product = dataRef.current.products.find(p => p.id === id);
    if (!product) return false;
    const u = productUsage(id);
    const blockers: string[] = [];
    if (u.stock !== 0) blockers.push(`عليه ${u.stock} في المخزون`);
    if (u.invoices) blockers.push(`ظاهر في ${u.invoices} فاتورة بيع`);
    if (u.returns) blockers.push(`ظاهر في ${u.returns} مرتجع`);
    if (u.receipts) blockers.push(`ظاهر في ${u.receipts} فاتورة شراء`);
    if (u.repReturns) blockers.push(`ظاهر في ${u.repReturns} مرتجع مندوب`);
    if (u.movements) blockers.push(`له ${u.movements} حركة مخزون`);
    if ((u as any).openingDocs) blockers.push(`مذكور في ${(u as any).openingDocs} مستند أول مدة`);
    // قرار المشرف: كل منع يسمّي المستند المانع ويدّي خطوة خروج.
    if ((u as any).orphanLayers) {
      const qty = ((u as any).orphanLayerRows || []).reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
      blockers.push(`عليه ${(u as any).orphanLayers} طبقة تكلفة بكمية ${Math.round(qty * 100) / 100} مش مطابقة للرصيد`);
    }
    if ((u as any).cancelledReturns) {
      const names = ((u as any).cancelledReturnRowsP || []).slice(0, 3)
        .map((r: any) => `مرتجع ${r.date} (${String(r.id).slice(0, 8)})`).join(' · ');
      blockers.push(`ظاهر في ${(u as any).cancelledReturns} مرتجع ملغي: ${names}`);
    }
    if (blockers.length) {
      appAlert(
        `مش ممكن حذف الصنف «${product.name}»:\n` +
        blockers.map(b => '• ' + b).join('\n') +
        '\n\nحذفه هيضيّع المخزون ويسيب مستندات بتشاور على صنف مش موجود.\n' +
        'الخطوة: الغِ الحذف، أو أوقف الصنف — مايظهرش في فواتير جديدة وتاريخه ومخزونه يفضلوا.\n' +
        'ولو المانع «طبقة تكلفة»: اعمل جرد للصنف من شاشة الأصناف — الطبقات بتتظبط على الرصيد الجديد.'
      );
      return false;
    }
    if (!appConfirm(`⚠️ حذف الصنف «${product.name}»\n\nمفيش عليه مخزون ولا حركات ولا مستندات.\nهل أنت متأكد؟`)) return false;
    // PH-36: نتيجة الحفظ كانت بتتجاهل — الشاشة تقول «اتحذف» والصنف يرجع بعد
    // إعادة التشغيل لو الحفظ فشل. allowEmpty لأن حذف آخر صنف عملية مقصودة.
    // E1040: طبقات صفرية الكمية ما كانتش مانعًا وفضلت يتيمة بعد الحذف
    // فكسرت استيراد التصدير الجاي — تتشال مع الصنف في نفس الحفظة
    // (قيمتها صفر، لا بضاعة ولا فلوس بتضيع).
    const savedProduct = persist({ ...data,
      products: dataRef.current.products.filter(p => p.id !== id),
      inventoryLayers: (dataRef.current.inventoryLayers || []).filter((l: any) =>
        !(l.productId === id && !(Number(l.quantity) > 0.00001)))
    }, { allowEmpty: true });
    if (!savedProduct) {
      appAlert('الصنف ما اتحذفش من الجهاز (تعذّر الحفظ). لسه موجود — جرّب تاني.');
      return false;
    }
    addAudit('delete', 'product', id, product.name);
    return true;
  };

  /** إيقاف صنف: يختفي من فواتير جديدة، وكل تاريخه يفضل */
  const setProductActive = (id: string, active: boolean) => {
    const curProd: any = dataRef.current.products.find(p => p.id === id);
    if (curProd && (curProd.active !== false) === active) return true;
    if (!persist({ ...data, products: dataRef.current.products.map(p => p.id === id ? { ...p, active } : p) })) return false;
    addAudit(active ? 'activate' : 'deactivate', 'product', id, dataRef.current.products.find(p => p.id === id)?.name || id);
    return true;
  };

  // Invoices - FIFO cost layers + منع المخزون السالب
  /**
   * R31 (A-06): بوابة التاريخ في **المتجر** مش في الشاشة.
   * العيب المقاس: الشاشة كانت بترفض التاريخ الفاسد، لكن أي مسار تاني (تحصيل،
   * مرتجع، نداء من المتجر، ملف مستورد) كان بيحفظ «2026-13-01» زي ما هو ويكسر
   * ترتيب القوائم والتقارير. الفحص هنا معنا معناه: كل شاشة جديدة بتاخد الحماية
   * من غير ما حد يفتكر، والتاريخ المحفوظ مطبَّع دايماً.
   */
  const requireDate = (raw: unknown, what: string, opts?: { unchangedFrom?: unknown }): string | null => {
    const normalized = normalizeDateStr(raw);
    if (!normalized) {
      appAlert(`التاريخ مش صالح${what ? ' في ' + what : ''}. اختار تاريخ صحيح قبل الحفظ.`);
      return null;
    }
    // B5/U-055: تعديل مستند قديم/مستقبلي بنفس تاريخه كان يعيد بوابة المدى
    // وتأكيد المستقبل كل مرة لأن الشاشة ترسل التاريخ دائمًا. نفس التاريخ
    // المطبّع = لا بوابة جديدة؛ تغييره فعلًا يمر بالبوابة كاملة.
    if (opts?.unchangedFrom !== undefined && normalizeDateStr(opts.unchangedFrom) === normalized) return normalized;
    // R38: مدى مقبول للتواريخ — ١٩٠٠ و٢١٠٠ كانوا بيتقبلوا ويتحفظوا
    if (!dateInRange(normalized)) {
      appAlert(dateRangeMessage(what || 'التاريخ', normalized));
      return null;
    }
    // C-16 (R38، قرار المالك): التاريخ المستقبلي **تحذير أحمر + «متابعة»**.
    // كان بيتحفظ بلا أي كلمة، والحركة بتسبق حركات النهارده في الترتيب والتقارير.
    if (normalized > localDateString()) {
      const okFuture = appConfirm(
        `⚠️ التاريخ في المستقبل\n\n«${what || 'التاريخ'}» بتاريخ ${normalized}، والنهارده ${localDateString()}.\n`
        + 'الحركة دي هتسبق حركات النهارده في ترتيب المخزون والتقارير، وممكن تخلي أرقام الفترة غلط.\n\nتحب تكمل؟'
      );
      if (!okFuture) return null;
    }
    return normalized;
  };

  /**
   * A-13: الرقم كان بيُعاد استخدامه لما تتحذف أعلى فاتورة في اليوم (التوليد = أعلى
   * رقم **موجود** + ١). الأرضية = أعلى رقم **صادر** من سطور التدقيق (سجل دائم،
   * بيفضل بعد الحذف وبيتحفظ في كل مسارات التخزين) + عدّاد الإعدادات لو موجود.
   */
  const invoiceNumberFloor = (invoiceDate: string): number => {
    const iso = String(invoiceDate || '').slice(0, 10);
    const dayKey = iso.slice(2).replace(/-/g, '');
    if (!dayKey) return 0;
    const counters = ((dataRef.current.settings as any)?.invoiceSeq || {}) as Record<string, number>;
    let max = Number(counters[dayKey]) || 0;
    // سطور التدقيق بتتكتب في الكاش (loadData) مش في dataRef، فبنقرا من الكاش
    const auditRows = (loadData()?.auditLogs || dataRef.current.auditLogs || []);
    for (const a of auditRows) {
      if ((a as any).entity !== 'invoice' || (a as any).action !== 'create') continue;
      // Band B/U-42: سطر تدقيق برقم بصيغة قديمة يدخل الأرضية زي الحالي
      const seq = invoiceSeqForDay(String((a as any).details || ''), iso);
      if (Number.isFinite(seq) && seq > max) max = seq;
    }
    return max;
  };

  const addInvoice = (inv: Omit<Invoice, 'id' | 'number' | 'createdAt' | 'updatedAt'>, paidAmount?: number, options?: { requestId?: string; paidDate?: string }): boolean => {
    // منع الحفظ المكرر لنفس النموذج (دوسة مزدوجة على زر الحفظ).
    // المفتاح لا يُستهلك إلا بعد نجاح كل الفحوص — رفضُ مبلغ أو مخزون لا يحرق
    // فرصة المحاولة الصحيحة التالية بنفس النموذج.
    // A-20 (المراجع): إعادة نفس الطلب كانت بترجع true بصمت ⇒ الموظف يشوف «تم»
    // مرتين وهو فاكر إن فيه فاتورتين، وفاتورة واحدة بس اتسجلت. دلوقتي بنقول له
    // صراحة إن الطلب ده اتسجل خلاص.
    // B5/U-086: المفتاح يُفحص ضد المحفوظ كمان — بعد إعادة تشغيل الذاكرة فاضية
    // لكن الفاتورة المحفوظة شايلة requestId، فالتكرار ما يعدّيش.
    if (options?.requestId && (usedInvoiceRequestIds.has(options.requestId)
      || (dataRef.current.invoices || []).some((i: any) => i.requestId === options.requestId))) {
      appAlert('الفاتورة دي اتسجلت بالفعل — الطلب ده اتنفّذ قبل كده، ومفيش فاتورة تانية اتسجلت. راجع قايمة الفواتير.');
      return false;
    }
    // PDF-11 (قاعدة اليقين أو التأكد): الوضع الآمن مفروض في **المتجر**
    // قبل أي تأكيد نقص/تكلفة — البيع ما يكملش صامت فوق السقف، وما يقفش
    // في نص الشغل برسالة مساحة مضللة: الرسالة بتسمي الطريق (أرشفة من
    // الإعدادات) والقراءة والتصدير والأرشفة فضلين شغالين. التحذير قبل
    // السقف بكتير بيظهر مرة في الجلسة عند أول فاتورة، بمتابعة صريحة.
    {
      const ceiling = getDataCeilingState(dataRef.current);
      if (ceiling.level === 'safe') {
        appAlert('⛔ ' + ceiling.message + '\n\nالفاتورة دي ما اتسجلتش. اعمل أرشفة للسنوات القديمة من «الإعدادات ← أرشفة السنوات القديمة» وبعدها سجّلها.');
        return false;
      }
      if (ceiling.level === 'warn' && !ceilingWarnedRef.current) {
        if (!appConfirm('⚠️ ' + ceiling.message + '\n\nتكمل تسجيل الفاتورة دي؟')) return false;
        ceilingWarnedRef.current = true;
      }
    }
    // R31 (A-06): التاريخ في المتجر — تاريخ فاضي أو «2026-13-01» مايتحفظش من أي مسار
    const invoiceDate = requireDate(inv.date, 'الفاتورة');
    if (!invoiceDate) return false;
    // B5/U-084: تاريخ دفع صريح لـ«مسدد الآن» — دفعة أمس ما تتنسبش لليوم.
    // بلا تاريخ صريح: الأحدث من اليوم وتاريخ الفاتورة (القاعدة القائمة).
    let paidDate: string | null = null;
    if (options?.paidDate) {
      paidDate = requireDate(options.paidDate, 'تاريخ الدفع');
      if (!paidDate) return false;
      if (paidDate < invoiceDate) {
        appAlert(`تاريخ الدفع (${paidDate}) قبل تاريخ الفاتورة (${invoiceDate}) — الدفعة ما تسبقش فاتورتها. صحّح تاريخ الدفع.`);
        return false;
      }
    }
    // AGP-101 (P-049 / A-16): فاتورة لعميل غير موجود أو موقوف كانت بتتحفظ —
    // بلا فحص عميل خالص في مسار الإنشاء. العميل شرط، وحالته لازم تكون نشِطة.
    {
      // البيع النقدي بلا عميل مسجّل حالة مشروعة (customerId فاضي) — بنفحص
      // العميل بس لما يكون مسمّى. المرجع الوهمي (معرّف مش موجود) هو المرفوض.
      const invCustomerId = String((inv as any).customerId || '');
      const invCustomer = invCustomerId
        ? (dataRef.current.customers || []).find((x: any) => x.id === invCustomerId)
        : null;
      if (invCustomerId && !invCustomer) {
        appAlert('الفاتورة لعميل مش موجود في القايمة — اختار عميلًا صحيحًا أو سجّلها بيع نقدي بلا عميل.');
        return false;
      }
      if (!invCustomer) {
        // بيع نقدي: مفيش عميل نفحصه
      } else
      if (isInactiveCustomer(invCustomer)) {
        appAlert(`العميل "${invCustomer.name}" موقوف — مش ينفع تتسجل له فاتورة. راجع حالة العميل الأول.`);
        return false;
      }
    }
    // AGP-101(أ) (r52): فاتورة بسطور فاضية كانت بتتحفظ بإجمالي صفر و«٠ بند»،
    // فتظهر في القايمة كفاتورة بيع بلا بضاعة. مفيش فاتورة بلا بند واحد على الأقل.
    if (!Array.isArray(inv.items) || inv.items.length === 0) {
      appAlert('الفاتورة لازم يكون فيها بند واحد على الأقل — مفيش حفظ لفاتورة فاضية.');
      return false;
    }
    // AGP-105 (r52): «مسدد الآن» ودفعة الفاتورة كانوا بيعدّوا من بوابة الخانتين
    // اللي السعر والإجمالي بيعدّوا منها ⇒ ٥٠٫٠٠٥ بتتحفظ ويبقى فيه متبقي مش
    // قابل للسداد بالقرش.
    for (const paidTry of [paidAmount, Number((inv as any).paid)]) {
      const pv = Number(paidTry);
      if (paidTry != null && Number.isFinite(pv) && hasTooManyDecimals(pv)) {
        appAlert('المسدد بخانتين عشريتين بس (زي ٥٠٫٢٥) — مفيش تقريب صامت لفلوس.');
        return false;
      }
      if (paidTry != null && Number.isFinite(pv) && pv < 0) {
        appAlert('المسدد مايكونش بالسالب.');
        return false;
      }
    }
    // E60: أي رقم غير صالح يمنع الحفظ برسالة واضحة، بدل NaN ينتشر في المجاميع
    for (const item of inv.items) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
        appAlert(`رقم غير صالح في الصنف "${item.productName}": راجع الكمية والسعر.`);
        return false;
      }
      // F-9 (R37): بيع بسعر صفر (١×٠=٠) كان بيتقبل ⇒ فاتورة بلا فلوس ومخزون
      // ناقص. السعر لازم يكون أكبر من صفر في البيع.
      if (Number(item.unitPrice) <= 0) {
        appAlert(`السطر "${item.productName}": السعر لازم يكون أكبر من صفر.`);
        return false;
      }
      // A-09 (R35): فلوس بأكثر من خانتين عشريتين (٩٩٫٩٩٩) كانت بتتحفظ وتقبل
      // تحصيل ⇒ متبقي مش قابل للسداد بالقرش. مرفوضة، مفيش تقريب صامت لفلوس.
      if (hasTooManyDecimals(item.unitPrice) || hasTooManyDecimals(item.total)) {
        appAlert(`السطر "${item.productName}": الفلوس بخانتين عشريتين بس (السعر/الإجمالي).`);
        return false;
      }
      // R38: سقف الفلوس والكميات — ١٠^١٢ كان بيتقبل
      if (moneyOverLimit(item.unitPrice) || moneyOverLimit(item.total)) {
        appAlert(`السطر "${item.productName}": ${moneyLimitMessage('المبلغ', moneyOverLimit(item.unitPrice) ? item.unitPrice : item.total)}`);
        return false;
      }
      if (qtyOverLimit(item.quantity)) {
        appAlert(`السطر "${item.productName}": الكمية (${item.quantity}) أكبر من الحد المسموح (${MAX_QUANTITY}).`);
        return false;
      }
      // B5/U-056: سماحية القرش الكامل (٠٫٠١) كانت بتسمح بإجمالي سطر ناقص
      // قرشًا عن كمية×سعر فيتخزن رقم لا يطابق بنوده. المسموح تقريب نصف
      // قرش بس (كمية كسرية × سعر بخانتين)، والإجمالي المخزَّن بيتحسب هنا.
      if (item.total != null && Number.isFinite(Number(item.total))
        && Math.abs(Number(item.total) - item.quantity * item.unitPrice) > 0.005001) {
        appAlert(`السطر "${item.productName}": الإجمالي (${item.total}) مش الكمية × السعر (${item.quantity} × ${item.unitPrice}). صحّح السطر.`);
        return false;
      }
    }
    for (const item of inv.items) {
      const product = dataRef.current.products.find(p => p.id === item.productId);
      if (!product) {
        appAlert('صنف غير موجود: ' + item.productName);
        return false;
      }
      // B5/U-036: المتجر ماكانش بيفحص active للصنف — الموقوف يتباع من أي باب
      if (isInactiveRow(product)) {
        appAlert(`الصنف "${product.name}" موقوف — مش ينفع يتباع في فاتورة جديدة. شغّله الأول لو رجع للبيع.`);
        return false;
      }
    }
    // قرار المالك (١١ ديسمبر، منقول للهاتف ١٣ ديسمبر): البيع أكتر من المخزون مسموح،
    // والمخزون ينزل للسالب. كان هنا رفض صامت، فمحل باع بضاعة قبل ما يسجّل استلامها
    // ما كانش يقدر يسجّل البيعة نفسها. التحذير بيسأل ويسمّى المتاح/المطلوب/الفرق.
    const invoiceShortageList = stockShortages(inv.items, dataRef.current.products, dataRef.current.inventoryLayers, invoiceDate);
    const invoiceShortage = stockShortageWarning(invoiceShortageList);
    if (invoiceShortage && !appConfirm(invoiceShortage)) return false;

    // E32: المجموع والصافي يُعاد حسابهما هنا من البنود، والخصم لا يتجاوز المجموع
    const subtotal = roundMoney(inv.items.reduce((s, i) => s + roundMoney(i.quantity * i.unitPrice), 0));
    // E190: خصم «٥٠» كنص كان بيتسجّل صفر بصمت (strictNumber كان في updateInvoice بس)
    if ((inv as any).discount != null && strictNumber((inv as any).discount) == null) {
      appAlert(`الخصم «${String((inv as any).discount)}» مش رقم مفهوم. اكتب رقم عربي أو إنجليزي.`);
      return false;
    }
    const discount = (inv as any).discount != null ? (strictNumber((inv as any).discount) as number) : 0;
    // A-09 (R36): الخصم وإجمالي الفاتورة كمان بخانتين عشريتين — البوابة كانت على
    // السطر بس، فخصم ٠٫٠٠٥ عدّى والفاتورة اتخزنت بـ١٩٩٫٩٩٥ (٣ خانات).
    if (hasTooManyDecimals(discount)) {
      appAlert('الخصم بخانتين عشريتين بس (زي ٥٫٢٥).');
      return false;
    }
    if (moneyOverLimit(discount)) { appAlert(moneyLimitMessage('الخصم', discount)); return false; }
    if (!Number.isFinite(subtotal) || discount < 0) {
      appAlert('رقم غير صالح في الفاتورة: راجع المجموع والخصم.');
      return false;
    }
    if (discount > subtotal) {
      appAlert(`الخصم (${discount}) أكبر من مجموع الفاتورة (${subtotal}). صحّح الخصم أولاً.`);
      return false;
    }
    const total = Math.round((subtotal - discount) * 100) / 100;
    if (hasTooManyDecimals(total)) {
      appAlert('إجمالي الفاتورة بخانتين عشريتين بس — راجع الأسعار والخصم.');
      return false;
    }
    if (moneyOverLimit(total)) { appAlert(moneyLimitMessage('إجمالي الفاتورة', total)); return false; }
    // E33: المسدد لا يتجاوز صافي الفاتورة
    if (paidAmount != null && strictNumber(paidAmount) == null) {
      appAlert(`المبلغ المسدد «${String(paidAmount)}» مش رقم مفهوم.`);
      return false;
    }
    const paid = paidAmount != null ? (strictNumber(paidAmount) as number) : 0;
    if (paid < 0) {
      appAlert('المبلغ المسدد لا يكون سالباً.');
      return false;
    }
    if (paid > total) {
      appAlert(`المبلغ المسدد (${paid}) أكبر من صافي الفاتورة (${total}). راجع المبلغ أو سجّل الزيادة كدفعة مقدمة.`);
      return false;
    }

    const now = new Date().toISOString();
    // R13: نسخة **عميقة** — consumeLayers بتنقص الطبقة في نفس الكائن، فالنسخة
    // السطحية بتخلي اللقطة/الرجوع ياكل الطبقة (مخزون 10 وطبقات 8 وقيمة 480 بدل 600)
    let layers: InventoryLayer[] = (dataRef.current.inventoryLayers || []).map(l => ({ ...l }));

    // FIFO: خصم من أقدم الطبقات وحساب متوسط التكلفة للبند
    let shortfallQty = 0;
    const itemsWithCost = inv.items.map(item => {
      // AGP-199 (r52): البيع العادي كان بياخد {preferKnown:true} — وده خيار
      // **إعادة تسعير فاتورة معدَّلة** بس. طبقة مجهولة ٥@٠ (٣٠/١١) + معروفة
      // ٥@٦٠ (١/١٢) وبيع ٦: الخيار كان بيقفّل ٥ معروفة + ١ مجهولة ⇒ تكلفة ٣٠٠
      // بدل ٦٠. البيع FIFO بالتاريخ: ٥ مجهولة + ١ معروفة = ٦٠.
      const consumed = consumeLayers(layers, item.productId, item.quantity, { asOfDate: invoiceDate });
      const costAtSale = unitCostFrom(consumed.cost, consumed.unknownQty, item.quantity);
      if (consumed.unknownQty > 0) shortfallQty += consumed.unknownQty;
      const knownQty = Math.max(0, Number(item.quantity) - consumed.unknownQty);
      return {
        ...item, total: roundMoney(item.quantity * item.unitPrice),
        costAtSale, costShortfallQty: consumed.unknownQty || undefined,
        knownCostTotal: consumed.cost > 0 ? consumed.cost : undefined,
        knownQty: knownQty > 0 ? knownQty : undefined,
        // U-13: بيع هدية كله معروف بصفر مؤكد
        costZeroKnown: consumed.unknownQty <= 0.00001 && knownQty > 0 && consumed.cost === 0 ? true : undefined,
        costSlices: consumed.slices,
        // R38 (PC-063): الوسم الصريح — السطر اللي فيه وحدات بلا تكلفة بيبان
        // «غير معروف» في تقارير الربح، ومش بيتحسب صفر في أي جمع.
        costUnknown: consumed.unknownQty > 0 ? true : undefined
      };
    });

    // C-15: نفس الحكم من باب الإضافة وباب التعديل — الدالة في lib/saleCostWarnings.
    // الوحدات المجهولة اللي سببها نقص مخزون بيغطيها تحذير «البيع أكتر من المخزون»
    // اللي فوق، فبنبعت له خريطة النقص عشان ما نكررش نفس الوحدات مرتين.
    {
      const costWarning = saleCostWarnings(itemsWithCost as any, dataRef.current.products,
        { shortageByProduct: shortageMap(invoiceShortageList), discount, subtotal });
      if (costWarning && !appConfirm(costWarning)) return false;
    }

    // تنظيف الطبقات الفارغة
    layers = layers.filter(l => l.quantity > 0.00001);

    const invoice: Invoice = {
      ...inv,
      // B5/U-031: الاسم على المستند من سجل العميل لا لقطة المستدعي
      customerName: (() => {
        const cst = (dataRef.current.customers || []).find((x: any) => x.id === (inv as any).customerId);
        return cst ? cst.name : inv.customerName;
      })(),
      items: itemsWithCost,
      subtotal,
      discount,
      total,
      // AGP-102 (P-050 / U-053) — قرار المشرف (١٥ ديسمبر): `paid` مايتخزّنش رقمًا
      // مضلّل. بعد ترحيل المدفوع القديم لصفوف تحصيل، أي رقم في الحقل ده مرآة أو
      // حقن، فالحقل بيفضل ٠ والمصدر الوحيد للقراءة هو التحصيلات + `remaining`.
      ...({ paid: 0, remaining: Math.max(0, total - (Number(paidAmount) || 0)) } as any),
      id: generateId(),
      date: invoiceDate, // R31: التاريخ المطبَّع من بوابة المتجر
      number: generateInvoiceNumber(dataRef.current.invoices.map(i => i.number), invoiceDate, invoiceNumberFloor(invoiceDate)), // E95 + A-13
      requestId: options?.requestId,
      createdAt: now,
      updatedAt: now
    };

    let products = [...dataRef.current.products];
    const movements = [...(dataRef.current.stockMovements || [])];

    for (const item of itemsWithCost) {
      products = products.map(p =>
        p.id === item.productId ? { ...p, currentStock: p.currentStock - item.quantity } : p
      );
      movements.push({
        id: generateId(),
        createdAt: new Date().toISOString(),
        productId: item.productId,
        productName: item.productName,
        type: 'out',
        quantity: item.quantity,
        reference: invoice.id,
        date: invoiceDate, // B5/U-055: حركة البيع بالتاريخ المطبّع لا الخام
        notes: 'بيع'
      });
    }

    const collections = [...(dataRef.current.collections || [])];
    if (paidAmount && paidAmount > 0) {
      collections.push({
        id: generateId(),
        invoiceId: invoice.id,
        customerId: inv.customerId,
        customerName: inv.customerName,
        amount: paidAmount,
        // A-10 (R33): كان `date: inv.date` — فاتورة بتاريخ ١ ديسمبر ومسدد النهاردة
        // كان التحصيل بيتسجّل بتاريخ الفاتورة، فيدخل كشف الشهر الغلط. تاريخ
        // المستند مش تاريخ الحركة: الفلوس بتتحرك وقت الدفع.
        // AGP-231 (r59): بس الدفعة ما تسبقش الفاتورة — فاتورة ٣١/١٢ ومسدد النهاردة
        // كانت بتتسجل ١٥/١٢ (قبل الفاتورة). نفس قاعدة مسار التعديل بالحرف.
        date: paidDate || (() => {
          const today = localDateString();
          const invD = String(invoiceDate || '');
          return invD && invD > today ? invD : today;
        })(),
        notes: 'تحصيل مع فاتورة البيع ' + invoice.number,
        source: 'paidNow',
        createdAt: now
      });
    }

    // R11: مفتاح التكرار مايتستهلكش قبل نجاح الحفظ — إعادة المحاولة بنفس المفتاح
    // بعد فشل كانت بترجع true من غير أي كتابة (الشاشة تنقل والفاتورة مش موجودة).
    // بنستهلكه بعد النجاح بس، وبنشيله لو فشل.
    // R11b: لو الحفظ فشل، الفاتورة كانت بتفضل في الذاكرة (persist بيحدّث
    // dataRef قبل الكتابة) ⇒ إعادة المحاولة بنفس المفتاح بتحفظ الاتنين.
    // بناخد لقطة قبل الكتابة ونرجّعها بالكامل عند الفشل (rollback مش رجوع false بس).
    const stateBeforeInvoice = dataRef.current;
    // B5/U-058: عدّاد invoiceSeq كان يُقرأ ولا يُكتب أبدًا، فالأرضية من
    // تدقيق الإنشاء وحده — لو اتقصّ التدقيق رجع الرقم يتعاد بعد حذف الأعلى.
    const seqDayKey = invoiceDate.slice(2).replace(/-/g, '');
    const seqIssued = parseInt(invoice.number.slice(invoice.number.lastIndexOf('-') + 1), 10) || 0;
    const savedInvoice = persist({
      ...data,
      settings: {
        ...(dataRef.current.settings as any),
        invoiceSeq: { ...(((dataRef.current.settings as any)?.invoiceSeq) || {}), [seqDayKey]: seqIssued }
      },
      invoices: [...dataRef.current.invoices, invoice],
      products,
      stockMovements: movements,
      inventoryLayers: layers,
      collections
    });
    // R10: الحفظ الفاشل كان بيرجع true ⇒ الشاشة تنقل للقايمة والفاتورة تتوه
    // والرقم يتحرر لمبيعة تانية. الرد بقى نتيجة الحفظ الحقيقية.
    if (!savedInvoice) {
      dataRef.current = stateBeforeInvoice;
      setData({ ...stateBeforeInvoice });
      if (options?.requestId) usedInvoiceRequestIds.delete(options.requestId);
      const reason = getLastSaveFailure()?.message;
      appAlert(reason
        ? 'الفاتورة ما اتحفظتش: ' + reason + '\nلسه على الشاشة — عالج السبب واحفظ تاني.'
        : 'الفاتورة ما اتحفظتش على الجهاز (مساحة ممتلئة أو تخزين مقفول). لسه على الشاشة — فضّي مساحة واحفظ تاني.');
      return false;
    }
    if (options?.requestId) usedInvoiceRequestIds.add(options.requestId);
    if (shortfallQty > 0) {
      auditChecked('cost_shortfall', 'invoice', invoice.id,
        `${invoice.number}: ${shortfallQty} وحدة بيعت من غير طبقة تكلفة — التكلفة غير معروفة`);
    }
    auditChecked('create', 'invoice', invoice.id, invoice.number, { amount: invoice.total, party: invoice.customerName, direction: 'in', effectDate: invoice.date });
    return true;
  };

  /**
   * A-17 (R38): أي مبلغ قديم في `invoice.paid` مالوش صف تحصيل بيترحّل لصف
   * **قبل** أي كتابة — فالمرآة تفضل = مجموع التحصيلات، والمبلغ القديم مايتمسحش.
   */
  const migrateLegacyPaidNow = (): void => {
    const current = dataRef.current;
    const migrated: any = migrateLegacyPaidField({
      invoices: current.invoices || [],
      collections: current.collections || []
    } as any);
    if (migrated === current) return;
    persist({ ...current, invoices: migrated.invoices, collections: migrated.collections });
  };

  // U-053: مزامنة واحدة بعد أي تحصيل/حذف — paid ثابت ٠، remaining بيخصم
  // المرتجعات، وoverpaidGap بيتحسب من المصدر الواحد. (كانت المرآة بتتكتب
  // في التحصيل و٠ في «مسدد الآن» وremaining بلا مرتجعات.)
  const syncInvoicesAfterCollections = (collections: Collection[], onlyIds?: Set<string>, returnsOverride?: any[], settlementsOverride?: any[]) => {
    // U-12: فهرس واحد للمزامنة كلها
    const payIndex = buildInvoicePaymentIndex(collections, (returnsOverride || dataRef.current.returns) as any, (settlementsOverride || dataRef.current.customerSettlements) as any);
    return (dataRef.current.invoices || []).map(inv => {
      if (onlyIds && !onlyIds.has(inv.id)) return inv;
      const gap = payIndex.overpaid(inv as any);
      const next: any = {
        ...inv, paid: 0,
        remaining: payIndex.remaining(inv as any)
      };
      if (gap > 0.005) next.overpaidGap = gap; else delete next.overpaidGap;
      return next;
    });
  };

  /** تحصيل «مسدد الآن» مع تعديل الفاتورة: نفس الحفظة، مش نداءين منفصلين */
  const withPaidNow = (inv: Invoice, paidNow: number, collections: Collection[], returnsAfter?: Return[], paidDate?: string) => {
    // R10: الترحيل بقى في مكان واحد (migrateLegacyPaidField عند التحميل) والقراءة
    // بتعدّ الحقل القديم لو لسه مااترحّلش (legacyPaidOnInvoice). الترحيل المزدوج
    // هنا كان بيعمل صف تالت ويعدّ المبلغ مرتين.
    const already = invoicePaidTotal(inv, [...(dataRef.current.collections || []), ...collections]);
    const total = Number(inv.total) || 0;
    // E196: المرتجعات السارية بترجّع فلوس للعميل، فسقف التحصيل = الإجمالي − المرتجعات − المسدد
    // U-019/U-020: السقف على المرتجعات **بعد إعادة تسعيرها** على الإجمالي
    // الجديد، مش قيمها القديمة قبل التعديل.
    const returnedTotal = roundMoney((returnsAfter || dataRef.current.returns || [])
      .filter((r: any) => !r.cancelledAt && r.invoiceId === inv.id)
      .reduce((sum: number, r: any) => sum + Number(r.total || 0), 0));
    // 1.7.53: التسوية المرتبطة بتخصم المتبقي زي المرتجع — سقف «مسدد الآن»
    // من غيرها كان يقبل تحصيلًا فوق المتبقي المعروض (فاتورة 1000 + تسوية
    // مرتبطة 250 ⇒ متبقي 750، والسقف كان 1000).
    const settledTotal = roundMoney((dataRef.current.customerSettlements || [])
      .filter((s: any) => s.invoiceId === inv.id)
      .reduce((sum: number, s: any) => sum + Number(s.amount || 0), 0));
    const room = Math.max(0, roundMoney(total - returnedTotal - settledTotal - already));
    const amount = paidNow;
    // B5/U-056: «مسدد الآن» بالتعديل كان بلا فحص خانات/سقف في المتجر —
    // 10.005 تمر من المسار المشترك وتعمل متبقيًا بكسور قرش.
    if (!Number.isFinite(amount) || amount < 0 || hasTooManyDecimals(amount) || moneyOverLimit(amount)) {
      appAlert(hasTooManyDecimals(amount)
        ? 'المسدد الآن بخانتين عشريتين بس (زي ٥٠٫٢٥) — مفيش تقريب صامت لفلوس.'
        : moneyLimitMessage('المسدد الآن', amount));
      throw new Error('PAID_NOW_INVALID');
    }
    if (amount <= 0) return null;
    // أكبر من المتبقي الحقيقي ⇒ مرفوض (مش مقصوص بصمت)
    if (amount > room + 0.00001) {
      appAlert(`المبلغ المسدد (${amount}) أكبر من المتبقي على الفاتورة (${room}).`);
      throw new Error('PAID_NOW_EXCEEDS_REMAINING');
    }
    collections.push({
      id: generateId(),
      invoiceId: inv.id,
      customerId: inv.customerId,
      customerName: inv.customerName,
      amount,
      // AGP-231 (r57): «مسدد الآن» كان بياخد تاريخ النهارده دايماً. فاتورة
      // بتاريخ مستقبلي (٣١/١٢) ومسدد الآن ٥٠ ⇒ التحصيل يتسجل ١٥/١٢، يعني
      // **قبل** الفاتورة نفسها، وكشف الحساب يوري العميل دفع قبل ما الفاتورة تتنشأ.
      // القاعدة: الدفعة ماتسبقش الفاتورة — التاريخ = الأحدث من تاريخ الفاتورة والنهارده.
      date: paidDate || (() => {
        const today = localDateString();
        const invDate = String((inv as any)?.date || '');
        return invDate && invDate > today ? invDate : today;
      })(),
      method: 'cash',
      notes: 'مسدد الآن — مع تعديل الفاتورة',
      source: 'paidNow',
      createdAt: new Date().toISOString()
    } as Collection);
    // AGP-102/U-053: `paid` ثابت ٠ (الحقيقة في التحصيلات) وremaining
    // بيخصم المرتجعات المعاد تسعيرها — كان بيخصم التحصيل بس.
    return { paid: 0, remaining: Math.max(0, roundMoney(total - returnedTotal - settledTotal - (already + amount))) };
  };

  /**
   * إعادة تسعير مرتجعات فاتورة بعد تعديلها.
   * المرتجع بيتقيّم بالسعر اللي العميل دفعه فعلاً (بعد الخصم)، فلو الخصم اتغيّر
   * بعد ما اتعمل المرتجع، تسعير المرتجع القديم بيبقى غلط — لازم يتسعّر تاني.
   */
  const repriceReturnsFor = (invoiceAfter: Invoice, returnsList: Return[]): Return[] => {
    const linked = (returnsList || []).filter((r: any) => !r.cancelledAt && r.invoiceId === invoiceAfter.id);
    if (!linked.length) return returnsList;
    // B2 (U-054/U-100): إعادة التسعير **ترتيبية** بتاريخ المرتجع، وكل مرتجع
    // بياخد السابق المجمّع (كمية وقيمة لكل سطر، شامل الشقيق والقديم بلا فهرس
    // بعد توزيعه على سطره). كان كل مرتجع بيتسعّر وحده: 3+4 بعد خصم ⇒
    // 42.87+57.16=100.03 على صافي 100 ورصيد -0.03 وهمي.
    const ordered = linked.slice().sort((a: any, b: any) =>
      String(a.date || '').localeCompare(String(b.date || ''))
      || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a.id || '').localeCompare(String(b.id || '')));
    const cumQty = new Map<number, number>();
    const cumValue = new Map<number, number>();
    const repricedById = new Map<string, any>();
    for (const r of ordered as any[]) {
      const priced = priceReturnItems(r.items, invoiceAfter, dataRef.current.products, {
        alreadyReturnedByLine: new Map(cumValue),
        alreadyReturnedQtyByLine: new Map(cumQty)
      });
      for (const it of priced.pricedItems as any[]) {
        if (it.lineIndex == null) continue;
        cumQty.set(it.lineIndex, (cumQty.get(it.lineIndex) || 0) + (Number(it.quantity) || 0));
        cumValue.set(it.lineIndex, Math.round(((cumValue.get(it.lineIndex) || 0) + (Number(it.total) || 0)) * 100) / 100);
      }
      // E189: الكاش اللي اتدفع فعلاً ما بيتغيّرش بأثر رجعي.
      repricedById.set(r.id, { ...r, items: priced.pricedItems, total: priced.total, totalCost: priced.totalCost, refundAmount: Number(r.refundAmount || 0) });
    }
    return (returnsList || []).map((r: any) => repricedById.get(r.id) || r);
  };

  /**
   * مراجعة 1.7.46: مرتجع غير مرتبط سارٍ استهلك تاريخ بيع العميل/الصنف
   * (سعرًا وتكلفة وسقفًا) — تعديل/حذف فاتورة من ذلك التاريخ كان يترك
   * ربحًا غلطًا ومخزونًا مزدوجًا بصمت. الحل الآمن: منع صريح حتى يُلغى
   * المرتجع غير المرتبط أولًا (إعادة تخصيص موثقة غير آمنة بلا مصدره).
   */
  const unlinkedReturnsConsuming = (invoice: any): any[] => {
    const productIds = new Set((invoice.items || []).map((i: any) => i.productId));
    return (dataRef.current.returns || []).filter((r: any) =>
      r && !r.cancelledAt && r.dataDamaged !== true && !r.invoiceId
      && r.customerId === invoice.customerId
      && String(r.date || '').slice(0, 10) >= String(invoice.date || '').slice(0, 10)
      && (r.items || []).some((it: any) => productIds.has(it.productId)));
  };
  const blockForUnlinkedReturns = (invoice: any, action: string): boolean => {
    const blockers = unlinkedReturnsConsuming(invoice);
    if (!blockers.length) return false;
    const total = blockers.reduce((sum: number, r: any) => sum + (Number(r.total) || 0), 0);
    appAlert(
      `لا يمكن ${action} الفاتورة ${invoice.number} الآن: فيه ${blockers.length} مرتجع غير مرتبط سارٍ للعميل نفسه ` +
      `بقيمة ${total.toFixed(2)} ${getDisplayCurrency()} استهلك تاريخ بيع الصنف (سعرًا وتكلفة). ` +
      `${action === 'حذف' ? 'الحذف' : 'التعديل'} هيخلي الربح والمخزون غلط بصمت. ` +
      'الغِ المرتجع غير المرتبط الأول من صفحة مرتجعات العملاء، وبعدها نفّذ العملية وسجّل المرتجع من جديد إن لزم.'
    );
    return true;
  };

  const updateInvoice = (id: string, updates: Partial<Invoice>, opts?: { paidNow?: number; paidDate?: string; requestId?: string }) => {
    // B5/U-058: updates قد تحمل id/number/createdAt فتُنسخ فوق الفاتورة
    // ({...old,...updates}) — الهوية والرقم ثابتان، لا يُعدَّلان من أي باب.
    updates = { ...updates } as any;
    delete (updates as any).id;
    delete (updates as any).number;
    delete (updates as any).createdAt;
    delete (updates as any).requestId;
    if (opts?.paidNow !== undefined && opts.paidNow !== null
      && (!Number.isFinite(Number(opts.paidNow)) || Number(opts.paidNow) < 0
        || hasTooManyDecimals(opts.paidNow) || moneyOverLimit(opts.paidNow))) {
      appAlert(hasTooManyDecimals(opts.paidNow)
        ? 'المسدد الآن بخانتين عشريتين بس (زي ٥٠٫٢٥).'
        : 'المسدد الآن لازم يكون رقمًا صالحًا من صفر وطالع وضمن الحد المسموح.');
      return false;
    }
    // A-05 (المراجع): أي «إجمالي» مطلوب لازم يطابق (البنود − الخصم). قبل كده
    // تعديل الإجمالي كان بيتجاهل والنتيجة true ⇒ الشاشة «تم» والرقم زي ما هو.
    {
      const oldForCheck: any = (dataRef.current.invoices || []).find((i: any) => i.id === id);
      if (oldForCheck && (updates as any).total != null) {
        const effItems: any[] = ((updates as any).items || oldForCheck.items || []);
        const effSubtotal = effItems.reduce((sum: number, it: any) =>
          sum + (Number(it.total != null ? it.total : Number(it.quantity) * Number(it.unitPrice)) || 0), 0);
        const effDiscount = (updates as any).discount != null ? Number((updates as any).discount) : (Number(oldForCheck.discount) || 0);
        const effTotal = Math.round((effSubtotal - effDiscount) * 100) / 100;
        if (Math.abs(Number((updates as any).total) - effTotal) > 0.005) {
          appAlert(`الإجمالي بيتحسب من البنود والخصم (${effTotal}). عشان يبقى ${(updates as any).total} عدّل الكميات أو الأسعار أو الخصم. الحفظ اتوقف.`);
          return false;
        }
      }
    }
    migrateLegacyPaidNow();
    const oldInv = dataRef.current.invoices.find(i => i.id === id);
    if (!oldInv) return false;
    // AGP-102: لقطة التحصيلات **قبل** أي إضافة، عشان سطر التدقيق يقول المدفوع
    // الحقيقي قبل وبعد (الحقل `paid` بقى ٠ دايمًا).
    const collectionsAtStart = [...(dataRef.current.collections || [])];
    // AGP-102 (P-050 / U-053) — قرار المشرف (١٥ ديسمبر): `paid` مايتكتبش من
    // بره. كان أي `updates.paid` بدون `paidNow` بيتنسخ فوق الفاتورة، فيحقن
    // «فلوس قديمة» وهمية تُقرأ بعدها كحقيقة في `invoicePaidTotal` والكشف.
    // المدفوع بيتحرك بس بتحصيل حقيقي (`paidNow`) أو دفعة مربوطة.
    if ((updates as any).paid !== undefined) {
      const samePaid = Math.abs(Number((updates as any).paid) - Number((oldInv as any).paid || 0)) < 0.005;
      if (!samePaid && !(opts?.paidNow && opts.paidNow > 0)) {
        appAlert(
          'المدفوع على الفاتورة مايتعدّلش من شاشة التعديل — سجّل تحصيلًا بدل كده.\n'
          + `المدفوع الحالي ${Number((oldInv as any).paid || 0)}.`
        );
        return false;
      }
      if (samePaid) updates = { ...updates } as any;
      delete (updates as any).paid;
    }
    // A-09 (R36): تعديل الخصم بخانتين عشريتين بس
    if ((updates as any).discount != null && hasTooManyDecimals((updates as any).discount)) {
      appAlert('الخصم بخانتين عشريتين بس (زي ٥٫٢٥).');
      return false;
    }
    // R31 (A-06): نفس البوابة على التعديل — تعديل بتاريخ فاسد مايتحفظش
    if (updates.date !== undefined) {
      const safeDate = requireDate(updates.date, 'الفاتورة', { unchangedFrom: oldInv.date });
      if (!safeDate) return false;
      updates = { ...updates, date: safeDate };
      // AGP-083 (P-031 / U-033): تعديل تاريخ الفاتورة كان بلا أي فحص ضد
      // مرتجعها/تحصيلها. فاتورة يناير ومرتجع يناير، ونقل الفاتورة لفبراير كان
      // بيعدي ⇒ المرتجع يصير **قبل** فاتورته بأثر رجعي وربح يناير سالب بلا بيع.
      // القاعدة: مينفعش تنقل الفاتورة لتاريخ بعد أي مرتجع ساري عليها.
      const linked = (dataRef.current.returns || [])
        .filter((r: any) => !r.cancelledAt && r.invoiceId === oldInv.id);
      const earliest = linked
        .map((r: any) => normalizeDateStr(r.date) || '')
        .filter(Boolean)
        .sort()[0];
      if (earliest && safeDate > earliest) {
        appAlert(
          `مينفعش تنقل الفاتورة ${oldInv.number} لتاريخ ${safeDate} — عليها مرتجع بتاريخ ${earliest}، ` +
          `والمرتجع مايسبقش فاتورته. الغِ المرتجع الأول أو اختار تاريخ قبل ${earliest}.`
        );
        return false;
      }
      // B5/U-033: نفس القاعدة للتحصيل المربوط — نقل الفاتورة بعد تحصيلها
      // كان بيخلي التحصيل قبل فاتورته بأثر رجعي في الكشف والفترة.
      const earliestCollection = (dataRef.current.collections || [])
        .filter((c: any) => c.invoiceId === oldInv.id)
        .map((c: any) => normalizeDateStr(c.date) || '')
        .filter(Boolean)
        .sort()[0];
      if (earliestCollection && safeDate > earliestCollection) {
        appAlert(
          `مينفعش تنقل الفاتورة ${oldInv.number} لتاريخ ${safeDate} — عليها تحصيل بتاريخ ${earliestCollection}، ` +
          `والتحصيل مايسبقش فاتورته. احذف التحصيل الأول أو اختار تاريخ قبل ${earliestCollection}.`
        );
        return false;
      }
    }
    // B5/U-036/U-058: نقل الفاتورة لعميل آخر يمر ببوابة العميل (موجود ونشط)
    // والاسم من سجله؛ وعميلها الحالي الموقوف لا يمنع تعديلًا وصفيًا، لكن
    // «مسدد الآن» تحصيل جديد له فيُرفض لحد ما يتشغّل.
    if ((updates as any).customerId !== undefined && String((updates as any).customerId || '') !== String(oldInv.customerId || '')) {
      const nextCustomerId = String((updates as any).customerId || '');
      if (nextCustomerId) {
        const nextCustomer = (dataRef.current.customers || []).find((c: any) => c.id === nextCustomerId);
        if (!nextCustomer) { appAlert('الفاتورة لعميل مش موجود في القايمة — اختار عميلًا صحيحًا.'); return false; }
        if (isInactiveCustomer(nextCustomer)) {
          appAlert(`العميل "${nextCustomer.name}" موقوف — مش ينفع تتنقل له فاتورة. شغّله الأول.`);
          return false;
        }
        updates = { ...updates, customerName: nextCustomer.name } as any;
      }
    } else {
      const currentCustomer = (dataRef.current.customers || []).find((c: any) => c.id === oldInv.customerId);
      if (currentCustomer) updates = { ...updates, customerId: oldInv.customerId, customerName: currentCustomer.name } as any;
      if (currentCustomer && isInactiveCustomer(currentCustomer) && opts?.paidNow && opts.paidNow > 0) {
        appAlert(`العميل "${currentCustomer.name}" موقوف — «مسدد الآن» تحصيل جديد. شغّل العميل الأول وبعدها سجّل التحصيل.`);
        return false;
      }
    }

    // B5/U-084: تاريخ دفع «مسدد الآن» الصريح لا يسبق تاريخ الفاتورة الفعلي
    let paidDateEdit: string | undefined;
    if (opts?.paidNow && opts.paidNow > 0 && opts?.paidDate) {
      const pd = requireDate(opts.paidDate, 'تاريخ الدفع');
      if (!pd) return false;
      const effInvDate = String((updates as any).date || oldInv.date || '');
      if (pd < effInvDate) {
        appAlert(`تاريخ الدفع (${pd}) قبل تاريخ الفاتورة (${effInvDate}) — الدفعة ما تسبقش فاتورتها. صحّح تاريخ الدفع.`);
        return false;
      }
      paidDateEdit = pd;
    }

    // E34: نقل الفاتورة لعميل آخر مع وجود تحصيل أو مرتجع مرتبط يترك
    // الدفعة/المرتجع على العميل القديم. نرفض النقل قبل أي تغيير.
    if (updates.customerId && updates.customerId !== oldInv.customerId) {
      // الصفوف القديمة (بلا معرّف) بتتربط برقم الفاتورة في ملاحظتها
      // محاكاة مستقلة 2026-12-16: الحراسة كانت بتقرا لقطة الرندر `data`
      // (نفس عيب R37 في deleteInvoice) — تحصيل/مرتجع اتسجل بعد الرسمة
      // ماكانش بيتشاف، فالنقل يعدي ويترك الدفعة على العميل القديم.
      const linkedCollections = linkedCollectionsFor(dataRef.current, oldInv);
      // A-07 (R37): المرتجع **الملغي** مش بيخصم ولا بيأثر على كشف حد، فمايمنعش
      // النقل — وكان بيمنع برسالة «احذف المرتجع أولاً» والملغي مايتحذفش أصلاً.
      const linkedReturns = linkedReturnsFor(dataRef.current, oldInv).filter((r: any) => !r.cancelledAt);
      if (linkedCollections.length > 0 || linkedReturns.length > 0) {
        const parts: string[] = [];
        if (linkedCollections.length) parts.push(`${linkedCollections.length} تحصيل`);
        if (linkedReturns.length) parts.push(`${linkedReturns.length} مرتجع ساري`);
        // M-020: جملة الحل من parts نفسها — كانت بتذكر المرتجع دايمًا
        // حتى لو المانع تحصيل بس ومفيش مرتجع أصلًا.
        const fixes: string[] = [];
        if (linkedCollections.length) fixes.push('احذف التحصيلات');
        if (linkedReturns.length) fixes.push('الغِ المرتجع الساري بسبب ثم سجّل مرتجعًا جديدًا بالكمية/القيمة الصحيحة (لا تعديل مباشر للمرتجع)');
        appAlert('لا يمكن نقل الفاتورة لعميل آخر: عليها ' + parts.join(' و') +
          ' مرتبط بالعميل الحالي. ' + fixes.join(' أو ') + ' أولاً. (المرتجع الملغي مايمنعش.)');
        return false;
      }
    }

    // A-19 (R37): الفرع الخفيف كان بيتاخد بوجود الحقل `items` أو عدمه، مش بمحتواه —
    // وشاشة التعديل بتبعت `items` **دايماً**، فتعديل ملاحظة بس كان بيعيد بناء
    // الطبقات والحركات: الطبقة بتتقسم بمعرّف جديد، وحركتين مخزون بيتضافوا،
    // وترتيب FIFO بيفسد على المدى الطويل. القرار بقى على **محتوى البنود**.
    const itemsUnchanged = (() => {
      if (!updates.items) return true;
      const next = updates.items as any[];
      const prev = (oldInv.items || []) as any[];
      if (next.length !== prev.length) return false;
      return next.every((n, i) => {
        const o = prev[i] || {};
        return String(n.productId) === String(o.productId)
          && Number(n.quantity) === Number(o.quantity)
          && Number(n.unitPrice) === Number(o.unitPrice)
          && Math.abs(Number(n.total ?? n.quantity * n.unitPrice) - Number(o.total ?? o.quantity * o.unitPrice)) < 0.005;
      });
    })();
    // مراجعة 1.7.46: تعديل جوهري (بنود/خصم/تاريخ/عميل) على فاتورة استهلكها
    // مرتجع غير مرتبط سارٍ ممنوع صراحة؛ التعديل الوصفي (ملاحظة) يمر.
    {
      const substantive = !itemsUnchanged
        || (updates.discount != null && Number(updates.discount) !== Number(oldInv.discount || 0))
        || (updates.date !== undefined && String(updates.date).slice(0, 10) !== String(oldInv.date || '').slice(0, 10))
        || (updates.customerId !== undefined && String(updates.customerId || '') !== String(oldInv.customerId || ''));
      if (substantive && blockForUnlinkedReturns(oldInv, 'تعديل')) return false;
    }
    const nextItems = (updates.items || []) as any[];
    // AGP-101/105 (P-049 · P-053): بوابة الإدخال في مسار التعديل — كانت البوابة
    // على الإنشاء بس، فالتعديل كان بيقبل `items: []` (فاتورة فاضية محفوظة)، وبند
    // بسعر صفر، وسعر فوق السقف، وإجمالي مخالف للكمية×السعر، وخانات عشرية زائدة.
    // كلها **رفض برسالة بتسمّي السبب** — صفر تغيير في أي حساب أو تسعير.
    if (Array.isArray(updates.items)) {
      // B5/U-036: صنف موقوف جديد على الفاتورة مرفوض؛ سطره القديم الموجود
      // أصلًا يفضل قابلًا للتعديل الوصفي (تاريخه ما يتحبسش بإيقافه).
      for (const it of nextItems) {
        const product = (dataRef.current.products || []).find((x: any) => x.id === it.productId);
        if (!product) { appAlert('صنف غير موجود: ' + (it.productName || it.productId)); return false; }
        const wasOnInvoice = (oldInv.items || []).some((o: any) => o.productId === it.productId);
        if (isInactiveRow(product) && !wasOnInvoice) {
          appAlert(`الصنف "${product.name}" موقوف — مش ينفع يضاف لفاتورة. شغّله الأول لو رجع للبيع.`);
          return false;
        }
      }
      if (nextItems.length === 0) {
        appAlert('الفاتورة لازم يكون فيها بند واحد على الأقل — مش ينفع تتفرّغ بالتعديل.');
        return false;
      }
      for (const it of nextItems) {
        const q = Number(it.quantity);
        const up = Number(it.unitPrice);
        const label = it.productName || it.productId || 'بند';
        if (!Number.isFinite(q) || q <= 0) {
          appAlert(`السطر "${label}": الكمية لازم تكون رقماً أكبر من صفر.`);
          return false;
        }
        if (!Number.isFinite(up) || up <= 0) {
          appAlert(`السطر "${label}": سعر الوحدة لازم يكون رقماً أكبر من صفر — مفيش بند بسعر صفر.`);
          return false;
        }
        if (hasTooManyDecimals(up)) {
          appAlert(`السطر "${label}": سعر الوحدة بخانتين عشريتين بس.`);
          return false;
        }
        if (moneyOverLimit(up) || moneyOverLimit(q * up)) {
          appAlert(moneyLimitMessage(`السطر "${label}"`, moneyOverLimit(up) ? up : q * up));
          return false;
        }
        if (qtyOverLimit(q)) {
          appAlert(`السطر "${label}": الكمية أكبر من الحد المسموح.`);
          return false;
        }
        // B5/U-056: نفس قاعدة الإنشاء — تقريب نصف قرش بس، لا قرش كامل.
        if (it.total != null && Number.isFinite(Number(it.total))
          && Math.abs(Number(it.total) - q * up) > 0.005001) {
          appAlert(`السطر "${label}": الإجمالي (${it.total}) مش الكمية × السعر (${q} × ${up}).`);
          return false;
        }
      }
    }
    if (itemsUnchanged) {
      // البنود مطابقة ⇒ مفيش أي عمل مخزون: بناخد الحقول غير المخزنية بس
      updates = { ...updates };
      delete (updates as any).items;
      // مسار حفظ الخصم وحده: يعيد حساب الصافي أيضاً، ولا يقبل خصماً أكبر من المجموع
      // E185: خصم «٥٠» كنص كان بيتسجّل صفر بصمت
      if (updates.discount != null && strictNumber(updates.discount) == null) {
        appAlert(`الخصم «${String(updates.discount)}» مش رقم مفهوم. اكتب رقم عربي أو إنجليزي.`);
        return false;
      }
      const nextDiscount = updates.discount != null ? (strictNumber(updates.discount) as number) : oldInv.discount;
      if (!Number.isFinite(nextDiscount) || nextDiscount < 0 || nextDiscount > oldInv.subtotal) {
        appAlert(`الخصم (${nextDiscount}) غير صالح مقابل مجموع الفاتورة (${oldInv.subtotal}).`);
        return false;
      }
      const newTotalDisc = roundMoney(oldInv.subtotal - nextDiscount);
      // U-019: إعادة تسعير المرتجعات **قبل** حساب الزيادة وسقف «مسدد الآن» —
      // كانت بتتحسب على قيم قديمة (٩٠٠+٢٠٠−٩٠٠=٢٠٠ والصح بعد التسعير ١٨٠).
      const returnsAfterDisc = repriceReturnsFor(
        { ...oldInv, ...updates, discount: nextDiscount, total: newTotalDisc } as Invoice,
        dataRef.current.returns || []);
      const cols1: Collection[] = [];
      let paid1: { paid: number; remaining: number } | null = null;
      if (opts?.paidNow && opts.paidNow > 0) {
        try {
          paid1 = withPaidNow({ ...oldInv, ...updates, total: newTotalDisc } as Invoice, opts.paidNow, cols1, returnsAfterDisc, paidDateEdit);
        } catch { return false; }
      }
      const discounted: Invoice = {
        ...oldInv, ...updates,
        discount: nextDiscount,
        total: newTotalDisc,
        paid: 0,
        remaining: invoiceRemaining(
          { ...oldInv, total: newTotalDisc } as Invoice,
          [...(dataRef.current.collections || []), ...cols1], returnsAfterDisc, dataRef.current.customerSettlements as any)
      } as Invoice;
      const paidOnDisc = invoicePaidTotal(discounted, [...(dataRef.current.collections || []), ...cols1]);
      const returnedOnDisc = roundMoney(returnsAfterDisc
        .filter((r: any) => !r.cancelledAt && r.invoiceId === discounted.id)
        .reduce((sum: number, r: any) => sum + Number(r.total || 0), 0));
      const overpaidDisc = invoiceOverpaid(discounted, [...(dataRef.current.collections || []), ...cols1], returnsAfterDisc, dataRef.current.customerSettlements as any);
      const overpaidBeforeDisc = invoiceOverpaid(oldInv as any, dataRef.current.collections, dataRef.current.returns as any, dataRef.current.customerSettlements as any);
      if (overpaidDisc > 0.005) {
        // U-019: تأكيد **قبل** الحفظ لما التعديل يخلق/يزوّد الزيادة
        const okOver = overpaidDisc <= overpaidBeforeDisc + 0.005 || appConfirm(
          `المسدد على الفاتورة (${paidOnDisc})${returnedOnDisc > 0 ? ` + مرتجعات بعد إعادة تسعيرها (${returnedOnDisc})` : ''} أكبر من الإجمالي بعد الخصم (${newTotalDisc}).\n\n`
          + `الفرق ${overpaidDisc} هيبقى رصيد دائن للعميل ومسجَّل على الفاتورة (دفعة زيادة). أكمّل الحفظ؟`);
        if (!okOver) return false;
        (discounted as any).overpaidGap = overpaidDisc;
      } else {
        delete (discounted as any).overpaidGap;
      }
      // B5/U-095: تعديل خصم وحده يستدعي تحذير الخسارة بالسعر بعد الخصم —
      // كان بيعدّي بلا كلمة ولو الخصم نزّل السعر تحت التكلفة.
      {
        const lightWarning = saleCostWarnings(oldInv.items as any, dataRef.current.products,
          { discount: nextDiscount, subtotal: oldInv.subtotal });
        if (lightWarning && !appConfirm(lightWarning)) return false;
      }
      // F-9(P) (R38): الفاتورة اللي فيها سطر تكلفته **غير معروفة** (اتبيع قبل
      // الاستلام) وبعدها وصل استلام بتكلفة معروفة — تعديل الفاتورة بيعيد تسعير
      // السطر من الطبقات الموجودة **دلوقتي**، من غير أي حركة مخزون (البيع حصل
      // خلاص). من غير كده التكلفة تفضل صفر والربح ١٠٠ بدل ٦٠ للأبد.
      // B4/U-085: تعديل وصفي/خصم لا يعيد تسعير تكلفة مجهولة من طبقات اليوم
      const repricedItems = oldInv.items || [];
      const repricedChanged = false;
      // B5/U-033: نقل التاريخ وحده (بنود مطابقة) كان يسيب حركة البيع في
      // الفترة القديمة — الشاشة ترسل البنود دائمًا فيقع في الفرع الخفيف.
      // زوج نقل كامل لكل صنف: إلغاء بالقديم وخروج بالجديد، بلا تغيير رصيد.
      const lightMovements = [...(dataRef.current.stockMovements || [])];
      const lightNewDate = String((updates as any).date || oldInv.date || '');
      if (lightNewDate && lightNewDate !== String(oldInv.date || '')) {
        const byProduct = new Map<string, { qty: number; name: string }>();
        for (const item of oldInv.items || []) {
          const e = byProduct.get(item.productId) || { qty: 0, name: item.productName };
          e.qty += Number(item.quantity) || 0; byProduct.set(item.productId, e);
        }
        for (const [pid, e] of byProduct) {
          if (!(e.qty > 0)) continue;
          lightMovements.push({ id: generateId(), createdAt: new Date().toISOString(), productId: pid, productName: e.name, type: 'in', quantity: e.qty, reference: oldInv.id, date: String(oldInv.date), notes: 'تعديل فاتورة - نقل تاريخ (إلغاء قديم)' });
          lightMovements.push({ id: generateId(), createdAt: new Date().toISOString(), productId: pid, productName: e.name, type: 'out', quantity: e.qty, reference: oldInv.id, date: lightNewDate, notes: 'تعديل فاتورة - نقل تاريخ (كمية جديدة)' });
        }
      }
      const persistResult = persist({
        ...data,
        stockMovements: lightMovements,
        collections: cols1.length ? [...(dataRef.current.collections || []), ...cols1] : dataRef.current.collections,
        // E181: تعديل الخصم بعد مرتجع ⇒ المرتجع يتسعّر تاني على السعر الفعلي
        returns: returnsAfterDisc,
        invoices: dataRef.current.invoices.map(i => i.id === id ? {
          ...i, ...updates,
          items: repricedItems,
          discount: nextDiscount,
          total: newTotalDisc,
          paid: 0,
          remaining: (discounted as any).remaining,
          overpaidGap: (discounted as any).overpaidGap,
          updatedAt: new Date().toISOString()
        } : i)
      });
      // AGP-192 (r57): القيمة الراجعة من فرع الخصم بقت **نتيجة الحفظ** مش `true`
      const savedDiscountPath = persistResult;
      // U-020: فشل الحفظ مايتكتبش تدقيق نجاح — القيمة الراجعة false والسجل نضيف
      if (!savedDiscountPath) return false;
      if (repricedChanged) {
        auditChecked('update', 'invoice', id,
          `${oldInv.number}: سطر تكلفته كانت غير معروفة اتسعّر من طبقات الاستلام المتاحة (بلا حركة مخزون)`);
      }
      // R34 (انحدار A-04): إصلاح A-04 حوّل `return;` هنا لـ`return false;` بعد
      // ما الحفظة نفذت فعلاً ⇒ الشاشة ما بتنقلش والموظف يفتكر إن التعديل فشل
      // والخصم محفوظ. القاعدة: القيمة الراجعة بتوصف اللي حصل، مش نية الكود.
      // B5/U-087: المسار الخفيف كان يلخّص كل شيء «تعديل خصم» ولو اتغيّر
      // التاريخ/العميل/الملاحظات أو اتسجّل «مسدد الآن». السطر يسمّي كل متغيّر.
      {
        const changes: string[] = [`${oldInv.number}: الإجمالي ${Number(oldInv.total) || 0} ← ${newTotalDisc}`,
          `الخصم ${Number(oldInv.discount) || 0} ← ${nextDiscount}`,
          `المدفوع ${invoicePaidTotal(oldInv, collectionsAtStart)} ← ${paidOnDisc}`];
        if (String((updates as any).date || oldInv.date) !== String(oldInv.date || ''))
          changes.push(`التاريخ ${oldInv.date} ← ${(updates as any).date}`);
        if ((updates as any).customerId && (updates as any).customerId !== oldInv.customerId)
          changes.push(`العميل ${oldInv.customerName} ← ${(updates as any).customerName || (updates as any).customerId}`);
        if ((updates as any).notes !== undefined && String((updates as any).notes || '') !== String(oldInv.notes || ''))
          changes.push('الملاحظات اتغيّرت');
        if (opts?.paidNow && opts.paidNow > 0)
          changes.push(`مسدد الآن ${opts.paidNow} بتاريخ ${cols1[0]?.date || paidDateEdit || localDateString()}`);
        if (overpaidDisc > 0.005) changes.push(`دفعة زيادة ${overpaidDisc} رصيد دائن للعميل`);
        auditChecked('update', 'invoice', id, changes.join(' · '),
          { amount: newTotalDisc, party: (updates as any).customerName || oldInv.customerName || oldInv.customerId || '', direction: 'in', effectDate: String((updates as any).date || oldInv.date || '') });
      }
      return savedDiscountPath;
    }

    // E182: التعديل ما ينزلش بكمية سطر تحت اللي اترجع منه.
    // 10 وحدات · مرتجع 8 · تعديل لـ5 كان بيدي رصيد -300 ومخزون 13 وربح -120.
    const activeLinkedReturns = (dataRef.current.returns || [])
      .filter((r: any) => !r.cancelledAt && r.invoiceId === oldInv.id);
    if (activeLinkedReturns.length) {
      // E188: الفحص على **كل بند في الفاتورة** — البند اللي اتشال أو اتبدّل بصنف
      // تاني كميته في التعديل = صفر، وكان بيفلت من الفحص (فاتورة 10 · مرتجع 8 ·
      // السطر اتبدّل بصنف تاني ⇒ رصيد -710).
      const returnedByProduct = new Map<string, { qty: number; name: string }>();
      for (const r of activeLinkedReturns) {
        for (const ri of (r.items || [])) {
          const prev = returnedByProduct.get(ri.productId) || { qty: 0, name: ri.productName || ri.productId };
          prev.qty += Number(ri.quantity) || 0;
          returnedByProduct.set(ri.productId, prev);
        }
      }
      const newQtyByProduct = new Map<string, number>();
      for (const item of nextItems) {
        newQtyByProduct.set(item.productId, (newQtyByProduct.get(item.productId) || 0) + (Number(item.quantity) || 0));
      }
      for (const [productId, info] of returnedByProduct) {
        if (!(info.qty > 0)) continue;
        const newQty = newQtyByProduct.get(productId) || 0;
        if (newQty < info.qty) {
          appAlert(`"${info.name}": كمية التعديل ${newQty} وفيها ${info.qty} مرتجعة. ما ينفعش الكمية تبقى أقل من المرتجع (ولا تشيل السطر).`);
          return false;
        }
      }
    }

    // E60: أرقام غير صالحة تمنع التعديل
    for (const item of nextItems) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
        appAlert(`رقم غير صالح في الصنف "${item.productName}": راجع الكمية والسعر.`);
        return false;
      }
    }
    // E32: الخصم لا يتجاوز المجموع، ويُعاد حساب الصافي
    const newSubtotal = roundMoney(nextItems.reduce((s: number, i: any) => s + roundMoney(Number(i.quantity) * Number(i.unitPrice)), 0));
    if (updates.discount != null && strictNumber(updates.discount) == null) {
      appAlert(`الخصم «${String(updates.discount)}» مش رقم مفهوم. اكتب رقم عربي أو إنجليزي.`);
      return false;
    }
    const newDiscount = updates.discount != null ? (strictNumber(updates.discount) as number) : oldInv.discount;
    if (!Number.isFinite(newDiscount) || newDiscount < 0 || newDiscount > newSubtotal) {
      appAlert(`الخصم (${newDiscount}) غير صالح مقابل مجموع الفاتورة (${newSubtotal}).`);
      return false;
    }

    // R13: نسخة **عميقة** — consumeLayers بتنقص الطبقة في نفس الكائن، فالنسخة
    // السطحية بتخلي اللقطة/الرجوع ياكل الطبقة (مخزون 10 وطبقات 8 وقيمة 480 بدل 600)
    let layers: InventoryLayer[] = (dataRef.current.inventoryLayers || []).map(l => ({ ...l }));

    // محاكاة المخزون: ابدأ من الحالي + أعد كميات الفاتورة القديمة
    const stockMap: Record<string, number> = {};
    for (const p of dataRef.current.products) stockMap[p.id] = p.currentStock;
    for (const item of oldInv.items) {
      stockMap[item.productId] = (stockMap[item.productId] || 0) + item.quantity;
    }
    // تحقق من الكميات الجديدة — نفس قاعدة البيع: النقص تحذير بيسأل مش رفض صامت.
    // المتاح هنا بيحسب كمية الفاتورة القديمة اللي هترجع للمخزون قبل التعديل.
    const shortageBase = dataRef.current.products.map(p => ({ ...p, currentStock: stockMap[p.id] ?? p.currentStock }));
    const editShortageList = stockShortages(updates.items, shortageBase, dataRef.current.inventoryLayers, String((updates as any).date || oldInv.date));
    const editShortage = stockShortageWarning(editShortageList);
    if (editShortage && !appConfirm(editShortage)) return false;

    // 1) رجّع طبقات التكلفة القديمة بنفس تكلفتها الأصلية قبل خصم الجديدة
    // AGP-083: لو التاريخ اتغيّر، طبقات الاستعادة والحركات تاخد **التاريخ
    // الجديد** — كانت بتاخد القديم فالصفوف تتحرك لفترة غير اللي المستخدم شافها.
    const effectiveInvDate = String((updates as any).date || oldInv.date);
    for (const item of oldInv.items) {
      const product = dataRef.current.products.find(p => p.id === item.productId);
      // F-9/B4: الوحدات المجهولة لم تستهلك طبقة أصلًا — إعادتها كطبقة صفر
      // بتاريخ الفاتورة تنافس طبقات حقيقية لاحقة وتسعّر التعديل من صفر.
      restoreLayer(layers, item, effectiveInvDate, 'inv-' + oldInv.id, product?.purchasePrice, { skipUnknown: true });
    }

    // 2) سعّر البنود الجديدة من الطبقات (FIFO) — نفس طريقة البيع تماماً
    let shortfallQty = 0;
    const newItems = nextItems.map(item => {
      // B4/U-027: FIFO صارم كالبيع — بلا تفضيل معروفة على مجهولة أقدم
      // إعادة تسعير صريحة بتعديل البنود حدثها اليوم: طبقة وصلت بعد تاريخ
      // الفاتورة وقبل اليوم تُستهلك (F-9)، والمستقبلية بعد اليوم لا.
      const editAsOf = effectiveInvDate > localDateString() ? effectiveInvDate : localDateString();
      const consumed = consumeLayers(layers, item.productId, item.quantity, { asOfDate: editAsOf });
      const costAtSale = unitCostFrom(consumed.cost, consumed.unknownQty, item.quantity);
      if (consumed.unknownQty > 0) shortfallQty += consumed.unknownQty;
      // R31: تفصيل المعروف/المجهول محفوظ على السطر عشان الاستعادة ترجّع الجزء
      // المعروف بدل ما تحوّل السطر كله لصفر.
      const knownQty = Math.max(0, Number(item.quantity) - consumed.unknownQty);
      return {
        ...item, total: roundMoney(Number(item.quantity) * Number(item.unitPrice)),
        costAtSale, costShortfallQty: consumed.unknownQty || undefined,
        knownCostTotal: consumed.cost > 0 ? consumed.cost : undefined,
        knownQty: knownQty > 0 ? knownQty : undefined,
        // U-13: بيع هدية كله معروف بصفر مؤكد
        costZeroKnown: consumed.unknownQty <= 0.00001 && knownQty > 0 && consumed.cost === 0 ? true : undefined,
        costSlices: consumed.slices,
        costUnknown: consumed.unknownQty > 0 ? true : undefined
      };
    });
    layers = layers.filter(l => l.quantity > 0.00001);

    // C-15 (R38): نفس تحذير الإضافة من باب التعديل. التعديل كان بيعدّي بصفر
    // تنبيهات حتى لو خسّر: بيع ٢×١٠ وتكلفتها ٦٠ ⇒ خسارة ١٠٠ اتحفظت ساكتة.
    // والوحدات اللي تكلفتها بقت مجهولة بعد التعديل (طبقة بتكلفة صفر، أو زيادة
    // كمية بلا استلام) كانت بتظهر «غير معروف» ومحدش بيقول للموظف.
    {
      const editCostWarning = saleCostWarnings(newItems as any, dataRef.current.products,
        { shortageByProduct: shortageMap(editShortageList), discount: newDiscount, subtotal: newSubtotal });
      if (editCostWarning && !appConfirm(editCostWarning)) return false;
    }

    let products = [...dataRef.current.products];
    const movements = [...dataRef.current.stockMovements];
    const ref = oldInv.id || oldInv.number;
    // B4/U-035: حركات التعديل بالفرق الصافي لكل صنف — لا خروج+دخول كاملان
    // يضخّمان إجمالي الفترة. تغيير التاريخ وحده يحتاج نقلًا كاملًا بين فترتين.
    {
      const oldBy = new Map<string, { qty: number; name: string }>();
      const newBy = new Map<string, { qty: number; name: string }>();
      for (const item of oldInv.items) {
        const e = oldBy.get(item.productId) || { qty: 0, name: item.productName };
        e.qty += Number(item.quantity) || 0; oldBy.set(item.productId, e);
        products = products.map(p => p.id === item.productId ? { ...p, currentStock: p.currentStock + item.quantity } : p);
      }
      for (const item of newItems) {
        const e = newBy.get(item.productId) || { qty: 0, name: item.productName };
        e.qty += Number(item.quantity) || 0; newBy.set(item.productId, e);
        products = products.map(p => p.id === item.productId ? { ...p, currentStock: p.currentStock - item.quantity } : p);
      }
      const dateChanged = effectiveInvDate !== String(oldInv.date || '');
      for (const pid of new Set([...oldBy.keys(), ...newBy.keys()])) {
        const oldQty = oldBy.get(pid)?.qty || 0;
        const newQty = newBy.get(pid)?.qty || 0;
        const name = newBy.get(pid)?.name || oldBy.get(pid)?.name || pid;
        if (dateChanged) {
          if (oldQty > 0) movements.push({ id: generateId(), createdAt: new Date().toISOString(), productId: pid, productName: name, type: 'in', quantity: oldQty, reference: ref, date: String(oldInv.date), notes: 'تعديل فاتورة - نقل تاريخ (إلغاء قديم)' });
          if (newQty > 0) movements.push({ id: generateId(), createdAt: new Date().toISOString(), productId: pid, productName: name, type: 'out', quantity: newQty, reference: ref, date: effectiveInvDate, notes: 'تعديل فاتورة - نقل تاريخ (كمية جديدة)' });
        } else if (Math.abs(newQty - oldQty) > 0.00001) {
          const delta = newQty - oldQty;
          movements.push({ id: generateId(), createdAt: new Date().toISOString(), productId: pid, productName: name,
            type: delta > 0 ? 'out' : 'in', quantity: Math.abs(delta), reference: ref, date: effectiveInvDate,
            notes: `تعديل فاتورة - فرق كمية (${oldQty} ← ${newQty})` });
        }
      }
    }
    {
      const touchedProducts = new Set<string>([...oldInv.items.map(i => i.productId), ...newItems.map(i => i.productId)]);
      const trimNotes: string[] = [];
      for (const pid of touchedProducts) {
        const finalStock = products.find(p => p.id === pid)?.currentStock ?? 0;
        const trimmed = trimPhantomLayers(layers, pid, Math.max(0, finalStock) + layerSurplusBefore(dataRef.current, pid), dataRef.current);
        if (trimmed.qty > 0.00001) trimNotes.push(trimNote(products.find(p => p.id === pid)?.name || pid, trimmed));
      }
      if (!confirmTrimUnknown(trimNotes)) return false;
    }

    const subtotal = newSubtotal;
    const discount = newDiscount;
    const total = subtotal - discount;
    // A-05 (المراجع): تعديل «الإجمالي» مباشرة كان بيتجاهل بصمت والمتجر يرجّع
    // true ⇒ الشاشة تقول «تم» والرقم زي ما هو. الإجمالي بيتحسب من البنود
    // والخصم، فأي إجمالي مطلوب مختلف عن المحسوب = رفض برسالة.
    const askedTotal = (updates as any).total;
    if (askedTotal != null && Math.abs(Number(askedTotal) - total) > 0.005) {
      appAlert(`الإجمالي بيتحسب من البنود والخصم (${total}). عشان يبقى ${askedTotal} عدّل الكميات أو الأسعار أو الخصم. الحفظ اتوقف.`);
      return false;
    }

    // U-019: إعادة تسعير المرتجعات قبل سقف «مسدد الآن» وحساب الزيادة
    const returnsAfterEdit = repriceReturnsFor(
      { ...oldInv, ...updates, items: newItems, subtotal, discount, total } as Invoice,
      dataRef.current.returns || []);
    const cols2: Collection[] = [];
    let paid2: { paid: number; remaining: number } | null = null;
    if (opts?.paidNow && opts.paidNow > 0) {
      try {
        paid2 = withPaidNow({ ...oldInv, ...updates, items: newItems, subtotal, discount, total } as Invoice, opts.paidNow, cols2, returnsAfterEdit, paidDateEdit);
      } catch { return false; }
    }
    const afterEdit: Invoice = {
      ...oldInv, ...updates, items: newItems, subtotal, discount, total,
      paid: 0,
      remaining: invoiceRemaining(
        { ...oldInv, total } as Invoice,
        [...(dataRef.current.collections || []), ...cols2], returnsAfterEdit, dataRef.current.customerSettlements as any)
    } as Invoice;
    const paidOnInvoice = invoicePaidTotal(afterEdit, [...(dataRef.current.collections || []), ...cols2]);
    const returnedOnInvoice = roundMoney(returnsAfterEdit
      .filter((r: any) => !r.cancelledAt && r.invoiceId === afterEdit.id)
      .reduce((sum: number, r: any) => sum + Number(r.total || 0), 0));
    const overpaid = invoiceOverpaid(afterEdit, [...(dataRef.current.collections || []), ...cols2], returnsAfterEdit, dataRef.current.customerSettlements as any);
    const overpaidBeforeEdit = invoiceOverpaid(oldInv as any, dataRef.current.collections, dataRef.current.returns as any, dataRef.current.customerSettlements as any);
    if (overpaid > 0.005) {
      const okOver = overpaid <= overpaidBeforeEdit + 0.005 || appConfirm(
        `المسدد على الفاتورة (${paidOnInvoice})${returnedOnInvoice > 0 ? ` + مرتجعات بعد إعادة تسعيرها (${returnedOnInvoice})` : ''} أكبر من الإجمالي الجديد (${total}).\n\n`
        + `الفرق ${overpaid} هيبقى رصيد دائن للعميل ومسجَّل على الفاتورة (دفعة زيادة). أكمّل الحفظ؟`);
      if (!okOver) return false;
      (afterEdit as any).overpaidGap = overpaid;
    } else if ((afterEdit as any).overpaidGap) {
      delete (afterEdit as any).overpaidGap;
    }
    const savedInvoiceEdit = persist({
      ...data,
      products,
      stockMovements: movements,
      inventoryLayers: layers,
      collections: cols2.length ? [...(dataRef.current.collections || []), ...cols2] : dataRef.current.collections,
      // E181: نفس القاعدة على مسار تعديل البنود
      returns: returnsAfterEdit,
      invoices: dataRef.current.invoices.map(i => i.id === id ? {
        ...i,
        ...updates,
        items: newItems,
        subtotal,
        discount,
        total,
        paid: 0,
        remaining: (afterEdit as any).remaining,
        overpaidGap: (afterEdit as any).overpaidGap,
        updatedAt: new Date().toISOString()
      } : i)
    });
    // U-020: تعديل بنود فشل حفظه كان بيرجع true وبيكتب تدقيق نجاح
    if (!savedInvoiceEdit) return false;
    if (shortfallQty > 0) {
      auditChecked('cost_shortfall', 'invoice', id,
        `${oldInv.number}: ${shortfallQty} وحدة من غير طبقة تكلفة بعد التعديل — التكلفة غير معروفة`);
    }
    // E98: سطر المراجعة كان «update / invoice / INV-...» بلا أي مبلغ ولا قيمة
    // قبلية — يعني مايقولش أي حاجة عن اللي اتغيّر في الفلوس. دلوقتي بيسجّل
    // الإجمالي والمدفوع والخصم قبل وبعد، والفرق لو الفاتورة اتعدّلت.
    auditChecked('update', 'invoice', id,
      `${oldInv.number}: الإجمالي ${Number(oldInv.total) || 0} ← ${total} · ` +
      // E200: «قبل» بيساوي المسدد الفعلي (تحصيلات + أي paid قديم مرحّل) — الحقل لوحده
      // بقى صفر بعد الترحيل، فالسطر كان بيقول «المدفوع 0» بدل الرقم الحقيقي.
      // AGP-102: «بعد» بقى المسدد الفعلي بعد التحصيلات الجديدة — `updates.paid`
      // بقى ٠ دايمًا، فالسطر كان هيقول «المدفوع 0 ← 0» ويخفي الفلوس الحقيقية.
      `المدفوع ${invoicePaidTotal(oldInv, collectionsAtStart)} ← ${invoicePaidTotal(
        { ...oldInv, ...(updates as any) } as any,
        [...(dataRef.current.collections || []), ...(cols2 || [])]
      )} · ` +
      `الخصم ${Number(oldInv.discount) || 0} ← ${discount} · ` +
      `البنود ${(oldInv.items || []).length} ← ${newItems.length}` + (overpaid > 0.005 ? ` · دفعة زيادة ${overpaid} رصيد دائن للعميل` : ''),
      // AGP-234 (وجه التعديل): نفس قاعدة A-21 اللي الحذف والإلغاء اتنفذوا بيها —
      // السطر بيحمل المبلغ والطرف والاتجاه، مش نص وبس، عشان السجل ينفع مطابقة فلوس.
      { amount: total, party: oldInv.customerName || oldInv.customerId || '', direction: 'in', effectDate: String((updates as any).date || oldInv.date || '') });
    return true;
  };

  const deleteInvoice = (id: string) => {
    const invoice = dataRef.current.invoices.find(i => i.id === id);
    if (!invoice) return false;

    // لا نحذف فاتورة لها مرتجعات أو تحصيل مرتبط — وإلا يبقى مرتجع بلا فاتورة
    // ودفعة مقابل لا شيء في كشف العميل
    // A-07 (R36): المرتجع **الملغي** كان لسه بيمنع حذف الفاتورة، والملغي نفسه
    // مايتحذفش ⇒ الفاتورة مقفولة للأبد بلا طريق. الملغي/المعدوم مش بيخصم ولا
    // بيأثر على الكشف، فمايمنعش الحذف.
    // R37: الحراسة كانت بتقرا لقطة الرندر `data` وباقي الدالة بتقرا `dataRef.current`
    // ⇒ تحصيل اتسجل في نفس الدورة ماكانش بيتشاف، ففاتورة اتحذفت وتحصيلها فضل معلّق.
    const live = dataRef.current;
    if (blockForUnlinkedReturns(invoice, 'حذف')) return false;
    const relatedReturns = linkedReturnsFor(live, invoice).filter((r: any) => !r.cancelledAt);
    // الربط بمعرّف الفاتورة فقط — مطابقة نص الملاحظة كانت بتخلط تحصيلاً
    // حراً كتب فيه المستخدم رقم الفاتورة بتحصيل مرتبط فعلاً (نفس عيب E29)
    const relatedCollections = linkedCollectionsFor(live, invoice);
    const relatedSettlements = (live.customerSettlements || []).filter((s: any) => s.invoiceId === id);
    if (relatedReturns.length > 0 || relatedCollections.length > 0 || relatedSettlements.length > 0) {
      appAlert(
        'لا يمكن حذف هذه الفاتورة الآن:\n' +
        (relatedReturns.length ? `- عليها ${relatedReturns.length} مرتجع مسجَّل.\n` : '') +
        (relatedCollections.length ? `- عليها ${relatedCollections.length} تحصيل مسجَّل.\n` : '') +
        (relatedSettlements.length ? `- عليها ${relatedSettlements.length} تسوية عميل مربوطة.\n` : '') +
        'احذف المرتجعات والتحصيلات والتسويات المرتبطة أولاً ثم احذف الفاتورة.'
      );
      return false;
    }

    // M-003: وحدة مجهولة التكلفة بترجع مجهولة — تتقال صراحة قبل الحذف،
    // ومش بتتقدم كمعروفة ولا بسعر اليوم.
    const unknownRestoreQty = (invoice.items || []).reduce((s: number, it: any) =>
      s + itemCostDetail(it, dataRef.current.products || []).unknownQty, 0);
    if (!appConfirm('⚠️ حذف الفاتورة\n\nسيتم إعادة كميات الأصناف وتكلفتها إلى المخزون وحذف الفاتورة.'
      + (unknownRestoreQty > 0.00001
        ? `\nتنبيه: ${Math.round(unknownRestoreQty * 100) / 100} وحدة تكلفتها غير معروفة — هترجع للمخزون بتكلفة غير معروفة (مش صفر معروف)، والربح عليها يفضل «غير معروف» لحد تصحيح موثّق.`
        : '')
      + '\nهل أنت متأكد؟')) return false;

    let products = [...dataRef.current.products];
    const movements = [...dataRef.current.stockMovements];
    // R13: نسخة **عميقة** — consumeLayers بتنقص الطبقة في نفس الكائن، فالنسخة
    // السطحية بتخلي اللقطة/الرجوع ياكل الطبقة (مخزون 10 وطبقات 8 وقيمة 480 بدل 600)
    let layers: InventoryLayer[] = (dataRef.current.inventoryLayers || []).map(l => ({ ...l }));
    const today = localDateString();

    for (const item of invoice.items) {
      const product = dataRef.current.products.find(p => p.id === item.productId);
      products = products.map(p => {
        if (p.id === item.productId) {
          return { ...p, currentStock: p.currentStock + item.quantity };
        }
        return p;
      });
      // رجّع تكلفة الكمية الأصلية كطبقة — لا تُحسب بسعر اليوم
      restoreLayer(layers, item, invoice.date, 'inv-' + invoice.id, product?.purchasePrice);
      movements.push({
        id: generateId(),
        createdAt: new Date().toISOString(),
        productId: item.productId,
        productName: item.productName,
        type: 'in',
        quantity: item.quantity,
        reference: invoice.id + '-REV', // نفس مرجع الحركة الأصلية + REV عشان التقرير يقدر يطابق الزوج
        date: today,
        notes: 'إلغاء فاتورة - إعادة مخزون'
      });
    }

    // R27 (C-01): لو البيع كان بالسالب (مخزون ٥ وبيع ١٠) والمرتجع رجّع ٣، الطبقات
    // كانت بتفضل فاضية والرصيد ؜-٥؛ وحذف الفاتورة بيرجّع ١٠ طبقات والرصيد ٥ ⇒
    // **٥ وحدات شبحية** في التقييم. بعد الإرجاع بنظبّط الطبقات على الرصيد الفعلي.
    {
      const trimNotes: string[] = [];
      for (const pid of new Set(invoice.items.map(i => i.productId))) {
        const p = products.find(x => x.id === pid);
        if (!p) continue;
        const trimmed = trimPhantomLayers(layers, pid, Math.max(0, Number(p.currentStock) || 0) + layerSurplusBefore(dataRef.current, pid), dataRef.current);
        if (trimmed.qty > 0.00001) trimNotes.push(trimNote(p.name, trimmed));
      }
      if (!confirmTrimUnknown(trimNotes)) return false;
    }

    // حركات الفاتورة الأصلية تبقى في الدفتر، ونضيف قيوداً عكسية بمرجع مختلف
    // (تاريخ محفوظ — E66). اللي اتصلّح في E104 هو **التقرير**: بيشيل الزوج
    // الملغي من العدّ، فعدد الحركات يطابق المخزون والمبيعات.
    // B1/M-028: المرتجع الملغي بيفضل في السجل (قرار المالك) لكن بعلم
    // invoiceDeleted — كان بيبقى مربوطاً بفاتورة غائبة فتصدير المحل
    // نفسه يترفض عند الاسترجاع.
    const returnsAfterDelete = (dataRef.current.returns || []).map((r: any) =>
      r.invoiceId === id && r.cancelledAt ? { ...r, invoiceDeleted: true } : r);
    const savedInvoiceDelete = persist({
      ...data,
      invoices: dataRef.current.invoices.filter(i => i.id !== id),
      returns: returnsAfterDelete,
      products,
      stockMovements: movements,
      inventoryLayers: layers.filter(l => l.quantity > 0.00001)
    });
    // U-020: حذف فاتورة فشل حفظه كان بيعلن نجاح وبيكتب تدقيق حذف
    if (!savedInvoiceDelete) return false;
    // AGP-234 (r53): سطر الحذف كان بلا مبلغ ولا طرف ولا اتجاه — حذف فاتورة ٢٠٠
    // كان بيسيب amount=null وparty=undefined، وأثر الفلوس يختفي من التدقيق.
    addAudit('delete', 'invoice', id, invoice.number, {
      amount: Number(invoice.total) || 0,
      party: invoice.customerName || invoice.customerId || '',
      direction: 'out',
      effectDate: invoice.date
    });
    // R36: القيمة الراجعة بتوصف اللي حصل — كانت `undefined` بعد حذف ناجح
    return true;
  };


  const addCollection = (c: Omit<Collection, 'id' | 'createdAt'>, opts?: { asAdvance?: boolean }): boolean => {
    migrateLegacyPaidNow();
    // R31 (A-06): تحصيل بتاريخ فاسد كان بيتحفظ من المتجر ويكسر ترتيب الكشف
    const collectionDate = requireDate(c.date, 'التحصيل');
    if (!collectionDate) return false;
    // AGP-101 (P-049 / A-16): العميل ما كانش بيتفحص خالص — تحصيل «دفعة مقدمة»
    // لعميل غير موجود كان بيمر ويتخزن يتيمًا، ومرجع فاتورة شارد مع asAdvance
    // كان بيتخزن كمان. العقد: العميل لازم يكون موجود، والدفعة المقدمة بلا فاتورة.
    {
      const collCustomer = (dataRef.current.customers || []).find((x: any) => x.id === c.customerId);
      if (!collCustomer) {
        appAlert('التحصيل لازم يكون لعميل موجود — اختار العميل من القايمة.');
        return false;
      }
      // B5/U-036/U-101: موقوف يظهر ويُسجَّل له تحصيل — البوابة في المتجر،
      // والخروج صريح: شغّله الأول (حسابه وتاريخه محفوظان).
      if (isInactiveCustomer(collCustomer)) {
        appAlert(`العميل "${collCustomer.name}" موقوف — مش ينفع يتسجل له تحصيل. شغّله الأول وبعدها سجّل التحصيل.`);
        return false;
      }
      c = { ...c, customerName: collCustomer.name };
      if (opts?.asAdvance && (c as any).invoiceId) {
        appAlert('الدفعة المقدمة مش بتتربط بفاتورة — لو مربوطة بفاتورة سجّلها كتحصيل عادي.');
        return false;
      }
    }
    // البوابة في المتجر مش في الشاشة: تحصيل بمبلغ سالب كان بيتحفظ ويقلّل رصيد العميل.
    // أي شاشة جديدة بتاخد الحماية من غير ما حد يفتكر.
    const collAmount = Number(c.amount);
    // A-09: مبلغ التحصيل بخانتين عشريتين بس
    if (Number.isFinite(collAmount) && hasTooManyDecimals(collAmount)) {
      appAlert('مبلغ التحصيل بخانتين عشريتين بس (زي ٩٩٫٩٩).');
      return false;
    }
    if (moneyOverLimit(collAmount)) { appAlert(moneyLimitMessage('مبلغ التحصيل', collAmount)); return false; }
    if (!Number.isFinite(collAmount) || collAmount <= 0) {
      appAlert('مبلغ التحصيل لازم يكون رقماً أكبر من صفر.');
      return false;
    }
    // A-16 (R35): تحصيل مربوط بفاتورة **عميل تاني** كان بيتقبل بصمت ⇒ الفلوس
    // بتروح لحساب حد تاني والمتبقي بيقل على فاتورة مش بتاعته. مرفوض بالاسم.
    if (c.invoiceId) {
      const linkedInv = dataRef.current.invoices.find(i => i.id === c.invoiceId);
      // AGP-101(ب) (r52): الفحص كان بيتنفّذ **لو الفاتورة موجودة** بس، فتحصيل
      // بمرجع فاتورة مش موجود كان بيتحفظ بـ invoiceId شارد ومحدش يقدر يتبعه.
      if (!linkedInv && !opts?.asAdvance) {
        appAlert(`الفاتورة المربوط بيها التحصيل مش موجودة (${c.invoiceId}). اختار فاتورة من القايمة، أو سجّل المبلغ دفعة مقدمة.`);
        return false;
      }
      if (linkedInv && c.customerId && linkedInv.customerId !== c.customerId) {
        appAlert(`الفاتورة ${linkedInv.number} للعميل "${linkedInv.customerName}"، والتحصيل مسجَّل للعميل "${c.customerName}". ما ينفعش تحصّل على فاتورة عميل تاني.`);
        return false;
      }
      // B5/U-033/U-055: تحصيل قبل فاتورته (ولو تاريخه بالسلاش) يقلب الفترة
      const linkedInvDate = linkedInv ? normalizeDateStr((linkedInv as any).date) : null;
      if (linkedInv && linkedInvDate && collectionDate < linkedInvDate) {
        appAlert(`تاريخ التحصيل (${collectionDate}) قبل تاريخ الفاتورة ${linkedInv.number} (${linkedInvDate}). التحصيل لازم يكون في نفس يوم الفاتورة أو بعده.`);
        return false;
      }
    }
    // U-021: رصيد دائن قائم للعميل — التحصيل على فاتورة بيكبّره، فلازم
    // تحذير وتأكيد صريح بدل ما يتسجل بصمت فوق دائن موجود.
    if (!opts?.asAdvance) {
      const balBefore = roundMoney(customerBalance(String(c.customerId), dataRef.current));
      if (balBefore < -0.005) {
        const okCredit = appConfirm(
          `العميل «${c.customerName}» له رصيد دائن قائم ${Math.abs(balBefore)} (دفع زيادة قبل كده).\n\n`
          + `تسجيل تحصيل ${collAmount} على الفواتير هيكبّر الرصيد الدائن بدل ما يستخدمه. أكمّل؟`);
        if (!okCredit) return false;
      }
    }
    // E185: تحصيل مربوط بفاتورة أكبر من المتبقي عليها كان بيتحفظ ويخلّي المتبقي صفر
    if (c.invoiceId) {
      const inv = dataRef.current.invoices.find(i => i.id === c.invoiceId);
      if (inv) {
        // E195: المسدد الحقيقي (تحصيلات مرتبطة أو الحقل القديم) مش التحصيلات بس
        // E191 + 1.7.53: السقف هو المتبقي نفسه من المصدر الواحد (إجمالي −
        // مرتجعات − مسدد − تسويات مرتبطة). كان بيتحسب يدويًا بلا التسويات:
        // فاتورة 1000 + تسوية مرتبطة 250 ⇒ معروض 750 والسقف 1000، فتحصيل
        // 1000 يتقبل ويرصّد العميل −250 بصمت.
        const remaining = invoiceRemaining(inv, dataRef.current.collections, (dataRef.current as any).returns, dataRef.current.customerSettlements as any);
        if (collAmount > remaining + 0.00001) {
          appAlert(`التحصيل ${collAmount} أكبر من المتبقي على الفاتورة ${inv.number} (${remaining}). سجّل الباقي كتحصيل حر من غير ربط بالفاتورة.`);
          return false;
        }
      }
    }
    // R27 (A-01): التحصيل من شاشة التحصيلات كان بيتحفظ **بلا ربط بفاتورة**،
    // فالمتبقي على الفاتورة ما بينقصش، وتحصيل تاني بيتقبل فوق نفس الفاتورة
    // (١٠٠٠ فاتورة + ٤٠٠ + ١٠٠٠ = محصَّل ١٤٠٠ ورصيد ؜-٤٠٠ بلا تحذير).
    // القاعدة: لو العميل عليه فواتير مفتوحة، المبلغ بيتوزّع عليها **الأقدم أولاً**،
    // ولو أكبر من إجمالي المديونية بيترفض برسالة واضحة (مفيش رصيد سالب بصمت).
    // R28: «دفعة مقدمة» اختيار صريح من الشاشة ⇒ مفيش توزيع على الفواتير
    if (!c.invoiceId && !opts?.asAdvance) {
      const openInvoices = (dataRef.current.invoices || [])
        .map((inv, idx) => ({ inv, idx }))
        .filter(x => x.inv.customerId === c.customerId)
        .map(x => ({
          inv: x.inv,
          idx: x.idx,
          remaining: invoiceRemaining(x.inv, dataRef.current.collections, (dataRef.current as any).returns, dataRef.current.customerSettlements as any)
        }))
        .filter(x => x.remaining > 0.005)
        // R28: الترتيب كان `date || id` و`id` عشوائي ⇒ نفس السيناريو بيلزق بفاتورة
        // مختلفة كل تشغيل. بقى: التاريخ، وبعده `createdAt`، وبعده ترتيب الإدخال.
        .sort((a, b) =>
          String(a.inv.date).localeCompare(String(b.inv.date))
          || String((a.inv as any).createdAt || '').localeCompare(String((b.inv as any).createdAt || ''))
          || a.idx - b.idx);
      // AGP-193 (r57): السقف يفضل **متبقي الفواتير** — لأن التوزيع بيكتب صفوف
      // على الفواتير بس، وأي مبلغ فوق ده كان بيضيع (جرّبت أوسّع السقف للمديونية
      // الكلية: تحصيل ٨٠٠ على فواتير ٣٠٠ اتقبل واتكتب ٣٠٠ بس ⇒ ٥٠٠ اختفت).
      // اللي بيتصلّح هو **الرسالة**: كانت بتقول «المديونية على العميل (٣٠٠)»
      // والمديونية الحقيقية ٨٠٠ (٥٠٠ افتتاحي) ⇒ المستخدم يفتكر إنه سدّد كل حاجة.
      const realDebt = roundMoney(customerBalance(String(c.customerId), dataRef.current));
      const custForMsg = (dataRef.current.customers || []).find((x: any) => x.id === c.customerId) as any;
      // N41-01: المتبقي من الافتتاحي بعد صفوف سداده والتحصيلات الحرة —
      // مش الحقل الخام اللي ما بينقصش فبيتكرر كل توزيع.
      const openingRemaining = openingBalanceRemaining(custForMsg, dataRef.current.collections);
      const invoicesOnly = roundMoney(openInvoices.reduce((s2, x) => s2 + x.remaining, 0));
      const allocatable = roundMoney(openingRemaining + invoicesOnly);
      // السقف = القابل للتوزيع فعليًا (افتتاحي متبقي + فواتير) ولا يتجاوز
      // صافي المديونية لو فيه رصيد دائن/مقدمة غطّت جزءًا — وإلا جزء يضيع
      // أو يتسجل فوق دائن. مديونية أخرى (كاش مرتجع ملغي) مش على فواتير:
      // بتتسدد دفعة مقدمة/حرة وبتتقال في الرسالة.
      const cap = realDebt > 0 ? Math.min(allocatable, realDebt) : 0;
      if (allocatable <= 0.005) {
        appAlert(realDebt > 0.005
          ? `مديونية العميل (${realDebt}) مش على رصيد افتتاحي ولا فواتير مفتوحة (غالبًا كاش مرتجع ملغي مستحق). اختار (دفعة مقدمة) لتسجيلها.`
          : 'العميل ده ماعليهوش فواتير مفتوحة ولا رصيد افتتاحي متبقي. لو ده عربون أو دفعة مقدمة، اختار (دفعة مقدمة) بدل (على الفواتير).');
        return false;
      }
      if (collAmount > cap + 0.00001) {
        appAlert(
          `التحصيل ${collAmount} أكبر من القابل للتوزيع على الافتتاحي والفواتير (${cap}). `
          + `مديونية العميل الكلية ${Math.max(0, realDebt)} (افتتاحي متبقي ${openingRemaining} + فواتير ${invoicesOnly}). `
          + 'لو ده عربون أو دفعة مقدمة، اختار (دفعة مقدمة) بدل (على الفواتير).'
        );
        return false;
      }
      {
        const { slices, left } = allocateCollection(collAmount, openingRemaining,
          openInvoices.map(x => ({ id: x.inv.id, remaining: x.remaining })));
        if (left > 0.005 || !slices.length) {
          appAlert(`التحصيل ${collAmount} مش قابل للتوزيع بالكامل (باقي ${left}). ما اتسجلش حاجة.`);
          return false;
        }
        const batchId = generateId();
        const rows: Collection[] = slices.map(slice => slice.kind === 'opening'
          ? {
              ...c, amount: slice.amount, date: collectionDate, invoiceId: undefined as any, batchId,
              openingSettlement: true,
              id: generateId(), createdAt: new Date().toISOString(),
              notes: (c.notes ? c.notes + ' — ' : '') + 'سداد رصيد افتتاحي'
            } as Collection
          : {
              ...c, amount: slice.amount, date: collectionDate, invoiceId: slice.invoiceId, batchId,
              id: generateId(), createdAt: new Date().toISOString()
            } as Collection);
        const nextCollections = [...dataRef.current.collections, ...rows];
        const invoices = syncInvoicesAfterCollections(nextCollections);
        const savedDistribution = persist({ ...data, collections: nextCollections, invoices });
        if (!savedDistribution) return false;
        auditChecked('create', 'collection', rows[0].id,
          `تحصيل ${collAmount} موزع: ${slices.map(x => x.kind === 'opening' ? `افتتاحي ${x.amount}` : `فاتورة ${x.amount}`).join(' + ')}`,
          { amount: collAmount, party: c.customerName, direction: 'in', effectDate: collectionDate });
        return true;
      }
    }
    const collection: Collection = { ...c, date: collectionDate, amount: collAmount, id: generateId(), createdAt: new Date().toISOString() };
    const nextCollections = [...dataRef.current.collections, collection];
    const invoices = collection.invoiceId
      ? syncInvoicesAfterCollections(nextCollections, new Set([collection.invoiceId]))
      : dataRef.current.invoices;
    // AGP-192 (r57): الشاشة بتقفل على القيمة الراجعة — لازم تكون نتيجة الحفظ
    const savedCollection = persist({ ...data, collections: nextCollections, invoices });
    // U-020: القيمة الراجعة كانت صادقة، بس تدقيق النجاح كان بيتكتب حتى لو فشل
    if (!savedCollection) return false;
    auditChecked('create', 'collection', collection.id, String(collAmount), { amount: collAmount, party: c.customerName, direction: 'in', effectDate: collectionDate });
    return savedCollection;
  };

  const deleteCollection = (id: string): boolean => {
    migrateLegacyPaidNow();
    const target: any = (dataRef.current.collections || []).find(c => c.id === id);
    if (!target) return false;
    // R28: تحصيل واحد اتوزّع على أكتر من فاتورة بقى صفوف متعددة بنفس `batchId` —
    // حذف صف واحد كان بيسيب الباقي. لو الصف جزء من دفعة، الحذف بيشمل الدفعة كلها.
    const batchIds = target?.batchId ? new Set([target.batchId]) : null;
    const affected = (dataRef.current.collections || []).filter(c => c.id === id || (batchIds && (c as any).batchId && batchIds.has((c as any).batchId)));
    const many = affected.length > 1;
    const totalAffected = roundMoney(affected.reduce((s2: number, c: any) => s2 + (Number(c.amount) || 0), 0));
    if (!appConfirm(many
      ? `⚠️ حذف التحصيل\n\nالتحصيل ده متوزّع على ${affected.length} صف بمجموع ${totalAffected} (افتتاحي/فواتير). هيتم حذفهم كلهم وإعادة احتساب الرصيد والمتبقي.\nهل أنت متأكد؟`
      : `⚠️ حذف تحصيل ${totalAffected} للعميل «${target.customerName || ''}»\n\nسيُعاد احتساب رصيد العميل والمتبقي على الفاتورة.\nهل أنت متأكد؟`)) return false;
    const removedIds = new Set(affected.map(c => c.id));
    const removedInvoiceIds = new Set(affected.map((c: any) => c.invoiceId).filter(Boolean));
    const nextCollections = dataRef.current.collections.filter(c => !removedIds.has(c.id));
    const invoices = syncInvoicesAfterCollections(nextCollections, removedInvoiceIds as Set<string>);
    const savedCollectionDelete = persist({ ...dataRef.current, collections: nextCollections, invoices });
    if (!savedCollectionDelete) return false;
    for (const row of affected as any[]) {
      auditChecked('delete', 'collection', row.id,
        `حذف تحصيل ${Number(row.amount) || 0}${row.invoiceId ? ' على فاتورة' : row.openingSettlement ? ' سداد رصيد افتتاحي' : ''}`,
        { amount: Number(row.amount) || 0, party: row.customerName || row.customerId || '', direction: 'out', effectDate: String(row.date || '') });
    }
    return savedCollectionDelete;
  };



  // ── 1.7.51: تسوية عميل ──────────────────────────────────────────────
  // خصم صريح من مديونية العميل بلا كاش: مش تحصيل (الخزنة وإجمالي
  // التحصيلات ما بيتحركوش)، ومش بيع/مرتجع/مصروف (المخزون وربح
  // الفواتير القديمة ما بيتلمسوش). الأثر الوحيد صف دائن في كشف
  // العميل (statement.ts) — ومنه الرصيد في كل الشاشات والتقارير.
  const validateSettlement = (
    input: Omit<CustomerSettlement, 'id' | 'createdAt' | 'updatedAt'>,
    excludeId?: string
  ): { customer: any; amount: number; date: string; balanceBefore: number; balanceAfter: number; invoice?: any } | null => {
    const customer = (dataRef.current.customers || []).find((x: any) => x.id === input.customerId);
    if (!customer) {
      appAlert('التسوية لازم تكون لعميل موجود — اختار العميل من القايمة.');
      return null;
    }
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      appAlert('مبلغ التسوية لازم يكون رقماً أكبر من صفر.');
      return null;
    }
    if (hasTooManyDecimals(amount)) {
      appAlert('مبلغ التسوية بخانتين عشريتين بس (زي ٩٩٫٩٩).');
      return null;
    }
    if (moneyOverLimit(amount)) { appAlert(moneyLimitMessage('مبلغ التسوية', amount)); return null; }
    // قرار المالك 2026-12-30: تاريخ مستقبلي يقبل بتحذير وزر استمرار
    // (requireDate بيأكد صراحة)، وربط الفاتورة اختياري.
    const date = requireDate(input.date, 'التسوية');
    if (!date) return null;
    let invoice: any;
    if ((input as any).invoiceId) {
      invoice = (dataRef.current.invoices || []).find((x: any) => x.id === (input as any).invoiceId);
      if (!invoice || String(invoice.customerId) !== String(customer.id)) {
        appAlert('الفاتورة المربوطة بالتسوية مش موجودة أو مش بتاعة العميل ده — اختار فاتورة من قايمته أو سيب الربط فاضي.');
        return null;
      }
      if (date < String(invoice.date || '').slice(0, 10)) {
        appAlert(`تاريخ التسوية (${date}) قبل تاريخ الفاتورة ${invoice.number} (${String(invoice.date).slice(0, 10)}). التسوية المرتبطة لازم تكون في نفس يوم الفاتورة أو بعده.`);
        return null;
      }
    }
    // الرصيد قبل التسوية دي بالذات (عند التعديل: من غير الصف القديم)
    const base = excludeId
      ? { ...dataRef.current, customerSettlements: (dataRef.current.customerSettlements || []).filter((x: any) => x.id !== excludeId) }
      : dataRef.current;
    // 1.7.53: التسوية المرتبطة سقفها متبقي فاتورتها (من غير الصف المعدَّل) —
    // ربط 250 بفاتورة مسددة بالكامل كان يقبل ويعمل دفعة زيادة عليها بينما
    // فاتورة تانية مفتوحة بمتبقي كامل، فمجموع المتبقيات ما يجمعش على الرصيد.
    // الخصم نفسه متاح بلا ربط، فالرفض بالاسم بلا فقد أي مبلغ.
    if (invoice) {
      const invRemaining = invoiceRemaining(invoice, dataRef.current.collections, (dataRef.current as any).returns, base.customerSettlements as any);
      if (amount > invRemaining + 0.005) {
        appAlert(`التسوية ${amount} أكبر من متبقي الفاتورة ${invoice.number} (${invRemaining}). اختار فاتورة تانية أو سيب الربط فاضي لخصمها من رصيد العميل بس.`);
        return null;
      }
    }
    const balanceBefore = roundMoney(customerBalance(String(customer.id), base));
    const balanceAfter = roundMoney(balanceBefore - amount);
    // أكبر من الرصيد: تحذير مسمّى بالرقمين وتأكيد صريح — مفيش رصيد
    // دائن بيتصنع من دوسة غلط، ومفيش منع مطلق لو المالك قاصد.
    if (amount > balanceBefore + 0.005) {
      const ok = appConfirm(
        `⚠️ تسوية أكبر من رصيد العميل\n\n`
        + `العميل «${customer.name}» رصيده الحالي ${balanceBefore}، والتسوية ${amount} أكبر منه.\n`
        + `بعد التسوية هيبقى له رصيد دائن ${Math.abs(balanceAfter)}.\n\n`
        + 'التسوية خصم من المديونية بس — مش تحصيل نقدي والخزنة ما بتتحركش. أكمّل؟');
      if (!ok) return null;
    }
    return { customer, amount, date, balanceBefore, balanceAfter, invoice };
  };

  const addCustomerSettlement = (input: Omit<CustomerSettlement, 'id' | 'createdAt' | 'updatedAt'>): boolean => {
    // منع تكرار الضغطة: نفس requestId = تسوية واحدة حتى بعد إعادة التشغيل
    if (input.requestId && (dataRef.current.customerSettlements || []).some((x: any) => x.requestId === input.requestId)) {
      appAlert('التسوية دي اتسجلت بالفعل — ما اتسجلتش مرة تانية.');
      return false;
    }
    const v = validateSettlement(input);
    if (!v) return false;
    const now = new Date().toISOString();
    const row: CustomerSettlement = {
      id: generateId(), customerId: v.customer.id, customerName: v.customer.name,
      amount: v.amount, date: v.date, notes: String(input.notes || ''),
      createdAt: now, updatedAt: now,
      ...(input.requestId ? { requestId: input.requestId } : {}),
      ...(v.invoice ? { invoiceId: v.invoice.id, invoiceNumber: String(v.invoice.number ?? '') } : {}),
      ...(v.amount > v.balanceBefore + 0.005 ? { overBalanceConfirmed: true } : {})
    };
    const nextSettlements = [...(dataRef.current.customerSettlements || []), row];
    const invoices = v.invoice
      ? syncInvoicesAfterCollections(dataRef.current.collections || [], new Set([v.invoice.id]), undefined, nextSettlements)
      : dataRef.current.invoices;
    const saved = persist({ ...dataRef.current, customerSettlements: nextSettlements, invoices });
    if (!saved) return false;
    auditChecked('create', 'customerSettlement', row.id,
      `تسوية عميل «${v.customer.name}» ${v.amount}: الرصيد ${v.balanceBefore} ← ${v.balanceAfter} (خصم مديونية، مش تحصيل نقدي)`,
      { amount: v.amount, party: v.customer.name, effectDate: v.date });
    return true;
  };

  const updateCustomerSettlement = (id: string, input: Omit<CustomerSettlement, 'id' | 'createdAt' | 'updatedAt'>): boolean => {
    const target: any = (dataRef.current.customerSettlements || []).find((x: any) => x.id === id);
    if (!target) { appAlert('التسوية مش موجودة — يمكن اتحذفت. حدّث الصفحة.'); return false; }
    const v = validateSettlement(input, id);
    if (!v) return false;
    const balanceWithOld = roundMoney(customerBalance(String(target.customerId), dataRef.current));
    const row: CustomerSettlement = {
      ...target, customerId: v.customer.id, customerName: v.customer.name,
      amount: v.amount, date: v.date, notes: String(input.notes || ''),
      updatedAt: new Date().toISOString(),
      invoiceId: v.invoice ? v.invoice.id : undefined,
      invoiceNumber: v.invoice ? String(v.invoice.number ?? '') : undefined,
      overBalanceConfirmed: v.amount > v.balanceBefore + 0.005 ? true : undefined
    };
    const nextSettlements = (dataRef.current.customerSettlements || []).map((x: any) => x.id === id ? row : x);
    const affectedInv = new Set([target.invoiceId, v.invoice?.id].filter(Boolean).map(String));
    const invoices = affectedInv.size
      ? syncInvoicesAfterCollections(dataRef.current.collections || [], affectedInv, undefined, nextSettlements)
      : dataRef.current.invoices;
    const saved = persist({ ...dataRef.current, customerSettlements: nextSettlements, invoices });
    if (!saved) return false;
    auditChecked('update', 'customerSettlement', id,
      `تعديل تسوية عميل «${v.customer.name}»: المبلغ ${Number(target.amount) || 0} ← ${v.amount}، التاريخ ${target.date} ← ${v.date}، الرصيد ${balanceWithOld} ← ${v.balanceAfter}`,
      { amount: v.amount, party: v.customer.name, effectDate: v.date });
    return true;
  };

  const deleteCustomerSettlement = (id: string): boolean => {
    const target: any = (dataRef.current.customerSettlements || []).find((x: any) => x.id === id);
    if (!target) return false;
    const balanceBefore = roundMoney(customerBalance(String(target.customerId), dataRef.current));
    const balanceAfter = roundMoney(balanceBefore + (Number(target.amount) || 0));
    if (!appConfirm(
      `⚠️ حذف تسوية عميل\n\nتسوية ${Number(target.amount) || 0} للعميل «${target.customerName || ''}» بتاريخ ${target.date}.\n`
      + `رصيده هيرجع من ${balanceBefore} إلى ${balanceAfter}.\nهل أنت متأكد؟`)) return false;
    const nextSettlements = (dataRef.current.customerSettlements || []).filter((x: any) => x.id !== id);
    const invoices = target.invoiceId
      ? syncInvoicesAfterCollections(dataRef.current.collections || [], new Set([String(target.invoiceId)]), undefined, nextSettlements)
      : dataRef.current.invoices;
    const saved = persist({ ...dataRef.current, customerSettlements: nextSettlements, invoices });
    if (!saved) return false;
    auditChecked('delete', 'customerSettlement', id,
      `حذف تسوية عميل «${target.customerName || ''}» ${Number(target.amount) || 0}: الرصيد ${balanceBefore} ← ${balanceAfter}`,
      { amount: Number(target.amount) || 0, party: target.customerName || '', effectDate: String(target.date || '') });
    return true;
  };

  // ── المصروفات: تنقص صافي الربح في كل الصفحات من مصدر حساب واحد ──
  const addExpense = (e: Omit<Expense, 'id' | 'createdAt'>): boolean => {
    const v = validateExpense(e);
    if (!v.ok) { appAlert(v.error); return false; }
    if (!requireDate(v.value.date, 'المصروف')) return false;
    const row: Expense = { id: generateId(), ...v.value, ...((e as any).requestId ? { requestId: String((e as any).requestId) } : {}), createdAt: new Date().toISOString() };
    const saved = persist({ ...dataRef.current, expenses: [...(dataRef.current.expenses || []), row] });
    if (saved) auditChecked('create', 'expense', row.id,
      `مصروف ${row.category} ${row.amount}`, { amount: row.amount, direction: 'out', effectDate: row.date });
    return saved;
  };

  const updateExpense = (id: string, e: Omit<Expense, 'id' | 'createdAt'>): boolean => {
    const target = (dataRef.current.expenses || []).find(x => x.id === id);
    if (!target) return false;
    const v = validateExpense(e);
    if (!v.ok) { appAlert(v.error); return false; }
    if (!requireDate(v.value.date, 'المصروف', { unchangedFrom: target.date })) return false;
    const expenses = (dataRef.current.expenses || []).map(x => x.id === id ? { ...x, ...v.value } : x);
    const saved = persist({ ...dataRef.current, expenses });
    if (saved) auditChecked('update', 'expense', id,
      `تعديل مصروف ${v.value.category} ${target.amount} ← ${v.value.amount}`,
      { amount: v.value.amount, direction: 'out', effectDate: v.value.date });
    return saved;
  };

  const deleteExpense = (id: string): boolean => {
    const target = (dataRef.current.expenses || []).find(x => x.id === id);
    if (!target) return false;
    if (!appConfirm(`حذف مصروف «${target.category}» بمبلغ ${target.amount}؟`)) return false;
    const saved = persist({
      ...dataRef.current,
      expenses: (dataRef.current.expenses || []).filter(x => x.id !== id)
    });
    if (saved) auditChecked('delete', 'expense', id,
      `حذف مصروف ${target.category} ${target.amount}`,
      { amount: target.amount, direction: 'out', effectDate: target.date });
    return saved;
  };

  // Returns - restore stock + تكلفة من الفاتورة الأصلية (ليس سعر اليوم)

  /**
   * 1.7.48 (قرار المالك ٢٩ ديسمبر — يلغي قرار ١٣/١٤ ديسمبر «مايتحذفش/مفيش
   * تعديل»): سحب أثر مرتجع عميل ساري بالكامل من حالة معطاة **بلا حفظ** —
   * أساس الحذف (حفظ الحالة المسحوبة) والتعديل (سحب ثم تطبيق الجديد بمسار
   * addReturn نفسه على الحالة المسحوبة، فالتحقق/السقوف/التسعير/الكاش كلها
   * تُحسب والقديم خارج الحساب، والفرق وحده هو اللي بيتحرك).
   * نفس حرّاس الإلغاء: مخزون غير كافٍ أو جزء من بضاعة المرتجع اتباع بعدها
   * (طبقته اتستهلكت جزئيًا) = رفض مسمّى، بلا تبديل طبقات بضاعة تانية.
   */
  const withdrawCustomerReturn = (state: AppData, ret: Return, verb: string, movementNote: string):
    { products: any[]; stockMovements: any[]; inventoryLayers: InventoryLayer[]; returns: Return[]; invoices: any[] } | null => {
    const needed = new Map<string, { qty: number; name: string }>();
    for (const item of ret.items || []) {
      const prev = needed.get(item.productId);
      needed.set(item.productId, { qty: (prev?.qty || 0) + (Number(item.quantity) || 0), name: prev?.name || item.productName });
    }
    const recordedRestored = (ret as any).restoredLayerQtyByProduct as Record<string, number> | undefined;
    for (const [productId, need] of needed) {
      const product = (state.products || []).find((x: any) => x.id === productId);
      const available = product?.currentStock ?? 0;
      const effectiveNeed = recordedRestored
        ? Math.min(need.qty, Number(recordedRestored[productId]) || 0)
        : need.qty;
      if (effectiveNeed > 0.00001 && available < effectiveNeed - 0.00001
        && !returnWithdrawalCovered(state, ret, productId, need.qty, effectiveNeed, available)) {
        appAlert(`لا يمكن ${verb} المرتجع: المخزون الحالي للصنف "${need.name}" هو ${available} أقل من المطلوب ${effectiveNeed} (مجموع سطور المرتجع) وطبقة المرتجع/الفائض ما يغطوش الفرق — جزء من البضاعة المرتجعة اتباع بعد المرتجع أو فيه تناقض رصيد/طبقات محتاج جرد صريح قبل التصحيح.`);
        return null;
      }
      const remainingRet = (state.inventoryLayers || [])
        .filter((l: any) => l.productId === productId && l.receiptId === 'ret-' + ret.id)
        .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
      const restoredQty = recordedRestored && Object.prototype.hasOwnProperty.call(recordedRestored, productId)
        ? Number(recordedRestored[productId]) || 0 : null;
      const partiallyConsumed = restoredQty != null
        ? remainingRet < restoredQty - 0.00001
        : (remainingRet > 0.00001 && remainingRet < need.qty - 0.00001);
      if (partiallyConsumed) {
        appAlert(
          `لا يمكن ${verb} المرتجع: جزء من بضاعة «${need.name}» المرتجعة اتباع بعد المرتجع `
          + `(باقي من طبقة المرتجع ${Math.round(remainingRet * 100) / 100} من ${restoredQty ?? need.qty}). `
          + 'العملية دلوقتي هتبدّل طبقات بضاعة تانية وتضيّع فرق قيمتها من المخزون. '
          + 'التصحيح: سجّل الفرق مستندًا جديدًا (مرتجع/فاتورة) بقيمته.'
        );
        return null;
      }
    }
    let products = [...(state.products || [])];
    const movements = [...(state.stockMovements || [])];
    let layers: InventoryLayer[] = (state.inventoryLayers || []).map((l: any) => ({ ...l }));
    const now = new Date().toISOString();
    for (const item of ret.items || []) {
      products = products.map((x: any) => (
        x.id === item.productId ? { ...x, currentStock: x.currentStock - item.quantity } : x
      ));
      const returnTag = 'ret-' + ret.id;
      let need = Number(item.quantity) || 0;
      layers = layers.map(l => {
        if (need <= 0.00001 || l.productId !== item.productId || l.receiptId !== returnTag || l.quantity <= 0) return l;
        const take = Math.min(l.quantity, need);
        need -= take;
        return { ...l, quantity: l.quantity - take };
      });
      if (need > 0.00001 && !recordedRestored) {
        const anyRetLayer = layers.some(l => l.productId === item.productId && l.receiptId === returnTag && l.quantity > 0.00001);
        if (!anyRetLayer) consumeLayers(layers, item.productId, need);
      }
      movements.push({
        id: generateId(), createdAt: now,
        productId: item.productId, productName: item.productName,
        type: 'out', quantity: item.quantity,
        reference: ret.id + '-REV', date: localDateString(), notes: movementNote
      } as any);
    }
    const returnsAfter = (state.returns || []).filter((r: any) => r.id !== ret.id);
    return {
      products, stockMovements: movements,
      inventoryLayers: layers.filter(l => Number(l.quantity) > 0.00001),
      returns: returnsAfter as Return[],
      invoices: ret.invoiceId
        ? syncInvoicesAfterCollections(state.collections || [], new Set([String(ret.invoiceId)]), returnsAfter as any[])
        : state.invoices
    };
  };

  const addReturn = (r: Omit<Return, 'id' | 'createdAt' | 'totalCost'>, options?: {
    requestId?: string;
    /** 1.7.48: استبدال مرتجع قائم (تعديل) — نفس المعرّف والإنشاء، وتدقيق قبل/بعد */
    replaceReturnId?: string; replaceCreatedAt?: string; replaceDate?: string;
    replaceCustomerId?: string; replaceProductIds?: string[];
    auditBefore?: { total: number; refundAmount: number; customerName: string };
  }): boolean => {
    // دوسة مزدوجة على «حفظ المرتجع» كانت بتعمل مرتجعين ومخزون يتضاعف.
    // المفتاح لا يُستهلك إلا بعد نجاح الحفظ (نفس قاعدة الفواتير).
    // B5/U-086: تكرار المرتجع لا يرجع نجاحًا صامتًا، ويُفحص ضد المحفوظ
    // (requestId محفوظ على المرتجع) فلا يعدّي بعد إعادة تشغيل.
    if (options?.requestId && (usedReturnRequestIds.has(options.requestId)
      || (dataRef.current.returns || []).some((r: any) => r.requestId === options.requestId))) {
      appAlert('المرتجع ده اتسجل بالفعل — الطلب ده اتنفّذ قبل كده، ومفيش مرتجع تاني اتسجل. راجع قايمة المرتجعات.');
      return false;
    }
    // R31 (A-06): مرتجع بتاريخ فاسد مايتحفظش
    const returnDate = requireDate(r.date, 'المرتجع', options?.replaceReturnId ? { unchangedFrom: options.replaceDate } : undefined);
    if (!returnDate) return false;
    // F-9 (R37): مرتجع بكمية صفر كان بيتقبل ⇒ مرتجع بلا بضاعة ولا أثر
    for (const it of (r.items || []) as any[]) {
      if (!Number.isFinite(Number(it.quantity)) || Number(it.quantity) <= 0) {
        appAlert(`المرتجع: كمية "${it.productName}" لازم تكون أكبر من صفر.`);
        return false;
      }
    }
    // A-09 (R36): مبلغ المرتجع والمسترد بخانتين عشريتين بس
    for (const [label, val] of [['إجمالي المرتجع', (r as any).total], ['المبلغ المسترد للعميل', (r as any).refundAmount]] as const) {
      if (val != null && hasTooManyDecimals(val)) {
        appAlert(`${label} بخانتين عشريتين بس.`);
        return false;
      }
    }
    // B5/U-036/U-101 + مراجعة 1.7.46: عميل/صنف شبح وحدود البرنامج في المتجر
    {
      const retCustomer = (dataRef.current.customers || []).find((x: any) => x.id === r.customerId);
      if (!retCustomer) {
        appAlert('عميل المرتجع مش موجود في القايمة — اختار عميلًا صحيحًا. لن يُحفظ مرتجع لعميل شبح.');
        return false;
      }
      if (moneyOverLimit((r as any).total) || moneyOverLimit((r as any).refundAmount)) {
        appAlert(moneyLimitMessage('إجمالي المرتجع', (r as any).total));
        return false;
      }
      for (const it of (r.items || []) as any[]) {
        if (qtyOverLimit(it.quantity)) {
          appAlert(`«${it.productName}»: الكمية (${it.quantity}) أكبر من الحد المسموح (${MAX_QUANTITY}). راجع الرقم — غالباً فيه صفر زيادة.`);
          return false;
        }
        const lineValue = (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0);
        if (moneyOverLimit(it.unitPrice) || moneyOverLimit(lineValue) || moneyOverLimit(it.total)) {
          appAlert(moneyLimitMessage(`سعر/قيمة «${it.productName}»`, moneyOverLimit(it.unitPrice) ? it.unitPrice : lineValue));
          return false;
        }
      }
      if (retCustomer && isInactiveCustomer(retCustomer)
        && !(options?.replaceReturnId && options.replaceCustomerId === retCustomer.id)) {
        appAlert(`العميل "${retCustomer.name}" موقوف — مش ينفع يتسجل له مرتجع. شغّله الأول وبعدها سجّل المرتجع.`);
        return false;
      }
      if (retCustomer) r = { ...r, customerName: retCustomer.name };
      for (const it of (r.items || []) as any[]) {
        const product = (dataRef.current.products || []).find((x: any) => x.id === it.productId);
        if (!product) {
          appAlert(`صنف المرتجع «${it.productName || it.productId}» مش موجود في القايمة — اختار صنفًا صحيحًا. لن يُحفظ مرتجع بصنف شبح.`);
          return false;
        }
        if (isInactiveRow(product)
          && !(options?.replaceReturnId && (options.replaceProductIds || []).includes(product.id))) {
          appAlert(`الصنف "${product.name}" موقوف — مش ينفع يتسجل في مرتجع جديد. شغّله الأول.`);
          return false;
        }
      }
    }
    const invoice = r.invoiceId ? dataRef.current.invoices.find(i => i.id === r.invoiceId) : null;
    // E185: مرتجع على فاتورة عميل تاني كان بيتحفظ على العميل الغلط
    if (invoice && r.customerId && invoice.customerId !== r.customerId) {
      appAlert(`الفاتورة ${invoice.number} للعميل "${invoice.customerName}"، والمرتجع للعميل "${r.customerName}". ما ينفعش ترتجع على عميل تاني.`);
      return false;
    }

    // AGP-101 (P-049 / A-16): مرتجع بلا بنود كان بيمر من المتجر (حلقة الكمية على
    // قائمة فاضية) ⇒ مرتجع بإجمالي صفر ومخزون ما بيتحركش ورقم في الكشف.
    if (!Array.isArray(r.items) || r.items.length === 0) {
      appAlert('المرتجع لازم يكون فيه بند واحد على الأقل — مفيش حفظ لمرتجع فاضي.');
      return false;
    }
    // مرتجع بلا ربط بفاتورة: سقوف صارمة ثم تأكيد يسمّي القيمة والكاش.
    // B2 (U-028): القيمة بسقف **التاريخي الصافي بعد خصم الفواتير** مجمّعًا لكل
    // صنف (لا سعر اليوم ولا قيمة قبل الخصم ولا بندًا بندًا)، والكاش بسقف
    // **المدفوع فعلًا** لا المشتريات — عميل ما دفعش ما يستردش كاشًا.
    if (!invoice) {
      // 1.7.46 (قاعدة المالك لكل البرامج): غير المرتبط لا يُحفظ بسعر فارغ/
      // صفر/غير صالح — السعر من آخر فاتورة بيع للعميل معروضًا قبل الحفظ
      // للتأكيد/التعديل، وبلا فاتورة سابقة القيمة اليدوية إجبارية. الرفض في
      // المتجر نفسه فلا مسار API/مزامنة يتجاوزه (كان الصفر بيحفظ).
      for (const it of (r.items || []) as any[]) {
        const price = Number(it.unitPrice);
        if (!Number.isFinite(price) || price <= 0 || hasTooManyDecimals(price)) {
          appAlert(`سعر وحدة «${it.productName}» مطلوب في المرتجع غير المرتبط بفاتورة — اكتب القيمة يدويًا (رقم أكبر من صفر بخانتين عشريتين)، ولن يُحفظ المرتجع من دونها.`);
          return false;
        }
      }
      const qtyTotal = (r.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
      // حدّ تاريخ المرتجع: فاتورة بعده لا تصنع تاريخًا ولا سقفًا ولا تكلفة
      const custInv = (dataRef.current.invoices || []).filter((inv: any) =>
        inv && inv.customerId === r.customerId && inv.dataDamaged !== true
        && String(inv.date || '').slice(0, 10) <= returnDate);
      const hasSaleHistory = (productId: string) =>
        custInv.some((inv: any) => (inv.items || []).some((ii: any) => ii.productId === productId));
      const prevReturns = (dataRef.current.returns || []).filter((x: any) =>
        x && x.customerId === r.customerId && !x.cancelledAt && x.dataDamaged !== true);
      const purchasedValue = custInv.reduce((sum: number, inv: any) => sum + (Number(inv.total) || 0), 0);
      const returnedValue = prevReturns.reduce((sum: number, x: any) => sum + (Number(x.total) || 0), 0);
      const remainingValue = Math.max(0, purchasedValue - returnedValue);
      for (const cap of unlinkedReturnCaps(custInv, prevReturns, r.items as any, returnDate)) {
        // 1.7.46: صنف مالوش أي فاتورة بيع سابقة للعميل — مفيش سقف تاريخي
        // يقاس عليه؛ القيمة اليدوية الإجبارية (فحصها فوق) + تأكيد صاحب
        // المحل الصريح تحت هما الحكم، وسقف الكاش بالمدفوع فعلًا باقٍ.
        // أما تاريخ موجود ومستهلك فالسقوف كما هي بلا استثناء.
        if (!hasSaleHistory(cap.productId)) continue;
        if (cap.requestedQty > cap.availableQty + 0.00001) {
          appAlert(
            `مرتجع بدون فاتورة: "${cap.name}" بكمية ${cap.requestedQty} والعميل "${r.customerName}" `
            + `مشترياته المسجّلة المتاحة ${cap.availableQty} بس (مجموع سطور المرتجع). الطلب ده فوق سقف المرتجع غير المربوط — `
            + `محتاج موافقة صاحب المحل، مش تأكيد الموظف.`
          );
          return false;
        }
        if (cap.requestedValue > cap.maxValue + 0.005) {
          appAlert(
            `مرتجع بدون فاتورة: قيمة "${cap.name}" في المرتجع ${cap.requestedValue.toFixed(2)} ${getDisplayCurrency()}، `
            + `وأقصى قيمة تاريخية صافية للكمية دي (بعد خصم فواتيرها، مجموع سطور الصنف) ${cap.maxValue.toFixed(2)} ${getDisplayCurrency()}. `
            + `السقف سعر الصنف التاريخي نفسه مش سعر اليوم ولا إجمالي مشترياته — الطلب ده محتاج موافقة صاحب المحل.`
          );
          return false;
        }
      }
      const pricedItemsTotal = (r.items || []).reduce((sum, it: any) =>
        sum + (Number(it.total) || (Number(it.unitPrice) || 0) * (Number(it.quantity) || 0)), 0);
      const value = Math.max(Number(r.total) || 0, pricedItemsTotal);
      const cash = Number((r as any).refundAmount) || 0;
      // سقف القيمة المتبقية على البنود ذات التاريخ بس؛ بلا تاريخ قيمته
      // اليدوية المؤكدة من صاحب المحل (وإلا ما حفظش أبدًا بلا مشتريات)
      const historyValue = (r.items || []).filter((it: any) => hasSaleHistory(it.productId))
        .reduce((sum: number, it: any) => sum + (Number(it.total) || (Number(it.unitPrice) || 0) * (Number(it.quantity) || 0)), 0);
      if (historyValue > remainingValue + 0.005) {
        appAlert(
          `مرتجع بدون فاتورة بقيمة ${value.toFixed(2)}، ` +
          `وقيمة مشتريات العميل "${r.customerName}" الصافية المتاحة ${remainingValue.toFixed(2)} ${getDisplayCurrency()}. ` +
          `الطلب ده محتاج موافقة صاحب المحل.`
        );
        return false;
      }
      if (cash > 0) {
        const customer = (dataRef.current.customers || []).find((c: any) => c.id === r.customerId)
          || { id: r.customerId, name: r.customerName, openingBalance: 0 };
        const avail = cashRefundAvailability(customer as any, dataRef.current, value);
        if (cash > avail.available + 0.005) {
          appAlert(
            `مرتجع بدون فاتورة: المسترد النقدي ${cash.toFixed(2)} أكبر من الكاش المتاح من المدفوع فعلًا: ` +
            `المدفوع فعلًا ${avail.paidActual.toFixed(2)}، وكاش خرج قبل كده ${avail.cashOutBefore.toFixed(2)} — المتاح ${avail.available.toFixed(2)}. ` +
            `الكاش مايتعدّاش المدفوع فعلًا لا المشتريات — الزيادة تتسجّل رصيد للعميل مش كاش.`
          );
          return false;
        }
      }
      const noHistory = (r.items || []).filter((it: any) => !hasSaleHistory(it.productId))
        .map((it: any) => it.productName);
      const priceLines = (r.items || []).map((it: any) =>
        `${it.productName} × ${it.quantity} بإجمالي حاكم ${(Number(it.total) || Number(it.unitPrice) * Number(it.quantity)).toFixed(2)} (سعر وحدة تقريبي ${Number(it.unitPrice).toFixed(2)})` +
        (it.priceSourceInvoiceNumber
          ? ` (من آخر فاتورة بيع للعميل ${it.priceSourceInvoiceNumber}${it.priceSourceDate ? ` — ${it.priceSourceDate}` : ''})`
          : hasSaleHistory(it.productId) ? ' (قيمة مؤكدة/معدّلة من صاحب المحل)' : ' (قيمة يدوية — بلا فاتورة سابقة)'));
      const msg = `مرتجع بدون فاتورة: ${qtyTotal} وحدة بقيمة ${value.toFixed(2)} ${getDisplayCurrency()}` +
        (cash > 0 ? ` — واسترداد نقدي ${cash.toFixed(2)}.` : '.') +
        `\n${priceLines.join('\n')}` +
        `\nالمخزون هيزيد ${qtyTotal}، ورصيد العميل هينزل ${value.toFixed(2)}.` +
        (noHistory.length ? `\nالعميل ده مالوش مشتريات مسجّلة من: ${noHistory.join('، ')} — القيمة يدوية من صاحب المحل وتكلفتها غير معروفة.` : '') +
        '\n\nموافق يعني الحفظ.';
      if (!appConfirm(msg)) return false;
    }

    // سقف الكمية في المتجر مش في الشاشة: الشاشة كانت بتمنع، والمتجر كان بيقبل
    // مرتجع ٩٩ من فاتورة فيها ٢ (والمخزون يتضخّم). الحساب من البيانات نفسها:
    // كمية الفاتورة ناقص اللي اترجع منها قبل كده.
    if (invoice) {
      const alreadyReturned = new Map<string, number>();
      for (const prev of dataRef.current.returns || []) {
        if (!prev || prev.invoiceId !== invoice.id || (prev as any).dataDamaged === true) continue;
        if (prev.cancelledAt) continue; // الملغي مابيحسبش من الكمية المرتجعة
        for (const it of prev.items || []) {
          alreadyReturned.set(it.productId, (alreadyReturned.get(it.productId) || 0) + (Number(it.quantity) || 0));
        }
      }
      // E185: التجميع لكل صنف قبل المقارنة — سطرين (2+2) على فاتورة 2 وحدة
      // كانوا بيعدّوا سطر سطر ويطلع إشعار 400 على فاتورة 200.
      const wanted = new Map<string, number>();
      for (const item of r.items || []) {
        wanted.set(item.productId, (wanted.get(item.productId) || 0) + (Number(item.quantity) || 0));
      }
      for (const [productId, qty] of wanted) {
        const item = { productId, productName: (r.items || []).find(x => x.productId === productId)?.productName || '' };
        const sold = (invoice.items || [])
          .filter(ii => ii.productId === item.productId)
          .reduce((sum, ii) => sum + (Number(ii.quantity) || 0), 0);
        const done = alreadyReturned.get(item.productId) || 0;
        if (qty > sold - done + 0.00001) {
          const product = dataRef.current.products.find(p => p.id === item.productId);
          appAlert(
            `لا يمكن ترجيع ${qty} من "${product?.name || item.productName}": ` +
            `الفاتورة ${invoice.number} فيها ${sold}` +
            (done > 0 ? `، واترجع منها ${done} قبل كده` : '') + '.'
          );
          return false;
        }
      }
    }

    // تسعير البنود من الفاتورة الأصلية — نفس دالة الشاشة (E26)
    // AGP-083 (r52): مرتجع بتاريخ قبل فاتورته كان بيتقبل ⇒ ربح الفترة السابقة
    // سالب بلا بيع والكشوف ما بتتجمعش. الترتيب الزمني قاعدة.
    // B5/U-055: الفحص كان يشترط ISO فيُخترق بالسلاش — المقارنة بالمطبّع
    const invoiceDateNorm = invoice ? normalizeDateStr((invoice as any).date) : null;
    if (invoice && invoiceDateNorm && returnDate < invoiceDateNorm) {
      appAlert(
        `تاريخ المرتجع (${returnDate}) قبل تاريخ الفاتورة ${String((invoice as any).number || '')} `
        + `(${invoiceDateNorm}). المرتجع لازم يكون في نفس يوم الفاتورة أو بعده.`
      );
      return false;
    }
    // B2 (U-018/U-022/U-100): السابق المجمّع لكل سطر (شامل القديم بلا فهرس)
    // بيتمرّر للتسعير نفسه، فالشقيق في نفس النموذج والسابق واللي بيقفل السطر
    // بيتقفّلوا ترتيبيًا في مصدر واحد — مفيش قصّ/تقفيل تاني في المتجر يختلف
    // عن معاينة الشاشة.
    const returned = invoice ? returnedByLine(invoice, dataRef.current.returns as any) : new Map();
    const priced = priceReturnItems(r.items, invoice, dataRef.current.products, {
      alreadyReturnedByLine: new Map([...returned.entries()].map(([idx, v]: any) => [idx, v.value])),
      alreadyReturnedQtyByLine: new Map([...returned.entries()].map(([idx, v]: any) => [idx, v.qty])),
      // 1.7.46: تكلفة غير المرتبط من سطور بيع العميل نفسه
      ...(!invoice ? {
        customerInvoices: (dataRef.current.invoices || []).filter((inv: any) =>
          inv && inv.customerId === r.customerId && inv.dataDamaged !== true
          && String(inv.date || '').slice(0, 10) <= returnDate),
        priorReturns: (dataRef.current.returns || []).filter((x: any) =>
          x && x.customerId === r.customerId && !x.cancelledAt && x.dataDamaged !== true),
        asOfDate: returnDate
      } : {})
    });
    const pricedItems = priced.pricedItems;
    // سقف كمية كل سطر بعينه: فوق سطر مستنفد يترفض ولو إجمالي الصنف لسه فيه
    // متاح على سطر تاني (سطرين بسعرين)، والشقيق بيتحسب مع شقيقه.
    if (invoice) {
      const wantedByLine = new Map<number, number>();
      for (const it of pricedItems as any[]) {
        if (it.lineIndex == null) continue;
        wantedByLine.set(it.lineIndex, (wantedByLine.get(it.lineIndex) || 0) + (Number(it.quantity) || 0));
      }
      for (const [idx, qty] of wantedByLine) {
        const lineQty = Number((invoice.items || [])[idx]?.quantity) || 0;
        const done = returned.get(idx)?.qty || 0;
        if (qty > lineQty - done + 0.00001) {
          const name = (pricedItems as any[]).find((x: any) => x.lineIndex === idx)?.productName || '';
          appAlert(
            `لا يمكن ترجيع ${qty} من "${name}" من سطر الفاتورة ${invoice.number}: ` +
            `السطر فيه ${lineQty}` + (done > 0 ? `، واترجع منه ${done} قبل كده` : '') +
            ` — المتاح من السطر ده ${Math.max(0, lineQty - done)}.`
          );
          return false;
        }
      }
    }
    const itemsForSave = pricedItems;
    const total = priced.total;
    const totalCost = priced.totalCost;
    // P-021: اختلاف المطلوب عن المسعّر من الفاتورة يُعلن لا يُسكت عنه.
    const requestedTotal = Number((r as any).total) || 0;
    // B5/U-091: تنبيه التسعير بعد نجاح الحفظ — كان يسبق رفض المسترد/الحفظ
    // فيسمع الموظف «المسجَّل كذا» ثم «مش محفوظ».
    const pricingNote = (invoice && requestedTotal > 0 && Math.abs(requestedTotal - total) > 0.05)
      ? `المرتجع اتسجل واتسعّر من الفاتورة: اللي طلبته ${requestedTotal} والمسجَّل ${total}. `
        + 'الفرق لأن سعر الفاتورة بعد الخصم هو الأساس — راجع القيمة قبل ما تسلّم كاش.'
      : null;
    const refundRaw = Number(r.refundAmount ?? 0);
    if (Number.isFinite(refundRaw) && refundRaw > total + 0.005) {
      const invDiscount = invoice ? Number((invoice as any).discount) || 0 : 0;
      const discountNote = invDiscount > 0
        ? ` الفاتورة عليها خصم ${invDiscount}، فإجمالي المرتجع الصح بعد الخصم ${total} والفرق ${Math.round((refundRaw - total) * 100) / 100}.`
        : '';
      appAlert(`المبلغ المسترد (${refundRaw}) أكبر من إجمالي المرتجع (${total}).${discountNote} صحّح المبلغ أولاً.`);
      return false;
    }
    if (!Number.isFinite(refundRaw) || refundRaw < 0) {
      appAlert(`المبلغ المسترد (${String((r as any).refundAmount)}) غير صالح — لازم رقم من صفر لإجمالي المرتجع.`);
      return false;
    }
    const refundAmount = refundRaw > 0 ? Math.min(refundRaw, total) : 0;
    // B2 (U-028/U-051): سقف كاش واحد للمربوط وغير المرتبط من المدفوع فعلًا
    // (مقدمة تنفع، مشتريات بلا دفع ما تنفعش، وكاش ملغي غير مردود يتخصم).
    if (refundAmount > 0) {
      const customer = (dataRef.current.customers || []).find((c: any) => c.id === r.customerId)
        || { id: r.customerId, name: r.customerName, openingBalance: 0 };
      const avail = cashRefundAvailability(customer as any, dataRef.current, total);
      if (refundAmount > avail.available + 0.005) {
        appAlert(
          `المسترد النقدي (${refundAmount}) أكبر من الكاش المتاح من المدفوع فعلًا` +
          (invoice ? ` على الفاتورة ${String((invoice as any).number || '')}` : '') + `: ` +
          `المحصَّل/المدفوع فعلًا ${avail.paidActual}` +
          (avail.cashOutBefore > 0 ? `، وكاش خرج قبل كده ${avail.cashOutBefore}` : '') +
          ` — المتاح ${avail.available}. ` +
          'الزيادة تتسجّل رصيد للعميل مش كاش، أو خلّي المسترد صفر.'
        );
        return false;
      }
    }

    const ret: Return = {
      ...r,
      date: returnDate, // B5/U-055: المستند بالتاريخ المطبّع لا الخام
      items: itemsForSave,
      total,
      totalCost,
      refundAmount,
      requestId: options?.requestId,
      id: options?.replaceReturnId || generateId(),
      createdAt: options?.replaceCreatedAt || new Date().toISOString()
    };

    let products = [...dataRef.current.products];
    const movements = [...dataRef.current.stockMovements];
    const returnTrimNotes: string[] = [];
    let layers: InventoryLayer[] = (dataRef.current.inventoryLayers || []).map(l => ({ ...l }));

    for (const item of pricedItems) {
      const product = dataRef.current.products.find(p => p.id === item.productId);
      let newStock = 0;
      products = products.map(p => {
        if (p.id === item.productId) {
          newStock = p.currentStock + item.quantity;
          return { ...p, currentStock: newStock };
        }
        return p;
      });
      // البضاعة الراجعة تعود بطبقة تكلفتها الأصلية — لا بسعر اليوم.
      // C-03 (R38): تاريخ الطبقة كان **تاريخ المرتجع**، فالوحدات اللي خرجت في
      // فاتورة قديمة بترجع كأنها دخلت المخزون النهارده ⇒ بتتقري كأحدث طبقة
      // (آخر الترتيب) والتكلفة بتتوزّع غلط على البيوع اللي بعدها. الصح إنها
      // ترجع بتاريخ **البيع** اللي خرجت فيه (تاريخ الفاتورة المرتبطة)، وبلا
      // فاتورة مرتبطة نستخدم تاريخ المرتجع.
      const linkedInvoiceDate = (() => {
        const inv = (dataRef.current.invoices || []).find((i: any) => i.id === (r as any).invoiceId);
        return inv ? (normalizeDateStr((inv as any).date) || '') : '';
      })();
      restoreLayer(layers, item, linkedInvoiceDate || returnDate, 'ret-' + ret.id, product?.purchasePrice);
      // E201: الباب الخامس للطبقات الشبحية. بيع مسموح بلا رصيد (3 من صفر ⇒ رصيد -3
      // وتقييم 0 صح) ثم مرتجع العميل للـ3 ⇒ الرصيد 0 والطبقات 3×60 = تقييم 180
      // لبضاعة مش على الرف، والبيعة اللي بعدها تاخد تكلفة مخترعة. بنطابق الطبقات
      // بالرصيد الفعلي بعد كل مرتجع (نفس trimPhantomLayers بتاعة الاستلام والجرد).
      const trimmedRet = trimPhantomLayers(layers, item.productId, Math.max(0, newStock) + layerSurplusBefore(dataRef.current, item.productId), dataRef.current);
      if (trimmedRet.qty > 0.00001) returnTrimNotes.push(trimNote(item.productName, trimmedRet));
      movements.push({
        id: generateId(),
        createdAt: new Date().toISOString(),
        productId: item.productId,
        productName: item.productName,
        type: 'return_in',
        quantity: item.quantity,
        reference: ret.id,
        date: returnDate,
        notes: 'مرتجع بيع'
      });
    }

    // وجه إلغاء المرتجع المختلط: كمية طبقات المرتجع الباقية فعلًا بعد القص،
    // عشان الإلغاء يعرف إن طبقته اتستهلكت جزئيًا فلا يبدّل طبقات غيره.
    {
      const restored: Record<string, number> = {};
      for (const l of layers) {
        if (l.receiptId === 'ret-' + ret.id && Number(l.quantity) > 0.00001)
          restored[l.productId] = Math.round(((restored[l.productId] || 0) + Number(l.quantity)) * 10000) / 10000;
      }
      (ret as any).restoredLayerQtyByProduct = restored;
    }
    if (!confirmTrimUnknown(returnTrimNotes)) return false;
    // M-022: المرتجع بيحرّك الدفعة الزيادة/المتبقي على فاتورته في نفس
    // الحفظة — كان overpaidGap المخزن يفضل قديم والشاشات ما توريهوش.
    const returnsAfterAdd = [...dataRef.current.returns, ret];
    const invoicesAfterReturn = ret.invoiceId
      ? syncInvoicesAfterCollections(dataRef.current.collections || [],
          new Set([String(ret.invoiceId)]), returnsAfterAdd as any[])
      : dataRef.current.invoices;
    const savedReturn = persist({
      ...data,
      returns: returnsAfterAdd,
      invoices: invoicesAfterReturn,
      products,
      stockMovements: movements,
      inventoryLayers: layers
    });
    // U-020: مرتجع عميل فشل حفظه كان بيرجع نجاح، وبيستهلك مفتاح منع
    // التكرار (فإعادة المحاولة بتتبلع)، وبيكتب تدقيق نجاح
    if (!savedReturn) return false;
    if (options?.requestId) usedReturnRequestIds.add(options.requestId);
    if (pricingNote) appAlert(pricingNote);
    // M-003: مرتجع وحداته مجهولة التكلفة — تنبيه صريح، والطبقة رجعت
    // مجهولة مش بسعر اليوم.
    {
      const unknownQty = (pricedItems || []).reduce((s: number, it: any) =>
        s + itemCostDetail(it, dataRef.current.products || []).unknownQty, 0);
      if (unknownQty > 0.00001) {
        appAlert(`تنبيه: ${Math.round(unknownQty * 100) / 100} وحدة من المرتجع تكلفتها غير معروفة — رجعت للمخزون بتكلفة غير معروفة، وقيمة المخزون والربح عليها «غير معروف» لحد تصحيح موثّق من الإعدادات.`);
      }
    }
    // A-21: سطر تدقيق بمبلغ المرتجع والطرف والاتجاه (كان ناقص خالص)
    // 1.7.48: التعديل سطر «update» واحد قبل/بعد — لا سطر إنشاء وهمي.
    if (options?.replaceReturnId && options.auditBefore) {
      addAudit('update', 'return', ret.id,
        `${options.auditBefore.customerName} | تعديل مرتجع: قبل ${options.auditBefore.total} (مسترد نقدي ${options.auditBefore.refundAmount}) ← بعد ${ret.total} (مسترد نقدي ${refundAmount}) | العميل: ${ret.customerName}`,
        { amount: Number(ret.total) || 0, party: ret.customerName, direction: 'out', effectDate: ret.date });
    } else {
      addAudit('create', 'return', ret.id, ret.customerName, { amount: Number(ret.total) || 0, party: ret.customerName, direction: 'out', effectDate: ret.date });
    }
    return true;
  };

  /**
   * إلغاء مرتجع — الصف بيفضل في السجل وموسوم، والحسابات بترجع لحالها.
   *
   * قرار المالك (١٣ ديسمبر، ومنقول للهاتف): المرتجع **مايتحذفش**. الحذف كان بيمسح
   * الصف من السجل، فيضيع سبب التصحيح وأثره. دلوقتي: الصف بيفضل بـ`cancelledAt`
   * و`cancelReason`، والمخزون والطبقات بترجع (البضاعة رجعت للعميل)، ورصيد العميل
   * والأرباح بترجع لأن كل القارئين بيسيبوا الملغي، وحركة مخزون واحدة لكل صنف
   * وسطر تدقيق واحد.
   */
  const cancelReturn = (id: string, reason: string, opts?: { cashReturned?: boolean; cashReturnedAmount?: number }): boolean => {
    const ret = dataRef.current.returns.find(r => r.id === id);
    if (!ret) return false;
    const cashRefund = Number(ret.refundAmount || 0);
    // كاش مسترد في المرتجع: مفيش إلغاء من غير قرار صريح — الإلغاء الصامت
    // كان بيمسح أثر الكاش (لا العميل اللي دفع ولا اللي مدين).
    // U-31: الرد الجزئي صريح بمبلغه؛ بلا مبلغ ولا قرار لا إلغاء
    const cashReturnedAmount = opts?.cashReturnedAmount != null
      ? Number(opts.cashReturnedAmount)
      : (opts?.cashReturned === true ? cashRefund : opts?.cashReturned === false ? 0 : undefined);
    if (cashRefund > 0 && cashReturnedAmount === undefined) {
      appAlert(`المرتجع ده اتدفع فيه ${cashRefund} كاش. حدّد الأول: العميل رجّع المبلغ الكاش؟ — «أيوه»: الكاش يرجع للخزنة والرصيد يتظبط · «لأ»: الكاش يفضل مديونية عليه · أو اكتب المبلغ المردود جزئيًا.`);
      return false;
    }
    if (cashReturnedAmount != null && (!Number.isFinite(cashReturnedAmount)
      || cashReturnedAmount < -0.00001 || cashReturnedAmount > cashRefund + 0.005
      || hasTooManyDecimals(cashReturnedAmount))) {
      appAlert(`المبلغ المردود من الكاش لازم يكون بين صفر و${cashRefund} بخانتين عشريتين.`);
      return false;
    }
    const cashOutstanding = Math.round(Math.max(0, cashRefund - (cashReturnedAmount || 0)) * 100) / 100;
    if (ret.cancelledAt) {
      appAlert('المرتجع ده ملغي بالفعل.');
      return false;
    }
    // AGP-123 (P-072): سبب الإلغاء كان بيقبل فاضي، فالمرتجع بيتلغي بلا سبب
    // والأثر في سجل التدقيق بيقول «غير مذكور» — يعني مفيش تفسير لحركة مخزون.
    const cancelReason = String(reason || '').trim();
    if (!cancelReason) {
      appAlert('سبب إلغاء المرتجع مطلوب — اكتب سببًا قصيرًا قبل الإلغاء.');
      return false;
    }
    // لازم الكميات تكون موجودة في المخزون عشان نرجّعها للعميل
    // AGP-123 (P-072): الفحص كان **لكل سطر** لوحده، فسطرين ٤+٤ على مخزون ٦
    // كانوا بيعدّوا والمخزون بيبقى ٢−. التجميع لكل صنف قبل المقارنة.
    {
      const needed = new Map<string, { qty: number; name: string }>();
      for (const item of ret.items) {
        const q = Number(item.quantity) || 0;
        const prev = needed.get(item.productId);
        needed.set(item.productId, { qty: (prev?.qty || 0) + q, name: prev?.name || item.productName });
      }
      const recordedRestored = (ret as any).restoredLayerQtyByProduct as Record<string, number> | undefined;
      for (const [productId, need] of needed) {
        const product = dataRef.current.products.find(p => p.id === productId);
        const available = product?.currentStock ?? 0;
        // E998: مرتجع من بيع فوق المخزون اتقصّت طبقته شبحيًا (المسجل أقل
        // من الكمية، ممكن صفر) — إلغاؤه بيرجّع الحالة السالبة زي ما كانت
        // بالضبط، فالمطلوب على الرف هو اللي اترجّع فعلاً بس. بالفحص القديم
        // (الكمية كلها) المرتجع الغلط ما يتلغيش ولا الفاتورة تتمسح: فخ.
        const effectiveNeed = recordedRestored
          ? Math.min(need.qty, Number(recordedRestored[productId]) || 0)
          : need.qty;
        if (effectiveNeed > 0.00001 && available < effectiveNeed - 0.00001
          && !returnWithdrawalCovered(dataRef.current, ret, productId, need.qty, effectiveNeed, available)) {
          appAlert(`لا يمكن إلغاء المرتجع: المخزون الحالي للصنف "${need.name}" هو ${available} أقل من المطلوب ${effectiveNeed} (مجموع سطور المرتجع) وطبقة المرتجع/الفائض ما يغطوش الفرق — جزء من البضاعة المرتجعة اتباع بعد المرتجع أو فيه تناقض رصيد/طبقات محتاج جرد صريح قبل التصحيح.`);
          return false;
        }
      }
    }
    // حكم وجه الدفعة الثانية (إلغاء مرتجع مختلط بعد استهلاك جزئي لطبقته):
    // الإلغاء عكسٌ لما أضافه المرتجع للطبقات. لو جزء من طبقة المرتجع اتباع
    // بعدها، إكمال الإلغاء من طبقات غيره (FIFO) بيبدّل بضاعة أحدث بقيمة
    // مختلفة فيختفي فرق القيمة من المخزون بلا قيد ربح يقابله (مقاس: فرق
    // ١١٠ في سيناريو الاستبدال). فالإلغاء ممنوع بعد استهلاك أي جزء من طبقة
    // المرتجع؛ التصحيح بفاتورة بيع جديدة للعميل بقيمة المرتجع، لا بتبديل طبقات.
    {
      const neededByProduct = new Map<string, { qty: number; name: string }>();
      for (const item of ret.items) {
        const prev = neededByProduct.get(item.productId);
        neededByProduct.set(item.productId, {
          qty: (prev?.qty || 0) + (Number(item.quantity) || 0),
          name: prev?.name || item.productName
        });
      }
      const recorded = (ret as any).restoredLayerQtyByProduct as Record<string, number> | undefined;
      for (const [productId, need] of neededByProduct) {
        const remainingRet = (dataRef.current.inventoryLayers || [])
          .filter((l: any) => l.productId === productId && l.receiptId === 'ret-' + ret.id)
          .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
        const restoredQty = recorded && Object.prototype.hasOwnProperty.call(recorded, productId)
          ? Number(recorded[productId]) || 0 : null;
        const partiallyConsumed = restoredQty != null
          ? remainingRet < restoredQty - 0.00001
          : (remainingRet > 0.00001 && remainingRet < need.qty - 0.00001);
        if (partiallyConsumed) {
          appAlert(
            `لا يمكن إلغاء المرتجع: جزء من بضاعة «${need.name}» المرتجعة اتباع بعد المرتجع ` +
            `(باقي من طبقة المرتجع ${Math.round(remainingRet * 100) / 100} من ${restoredQty ?? need.qty}). ` +
            'إلغاؤه دلوقتي هيبدّل طبقات بضاعة تانية ويضيّع فرق قيمتها من المخزون. ' +
            'لو العميل هياخد البضاعة تاني، سجّلها فاتورة بيع جديدة بقيمة المرتجع.'
          );
          return false;
        }
      }
    }
    let products = [...dataRef.current.products];
    const movements = [...dataRef.current.stockMovements];
    // R13: نسخة **عميقة** — consumeLayers بتنقص الطبقة في نفس الكائن، فالنسخة
    // السطحية بتخلي اللقطة/الرجوع ياكل الطبقة (مخزون 10 وطبقات 8 وقيمة 480 بدل 600)
    let layers: InventoryLayer[] = (dataRef.current.inventoryLayers || []).map(l => ({ ...l }));
    const now = new Date().toISOString();

    for (const item of ret.items) {
      products = products.map(p => (
        p.id === item.productId ? { ...p, currentStock: p.currentStock - item.quantity } : p
      ));
      // إلغاء المرتجع بيشيل **طبقة المرتجع نفسه** (receiptId = ret-<id>)، مش أقدم
      // طبقة. قبل كده كان بينادي consumeLayers (ترتيب بالتاريخ) فيسحب طبقة
      // أغلى من طبقة المرتجع ⇒ قيمة المخزون تنقص أكتر من اللازم (١٠ جنيه في
      // سيناريو ٥×٦٠ + ٥×٧٠). لو طبقة المرتجع اتاكلت من بيع بعد كده، الباقي
      // بيتسحب بالأقدم أولاً عشان مجموع الطبقات يفضل = المخزون.
      const returnTag = 'ret-' + ret.id;
      let need = item.quantity;
      layers = layers.map(l => {
        if (need <= 0.00001 || l.productId !== item.productId || l.receiptId !== returnTag || l.quantity <= 0) return l;
        const take = Math.min(l.quantity, need);
        need -= take;
        return { ...l, quantity: l.quantity - take };
      });
      // بلا تبديل طبقات: المسجل (restoredLayerQtyByProduct) يشيل طبقة
      // المرتجع بس ولو أقل من الكمية (قصّ شبحي وقت المرتجع). القديم بلا
      // تسجيل وبلا أي طبقة مرتجع يفضل على FIFO كحل أخير موثق.
      if (need > 0.00001 && !(ret as any).restoredLayerQtyByProduct) {
        const anyRetLayer = layers.some(l => l.productId === item.productId && l.receiptId === returnTag && l.quantity > 0.00001);
        if (!anyRetLayer) consumeLayers(layers, item.productId, need);
      }
      movements.push({
        id: generateId(),
        createdAt: now,
        productId: item.productId,
        productName: item.productName,
        type: 'out',
        quantity: item.quantity,
        reference: ret.id + '-REV',
        date: localDateString(),
        notes: 'إلغاء مرتجع عميل'
      });
    }

    const returnsAfterCancel = dataRef.current.returns.map(r => (
        r.id === id
          ? {
              ...r,
              cancelledAt: now,
              cancelReason,
              // U-31: حالة الكاش صريحة دائمًا بعد الإلغاء — مردود ومستحق،
              // فلا يظهر كمراجعة قديمة عند إعادة الفتح/الاستيراد
              ...(cashRefund > 0 ? {
                cashRefundOutstanding: cashOutstanding,
                cashRefundReturnedAmount: Math.round((cashReturnedAmount || 0) * 100) / 100,
                cashRefundReviewNeeded: false
              } : {})
            }
          : r
      ));
    const cancelWrite = persist({
      ...dataRef.current,
      returns: returnsAfterCancel,
      // M-022: إلغاء المرتجع بيرجّع الدفعة الزيادة/المتبقي لحالهم
      invoices: ret.invoiceId
        ? syncInvoicesAfterCollections(dataRef.current.collections || [],
            new Set([String(ret.invoiceId)]), returnsAfterCancel as any[])
        : dataRef.current.invoices,
      products,
      stockMovements: movements,
      inventoryLayers: layers.filter(l => l.quantity > 0.00001)
    });
    // AGP-123 (P-072): نتيجة persist كانت بتتجاهل والدالة بترجع true دائمًا —
    // يعني إلغاء «ناجح» والورق في الذاكرة بس. النتيجة بترجع زي ما هي.
    if (cancelWrite === false) return false;
    // B5/U-087: التدقيق يسمّي الكاش المستحق وتاريخ أثره يوم الإلغاء
    // (نفس تاريخ سطر الكشف)، لا تاريخ المرتجع الأصلي.
    addAudit('cancel', 'return', id,
      `${ret.customerName} | ${ret.total} | السبب: ${cancelReason}`
      + (cashRefund > 0
        ? (cashOutstanding > 0.005
          ? ` | كاش مسترد ${cashRefund}: رجع ${cashReturnedAmount || 0} ومستحق على العميل ${cashOutstanding} من ${localDateString()}`
          : ` | كاش مسترد ${cashRefund} رجع للخزنة`)
        : ''),
      {
        amount: Number(ret.total) || 0,
        party: ret.customerName || ret.customerId || '',
        direction: 'in',
        effectDate: localDateString()
      });
    return true;
  };

  /**
   * 1.7.48 (قرار المالك ٢٩ ديسمبر — يلغي «المرتجع مايتحذفش» بتاع ١٣ ديسمبر):
   * حذف مرتجع عميل حقيقي: عكس كامل (مخزون/طبقات/حركة عكسية/رصيد/كاش مسترد/
   * مزامنة فاتورة) + سطر تدقيق قبل الحذف بالمبلغ والعميل.
   * الملغي: أثره مسحوب أصلًا وقت الإلغاء، فحذفه حذف سجل فقط بلا عكس تاني —
   * إلا لو عليه كاش غير مردود/قيد مراجعة: الحذف مرفوض لحد الحسم، عشان
   * المديونية ما تتمسحش مع الصف.
   */
  const deleteReturn = (id: string): boolean => {
    const ret = dataRef.current.returns.find(r => r.id === id);
    if (!ret) return false;
    if (ret.cancelledAt) {
      const outstanding = Number((ret as any).cashRefundOutstanding) || 0;
      if (outstanding > 0.005 || (ret as any).cashRefundReviewNeeded === true) {
        appAlert(
          `لا يمكن حذف المرتجع الملغي بتاع "${ret.customerName}" بقيمة ${ret.total}: `
          + (outstanding > 0.005
            ? `عليه كاش مسترد غير مردود ${outstanding} مستحق على العميل — حذفه هيمسح المديونية. `
            : 'كاشه المسترد قيد المراجعة ولسه ما اتحسمش. ')
          + 'احسم الكاش الأول من زرار «مراجعة الكاش الملغي»، وبعدها احذف السجل.'
        );
        return false;
      }
      if (!appConfirm(`حذف سجل المرتجع الملغي بتاع "${ret.customerName}" بقيمة ${ret.total} نهائيًا؟\nأثره ملغي أصلًا ومش محسوب — الحذف للسجل فقط ومفيش أي رقم هيتحرك.`)) return false;
      const returnsAfter = dataRef.current.returns.filter(r => r.id !== id);
      const savedCancelledDelete = persist({
        ...dataRef.current, returns: returnsAfter,
        invoices: ret.invoiceId
          ? syncInvoicesAfterCollections(dataRef.current.collections || [], new Set([String(ret.invoiceId)]), returnsAfter as any[])
          : dataRef.current.invoices
      });
      if (savedCancelledDelete === false) return false;
      addAudit('delete', 'return', id,
        `${ret.customerName} | حذف سجل مرتجع ملغي بقيمة ${ret.total} (مسترد نقدي ${Number(ret.refundAmount) || 0}) — بلا عكس تاني`,
        { amount: Number(ret.total) || 0, party: ret.customerName || '', direction: 'in', effectDate: localDateString() });
      return true;
    }
    if (!appConfirm(
      `حذف مرتجع "${ret.customerName}" بقيمة ${ret.total} نهائيًا؟\n`
      + 'المخزون والطبقات هينقصوا بالبضاعة المرتجعة، ورصيد العميل هيرجع يزيد بقيمة المرتجع'
      + (Number(ret.refundAmount) > 0 ? `، والمسترد النقدي ${Number(ret.refundAmount)} هيتشال من حساب الكاش` : '')
      + '. سطر التدقيق هيفضل مسجّل الحذف بالمبلغ.'
    )) return false;
    const withdrawn = withdrawCustomerReturn(dataRef.current, ret, 'حذف', 'حذف مرتجع عميل');
    if (!withdrawn) return false;
    const savedDelete = persist({ ...dataRef.current, ...withdrawn });
    if (savedDelete === false) return false;
    addAudit('delete', 'return', id,
      `${ret.customerName} | حذف مرتجع بقيمة ${ret.total} (مسترد نقدي ${Number(ret.refundAmount) || 0}) بتاريخ ${ret.date}`,
      { amount: Number(ret.total) || 0, party: ret.customerName || '', direction: 'in', effectDate: localDateString() });
    return true;
  };

  /**
   * 1.7.48: تعديل مرتجع عميل = سحب أثر القديم كاملًا ثم تطبيق الجديد بمسار
   * addReturn نفسه (نفس التحقق والسقوف والتسعير من الفاتورة وتكلفة FIFO
   * والخصم وسقف الكاش) على الحالة المسحوبة، بنفس المعرّف وتاريخ الإنشاء.
   * لو الجديد اترفض لأي سبب، الحالة الأصلية بترجع زي ما كانت بالحرف —
   * مفيش حفظ وسيط ومفيش فقد. الملغي لا يُعدَّل (أثره مسحوب؛ سجّل جديدًا).
   */
  const updateReturn = (id: string, r: Omit<Return, 'id' | 'createdAt' | 'totalCost'>): boolean => {
    const old = dataRef.current.returns.find(x => x.id === id);
    if (!old) { appAlert('المرتجع مش موجود — يمكن اتحذف. حدّث القايمة.'); return false; }
    if (old.cancelledAt) {
      appAlert(`المرتجع الملغي بتاع "${old.customerName}" ما بيتعدّلش — أثره ملغي ومش محسوب. سجّل مرتجعًا جديدًا بالقيمة الصحيحة، أو احذف سجل الملغي.`);
      return false;
    }
    const withdrawn = withdrawCustomerReturn(dataRef.current, old, 'تعديل', 'تعديل مرتجع عميل — سحب القديم');
    if (!withdrawn) return false;
    const original = dataRef.current;
    dataRef.current = { ...original, ...withdrawn } as AppData;
    let saved = false;
    try {
      saved = addReturn(r, {
        replaceReturnId: old.id,
        replaceCreatedAt: old.createdAt,
        replaceDate: old.date,
        replaceCustomerId: old.customerId,
        replaceProductIds: (old.items || []).map((i: any) => i.productId),
        auditBefore: {
          total: Number(old.total) || 0,
          refundAmount: Number(old.refundAmount) || 0,
          customerName: old.customerName
        }
      });
    } finally {
      if (!saved) {
        // الرفض/فشل الحفظ: الأصل يرجع كاملًا (ذاكرة وكاش وشاشة)
        dataRef.current = original;
        restoreMemoryCache(original);
        setData({ ...original });
      }
    }
    return saved;
  };

  /**
   * U-31: حسم مراجعة كاش مرتجع ملغي قديم. صاحب المحل يقرر المبلغ المردود
   * فعلًا (كامل/جزئي/صفر) فيُسجَّل صراحة ويتحرك الرصيد بالمستحق فقط —
   * قبل الحسم لا تخمين في أي اتجاه.
   */
  const resolveCancelledReturnCash = (id: string, returnedAmount: number): boolean => {
    const ret = dataRef.current.returns.find(r => r.id === id);
    if (!ret || !ret.cancelledAt) { appAlert('المرتجع الملغي مش موجود.'); return false; }
    const refund = Number(ret.refundAmount) || 0;
    const returned = Number(returnedAmount);
    if (!(refund > 0) || !Number.isFinite(returned) || returned < 0
      || returned > refund + 0.005 || hasTooManyDecimals(returned)) {
      appAlert(`المبلغ المردود لازم يكون بين صفر و${refund} بخانتين عشريتين.`);
      return false;
    }
    const outstanding = Math.round(Math.max(0, refund - returned) * 100) / 100;
    const returnsAfter = dataRef.current.returns.map(r => r.id === id
      ? { ...r, cashRefundReturnedAmount: Math.round(returned * 100) / 100,
          cashRefundOutstanding: outstanding, cashRefundReviewNeeded: false }
      : r);
    const saved = persist({
      ...dataRef.current,
      returns: returnsAfter,
      invoices: ret.invoiceId
        ? syncInvoicesAfterCollections(dataRef.current.collections || [],
            new Set([String(ret.invoiceId)]), returnsAfter as any[])
        : dataRef.current.invoices
    });
    if (saved === false) return false;
    addAudit('update', 'return', id,
      `${ret.customerName} | حسم كاش مرتجع ملغي: مسترد ${refund}، رجع ${returned}، مستحق ${outstanding}`,
      { amount: outstanding, party: ret.customerName || '', direction: 'in',
        effectDate: String(ret.cancelledAt || ret.date).slice(0, 10) });
    return true;
  };

  // استلام بضاعة + طبقات FIFO + مبلغ مسدد اختياري
  const addStockReceipt = (s: Omit<StockReceipt, 'id' | 'createdAt' | 'totalValue'>): boolean => {
    // AGP-115: تجميع الطبقات المجهولة اللي اتظبطت (اتشالت من التقييم) عشان تتقال
    const phantomUnknownNote: string[] = [];
    let phantomUnknownQty = 0;
    const surplusNotedProducts = new Set<string>();
    // C-09 (R38): تاريخ فاضي كان بيتحفظ `""`، و`""` بيتقدّم على **كل** تاريخ في
    // ترتيب FIFO ⇒ طبقة بتتسحب قبل الأقدم الحقيقي والتكلفة تطلع غلط. التاريخ
    // لازم يكون صالح، زي الفاتورة والتحصيل والمرتجع.
    {
      const safeReceiptDate = requireDate((s as any).date, 'الاستلام');
      if (!safeReceiptDate) return false;
      s = { ...s, date: safeReceiptDate };
    }
    // B5/U-036: استلام من مندوب موقوف/غير موجود أو بصنف موقوف مرفوض في المتجر
    {
      const receiptRep = (dataRef.current.representatives || []).find((x: any) => x.id === (s as any).representativeId);
      if ((s as any).representativeId && !receiptRep) {
        appAlert('الاستلام لمندوب مش موجود في القايمة — اختار مندوبًا صحيحًا.');
        return false;
      }
      if (receiptRep && isInactiveRow(receiptRep)) {
        appAlert(`المندوب "${receiptRep.name}" موقوف — مش ينفع يتسجل له استلام جديد. شغّله الأول.`);
        return false;
      }
      if (receiptRep) s = { ...s, representativeName: receiptRep.name };
      for (const item of (s.items || []) as any[]) {
        const product = (dataRef.current.products || []).find((x: any) => x.id === item.productId);
        if (!product) { appAlert('صنف مرتجع المندوب مش موجود في القايمة — اختار صنفًا صحيحًا.'); return false; }
        if (product && isInactiveRow(product)) {
          appAlert(`الصنف "${product.name}" موقوف — مش ينفع يستلم في فاتورة شراء جديدة. شغّله الأول.`);
          return false;
        }
      }
    }
    // F-9 (R37، قرار المالك): تكلفة صفر مسموحة (بضاعة مجانية) بس **بتأكيد صريح**
    {
      // U-13: الصفر المؤكد هدية لا يحتاج تحذير مجهول؛ الفراغ/الصفر بلا علم يحتاجه
      const zeroCostItems = (s.items || []).filter((it: any) => (Number(it.unitCost) === 0 || it.unitCost == null) && it.costZeroKnown !== true);
      if (zeroCostItems.length) {
        const names = zeroCostItems.map((it: any) => it.productName).join('، ');
        if (!appConfirm(`⚠️ استلام بتكلفة غير مسجَّلة\n\nالأصناف: ${names}\n\nالكميات هتدخل المخزون بتكلفة **غير معروفة**، والربح عليها هيتحسب «غير معروف» لحد ما تسجّل التكلفة. هل تريد المتابعة؟`)) {
          return false;
        }
      }
    }
    // A-09 (R36): تكلفة الاستلام بخانتين عشريتين بس (فلوس)
    for (const item of s.items) {
      // AGP-110 (r52): البوابات كانت بتفحص الخانتين والسقف بس، مش الإشارة ولا
      // NaN ⇒ تكلفة -٥٠ بتطلع إجمالي -٢٥٠ وطبقة ٥@-٥٠، وكمية -٥ بتنزّل الرصيد
      // لـ-٥، وتكلفة NaN بتتحفظ طبقة بـ null.
      const rcQty = Number(item.quantity);
      if (!Number.isFinite(rcQty) || rcQty <= 0) {
        appAlert(`"${item.productName}": كمية الاستلام لازم تكون رقماً أكبر من صفر (طلع ${JSON.stringify(item.quantity)}).`);
        return false;
      }
      if (item.unitCost != null) {
        const rcCost = Number(item.unitCost);
        if (!Number.isFinite(rcCost) || rcCost < 0) {
          appAlert(`"${item.productName}": تكلفة الاستلام لازم تكون رقماً صالحاً مش سالب (طلع ${JSON.stringify(item.unitCost)}).`);
          return false;
        }
      }
      if (item.unitCost != null && hasTooManyDecimals(item.unitCost)) {
        appAlert(`تكلفة "${item.productName}" بخانتين عشريتين بس.`);
        return false;
      }
      if (item.unitCost != null && moneyOverLimit(item.unitCost)) {
        appAlert(`تكلفة "${item.productName}": ${moneyLimitMessage('التكلفة', item.unitCost)}`);
        return false;
      }
      if (qtyOverLimit(item.quantity)) {
        appAlert(`"${item.productName}": الكمية (${item.quantity}) أكبر من الحد المسموح (${MAX_QUANTITY}).`);
        return false;
      }
    }
    if ((s as any).paidAmount != null && hasTooManyDecimals((s as any).paidAmount)) {
      appAlert('المدفوع للمندوب بخانتين عشريتين بس.');
      return false;
    }
    if ((s as any).paidAmount != null && moneyOverLimit((s as any).paidAmount)) {
      appAlert(moneyLimitMessage('المدفوع للمندوب', (s as any).paidAmount));
      return false;
    }
    const itemsWithCost = s.items.map(item => {
      const unitCost = item.unitCost != null ? Number(item.unitCost) : 0;
      return {
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        unitCost,
        ...((item as any).costZeroKnown === true && unitCost === 0 ? { costZeroKnown: true } : {})
      };
    });
    const totalValue = itemsWithCost.reduce((sum, i) => sum + i.quantity * i.unitCost, 0);
    const paidAmount = Number((s as any).paidAmount) || 0;
    // NEW-04: مدفوع أكبر من إجمالي الاستلام كان بيتقبل ⇒ رصيد المندوب يبقى سالب
    // أو المبلغ يتقص بصمت. نفس قاعدة الفاتورة: مرفوض برسالة.
    // R13: الفحص بيشتغل بس لما الإجمالي **معروف وأكبر من صفر**. استلام بتكلفة
    // لسه ما اتحددتش (إجمالي 0) ودفعة كاش حالة حقيقية، والدفع بدون أصناف
    // (دفعة على الحساب) كمان — r12 كان بيرفضهم بالغلط.
    // R15: لو فيه وحدات بتكلفة غير معروفة، الإجمالي **حد أدنى** مش إجمالي حقيقي،
    // فالدفعة الأكبر منه مش خطأ. بنقبل ونعلّم الجزء المجهول بدل رفض حالة حقيقية
    // (استلام مختلط 5@60 + 5 بلا تكلفة ومدفوع 400 كان مرفوض).
    const unknownCostQty = itemsWithCost
      .filter(i => !(Number(i.unitCost) > 0) && (i as any).costZeroKnown !== true)
      .reduce((sum, i) => sum + Number(i.quantity || 0), 0);
    if (unknownCostQty > 0.00001) {
      (s as any).costUnknownQty = unknownCostQty;
      (s as any).paymentAboveKnownTotal = paidAmount > totalValue + 0.00001;
    } else if (totalValue > 0.00001 && paidAmount > totalValue + 0.00001) {
      // M-005 (قرار المالك ١٨ ديسمبر ٢٠٢٦): قبول موثّق في الإضافة والتعديل
      // معًا — الفرق رصيد دائن للمورد/المندوب، لا رفض ولا قص صامت.
      const gap = Math.round((paidAmount - totalValue) * 100) / 100;
      if (!appConfirm(`المبلغ المسدد (${paidAmount}) أكبر من إجمالي الاستلام (${totalValue}).\nالفرق ${gap} هيتسجّل دفعة زيادة رصيد دائن للمورد. هل تريد المتابعة؟`)) return false;
      (s as any).overpaidGap = gap;
      (s as any).overpaidNote = `المدفوع ${paidAmount} أكبر من إجمالي الاستلام (${totalValue}) — الفرق ${gap} مسجَّل كدفعة زيادة رصيد دائن للمورد، ما اقصّش.`;
    }
    if (paidAmount < -0.00001) {
      appAlert('المبلغ المسدد ما ينفعش يكون بالسالب.');
      return false;
    }
    // PH-07b: تكلفة فاضية = صفر «غير معروفة» — بنقولها صريح بدل ما تتسجّل بصامت
    if (itemsWithCost.some(i => !(Number(i.unitCost) > 0) && (i as any).costZeroKnown !== true)) {
      const zeroQty = itemsWithCost.filter(i => !(Number(i.unitCost) > 0) && (i as any).costZeroKnown !== true).reduce((sum, i) => sum + Number(i.quantity || 0), 0);
      appAlert(`تنبيه: ${zeroQty} وحدة في الاستلام بتكلفة فاضية (تسجّل «تكلفة غير معروفة»، مش صفر حقيقي). اكتب التكلفة لو معروفة.`);
    }
    const receipt: StockReceipt = {
      ...s,
      items: itemsWithCost,
      totalValue,
      paidAmount,
      id: generateId(),
      createdAt: new Date().toISOString()
    };

    let products = [...dataRef.current.products];
    const movements = [...(dataRef.current.stockMovements || [])];
    const layers = (dataRef.current.inventoryLayers || []).map(l => ({ ...l }));
    let payments = [...(dataRef.current.payments || [])];

    itemsWithCost.forEach((item, itemIdx) => {
      products = products.map(p => {
        if (p.id === item.productId) {
          return {
            ...p,
            currentStock: p.currentStock + item.quantity,
            // R31 (C-08): تكلفة غير معروفة (صفر) كانت بتمسح آخر سعر شراء معروف.
            // القاعدة: تكلفة غير معروفة عمرها ما تكتب رقم.
            purchasePrice: Number(item.unitCost) > 0 ? item.unitCost : p.purchasePrice
          };
        }
        return p;
      });
      layers.push({
        id: generateId(),
        productId: item.productId,
        quantity: item.quantity,
        unitCost: item.unitCost,
        // X-02 (r49): تكلفة الاستلام اللي مش مسجَّلة كانت بتتخزن طبقة `5@0` —
        // صفر معروف. أي بيع بيستهلكها كان بياخد تكلفة صفر ⇒ ربح مبالغ فيه وكأن
        // البضاعة جت ببلاش. القاعدة: مجهول بيتوسم مجهول، مش صفر.
        costUnknown: (!(Number(item.unitCost) > 0) && (item as any).costZeroKnown !== true) || undefined,
        ...((item as any).costZeroKnown === true && Number(item.unitCost) === 0 ? { costZeroKnown: true } : {}),
        receiptId: receipt.id,
        sourceLineIndex: itemIdx,
        date: s.date
      } as any);
      // E183: العجز السالب. رصيد -5 + استلام 5 = صفر على الرف، لكن الطبقات
      // كانت بتفضل 5×60 ⇒ قيمة مخزون 300 مش موجودة. بنظبط الطبقات على الرصيد
      // الجديد بعد كل استلام (نفس trimPhantomLayers اللي الجرد بيستخدمها).
      const newStock = products.find(pr => pr.id === item.productId)?.currentStock ?? 0;
      // AGP-115 (r53): الظبط كان بياكل الطبقات **بصامت**. ٥@٦٠ + ٣@مجهولة على
      // رصيد ٥، واستلام روتيني ١@٧٠ ⇒ الطبقة المجهولة اتقصّت لصفر، و`hasUnknown`
      // بقى false، والتقييم ٣٧٠ لـ٦ وحدات بلا أي كلمة. الظبط بيقول اللي حصل.
      const trimmed = trimPhantomLayers(layers, item.productId, Math.max(0, newStock) + layerSurplusBefore(dataRef.current, item.productId), dataRef.current);
      if (trimmed && trimmed.qty > 0.00001) {
        phantomUnknownNote.push(trimNote(item.productName, trimmed));
        phantomUnknownQty += trimmed.qty;
      }
      // E1037 (قاعدة اليقين أو التأكد): فائض طبقات حقيقي فوق الرصيد
      // ما بيتبتلعش في الاستلام (E1029) — بس ما بيعدّيش صامتًا كمان:
      // تأكيد قبل الحفظ يسمّيه بتركيبه (معروف بقيمته/مجهول)، والإلغاء
      // تراجع كامل، والتدقيق بيسجّله. الجرد الصريح هو اللي يظبطه.
      if (!surplusNotedProducts.has(item.productId)
        && layerSurplusBefore(dataRef.current, item.productId) > 0.00001) {
        surplusNotedProducts.add(item.productId);
        const stockBefore = Number((dataRef.current.products || [])
          .find((x: any) => x.id === item.productId)?.currentStock) || 0;
        const excess = trimPhantomLayers(
          (dataRef.current.inventoryLayers || []).map((l: any) => ({ ...l })),
          item.productId, Math.max(0, stockBefore), dataRef.current);
        if (excess.qty > 0.00001) {
          phantomUnknownNote.push(
            `فائض طبقات فوق الرصيد هيبقى معلنًا زي ما هو — ${trimNote(item.productName, excess)}`);
          phantomUnknownQty += excess.qty;
        }
      }
      movements.push({
        id: generateId(),
        createdAt: new Date().toISOString(),
        productId: item.productId,
        productName: item.productName,
        type: 'in',
        quantity: item.quantity,
        reference: receipt.id,
        date: s.date,
        notes: 'شراء/استلام من مندوب'
      });
    });

    // B4/U-093+E1037: تنبيه القص/الفائض قبل الحفظ — الإلغاء تراجع كامل
    if (phantomUnknownQty > 0.00001 && !appConfirm(
      `تنبيه قبل الحفظ: طبقات أكبر من الرصيد (${phantomUnknownNote.join(' · ')}).\n`
      + 'الشبحية (مصدرها محذوف) هتتقص، والفائض الحقيقي هيفضل معلنًا لحد ما يتظبط بجرد صريح.\n\nموافق = حفظ · إلغاء = تراجع بلا أي حفظ.')) return false;
    // دفعة مربوطة بنفس الفاتورة إن وُجد مبلغ مسدد
    if (paidAmount > 0) {
      payments.push({
        id: generateId(),
        receiptId: receipt.id,
        representativeId: s.representativeId,
        representativeName: s.representativeName,
        amount: paidAmount,
        date: s.date,
        notes: 'سداد مع فاتورة استلام ' + receipt.id.slice(0, 8),
        createdAt: new Date().toISOString()
      });
    }

    const savedReceipt = persist({
      ...data,
      stockReceipts: [...dataRef.current.stockReceipts, receipt],
      products,
      stockMovements: movements,
      inventoryLayers: layers,
      payments
    });
    if (!savedReceipt) return false;
    if (Number((receipt as any).overpaidGap) > 0.005) {
      addAudit('create', 'stockReceipt', receipt.id, `فرق دفع زيادة ${(receipt as any).overpaidGap} — رصيد دائن للمورد، ما اقصّش بصامت`);
    }
    addAudit('create', 'stockReceipt', receipt.id, s.representativeName, { amount: totalValue, party: s.representativeName, direction: 'in', effectDate: receipt.date });
    // AGP-115: لو الظبط شال طبقات بتكلفة غير معروفة، القيمة المعروضة نزلت —
    // المستخدم لازم يعرف بالكلام، مش يكتشفها في التقرير بعد أسبوع.
    if (phantomUnknownQty > 0.00001) {
      addAudit('adjust', 'inventoryLayers', receipt.id,
        `ظبط طبقات ${phantomUnknownNote.join(' · ')}`, { amount: 0, party: s.representativeName, direction: 'out', effectDate: receipt.date });
      // التنبيه كان قبل الحفظ مع خيار التراجع (U-093) — هنا تدقيق فقط
    }
    return true;
  };

  // Payments
  // Payments
  // U-071/U-075: ربط دفعة باستلام بلا تخمين صامت.
  // صريح (receiptId) أو ملاحظة قديمة حرفية = دليل. مطابقة مبلغ وحيدة =
  // سؤال صريح يسمّي الاستلام، والرفض يسيب الدفعة حرة وpaidAmount زي ما هو.
  const resolvePaymentReceipt = (pay: any): string | null => {
    if (!pay) return null;
    if (pay.receiptId || pay.stockReceiptId) return String(pay.receiptId || pay.stockReceiptId);
    const receipts = dataRef.current.stockReceipts || [];
    const note = normalizeNote(pay.notes);
    const exact = receipts.filter((r: any) =>
      r.representativeId === pay.representativeId
      && note && normalizeNote(legacyPaymentNote(r.id)) === note);
    if (exact.length === 1) return exact[0].id;
    const candidates = receipts.filter((r: any) => {
      if (r.representativeId !== pay.representativeId) return false;
      if (Math.abs((Number(r.paidAmount) || 0) - (Number(pay.amount) || 0)) >= 0.005) return false;
      const hasOwnPayment = (dataRef.current.payments || [])
        .some((x: any) => x.id !== pay.id && (x.receiptId === r.id || x.stockReceiptId === r.id));
      return !hasOwnPayment;
    });
    if (candidates.length !== 1) return null;
    const r: any = candidates[0];
    const ok = appConfirm(
      `الدفعة دي (${Number(pay.amount) || 0} للمندوب «${pay.representativeName || ''}» بتاريخ ${pay.date || ''}) مش مربوطة باستلام.\n\n`
      + `فيه استلام واحد لنفس المندوب بتاريخ ${r.date || ''} إجماليه ${Number(r.totalValue) || 0} ومسدد منه ${Number(r.paidAmount) || 0} ومالوش دفعة مربوطة.\n`
      + 'أربط الدفعة بالاستلام ده وأزامن المسدد عليه؟ لو دي دفعة مستقلة اختار إلغاء.');
    return ok ? r.id : null;
  };
  const syncReceiptPaidDelta = (receiptId: string | null, delta: number) => {
    if (!receiptId) return dataRef.current.stockReceipts || [];
    return (dataRef.current.stockReceipts || []).map((r: any) => {
      if (r.id !== receiptId) return r;
      const nextPaid = Math.max(0, roundMoney((Number(r.paidAmount) || 0) + delta));
      return { ...r, paidAmount: nextPaid, overpaidGap: Math.max(0, roundMoney(nextPaid - (Number(r.totalValue) || 0))) };
    });
  };

  const addPayment = (p: Omit<Payment, 'id' | 'createdAt'>): boolean => {
    // B5/U-055: دفعة المندوب كانت بلا حارس تاريخ أصلًا (Ga) — فاسد/خام يمر
    const paymentDate = requireDate((p as any).date, 'الدفعة');
    if (!paymentDate) return false;
    p = { ...p, date: paymentDate };
    if (!(p as any).receiptId && (p as any).stockReceiptId) p = { ...p, receiptId: (p as any).stockReceiptId } as any;
    delete (p as any).stockReceiptId;
    // B5/U-036: مندوب موقوف/غير موجود مرفوض، ونوع المكافأة/الخصم معروف فقط
    {
      const payRep = (dataRef.current.representatives || []).find((x: any) => x.id === (p as any).representativeId);
      if (!(p as any).representativeId || !payRep) { appAlert('الدفعة لازم تكون لمندوب موجود في القايمة — اختار مندوبًا صحيحًا.'); return false; }
      if ((p as any).receiptId) {
        const receipt = (dataRef.current.stockReceipts || []).find((x: any) => x.id === (p as any).receiptId);
        if (!receipt || receipt.representativeId !== (p as any).representativeId) {
          appAlert('الاستلام المرتبط بالدفعة مش موجود أو مش بتاع المندوب ده — اختار استلامًا صحيحًا.'); return false;
        }
      }
      if (payRep && isInactiveRow(payRep)) {
        appAlert(`المندوب "${payRep.name}" موقوف — مش ينفع تتسجل له دفعة/مكافأة. شغّله الأول.`);
        return false;
      }
      if (payRep) p = { ...p, representativeName: payRep.name };
      const kind = (p as any).kind;
      if (kind !== undefined && !['cash', 'bonus', 'discount'].includes(kind)) {
        appAlert('نوع الدفعة غير معروف — اختار دفعة نقدية أو مكافأة أو خصم مندوب.');
        return false;
      }
      // مكافأة/خصم مش كاش على استلام: ربطه باستلام يضخّم paidAmount كذبًا
      if (kind && kind !== 'cash' && (p as any).receiptId) {
        appAlert('المكافأة/الخصم مش دفعة كاش على استلام — سجّلها بلا ربط باستلام عشان المسدد النقدي يفضل صح.');
        return false;
      }
    }
    // نفس بوابة التحصيل: دفعة سالبة كانت بتتحفظ وتقلّل رصيد المندوب.
    const payAmount = Number(p.amount);
    // A-09 (R37): دفعة ٥٠٫٠٠٥ كانت بتتقبل — الفلوس بخانتين عشريتين
    if (Number.isFinite(payAmount) && moneyOverLimit(payAmount)) {
      appAlert(moneyLimitMessage('مبلغ الدفعة', payAmount));
      return false;
    }
    if (Number.isFinite(payAmount) && hasTooManyDecimals(payAmount)) {
      appAlert('مبلغ الدفعة بخانتين عشريتين بس (زي ٥٠٫٢٥).');
      return false;
    }
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      appAlert('مبلغ الدفعة لازم يكون رقماً أكبر من صفر.');
      return false;
    }
    const payment: Payment = { ...p, amount: payAmount, id: generateId(), createdAt: new Date().toISOString() };
    const stockReceipts = (p as any).receiptId && (!(p as any).kind || (p as any).kind === 'cash')
      ? syncReceiptPaidDelta(String((p as any).receiptId), payAmount)
      : dataRef.current.stockReceipts;
    if (!persist({ ...data, payments: [...dataRef.current.payments, payment], stockReceipts })) return false;
    auditChecked('create', 'payment', payment.id, ((p as any).kind === 'bonus' ? 'مكافأة مندوب ' : (p as any).kind === 'discount' ? 'خصم مندوب ' : '') + String(payAmount), { amount: payAmount, party: (p as any).representativeName, direction: 'out', effectDate: payment.date });
    return true;
  };

  const deletePayment = (id: string, options?: { silent?: boolean }): boolean => {
    const pay: any = (dataRef.current.payments || []).find(p => p.id === id);
    if (!pay) return false;
    if (!options?.silent && !appConfirm(
      `⚠️ حذف دفعة ${Number(pay.amount) || 0} للمندوب «${pay.representativeName || ''}» بتاريخ ${pay.date || ''}\n\nسيُعاد احتساب رصيد المندوب والمسدد على الاستلام المرتبط.\nهل أنت متأكد؟`)) return false;
    // U-075: دفعة قديمة بلا receiptId كانت بتتحذف وpaidAmount يفضل زي ما هو
    const receiptLink = (!pay.kind || pay.kind === 'cash') ? resolvePaymentReceipt(pay) : null;
    const stockReceipts = syncReceiptPaidDelta(receiptLink, -(Number(pay.amount) || 0));
    const delWrite = persist({ ...data, payments: dataRef.current.payments.filter(p => p.id !== id), stockReceipts });
    if (delWrite === false) return false;
    auditChecked('delete', 'payment', id,
      `حذف دفعة ${Number(pay.amount) || 0} للمندوب ${pay.representativeName || ''}${receiptLink ? ' (مربوطة باستلام، اتزامن المسدد)' : ''}`,
      { amount: Number(pay.amount) || 0, party: pay.representativeName || pay.representativeId || '', direction: 'out', effectDate: String(pay.date || '') });
    return true;
  };

  const deleteStockReceipt = (id: string, options?: { silent?: boolean }): boolean => {
    const receipt = (dataRef.current.stockReceipts || []).find(r => r.id === id);
    if (!receipt) return false;
    // E1031 (بند 3أ): طبقة استلام مفقودة بتناقض حتمي لا تُفسَّر
    // استهلاكًا — شفاء مسمّى من السجل أو رفض مسمّى بطريق تصحيح.
    const healIdentities = [...new Set(receipt.items.map((i: any) => i.productId))]
      .map(pid => receiptLayerIdentity(dataRef.current, receipt, pid));
    const missingIdentities = healIdentities.filter(i => i.missingQty > 0.00001);
    let healedData: any = dataRef.current;
    let healNote = '';
    if (missingIdentities.length) {
      const consumedExplained = missingIdentities.filter(i => i.maxConsumedQty > 0.00001);
      if (consumedExplained.length) {
        const names = consumedExplained.map(i =>
          `${i.name} (اتباعت ${Math.round(i.maxConsumedQty * 100) / 100}، وطبقة الاستلام مفقودة ${Math.round(i.missingQty * 100) / 100})`).join(' · ');
        appAlert(`لا يمكن حذف الاستلام: بضاعة منه اتباعت بالفعل — ${names}. عدّل الاستلام الأول لشفاء هوية طبقته المفقودة من سجله، وبعدها الحذف يفضل مرفوضًا بالمستهلك الصادق.`);
        return false;
      }
      if (options?.silent) {
        appAlert('لا يمكن حذف الاستلام بصمت: طبقة الاستلام مفقودة في بيانات قديمة متناقضة — افتح الاستلام وعدّله أو احذفه من الشاشة عشان الشفاء يتأكد صراحة، أو صحّح بجرد صريح/استرجاع نسخة سليمة.');
        return false;
      }
      if (!confirmReceiptHeal(missingIdentities)) return false;
      healedData = { ...dataRef.current,
        inventoryLayers: [...(dataRef.current.inventoryLayers || []),
          ...receiptHealLayers(dataRef.current, receipt, missingIdentities)] };
      healNote = ' | طبقة الاستلام المفقودة اتشفت من سجله قبل الحذف';
    }
    // M-019: فحص الاستهلاك/المخزون قبل التأكيد — كان التأكيد يظهر الأول
    // («سيتم خصم الكميات») وبعده العملية تتمنع.

    // B4/U-025: الاستهلاك مجمّع لكل صنف (سطرا 6+6 ومتبقٍّ 10 ⇒ مستهلك 2)،
    // وكامل الاستهلاك بلا طبقات يُكتشف بالشرائح/تفسير الرصيد — لا يُخصم من
    // رصيد استلام آخر ولا تبقى طبقاته شبحية.
    {
      const consumed = new Map<string, number>();
      for (const pid of new Set(receipt.items.map((i: any) => i.productId))) {
        const used = consumedFromReceipt(healedData, receipt, pid);
        if (used > 0.00001) consumed.set(pid, used);
      }
      if (consumed.size) {
        const names = Array.from(consumed.keys()).map(pid => {
          const it: any = receipt.items.find((x: any) => x.productId === pid);
          return `${it?.productName || pid} (${Math.round((consumed.get(pid) || 0) * 100) / 100})`;
        }).join(' · ');
        appAlert(`لا يمكن حذف الاستلام: بضاعة منه اتباعت بالفعل — ${names}. عدّل الاستلام بدل حذفه عشان المخزون والطبقات مايتقلبوش.`);
        return false;
      }
    }
    {
      const needBy = new Map<string, number>();
      for (const item of receipt.items) needBy.set(item.productId, (needBy.get(item.productId) || 0) + (Number(item.quantity) || 0));
      for (const [pid, need] of needBy) {
        const product = dataRef.current.products.find(p => p.id === pid);
        if (product && product.currentStock < need - 0.00001) {
          // E1030 (بند 3): فوق فائض طبقات الرصيد وحده مش مقياس وجود
          // بضاعة الاستلام — بيع 1 من فائض 10×60 ثم استلام 1 وتعديله
          // ترك رصيد 0 وطبقات 10 (9 فائض + 1 استلام)، والحذف كان
          // يترفض رغم إن طبقة الاستلام نفسها سليمة على الرف. الحذف
          // عكسٌ لهوية الاستلام: يعدّي لو طبقته الباقية تغطي كميته
          // والفائض القائم يغطي عجز الرصيد، ويرجع بالحالة لما قبل
          // الاستلام بالحرف (رصيد −1 وطبقات 9). غير كده الرفض زي ما هو.
          const ownRemaining = (healedData.inventoryLayers || [])
            .filter((l: any) => (l.receiptId === receipt.id || l.originReceiptId === receipt.id) && l.productId === pid)
            .reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0);
          const surplus = layerSurplusBefore(healedData, pid);
          const identityIntact = ownRemaining >= need - 0.00001
            && surplus >= need - product.currentStock - 0.00001;
          if (!identityIntact) {
            appAlert(`لا يمكن الحذف: مخزون "${product.name}" غير كافٍ (المتاح ${product.currentStock} والمطلوب مجمّعًا ${need}).`);
            return false;
          }
        }
      }
    }

    if (!options?.silent && !appConfirm('⚠️ حذف استلام بضاعة\n\nسيتم خصم الكميات من المخزون وتعديل رصيد المندوب.\nهل أنت متأكد؟')) return false;

    let products = [...dataRef.current.products];
    // NEW-01: الحركات الأصلية بتفضل في الدفتر (أثر الاستلام مايتشالش)، والخصم
    // بيتسجّل قيد عكسي بمرجع «-REV» — نفس قاعدة حذف الفاتورة.
    let movements = [...(dataRef.current.stockMovements || [])];
    let layers = (dataRef.current.inventoryLayers || []).filter(l => l.receiptId !== receipt.id && (l as any).originReceiptId !== receipt.id).map(l => ({ ...l }));
    let payments = [...(dataRef.current.payments || [])];

    for (const item of receipt.items) {
      products = products.map(p =>
        p.id === item.productId
          ? { ...p, currentStock: p.currentStock - item.quantity }
          : p
      );
      movements.push({
        id: generateId(),
        createdAt: new Date().toISOString(),
        productId: item.productId,
        productName: item.productName,
        type: 'out',
        quantity: item.quantity,
        reference: receipt.id + '-REV',
        date: localDateString(),
        notes: 'إلغاء استلام من مندوب (قيد عكسي)'
      });
    }

    // B1/M-030: الدفعات المرتبطة بتتمسح **دايماً** — كانت بس لو
    // paidAmount>0، فدفعة مربوطة من ملف متناقض (paidAmount=0) تفضل
    // معلّقة وتمنع استرجاع النسخة. المطابقة بالمعرّف، وللقديم بالنص الكامل.
    const legacyNote = normalizeNote(legacyPaymentNote(receipt.id));
    const linkedPayments = payments.filter((p: any) => p.receiptId === receipt.id || p.stockReceiptId === receipt.id
      || (!p.receiptId && !p.stockReceiptId && p.representativeId === receipt.representativeId
          && normalizeNote(p.notes) === legacyNote));
    const linkedPaymentsTotal = linkedPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    payments = payments.filter(p => !linkedPayments.includes(p));
    // B1/M-031: مرتجع مندوب مربوط بالاستلام ده بيفضل في السجل ورصيد
    // المندوب زي ما هو، بس الربط بيتمسح — كان بيبقى يتيماً يمنع الاسترجاع.
    const repReturnsAfterDelete = (dataRef.current.representativeReturns || []).map((r: any) =>
      (r.receiptId === receipt.id || r.stockReceiptId === receipt.id)
        ? { ...r, receiptId: undefined, stockReceiptId: undefined }
        : r);

    // B4/U-025: آخر سعر شراء يرجع لآخر استلام معروف باقٍ (أو صفر إن لم يبقَ)
    {
      const remainingReceipts = dataRef.current.stockReceipts.filter(r => r.id !== id);
      for (const pid of new Set(receipt.items.map((i: any) => i.productId))) {
        if (!receipt.items.some((i: any) => i.productId === pid && Number(i.unitCost) > 0)) continue;
        const last = lastKnownPurchasePrice(remainingReceipts, pid);
        products = products.map(p => p.id === pid ? { ...p, purchasePrice: last ?? 0 } : p);
      }
    }
    const savedReceiptDelete = persist({
      ...data,
      stockReceipts: dataRef.current.stockReceipts.filter(r => r.id !== id),
      representativeReturns: repReturnsAfterDelete,
      products,
      stockMovements: movements,
      inventoryLayers: layers,
      payments
    });
    // U-020: حذف استلام فشل حفظه كان بيعلن نجاح وبيكتب تدقيق حذف
    if (!savedReceiptDelete) return false;
    addAudit('delete', 'stockReceipt', id,
      receipt.representativeName + healNote + (linkedPayments.length
        ? ` — اتمسحت ${linkedPayments.length} دفعة مرتبطة بمبلغ ${linkedPaymentsTotal}` : ''),
      linkedPaymentsTotal > 0
        ? { amount: linkedPaymentsTotal, party: receipt.representativeName, direction: 'out' as const, effectDate: receipt.date }
        : undefined);
    return true;
  };

  /** تعديل استلام: عكس القديم + تطبيق الجديد في عملية واحدة */
  const updateStockReceipt = (id: string, s: Omit<StockReceipt, 'id' | 'createdAt' | 'totalValue'>): boolean => {
    const old = (dataRef.current.stockReceipts || []).find(r => r.id === id);
    if (!old) return false;
    // C-09 (R38): نفس بوابة التاريخ على التعديل
    {
      const safeReceiptDate = requireDate((s as any).date, 'الاستلام', { unchangedFrom: old.date });
      if (!safeReceiptDate) return false;
      s = { ...s, date: safeReceiptDate };
    }
    // B5/U-036: نقل الاستلام لمندوب موقوف/غير موجود مرفوض؛ مندوبه الحالي
    // لو اتوقف بعدها لا يحبس تعديلًا وصفيًا على مستنده القديم.
    if ((s as any).representativeId && String((s as any).representativeId) !== String((old as any).representativeId || '')) {
      const nextRep = (dataRef.current.representatives || []).find((x: any) => x.id === (s as any).representativeId);
      if (!nextRep) { appAlert('الاستلام لمندوب مش موجود في القايمة — اختار مندوبًا صحيحًا.'); return false; }
      if (isInactiveRow(nextRep)) {
        appAlert(`المندوب "${nextRep.name}" موقوف — مش ينفع يتنقل له استلام. شغّله الأول.`);
        return false;
      }
      s = { ...s, representativeName: nextRep.name };
    }
    // B5/U-056: مدفوع الاستلام بالتعديل بلا فحص خانات/سقف/إشارة — سالب كان
    // يمسح الدفعة ويتخزن paidAmount سالبًا.
    if (Object.prototype.hasOwnProperty.call(s as any, 'paidAmount') && (s as any).paidAmount != null) {
      const rp = Number((s as any).paidAmount);
      if (!Number.isFinite(rp) || rp < 0 || hasTooManyDecimals(rp) || moneyOverLimit(rp)) {
        appAlert(hasTooManyDecimals(rp) ? 'المدفوع للمندوب بخانتين عشريتين بس.' : 'المدفوع للمندوب لازم يكون رقمًا صالحًا من صفر وطالع وضمن الحد المسموح.');
        return false;
      }
    }

    // AGP-110 (P-059 / C-09): مسار التعديل كان بلا أي فحص إشارة/NaN — تكلفة ٦٠−
    // كانت بتعدّي فتصبح طبقة بإجمالي سالب، وكمية سالبة قد تعدّي لو الرصيد النهائي
    // مش تحت الصفر، وNaN في التكلفة ينتشر في totalValue والطبقة. نفس بوابة
    // الإنشاء بالحرف، وقبل أي كتابة.
    {
      const seen = new Set<string>();
      for (const item of (s.items || []) as any[]) {
        const q = Number(item.quantity);
        const c = item.unitCost == null ? null : Number(item.unitCost);
        const label = item.productName || item.productId || 'بند';
        // الصفر مسموح في التعديل: معناه «شيل السطر» (اتفاقية الشاشة وe131).
        // المرفوض: السالب وNaN.
        if (!Number.isFinite(q) || q < 0) {
          appAlert(`"${label}": كمية الاستلام لازم تكون رقماً من صفر وطالع (طلع ${JSON.stringify(item.quantity)}).`);
          return false;
        }
        if (c != null && (!Number.isFinite(c) || c < 0)) {
          appAlert(`"${label}": تكلفة الوحدة لازم تكون رقماً من صفر وطالع (طلع ${JSON.stringify(item.unitCost)}).`);
          return false;
        }
        if (hasTooManyDecimals(c)) {
          appAlert(`"${label}": تكلفة الوحدة بخانتين عشريتين بس.`);
          return false;
        }
        if (moneyOverLimit(c) || moneyOverLimit(q * (c || 0))) {
          appAlert(moneyLimitMessage(`"${label}"`, moneyOverLimit(c) ? c : q * (c || 0)));
          return false;
        }
        if (qtyOverLimit(q)) {
          appAlert(`"${label}": الكمية أكبر من الحد المسموح.`);
          return false;
        }
        if (seen.has(item.productId) && false) { /* مسموح سطرين لنفس الصنف */ }
        seen.add(item.productId);
      }
    }
    // محاكاة المخزون بعد إزالة الاستلام القديم
    const stockMap: Record<string, number> = {};
    for (const p of dataRef.current.products) stockMap[p.id] = p.currentStock;
    for (const item of old.items) {
      stockMap[item.productId] = (stockMap[item.productId] || 0) - item.quantity;
    }
    // بعد إضافة الجديد
    // PH-07: قاعدة واحدة للإنشاء والتعديل — التكلفة الفاضية = 0 (غير معروفة)،
    // مش سعر الشراء. كان التعديل بياخد سعر الشراء والإنشاء صفر ⇒ قيمة المخزون
    // تتغيّر بمجرد تعديل الاستلام بدون أي سبب حقيقي.
    const itemsWithCost = s.items.map(item => {
      // PH-07/R13: الخانة الفاضية في **التعديل** معناها «سيب التكلفة زي ما هي»،
      // مش صفر. كانت بتصفّر قيمة المخزون لمجرد تعديل كمية أو ملاحظة.
      const prev = (old.items || []).find(oi => oi.productId === item.productId);
      const unitCost = item.unitCost != null
        ? Number(item.unitCost)
        : (prev && prev.unitCost != null ? Number(prev.unitCost) : 0);
      // U-13: علم الهدية من الطلب، أو محفوظ من القديم لو التكلفة ما اتغيرتش
      const costZeroKnown = unitCost === 0 && ((item as any).costZeroKnown === true
        || (item.unitCost == null && (prev as any)?.costZeroKnown === true));
      return { productId: item.productId, productName: item.productName, quantity: item.quantity, unitCost,
        ...(costZeroKnown ? { costZeroKnown: true } : {}) };
    });
    const totalValue = itemsWithCost.reduce((sum, i) => sum + i.quantity * i.unitCost, 0);
    // E1029 (فئة بند 17): صفر مكتوب جديد في تعديل استلام كان بيحوّل
    // تكلفة معروفة لمجهولة بلا تأكيد. الفراغ هنا «سيب القديم» فمش
    // داخل، والصفر اللي كان مجهولًا أصلًا ما يتسألش كل تعديل.
    {
      const newlyZero = (s.items || []).filter((item: any) => {
        if (item.unitCost == null || Number(item.unitCost) !== 0 || item.costZeroKnown === true) return false;
        if (!(Number(item.quantity) > 0)) return false;
        const prev: any = (old.items || []).find(oi => oi.productId === item.productId);
        return prev && (Number(prev.unitCost) > 0 || prev.costZeroKnown === true);
      });
      if (newlyZero.length && !appConfirm(
        `⚠️ تعديل استلام بتكلفة صفر مكتوب\n\nالأصناف: ${newlyZero.map((i: any) => i.productName || i.productId).join('، ')}\n\nالتكلفة المعروفة هتتحول **غير معروفة** (الصفر المكتوب مش هدية مؤكدة)، والربح عليها هيتحسب «غير معروف». هل تريد المتابعة؟`)) {
        return false;
      }
    }

    // E1031 (بند 3أ): هوية طبقة مفقودة بتناقض حتمي تُشفى من سجل
    // الاستلام بتأكيد مسمّى قبل أي حساب — الإلغاء لا يحفظ، وبلا
    // شفاء كان التعديل ينجح صامتًا بقيمة ناقصة (600 لا 870).
    const healIdentities = [...new Set(old.items.map((i: any) => i.productId))]
      .map(pid => receiptLayerIdentity(dataRef.current, old, pid));
    const missingIdentities = healIdentities.filter(i => i.missingQty > 0.00001);
    let healedData: any = dataRef.current;
    let healNote = '';
    if (missingIdentities.length) {
      if (!confirmReceiptHeal(missingIdentities)) return false;
      healedData = { ...dataRef.current,
        inventoryLayers: [...(dataRef.current.inventoryLayers || []),
          ...receiptHealLayers(dataRef.current, old, missingIdentities)] };
      healNote = ' | طبقة الاستلام المفقودة اتشفت من سجله';
    }

    // الحكم على الرصيد **النهائي** بعد عكس القديم وتطبيق الجديد.
    // قرار المالك (١١ ديسمبر، منقول للهاتف ١٣ ديسمبر): الرصيد السالب حالة مسموحة من بيع
    // زيادة. كان هنا رفض لأي تعديل لو رصيد الصنف أقل من كمية الاستلام القديم، فمحل باع
    // زيادة ما كانش يقدر يصلّح كمية أو تكلفة استلام قديم. الرفض بقى لما **التعديل نفسه**
    // ينزّل رصيداً غير سالب تحت الصفر؛ ولو الرصيد سالب أصلاً، التعديل بيسأل ويكمّل.
    for (const item of itemsWithCost) stockMap[item.productId] = (stockMap[item.productId] || 0) + item.quantity;
    for (const [productId, afterQty] of Object.entries(stockMap)) {
      if (afterQty >= -0.00001) continue;
      const product = dataRef.current.products.find(p => p.id === productId);
      const beforeQty = Number(product?.currentStock || 0);
      if (beforeQty >= -0.00001) {
        appAlert(`لا يمكن التعديل: مخزون "${product?.name || productId}" سيصبح سالباً (${afterQty}).`);
        return false;
      }
      if (!appConfirm(
        `رصيد "${product?.name || productId}" سالب بالفعل (${beforeQty}) من بيع زيادة، والتعديل هينزّله ${afterQty}.\n\n` +
        'الرصيد السالب مسموح، والصنف بيظهر «رصيد سالب — محتاج جرد». تحب تكمل التعديل؟'
      )) return false;
    }

    let products = [...dataRef.current.products];
    // reverse old
    for (const item of old.items) {
      products = products.map(p => p.id === item.productId ? { ...p, currentStock: p.currentStock - item.quantity } : p);
    }
    // apply new
    for (const item of itemsWithCost) {
      products = products.map(p => p.id === item.productId ? { ...p, currentStock: p.currentStock + item.quantity } : p);
    }

    // طبقات التكلفة لازم تتظبط مع الكمية، وإلا تقييم المخزون يفضل على القديم بصامت.
    // (العيب المقيس: تعديل الاستلام كان بيصلّح الكمية والحركة وبيسيب الطبقة القديمة.)
    // الحساب: الطبقة القديمة بتتشال، واللي اتباع منها بالفعل بيفضل بتكلفته في الفاتورة،
    // والطبقة الجديدة بتاخد الباقي على الرف بتكلفتها الجديدة.
    const layers: InventoryLayer[] = (healedData.inventoryLayers || []).map((l: any) => ({ ...l }));
    // B4/U-060: المستهلك مجمّع لكل صنف (لا لكل سطر على كامل المتبقي):
    // سطرا 5+5 ومتبقٍّ 6 ⇒ مستهلك 4. وكامل الاستهلاك بلا طبقات من الشرائح.
    const consumedByProduct = new Map<string, number>();
    const grossConsumedByProduct = new Map<string, number>();
    for (const pid of new Set(old.items.map((i: any) => i.productId))) {
      consumedByProduct.set(pid, consumedFromReceipt(healedData, old, pid));
      const totalQty = old.items.filter((i: any) => i.productId === pid)
        .reduce((sum: number, i: any) => sum + (Number(i.quantity) || 0), 0);
      const remainingOwn = layers.filter(l => l.receiptId === old.id && l.productId === pid)
        .reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
      grossConsumedByProduct.set(pid, Math.max(0, totalQty - remainingOwn));
    }
    const newByProduct = new Map<string, { qty: number; value: number; knownQty: number; knownValue: number }>();
    for (const item of itemsWithCost) {
      const prev = newByProduct.get(item.productId) || { qty: 0, value: 0, knownQty: 0, knownValue: 0 };
      prev.qty += item.quantity;
      prev.value += item.quantity * item.unitCost;
      if (isKnownUnitCost(item.unitCost, (item as any).costZeroKnown)) { prev.knownQty += item.quantity; prev.knownValue += item.quantity * item.unitCost; }
      newByProduct.set(item.productId, prev);
    }
    let rebuiltLayers = layers.filter(l => l.receiptId !== old.id);
    // سطر لكل بند بتكلفته وتاريخ الاستلام المعدَّل، والمستهلك الإجمالي
    // يتوزع على السطور بترتيبها؛ طبقات مرتجع العميل (origin) تتسعّر لاحقًا.
    const consumedLeftByProduct = new Map(grossConsumedByProduct);
    const shelfLeftByProduct = new Map<string, number>();
    for (const [productId] of newByProduct) {
      const consumed = grossConsumedByProduct.get(productId) || 0;
      // E1030 (بند 3): «مكان الرف» كان الرصيد النهائي ناقص طبقات
      // الغير، ففائض طبقات قائم (رصيد 0 وطبقات 10×60) ابتلع طبقة
      // الاستلام المعدَّل كلها صامتًا (تعديل تكلفة 3×70←80 مسح 3×80
      // وبقيت الطبقات 10 لا 13). هوية الطبقة هي الحقيقة: باقي
      // الاستلام على الرف = كميته الجديدة ناقص ما استُهلك منه
      // فعلًا، وطبقات الغير (الفائض) تفضل زي ما هي — القص العرضي
      // آخر العملية هدفه الرصيد + الفائض القائم فلا يمس أيًّا منهما.
      shelfLeftByProduct.set(productId, Math.max(0,
        newByProduct.get(productId)!.qty - consumed));
    }
    itemsWithCost.forEach((item, itemIdx) => {
      const productId = item.productId;
      const lineQty = Number(item.quantity) || 0;
      if (!(lineQty > 0)) return;
      const consumedLeft = consumedLeftByProduct.get(productId) || 0;
      const taken = Math.min(lineQty, consumedLeft);
      consumedLeftByProduct.set(productId, consumedLeft - taken);
      const shelfRoom = shelfLeftByProduct.get(productId) || 0;
      const onShelf = Math.max(0, Math.min(lineQty - taken, shelfRoom));
      shelfLeftByProduct.set(productId, Math.max(0, shelfRoom - onShelf));
      if (onShelf > 0.00001) {
        const unitCost = Number(item.unitCost) || 0;
        rebuiltLayers.push({
          id: generateId(), productId, quantity: onShelf, unitCost,
          costUnknown: (!(unitCost > 0) && (item as any).costZeroKnown !== true) || undefined,
          ...((item as any).costZeroKnown === true && unitCost === 0 ? { costZeroKnown: true } : {}),
          receiptId: old.id, sourceLineIndex: itemIdx, date: s.date
        } as any);
      }
    });
    // B4/U-061: آخر سعر شراء من المعروف فقط — صفر/مختلط لا يمسحه ولا ينصّفه
    for (const [productId, agg] of newByProduct) {
      if (!(agg.knownQty > 0)) continue;
      const knownAvg = agg.knownValue / agg.knownQty;
      products = products.map(p => (p.id === productId ? { ...p, purchasePrice: knownAvg } : p));
    }

    // B4/U-060/068: فرق التكلفة بالمصدر (شرائح receiptId) لا بأقدم فواتير
    // الصنف ولا بمطابقة السعر. نصف مرتجع من الاستلام يُسعَّر نصفه فقط.
    const oldCostByProduct = new Map<string, { qty: number; value: number }>();
    for (const item of old.items) {
      const prev = oldCostByProduct.get(item.productId) || { qty: 0, value: 0 };
      prev.qty += Number(item.quantity) || 0;
      prev.value += (Number(item.quantity) || 0) * (Number((item as any).unitCost) || 0);
      oldCostByProduct.set(item.productId, prev);
    }
    const newCostByProduct = new Map<string, number>();
    for (const [productId, agg] of newByProduct) {
      newCostByProduct.set(productId, agg.knownQty > 0 ? agg.knownValue / agg.knownQty : 0);
    }
    // تكلفة جديدة لسطر مصدر بعينه: نفس ترتيب ظهور الصنف في الجديد
    const newLineForSlice = (productId: string, sourceLineIndex?: number): any => {
      const oldLines = old.items.map((it: any, idx: number) => ({ it, idx })).filter(x => x.it.productId === productId);
      const newLines = itemsWithCost.filter(it => it.productId === productId);
      if (!newLines.length) return null;
      const occ = sourceLineIndex != null ? oldLines.findIndex(x => x.idx === sourceLineIndex) : -1;
      return occ >= 0 && occ < newLines.length ? newLines[occ] : newLines[newLines.length - 1];
    };
    const newCostForSlice = (productId: string, sourceLineIndex?: number): number => {
      const oldLines = old.items.map((it: any, idx: number) => ({ it, idx })).filter(x => x.it.productId === productId);
      const newLines = itemsWithCost.filter(it => it.productId === productId);
      if (!newLines.length) return 0;
      const occ = sourceLineIndex != null ? oldLines.findIndex(x => x.idx === sourceLineIndex) : -1;
      const pick = occ >= 0 && occ < newLines.length ? newLines[occ] : newLines[newLines.length - 1];
      return Number(pick.unitCost) || 0;
    };
    const adjustSlices = (item: any): any | null => {
      if (!Array.isArray(item.costSlices) || !item.costSlices.some((sl: any) => sl.receiptId === old.id)) return null;
      const slices = item.costSlices.map((sl: any) => {
        if (sl.receiptId !== old.id) return sl;
        const nl = newLineForSlice(item.productId, sl.sourceLineIndex);
        const nc = nl ? Number(nl.unitCost) || 0 : 0;
        const known = isKnownUnitCost(nc, nl?.costZeroKnown);
        const out: any = { ...sl, unitCost: known ? nc : null, date: s.date };
        if (known && nc === 0) out.costZeroKnown = true; else delete out.costZeroKnown;
        delete out.costUnknown;
        return out;
      });
      const sum = summarizeSlices(slices);
      const qty = Number(item.quantity) || 0;
      return { ...item, costSlices: slices,
        knownQty: sum.knownQty > 0 ? sum.knownQty : undefined,
        knownCostTotal: sum.knownCostTotal > 0 ? sum.knownCostTotal : undefined,
        costZeroKnown: sum.unknownQty <= 0.00001 && sum.knownQty > 0 && sum.knownCostTotal === 0 ? true : undefined,
        costShortfallQty: sum.unknownQty > 0 ? sum.unknownQty : undefined,
        costUnknown: sum.unknownQty > 0 ? true : undefined,
        costAtSale: sum.unknownQty > 0 ? null : (qty > 0 ? sum.knownCostTotal / qty : item.costAtSale) };
    };
    // ميزانية مستهلك قديم واحدة مشتركة بين فواتير ومرتجعات مندوب بلا شرائح:
    // المستهلك الصافي ناقص كل الشرائح، وتتخصم مرة واحدة بأي باب (U-060/068)
    const legacyLeftByProduct = new Map<string, number>();
    {
      const slicedAll = new Map<string, number>();
      const scanSlices = (rows: any[], sign: number) => {
        for (const row of rows || []) {
          if (sign < 0 && row.cancelledAt) continue;
          for (const it of row.items || []) {
            for (const sl of it.costSlices || []) {
              if (sl.receiptId === old.id) {
                slicedAll.set(it.productId, (slicedAll.get(it.productId) || 0) + sign * (Number(sl.quantity) || 0));
              }
            }
          }
        }
      };
      scanSlices(dataRef.current.invoices || [], 1);
      scanSlices(dataRef.current.representativeReturns || [], 1);
      scanSlices(dataRef.current.returns || [], -1);
      for (const [pid, consumedNet] of consumedByProduct) {
        legacyLeftByProduct.set(pid, Math.max(0, consumedNet - Math.max(0, slicedAll.get(pid) || 0)));
      }
    }
    let invoicesNext = dataRef.current.invoices;
    let returnsNext = dataRef.current.returns;
    {
      let anySlice = false;
      invoicesNext = invoicesNext.map((inv: any) => {
        let changed = false;
        const items = (inv.items || []).map((it: any) => {
          const adj = adjustSlices(it);
          if (adj) { anySlice = true; changed = true; return adj; }
          return it;
        });
        return changed ? { ...inv, items, updatedAt: new Date().toISOString() } : inv;
      });
      returnsNext = (returnsNext || []).map((r: any) => {
        if (r.cancelledAt) return r;
        let changed = false;
        const items = (r.items || []).map((it: any) => {
          const adj = adjustSlices(it);
          if (adj) { changed = true; return adj; }
          return it;
        });
        if (!changed) return r;
        const totalCost = items.reduce((sum: number, it: any) =>
          sum + (it.knownCostTotal != null ? Number(it.knownCostTotal) : (it.costAtSale != null ? Number(it.costAtSale) * Number(it.quantity || 0) : 0)), 0);
        return { ...r, items, totalCost: Math.round(totalCost * 100) / 100 };
      });
      // طبقات مرتجع عميل أصلها هذا الاستلام تتسعّر بتكلفته الجديدة
      for (const l of rebuiltLayers) {
        if ((l as any).originReceiptId === old.id) {
          const nl = newLineForSlice(l.productId, (l as any).sourceLineIndex);
          const nc = nl ? Number(nl.unitCost) || 0 : 0;
          l.unitCost = nc;
          (l as any).costUnknown = isKnownUnitCost(nc, nl?.costZeroKnown) ? undefined : true;
          (l as any).costZeroKnown = nl?.costZeroKnown === true && nc === 0 ? true : undefined;
          l.date = s.date;
        }
      }
      // قديم بلا شرائح: توزيع مقيّد بميزانية المستهلك المشتركة
      // وبمطابقة تكلفة قديمة وتاريخ لا يسبق الاستلام — لا أقدم فواتير بلا
      // مصدر. كان الشرط «مفيش أي شريحة في كل الفواتير» ففاتورة قديمة واحدة
      // وسط جداد ما تتسعّرش أبدًا (U-060).
      {
        void anySlice;
        for (const [productId] of consumedByProduct) {
          const consumed = legacyLeftByProduct.get(productId) || 0;
          if (!(consumed > 0.00001)) continue;
          const oldAgg = oldCostByProduct.get(productId);
          const newUnit = newCostByProduct.get(productId);
          if (!oldAgg?.qty || newUnit == null) continue;
          const oldUnit = oldAgg.value / oldAgg.qty;
          if (Math.abs(newUnit - oldUnit) < 0.0000001) continue;
          let left = consumed;
          const ordered = invoicesNext.map((inv: any, idx: number) => ({ inv, idx }))
            .filter(x => String(x.inv.date) >= String(old.date))
            .sort((a: any, b: any) => String(a.inv.date).localeCompare(String(b.inv.date)) || a.idx - b.idx);
          const touched = new Map<string, any>();
          for (const { inv } of ordered) {
            if (left <= 0.00001) break;
            let changed = false;
            const items = (inv.items || []).map((it: any) => {
              if (it.productId !== productId || left <= 0.00001 || it.costAtSale == null) return it;
              if (Math.abs(Number(it.costAtSale) - oldUnit) > 0.005) return it;
              if (Array.isArray(it.costSlices) && it.costSlices.length) return it;
              const take = Math.min(Number(it.quantity) || 0, left);
              left -= take;
              const qty = Number(it.quantity) || 0;
              // بلا تقريب سعر وحدة: التقريب كان بيخترع/يضيّع قرشًا في الإجمالي
              const nextTotal = (Number(it.costAtSale) * qty) + take * (newUnit - oldUnit);
              const nextUnit = qty > 0 ? nextTotal / qty : it.costAtSale;
              if (Math.abs(nextUnit - Number(it.costAtSale)) < 0.0000001) return it;
              changed = true;
              return { ...it, costAtSale: nextUnit, knownCostTotal: Math.round(nextTotal * 100) / 100, knownQty: qty };
            });
            if (changed) touched.set(inv.id, { ...inv, items, updatedAt: new Date().toISOString() });
          }
          legacyLeftByProduct.set(productId, Math.max(0, left));
          if (touched.size) invoicesNext = invoicesNext.map((inv: any) => touched.get(inv.id) || inv);
        }
      }
    }
    let repReturnsNext = dataRef.current.representativeReturns || [];
    {
      let anySlice = false;
      repReturnsNext = repReturnsNext.map((r: any) => {
        let changed = false;
        const items = (r.items || []).map((it: any) => {
          if (!Array.isArray(it.costSlices) || !it.costSlices.some((sl: any) => sl.receiptId === old.id)) return it;
          anySlice = true; changed = true;
          const slices = it.costSlices.map((sl: any) => {
            if (sl.receiptId !== old.id) return sl;
            const nl = newLineForSlice(it.productId, sl.sourceLineIndex);
            const nc = nl ? Number(nl.unitCost) || 0 : 0;
            const known = isKnownUnitCost(nc, nl?.costZeroKnown);
            const out: any = { ...sl, unitCost: known ? nc : null, date: s.date };
            if (known && nc === 0) out.costZeroKnown = true; else delete out.costZeroKnown;
            return out;
          });
          const sum = summarizeSlices(slices);
          const qty = Number(it.quantity) || 0;
          return { ...it, costSlices: slices, unitPrice: qty > 0 ? sum.knownCostTotal / qty : 0,
            knownQty: sum.knownQty || undefined, knownCostTotal: sum.knownCostTotal || undefined,
            costZeroKnown: sum.unknownQty <= 0.00001 && sum.knownQty > 0 && sum.knownCostTotal === 0 ? true : undefined,
            costUnknownQty: sum.unknownQty > 0 ? sum.unknownQty : undefined };
        });
        if (!changed) return r;
        const totalValue = Math.round(items.reduce((sum: number, it: any) =>
          sum + (Number(it.unitPrice) || 0) * (Number(it.quantity) || 0), 0) * 100) / 100;
        const costUnknownQty = items.reduce((sum: number, it: any) => sum + (Number(it.costUnknownQty) || 0), 0);
        return { ...r, items, totalValue, costUnknownQty: costUnknownQty > 0 ? costUnknownQty : undefined };
      });
      {
        // قديم بلا شرائح: بقدر ما تبقى من ميزانية المستهلك المشتركة بعد
        // الفواتير، لا كل كمية المرتجع بمطابقة سعر، ولا مرتجع قبل تاريخ
        // الاستلام (U-068). كان «مفيش أي شريحة إطلاقًا» بيحبس القديم لو
        // فيه مرتجع جديد واحد، والميزانية كانت تتخصم مرتين.
        const leftByProduct = legacyLeftByProduct;
        void anySlice;
        repReturnsNext = repReturnsNext.map((r: any) => {
          if (r.representativeId !== (old as any).representativeId) return r;
          if (String(r.date || '') < String(old.date || '')) return r;
          let changed = false;
          const items = (r.items || []).map((it: any) => {
            const left = leftByProduct.get(it.productId) || 0;
            if (!(left > 0.00001)) return it;
            if (Array.isArray(it.costSlices) && it.costSlices.length) return it;
            const oldAgg = oldCostByProduct.get(it.productId);
            const newUnit = newCostByProduct.get(it.productId);
            if (!oldAgg?.qty || newUnit == null) return it;
            const oldUnit = oldAgg.value / oldAgg.qty;
            if (Math.abs((Number(it.unitPrice) || 0) - oldUnit) > 0.005) return it;
            const qty = Number(it.quantity) || 0;
            const take = Math.min(qty, left);
            leftByProduct.set(it.productId, left - take);
            const unitPrice = qty > 0 ? ((qty - take) * oldUnit + take * newUnit) / qty : 0;
            if (Math.abs(unitPrice - (Number(it.unitPrice) || 0)) < 0.000001) return it;
            changed = true;
            return { ...it, unitPrice, ...(Number(it.knownQty) > 0 ? { knownCostTotal: Math.round(unitPrice * Number(it.knownQty) * 100) / 100 } : {}) };
          });
          if (!changed) return r;
          const totalValue = Math.round(items.reduce((sum: number, it: any) =>
            sum + Number(it.unitPrice || 0) * Number(it.quantity || 0), 0) * 100) / 100;
          return { ...r, items, totalValue };
        });
      }
    }

    // D-19 (r43، عيب مقاس): التعديل كان بيبني الاستلام من الكائن اللي جاي بس
    // (`...s`)، فأي حقل مش في الطلب بيتشال — `representativeId` و`paidAmount`
    // و`notes`. النتيجة المقاسة: استلام ١٠@٦٠ اتصلّح لـ٨@٦٠ ⇒ المخزون ٨ صح
    // ورصيد المندوب بقى **٠** بدل ٤٨٠ (الاستلام خرج من حساب المندوب لأنه بقى
    // بلا صاحب). القاعدة: التعديل **يدمج** مع القديم — الطلب بيغيّر اللي فيه بس.
    const newReceipt = {
      ...old,
      ...s,
      items: itemsWithCost,
      totalValue,
      costUnknownQty: itemsWithCost.filter(i => !(Number(i.unitCost) > 0) && (i as any).costZeroKnown !== true)
        .reduce((sum, i) => sum + (Number(i.quantity) || 0), 0) || undefined,
      id: old.id,
      createdAt: old.createdAt
    } as any;

    // AGP-085 (P-033): الحركة الأصلية **بتفضل** في السجل، والتعديل بيتسجل زوج
    // عليها (إلغاء + كمية جديدة) — زي قيد الحذف العكسي -REV. قبل كده كانت
    // الحركة الأصلية بتتشال، فمجموع حركات الاستلام = ‎-4 والمخزون ٦: الكشف
    // ماكانش بيجمع على الرصيد خالص.
    let movements = [...(dataRef.current.stockMovements || [])];
    // B4/U-035: فرق صافٍ لكل صنف في نفس التاريخ — لا خروج قديم بتاريخ ودخول
    // جديد بتاريخ آخر فوق الأصلية. نقل التاريخ وحده زوج كامل بين فترتين.
    {
      const oldBy = new Map<string, { qty: number; name: string }>();
      const newBy = new Map<string, { qty: number; name: string }>();
      for (const item of old.items) {
        const e = oldBy.get(item.productId) || { qty: 0, name: item.productName };
        e.qty += Number(item.quantity) || 0; oldBy.set(item.productId, e);
      }
      for (const item of itemsWithCost) {
        const e = newBy.get(item.productId) || { qty: 0, name: item.productName };
        e.qty += Number(item.quantity) || 0; newBy.set(item.productId, e);
      }
      const dateChanged = String(s.date) !== String(old.date || '');
      for (const pid of new Set([...oldBy.keys(), ...newBy.keys()])) {
        const oldQty = oldBy.get(pid)?.qty || 0;
        const newQty = newBy.get(pid)?.qty || 0;
        const name = newBy.get(pid)?.name || oldBy.get(pid)?.name || pid;
        if (dateChanged) {
          if (oldQty > 0) movements.push({ id: generateId(), createdAt: new Date().toISOString(), productId: pid, productName: name, type: 'out', quantity: oldQty, reference: old.id, date: String(old.date), notes: 'تعديل استلام - نقل تاريخ (إلغاء قديم)' });
          if (newQty > 0) movements.push({ id: generateId(), createdAt: new Date().toISOString(), productId: pid, productName: name, type: 'in', quantity: newQty, reference: old.id, date: s.date, notes: 'تعديل استلام - نقل تاريخ (كمية جديدة)' });
        } else if (Math.abs(newQty - oldQty) > 0.00001) {
          const delta = newQty - oldQty;
          movements.push({ id: generateId(), createdAt: new Date().toISOString(), productId: pid, productName: name,
            type: delta > 0 ? 'in' : 'out', quantity: Math.abs(delta), reference: old.id, date: s.date,
            notes: `تعديل استلام - فرق كمية (${oldQty} ← ${newQty})` });
        }
      }
    }
    {
      const trimNotes: string[] = [];
      for (const pid of new Set([...old.items.map(i => i.productId), ...itemsWithCost.map(i => i.productId)])) {
        const finalStock = products.find(pr => pr.id === pid)?.currentStock ?? 0;
        const trimmed = trimPhantomLayers(rebuiltLayers, pid, Math.max(0, finalStock) + layerSurplusBefore(healedData, pid), healedData);
        if (trimmed.qty > 0.00001) trimNotes.push(trimNote(products.find(pr => pr.id === pid)?.name || pid, trimmed));
      }
      if (!confirmTrimUnknown(trimNotes)) return false;
    }

    // M-008: نقل تاريخ الاستلام يعيد FIFO زمنيًا على أصنافه (شرائح البيوع
    // والمرتجعات وطبقات الرف من إعادة بناء واحدة بثوابت). لو الصنف غير
    // مؤهل (تسويات/قديم بلا شرائح/كميات لا تتجمع) والنقل بيعدّي بيعًا
    // مستهلكًا، النقل بيتمنع برسالة بدل توزيع كاذب.
    let fifoReplayNote = '';
    if (String(s.date) !== String(old.date || '')) {
      const productIds = [...new Set([...old.items.map((i: any) => i.productId),
        ...itemsWithCost.map(i => i.productId)])];
      const candidate: any = {
        ...dataRef.current,
        stockReceipts: dataRef.current.stockReceipts.map(r => r.id === id ? newReceipt : r),
        invoices: invoicesNext, returns: returnsNext,
        representativeReturns: repReturnsNext, inventoryLayers: rebuiltLayers, products
      };
      const replay = replayFifoForProducts(candidate, productIds,
        new Map(Object.entries(stockMap).map(([k, v]) => [k, Number(v)])));
      if (replay.ok) {
        invoicesNext = replay.invoices as any;
        returnsNext = replay.returns as any;
        repReturnsNext = replay.representativeReturns as any;
        rebuiltLayers = replay.inventoryLayers as any;
        fifoReplayNote = ' — اتعاد ترتيب تكلفة FIFO على التاريخ الجديد';
      } else {
        const lo = String(old.date || '') < String(s.date) ? String(old.date || '') : String(s.date);
        const hi = String(old.date || '') < String(s.date) ? String(s.date) : String(old.date || '');
        const crossesSale = (dataRef.current.invoices || []).some((inv: any) =>
          String(inv.date || '') >= lo && String(inv.date || '') <= hi
          && (inv.items || []).some((it: any) => productIds.includes(it.productId)
            && (it.costSlices || []).some((sl: any) => sl.receiptId === old.id)));
        const crossesAnySale = (dataRef.current.invoices || []).some((inv: any) =>
          String(inv.date || '') > lo && String(inv.date || '') < hi
          && (inv.items || []).some((it: any) => productIds.includes(it.productId)));
        if (crossesSale || crossesAnySale) {
          appAlert(
            `مينفعش تنقل تاريخ الاستلام من ${old.date} إلى ${s.date}: النقل بيعدّي بيعًا مسجلًا، `
            + `وإعادة ترتيب تكلفة FIFO مش آمنة هنا (${replay.reason || 'بيانات لا تتجمع'}). `
            + 'التاريخ والكميات والتكلفة زي ما هي — صحّح البيع/التسوية الأول أو سيب التاريخ.');
          return false;
        }
        fifoReplayNote = ` — إعادة FIFO ما اتعملتش (${replay.reason || ''}) والنقل لا يعبر بيعًا`;
      }
    }
    // U-33: تعديل تكلفة استلام يعيد تسعير ربح قديم — تأكيد صريح قبل الحفظ
    // يعرض الربح قبل/بعد (بالمصروفات نفسها) وسطور التكلفة المتغيرة.
    // الإلغاء = لا حفظ إطلاقًا.
    {
      const costChanges: string[] = [];
      const maxLines = Math.max(old.items.length, itemsWithCost.length);
      for (let i = 0; i < maxLines; i++) {
        const o: any = old.items[i]; const n: any = itemsWithCost[i];
        const oCost = o ? Number(o.unitCost) || 0 : null;
        const nCost = n ? Number(n.unitCost) || 0 : null;
        const oGift = o?.costZeroKnown === true; const nGift = n?.costZeroKnown === true;
        if (oCost !== nCost || oGift !== nGift) {
          costChanges.push(`${(n || o)?.productName || ''}: تكلفة الوحدة ${oCost ?? '—'}${oGift ? ' (هدية مؤكدة)' : ''} ← ${nCost ?? '—'}${nGift ? ' (هدية مؤكدة)' : ''}`);
        }
      }
      if (costChanges.length) {
        const expenses = totalExpenses(dataRef.current.expenses as any);
        const fmt = (v: number) => `${Math.round(v * 100) / 100} ${getDisplayCurrency()}`;
        const before = applyExpensesToProfit(
          computeProfit(dataRef.current.invoices as any, dataRef.current.returns as any, dataRef.current.products), expenses);
        const after = applyExpensesToProfit(
          computeProfit(invoicesNext as any, returnsNext as any, products as any), expenses);
        const beforeLabel = profitValueLabel(before, fmt);
        const afterLabel = profitValueLabel(after, fmt);
        if (beforeLabel !== afterLabel || Math.abs(before.netProfit - after.netProfit) > 0.005) {
          if (!appConfirm(
            `تعديل تكلفة الاستلام هيعيد تسعير ربح بيعات قديمة من نفس الاستلام.\n`
            + costChanges.join('\n')
            + `\nصافي الربح قبل التعديل: ${beforeLabel}`
            + `\nصافي الربح بعد التعديل: ${afterLabel}`
            + `\n\nموافق يعني الحفظ بالأثر ده. الإلغاء يعني مفيش أي تغيير يتحفظ.`
          )) return false;
        }
      }
    }
    let overpaidAuditGap = 0;
    const updateWrite = persist({
      ...data,
      stockReceipts: dataRef.current.stockReceipts.map(r => r.id === id ? newReceipt : r),
      products,
      stockMovements: movements,
      inventoryLayers: rebuiltLayers,
      invoices: invoicesNext,
      returns: returnsNext,
      representativeReturns: repReturnsNext,
      payments: (() => {
        // الدفعة المالية المرتبطة بالاستلام لازم تتبع المبلغ المسدد الجديد.
        // العيب المقيس: المسدد بقى ٤٠ والدفعة فضلت ١٠٠ ⇒ رصيد المندوب غلط بـ٦٠.
        // E197: لو إجمالي الاستلام اتغيّر بتعديل التكلفة، الدفعة المرتبطة لازم تتبعه.
        const oldTotalValue = Number((old as any).totalValue) || 0;
        const wasFullyPaid = oldTotalValue > 0 && Math.abs((Number((old as any).paidAmount) || 0) - oldTotalValue) < 0.005;
        // D-21 (r45، عيب مقاس): الحمولة الناقصة كانت بتتصوّر «المدفوع = صفر» لأن
        // `s.paidAmount` غايب ⇒ الكود بيمسح صف الدفعة المرتبط (payments بقت [])
        // والرصيد يطلع ٤٨٠ بدل ٢٨٠. الفلوس ما تتلمسش إلا لو الحقل **موجود** في الطلب.
        const patchHasPaid = Object.prototype.hasOwnProperty.call(s as any, 'paidAmount');
        const rawNewPaid = patchHasPaid ? (Number((s as any).paidAmount) || 0) : (Number((old as any).paidAmount) || 0);
        void wasFullyPaid;
        // R15: كان بيقص المدفوع بصامت (300 ← 120). لو المدفوع أكبر من الإجمالي
        // الجديد، بنسيبه زي ما هو وبنعلّم الفرق — القص بيخفي فلوس دفعها العميل.
        const overpaidGap = Math.max(0, Math.round((rawNewPaid - totalValue) * 100) / 100);
        // AGP-126 (P-075): الفرق كان بيتكتب لما يزيد بس، ومايتصفّرش لو التعديل
        // رفع الإجمالي ⇒ «دفعة زيادة» كاذبة في الكشف وقائمة الاستلامات. بقى
        // بيتحسب كل مرة: صفر معناه يمسح الحقل والملاحظة.
        (newReceipt as any).overpaidGap = overpaidGap;
        if (overpaidGap <= 0.005) delete (newReceipt as any).overpaidNote;
        if (overpaidGap > 0.005) {
          (newReceipt as any).overpaidNote = `المدفوع ${rawNewPaid} أكبر من إجمالي الاستلام بعد التعديل (${totalValue}) — الفرق ${overpaidGap} مسجَّل كدفعة زيادة، ما اقصّش.`;
          // التدقيق بعد نجاح الحفظ — جوّه persist كان بيضيع تحت الكتابة
          overpaidAuditGap = overpaidGap;
        }
        // R38 (قرار المالك ١٤ ديسمبر): صف الدفعة = **الكاش الفعلي اللي المندوب دفعه،
        // دايماً، بلا قص في أي فرع**. القص (كان بيحصل لما الاستلام مدفوع بالكامل
        // وإجماليه ينزل) كان بيخلّي الدفاتر تقول إنه دفع أقل من اللي دفعه، والفرق
        // كان بيتخصم تاني في رصيد المندوب ⇒ الزيادة تتحسب مرتين.
        const newPaid = rawNewPaid;
        const oldPaid = Number((old as any).paidAmount) || 0;
        let list = [...(dataRef.current.payments || [])];
        // مفيش `paidAmount` في الطلب ⇒ مفيش أي تغيير في الدفعات، ولا صف بيتشال.
        // B5/U-033: الدفعة القديمة المربوطة بملاحظة حرفية (بلا receiptId)
        // كانت لا تتحرك مع تاريخ/مندوب الاستلام ولا تُحسب مربوطة هنا.
        const isLegacyLinked = (p: any) => !p.receiptId && !p.stockReceiptId
          && p.representativeId === (old as any).representativeId
          && normalizeNote(p.notes) === normalizeNote(legacyPaymentNote(old.id));
        if (patchHasPaid && Math.abs(newPaid - oldPaid) > 0.00001) {
          const linked = list.filter(p => p.receiptId === old.id || p.stockReceiptId === old.id || isLegacyLinked(p));
          if (newPaid <= 0) {
            list = list.filter(p => !(p.receiptId === old.id || p.stockReceiptId === old.id || isLegacyLinked(p)));
          } else if (linked.length === 0) {
            list.push({
              id: generateId(), receiptId: old.id, representativeId: s.representativeId,
              representativeName: s.representativeName, amount: newPaid, date: s.date,
              notes: 'سداد مع فاتورة استلام ' + old.id.slice(0, 8), createdAt: new Date().toISOString()
            });
          } else {
            const first = linked[0];
            list = list
              .filter(p => !(p.receiptId === old.id || p.stockReceiptId === old.id || isLegacyLinked(p)) || p.id === first.id)
              .map(p => (p.id === first.id ? { ...p, receiptId: old.id, amount: newPaid, date: s.date } : p));
          }
          (newReceipt as any).paidAmount = newPaid;
        }
        // AGP-126 (P-075): تعديل مندوب/تاريخ الاستلام كان بيسيب الدفعة المربوطة
        // على المندوب القديم والتاريخ القديم ⇒ كشف المندوب ورصيده مايتطابقوش.
        const nextRepId = String((s as any).representativeId ?? (old as any).representativeId ?? '');
        const nextRepName = String((s as any).representativeName ?? (old as any).representativeName ?? '');
        const nextDate = String(s.date || (old as any).date || '');
        list = list.map((p: any) => ((p.receiptId === old.id || p.stockReceiptId === old.id || isLegacyLinked(p))
          ? { ...p, receiptId: old.id, representativeId: nextRepId, representativeName: nextRepName, date: nextDate }
          : p));
        return list;
      })()
    });
    // AGP-126: نتيجة persist كانت بتتجاهل ⇒ «تم» كاذبة. النتيجة بترجع.
    if (updateWrite === false) return false;
    if (overpaidAuditGap > 0.005) {
      addAudit('update', 'stockReceipt', id, `فرق دفع زيادة ${overpaidAuditGap} — ما اقصّش بصامت`);
    }
    addAudit('update', 'stockReceipt', id, s.representativeName + ' | طبقات التكلفة اتظبطت على الكمية الجديدة' + fifoReplayNote + healNote);
    return true;
  };

  /* ---------------------------------------------------------------- */
  /* بضاعة أول المدة                                                    */
  /* مستند منفصل: بيدخل الكمية كطبقة تكلفة زي أي استلام، ومش بيتسجّل    */
  /* كاستلام فمفيش عدّ مزدوج. لكن قرار المالك ١٨ ديسمبر ٢٠٢٦ (F-09):    */
  /* السطر تحت مندوب شركة = دين على المحل للمندوب/الشركة في رصيده       */
  /* وكشفه (repBalance مشتق من المستند المعتمد)، والدفعات تقلّله.       */
  /* ---------------------------------------------------------------- */

  const openingDocs = (base: AppData): OpeningStockDoc[] => (base.openingStockDocs || []);

  const nextOpeningNumber = (date: string, docs: OpeningStockDoc[], exceptId?: string): string =>
    openingDocNumber(docs.filter(d => d.id !== exceptId).map(d => d.number), date);

  const createOpeningDoc = (input: {
    date?: string; createdBy?: string; entryMode?: OpeningEntryMode; notes?: string; lines?: OpeningStockLine[];
    /** توكن الضغطة: نفس التوكن = نفس المستند، مش مستند تاني */
    requestId?: string;
  } = {}): OpeningStockDoc => {
    const base = loadData();
    // دوسة مزدوجة على «إنشاء مستند» كانت بتعمل مستندين (مقيس على 2a00407b:
    // OPN-20261201-0001 و OPN-20261201-0002). التوكن محفوظ على المستند نفسه،
    // فالتانية بترجّع الأول. وضغطة جديدة بعد ثانية بتاخد توكن جديد فبتعدّي.
    if (input.requestId) {
      const existing = openingDocs(base).find(d => d.requestId === input.requestId);
      if (existing) return existing;
    }
    const date = input.date && isValidDateString(input.date)
      ? input.date
      : localDateString();
    const doc: OpeningStockDoc = {
      id: generateId(),
      number: nextOpeningNumber(date, openingDocs(base)),
      date,
      createdBy: input.createdBy || '',
      status: 'draft',
      entryMode: input.entryMode || 'manual',
      lines: input.lines || [],
      adjustments: [],
      notes: input.notes || '',
      createdAt: new Date().toISOString(),
      ...(input.requestId ? { requestId: input.requestId } : {})
    };
    persist({ ...base, openingStockDocs: [...openingDocs(base), doc] });
    addAudit('create', 'openingStock', doc.id, `${doc.number} مسودة (${doc.lines.length} سطر)`);
    return doc;
  };

  /** تعديل المسودة بس — المعتمد بيتصلّح بتسوية، مش بتغيير الأصل */
  const updateOpeningDoc = (id: string, patch: Partial<OpeningStockDoc>): { ok: boolean; error?: string } => {
    const base = loadData();
    const doc = openingDocs(base).find(d => d.id === id);
    if (!doc) return { ok: false, error: 'المستند غير موجود' };
    if (doc.status !== 'draft') {
      return {
        ok: false,
        error: 'المستند معتمد — التعديل بقى بتسوية أو دفعة إضافية، مش بتغيير الأصل'
      };
    }
    const next: OpeningStockDoc = { ...doc, ...patch, adjustments: doc.adjustments || [] };
    if (patch.date && patch.date !== doc.date) {
      if (!isValidDateString(patch.date)) return { ok: false, error: `التاريخ غير صالح: «${patch.date}»` };
      next.number = nextOpeningNumber(patch.date, openingDocs(base), id);
    }
    next.lines = (patch.lines || doc.lines || []).map(l => ({ ...l }));
    // R38: قواعد الفلوس على **الحفظ** مش على الاعتماد بس — تكلفة ٦٠٫٠٠٥ كانت
    // بتتحفظ في المسودة بلا كلمة، والاعتماد هو اللي كان بيرفضها.
    {
      const moneyErrors = validateOpeningDraftMoney(next.lines);
      if (moneyErrors.length) return { ok: false, error: moneyErrors.join('\n') };
    }
    // طريقة الإدخال — تلات قيم، وكل واحدة ليها سبب واضح:
    // «استيراد» لو أي سطر جاي من ملف، «مجمّع» لو المستخدم بنى المستند من
    // شاشة التجميع (حسب الشركة والمندوب) وبيفضل لاصق، وإلا «يدوي».
    // الترتيب مقصود: الملف أقوى دليل من التجميع، والتجميع أقوى من الافتراضي.
    if (patch.entryMode) {
      next.entryMode = patch.entryMode;
    } else if (next.lines.some(l => l.sourceGroup === 'استيراد')) {
      next.entryMode = 'import';
    } else if (doc.entryMode === 'aggregated') {
      next.entryMode = 'aggregated';
    } else {
      next.entryMode = 'manual';
    }
    // E1033: حفظ مسودة متطابق (ضغطة مزدوجة) بلا أثر — لا حفظ ولا سطر
    // تدقيق مكرر. أي اختلاف فعلي بيتحفظ عادي.
    if (JSON.stringify(next) === JSON.stringify(doc)) return { ok: true };
    persist({ ...base, openingStockDocs: openingDocs(base).map(d => (d.id === id ? next : d)) });
    addAudit('update', 'openingStock', id, next.number);
    return { ok: true };
  };

  const deleteOpeningDoc = (id: string): { ok: boolean; error?: string } => {
    const base = loadData();
    const doc = openingDocs(base).find(d => d.id === id);
    if (!doc) return { ok: false, error: 'المستند غير موجود' };
    if (doc.status === 'approved') {
      return { ok: false, error: 'المستند معتمد — مينفعش يتحذف. صحّحه بتسوية أو دفعة إضافية عشان الأثر يفضل موجود' };
    }
    persist({ ...base, openingStockDocs: openingDocs(base).filter(d => d.id !== id) });
    addAudit('delete', 'openingStock', id, doc.number);
    return { ok: true };
  };

  const cancelOpeningDoc = (id: string): { ok: boolean; error?: string } => {
    const base = loadData();
    const doc = openingDocs(base).find(d => d.id === id);
    if (!doc) return { ok: false, error: 'المستند غير موجود' };
    if (doc.status === 'approved') {
      return { ok: false, error: 'المستند معتمد — الإلغاء بقى بتسوية، عشان الكميات اللي دخلت المخزون تفضل متسجّلة' };
    }
    if (doc.status === 'cancelled') return { ok: true };
    const next: OpeningStockDoc = { ...doc, status: 'cancelled', cancelledAt: new Date().toISOString() };
    persist({ ...base, openingStockDocs: openingDocs(base).map(d => (d.id === id ? next : d)) });
    addAudit('cancel', 'openingStock', id, doc.number);
    return { ok: true };
  };

  /**
   * الاعتماد: كل سطر بيدخل طبقة مخزون بتكلفته + حركة + رصيد الصنف بيزيد.
   * التكلفة المجهولة بتتخزن صفر، ومحرك التكلفة (consumeLayers) بيعتبرها
   * «غير معروفة» — فالكمية بتتحسب والقيمة بتتستبعد، ومش بتتحول لصفر بصامت.
   */
  // C-16 (r49) / AGP-114: التحذيرات كانت بتطلع **بعد** الاعتماد بس. الفحص بقى
  // دالة واحدة، والشاشة بتناديه قبل أي كتابة، والاعتماد بينادي نفس الدالة —
  // فاللي المستخدم بيقراه قبل الدوسة هو بالحرف اللي بيتقال بعده.
  const openingApproveCheck = (base: AppData, doc: OpeningStockDoc) => {
    const check = validateOpeningDoc(doc, {
      products: base.products,
      existingDocs: openingDocs(base),
      movements: base.stockMovements
    });
    // كشف السياق: لو فيه نشاط مسجَّل بالفعل، الاعتماد بيضاعف المخزون لو
    // البضاعة دي متسجّلة قبل كده — التحذير جزء من نتيجة الاعتماد نفسها،
    // مش زينة في الشاشة، عشان أي مسار (شاشة أو استيراد) يشوفه
    const context = openingContext(base);
    if (context.warnBeforeApprove && !check.warnings.includes(context.message)) {
      check.warnings.unshift(context.message);
    }
    // C-16 (r49): مستند بتاريخ **مستقبلي** كان بيتعتمد بصامت (صفر أخطاء وصفر
    // تحذيرات) ⇒ مخزون وتكلفة مش موجودين النهارده، وأي تقرير بيقرا من الطبقات
    // بيشوفهم. القرار التنفيذي: **تحذير صريح + تأكيد** (مش رفض) لأن المحل ممكن
    // يسجّل مستند بيبدأ الشهر الجاي عن قصد، والوسم بيفضل على المستند.
    const todayStr = localDateString();
    const isFutureDoc = String(doc.date || '') > todayStr;
    if (isFutureDoc) {
      const msg = `المستند بتاريخ ${doc.date} — بعد النهارده (${todayStr}). `
        + 'الكميات والتكلفة دي مش موجودة في المحل النهارده، والتقارير ما هتقراهاش قبل تاريخه.';
      if (!check.warnings.includes(msg)) check.warnings.unshift(msg);
    }
    return { errors: check.errors, warnings: check.warnings, isFutureDoc, futureMsg: isFutureDoc ? check.warnings[0] : '' };
  };

  /** معاينة الاعتماد: نفس فحص `approveOpeningDoc` بدون أي كتابة */
  const previewOpeningDoc = (id: string): { ok: boolean; errors: string[]; warnings: string[]; isFutureDoc: boolean } => {
    const base = loadData();
    const doc = openingDocs(base).find(d => d.id === id);
    if (!doc) return { ok: false, errors: ['المستند غير موجود'], warnings: [], isFutureDoc: false };
    const c = openingApproveCheck(base, doc);
    return { ok: c.errors.length === 0, errors: c.errors, warnings: c.warnings, isFutureDoc: c.isFutureDoc };
  };

  const approveOpeningDoc = (id: string, opts?: { warningsSeen?: boolean }): { ok: boolean; errors: string[]; warnings: string[] } => {
    // نقرا أحدث حالة محفوظة مش نسخة الرسمة: دوسة مزدوجة على «اعتماد» كانت
    // هتقرا المستند لسه مسودة وتدخل الكميات مرتين
    const base = loadData();
    const doc = openingDocs(base).find(d => d.id === id);
    if (!doc) return { ok: false, errors: ['المستند غير موجود'], warnings: [] };
    const check = openingApproveCheck(base, doc);
    if (check.errors.length) return { ok: false, errors: check.errors, warnings: check.warnings };
    const isFutureDoc = check.isFutureDoc;
    // لو الشاشة عرضت التحذيرات ووافق المستخدم قبل النداء، مش بنسأل تاني
    if (isFutureDoc && !opts?.warningsSeen) {
      if (!appConfirm(`⚠️ مستند أول مدة بتاريخ مستقبلي\n\n${check.futureMsg}\n\nتحب تعتمده بتاريخه؟`)) {
        return { ok: false, errors: ['الاعتماد اتلغى — المستند بتاريخ مستقبلي'], warnings: check.warnings };
      }
    }

    const now = new Date().toISOString();
    const layers: InventoryLayer[] = (base.inventoryLayers || []).map(l => ({ ...l }));
    const movements = [...(base.stockMovements || [])];
    let products = [...base.products];

    const approvedLines: OpeningStockLine[] = doc.lines.map(line => {
      const qty = Number(line.quantity) || 0;
      const unknown = line.costKnown === false || line.unitCost == null
        || (Number(line.unitCost) === 0 && line.costZeroKnown !== true);
      const unitCost = unknown ? 0 : Number(line.unitCost);
      const layerId = generateId();
      layers.push({
        id: layerId, productId: line.productId, quantity: qty,
        unitCost, costUnknown: unknown || undefined,
        ...(!unknown && unitCost === 0 ? { costZeroKnown: true } : {}),
        receiptId: doc.id, date: doc.date
      } as any);
      const movementId = generateId();
      movements.push({
        id: movementId, createdAt: now, productId: line.productId, productName: line.productName,
        type: 'opening', quantity: qty, reference: doc.id, date: doc.date,
        notes: `بضاعة أول المدة ${doc.number}` + (unknown ? ` — ${UNKNOWN_COST_LABEL}` : '')
      });
      products = products.map(p => (p.id === line.productId
        ? {
            ...p,
            currentStock: (Number(p.currentStock) || 0) + qty,
            // آخر سعر شراء للعرض — بيتحدّث بالتكلفة المعروفة بس
            purchasePrice: unknown || !(unitCost > 0) ? p.purchasePrice : unitCost
          }
        : p));
      return { ...line, unitCost: unknown ? null : unitCost, layerId, movementId };
    });

    // E192: اعتماد أول المدة على رصيد سالب كان بيسيب طبقات شبحيّة (تقييم 300 والرف فاضي)
    {
      const trimNotes: string[] = [];
      for (const pid of new Set(approvedLines.map(l => l.productId))) {
        const newStock = products.find(p => p.id === pid)?.currentStock ?? 0;
        const trimmed = trimPhantomLayers(layers, pid, Math.max(0, newStock) + layerSurplusBefore(base, pid), base);
        if (trimmed.qty > 0.00001) trimNotes.push(trimNote(products.find(p => p.id === pid)?.name || pid, trimmed));
      }
      if (!confirmTrimUnknown(trimNotes)) return { ok: false, errors: ['الاعتماد اتلغى قبل الحفظ — قص طبقات زائدة'], warnings: check.warnings };
    }

    const totals = openingTotals(approvedLines);
    const approved: OpeningStockDoc = {
      ...doc,
      lines: approvedLines,
      status: 'approved',
      approvedAt: now,
      // C-16: وسم ظاهر على المستند — اتعمد بتاريخ بعد النهارده
      futureDate: isFutureDoc || undefined,
      approvedValue: totals.knownValue,
      approvedUnknownLines: totals.unknownLines
    };
    persist({
      ...base,
      openingStockDocs: openingDocs(base).map(d => (d.id === id ? approved : d)),
      products, inventoryLayers: layers, stockMovements: movements
    });
    addAudit('approve', 'openingStock', id, `${doc.number}: ${openingSummary(approved)}`);
    return { ok: true, errors: [], warnings: check.warnings };
  };

  /** دفعة إضافية على مستند معتمد: طبقة جديدة بتكلفتها، والأصل مايتلمسش */
  const addOpeningExtraLot = (
    docId: string, lines: OpeningStockLine[],
    meta: { date?: string; createdBy?: string; notes?: string; requestId?: string } = {}
  ): { ok: boolean; errors: string[] } => {
    const base = loadData();
    const doc = openingDocs(base).find(d => d.id === docId);
    if (!doc) return { ok: false, errors: ['المستند غير موجود'] };
    if (doc.status !== 'approved') {
      return { ok: false, errors: ['الدفعة الإضافية بتتضاف على مستند معتمد بس. اعتمد المستند الأول'] };
    }
    // دوسة مزدوجة على «دفعة إضافية» كانت بتضيف دفعتين والمخزون يتضاعف
    // (مقيس: ١٨ بدل ١٤). نفس الضغطة = نفس التوكن = دفعة واحدة.
    if (meta.requestId && (doc.adjustments || []).some(a => a.requestId === meta.requestId)) {
      return { ok: true, errors: [] };
    }
    const errors: string[] = [];
    if (!lines.length) errors.push('أضف صنفاً واحداً على الأقل في الدفعة الإضافية');
    lines.forEach((line, i) => { errors.push(...validateOpeningLine(line, i, base.products)); });
    if (errors.length) return { ok: false, errors };
    // E1029 (فئة بند 17): دفعة إضافية بتكلفة فاضية/صفر غير مؤكد
    // كانت تدخل طبقة مجهولة بلا أي تأكيد — نفس تأكيد الاستلام/الجرد.
    {
      const unknownLines = lines.filter(line => line.costKnown === false || line.unitCost == null
        || (Number(line.unitCost) === 0 && line.costZeroKnown !== true));
      if (unknownLines.length && !appConfirm(
        `⚠️ دفعة إضافية بتكلفة غير مسجَّلة\n\nالأصناف: ${unknownLines.map(l => l.productName || l.productId).join('، ')}\n\nالكميات هتدخل المخزون بتكلفة **غير معروفة** (والصفر المكتوب مش هدية مؤكدة)، والربح عليها هيتحسب «غير معروف» لحد ما تسجّل التكلفة. هل تريد المتابعة؟`)) {
        return { ok: false, errors: ['الدفعة الإضافية اتلغت قبل الحفظ — تكلفة غير مؤكدة'] };
      }
    }

    const date = meta.date && isValidDateString(meta.date) ? meta.date : localDateString();
    const now = new Date().toISOString();
    const before = valueLayers(base.inventoryLayers);
    const layers: InventoryLayer[] = (base.inventoryLayers || []).map(l => ({ ...l }));
    const movements = [...(base.stockMovements || [])];
    let products = [...base.products];
    const adjId = generateId();

    const builtLines: OpeningStockLine[] = lines.map(line => {
      const qty = Number(line.quantity) || 0;
      const unknown = line.costKnown === false || line.unitCost == null
        || (Number(line.unitCost) === 0 && line.costZeroKnown !== true);
      const unitCost = unknown ? 0 : Number(line.unitCost);
      const layerId = generateId();
      layers.push({ id: layerId, productId: line.productId, quantity: qty, unitCost, costUnknown: unknown || undefined,
        ...(!unknown && unitCost === 0 ? { costZeroKnown: true } : {}), receiptId: doc.id, date } as any);
      const movementId = generateId();
      movements.push({
        id: movementId, createdAt: now, productId: line.productId, productName: line.productName,
        type: 'opening_adjust', direction: 'in', quantity: qty, reference: doc.id, date,
        notes: `دفعة إضافية على بضاعة أول المدة ${doc.number}` + (unknown ? ` — ${UNKNOWN_COST_LABEL}` : '')
      });
      products = products.map(p => (p.id === line.productId
        ? {
            ...p,
            currentStock: (Number(p.currentStock) || 0) + qty,
            purchasePrice: unknown || !(unitCost > 0) ? p.purchasePrice : unitCost
          }
        : p));
      return { ...line, unitCost: unknown ? null : unitCost, layerId, movementId };
    });

    // E192: نفس التنظيف على مسار الدفعة الإضافية (3@60 بعد اعتماد 5@60 ⇒ تقييم 480)
    {
      const trimNotes: string[] = [];
      for (const pid of new Set(builtLines.map(l => l.productId))) {
        const newStock = products.find(p => p.id === pid)?.currentStock ?? 0;
        const trimmed = trimPhantomLayers(layers, pid, Math.max(0, newStock) + layerSurplusBefore(base, pid), base);
        if (trimmed.qty > 0.00001) trimNotes.push(trimNote(products.find(p => p.id === pid)?.name || pid, trimmed));
      }
      if (!confirmTrimUnknown(trimNotes)) return { ok: false, errors: ['الدفعة اتلغت قبل الحفظ — قص طبقات زائدة'] };
    }

    const after = valueLayers(layers);
    const adjustment: OpeningStockAdjustment = {
      id: adjId, kind: 'extra_lot', date, createdAt: now,
      ...(meta.requestId ? { requestId: meta.requestId } : {}),
      createdBy: meta.createdBy || '', notes: meta.notes || '',
      lines: builtLines, stocktake: [],
      beforeValue: before.value, afterValue: after.value,
      beforeUnknownLines: before.unknownLayers, afterUnknownLines: after.unknownLayers
    };
    const next: OpeningStockDoc = { ...doc, adjustments: [...(doc.adjustments || []), adjustment] };
    if (!persist({
      ...base,
      openingStockDocs: openingDocs(base).map(d => (d.id === docId ? next : d)),
      products, inventoryLayers: layers, stockMovements: movements
    })) return { ok: false, errors: ['تعذّر حفظ الدفعة الإضافية على الجهاز — ما اتسجلتش.'] };
    auditChecked('opening_extra_lot', 'openingStock', docId,
      `${doc.number}: ${builtLines.length} سطر، القيمة المعروفة ${before.value} ← ${after.value}`);
    return { ok: true, errors: [] };
  };

  /**
   * تسوية جرد على مستند معتمد: بنسجّل الفرق بين الرصيد القديم والجديد،
   * والاتنين بيتحفظوا في المستند. الزيادة بتبقى طبقة، والنقص بيخصم من
   * طبقات FIFO — نفس ترتيب البيع بالظبط.
   */
  const addOpeningStocktake = (
    docId: string, rows: { productId: string; newQty: number; unitCost?: number | null; costZeroKnown?: boolean }[],
    meta: { date?: string; createdBy?: string; notes?: string; requestId?: string; confirmUnknownIncrease?: boolean } = {}
  ): { ok: boolean; errors: string[] } => {
    const base = loadData();
    const doc = openingDocs(base).find(d => d.id === docId);
    if (!doc) return { ok: false, errors: ['المستند غير موجود'] };
    if (doc.status !== 'approved') {
      return { ok: false, errors: ['تسوية الجرد بتتعمل على مستند معتمد بس. اعتمد المستند الأول'] };
    }
    // نفس الضغطة مرتين = تسوية واحدة (التوكن محفوظ على التسوية)
    if (meta.requestId && (doc.adjustments || []).some(a => a.requestId === meta.requestId)) {
      return { ok: true, errors: [] };
    }
    const errors: string[] = [];
    if (!rows.length) errors.push('اختار صنفاً واحداً على الأقل للتسوية');
    const seen = new Set<string>();
    for (const row of rows) {
      const product = base.products.find(p => p.id === row.productId);
      if (!product) { errors.push(`الصنف «${row.productId}» غير مسجَّل`); continue; }
      if (seen.has(row.productId)) { errors.push(`الصنف «${product.name}» مكرر في التسوية`); continue; }
      seen.add(row.productId);
      const nq = Number(row.newQty);
      if (!Number.isFinite(nq) || nq < 0) errors.push(`«${product.name}»: الرصيد الجديد لازم يكون رقم صفر أو أكبر`);
      // M-021: تكلفة زيادة بلا زيادة كانت بتتسجل وتختفي بلا أثر و«تم».
      // الرفض صريح والتوجيه لتصحيح التكلفة المجهولة الموثّق بالمصدر.
      if (Number.isFinite(nq) && Math.abs(nq - (Number(product.currentStock) || 0)) < 0.00001
        && row.unitCost != null && Number(row.unitCost) > 0) {
        errors.push(`«${product.name}»: الكمية ما اتغيرتش (${nq}) فتكلفة الزيادة (${row.unitCost}) مالهاش أثر ومش هتتسجل. لو قصدك تصلّح تكلفة مجهولة، صحّحها من «تصحيح التكلفة المجهولة» في الإعدادات بمصدر موثّق.`);
      }
      if (row.unitCost != null && (!Number.isFinite(Number(row.unitCost)) || Number(row.unitCost) < 0)) {
        errors.push(`«${product.name}»: التكلفة لا تكون سالبة`);
      }
      // قاعدة اليقين أو التأكد + E1029 (بند 17): بوابة الزيادة بلا
      // تكلفة في المتجر لا الشاشة فقط، والصفر المكتوب بلا علم هدية
      // مؤكدة زي الفراغ بالحرف — كان بيعدّي بلا أي تأكيد ويتخزن
      // مجهولًا. الصفر المعروف وحده هو costZeroKnown الصريح.
      if (Number.isFinite(nq) && nq > (Number(product.currentStock) || 0) + 0.00001
        && (row.unitCost == null || Number(row.unitCost) === 0)
        && !row.costZeroKnown && !meta.confirmUnknownIncrease) {
        errors.push(`«${product.name}»: زيادة جرد بتكلفة ${row.unitCost == null ? 'فاضية' : 'صفر مكتوب'} هتتسجل طبقة غير معروفة (الصفر المكتوب مش هدية مؤكدة) — اكتب التكلفة أو أكّد الزيادة صراحةً`);
      }
    }
    if (errors.length) return { ok: false, errors };

    const date = meta.date && isValidDateString(meta.date) ? meta.date : localDateString();
    const now = new Date().toISOString();
    const before = valueLayers(base.inventoryLayers);
    const layers: InventoryLayer[] = (base.inventoryLayers || []).map(l => ({ ...l }));
    const movements = [...(base.stockMovements || [])];
    let products = [...base.products];
    const stocktakeRows: OpeningStockTakeRow[] = [];
    // مجاميع تكلفة النقص (تُكتب في سطر التسوية وسجل التدقيق)
    let shortfallQtyTotal = 0;
    let phantomLayersTrimmed = 0;
    let phantomQtyTrimmed = 0;
    let phantomValueTrimmed = 0;
    let phantomUnknownTrimmed = 0;
    let shortfallValueTotal = 0;
    let shortfallUnknownQty = 0;

    for (const row of rows) {
      const product = base.products.find(p => p.id === row.productId);
      if (!product) continue;
      const oldQty = Number(product.currentStock) || 0;
      const newQty = Number(row.newQty);
      const diff = newQty - oldQty;
      // تكلفة السطر: الزيادة بتاخد التكلفة المُدخلة، والنقص بياخد تكلفة الطبقات اللي اتخصمت
      let rowCost: number | null = row.unitCost != null ? Number(row.unitCost) : null;
      let rowCostUnknown = false;
      let knownValueDelta = 0;
      let unknownQtyDelta = 0;
      // طبقات وهمية: مخزون ٠ وطبقات ٥ معناها تقييم فيه ٥٠ مش موجودة على الرف.
      // الفرق ممكن يكون صفر والطبقات مش متطابقة، فبنطابق الطبقات بالرصيد دايماً.
      const layerTotal = layers
        .filter(l => l.productId === product.id && l.quantity > 0)
        .reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
      if (Math.abs(diff) < 0.00001) {
        if (layerTotal > newQty + 0.00001) {
          const trimmed = trimPhantomLayers(layers, product.id, newQty, base);
          if (trimmed.qty > 0.00001) {
            phantomLayersTrimmed += 1;
            phantomQtyTrimmed += trimmed.qty;
            phantomValueTrimmed += trimmed.value;
            phantomUnknownTrimmed += trimmed.unknownQty;
          }
        }
        stocktakeRows.push({
          productId: product.id, productName: product.name, oldQty, newQty, diff: 0,
          unitCost: rowCost
        });
        continue;
      }
      if (diff > 0) {
        const known = isKnownUnitCost(row.unitCost, row.costZeroKnown);
        rowCostUnknown = !known;
        if (known) { knownValueDelta = roundMoney(diff * Number(row.unitCost)); if (Number(row.unitCost) > 0) products = products.map(p => p.id === product.id ? { ...p, purchasePrice: Number(row.unitCost) } : p); }
        else unknownQtyDelta = diff;
        layers.push({
          id: generateId(), productId: product.id, quantity: diff,
          unitCost: known ? Number(row.unitCost) : 0, costUnknown: known ? undefined : true,
          ...(known && Number(row.unitCost) === 0 ? { costZeroKnown: true } : {}),
          receiptId: doc.id, date
        } as any);
      } else {
        // خصم من الأقدم أولاً — نفس ترتيب البيع
        let remaining = -diff;
        // R26: ترتيب حتمي (تاريخ ثم ترتيب الإدخال) — مش id عشوائي
        const productLayers = sortLayersFifo(layers.filter(l => l.productId === product.id && l.quantity > 0 && !(String(l.date || '') > date)));

        // تكلفة النقص من الطبقات اللي اتخصمت فعلاً. قبل كده كانت التسوية بتتسجّل
        // بتكلفة صفر (القراءة كانت لسطور الزيادة بس)، فمستند جرد يقول إن اللي نقص
        // مالوش قيمة — والتقييم نفسه كان صح، الغلط في السجل اللي المحاسب بيقراه.
        let takenQty = 0;
        let takenValue = 0;
        let unknownTaken = 0;
        for (const layer of productLayers) {
          if (remaining <= 0) break;
          const take = Math.min(layer.quantity, remaining);
          layer.quantity -= take;
          remaining -= take;
          takenQty += take;
          const layerCost = Number(layer.unitCost) || 0;
          if (isKnownUnitCost(layerCost, (layer as any).costZeroKnown, (layer as any).costUnknown)) takenValue += take * layerCost;
          else unknownTaken += take;
        }
        // النقص اللي الطبقات ما غطتهوش أصلاً (رصيد أكبر من مجموع الطبقات) تكلفته
        // مجهولة كمان — قبل كده كان بيتحسب «معروف» بالسعر المتوسط، فيطلع في سجل
        // التدقيق رقم مضلِّل (مثال: نقص ٨ والطبقات غطّت ٥ بس).
        const uncoveredQty = Math.max(0, Math.abs(diff) - takenQty);
        if (uncoveredQty > 0.00001) unknownTaken += uncoveredQty;
        rowCostUnknown = unknownTaken > 0.00001;
        knownValueDelta = roundMoney(-takenValue);
        unknownQtyDelta = -unknownTaken;
        rowCost = takenQty > 0 ? Math.round((takenValue / takenQty) * 10000) / 10000 : 0;
        // المجهول بيتجمّع حتى لو مفيش أي طبقة اتخصمت: صنف قديم بلا طبقات خالص
        // نقصه كله مجهول، وكان بيختفي من سجل التدقيق تماماً.
        if (takenQty > 0.00001) {
          shortfallQtyTotal += takenQty;
          shortfallValueTotal += takenValue;
        }
        if (unknownTaken > 0.00001) shortfallUnknownQty += unknownTaken;
      }
      // تنظيف أي طبقات زائدة عن الرصيد الجديد — في كل الحالات، مش حالة «الفرق صفر» بس
      if (Math.abs(diff) >= 0.00001) {
        const trimmedAfter = trimPhantomLayers(layers, product.id, newQty, base);
        if (trimmedAfter.qty > 0.00001) {
          phantomLayersTrimmed += 1;
          phantomQtyTrimmed += trimmedAfter.qty;
          phantomValueTrimmed += trimmedAfter.value;
          phantomUnknownTrimmed += trimmedAfter.unknownQty;
        }
      }
      movements.push({
        id: generateId(), createdAt: now, productId: product.id, productName: product.name,
        type: 'opening_adjust', direction: diff > 0 ? 'in' : 'out', quantity: Math.abs(diff), reference: doc.id, date,
        notes: `تسوية جرد بضاعة أول المدة ${doc.number} (${oldQty} ← ${newQty})`
      });
      products = products.map(p => (p.id === product.id ? { ...p, currentStock: newQty } : p));
      stocktakeRows.push({
        productId: product.id, productName: product.name, oldQty, newQty, diff,
        unitCost: rowCost,
        knownValueDelta, unknownQtyDelta,
        ...(rowCostUnknown ? { costUnknown: true } : {}),
        ...(!rowCostUnknown && rowCost === 0 ? { costZeroKnown: true } : {})
      });
    }

    if (phantomQtyTrimmed > 0.00001 && !confirmTrimUnknown([trimNote('تسوية الجرد', { qty: phantomQtyTrimmed, value: phantomValueTrimmed, unknownQty: phantomUnknownTrimmed })])) {
      return { ok: false, errors: ['تسوية الجرد اتلغت قبل الحفظ — قص طبقات زائدة'] };
    }
    const after = valueLayers(layers);
    const adjustment: OpeningStockAdjustment = {
      id: generateId(), kind: 'stocktake', date, createdAt: now,
      ...(meta.requestId ? { requestId: meta.requestId } : {}),
      createdBy: meta.createdBy || '', notes: meta.notes || '',
      lines: [], stocktake: stocktakeRows,
      phantomQtyTrimmed, phantomValueTrimmed,
      beforeValue: before.value, afterValue: after.value,
      beforeUnknownLines: before.unknownLayers, afterUnknownLines: after.unknownLayers
    };
    const next: OpeningStockDoc = { ...doc, adjustments: [...(doc.adjustments || []), adjustment] };
    if (!persist({
      ...base,
      openingStockDocs: openingDocs(base).map(d => (d.id === docId ? next : d)),
      products,
      inventoryLayers: layers.filter(l => l.quantity > 0.00001),
      stockMovements: movements
    })) return { ok: false, errors: ['تعذّر حفظ تسوية الجرد على الجهاز — ما اتسجلتش.'] };
    const phantomNote = phantomLayersTrimmed > 0
      ? `، و${phantomLayersTrimmed} صنف كانت ليه طبقات أكبر من الرصيد فاتظبطت`
      : '';
    // العبارة بتتبني لو فيه تكلفة معروفة **أو** كمية مجهولة — مش المعروفة بس
    const shortfallNote = (shortfallQtyTotal > 0.00001 || shortfallUnknownQty > 0.00001)
      ? `، تكلفة النقص ${Math.round(shortfallValueTotal * 100) / 100}` +
        (shortfallUnknownQty > 0.00001 ? ` (+${shortfallUnknownQty} وحدة بتكلفة غير معروفة)` : '')
      : '';
    auditChecked('opening_stocktake', 'openingStock', docId,
      `${doc.number}: ${stocktakeRows.length} صنف، القيمة المعروفة ${before.value} ← ${after.value}${shortfallNote}${phantomNote}`);
    return { ok: true, errors: [] };
  };

  const updatePayment = (id: string, p: Omit<Payment, 'id' | 'createdAt'>): boolean => {
    const prevForDate: any = (dataRef.current.payments || []).find(x => x.id === id);
    const updDate = requireDate((p as any).date ?? prevForDate?.date, 'الدفعة', { unchangedFrom: prevForDate?.date });
    if (!updDate) return false;
    p = { ...p, date: updDate };
    {
      const payRep = (dataRef.current.representatives || []).find((x: any) => x.id === ((p as any).representativeId || prevForDate?.representativeId));
      if (payRep && isInactiveRow(payRep)) {
        appAlert(`المندوب "${payRep.name}" موقوف — مش ينفع تتعدل له دفعة/مكافأة. شغّله الأول.`);
        return false;
      }
      const kind = (p as any).kind ?? prevForDate?.kind;
      if (kind !== undefined && !['cash', 'bonus', 'discount'].includes(kind)) {
        appAlert('نوع الدفعة غير معروف — اختار دفعة نقدية أو مكافأة أو خصم مندوب.');
        return false;
      }
      if (kind && kind !== 'cash') p = { ...p, kind, receiptId: undefined } as any;
      else if (kind) p = { ...p, kind } as any;
    }
    const updAmount = Number(p.amount);
    // B-11 / A-09: التعديل كان بيعدّي من بوابة الفلوس اللي الإضافة بتعدّي منها
    // (٥٠٫٠٠٥ كانت بتتقبل في التعديل وتترفض في الإضافة)
    if (Number.isFinite(updAmount) && moneyOverLimit(updAmount)) {
      appAlert(moneyLimitMessage('مبلغ الدفعة', updAmount));
      return false;
    }
    if (Number.isFinite(updAmount) && hasTooManyDecimals(updAmount)) {
      appAlert('مبلغ الدفعة بخانتين عشريتين بس (زي ٥٠٫٢٥).');
      return false;
    }
    if (!Number.isFinite(updAmount) || updAmount <= 0) {
      appAlert('مبلغ الدفعة لازم يكون رقماً أكبر من صفر.');
      return false;
    }
    // B-11: الشاشة كانت بتقفل النافذة على طول، فدفعة مرفوضة كانت بتضيع.
    // لازم نعرف هل الصف موجود أصلًا وهل الكتابة نجحت.
    const exists = (dataRef.current.payments || []).some(x => x.id === id);
    if (!exists) return false;
    // B-10: تعديل مبلغ دفعة مربوطة باستلام يعدّل paidAmount و overpaidGap بنفس الفرق
    const prevPay: any = (dataRef.current.payments || []).find(x => x.id === id);
    const explicitLink = (p as any).receiptId || (p as any).stockReceiptId || prevPay?.receiptId || prevPay?.stockReceiptId || null;
    // U-071: مفيش ربط بمطابقة مبلغ صامتة — resolvePaymentReceipt بيسأل صراحة
    const nextRepId = String((p as any).representativeId || prevPay?.representativeId || '');
    const receiptLink = explicitLink
      || (nextRepId === String(prevPay?.representativeId || '') ? resolvePaymentReceipt(prevPay) : null);
    if (receiptLink) {
      const linkedReceipt: any = (dataRef.current.stockReceipts || []).find((r: any) => r.id === receiptLink);
      const receiptRep = String(linkedReceipt?.representativeId || '');
      if (linkedReceipt && nextRepId && receiptRep && nextRepId !== receiptRep) {
        appAlert(`الدفعة دي مربوطة باستلام المندوب "${linkedReceipt.representativeName || receiptRep}" — مش ينفع تتنقل لمندوب تاني. احذفها وسجّل دفعة جديدة للمندوب التاني.`);
        return false;
      }
    }
    // مزامنة paidAmount: نفس الاستلام بالفرق، أو نقل صريح بين استلامين
    let stockReceipts = dataRef.current.stockReceipts || [];
    const prevLink = prevPay?.receiptId || prevPay?.stockReceiptId || null;
    const prevCash = (!prevPay?.kind || prevPay.kind === 'cash') ? (Number(prevPay?.amount) || 0) : 0;
    const nextCash = (!(p as any).kind || (p as any).kind === 'cash') ? updAmount : 0;
    if (receiptLink && prevLink && receiptLink !== prevLink) {
      stockReceipts = syncReceiptPaidDelta(prevLink, -prevCash);
      const base = stockReceipts;
      stockReceipts = base.map((r: any) => {
        if (r.id !== receiptLink) return r;
        const nextPaid = Math.max(0, roundMoney((Number(r.paidAmount) || 0) + nextCash));
        return { ...r, paidAmount: nextPaid, overpaidGap: Math.max(0, roundMoney(nextPaid - (Number(r.totalValue) || 0))) };
      });
    } else if (receiptLink) {
      stockReceipts = syncReceiptPaidDelta(receiptLink, nextCash - prevCash);
    }
    const okWrite = persist({
      ...data,
      payments: dataRef.current.payments.map(x => x.id === id
        ? { ...x, ...p, amount: updAmount, ...(receiptLink ? { receiptId: receiptLink } : {}) }
        : x),
      stockReceipts
    });
    if (okWrite === false) return false;
    auditChecked('update', 'payment', id,
      `تعديل دفعة ${Number(prevPay?.amount) || 0} ← ${updAmount} للمندوب ${(p as any).representativeName || prevPay?.representativeName || ''}`,
      { amount: updAmount, party: (p as any).representativeName || prevPay?.representativeName || '', direction: 'out', effectDate: String((p as any).date || prevPay?.date || '') });
    return true;
  };

  // Representative Returns (مرتجعات المندوبين) - يخصم من رصيد المندوب ويخصم من المخزون
  const addRepresentativeReturn = (r: Omit<RepresentativeReturn, 'id' | 'createdAt'>, options?: {
    /** 1.7.48: استبدال مرتجع مندوب قائم (تعديل) — نفس المعرّف والإنشاء، وتدقيق قبل/بعد */
    replaceReturnId?: string; replaceCreatedAt?: string; replaceDate?: string;
    replaceRepId?: string; replaceProductIds?: string[];
    auditBefore?: { totalValue: number; representativeName: string };
  }): boolean => {
    // R31 (A-06): مرتجع مندوب بتاريخ فاسد مايتحفظش
    const repReturnDate = requireDate(r.date, 'مرتجع المندوب', options?.replaceReturnId ? { unchangedFrom: options.replaceDate } : undefined);
    if (!repReturnDate) return false;
    // B1/M-031: ربط باستلام غير موجود مرفوض من الباب — كان بيدخل من
    // نداء API ويبقى يتيماً يمنع استرجاع النسخة بعد حذف الاستلام.
    {
      const receiptRef = (r as any).receiptId ?? (r as any).stockReceiptId;
      if (receiptRef && !(dataRef.current.stockReceipts || []).some((x: any) => x.id === receiptRef)) {
        appAlert('مرتجع المندوب مربوط باستلام مش موجود — شيل الربط أو اختار استلامًا صحيحًا.');
        return false;
      }
    }
    // B5/U-036: مرتجع لمندوب موقوف أو بصنف موقوف مرفوض في المتجر
    {
      const rrRep = (dataRef.current.representatives || []).find((x: any) => x.id === r.representativeId);
      if (!rrRep || !Array.isArray(r.items) || r.items.length === 0) {
        appAlert('مرتجع المندوب لازم يكون لمندوب موجود وفيه صنف واحد على الأقل.'); return false;
      }
      if (rrRep && isInactiveRow(rrRep)
        && !(options?.replaceReturnId && options.replaceRepId === rrRep.id)) {
        appAlert(`المندوب "${rrRep.name}" موقوف — مش ينفع يتسجل له مرتجع جديد. شغّله الأول.`);
        return false;
      }
      if (rrRep) r = { ...r, representativeName: rrRep.name };
      for (const item of (r.items || []) as any[]) {
        const product = (dataRef.current.products || []).find((x: any) => x.id === item.productId);
        if (!product) { appAlert('صنف مرتجع المندوب مش موجود في القايمة — اختار صنفًا صحيحًا.'); return false; }
        if (product && isInactiveRow(product)
          && !(options?.replaceReturnId && (options.replaceProductIds || []).includes(product.id))) {
          appAlert(`الصنف "${product.name}" موقوف — مش ينفع يتسجل في مرتجع مندوب جديد. شغّله الأول.`);
          return false;
        }
      }
    }
    // AGP-120 (r52): كمية سالبة أو NaN كانت بتتقبل — مرتجع −٥ رفع الرصيد من ١٠
    // لـ١٥ وقيمته صفر. الكمية لازم رقم أكبر من صفر قبل أي حساب.
    for (const item of r.items) {
      const q = Number(item.quantity);
      if (!Number.isFinite(q) || q <= 0) {
        appAlert(`"${item.productName}": كمية مرتجع المندوب لازم تكون رقماً أكبر من صفر (طلع ${JSON.stringify(item.quantity)}).`);
        return false;
      }
    }
    // AGP-119 (r52): الفحص كان لكل سطر لوحده، فسطرين ٣+٣ على رصيد ٥ عدّوا
    // والرصيد بقى −١. التجميع لكل صنف قبل المقارنة (زي E185 في مرتجع العميل).
    {
      const needed = new Map<string, number>();
      for (const item of r.items) {
        needed.set(item.productId, (needed.get(item.productId) || 0) + (Number(item.quantity) || 0));
      }
      for (const [productId, qty] of needed) {
        const product = dataRef.current.products.find(p => p.id === productId);
        if (!product) {
          appAlert('صنف غير موجود: ' + (r.items.find(it => it.productId === productId)?.productName || productId));
          return false;
        }
        if (Number(product.currentStock) + 0.00001 < qty) {
          appAlert(`المخزون غير كافٍ للصنف "${product.name}". المتاح: ${product.currentStock} — المطلوب في المرتجع ${qty}.`);
          return false;
        }
      }
    }

    // R31 (B-04): مرتجع مندوب أكبر من اللي استلمه منه كان بيتقبل ويزوّد المخزون
    // ببضاعة مالهاش أصل. السقف = اللي استلمه المندوب من الصنف ناقص اللي رجّعه قبل كده.
    {
      // AGP-122 (P-071 / U-072): مصدر انتماء واحد. الرصيد والكشف بيستخدموا
      // belongsToRep (بيضم السجلات اليتيمة اللي اسمها اسم المندوب)، والسقف كان
      // بيفلتر بالمعرّف بس ⇒ استلام يتيم ١٠٠٠ في القايمة ومرتجع مرفوض «مالوش
      // أي استلام». بقى السقف بيستخدم نفس الدالة.
      const repRef: any = (dataRef.current.representatives || []).find((x: any) => x.id === r.representativeId)
        || { id: r.representativeId, name: r.representativeName };
      const belongs = (rec: any) => belongsToRep(rec, repRef, dataRef.current);
      const receivedByProduct = new Map<string, number>();
      for (const rec of (dataRef.current.stockReceipts || []).filter(belongs)) {
        for (const it of (rec as any).items || []) {
          receivedByProduct.set(it.productId, (receivedByProduct.get(it.productId) || 0) + (Number(it.quantity) || 0));
        }
      }
      // F-09: بضاعة أول المدة المعتمدة تحت المندوب بضاعة جاية منه ودين على
      // المحل له، فترجيعها له لازم يعدّي السقف ويقلّل الدين — السقف كان
      // بيعدّ الاستلامات بس فدين أول المدة ما كانش بيتصفّى إلا كاش.
      for (const row of repOpeningRows(dataRef.current, repRef)) {
        for (const line of row.lines) {
          receivedByProduct.set(line.productId, (receivedByProduct.get(line.productId) || 0) + (Number(line.quantity) || 0));
        }
      }
      const returnedByProduct = new Map<string, number>();
      for (const prev of (dataRef.current.representativeReturns || []).filter(belongs)) {
        for (const it of (prev as any).items || []) {
          returnedByProduct.set(it.productId, (returnedByProduct.get(it.productId) || 0) + (Number(it.quantity) || 0));
        }
      }
      const wanted = new Map<string, number>();
      for (const it of r.items || []) {
        wanted.set(it.productId, (wanted.get(it.productId) || 0) + (Number(it.quantity) || 0));
      }
      // B-03 (المراجع): كان فيه استثناء «مندوب مالوش أي استلام مسجَّل ⇒ مفيش سقف»،
      // فأي مرتجع من مندوب ماعندوش استلام كان بيتقبل والمخزون يزيد ببضاعة مالهاش
      // أصل. الاستثناء ده اتشال: مفيش استلام ⇒ مفيش مرتجع.
      const repHasReceipts = (dataRef.current.stockReceipts || []).some(belongs)
        || repOpeningRows(dataRef.current, repRef).length > 0;
      if (!repHasReceipts) {
        const qtyTotal = [...wanted.values()].reduce((a, b) => a + b, 0);
        if (qtyTotal > 0) {
          appAlert(
            `المندوب "${r.representativeName || r.representativeId}" مالوش أي استلام ولا بضاعة أول مدة مسجَّلة — ` +
            `مينفعش يترجّع منه ${qtyTotal} وحدة. سجّل الاستلام الأول، وبعدها المرتجع.`
          );
          return false;
        }
      } else
      for (const [productId, qty] of wanted) {
        const received = receivedByProduct.get(productId) || 0;
        const done = returnedByProduct.get(productId) || 0;
        if (received <= 0) {
          const product = dataRef.current.products.find(p => p.id === productId);
          appAlert(`مينفعش ترجيع "${product?.name || productId}" من المندوب: مفيش استلام ولا بضاعة أول مدة من المندوب ده فيها الصنف دا.`);
          return false;
        }
        if (qty > received - done + 0.00001) {
          const product = dataRef.current.products.find(p => p.id === productId);
          appAlert(`مرتجع ${product?.name || productId} أكبر من المستلم: استلم من المندوب ${received}` +
            (done > 0 ? `، واترجع ${done} قبل كده` : '') + ` — المطلوب ${qty}.`);
          return false;
        }
      }
    }

    // 1.7.46 (قاعدة المالك لكل البرامج): وحدات مرتجع المندوب بلا طبقة
    // تكلفة لا تُحفظ بقيمة صفر/مجهولة — قيمة يدوية إجبارية من صاحب المحل
    // قبل الحفظ، في المتجر نفسه فلا مسار يتجاوزها. المعاينة بنفس ترتيب
    // الاستهلاك الفعلي (previewLayerCost) فالمعروض = المحفوظ.
    const repForLayers: any = (dataRef.current.representatives || []).find((x: any) => x.id === r.representativeId) || { id: r.representativeId, name: r.representativeName };
    const preferReceiptIds = repSourceReceiptIds(dataRef.current, repForLayers);
    {
      const preview = previewLayerCost(dataRef.current.inventoryLayers, r.items as any, repReturnDate, { preferReceiptIds });
      let manualTotalAll = 0;
      for (let i = 0; i < (r.items || []).length; i++) {
        const it: any = r.items[i];
        if (qtyOverLimit(it.quantity)) {
          appAlert(`«${it.productName}»: الكمية (${it.quantity}) أكبر من الحد المسموح (${MAX_QUANTITY}).`);
          return false;
        }
        if ((preview.itemUnknownQty[i] || 0) > 0.00001) {
          const manual = Number(it.manualUnitValue);
          if (!Number.isFinite(manual) || manual <= 0 || hasTooManyDecimals(manual)) {
            appAlert(`«${it.productName}»: ${preview.itemUnknownQty[i]} وحدة من مرتجع المندوب مالهاش طبقة تكلفة — اكتب قيمة الوحدة يدويًا (رقم أكبر من صفر) قبل الحفظ، ولن يُحفظ المرتجع من دونها.`);
            return false;
          }
          const manualTotal = manual * (preview.itemUnknownQty[i] || 0);
          if (moneyOverLimit(manual) || moneyOverLimit(manualTotal)) {
            appAlert(moneyLimitMessage(`القيمة اليدوية لـ«${it.productName}»`, moneyOverLimit(manual) ? manual : manualTotal));
            return false;
          }
          manualTotalAll += manualTotal;
        }
      }
      const totalValueAll = preview.total + manualTotalAll;
      if (moneyOverLimit(totalValueAll) || moneyOverLimit((r as any).totalValue)) {
        appAlert(moneyLimitMessage('إجمالي مرتجع المندوب', totalValueAll));
        return false;
      }
      // تأكيد صريح يسمّي القيمة اليدوية قبل الحفظ، وتنبيه أقوى فوق قيمة
      // ما استلمه المحل من المندوب (استلامات + أول مدة) — لا رصيد سالب صامت
      if (manualTotalAll > 0) {
        const repRef2: any = (dataRef.current.representatives || []).find((x: any) => x.id === r.representativeId)
          || { id: r.representativeId, name: r.representativeName };
        const receivedValue = (dataRef.current.stockReceipts || [])
          .filter((rec: any) => belongsToRep(rec, repRef2, dataRef.current))
          .reduce((sum: number, rec: any) => sum + (Number(rec.totalValue) || 0), 0)
          + repOpeningRows(dataRef.current, repRef2).reduce((sum, row) => sum + row.value, 0);
        const overReceived = totalValueAll > receivedValue + 0.005;
        if (!appConfirm(
          `مرتجع مندوب بقيمة يدوية ${manualTotalAll.toFixed(2)} ${getDisplayCurrency()} لوحدات بلا طبقة تكلفة — إجمالي المرتجع ${totalValueAll.toFixed(2)} ${getDisplayCurrency()} هينقص رصيد المندوب.` +
          (overReceived ? `\nتنبيه: الإجمالي أكبر من قيمة ما استلمه المحل من المندوب (${receivedValue.toFixed(2)} ${getDisplayCurrency()}) — راجع الرقم، غالباً فيه صفر زيادة.` : '') +
          '\n\nموافق يعني الحفظ بالقيمة اليدوية دي.'
        )) return false;
      }
    }
    let shortfallQty = 0;
    // نسخة من البنود: التسعير بيكتب unitPrice، ولو كتبناه في بند المستدعي نفسه
    // فنداء تاني بنفس المدخلات بيبان «مختلف» لمنع التكرار المزدوج (E140) وبيتسجل مرتين.
    const retItems: any[] = (r.items || []).map((it: any) => ({ ...it }));
    const ret: RepresentativeReturn = { ...r, date: repReturnDate, items: retItems, id: options?.replaceReturnId || generateId(), createdAt: options?.replaceCreatedAt || new Date().toISOString() };
    let products = [...dataRef.current.products];
    const movements = [...(dataRef.current.stockMovements || [])];
    const repReturns = [...(dataRef.current.representativeReturns || [])];
    // R13: نسخة **عميقة** — consumeLayers بتنقص الطبقة في نفس الكائن، فالنسخة
    // السطحية بتخلي اللقطة/الرجوع ياكل الطبقة (مخزون 10 وطبقات 8 وقيمة 480 بدل 600)
    let layers: InventoryLayer[] = (dataRef.current.inventoryLayers || []).map(l => ({ ...l }));

    for (const item of retItems) {
      products = products.map(p => {
        if (p.id === item.productId) {
          return { ...p, currentStock: p.currentStock - item.quantity };
        }
        return p;
      });
      // البضاعة الخارجة للمندوب تستهلك طبقاتها أيضاً، وإلا بقي مجموع الطبقات
      // أكبر من المخزون الحقيقي وظهرت أرباح وهمية في البيع التالي
      // E199: وبتتقيّم بتكلفة الطبقات اللي استهلكتها (FIFO) — مش بسعر النهاردة.
      // كان سعر الشراء الحالي بيدّي فرق ٥٠ جنيه بين كشف المندوب وقيمة المخزون.
      const consumedRep = consumeLayers(layers, item.productId, item.quantity, { asOfDate: repReturnDate, preferReceiptIds });
      (item as any).costSlices = consumedRep.slices;
      (item as any).knownQty = consumedRep.knownQty > 0 ? consumedRep.knownQty : undefined;
      (item as any).knownCostTotal = consumedRep.cost > 0 ? consumedRep.cost : undefined;
      // NEW-03: كمية مالهاش طبقة تكلفة كانت بتتسجّل بتكلفة أقل من الواقع بلا أي
      // تنبيه (البيع بيسجّل النقص في سجل التدقيق — المرتجع ماكانش). بنجمعه ونعلنه.
      if (consumedRep.unknownQty > 0.00001) {
        shortfallQty += consumedRep.unknownQty;
        // B2 (U-029): المجهول على البند نفسه، والمعروف بقيمته — الحذف والرصيد
        // والكشف بيقروا نفس التقسيم فمفيش تكلفة مخترعة عند الاستعادة.
        (item as any).costUnknownQty = consumedRep.unknownQty;
      } else {
        delete (item as any).costUnknownQty;
      }
      (item as any).knownQty = Math.max(0, Number(item.quantity) - consumedRep.unknownQty);
      (item as any).knownCostTotal = consumedRep.cost;
      // U-13: مرتجع هدية كله معروف بصفر — دينه صفر والرصيد محسوب
      if (consumedRep.unknownQty <= 0.00001 && consumedRep.knownQty > 0 && consumedRep.cost === 0) {
        (item as any).costZeroKnown = true;
      } else delete (item as any).costZeroKnown;
      // 1.7.46: القيمة اليدوية قيمة تسوية تنقص رصيد المندوب وتدخل
      // totalValue، لكنها ليست تكلفة: knownQty/knownCostTotal والطبقات
      // يفضلوا بلا اختراع، والمجهول موسوم كما هو.
      const manualTotal = consumedRep.unknownQty > 0.00001
        ? Math.round(Number((item as any).manualUnitValue) * consumedRep.unknownQty * 100) / 100
        : 0;
      if (manualTotal > 0) (item as any).manualValueTotal = manualTotal;
      else { delete (item as any).manualValueTotal; delete (item as any).manualUnitValue; }
      if (Number(item.quantity) > 0) {
        // بدون تقريب: التقريب بيزوّد قروش على قيمة المرتجع (370.02 بدل 370)
        item.unitPrice = (consumedRep.cost + manualTotal) / Number(item.quantity);
      }
      movements.push({
        id: generateId(),
        createdAt: new Date().toISOString(),
        productId: item.productId,
        productName: item.productName,
        type: 'return_out' as const,
        quantity: item.quantity,
        reference: ret.id,
        date: repReturnDate,
        notes: 'مرتجع إلى مندوب: ' + r.representativeName
      });
    }

    // E199: الإجمالي على التكلفة الحقيقية للطبقات المستهلكة
    ret.totalValue = retItems.reduce((sum, it) => sum + (Number(it.unitPrice) || 0) * (Number(it.quantity) || 0), 0);
    // NEW-03: الكمية الناقصة بتتسجّل على المرتجع وبتتكتب في سجل التدقيق
    // B2 (U-029): إجمالي المجهول على المرتجع نفسه دائمًا (صفر صريح لو معروف كله)
    (ret as any).costUnknownQty = shortfallQty;
    if (shortfallQty > 0.00001) {
      (ret as any).costShortfallQty = shortfallQty;
    } else {
      delete (ret as any).costShortfallQty;
    }
    // U-020: إنشاء مرتجع مندوب فشل حفظه كان بيعلن نجاح وبيكتب تدقيقين
    const savedRepReturn = persist({
      ...data,
      representativeReturns: [...repReturns, ret],
      products,
      stockMovements: movements,
      inventoryLayers: layers.filter(l => l.quantity > 0.00001)
    });
    if (!savedRepReturn) return false;
    if (shortfallQty > 0.00001) {
      addAudit('cost_shortfall', 'representativeReturn', ret.id,
        `${ret.representativeName}: ${shortfallQty} وحدة خرجت من غير طبقة تكلفة — التكلفة غير معروفة`);
      appAlert(`تنبيه: ${shortfallQty} وحدة من مرتجع المندوب مالهاش طبقة تكلفة — اتسجّلت تكلفتها «غير معروفة» وقيمتها اليدوية محسوبة في رصيد المندوب.`);
    }
    if (options?.replaceReturnId && options.auditBefore) {
      addAudit('update', 'representativeReturn', ret.id,
        `${options.auditBefore.representativeName} | تعديل مرتجع مندوب: قبل ${options.auditBefore.totalValue} ← بعد ${Number((ret as any).totalValue) || 0} | المندوب: ${r.representativeName}`,
        { amount: Number((ret as any).totalValue) || 0, party: r.representativeName, direction: 'out', effectDate: repReturnDate });
    } else {
      addAudit('create', 'representativeReturn', ret.id, r.representativeName, { amount: Number((ret as any).totalValue) || 0, party: r.representativeName, direction: 'out' });
    }
    return true;
  };

  /**
   * 1.7.48: سحب أثر مرتجع مندوب بالكامل من حالة معطاة **بلا حفظ** — أساس
   * الحذف (حفظ الحالة المسحوبة) والتعديل (سحب ثم تطبيق الجديد بمسار
   * addRepresentativeReturn نفسه: سقف المستلم من نفس المندوب وقيمة يدوية
   * للمجهول وFIFO كلها تُحسب والقديم خارج الحساب).
   */
  const withdrawRepresentativeReturn = (state: AppData, ret: RepresentativeReturn, movementNote: string):
    { products: any[]; stockMovements: any[]; inventoryLayers: InventoryLayer[]; representativeReturns: RepresentativeReturn[] } | null => {
    let products = [...state.products || []];
    const movements = [...(state.stockMovements || [])];
    // R13: نسخة **عميقة** — consumeLayers بتنقص الطبقة في نفس الكائن، فالنسخة
    // السطحية بتخلي اللقطة/الرجوع ياكل الطبقة (مخزون 10 وطبقات 8 وقيمة 480 بدل 600)
    let layers: InventoryLayer[] = (state.inventoryLayers || []).map(l => ({ ...l }));

    // B2 (U-023/U-098): توزيع مجهول قديم مسجل على المرتجع كله بلا بنود —
    // الإجمالي المجهول يفضل زي ما هو، ويتوزّع على البنود بلا وسم تناسبيًا.
    const itemUnknown = (ret.items || []).map((it: any) => representativeReturnUnknownQty({ items: [it] }));
    let unallocatedUnknown = Math.max(0, representativeReturnUnknownQty(ret) - itemUnknown.reduce((a: number, b: number) => a + b, 0));
    if (unallocatedUnknown > 0.00001) {
      const unmarked = (ret.items || []).map((it: any, i: number) => ({ it, i })).filter(({ i }) => itemUnknown[i] <= 0.00001);
      const unmarkedQty = unmarked.reduce((sum, { it }) => sum + (Number(it.quantity) || 0), 0);
      for (const { it, i } of unmarked) {
        const share = unmarkedQty > 0 ? unallocatedUnknown * ((Number(it.quantity) || 0) / unmarkedQty) : 0;
        itemUnknown[i] = Math.min(Number(it.quantity) || 0, share);
      }
    }
    (ret.items || []).forEach((item: any, itemIdx: number) => {
      products = products.map(p => {
        if (p.id === item.productId) {
          return { ...p, currentStock: p.currentStock + item.quantity };
        }
        return p;
      });
      // حذف مرتجع مندوب مختلط: شرائح بالمصدر إن وجدت، وإلا معروف/مجهول موسوم
      // (3@60 + 2 مجهولة لا تعود طبقة معروفة 5@36)، بتاريخ المرتجع لا اليوم.
      const qty = Number(item.quantity) || 0;
      let unknownQty = Math.min(qty, Math.max(0, (item as any).costUnknownQty ?? itemUnknown[itemIdx] ?? 0));
      let knownQty = (item as any).knownQty ?? Math.max(0, qty - unknownQty);
      let knownTotal = (item as any).knownCostTotal ?? (Number(item.unitPrice) || 0) * knownQty;
      // B2 (U-023/U-098) قديم مختلط بلا وسم وسعره تحت أدنى تكلفة مصدر:
      // كان بيرجع طبقة معروفة كاملة بالمتوسط المخفف (5@36) — تكلفة مخترعة
      // لجزء مجهول. الافتراض الآمن الموثق: القيمة المعروفة الكلية محفوظة
      // (سعر×كمية)، وكمية المعروف بأصغر حد متسق مع المصادر (القيمة ÷ أعلى
      // تكلفة مصدر) والباقي مجهول موسوم — لا قيمة تضيع ولا مجهول يبقى معروفًا.
      const legacyMixed = unknownQty <= 0.00001
        ? legacyRepReturnItemUnknown(state, ret, item) : null;
      if (legacyMixed) {
        knownTotal = (Number(item.unitPrice) || 0) * qty;
        knownQty = Math.min(qty, knownTotal / legacyMixed.maxSourceCost);
        unknownQty = Math.max(0, qty - knownQty);
      }
      restoreLayer(layers, {
        productId: item.productId, quantity: qty,
        costAtSale: unknownQty <= 0.00001 && Number(item.unitPrice) > 0 ? Number(item.unitPrice) : null,
        knownQty, knownCostTotal: knownTotal, costShortfallQty: unknownQty,
        costSlices: (item as any).costSlices
      } as any, (ret as any).date || localDateString(), 'repret-' + ret.id);
      movements.push({
        id: generateId(),
        createdAt: new Date().toISOString(),
        productId: item.productId,
        productName: item.productName,
        type: 'in' as const,
        quantity: item.quantity,
        reference: ret.id + '-REV',
        date: (ret as any).date || localDateString(),
        notes: movementNote
      });
    });

    // AGP-195 (P-022 / C-01): الاستعادة كانت بتضيف طبقة بكامل كمية المرتجع بلا
    // أي تقصيص للرصيد الفعلي. المقاس: رصيد ١٠ بطبقة ١٠@٦٠، مرتجع مندوب ١٠ ⇒
    // الرصيد ٠ بلا طبقات، بيع ٥ بالسالب، حذف المرتجع ⇒ الرصيد ٥ والطبقة ١٠@٦٠
    // (قيمة ٦٠٠ بدل ٣٠٠) و٥ وحدات شبحية يستهلكها البيع التالي بربح «معروف» مخترع.
    // بعد حلقة الاستعادة: قص كل صنف ملموس على max(0, finalStock) — نفس قاعدة
    // deleteInvoice — وبعدها نشيل الطبقات الفاضية.
    {
      const trimNotes: string[] = [];
      for (const pid of new Set((ret.items || []).map((i: any) => i.productId))) {
        const finalStock = products.find(p => p.id === pid)?.currentStock ?? 0;
        const trimmed = trimPhantomLayers(layers, pid, Math.max(0, finalStock) + layerSurplusBefore(state, pid), state);
        if (trimmed.qty > 0.00001) trimNotes.push(trimNote(products.find(p => p.id === pid)?.name || pid, trimmed));
      }
      if (!confirmTrimUnknown(trimNotes)) return null;
    }
    return {
      products, stockMovements: movements,
      inventoryLayers: layers.filter(l => Number(l.quantity) > 0.00001),
      representativeReturns: (state.representativeReturns || []).filter((r: any) => r.id !== ret.id)
    };
  };

  const deleteRepresentativeReturn = (id: string): boolean => {
    const ret = (dataRef.current.representativeReturns || []).find(r => r.id === id);
    if (!ret) return false;
    if (!appConfirm(`حذف مرتجع المندوب "${ret.representativeName}" بقيمة ${ret.totalValue} نهائيًا؟\nالكميات هترجع للمخزون وطبقاتها، ورصيد المندوب هيرجع يزيد بقيمة المرتجع. سطر التدقيق هيفضل مسجّل الحذف بالمبلغ.`)) return false;
    const withdrawn = withdrawRepresentativeReturn(dataRef.current, ret, 'حذف مرتجع مندوب - إعادة مخزون');
    if (!withdrawn) return false;
    const savedRepReturnDelete = persist({ ...dataRef.current, ...withdrawn });
    if (!savedRepReturnDelete) return false;
    addAudit('delete', 'representativeReturn', id,
      `${ret.representativeName} | حذف مرتجع مندوب بقيمة ${ret.totalValue} بتاريخ ${ret.date}`,
      { amount: Number(ret.totalValue) || 0, party: ret.representativeName || '', direction: 'in', effectDate: localDateString() });
    return true;
  };

  /**
   * 1.7.48 (قرار المالك ٢٩ ديسمبر): تعديل مرتجع مندوب = سحب أثر القديم
   * كاملًا ثم تطبيق الجديد بمسار الإضافة نفسه بنفس المعرّف وتاريخ الإنشاء.
   * رفض الجديد يرجّع الحالة الأصلية بالحرف — بلا حفظ وسيط.
   */
  const updateRepresentativeReturn = (id: string, r: Omit<RepresentativeReturn, 'id' | 'createdAt'>): boolean => {
    const old = (dataRef.current.representativeReturns || []).find(x => x.id === id);
    if (!old) { appAlert('مرتجع المندوب مش موجود — يمكن اتحذف. حدّث القايمة.'); return false; }
    const withdrawn = withdrawRepresentativeReturn(dataRef.current, old, 'تعديل مرتجع مندوب — سحب القديم');
    if (!withdrawn) return false;
    const original = dataRef.current;
    dataRef.current = { ...original, ...withdrawn } as AppData;
    let saved = false;
    try {
      saved = addRepresentativeReturn(r, {
        replaceReturnId: old.id,
        replaceCreatedAt: old.createdAt,
        replaceDate: old.date,
        replaceRepId: old.representativeId,
        replaceProductIds: (old.items || []).map((i: any) => i.productId),
        auditBefore: { totalValue: Number(old.totalValue) || 0, representativeName: old.representativeName }
      });
    } finally {
      if (!saved) {
        dataRef.current = original;
        restoreMemoryCache(original);
        setData({ ...original });
      }
    }
    return saved;
  };

  // Settings
  const clearAllData = async (password: string, confirmWord?: string): Promise<boolean> => {
    // E-05 (R34، قرار المالك): مفيش مسح بكلمة معروفة. الكلمة الفاضية أو الافتراضية
    // القديمة (1234) مش إذن — لازم صاحب المحل يعيّن كلمة أول.
    if (!dataRef.current.settings.profitPassword || await isDefaultPassword(dataRef.current.settings.profitPassword)) {
      appAlert('عيّن كلمة مرور الأرباح من صفحة الأرباح أولاً — المسح مرفوض بكلمة افتراضية أو فاضية.');
      return false;
    }
    // الكلمة بقت hash — المقارنة المباشرة كانت هتفشل دايمًا (E16)
    if (profitLockoutRemainingMs() > 0) { appAlert(profitLockoutMessage()); return false; }
    const passCheck = await verifyPassword(password, dataRef.current.settings.profitPassword);
    if (!passCheck.ok) {
      recordProfitFailure();
      appAlert(profitLockoutRemainingMs() > 0
        ? `كلمة مرور الأرباح غير صحيحة. ${profitLockoutMessage()}`
        : 'كلمة مرور الأرباح غير صحيحة');
      return false;
    }
    resetProfitFailures();
    // E15: كلمة تأكيد مكتوبة بدل ضغطتين
    if (confirmWord !== 'حذف') {
      appAlert('للحذف اكتب كلمة «حذف» في خانة التأكيد.');
      return false;
    }
    if (!appConfirm('سيتم حذف جميع البيانات نهائياً (عملاء، أصناف، فواتير...).\nهنأخذ نسخة كاملة قبل الحذف. هل أنت متأكد؟')) return false;

    // نسخة كاملة قبل المسح — شرط للتنفيذ، لا محاولة
    const backup = await writeSafetyBackup('pre-wipe', dataRef.current);
    if (!backup.ok) {
      appAlert((backup.message || 'تعذّر أخذ نسخة احتياطية قبل الحذف.') + '\nلم تُحذف بياناتك.');
      return false;
    }
    const keepSettings = { ...dataRef.current.settings };
    const keepLicense = { ...dataRef.current.license };
    const keepTrial = dataRef.current.trialStart;
    // D-04 (R36): الكائن الفاضي كان ناقص `openingStockDocs` ⇒ مستند أول مدة يتيم
    // بيفضل بعد «حذف جميع البيانات» والرسالة بتقول تم. الحل مش إضافة السطر بس:
    // بنبني الكائن من **مفاتيح الـstate نفسه**، فأي قسم جديد بيتفضّى تلقائياً.
    const keep: Record<string, any> = {
      settings: keepSettings,
      license: keepLicense,
      trialStart: keepTrial,
      // مدة تجربة الجهاز مش بيانات محل
      trialPeriodDays: (dataRef.current as any).trialPeriodDays,
      // E1033-Residual: شواهد منع التكرار (مفاتيح وبصمات بس، بلا بيانات
      // محل) تفضل بعد المسح — إعادة نفس نموذج قديم ما تبعثش صفًا في محل فاضي
      requestLedger: (dataRef.current as any).requestLedger || []
    };
    const empty: any = {};
    for (const key of Object.keys(dataRef.current as any)) {
      if (key in keep) { empty[key] = keep[key]; continue; }
      empty[key] = Array.isArray((dataRef.current as any)[key]) ? [] : (dataRef.current as any)[key];
    }
    // أي مفتاح في `keep` مش موجود في الـstate (نادراً) لسه بيتحط
    for (const [k, v] of Object.entries(keep)) if (!(k in empty)) empty[k] = v;
    // أقسام معروفة لازم تفضل مصفوفات حتى لو الـstate ماكانش فيهاش قيمة
    for (const key of ['customers','representatives','products','invoices','collections','returns','stockReceipts','openingStockDocs','inventoryLayers','representativeReturns','payments','stockMovements','auditLogs','expenses','customerSettlements']) {
      if (!Array.isArray(empty[key])) empty[key] = [];
    }
    // U-007: الحالة الفارغة كانت بتحمل ختم الحالة القديمة (integrityHash/
    // savedAt/revision منسوخة في حلقة المفاتيح) فكتابة SQLite غير المختومة
    // بتتخزن ببصمة بيانات اتمسحت. undefined صريح — الحذف وحده مايكفيش لأن
    // persist بيدمج على أحدث حالة وبيورّث الغائب منها. الختم الجديد بيتحط
    // في saveData، وطلب للمنسق/storage: ختم saveDataToSqlite نفسه.
    empty.integrityHash = undefined;
    empty.savedAt = undefined;
    empty.revision = undefined;
    // مسح الكل: قاعدة البيانات الأول، والنسخة المحلية بعدها فقط.
    // لو كتبنا المحلي الأول وقاعدة البيانات رفضت، تبقى عندنا نسخة محلية
    // فاضية أحدث من القاعدة، وأول إقلاع يفتح المحل فاضياً — ثم يمسح القديم.
    const dbSaved = await saveDataToSqlite(empty as any, { allowEmpty: true });
    if (!dbSaved) {
      appAlert('لم تُحذف بياناتك: قاعدة البيانات رفضت حفظ الحالة الفارغة. أعد المحاولة أو أبلغ الدعم.');
      return false;
    }
    // U-007: نتيجة persist كانت متجاهَلة وبيتعلن «تم حذف جميع البيانات»
    // حتى لو النسخة المحلية فشلت. الفشل هنا بيتقال صريح ويرجع false.
    const savedWipe = persist(empty as any, { allowEmpty: true, allowWhenLocked: true });
    if (!savedWipe) {
      appAlert('قاعدة البيانات اتفضّت، لكن حفظ الحالة الفارغة على الجهاز فشل (مساحة ممتلئة أو تخزين مقفول). ما تعتمدش على الشاشة دلوقتي: أعد تشغيل البرنامج، ولو البيانات رجعت ظاهرة كلّم الدعم — نسخة ما قبل المسح محفوظة على الجهاز.');
      return false;
    }
    // B1/M-035: أرشيف التدقيق وفئات المصروفات المخصصة بيانات محل كمان —
    // ما يفضلوش بعد «حذف جميع البيانات» (الترخيص/الإعدادات محفوظة بقرار قائم)
    try { localStorage.removeItem('agri-plus-audit-archive'); } catch { /* ignore */ }
    try { localStorage.removeItem('agri-expense-custom-categories'); } catch { /* ignore */ }
    appAlert('تم حذف جميع البيانات');
    return true;
  };

  const updateSettings = (s: Partial<CompanySettings>) => {
    const cur: any = dataRef.current.settings;
    if (Object.entries(s).every(([k, v]) => JSON.stringify(cur?.[k]) === JSON.stringify(v))) return true;
    return persist({ ...data, settings: { ...dataRef.current.settings, ...s } });
  };

  // License sync stub — التفعيل الحقيقي عبر activateLicenseSecure (HMAC في Electron)
  const activateLicense = (_code: string, _machineId: string): boolean => {
    return false;
  };

  /** تفعيل قوي عبر Electron (HMAC) أو عبر الهاتف (نفس الخوارزمية بالضبط) — يُفضّل استدعاؤه من الإعدادات */
  const activateLicenseSecure = async (code: string, machineId: string, opts?: { transferAlreadyConfirmed?: boolean }): Promise<{ ok: boolean; message: string }> => {
    if (typeof window !== 'undefined' && (window as any).electronAPI?.licenseValidate) {
      const result = await (window as any).electronAPI.licenseValidate(code);
      if (result.valid) {
        // B1/M-043: النجاح ما يتعلنش قبل تأكيد الحفظ
        const savedActivation = persist({
          ...dataRef.current,
          license: {
            activated: true,
            type: (result.type === 'yearly' ? 'yearly' : 'permanent') as 'permanent' | 'yearly',
            machineId: result.identity || machineId,
            activatedAt: new Date().toISOString(),
            expiresAt: result.expiresAt,
            licenseCode: code.trim(),
            pendingLicenseCode: undefined
          }
        });
        if (!savedActivation) {
          return { ok: false, message: 'الكود صالح لكن التفعيل ما اتحفظش على الجهاز — فضّي مساحة وجرّب تاني.' };
        }
        setLicenseValid(true);
        return { ok: true, message: result.message };
      }
      return { ok: false, message: result.message || 'كود غير صالح' };
    }

    if (isCapacitorNative()) {
      // نسخة الهاتف: نفس خوارزمية Ed25519 بالضبط (توقيع رقمي غير متماثل)،
      // محسوبة محلياً عبر مكتبة @noble/ed25519 — لا حاجة لأي اتصال إنترنت
      // أو خادم للتحقق، ونفس أداة توليد التراخيص الحالية تصلح للهاتف أيضاً
      // إعادة التثبيت بتمسح هوية الهاتف (Device.getId بيتغيّر)، فبنسمح
      // للكود السليم يتبنّى هويته القديمة — بس على جهاز مفيهوش هوية محفوظة،
      // عشان الكود مايتنقلش لجهاز شغّال تاني.
      // العميل الدافع لازم يقدر يسترجع ترخيصه بعد تغيير التليفون. قبل كده التبنّي
      // كان مقفول خالص لو فيه أي هوية محفوظة على الجهاز (استعادة ناقصة، أو تليفون
      // جديد فيه تثبيت قديم) ⇒ الكود السليم بيترفض والعميل اتقفل عليه.
      // دلوقتي: جهاز بلا هوية ⇒ تبنّي مباشر (زي الأول). جهاز فيه هوية مختلفة ⇒
      // سؤال صريح للمستخدم، والنقل بيتسجّل في سجل التدقيق باسم الجهازين.
      // U-014: كود اتنقل من الجهاز ده برمز موقّع معطّل هنا — إعادة إدخاله
      // يدويًا ما بتحييهوش. الرجوع بيكون بنفس الرمز (redeemLicenseTransfer).
      const transferredOut = await isTransferredOut(code).catch(() => null);
      if (transferredOut) {
        return { ok: false, message: 'الترخيص ده اتنقل من الجهاز ده برمز نقل موقّع واتعطّل هنا. لو النقلة ما تمتش، استعمل نفس رمز النقل مع الكود من قسم «نقل الترخيص» عشان يرجع، أو كلّم البائع.' };
      }
      const storedIdentity = await hasStoredMobileIdentity();
      // B3/M-059: بوابة النقل بتقرا عدّاد النقلات المستقل نفسه اللي
      // بيحاكم عليه المتحقق — مش سجل التدقيق القابل للمسح/الاستعادة،
      // فمفيش رسائل متضاربة (بوابة تسمح ومتحقق يرفض أو العكس).
      const previousTransfers = await licenseTransfersUsed(code).catch(() => 0);
      const codeIdentity = peekLicenseMachineId(code);
      const sameDeviceIdentity = !!machineId && codeIdentity === machineId;
      // B3/M-053: أي تبنّي لهوية تانية — حتى على جهاز جديد بلا هوية
      // محفوظة — محتاج تأكيد صريح، مفيش تبنّي صامت. (بلا خادم الحد
      // الكلي لعدد الأجهزة مش ممكن؛ ده أقصى قفل بلا كسر استرجاع فاقد
      // جهازه. قرار المالك ١٨ ديسمبر ٢٠٢٦: مقبول كسياسة بيع حاليًا بلا خادم.)
      const transferGate = checkLicenseTransfer({
        hasStoredIdentity: storedIdentity, previousTransfers,
        sameDeviceIdentity,
        adoptionToOtherIdentity: !sameDeviceIdentity && !!codeIdentity,
        confirmed: opts?.transferAlreadyConfirmed === true
      });
      if (!transferGate.ok && !transferGate.needsConfirm) {
        return { ok: false, message: transferGate.message || 'الترخيص ده اتنقل الحد الأقصى من المرات' };
      }
      const allowAdopt = sameDeviceIdentity
        || !codeIdentity // كود بصيغة غلط: المتحقق هيرفضه، مفيش تأكيد نقل على الفاضي
        || opts?.transferAlreadyConfirmed === true
        || appConfirm(transferGate.message || 'تنقل الترخيص للجهاز ده؟');
      if (!allowAdopt) {
        return { ok: false, message: 'اتلغى نقل الترخيص — ما اتفعّلش حاجة على الجهاز ده.' };
      }
      const result = await verifyMobileLicenseCode(code, machineId, { adoptMachineId: allowAdopt });
      if (result.valid) {
        const adoptedId = result.adoptedMachineId || machineId;
        if (result.adoptedMachineId) {
          try { await adoptMobileDeviceId(result.adoptedMachineId); } catch { /* الهوية هتتحفظ مع البيانات */ }
          addAudit('license_adopt', 'license', result.adoptedMachineId,
            'نقل الترخيص لهوية الجهاز المحفوظ بعد موافقة المستخدم (الهوية القديمة على الجهاز كانت مختلفة)');
        }
        // B1/M-043: نتيجة persist وتأكيد كتابة قاعدة الهاتف قبل إعلان
        // النجاح — كان «تم التفعيل» يتقال والحفظ فاشل فيقفل عند إعادة الفتح.
        const savedActivation = persist({
          ...dataRef.current,
          license: {
            activated: true,
            type: (result.type === 'yearly' ? 'yearly' : 'permanent') as 'permanent' | 'yearly',
            machineId: adoptedId,
            activatedAt: new Date().toISOString(),
            expiresAt: result.expiresAt,
            licenseCode: code.trim(),
            pendingLicenseCode: undefined
          }
        });
        if (!savedActivation || !(await awaitPendingPhoneWrite())) {
          setLicenseValid(isLicenseValid());
          return { ok: false, message: 'الكود صالح لكن التفعيل ما اتأكدش حفظه على الجهاز — فضّي مساحة وجرّب تاني.' };
        }
        setLicenseValid(true);
        return { ok: true, message: result.message };
      }
      return { ok: false, message: result.message || 'كود غير صالح' };
    }

    // Fallback
    const ok = activateLicense(code, machineId);
    return { ok, message: ok ? 'تم التفعيل' : 'كود غير صالح' };
  };

  /**
   * U-014: إلغاء التفعيل على الهاتف — بيمسح التفعيل والكود من البيانات
   * ويسيب هوية الجهاز وعدّاد النقلات ومرساة التجربة زي ما هي (الإلغاء
   * مش طريق لتصفير حد النقل ولا تجديد التجربة). إعادة التفعيل بنفس الكود
   * على نفس الجهاز تفعيل مطابق بلا نقلة محسوبة. الأصلي على جهاز تاني
   * ما بيتبطلش بلا خادم — ده حد النموذج وبيتقال في الرسالة.
   */
  const deactivateLicense = (): { ok: boolean; message: string } => {
    const current = dataRef.current;
    if (!current.license?.activated) return { ok: false, message: 'البرنامج مش مفعَّل على الجهاز ده أصلاً.' };
    const ok = persist({
      ...current,
      license: { activated: false, type: 'trial' as const, machineId: current.license.machineId }
    });
    if (!ok) return { ok: false, message: 'تعذّر حفظ إلغاء التفعيل — جرّب تاني.' };
    setLicenseValid(false);
    addAudit('license_deactivate', 'license', current.license.machineId || '', 'إلغاء تفعيل الترخيص على هذا الجهاز');
    return { ok: true, message: 'تم إلغاء التفعيل على هذا الجهاز. البرنامج رجع لوضع التجربة، وتقدر تفعّله تاني بنفس الكود على نفس الجهاز بلا نقلة محسوبة.' };
  };

  /**
   * U-014: إصدار رمز نقل موقّع من الجهاز الأصلي. الرمز بيطلع بعد تسجيل
   * النقلة وكتابة شاهد التعطيل، وبعدين التفعيل بيتمسح من البيانات —
   * الأصلي معطّل من لحظة الإصدار، مش من لحظة استعمال الرمز.
   */
  const issueLicenseTransfer = async (): Promise<{ ok: boolean; message: string; token?: string }> => {
    const current = dataRef.current;
    const code = String(current.license?.licenseCode || '').trim();
    if (!current.license?.activated || !code) {
      return { ok: false, message: 'البرنامج مش مفعَّل بكود على الجهاز ده — مفيش ترخيص يتنقل برمز.' };
    }
    // ترخيص منتهي/غير صالح ما بيتنقلش برمز يستهلك نقلة وبعدين يفشل على الجديد
    const validity = await verifyMobileLicenseCode(code, current.license.machineId || '').catch(() => null);
    if (validity && !validity.valid) {
      return { ok: false, message: 'الترخيص الحالي مش صالح للنقل: ' + validity.message };
    }
    const issued = await issueLicenseTransferToken({ code, fromMachineId: current.license.machineId || '' });
    if (!issued.ok || !issued.token) return { ok: false, message: issued.message };
    const ok = persist({
      ...dataRef.current,
      license: { activated: false, type: 'trial' as const, machineId: current.license.machineId }
    });
    if (!ok) {
      return { ok: false, message: 'الرمز طلع واتسجلت النقلة واتعطّل التفعيل بشاهد النقل، لكن حفظ مسح التفعيل من البيانات فشل — أعد تشغيل البرنامج وهيبان معطّلاً، والرمز صالح للاستعمال.' , token: issued.token };
    }
    setLicenseValid(false);
    addAudit('license_transfer_issue', 'license', current.license.machineId || '',
      `إصدار رمز نقل موقّع (نقلة رقم ${issued.payload?.transferCount}) وتعطيل الترخيص على هذا الجهاز`);
    return { ok: true, message: issued.message, token: issued.token };
  };

  /** U-014: استعمال رمز نقل — استهلاك مرة واحدة ثم تفعيل بالكود نفسه */
  const redeemLicenseTransfer = async (token: string, code: string, machineId: string): Promise<{ ok: boolean; message: string }> => {
    const redeemed = await redeemLicenseTransferToken({ token, code });
    if (!redeemed.ok) return { ok: false, message: redeemed.message };
    const activated = await activateLicenseSecure(code, machineId, { transferAlreadyConfirmed: true });
    if (!activated.ok) {
      return { ok: false, message: redeemed.message + ' لكن التفعيل بالكود فشل: ' + activated.message + ' الرمز اتستهلك على الجهاز ده — لو السبب مؤقت كلّم البائع.' };
    }
    addAudit('license_transfer_redeem', 'license', machineId || '',
      `استعمال رمز نقل موقّع (نقلة رقم ${redeemed.payload?.transferCount})${redeemed.returnedToOriginal ? ' — رجوع للجهاز الأصلي' : ''}`);
    return { ok: true, message: redeemed.message + ' ' + activated.message };
  };

  /**
   * U-023/U-024/U-029/U-059/U-060/U-068/U-098: تصحيح مجهول قديم بيد المالك.
   * التصحيح وسطر تدقيقه بيتحفظوا في نفس persist — مفيش حالة نص مصححة
   * بلا تدقيق ولا تدقيق بلا تصحيح. الانعكاس على رصيد/كشف/ربح/مخزون
   * بييجي من اشتقاقهم كلهم من نفس البيانات بعد تصحيح المصدر.
   */
  const recordProfitAudit = (action: string, details: string): boolean => {
    const next = {
      ...dataRef.current,
      auditLogs: [{
        id: generateId(), action, entity: 'profitGate', entityId: '',
        details, timestamp: new Date().toISOString(), amount: null
      }, ...(dataRef.current.auditLogs || [])]
    } as AppData;
    return persist(next);
  };

  const correctUnknownCost = (issueId: string, input: CostCorrectionInput): { ok: boolean; message: string } => {
    // U-05: تصحيح تكلفة مجهولة بيحرّك الربح (مثال الشيت: 2000←2900)
    // فهو خلف بوابة أرباح مفتوحة، والرفض في المتجر نفسه مش الواجهة
    // بس — أي مستدعٍ تاني بيترفض وبيتسجل في التدقيق.
    if (profitGateLocked(dataRef.current.settings)) {
      recordProfitAudit('unknown_cost_correction_rejected_locked',
        'رفض تصحيح تكلفة مجهولة وبوابة الأرباح مقفولة');
      return { ok: false, message: `${PROFIT_LOCKED_LABEL} — افتح صفحة الأرباح بكلمة المرور الأول وبعدها صحّح التكلفة.` };
    }
    const result = applyUnknownCostCorrection(dataRef.current, issueId, input);
    if (!result.ok || !result.data || !result.audit) return { ok: false, message: result.message };
    const next = result.data as AppData;
    next.auditLogs = [{
      id: generateId(),
      action: result.audit.action,
      entity: result.audit.entity,
      entityId: result.audit.entityId,
      details: result.audit.details,
      timestamp: new Date().toISOString(),
      amount: result.audit.amount,
      ...(result.audit.effectDate ? { effectDate: result.audit.effectDate } : {})
    }, ...(next.auditLogs || [])];
    const ok = persist(next, { allowCeilingGrowth: true });
    return ok ? { ok: true, message: result.message } : { ok: false, message: 'تعذّر حفظ التصحيح على الجهاز — ما اتغيّرش حاجة، جرّب تاني.' };
  };

  const continueOnLocalCopy = () => {
    // E975 (عيب ٢): قرص مشفّر ما بيتفكش — المتابعة على مرآة قديمة ممنوعة،
    // الخروج استيراد/استرجاع من شاشة الإنقاذ بس.
    if (getStorageRescueState()) return;
    localCopyChosenRef.current = true;
    if (retryTimerRef.current) { clearTimeout(retryTimerRef.current); retryTimerRef.current = null; }
    setStorageWarning(null);
    setStorageLoadFailed(false);
    setStorageReady(true);
  };

  const retryLoadFromDatabase = () => {
    localCopyChosenRef.current = false;
    setStorageReady(false);
    setStorageLoadFailed(false);
    setStorageWarning('جاري إعادة المحاولة...');
    reloadRef.current?.();
  };

  const toggleDarkMode = () => setDarkMode(d => !d);
  const storageMode = getStorageMode();

  /**
   * حارس الكتابة المكررة — في أعمق طبقة، مش في الزر.
   *
   * عيب مقيس (مراجعة مستقلة ١٣ ديسمبر): ضغطتان متطابقتان على «حفظ» كانتا
   * بيسجّلوا سجلين (استلام ٢٠ بدل ١٥، تحصيل ٢٠٠ بدل ١٠٠، دفعة/عميل/صنف/مندوب/
   * مرتجع مندوب). الحماية في الشاشة بتنهار لو الحفظ اتأخر أو المستخدم دبل كليك.
   * الغلاف ده بيمر منه **كل** حركة كتابة في المتجر: نفس النداء بنفس المدخلات
   * داخل نافذة قصيرة (١٢٠٠ مللي) = نتيجة واحدة، والتاني بياخد نفس النتيجة.
   * النافذة قصيرة عن قصد: عمليتان متطابقتان بيد المستخدم (تسجيل نفس الدفعة
   * مرتين عن قصد) بياخدوا أكتر من كده، فالسماح الحقيقي مش بيتقفل.
   */
  const recentWritesRef = useRef(new Map<string, { at: number; result: any }>());
  const DUPLICATE_WRITE_WINDOW_MS = 1200;
  /**
   * كشف التلاعب الخفيف: يسجّل إشارة في التدقيق **مرة واحدة في اليوم لكل نوع**
   * (مفيش قفل ولا منع تفعيل — تنبيه وتسجيل بس).
   */
  const recordIntegritySignal = (kind: string, message: string) => {
    try {
      const key = 'agri-integrity-logged';
      const raw = localStorage.getItem(key);
      const map = raw ? JSON.parse(raw) : {};
      const today = localDateString();
      if (map[kind] === today) return;
      map[kind] = today;
      localStorage.setItem(key, JSON.stringify(map));
      addAudit('integrity_signal', 'app', kind, message);
    } catch { /* التدقيق مش حرج */ }
  };

  /**
   * E1033 (مقيس): ثلاث ثغرات كانت بتعدّي الضغطة المكررة —
   * ١) الذاكرة كانت بتحتفظ بآخر كتابة بس (وكل persist بيمسحها): تسلسل
   *    أ-ب-أ داخل النافذة بيسجّل أ مرتين (مصروف ٣٠+٤٠+٣٠=١٠٠، تحصيل
   *    ١٠٠+٤٠+١٠٠=٢٤٠). دلوقتي كل كتابة ناجحة بتفضل في النافذة لحد ما
   *    تنتهي، ومفيش كتابة وسيطة بتمسح ذاكرة غيرها.
   * ٢) التعديلات كانت مربوطة ببصمة الحالة (savedAt) فتاني ضغطة متطابقة
   *    بتعدّي دايمًا لأن الحفظ غيّر البصمة: «مسدد الآن» ٥٠ في تعديل
   *    فاتورة اتسجل تحصيلين ١٠٠. الإلغاء/الرفض أصلًا ما بيتسجلش في
   *    الذاكرة (تحت)، فإعادة المحاولة بعد إلغاء تحذير بتعدّي من غير
   *    بصمة حالة — البصمة اتشالت.
   * ٣) مفتاح نموذج (requestId) على الإضافة: نفس النموذج = سجل واحد
   *    للأبد (جلسة + محفوظ على السجل نفسه فيعدّي إعادة التشغيل
   *    والتصدير/الاستيراد)، ونموذج جديد بمفتاح جديد بنفس المبلغ
   *    بيتسجل فورًا — الدفعات المتساوية المقصودة عادية بقرار المالك،
   *    والتمييز بالمفتاح مش بالمبلغ ولا بالوقت.
   *
   * E1033-Residual (مراجعة عدائية، قاعدة اليقين أو التأكد): البقايا كانت —
   * تعديل يدهس/يمسح مفتاح إنشاء الصف فيبعث النموذج بعد إعادة الفتح،
   * «مسدد الآن» بلا مفتاح محفوظ، تعديل متطابق يتعاد بعد النافذة/الفتح
   * بسطور تدقيق وحركات مخزون، حذف ثم إعادة نفس المفتاح يبعث الصف،
   * مفتاح واحد لنوعين يتحجب غلط، وبصمة شكلية تعدّي بترتيب مفاتيح/
   * مبلغ نصي/خيارات مكافئة، وإضافات متجر بلا مفتاح (فاتورة/مرتجع/
   * أول مدة/دفعة) تتكرر. الإصلاح الجذري هنا في أعمق طبقة:
   *  - `creationRequestId` ثابت على الصف، الحارس بيختمه عند الإنشاء
   *    وبيستعيده بعد أي تعديل مهما عمل مسار التعديل، ومفتاح نموذج
   *    التعديل عمره ما يبقى مفتاح إنشاء.
   *  - سجل منع تكرار محفوظ (`requestLedger`، يسافر في التصدير الشامل
   *    ويندمج بالاتحاد عند الاستيراد): شاهد إنشاء لكل مفتاح نموذج
   *    بنطاق نوعه (حذف/أرشفة الصف ما يبعثوش)، مفتاح كل نموذج تعديل،
   *    آخر بصمة تعديل قانونية لكل هدف (إعادة المتطابق بلا مفتاح جديد
   *    محجوبة للأبد، وتصحيح متناوب أ-ب-أ أو نموذج جديد بمفتاح جديد
   *    يعدّي)، وشاهد حذف لكل هدف.
   *  - بلا مفتاح: نافذة قصيرة ببصمة قانونية (duplicateWrite) — نموذج
   *    جديد متساوٍ بمفتاح جديد مقصود ويعدّي فورًا.
   *  - النطاق دايمًا بالنوع/الفعل والهدف: نفس المفتاح لعميل ومصروف
   *    أو إنشاء وتعديل ما يتحجبش غلط.
   */
  const usedFormRequestIdsRef = useRef(new Set<string>());
  const ACTION_META: Record<string, { kind: 'create' | 'edit' | 'delete'; section?: string; entity: string }> = {
    addCustomer: { kind: 'create', section: 'customers', entity: 'customer' },
    updateCustomer: { kind: 'edit', section: 'customers', entity: 'customer' },
    deleteCustomer: { kind: 'delete', section: 'customers', entity: 'customer' },
    addRepresentative: { kind: 'create', section: 'representatives', entity: 'representative' },
    updateRepresentative: { kind: 'edit', section: 'representatives', entity: 'representative' },
    deleteRepresentative: { kind: 'delete', section: 'representatives', entity: 'representative' },
    addProduct: { kind: 'create', section: 'products', entity: 'product' },
    updateProduct: { kind: 'edit', section: 'products', entity: 'product' },
    deleteProduct: { kind: 'delete', section: 'products', entity: 'product' },
    addInvoice: { kind: 'create', section: 'invoices', entity: 'invoice' },
    updateInvoice: { kind: 'edit', section: 'invoices', entity: 'invoice' },
    deleteInvoice: { kind: 'delete', section: 'invoices', entity: 'invoice' },
    addCollection: { kind: 'create', section: 'collections', entity: 'collection' },
    deleteCollection: { kind: 'delete', section: 'collections', entity: 'collection' },
    addCustomerSettlement: { kind: 'create', section: 'customerSettlements', entity: 'customerSettlement' },
    updateCustomerSettlement: { kind: 'edit', section: 'customerSettlements', entity: 'customerSettlement' },
    deleteCustomerSettlement: { kind: 'delete', section: 'customerSettlements', entity: 'customerSettlement' },
    addExpense: { kind: 'create', section: 'expenses', entity: 'expense' },
    updateExpense: { kind: 'edit', section: 'expenses', entity: 'expense' },
    deleteExpense: { kind: 'delete', section: 'expenses', entity: 'expense' },
    addReturn: { kind: 'create', section: 'returns', entity: 'return' },
    updateReturn: { kind: 'edit', section: 'returns', entity: 'return' },
    deleteReturn: { kind: 'delete', section: 'returns', entity: 'return' },
    cancelReturn: { kind: 'edit', section: 'returns', entity: 'return' },
    resolveCancelledReturnCash: { kind: 'edit', section: 'returns', entity: 'return' },
    addStockReceipt: { kind: 'create', section: 'stockReceipts', entity: 'stockReceipt' },
    updateStockReceipt: { kind: 'edit', section: 'stockReceipts', entity: 'stockReceipt' },
    deleteStockReceipt: { kind: 'delete', section: 'stockReceipts', entity: 'stockReceipt' },
    addPayment: { kind: 'create', section: 'payments', entity: 'payment' },
    updatePayment: { kind: 'edit', section: 'payments', entity: 'payment' },
    deletePayment: { kind: 'delete', section: 'payments', entity: 'payment' },
    addRepresentativeReturn: { kind: 'create', section: 'representativeReturns', entity: 'representativeReturn' },
    updateRepresentativeReturn: { kind: 'edit', section: 'representativeReturns', entity: 'representativeReturn' },
    deleteRepresentativeReturn: { kind: 'delete', section: 'representativeReturns', entity: 'representativeReturn' },
    createOpeningDoc: { kind: 'create', section: 'openingStockDocs', entity: 'openingDoc' },
    updateOpeningDoc: { kind: 'edit', section: 'openingStockDocs', entity: 'openingDoc' },
    deleteOpeningDoc: { kind: 'delete', section: 'openingStockDocs', entity: 'openingDoc' },
    cancelOpeningDoc: { kind: 'edit', section: 'openingStockDocs', entity: 'openingDoc' },
    approveOpeningDoc: { kind: 'edit', section: 'openingStockDocs', entity: 'openingDoc' },
    addOpeningExtraLot: { kind: 'create', entity: 'openingAdjustment' },
    addOpeningStocktake: { kind: 'create', entity: 'openingAdjustment' },
    correctUnknownCost: { kind: 'edit', entity: 'unknownCost' }
  };
  const OBJECT_RESULT_ACTIONS = new Set(['updateOpeningDoc', 'deleteOpeningDoc', 'cancelOpeningDoc',
    'approveOpeningDoc', 'addOpeningExtraLot', 'addOpeningStocktake', 'correctUnknownCost']);
  const DUPLICATE_MESSAGE = 'العملية دي اتسجلت مرة واحدة بالفعل — التانية ما اتسجلتش عشان مايتكررش نفس القيد. لو قاصد تسجلها تاني، افتح نموذج جديد وسجّلها منه.';
  const guarded = <T extends (...args: any[]) => any,>(name: string, fn: T): T => {
    return ((...args: any[]) => {
      const meta = ACTION_META[name] || { kind: 'edit' as const, entity: name };
      // مفتاح النموذج: آخر وسيط شايله (خيارات) أو الحمولة نفسها
      let requestId = '';
      for (let i = args.length - 1; i >= 0 && !requestId; i--) {
        const a = args[i];
        if (a && typeof a === 'object' && !Array.isArray(a)) {
          const v = a.requestId ?? a.creationRequestId;
          if (typeof v === 'string' && v) requestId = v;
        }
      }
      const targetId = meta.kind === 'create' && meta.entity !== 'openingAdjustment'
        ? '' : String(args[0] ?? '');
      const fingerprint = payloadFingerprint(args);
      const dataNow: any = dataRef.current;
      const ledger: any[] = Array.isArray(dataNow.requestLedger) ? dataNow.requestLedger : [];
      const ledgerHas = (k: string) => ledger.some(e => e && e.k === k);
      const rowsOf = (section?: string): any[] =>
        section && Array.isArray(dataNow[section]) ? dataNow[section] : [];
      const creationKeyOf = (row: any) => String(row?.creationRequestId || row?.requestId || '');
      const createLedgerKey = requestId
        ? (meta.entity === 'openingAdjustment'
          ? `c|openingAdjustment:${targetId}|${requestId}`
          : `c|${meta.entity}|${requestId}`) : '';
      const editLedgerKey = requestId ? `e|${name}|${targetId}|${requestId}` : '';
      const duplicateResult = (prevResult?: any) => {
        if (name === 'createOpeningDoc') {
          const existing = rowsOf('openingStockDocs').find((d: any) =>
            requestId && creationKeyOf(d) === requestId);
          if (existing) return existing;
          if (prevResult && typeof prevResult === 'object' && prevResult.id) return prevResult;
          appAlert(DUPLICATE_MESSAGE);
          return { id: '', number: '', date: '', createdBy: '', status: 'cancelled',
            entryMode: 'manual', lines: [], adjustments: [], notes: '', createdAt: '' };
        }
        if (OBJECT_RESULT_ACTIONS.has(name)) {
          // حفظ مسودة/إلغاء متطابق: لا أثر ثانٍ وبلا خطأ يعطّل الاعتماد
          if (name === 'updateOpeningDoc' || name === 'cancelOpeningDoc') {
            return { ok: true, duplicate: true, errors: [] };
          }
          return { ok: false, duplicate: true, error: DUPLICATE_MESSAGE,
            errors: [DUPLICATE_MESSAGE], message: DUPLICATE_MESSAGE };
        }
        appAlert(DUPLICATE_MESSAGE);
        if (name === 'addInvoice' || name === 'addReturn') return false;
        return DUPLICATE_WRITE;
      };
      // ── فحوص قبل التنفيذ ──────────────────────────────────────────
      if (requestId && meta.kind === 'create') {
        if (usedFormRequestIdsRef.current.has(createLedgerKey) || ledgerHas(createLedgerKey)) {
          return duplicateResult();
        }
        // محفوظ على صف قائم من نفس النوع بس — نفس المفتاح لنوع تاني حر
        if (meta.entity === 'openingAdjustment') {
          const doc = rowsOf('openingStockDocs').find((d: any) => d.id === targetId);
          if ((doc?.adjustments || []).some((a: any) => creationKeyOf(a) === requestId)) {
            return duplicateResult();
          }
        } else if (rowsOf(meta.section).some((r: any) => creationKeyOf(r) === requestId)) {
          usedFormRequestIdsRef.current.add(createLedgerKey);
          return duplicateResult();
        }
      }
      if (requestId && meta.kind !== 'create'
        && (usedFormRequestIdsRef.current.has(editLedgerKey) || ledgerHas(editLedgerKey))) {
        return duplicateResult();
      }
      if (meta.kind === 'delete' && targetId && ledgerHas(`d|${name}|${targetId}`)
        && !rowsOf(meta.section).some((r: any) => r.id === targetId)) {
        return duplicateResult();
      }
      // تعديل متطابق لآخر تعديل ناجح على نفس الهدف بلا مفتاح نموذج
      // جديد = إعادة تشغيل، محجوبة بعد النافذة وإعادة الفتح والاستيراد.
      // مفتاح جديد = نموذج جديد مقصود حتى لو القيم متطابقة.
      // E1037: انتقال حالة (اعتماد/إلغاء/حسم) إعادة ندائه مش ضغطة
      // مكررة — الدالة نفسها بترفض برسالة مسماة («تم الاعتماد
      // مسبقًا»)، وحجبها برسالة التكرار بيخفي السبب الحقيقي.
      const STATE_TRANSITIONS = new Set(['approveOpeningDoc', 'cancelOpeningDoc']);
      if (meta.kind === 'edit' && !requestId && targetId && !STATE_TRANSITIONS.has(name)) {
        const last = ledger.find(e => e && e.k === `l|${name}|${targetId}`);
        if (last && last.f === fingerprint) {
          // E1037: البصمة وحدها ما تحجبش لو الصف الحالي لسه ما
          // يعكسش التعديل (استرجاع نسخة أقدم/محل مستورد): التعديل
          // وقتها مش إعادة تشغيل، هو الشغل نفسه لسه ما اتعملش.
          // الحجب بس لما الصف يساوي الحمولة فعلًا.
          const row = meta.section
            ? rowsOf(meta.section).find((r: any) => r.id === targetId) : undefined;
          const payload = args[1];
          let alreadyApplied = true;
          // «مسدد الآن» أثر جانبي نقدي: تطابق البصمة يحجب دائمًا
          if (name === 'updateInvoice' && Number((args[2] as any)?.paidNow) > 0) {
            alreadyApplied = true;
          } else if (row && payload && typeof payload === 'object' && !Array.isArray(payload)) {
            const fields = Object.entries(payload).filter(([k, v]) =>
              v !== undefined && k !== 'requestId' && k !== 'creationRequestId');
            // بنود الصف/الحمولة شايلة حقول مشتقة (تكلفة/شرائح/إجمالي
            // بند) مش في الطرف التاني — المقارنة على تقاطع مفاتيح
            // البنود بس، وإلا إعادة التعديل تعدّي كأنها شغل جديد.
            const itemKeys = (v: any) => new Set((Array.isArray(v) ? v : [])
              .flatMap((it: any) => it && typeof it === 'object' ? Object.keys(it) : []));
            const commonItemKeys = (a: any, b: any) => {
              const ka = itemKeys(a); const kb = itemKeys(b);
              return new Set([...ka].filter(k => kb.has(k)));
            };
            const stripDerived = (v: any, keep: Set<string>) => Array.isArray(v)
              ? v.map((it: any) => it && typeof it === 'object'
                ? Object.fromEntries(Object.entries(it).filter(([k]) => keep.has(k)))
                : it)
              : v;
            alreadyApplied = fields.length === 0 || fields.every(([k, v]) => {
              const keep = commonItemKeys(v, row[k]);
              return payloadFingerprint([{ [k]: stripDerived(v, keep) }])
                === payloadFingerprint([{ [k]: stripDerived(row[k], keep) }]);
            });
          }
          if (alreadyApplied) return duplicateResult();
        }
      }
      // E1037: اختصار «تعديل بلا تغيير عن الصف» اتشال — نفس الحمولة
      // ممكن تكون شفاء طبقات تالفة أو قصًّا بتأكيد (E1031)، وحجبها
      // كتكرار كان بيمنع الإصلاح وبيخفي التأكيد. التكرار الحقيقي
      // بيحكمه سجل آخر-تعديل بالبصمة فوق ومفتاح النموذج.
      // «مسدد الآن» بلا مفتاح نموذج وفيه تحصيل بنفس المبلغ والتاريخ على
      // نفس الفاتورة من تعديل سابق: يقين أو تأكد — تأكيد صريح بالرقمين،
      // والإلغاء ما يسجّلش. بمفتاح جديد مقصود يعدّي بلا سؤال.
      if (name === 'updateInvoice' && !requestId && Number((args[2] as any)?.paidNow) > 0) {
        const paidNow = Number((args[2] as any).paidNow);
        const paidDate = String((args[2] as any)?.paidDate || '');
        const existingPaid = rowsOf('collections').some((c: any) =>
          c.invoiceId === targetId && c.source === 'paidNow'
          && Math.abs((Number(c.amount) || 0) - paidNow) < 0.005
          && (!paidDate || String(c.date || '').slice(0, 10) === paidDate.slice(0, 10)));
        if (existingPaid && !appConfirm(
          `فيه «مسدد الآن» بمبلغ ${paidNow} متسجل قبل كده على الفاتورة دي${paidDate ? ` بتاريخ ${paidDate}` : ''}.\nتسجيله تاني هيعمل تحصيلًا تانيًا بنفس المبلغ. متأكد إن دي دفعة جديدة؟`)) {
          return false;
        }
      }
      // نافذة قصيرة للنداءات بلا مفتاح — بمفتاح جديد متساوٍ مقصود يعدّي
      const now = Date.now();
      const map = recentWritesRef.current;
      for (const [k, v] of map) { if (now - v.at >= DUPLICATE_WRITE_WINDOW_MS) map.delete(k); }
      const windowKey = name + '|' + fingerprint;
      // النافذة للإنشاء بلا مفتاح بس: التعديل بيحكمه سجل آخر-تعديل
      // فوق، ونافذة عليه كانت هتحجب تصحيحًا متناوبًا أ-ب-أ مقصودًا
      if (!requestId && meta.kind === 'create') {
        const prev = map.get(windowKey);
        if (prev) return duplicateResult(prev.result);
      }
      // ── لقطات قبل: هدف التعديل/الحذف وصفوف القسم والتحصيلات ──────
      const beforeRow = meta.section && targetId
        ? rowsOf(meta.section).find((r: any) => r.id === targetId) : undefined;
      const beforeCreationKey = beforeRow ? creationKeyOf(beforeRow) : '';
      const beforeIds = meta.section
        ? new Set(rowsOf(meta.section).map((r: any) => r.id)) : new Set<string>();
      const beforeCollectionIds = new Set(rowsOf('collections').map((r: any) => r.id));
      const beforeAdjustmentIds = meta.entity === 'openingAdjustment'
        ? new Set(((rowsOf('openingStockDocs').find((d: any) => d.id === targetId)?.adjustments) || [])
          .map((a: any) => a.id)) : new Set<string>();
      const result = fn(...args);
      // B5/U-086: الرفض/الإلغاء مش كتابة — كان أي نتيجة ليست false (ومنها
      // undefined من إلغاء) بتتخزّن فتحجب إعادة المحاولة برسالة «اتسجلت».
      const succeeded = result !== false && result !== undefined && result !== null
        && result !== DUPLICATE_WRITE
        && !(typeof result === 'object' && (result as any).ok === false);
      if (!succeeded) return result;
      map.set(windowKey, { at: now, result });
      if (createLedgerKey && meta.kind === 'create') usedFormRequestIdsRef.current.add(createLedgerKey);
      if (editLedgerKey && meta.kind !== 'create') usedFormRequestIdsRef.current.add(editLedgerKey);
      // ── سجل محفوظ + ختم/استعادة مفتاح الإنشاء في حفظة واحدة ──────
      const entries: any[] = [...((dataRef.current as any).requestLedger || [])];
      let ledgerChanged = false;
      const upsert = (k: string, f: string) => {
        const idx = entries.findIndex(e => e && e.k === k);
        if (idx >= 0) {
          if (entries[idx].f !== f) { entries[idx] = { k, f, at: new Date().toISOString() }; ledgerChanged = true; }
        } else {
          entries.push({ k, f, at: new Date().toISOString() });
          ledgerChanged = true;
        }
      };
      if (meta.kind === 'create' && createLedgerKey) upsert(createLedgerKey, fingerprint);
      if (meta.kind === 'edit' && targetId) {
        upsert(`l|${name}|${targetId}`, fingerprint);
        if (editLedgerKey) upsert(editLedgerKey, fingerprint);
      }
      if (meta.kind === 'delete' && targetId) {
        upsert(`d|${name}|${targetId}`, fingerprint);
        if (editLedgerKey) upsert(editLedgerKey, fingerprint);
        // شاهد إنشاء الصف المحذوف يفضل حتى لو كان قديمًا بلا سجل
        if (beforeCreationKey) upsert(`c|${meta.entity}|${beforeCreationKey}`, fingerprint);
      }
      // حد نمو صريح: أقدم شواهد الإنشاء/التعديل تتشال فوق السقف،
      // وآخر-تعديل وشواهد الحذف ما تتلمسش. صف قائم شايل مفتاحه أصلًا.
      if (entries.length > 30000) {
        let excess = entries.length - 25000;
        for (let i = 0; i < entries.length && excess > 0;) {
          const k = String(entries[i]?.k || '');
          if (k.startsWith('c|') || k.startsWith('e|')) { entries.splice(i, 1); excess--; ledgerChanged = true; }
          else i++;
        }
      }
      const next: any = { ...dataRef.current, requestLedger: entries };
      let rowsChanged = false;
      const stampRows = (section: string, mapRow: (r: any) => any) => {
        const rows = Array.isArray(next[section]) ? next[section] : [];
        let changed = false;
        const mapped = rows.map((r: any) => {
          const m = mapRow(r);
          if (m !== r) changed = true;
          return m;
        });
        if (changed) { next[section] = mapped; rowsChanged = true; }
      };
      if (meta.kind === 'create' && requestId && meta.section) {
        stampRows(meta.section, (r: any) => (!beforeIds.has(r.id)
          && (r.creationRequestId !== requestId || r.requestId !== requestId)
          ? { ...r, requestId, creationRequestId: requestId } : r));
      }
      if (meta.kind === 'create' && requestId && meta.entity === 'openingAdjustment') {
        stampRows('openingStockDocs', (d: any) => {
          if (d.id !== targetId) return d;
          let changed = false;
          const adjustments = (d.adjustments || []).map((a: any) =>
            (!beforeAdjustmentIds.has(a.id) && a.creationRequestId !== requestId
              ? (changed = true, { ...a, requestId, creationRequestId: requestId }) : a));
          return changed ? { ...d, adjustments } : d;
        });
      }
      if (meta.kind === 'edit' && meta.section && targetId) {
        // مفتاح الإنشاء ثابت: يستعاد لو مسار التعديل دهسه/مسحه،
        // ومفتاح نموذج التعديل يتشال من الصف لو اتختم عليه غلط
        stampRows(meta.section, (r: any) => {
          if (r.id !== targetId) return r;
          if (beforeCreationKey) {
            return (r.creationRequestId !== beforeCreationKey || r.requestId !== beforeCreationKey)
              ? { ...r, requestId: beforeCreationKey, creationRequestId: beforeCreationKey } : r;
          }
          if (r.requestId || r.creationRequestId) {
            const copy = { ...r };
            delete copy.requestId;
            delete copy.creationRequestId;
            return copy;
          }
          return r;
        });
      }
      if (name === 'updateInvoice') {
        // «مسدد الآن»: التحصيل المولّد شايل مفتاح نموذج التعديل،
        // والسجل فوق بيحجب إعادة نفس النموذج/البصمة للأبد
        const paidNow = Number((args[2] as any)?.paidNow) || 0;
        if (paidNow > 0) {
          stampRows('collections', (r: any) => (!beforeCollectionIds.has(r.id) && !r.sourceRequestId
            ? { ...r, sourceRequestId: requestId || fingerprint } : r));
        }
      }
      if (ledgerChanged || rowsChanged) {
        const savedLedger = persist(next as AppData, { allowCeilingGrowth: true });
        if (!savedLedger) {
          appAlert('العملية اتحفظت، لكن سجل منع التكرار ما اتكتبش على الجهاز — ما تعيدش العملية عشان ما تتكررش، وراجع مساحة التخزين.');
        }
      }
      return result;
    }) as T;
  };
  return (
    <AppContext.Provider value={{
      data, refresh,
      addCustomer: guarded('addCustomer', addCustomer), updateCustomer: guarded('updateCustomer', updateCustomer), deleteCustomer: guarded('deleteCustomer', deleteCustomer), setCustomerActive,
      addRepresentative: guarded('addRepresentative', addRepresentative), updateRepresentative: guarded('updateRepresentative', updateRepresentative), deleteRepresentative: guarded('deleteRepresentative', deleteRepresentative), setRepresentativeActive,
      addProduct: guarded('addProduct', addProduct), updateProduct: guarded('updateProduct', updateProduct), deleteProduct: guarded('deleteProduct', deleteProduct), setProductActive,
      recordIntegritySignal,
      addInvoice: guarded('addInvoice', addInvoice), updateInvoice: guarded('updateInvoice', updateInvoice), deleteInvoice: guarded('deleteInvoice', deleteInvoice),
      addCollection: guarded('addCollection', addCollection), deleteCollection: guarded('deleteCollection', deleteCollection),
      addCustomerSettlement: guarded('addCustomerSettlement', addCustomerSettlement), updateCustomerSettlement: guarded('updateCustomerSettlement', updateCustomerSettlement), deleteCustomerSettlement: guarded('deleteCustomerSettlement', deleteCustomerSettlement),
      addExpense: guarded('addExpense', addExpense), updateExpense: guarded('updateExpense', updateExpense), deleteExpense: guarded('deleteExpense', deleteExpense),
      addReturn: guarded('addReturn', addReturn), updateReturn: guarded('updateReturn', updateReturn), deleteReturn: guarded('deleteReturn', deleteReturn), cancelReturn: guarded('cancelReturn', cancelReturn), resolveCancelledReturnCash: guarded('resolveCancelledReturnCash', resolveCancelledReturnCash),
      addStockReceipt: guarded('addStockReceipt', addStockReceipt), deleteStockReceipt: guarded('deleteStockReceipt', deleteStockReceipt), updateStockReceipt: guarded('updateStockReceipt', updateStockReceipt), addPayment: guarded('addPayment', addPayment), deletePayment: guarded('deletePayment', deletePayment), updatePayment: guarded('updatePayment', updatePayment),
      createOpeningDoc: guarded('createOpeningDoc', createOpeningDoc), updateOpeningDoc: guarded('updateOpeningDoc', updateOpeningDoc), deleteOpeningDoc: guarded('deleteOpeningDoc', deleteOpeningDoc), approveOpeningDoc: guarded('approveOpeningDoc', approveOpeningDoc), previewOpeningDoc, cancelOpeningDoc: guarded('cancelOpeningDoc', cancelOpeningDoc),
      safetyBackups: listSafetyBackups, restoreSafetyBackup: (key: string, opts?: any) => runOnceInFlight('restore-safety-backup', () => restoreSafetyBackupDb(key, opts), [key, opts]),
      addOpeningExtraLot: guarded('addOpeningExtraLot', addOpeningExtraLot), addOpeningStocktake: guarded('addOpeningStocktake', addOpeningStocktake),
      addRepresentativeReturn: guarded('addRepresentativeReturn', addRepresentativeReturn), updateRepresentativeReturn: guarded('updateRepresentativeReturn', updateRepresentativeReturn), deleteRepresentativeReturn: guarded('deleteRepresentativeReturn', deleteRepresentativeReturn),
      updateSettings, clearAllData: (password: string, confirmWord?: string) => runOnceInFlight('clear-all-data', () => clearAllData(password, confirmWord), [password, confirmWord]),
      trialDaysLeft, licenseValid, activateLicense, activateLicenseSecure: (code: string, machineId: string, opts?: any) => runOnceInFlight('activate-license', () => activateLicenseSecure(code, machineId, opts), [code, machineId, opts]), deactivateLicense, issueLicenseTransfer: () => runOnceInFlight('issue-license-transfer', () => issueLicenseTransfer(), []), redeemLicenseTransfer: (token: string, code: string, machineId: string) => runOnceInFlight('redeem-license-transfer', () => redeemLicenseTransfer(token, code, machineId), [token, code, machineId]), correctUnknownCost: guarded('correctUnknownCost', correctUnknownCost), recordProfitAudit,
      storageReady, storageLoadFailed, storageRescueKind, storageWarning, integrityNotice, dismissIntegrityNotice: () => { dismissIntegrityNoticeDb(); setIntegrityNotice(null); },
      dateMigrationNotice, dismissDateMigrationNotice: () => setDateMigrationNotice(null), continueOnLocalCopy, retryLoadFromDatabase, storageMode,
      darkMode, toggleDarkMode
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
