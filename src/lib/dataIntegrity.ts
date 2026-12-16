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
export function sha256Hex(input: string): string { return sha256Sync(input, false); }

/** الترميز القديم (CESU-8) — للتحقق من بصمات اتختمت قبل الإصلاح بس */
export function sha256HexLegacy(input: string): string { return sha256Sync(input, true); }

function sha256Sync(input: string, legacy = false): string {
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    if (legacy) {
      // نفس الترميز القديم بالحرف — مقصود، عشان البصمات المخزَّنة تتقارن زي ما هي
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      continue;
    }
    // UTF-8 قياسي: زوج surrogate = نقطة كود واحدة = ٤ بايت
    let cp = c;
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < input.length) {
      const lo = input.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) { cp = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00); i++; }
    }
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push((bitLen / Math.pow(2, i * 8)) & 0xff);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a,
      h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Array<number>(64);
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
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
  return sha256Sync(canonicalJson(data));
}

/** بتضيف/تحدّث البصمة على نسخة من البيانات */
export function withIntegrity<T extends object>(data: T): T & { integrityHash: string } {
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
  const canonical = canonicalJson(data);
  if (hash === sha256Sync(canonical, false)) return 'ok';
  // AGP-229: ختم اتحسب بالترميز القديم (نص فيه إيموجي) — سليم، وبيتختم من
  // جديد بالترميز القياسي عند أول حفظ
  if (hash === sha256Sync(canonical, true)) return 'ok';
  return 'tampered';
}
