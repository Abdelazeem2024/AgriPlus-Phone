/**
 * بصمة سلامة البيانات (PH-12 — قرار المالك ١٤ ديسمبر ٢٠٢٦)
 * =========================================================
 * «غير مشفرة ولكن غير قابلة للتعديل»: قاعدة البيانات تفضل زي أي برنامج محاسبي
 * عادي، بس عليها بصمة. لو الملف اتعدّل من بره البرنامج، البرنامج **يقولها**
 * بصراحة عند الفتح (وميعملش نفسه إن كل حاجة تمام، وميصلّحش الفرق لوحده).
 *
 * - البصمة SHA-256 على صيغة قانونية (مفاتيح مرتبة، من غير `integrityHash`).
 * - بتتحسب وتتخزن مع البيانات في كل كتابة من البرنامج.
 * - الفتح بيتحقق؛ الاختلاف = تحذير واضح + مسار استرجاع (نسخة احتياطية).
 */

/**
 * AGP-229 (r56): الترميز كان `charCodeAt` بس — أي حرف **خارج BMP** (إيموجي،
 * رموز نادرة) بيتقسم لزوج surrogate وبيتكتب ٣ بايت × ٢ (CESU-8) بدل ٤ بايت
 * UTF-8. النتيجة: بصمة «SHA-256» مش قياسية لأي نص فيه إيموجي — أي أداة
 * قياسية (Node crypto، Web Crypto، سكربت تدقيق) بتحسب رقماً مختلف، واللي
 * بيقارن من برّه بيقول «الملف اتعدّل» وهو سليم.
 *
 * الإصلاح: ترميز UTF-8 صحيح بالأزواج (codePointAt)، والتوافق للخلف محفوظ:
 * البصمات القديمة اللي اتحسبت بالترميز الغلط لسه بتتقبل في التحقق (legacy)
 * لحد أول حفظ، عشان عميل عنده إيموجي في اسم عميل مايشوفش «اتعدّلت من برّه».
 */
import { Sha256 } from './sha256';

export function sha256Hex(input: string): string { const h=new Sha256(); feedText(h,input,false); return h.digestHex(); }

/** الترميز القديم (CESU-8) — للتحقق من بصمات اتختمت قبل الإصلاح بس */
export function sha256HexLegacy(input: string): string { const h=new Sha256(); feedText(h,input,true); return h.digestHex(); }


const encoder = new TextEncoder();
function feedText(h: Sha256, input: string, legacy: boolean): void {
  if (!legacy) { h.update(encoder.encode(input)); return; }
  // CESU-8 القديم بايتات مباشرة بلا مصفوفة أرقام بحجم النص
  let buf = new Uint8Array(65536); let n = 0;
  const push = (b: number) => { if (n === buf.length) { h.update(buf); buf = new Uint8Array(65536); n = 0; } buf[n++] = b; };
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    if (c < 0x80) push(c);
    else if (c < 0x800) { push(0xc0 | (c >> 6)); push(0x80 | (c & 63)); }
    else { push(0xe0 | (c >> 12)); push(0x80 | ((c >> 6) & 63)); push(0x80 | (c & 63)); }
  }
  if (n) h.update(buf.subarray(0, n));
}

/** صيغة قانونية: مفاتيح مرتبة، من غير بصمة ولا وقت حفظ */
export function canonicalJson(value: any): string {
  const walk = (v: any): any => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: Record<string, any> = {};
      for (const k of Object.keys(v).sort()) {
        if (k === 'integrityHash' || k === 'savedAt') continue;
        out[k] = walk(v[k]);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(walk(value));
}

export function computeIntegrityHash(data: any): string {
  const h = new Sha256(); feedCanonical(h, data, false); return h.digestHex();
}
function feedCanonical(h: Sha256, value: any, legacy: boolean): void {
  let buf = '';
  const emit = (t: string) => {
    buf += t;
    if (buf.length >= 65536) {
      let cut = buf.length;
      const last = buf.charCodeAt(cut - 1);
      if (!legacy && last >= 0xd800 && last <= 0xdbff) cut--;
      feedText(h, buf.slice(0, cut), legacy); buf = buf.slice(cut);
    }
  };
  const seen = new Set<any>();
  const walk = (v: any): boolean => {
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') return false;
    if (v === null || typeof v === 'number' || typeof v === 'boolean') { emit(JSON.stringify(v)); return true; }
    if (typeof v === 'string') { emit(JSON.stringify(v)); return true; }
    if (typeof v === 'bigint') throw new TypeError('Do not know how to serialize a BigInt');
    if (seen.has(v)) throw new TypeError('Converting circular structure to JSON');
    seen.add(v);
    if (Array.isArray(v)) {
      emit('[');
      v.forEach((x, i) => { if (i) emit(','); if (!walk(x)) emit('null'); });
      emit(']');
    } else {
      emit('{'); let first = true;
      for (const k of Object.keys(v).sort()) {
        if (k === 'integrityHash' || k === 'savedAt') continue;
        const val = v[k];
        // فحص القابلية قبل كتابة المفتاح، بنفس حذف JSON.stringify
        const probe = val;
        if (probe === undefined || typeof probe === 'function' || typeof probe === 'symbol') continue;
        if (!first) emit(','); first = false;
        emit(JSON.stringify(k) + ':'); walk(val);
      }
      emit('}');
    }
    seen.delete(v); return true;
  };
  if (!walk(value)) emit('undefined');
  if (buf) feedText(h, buf, legacy);
}

/**
 * بصمة شجرية تفاضلية v2 (بند 6 — الحفظ التفاضلي، 2026-12-31)
 * ============================================================
 * البصمة القديمة SHA-256 على المحل كله في كل حفظة (~ثانية عند 20 ألف
 * فاتورة). v2 شجرة بصمة سريعة 64-بت (مقاس: SHA لكل عقدة = 10 ثوانٍ
 * عند أول ختم 20 ألف فاتورة، مرفوض): بصمة كل صف/قسم تتحسب مرة
 * وتتخزن بالهوية، والحفظة
 * بتعيد حساب المتغيّر بس. التخزين بالهوية آمن **للمجمّد فقط**: الكائن
 * المجمّد لا يتعدّل في مكانه، فهويته = محتواه. غير المجمّد يتحسب طازجاً
 * كل مرة ولا يدخل الكاش — تعديل في المكان قبل التجميد لا يخدع البصمة.
 * التغطية نفس القديمة بالحرف: كل مفتاح عدا integrityHash وsavedAt في
 * أي مستوى، وundefined/function/symbol تُحذف من الكائنات وتصير null في
 * القوائم، والدائري يرمي. التحقق يقبل v2 والقديمة وCESU-8 القديمة.
 * التصدير اليدوي يختم بالقديمة (withIntegrityLegacy) حتى يقرأه إصدار
 * أقدم؛ v2 للحفظ الداخلي.
 */
export const INTEGRITY_V2_PREFIX = 'v2:';
const v2HashCache = new WeakMap<object, [number, number]>();
// الكاش للمجمّد بعمق عبر freezeDeep حصراً — تجميد سطحي خارجي أبناؤه
// قابلون للتعديل فلا يثق به الكاش أبداً.
const deepFrozen = new WeakSet<object>();
export function isDeepFrozen(v: any): boolean { return !!v && typeof v === 'object' && deepFrozen.has(v); }

// مزج 32-بت (murmur finalizer) — رخيص وحتمي عبر الأجهزة
function mix32(h: number, x: number): number {
  h = Math.imul(h ^ x, 0x5bd1e995);
  h ^= h >>> 15;
  return h | 0;
}
function hashString(s: string, seed: number): number {
  let h = seed | 0;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  }
  return mix32(h, s.length);
}
// أسماء الحقول تتكرر ملايين المرات: بصمتها وأشكال المفاتيح المرتبة
// تتخزن مرة — أول ختم 20 ألف فاتورة كان 750ms بلا تخزين.
const keyHashCache = new Map<string, [number, number]>();
function keyHash(k: string): [number, number] {
  let v = keyHashCache.get(k);
  if (!v) {
    v = [hashString(k, 0x811c9dc5), hashString(k, 0x9e3779b1)];
    if (keyHashCache.size < 4096) keyHashCache.set(k, v);
  }
  return v;
}
const sortedKeysCache = new Map<string, string[]>();
function sortedKeysOf(value: object): string[] {
  const keys = Object.keys(value);
  const shape = keys.join('\u0001');
  let sorted = sortedKeysCache.get(shape);
  if (!sorted) {
    sorted = keys.slice().sort();
    if (sortedKeysCache.size < 4096) sortedKeysCache.set(shape, sorted);
  }
  return sorted;
}
// بصمة قيمة بدائية: النوع جزء من البصمة (1 ≠ "1" ≠ true)
function v2LeafHash(value: any): [number, number] {
  const t = value === null ? 'null' : typeof value;
  const text = t + ':' + (typeof value === 'string' ? value : JSON.stringify(value));
  let h1 = 0x811c9dc5 | 0;
  let h2 = 0x9e3779b1 | 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x01000193);
  }
  return [mix32(h1, text.length), mix32(h2, text.length)];
}

function v2ValueHash(value: any, seen: Set<any>): [number, number] {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    return v2LeafHash(undefined as any);
  }
  if (value === null || typeof value !== 'object') {
    // BigInt يرمي من JSON.stringify زي الصيغة القانونية القديمة بالحرف
    if (typeof value === 'bigint') JSON.stringify(value);
    return v2LeafHash(value);
  }
  const frozen = deepFrozen.has(value);
  if (frozen) {
    const cached = v2HashCache.get(value);
    if (cached) return cached;
  }
  if (seen.has(value)) throw new TypeError('Converting circular structure to JSON');
  seen.add(value);
  let hash: [number, number];
  try {
    if (Array.isArray(value)) {
      let h1 = mix32(0x61727231, value.length);
      let h2 = mix32(0x61727232, value.length);
      for (const item of value) {
        const ih = (item === undefined || typeof item === 'function' || typeof item === 'symbol')
          ? v2LeafHash(null)
          : v2ValueHash(item, seen);
        h1 = mix32(h1, ih[0]); h2 = mix32(h2, ih[1]);
      }
      hash = [h1, h2];
    } else {
      // Date بلا خصائص إضافية = {} كالقانونية القديمة، وخصائصه
      // الإضافية إن وجدت تدخل البصمة زي القديمة بالحرف
      let h1 = 0x6f626a31 | 0;
      let h2 = 0x6f626a32 | 0;
      for (const k of sortedKeysOf(value)) {
        if (k === 'integrityHash' || k === 'savedAt') continue;
        const val = value[k];
        if (val === undefined || typeof val === 'function' || typeof val === 'symbol') continue;
        const vh = v2ValueHash(val, seen);
        const kh = keyHash(k);
        h1 = mix32(mix32(h1, kh[0]), vh[0]);
        h2 = mix32(mix32(h2, kh[1]), vh[1]);
      }
      hash = [h1, h2];
    }
  } finally {
    seen.delete(value);
  }
  if (frozen) v2HashCache.set(value, hash);
  return hash;
}

export function computeIntegrityHashV2(data: any): string {
  const [h1, h2] = v2ValueHash(data, new Set());
  const hex = (h: number) => (h >>> 0).toString(16).padStart(8, '0');
  return INTEGRITY_V2_PREFIX + hex(h1) + hex(h2);
}

/** تجميد عميق بلا إعادة مرور على المجمّد — هوية المجمّد = محتواه */
const freezeSeen = new WeakSet<object>();
export function freezeDeep<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  const stack: any[] = [value];
  while (stack.length) {
    const v = stack.pop();
    if (!v || typeof v !== 'object' || freezeSeen.has(v)) continue;
    freezeSeen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) if (item && typeof item === 'object') stack.push(item);
    } else {
      for (const k of Object.keys(v)) {
        const val = v[k];
        if (val && typeof val === 'object') stack.push(val);
      }
    }
    try {
      Object.freeze(v);
      // العلامة بعد نجاح التجميد فعلياً فقط — كائن يرمي تجميده
      // (typed array) لا يثق به كاش الهوية أبداً
      if (Object.isFrozen(v)) deepFrozen.add(v);
    } catch { /* كائن غير قابل للتجميد: يتحسب طازجاً */ }
  }
  return value;
}

/** بتضيف/تحدّث البصمة الشجرية على نسخة من البيانات (حفظ داخلي) */
export function withIntegrity<T extends object>(data: T): T & { integrityHash: string } {
  const hash = computeIntegrityHashV2(data);
  return { ...(data as any), integrityHash: hash };
}

/** ختم بالصيغة القديمة الكاملة — للتصدير/النسخ اللي ممكن يقرأها إصدار أقدم */
export function withIntegrityLegacy<T extends object>(data: T): T & { integrityHash: string } {
  const hash = computeIntegrityHash(data);
  return { ...(data as any), integrityHash: hash };
}

/**
 * نتيجة التحقق: سليمة / معدَّلة / مفيش بصمة (بيانات قديمة أو أول تشغيل).
 * «مفيش بصمة» مش تعديل — بنضيفها عند أول حفظ.
 */
export function verifyIntegrity(data: any): 'ok' | 'tampered' | 'unsigned' | 'unverified' {
  if (!data || typeof data !== 'object') return 'unsigned';
  const hash = (data as any).integrityHash;
  if (!hash) return 'unsigned';
  // R15: بيانات اتكشف إنها معدَّلة قبل كده — بتفضل معلَّمة، وما بتتحسبش «سليمة»
  // بمجرد ما البرنامج يحفظ فوقها.
  if (hash === 'unverified') return 'unverified';
  if (typeof hash === 'string' && hash.startsWith(INTEGRITY_V2_PREFIX)) {
    try { return hash === computeIntegrityHashV2(data) ? 'ok' : 'tampered'; }
    catch { return 'tampered'; }
  }
  if (hash === computeIntegrityHash(data)) return 'ok';
  // AGP-229: ختم اتحسب بالترميز القديم (نص فيه إيموجي) — سليم، وبيتختم من
  // جديد بالترميز القياسي عند أول حفظ
  { const h = new Sha256(); feedCanonical(h, data, true); if (hash === h.digestHex()) return 'ok'; }
  return 'tampered';
}
