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

/**
 * E1033-Residual (قاعدة اليقين أو التأكد): بصمة حمولة **قانونية** —
 * نفس العملية بصيغ مختلفة لازم تطلع نفس البصمة، وإلا الضغطة المكررة
 * تعدّي بتغيير شكلي: ترتيب مفاتيح مختلف، مبلغ كنص («50»/«٥٠» بدل 50)،
 * خيارات مكافئة ({asAdvance:false} بدل {} أو غياب الخيارات)، بنود
 * بترتيب مختلف، مسافات زائدة، تاريخ بوقت بدل يوم. وفي المقابل أي
 * اختلاف فعلي (مبلغ/عميل/تاريخ/بند) لازم يغيّر البصمة — وإلا عملية
 * مقصودة مختلفة تتحجب غلط. التطبيع بحقول معروفة بس: نص رقمي في حقل
 * هاتف/اسم ما يتحوّلش رقمًا.
 */
const NUMERIC_KEYS = new Set([
  'amount', 'quantity', 'unitPrice', 'unitCost', 'total', 'subtotal', 'discount',
  'paidAmount', 'paidNow', 'refundAmount', 'totalValue', 'openingBalance',
  'purchasePrice', 'salePrice', 'minStock', 'currentStock', 'newQty',
  'cashReturnedAmount', 'returnedAmount', 'manualUnitValue', 'manualValueTotal',
  'costUnknownQty', 'knownQty', 'knownCostTotal', 'overpaidGap', 'price',
  'sourceUnitCost', 'sourceRatioPercent'
]);
const BOOLEAN_KEYS = new Set([
  'asAdvance', 'silent', 'confirmUnknownIncrease', 'warningsSeen', 'active',
  'costKnown', 'costZeroKnown', 'costUnknown', 'openingSettlement',
  'overBalanceConfirmed', 'cashReturned', 'totalIsGoverning', 'priceManual'
]);
/** خيارات غيابها = false بالحرف في المتجر — صيغتها الصريحة مكافئة لغيابها */
const FALSE_OPTION_KEYS = new Set(['asAdvance', 'silent', 'confirmUnknownIncrease', 'warningsSeen']);
/** حقول ربط اختيارية: فاضي/غائب نفس المعنى في كل فحوص المتجر */
const EMPTY_OPTIONAL_KEYS = new Set(['invoiceId', 'paidDate', 'receiptId', 'stockReceiptId']);
const DATE_KEYS = new Set(['date', 'paidDate', 'openingBalanceDate', 'expiryDate']);
/** هوية/ختم زمني — مش جزء من معنى العملية */
const IDENTITY_KEYS = new Set(['requestId', 'creationRequestId', 'id', 'createdAt', 'updatedAt', 'timestamp']);

function asciiDigits(s: string): string {
  return s.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/٫/g, '.').replace(/٬/g, '').replace(/,/g, '');
}

function canonicalNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null;
  if (typeof v === 'string') {
    const t = asciiDigits(v.trim());
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    const n = Number(t);
    return Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : null;
  }
  return null;
}

function canonicalValue(key: string, v: unknown): unknown {
  if (v === undefined || typeof v === 'function' || typeof v === 'symbol') return undefined;
  if (NUMERIC_KEYS.has(key)) {
    const n = canonicalNumber(v);
    if (n !== null) return n;
  }
  if (BOOLEAN_KEYS.has(key) && (v === 'true' || v === 'false')) return v === 'true';
  if (typeof v === 'string') {
    let s = v.trim().replace(/\s+/g, ' ');
    if (DATE_KEYS.has(key)) {
      s = asciiDigits(s).replace(/\//g, '-');
      const m = s.match(/^(\d{4}-\d{1,2}-\d{1,2})/);
      if (m) {
        const [y, mo, d] = m[1].split('-');
        s = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
      }
    }
    return s;
  }
  if (Array.isArray(v)) {
    const items = v.map(item => canonicalValue('', item));
    // بنود/سطور المستند: ترتيبها على الشاشة مش معنى محاسبي مختلف
    if (items.length > 1 && items.every(i => i && typeof i === 'object' && !Array.isArray(i)
      && ('productId' in (i as any) || 'productName' in (i as any)))) {
      return items.map(i => JSON.stringify(i)).sort().map(s => JSON.parse(s));
    }
    return items;
  }
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as any).sort()) {
      if (IDENTITY_KEYS.has(k)) continue;
      const raw = (v as any)[k];
      if (raw === undefined) continue;
      if (FALSE_OPTION_KEYS.has(k) && (raw === false || raw === 'false')) continue;
      if (EMPTY_OPTIONAL_KEYS.has(k) && (raw === '' || raw === null)) continue;
      const cv = canonicalValue(k, raw);
      if (cv !== undefined) out[k] = cv;
    }
    return out;
  }
  return v;
}

/** نص قانوني لوسائط عملية — أساس بصمة النافذة وسجل التعديلات */
export function canonicalPayload(args: unknown): string {
  let list: unknown[] = Array.isArray(args) ? [...args] : [args];
  // وسائط أخيرة غائبة/خيارات فارغة مكافئة لعدم إرسالها
  while (list.length) {
    const last = list[list.length - 1];
    const c = canonicalValue('', last);
    if (c === undefined || c === null
      || (c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c as any).length === 0)) {
      list.pop();
    } else break;
  }
  const canon = list.map((a, i) => {
    // وسيط مبلغ موضعي (addInvoice paidAmount / مبلغ حسم) كنص = كرقم
    if (i > 0 && (typeof a === 'string' || typeof a === 'number')) {
      const n = canonicalNumber(a);
      if (n !== null && typeof a === 'string' && /^[+-]?[\d٠-٩۰-۹.,٫٬\s]+$/.test(a.trim())) return n;
      if (typeof a === 'number') return canonicalNumber(a) ?? a;
    }
    return canonicalValue('', a);
  });
  try { return JSON.stringify(canon); } catch { return String(canon); }
}

/** تجزئة مزدوجة ٥٣×٢ بت — تصادمها عمليًا مستحيل، وحجمها ثابت في السجل */
export function payloadFingerprint(args: unknown): string {
  const s = canonicalPayload(args);
  const hash = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  };
  return hash(0) + hash(0x9e3779b9);
}

/**
 * E1033: قفل «جارٍ التنفيذ» للأفعال غير المتزامنة (مسح/استيراد/تفعيل/نقل
 * ترخيص/كلمة أرباح...). علم حالة React (`busy`) ما بيكفيش: الضغطة التانية
 * المُنتظرة بتقرا نفس الإغلاق القديم اللي فيه busy=false، فبتعدّي. القفل
 * هنا برّه الشاشة: نفس المفتاح وهو شغال = نفس الوعد ونفس النتيجة، من غير
 * تنفيذ تاني. وبعد ما يخلص، ضغطة جديدة مقصودة بتشتغل عادي.
 *
 * E1033-Residual: نفس المفتاح بوسائط **مختلفة** كان بيرجّع وعد العملية
 * الأولى — الشاشة تشوف نجاحًا لعملية ما اتنفّذتش أصلًا (تفعيل بكود تاني،
 * استرجاع نسخة تانية، مسح بكلمة تانية). دلوقتي المستدعي بيمرّر بصمة
 * وسائطه: متطابقة = نفس الوعد، مختلفة = رفض مشغول صريح (InFlightBusyError)
 * بلا تنفيذ وبلا نجاح كاذب، والمستخدم يعيد بعد ما الأولى تخلص.
 */
export class InFlightBusyError extends Error {
  readonly code = 'in-flight-busy' as const;
  constructor(key: string) {
    super('فيه عملية تانية شغالة دلوقتي — استنى لما تخلص وجرّب تاني. العملية دي ما اتنفّذتش.');
    this.name = 'InFlightBusyError';
    (this as any).key = key;
  }
}

const inFlight = new Map<string, { promise: Promise<unknown>; fingerprint: string | null }>();

export function runOnceInFlight<T>(
  key: string,
  fn: () => Promise<T>,
  fingerprintInput?: unknown
): Promise<T> {
  const fingerprint = fingerprintInput === undefined ? null : payloadFingerprint(fingerprintInput);
  const existing = inFlight.get(key);
  if (existing) {
    // بصمة غائبة من أي طرف = ما نقدرش نثبت الاختلاف — السلوك القديم
    // (نفس الوعد) للمستدعين اللي لسه ما مرّروش بصمة، وكل مستدعي بوسائط
    // في البرنامج بيمرّرها دلوقتي.
    if (fingerprint === null || existing.fingerprint === null
      || fingerprint === existing.fingerprint) {
      return existing.promise as Promise<T>;
    }
    return Promise.reject(new InFlightBusyError(key));
  }
  const run = (async () => fn())();
  const entry = { promise: run as Promise<unknown>, fingerprint };
  inFlight.set(key, entry);
  const done = () => { if (inFlight.get(key) === entry) inFlight.delete(key); };
  run.then(done, done);
  return run;
}

export function isInFlight(key: string): boolean {
  return inFlight.has(key);
}

/** بدء قفل يدوي لزر inline — false يعني فيه تنفيذ شغال والضغطة تتجاهل. */
export function tryBeginInFlight(key: string): boolean {
  if (inFlight.has(key)) return false;
  inFlight.set(key, { promise: Promise.resolve(), fingerprint: null });
  return true;
}

export function endInFlight(key: string): void {
  inFlight.delete(key);
}
