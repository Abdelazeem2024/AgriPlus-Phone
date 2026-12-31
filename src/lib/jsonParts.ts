/**
 * PDF-12: تسلسل JSON على أجزاء — بلا نص كامل واحد في الذاكرة.
 * ============================================================
 * العيب المقاس: التصدير كان بيبني نص JSON كاملًا (BigSim ‏15.2MB،
 * وفي ذاكرة JS النص العربي/الآسكي بيقعد UTF-16 فالذروة ضعف الحجم)
 * وبعدين نسخة بايتات ونسخة base64 ونسخة غلاف — أربع نسخ كاملة.
 * الدالة دي بتولّد نفس البايتات بالحرف اللي `JSON.stringify` بيولّدها
 * (نفس ترتيب المفاتيح، نفس الهروب، نفس حكم undefined/toJSON/NaN)،
 * لكن على أجزاء ≤256 ألف حرف يقدر المستهلك يبتلعها ويرميها أول بأول
 * (ضغط/تشفير/كتابة ملف بالأجزاء) بدل ما يحتفظ بالنص كله.
 *
 * الحارس e1026 بيقارن الناتج بـJSON.stringify على حالات حدودية وبيانات
 * محل كاملة، وبيثبت إن أكبر جزء محدود مهما كبرت البيانات.
 */
export const JSON_PART_MAX_CHARS = 262144;

class PartWriter {
  private buf = '';
  readonly parts: string[] = [];
  // E1037: حقل صريح — parameter property مش مدعومة في strip-only
  // بتاعة Node اللي بتشغّل اختبارات b1 في CI
  private maxChars: number;
  constructor(maxChars: number) { this.maxChars = maxChars; }
  push(text: string): void {
    if (!text) return;
    if (this.buf.length + text.length > this.maxChars && this.buf) {
      this.parts.push(this.buf);
      this.buf = '';
    }
    if (text.length > this.maxChars) {
      // نص مفرد أطول من الجزء (صورة base64 مثلًا): يتقطع على حدود
      // لا تكسر زوجًا بديلًا (surrogate pair) عشان ترميز UTF-8 لكل
      // جزء لوحده يطلع نفس بايتات النص الكامل.
      let i = 0;
      while (i < text.length) {
        let end = Math.min(i + this.maxChars, text.length);
        if (end < text.length) {
          const code = text.charCodeAt(end - 1);
          if (code >= 0xd800 && code <= 0xdbff) end -= 1;
        }
        this.parts.push(text.slice(i, end));
        i = end;
      }
      return;
    }
    this.buf += text;
  }
  finish(): string[] {
    if (this.buf || !this.parts.length) this.parts.push(this.buf);
    this.buf = '';
    return this.parts;
  }
}

function writeValue(writer: PartWriter, value: any, key: string, seen: Set<any>): void {
  // نفس حكم JSON.stringify: toJSON أولًا (Date وغيرها)
  if (value != null && (typeof value === 'object' || typeof value === 'function')
    && typeof value.toJSON === 'function') {
    value = value.toJSON(key);
  }
  if (value === null || typeof value === 'boolean' || typeof value === 'number'
    || typeof value === 'string') {
    writer.push(JSON.stringify(value) as string);
    return;
  }
  // E1029: قيم مغلفة (new String/Number/Boolean) — JSON.stringify
  // بيفكّها لقيمتها، وكانت بتطلع كائن مفاتيح/فارغ هنا.
  if (value instanceof String || value instanceof Number || value instanceof Boolean) {
    writer.push(JSON.stringify(value.valueOf()) as string);
    return;
  }
  if (typeof value === 'bigint') {
    throw new TypeError('Do not know how to serialize a BigInt');
  }
  if (typeof value !== 'object') {
    // undefined/function/symbol: في المصفوفة null، وفي الكائن يُحذف المفتاح
    // (الحذف مسؤولية مستدعي الكائن؛ هنا بنكتب null لموقع المصفوفة/الجذر
    // لا يُستدعى أصلًا من الجذر — الجذر بيتفحص قبلها)
    writer.push('null');
    return;
  }
  if (seen.has(value)) {
    throw new TypeError('Converting circular structure to JSON');
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      writer.push('[');
      for (let i = 0; i < value.length; i++) {
        if (i) writer.push(',');
        writeValue(writer, value[i], String(i), seen);
      }
      writer.push(']');
      return;
    }
    writer.push('{');
    let first = true;
    for (const k of Object.keys(value)) {
      let v = value[k];
      if (v != null && (typeof v === 'object' || typeof v === 'function')
        && typeof v.toJSON === 'function') {
        v = v.toJSON(k);
      }
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      if (!first) writer.push(',');
      first = false;
      writer.push(JSON.stringify(k) + ':');
      writeValue(writer, v, k, seen);
    }
    writer.push('}');
  } finally {
    seen.delete(value);
  }
}

/**
 * أجزاء JSON مطابقة حرفيًا لـJSON.stringify(value) للبيانات القابلة
 * للتسلسل. كل جزء ≤ maxChars (الافتراضي 256 ألف حرف).
 */
export function stringifyJsonParts(value: unknown, maxChars: number = JSON_PART_MAX_CHARS): string[] {
  let root: any = value;
  if (root != null && (typeof root === 'object' || typeof root === 'function')
    && typeof root.toJSON === 'function') {
    root = root.toJSON('');
  }
  if (root === undefined || typeof root === 'function' || typeof root === 'symbol') {
    // JSON.stringify بيرجع undefined — مفيش نص أصلًا
    return [];
  }
  const writer = new PartWriter(Math.max(1024, maxChars));
  writeValue(writer, root, '', new Set());
  return writer.finish();
}
