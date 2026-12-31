/**
 * Band B (U-02/U-06/U-24): غلاف نسخة واحد مضغوط ومقطّع — ملف واحد بلا خطوات.
 * ======================================================================
 * العيب المقاس: تصدير 50 ألف فاتورة JSON مزيّن ~39.6MB والاستيراد بيرفض
 * فوق 20MB — البرنامج ما بيستوردش نسخته. الحل مش رفع الحد وحده (ذاكرة
 * هاتف)، الحل: الحمولة الكاملة (كل حرف) تتضغط gzip وتتقطّع شرائح base64
 * في ملف JSON واحد، كل شريحة ببصمتها والحمولة كلها ببصمة، فالملف
 * المقطوع/المعدَّل بيترفض قبل أي كتابة ولا استيراد جزئي أبداً.
 *
 * الأنماط الثلاثة على نفس الحمولة الكاملة حرفياً:
 *  - plain: مضغوط مقطّع بلا تشفير (الملف حساس، فيه كود التفعيل والأقفال).
 *  - encrypted: AES-GCM بمفتاح مشتق PBKDF2 من كلمة سر البرنامج اللي
 *    صاحب المحل بيكتبها وقت التصدير (وبتتأكد ضد تجزئة الإعدادات قبلها).
 *  - auto: النسخة اليومية — مفيش حد يكتب كلمة كل يوم، فالمفتاح مشتق من
 *    تجزئة كلمة سر البرنامج نفسها (pbkdf2$...)، والهيدر بيحمل **ملح
 *    التجزئة بس** (الجزء بعد pbkdf2$ الأول) — مش التجزئة كاملة أبداً.
 *    على هاتف نظيف كتابة الكلمة تعيد حساب نفس التجزئة من الملح فتطلع
 *    نفس مادة المفتاح؛ وحامل الملف وحده ما عندوش المادة، فتخمين الكلمة
 *    بيكلّف PBKDF2 كامل لكل محاولة زي أي اشتقاق. (الصيغة القديمة اللي
 *    كانت بتحط التجزئة كاملة في الهيدر مكشوفة لأي حامل ملف: بتتقبل عند
 *    الاستيراد للتوافق بس ومش بتتنتج تاني، وأي ملف منها يتعامل كمكشوف.)
 *  بلا كلمة سر برنامج: encrypted/auto بيترفضوا برسالة مسماة — ومفيش
 *  كتابة صريحة بديلة أبداً عند فشل التشفير (U-24).
 */
import { hashPassword, isHashedPassword, isDefaultPassword } from './password';
import { Sha256 } from './sha256';

export const BACKUP_FORMAT = 'agri-plus-backup';
export const BACKUP_FORMAT_VERSION = 2;
/** سقف ملف الاستيراد على القرص قبل القراءة — مضغوط، فده سقف ملف غريب فعلاً */
export const MAX_BACKUP_FILE_BYTES = 256 * 1024 * 1024;
/** سقف الحمولة بعد فك الضغط (حماية قنبلة ضغط) — بيتحقق أثناء الفك بالتدفق */
export const MAX_BACKUP_PLAIN_BYTES = 1024 * 1024 * 1024;
const CHUNK_CHARS = 262144;
const PBKDF2_ITERATIONS = 210000;

export type BackupKind = 'plain' | 'encrypted' | 'auto';

export interface BackupEnvelopeHeader {
  format: typeof BACKUP_FORMAT;
  version: number;
  kind: BackupKind;
  createdAt: string;
  compression: 'gzip' | 'none';
  plainBytes: number;
  payloadSha256: string;
  chunkCount: number;
  encryption?: {
    alg: 'AES-GCM';
    kdf: 'PBKDF2-SHA256';
    iterations: number;
    salt: string;
    iv: string;
    keySource: 'program-password' | 'program-password-hash';
    /**
     * auto بس: ملح تجزئة كلمة البرنامج وقت النسخ — إعادة حساب التجزئة
     * بالكلمة المكتوبة والملح ده هي مادة المفتاح. التجزئة الكاملة
     * ممنوعة في الهيدر: وجودها بيخلي أي حامل ملف يفك بلا كلمة سر.
     */
    profitHashSalt?: string;
    /**
     * صيغة قديمة مكشوفة (قبل إصلاح المراجع): تجزئة كاملة في الهيدر.
     * بتتقرأ عند الاستيراد للتوافق بس — الإنتاج الجديد ما بيكتبهاش أبداً،
     * وأي ملف شايلها يتعامل كمكشوف ويتعمل بداله نسخة جديدة.
     */
    profitHash?: string;
  };
}

export class BackupEnvelopeError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'BackupEnvelopeError';
    this.code = code;
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array | null> {
  const CS = (globalThis as any).CompressionStream;
  if (typeof CS !== 'function') return null;
  try {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CS('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch { return null; }
}

async function gunzipCapped(bytes: Uint8Array, cap: number): Promise<Uint8Array> {
  const DS = (globalThis as any).DecompressionStream;
  if (typeof DS !== 'function') {
    throw new BackupEnvelopeError('no-gunzip',
      'النسخة دي مضغوطة والجهاز ده ما بيدعمش فك الضغط — حدّث البرنامج/النظام أو استورد من جهاز أحدث. لم يتم استبدال شيء.');
  }
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DS('gzip'));
  const reader = (stream as ReadableStream<Uint8Array>).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.length;
      if (total > cap) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw new BackupEnvelopeError('plain-too-large',
          'الحمولة بعد فك الضغط أكبر من الحد الآمن — الملف ده مش نسخة محل سليمة. لم يتم استبدال شيء.');
      }
      parts.push(value);
    }
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

async function deriveKey(material: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(material), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

export interface EncodeBackupOptions {
  kind: BackupKind;
  /** encrypted: كلمة سر البرنامج المكتوبة. auto: مش مطلوبة (التجزئة هي المادة) */
  password?: string;
  /** auto/encrypted: تجزئة كلمة سر البرنامج من الإعدادات — غيابها رفض مسمى */
  profitHash?: string;
  now?: Date;
}

/**
 * PDF-12: يبني ملف النسخة من أجزاء الحمولة ويرجّع أجزاء الملف — بلا
 * نص JSON كامل وبلا نص base64 كامل وبلا نص غلاف كامل في أي لحظة:
 * البصمة تزايدية على الأجزاء، الضغط متدفق من Blob الأجزاء، وbase64
 * على شرائح بايتات بمقاس الشريحة بالظبط. اللي بيتبقى في الذاكرة:
 * بايتات الحمولة مرة واحدة (لازمة للضغط/التشفير) والمضغوط الأصغر.
 * التشفير AES-GCM نفسه بيحتاج الحمولة المضغوطة كاملة في نداء واحد —
 * دي بقية معمارية مسماة، مش مخفية. الناتج المجموع مطابق حرفيًا
 * لصيغة الغلاف القديمة (نفس الهيدر والشرائح وبصماتها).
 */
export async function encodeBackupEnvelopeParts(
  innerParts: Iterable<string>, opts: EncodeBackupOptions
): Promise<string[]> {
  const byteChunks: Uint8Array[] = [];
  const payloadHash = new Sha256();
  let plainBytes = 0;
  for (const part of innerParts) {
    if (!part) continue;
    const bytes = enc.encode(part);
    byteChunks.push(bytes);
    payloadHash.update(bytes);
    plainBytes += bytes.length;
    if (plainBytes > MAX_BACKUP_PLAIN_BYTES) {
      throw new BackupEnvelopeError('plain-too-large',
        'بيانات المحل أكبر من سقف النسخة الواحدة الآمن — اعمل أرشفة للسنوات القديمة الأول من الإعدادات.');
    }
  }
  const header: BackupEnvelopeHeader = {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    kind: opts.kind,
    createdAt: (opts.now || new Date()).toISOString(),
    compression: 'none',
    plainBytes,
    payloadSha256: payloadHash.digestHex(),
    chunkCount: 0
  };
  const concat = (chunks: Uint8Array[], total: number): Uint8Array => {
    if (chunks.length === 1) return chunks[0];
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    return out;
  };
  let payload: Uint8Array | null = null;
  const CS = (globalThis as any).CompressionStream;
  if (typeof CS === 'function' && plainBytes > 0) {
    try {
      const stream = new Blob(byteChunks as BlobPart[]).stream().pipeThrough(new CS('gzip'));
      const reader = (stream as ReadableStream<Uint8Array>).getReader();
      const gzChunks: Uint8Array[] = [];
      let gzBytes = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) { gzChunks.push(value); gzBytes += value.length; }
      }
      if (gzBytes < plainBytes) {
        payload = concat(gzChunks, gzBytes);
        header.compression = 'gzip';
      }
    } catch { payload = null; }
  }
  if (!payload) payload = concat(byteChunks, plainBytes);
  byteChunks.length = 0;
  if (opts.kind !== 'plain') {
    const profitHash = String(opts.profitHash || '');
    if (!profitHash) {
      throw new BackupEnvelopeError('no-program-password',
        'مفيش كلمة سر للبرنامج (كلمة مرور الأرباح) — النسخة المشفرة/التلقائية بتترفض بدل ما تتكتب صريحة. '
        + 'عيّن كلمة مرور الأرباح الأول من صفحة الأرباح، أو اعمل نسخة عادية واحفظها في مكان آمن.');
    }
    // كلمة افتراضية قديمة = مفيش كلمة سر برنامج أصلاً (نفس حكم بوابة
    // الأرباح): تشفير بيها معروف لأي حد، فبيترفض زي الغياب بالظبط.
    if (await isDefaultPassword(profitHash)) {
      throw new BackupEnvelopeError('no-program-password',
        'كلمة سر البرنامج لسه الافتراضية القديمة — النسخة المشفرة/التلقائية بتترفض بدل ما تتشفر بكلمة معروفة. '
        + 'غيّر كلمة مرور الأرباح الأول من صفحة الأرباح، أو اعمل نسخة عادية واحفظها في مكان آمن.');
    }
    let material: string;
    let keySource: 'program-password' | 'program-password-hash';
    let profitHashSalt: string | undefined;
    if (opts.kind === 'encrypted') {
      if (!opts.password) {
        throw new BackupEnvelopeError('password-required',
          'اكتب كلمة سر البرنامج عشان النسخة المشفرة تتعمل — مفيش نسخة صريحة بديلة.');
      }
      material = opts.password;
      keySource = 'program-password';
    } else {
      // auto: المادة هي التجزئة نفسها — قابلة لإعادة الحساب بالكلمة
      // المكتوبة + ملح الهيدر على أي هاتف. الهيدر بيحمل الملح بس.
      keySource = 'program-password-hash';
      if (isHashedPassword(profitHash)) {
        const [, saltHex, hashHex] = profitHash.split('$');
        if (!saltHex || !hashHex || !/^[0-9a-fA-F]+$/.test(saltHex)) {
          throw new BackupEnvelopeError('no-program-password',
            'تجزئة كلمة سر البرنامج تالفة — النسخة التلقائية بتترفض بدل ما تتكتب صريحة. عيّن كلمة مرور الأرباح من جديد من صفحة الأرباح.');
        }
        material = profitHash;
        profitHashSalt = saltHex;
      } else {
        // كلمة قديمة صريحة قبل التجزئة: بتتجزأ دلوقتي بملح جديد،
        // والمادة هي التجزئة الناتجة — الكلمة نفسها ما بتتسافرش في
        // الهيدر، وكتابتها عند الفك تعيد حساب نفس التجزئة بالملح.
        try {
          material = await hashPassword(profitHash);
        } catch {
          throw new BackupEnvelopeError('encrypt-failed',
            'التشفير فشل على الجهاز ده — النسخة ما اتكتبتش خالص (مفيش كتابة صريحة بديلة). جرّب تاني أو اعمل نسخة عادية في مكان آمن.');
        }
        profitHashSalt = material.split('$')[1];
      }
    }
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await deriveKey(material, salt, PBKDF2_ITERATIONS);
      const cipher = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as BufferSource }, key, payload as BufferSource));
      header.encryption = {
        alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iterations: PBKDF2_ITERATIONS,
        salt: bytesToBase64(salt), iv: bytesToBase64(iv), keySource,
        ...(keySource === 'program-password-hash' ? { profitHashSalt } : {})
      };
      payload = cipher;
    } catch (e) {
      if (e instanceof BackupEnvelopeError) throw e;
      throw new BackupEnvelopeError('encrypt-failed',
        'التشفير فشل على الجهاز ده — النسخة ما اتكتبتش خالص (مفيش كتابة صريحة بديلة). جرّب تاني أو اعمل نسخة عادية في مكان آمن.');
    }
  }
  // base64 على شرائح بايتات: 196608 بايت = 262144 حرف بالظبط، فمفيش
  // نص base64 كامل بيتولد عشان يتقطع بعدها.
  const chunkBytes = (CHUNK_CHARS / 4) * 3;
  const chunks: string[] = [];
  const chunkSha256: string[] = [];
  for (let i = 0; i < payload.length; i += chunkBytes) {
    const chunk = bytesToBase64(payload.subarray(i, Math.min(i + chunkBytes, payload.length)));
    chunks.push(chunk);
    chunkSha256.push(new Sha256().update(enc.encode(chunk)).digestHex());
  }
  header.chunkCount = chunks.length;
  // ترتيب المفاتيح مقصود: format أول حقل عشان الشمّ بلا تحليل كامل.
  // التجميع بالأجزاء مطابق حرفيًا لـJSON.stringify({header, chunkSha256, chunks}).
  const headJson = JSON.stringify(header).slice(0, -1)
    + `,"chunkSha256":${JSON.stringify(chunkSha256)},"chunks":[`;
  const parts: string[] = [headJson];
  chunks.forEach((chunk, i) => {
    if (i) parts.push(',');
    parts.push(JSON.stringify(chunk));
  });
  parts.push(']}');
  return parts;
}

/**
 * يبني ملف النسخة من الحمولة الكاملة (JSON نص). بيرمي BackupEnvelopeError
 * مسمى عند غياب كلمة البرنامج أو فشل التشفير — مفيش رجوع صريح أبداً.
 * واجهة توافق: المسارات الحقيقية بتستخدم الأجزاء (PDF-12).
 */
export async function encodeBackupEnvelope(innerJson: string, opts: EncodeBackupOptions): Promise<string> {
  return (await encodeBackupEnvelopeParts([innerJson], opts)).join('');
}

/** شمّ سريع: هل النص غلاف نسخة جديد؟ (بلا تحليل الحمولة) */
export function isBackupEnvelope(text: unknown): boolean {
  return typeof text === 'string'
    && text.trimStart().startsWith(`{"format":"${BACKUP_FORMAT}"`);
}

export function backupEnvelopeNeedsPassword(text: string): boolean {
  // الهيدر في أول النص قبل الشرائح — فحص نصي محدود بلا تحليل الملف كله
  const head = text.slice(0, 4096);
  return head.includes('"kind":"encrypted"') || head.includes('"kind":"auto"');
}

export interface DecodedBackup {
  innerJson: string;
  header: BackupEnvelopeHeader;
}

/**
 * يفك الغلاف ويتحقق من كل شريحة وبصمة الحمولة قبل ما يرجّع أي بيانات.
 * مقطوع/معدَّل/كلمة غلط = رفض مسمى، والمتصل ما بيكتبش أي حاجة.
 */
export async function decodeBackupEnvelope(text: string, password?: string): Promise<DecodedBackup> {
  if (text.length > MAX_BACKUP_FILE_BYTES) {
    throw new BackupEnvelopeError('file-too-large',
      `الملف كبير جداً (${Math.round(text.length / 1024 / 1024)} ميجا) — الحد الأقصى ${MAX_BACKUP_FILE_BYTES / 1024 / 1024} ميجا. ده غالباً مش ملف نسخة من البرنامج.`);
  }
  let parsed: any;
  try { parsed = JSON.parse(text); } catch {
    throw new BackupEnvelopeError('not-json',
      'الملف مش ملف نسخة صالح (مش مقروء أو مقطوع). لم يتم استبدال شيء.');
  }
  if (!parsed || parsed.format !== BACKUP_FORMAT || !Array.isArray(parsed.chunks)
    || !Array.isArray(parsed.chunkSha256)) {
    throw new BackupEnvelopeError('not-envelope', 'الملف مش غلاف نسخة معروف. لم يتم استبدال شيء.');
  }
  const header = parsed as BackupEnvelopeHeader;
  if (header.version > BACKUP_FORMAT_VERSION) {
    throw new BackupEnvelopeError('newer-format',
      'النسخة دي معمولة بإصدار أحدث من البرنامج — حدّث البرنامج الأول وبعدها استورد. لم يتم استبدال شيء.');
  }
  if (parsed.chunks.length !== header.chunkCount
    || parsed.chunkSha256.length !== header.chunkCount) {
    throw new BackupEnvelopeError('truncated',
      'الملف مقطوع (شرائح ناقصة) — مش هيتستورد ولا جزئياً. لم يتم استبدال شيء.');
  }
  if (!Number.isFinite(header.plainBytes) || header.plainBytes < 0
    || header.plainBytes > MAX_BACKUP_PLAIN_BYTES) {
    throw new BackupEnvelopeError('plain-too-large',
      'حجم الحمولة المعلن في الملف غير آمن — الملف ده مش نسخة محل سليمة. لم يتم استبدال شيء.');
  }
  for (let i = 0; i < parsed.chunks.length; i++) {
    const chunk = parsed.chunks[i];
    if (typeof chunk !== 'string' || (await sha256Hex(enc.encode(chunk))) !== parsed.chunkSha256[i]) {
      throw new BackupEnvelopeError('tampered',
        `الملف اتعدّل أو اتقطع (شريحة ${i + 1} من ${parsed.chunks.length} بصمتها مش مطابقة) — مش هيتستورد. لم يتم استبدال شيء.`);
    }
  }
  let payload: Uint8Array;
  try { payload = base64ToBytes(parsed.chunks.join('')); } catch {
    throw new BackupEnvelopeError('tampered', 'الملف تالف (ترميز الشرائح مش سليم). لم يتم استبدال شيء.');
  }
  if (header.encryption) {
    if (!password) {
      throw new BackupEnvelopeError('password-required',
        'النسخة دي مشفرة بكلمة سر البرنامج — اكتب كلمة مرور الأرباح عشان تتفك.');
    }
    const e = header.encryption;
    let material = password;
    if (e.keySource === 'program-password-hash') {
      const saltOnly = String(e.profitHashSalt || '');
      if (saltOnly) {
        // الصيغة الحالية: الهيدر فيه ملح بس — المادة بتتعاد حسابها من
        // الكلمة المكتوبة والملح، وحامل الملف وحده ما يقدرش يشتقها.
        if (!/^[0-9a-fA-F]+$/.test(saltOnly) || saltOnly.length % 2 !== 0) {
          throw new BackupEnvelopeError('tampered',
            'هيدر النسخة التلقائية تالف (ملح التجزئة مش سليم) — مش هتتفك. لم يتم استبدال شيء.');
        }
        material = await hashPassword(password, saltOnly);
      } else if (e.profitHash) {
        // صيغة قديمة مكشوفة (تجزئة كاملة/كلمة صريحة في الهيدر): قبول
        // للتوافق عند الاستيراد بس، وبرضه بكلمة مكتوبة — المادة بتتعاد
        // حسابها من الكلمة فالغلط بيفشل. الملف نفسه يتعامل كمكشوف.
        const stored = String(e.profitHash || '');
        if (isHashedPassword(stored)) {
          const saltHex = stored.split('$')[1] || '';
          material = await hashPassword(password, saltHex);
        } else {
          material = password === stored ? stored : password;
        }
      } else {
        throw new BackupEnvelopeError('tampered',
          'هيدر النسخة التلقائية ناقص (مفيش ملح تجزئة) — مش هتتفك. لم يتم استبدال شيء.');
      }
    }
    try {
      const key = await deriveKey(material, base64ToBytes(e.salt),
        Number(e.iterations) || PBKDF2_ITERATIONS);
      payload = new Uint8Array(await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(e.iv) as BufferSource }, key, payload as BufferSource));
    } catch {
      throw new BackupEnvelopeError('bad-password',
        'كلمة سر البرنامج غلط أو الملف معدَّل — النسخة ما اتفكتش. لم يتم استبدال شيء.');
    }
  }
  let plain: Uint8Array;
  if (header.compression === 'gzip') {
    plain = await gunzipCapped(payload, MAX_BACKUP_PLAIN_BYTES);
  } else {
    plain = payload;
  }
  if (plain.length !== header.plainBytes
    || (await sha256Hex(plain)) !== header.payloadSha256) {
    throw new BackupEnvelopeError('tampered',
      'الملف اتعدّل بعد ما اتعمل (بصمة الحمولة مش مطابقة) — مش هيتستورد. لم يتم استبدال شيء.');
  }
  return { innerJson: dec.decode(plain), header };
}

/** تحقق سلامة الغلاف بلا فك (قراءة راجعة بعد كتابة تلقائية/أمان) */
export async function verifyBackupEnvelopeIntegrity(text: string): Promise<boolean> {
  try {
    if (text.length > MAX_BACKUP_FILE_BYTES) return false;
    const parsed = JSON.parse(text);
    if (!parsed || parsed.format !== BACKUP_FORMAT || !Array.isArray(parsed.chunks)
      || !Array.isArray(parsed.chunkSha256)) return false;
    if (parsed.chunks.length !== parsed.chunkCount
      || parsed.chunkSha256.length !== parsed.chunkCount) return false;
    for (let i = 0; i < parsed.chunks.length; i++) {
      if (typeof parsed.chunks[i] !== 'string') return false;
      if (await sha256Hex(enc.encode(parsed.chunks[i])) !== parsed.chunkSha256[i]) return false;
    }
    return true;
  } catch { return false; }
}
