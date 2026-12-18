/**
 * قفل البرنامج — رقم سري بديل (PH-21، قرار المالك ١٤ ديسمبر ٢٠٢٦)
 * ===============================================================
 * «قفل ببصمة أو رقم سري، والعميل هو اللي يفعّله من الإعدادات. ولو البصمة مش
 * متاحة (جهاز من غير بصمة أو بصمة فشلت) ⇒ رقم سري بديل، مش فتح مفتوح.»
 *
 * E-02 (المراجع): التجزئة كانت **SHA-256 لمرة واحدة** (سريعة على القاموس)،
 * ومفيش أي حد لمحاولات القفل — يعني تخمين الرقم مفتوح.
 * دلوقتي: **PBKDF2-HMAC-SHA256** بعدد دورات عالي وملح عشوائي لكل رقم،
 * و**حد محاولات** بفترات قفل متزايدة. الصيغة المخزنة:
 *   pbkdf2$<iterations>$<saltHex>$<hashHex>
 * والأرقام القديمة (SHA-256 خام) لسه بتتقبل عشان مفيش عميل يتقفل بره.
 */
import { sha256Hex, sha256HexLegacy } from './dataIntegrity';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { sealDeviceState, verifyDeviceSeal } from './deviceSeal';

export const PBKDF2_ITERATIONS = 120000;
const MAX_FAILS = 5;
/** فترات القفل بالثواني: بعد ٥ محاولات، بعد ٦، بعد ٧… */
const LOCKOUT_LADDER = [60, 300, 900, 3600];
const ATTEMPTS_KEY = 'agri-lock-attempts';

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomSaltHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  const c = (globalThis as any).crypto;
  if (c?.getRandomValues) c.getRandomValues(arr);
  else for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
  return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function pbkdf2Hex(pin: string, saltHex: string, iterations: number): Promise<string> {
  const c = (globalThis as any).crypto;
  if (!c?.subtle) throw new Error('WebCrypto مش متاح — مش هنخزّن رقم بتجزئة ضعيفة');
  const enc = new TextEncoder();
  const salt = new Uint8Array(saltHex.match(/.{2}/g)!.map(h => parseInt(h, 16)));
  const key = await c.subtle.importKey('raw', enc.encode(String(pin || '').trim()), 'PBKDF2', false, ['deriveBits']);
  const bits = await c.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256);
  return toHex(bits);
}

/** تجزئة الرقم — PBKDF2 بملح عشوائي، والنتيجة نص واحد قابل للتخزين */
export async function hashPin(pin: string): Promise<string> {
  const salt = randomSaltHex();
  const hash = await pbkdf2Hex(pin, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${salt}$${hash}`;
}

export async function verifyPin(pin: string, storedHash: string | undefined): Promise<boolean> {
  if (!storedHash) return false;
  const entered = String(pin || '').trim();
  if (!entered) return false;
  const parts = String(storedHash).split('$');
  if (parts.length === 4 && parts[0] === 'pbkdf2') {
    const iterations = Number(parts[1]) || 0;
    if (!(iterations > 0)) return false;
    const got = await pbkdf2Hex(entered, parts[2], iterations);
    return got === parts[3];
  }
  // توافق للخلف: أرقام قديمة متخزنة كـSHA-256 خام
  // AGP-229: الرقم ممكن يكون فيه إيموجي، والتجزئة القديمة اتحسبت بترميز CESU-8 —
  // من غير الفحص التاني ده العميل بيتقفل بره البرنامج بعد إصلاح الترميز.
  return sha256Hex('agri-lock:' + entered) === storedHash
    || sha256HexLegacy('agri-lock:' + entered) === storedHash;
}

/** تجزئة قديمة (SHA-256 خام) أو PBKDF2 بعدد دورات أقل من الحالي */
export function needsPinHashUpgrade(storedHash: string | undefined): boolean {
  if (!storedHash) return false;
  const parts = String(storedHash).split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return true;
  return (Number(parts[1]) || 0) < PBKDF2_ITERATIONS;
}

export interface PinVerifyResult {
  ok: boolean;
  /** تجزئة جديدة بترمي القديمة الضعيفة — الواجهة بتحفظها بدل القديمة */
  upgradedHash?: string;
}

/**
 * AGP-099: التحقق + الترقية في خطوة واحدة.
 * العيب المقاس: التجزئة القديمة (SHA-256 بلا ملح) كانت بتتقبل للأبد — يعني
 * العميل اللي عيّن رقمه على نسخة قديمة بيفضل ضعيف مهما حدّثنا الكود.
 * دلوقتي: أول فتح ناجح بيرقّي التجزئة المخزّنة لـPBKDF2 بملح عشوائي.
 */
export async function verifyPinWithUpgrade(pin: string, storedHash: string | undefined): Promise<PinVerifyResult> {
  const ok = await verifyPin(pin, storedHash);
  if (!ok) return { ok: false };
  if (!needsPinHashUpgrade(storedHash)) return { ok: true };
  return { ok: true, upgradedHash: await hashPin(pin) };
}

/**
 * AGP-099: الرقم السري — ٦ خانات على الأقل، وممنوع المتسلسل والمكرر.
 * العيب المقاس: `isValidPin('1234')` كان true، و«1234» هو أول رقم في أي قاموس.
 * القاعدة الجديدة: ٦–١٢ رقم، وممنوع:
 *   - رقم واحد مكرر (111111، 000000)
 *   - متسلسل صاعد أو نازل (123456، 654321، 789012)
 *   - نمط مكرر (121212، 123123)
 */
export const PIN_MIN_LENGTH = 6;
export const PIN_MAX_LENGTH = 12;

function isSequentialDigits(s: string): boolean {
  let dir = 0;
  for (let i = 1; i < s.length; i++) {
    const delta = (Number(s[i]) - Number(s[i - 1]) + 10) % 10;
    if (delta !== 1 && delta !== 9) return false;
    const step = delta === 1 ? 1 : -1;
    if (dir === 0) dir = step;
    else if (dir !== step) return false;
  }
  return true;
}

function isRepeatedPattern(s: string): boolean {
  for (let size = 1; size <= Math.floor(s.length / 2); size++) {
    if (s.length % size !== 0) continue;
    const block = s.slice(0, size);
    if (block.repeat(s.length / size) === s) return true;
  }
  return false;
}

/** رقم سري مقبول؟ (٦–١٢ رقم، مش متسلسل ولا مكرر) */
export function isValidPin(pin: string): boolean {
  const s = String(pin || '').trim();
  if (!new RegExp(`^\\d{${PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`).test(s)) return false;
  if (isSequentialDigits(s)) return false;
  if (isRepeatedPattern(s)) return false;
  return true;
}

/** سبب الرفض — رسالة واحدة للواجهة بدل تخمين */
export function describePinProblem(pin: string): string | null {
  const s = String(pin || '').trim();
  if (!/^\d+$/.test(s)) return 'الرقم السري أرقام بس (من غير حروف أو رموز).';
  if (s.length < PIN_MIN_LENGTH) return `الرقم السري لازم ${PIN_MIN_LENGTH} أرقام على الأقل.`;
  if (s.length > PIN_MAX_LENGTH) return `الرقم السري أقصاه ${PIN_MAX_LENGTH} رقم.`;
  if (isSequentialDigits(s)) return 'الرقم السري متسلسل (زي 123456) — سهل التخمين، اختار رقم تاني.';
  if (isRepeatedPattern(s)) return 'الرقم السري نمط مكرر (زي 121212) — اختار رقم تاني.';
  return null;
}

/* ── E-02: حد المحاولات ───────────────────────────────────────────── */
export interface AttemptState { fails: number; lockedUntil: number; }

function readState(): AttemptState {
  try {
    const raw = (globalThis as any).localStorage?.getItem(ATTEMPTS_KEY);
    if (!raw) return { fails: 0, lockedUntil: 0 };
    const p = JSON.parse(raw);
    return { fails: Number(p?.fails) || 0, lockedUntil: Number(p?.lockedUntil) || 0 };
  } catch { return { fails: 0, lockedUntil: 0 }; }
}

function writeState(s: AttemptState): void {
  try { (globalThis as any).localStorage?.setItem(ATTEMPTS_KEY, JSON.stringify(s)); } catch { /* مساحة */ }
}

/* ── U-049: مدة القفل بساعة رتيبة داخل الجلسة ─────────────────────────────
 * lockedUntil مقابل Date.now() كان بيتلغي بتقديم ساعة الجهاز. دلوقتي مدة
 * القفل بتتحسب كمان على performance.now() (رتيبة، ما بتتأثرش بساعة
 * الحائط): تقديم الساعة ما بيفتحش، وترجيعها ما بيمدّدش فوق سقف الدرجة.
 * حد صادق: تقديم الساعة والتطبيق مقفول تماماً ما بيتميّزش عن مرور وقت
 * حقيقي بلا مصدر وقت موثوق — المحاولات نفسها بتفضل مسجلة وبتتصاعد. */
let monoDeadline = 0;
function perfNow(): number {
  try { return (globalThis as any).performance?.now?.() ?? 0; } catch { return 0; }
}
function lockoutCapMs(fails: number): number {
  if (fails < MAX_FAILS) return 0;
  return LOCKOUT_LADDER[Math.min(fails - MAX_FAILS, LOCKOUT_LADDER.length - 1)] * 1000;
}
function ensureMonoDeadline(state: AttemptState, now: number): void {
  if (monoDeadline > perfNow()) return;
  const wall = state.lockedUntil - now;
  if (wall <= 0) { monoDeadline = 0; return; }
  monoDeadline = perfNow() + Math.min(wall, lockoutCapMs(state.fails) || wall);
}

/** كام مللي باقية على القفل؟ (٠ = مش مقفول) */
export function lockoutRemainingMs(now = Date.now()): number {
  const s = readState();
  ensureMonoDeadline(s, now);
  const mono = monoDeadline - perfNow();
  const wall = s.lockedUntil - now;
  if (mono > 0) return wall > 0 ? Math.min(wall, mono) : mono;
  return wall > 0 ? Math.min(wall, lockoutCapMs(s.fails) || wall) : 0;
}

/** PIN قديم ضعيف (٤ أرقام/متسلسل/مكرر) — لازم يتغيّر عند أول فتح ناجح */
export function isWeakPin(pin: string): boolean {
  return !isValidPin(pin);
}

export function isLockedOut(now = Date.now()): boolean {
  return lockoutRemainingMs(now) > 0;
}

/** محاولة فاشلة: بترجّع حالة القفل بعدها */
export function recordFailedAttempt(now = Date.now()): AttemptState {
  const s = readState();
  const fails = s.fails + 1;
  let lockedUntil = s.lockedUntil;
  if (fails >= MAX_FAILS) {
    const idx = Math.min(fails - MAX_FAILS, LOCKOUT_LADDER.length - 1);
    lockedUntil = now + LOCKOUT_LADDER[idx] * 1000;
  }
  const next = { fails, lockedUntil };
  writeState(next);
  const cap = lockoutCapMs(fails);
  if (cap > 0) monoDeadline = perfNow() + cap;
  return next;
}

export function resetFailedAttempts(): void {
  monoDeadline = 0;
  writeState({ fails: 0, lockedUntil: 0 });
}

export const MAX_PIN_ATTEMPTS = MAX_FAILS;

/* ── AGP-099: القفل ما يتشالش بمسح مفتاح localStorage ──────────────────
 * العيب المقاس: كل حالة المحاولات كانت في مفتاح `agri-lock-attempts` بس،
 * فمسح المفتاح (أو `localStorage.clear()`) بيرجّع المحاولات لصفر — يعني
 * القفل كان شكلياً: أي حد قاعد على الشاشة يقدر يمسح المفتاح ويجرّب تاني.
 *
 * الحل: مرآة دائمة في **IndexedDB** (مخزن منفصل عن localStorage، وبيفضل بعد
 * إغلاق التطبيق). الحالة الفعلية = الأشد بين الاتنين:
 *   - أقصى عدد محاولات، وأبعد وقت قفل.
 *   - لو مفتاح localStorage اتمسح والمرآة فيها محاولات ⇒ ده عبث: بنرجّع الحالة
 *     من المرآة، فالقفل بيفضل شغال.
 * القراءة غير متزامنة، فالواجهة بتستخدم النسخ الـ`Async` تحت.
 */
export const LOCK_VAULT_DB = 'agri-lock-vault';
export const LOCK_VAULT_STORE = 'attempts';
export const LOCK_VAULT_KEY = 'state';

export interface LockDurableIo {
  read(): Promise<AttemptState | null>;
  write(state: AttemptState): Promise<void>;
}

function openVault(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const idb = (globalThis as any).indexedDB;
    if (!idb) { resolve(null); return; }
    let req: any;
    try { req = idb.open(LOCK_VAULT_DB, 1); } catch { resolve(null); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LOCK_VAULT_STORE)) db.createObjectStore(LOCK_VAULT_STORE);
    };
    req.onsuccess = () => resolve(req.result as IDBDatabase);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

/** نقطة واحدة للمخزن الدائم — الحارس بيحط بديلاً في الذاكرة بدلها */
export const lockDurableIo: LockDurableIo = {
  async read() {
    const db = await openVault();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(LOCK_VAULT_STORE, 'readonly');
        const req = tx.objectStore(LOCK_VAULT_STORE).get(LOCK_VAULT_KEY);
        req.onsuccess = () => {
          const v = req.result;
          resolve(v && Number.isFinite(Number(v.fails))
            ? { fails: Number(v.fails) || 0, lockedUntil: Number(v.lockedUntil) || 0 }
            : null);
        };
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  },
  async write(state) {
    const db = await openVault();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(LOCK_VAULT_STORE, 'readwrite');
        tx.objectStore(LOCK_VAULT_STORE).put({ fails: state.fails, lockedUntil: state.lockedUntil }, LOCK_VAULT_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch { resolve(); }
    });
  }
};

/* ── U-049/U-030: مرآة Documents مختومة — تعيش بعد مسح بيانات التطبيق ────
 * IndexedDB وlocalStorage بيتمسحوا مع «مسح بيانات التطبيق»، فمحاولات
 * القفل كانت بتتصفر بمسح البيانات. ملف Documents المختوم بمفتاح Keystore
 * بيعيش بعد المسح وإعادة التثبيت، وختمه بيمنع تنزيل المحاولات بمدير
 * ملفات. حذف الملف نفسه حد بلا خادم. تجزئة PIN نفسها ما بتتحطش هنا
 * (ملف مقروء = قاموس أوفلاين على ٦ أرقام) — الأثر بس: محاولات + علامة
 * «قفل مفعَّل» ببصمة تجزئة لا تنفع للفتح. */
export const LOCK_ATTEMPTS_FILE = 'agri-plus-lock-attempts.json';
export const LOCK_MARKER_FILE = 'agri-plus-lock-marker.json';
export const LOCK_MARKER_KEY = 'agri-lock-marker';

export const lockDocumentsIo = {
  readFile: async (name: string): Promise<string | null> => {
    const res = await Filesystem.readFile({ path: name, directory: Directory.Documents, encoding: Encoding.UTF8 });
    return typeof res.data === 'string' ? res.data : null;
  },
  writeFile: async (name: string, data: string): Promise<void> => {
    await Filesystem.writeFile({ path: name, data, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
  }
};

async function readSealedAttempts(): Promise<AttemptState | null> {
  try {
    const raw = await lockDocumentsIo.readFile(LOCK_ATTEMPTS_FILE);
    const parsed = raw ? JSON.parse(raw) : null;
    const state = parsed?.state;
    if (!state || !Number.isFinite(Number(state.fails))) return null;
    const clean = { fails: Number(state.fails) || 0, lockedUntil: Number(state.lockedUntil) || 0 };
    if (parsed.sig && !await verifyDeviceSeal('app-lock-attempts', clean, parsed.sig)) return null;
    return clean;
  } catch { return null; }
}

async function writeSealedAttempts(state: AttemptState): Promise<void> {
  const clean = { fails: state.fails, lockedUntil: state.lockedUntil };
  const sig = await sealDeviceState('app-lock-attempts', clean).catch(() => null);
  try {
    await lockDocumentsIo.writeFile(LOCK_ATTEMPTS_FILE, JSON.stringify(sig ? { v: 1, state: clean, sig } : { v: 1, state: clean }));
  } catch { /* المرايا التانية شغالة */ }
}

export interface LockMarker { enabled: boolean; pinFingerprint: string; at: number }

/** علامة قفل برّه بيانات التطبيق — أثر بس، ما بتفتحش ولا بتحمل تجزئة */
export async function writeLockMarker(enabled: boolean, pinHash?: string): Promise<void> {
  const marker: LockMarker = {
    enabled,
    pinFingerprint: pinHash ? sha256Hex('agri-lock-marker:' + pinHash) : '',
    at: Date.now()
  };
  try { (globalThis as any).localStorage?.setItem(LOCK_MARKER_KEY, JSON.stringify(marker)); } catch { /* ignore */ }
  const sig = await sealDeviceState('app-lock-marker', marker).catch(() => null);
  try {
    await lockDocumentsIo.writeFile(LOCK_MARKER_FILE, JSON.stringify(sig ? { v: 1, marker, sig } : { v: 1, marker }));
  } catch { /* ignore */ }
}

export async function readLockMarker(): Promise<LockMarker | null> {
  try {
    const raw = await lockDocumentsIo.readFile(LOCK_MARKER_FILE);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed?.marker && typeof parsed.marker.enabled === 'boolean') {
      if (!parsed.sig || await verifyDeviceSeal('app-lock-marker', parsed.marker, parsed.sig)) {
        return parsed.marker as LockMarker;
      }
      return null; // ختم بايظ: علامة معدَّلة ما بتتحسبش
    }
  } catch { /* مفيش ملف */ }
  try {
    const local = JSON.parse((globalThis as any).localStorage?.getItem(LOCK_MARKER_KEY) || 'null');
    if (local && typeof local.enabled === 'boolean') return local as LockMarker;
  } catch { /* ignore */ }
  return null;
}

/** يدمج localStorage + IndexedDB + Documents المختوم وياخد الأشد */
export async function syncLockStateFromVault(): Promise<AttemptState> {
  const local = readState();
  let durable: AttemptState | null = null;
  try { durable = await lockDurableIo.read(); } catch { durable = null; }
  const sealed = await readSealedAttempts();
  const merged: AttemptState = {
    fails: Math.max(local.fails, durable?.fails || 0, sealed?.fails || 0),
    lockedUntil: Math.max(local.lockedUntil, durable?.lockedUntil || 0, sealed?.lockedUntil || 0)
  };
  if (merged.fails !== local.fails || merged.lockedUntil !== local.lockedUntil) writeState(merged);
  return merged;
}

/** نسخة غير متزامنة بتقرا المرآة الدائمة: القفل بيفضل بعد مسح المفتاح */
export async function isLockedOutAsync(now = Date.now()): Promise<boolean> {
  await syncLockStateFromVault();
  return lockoutRemainingMs(now) > 0;
}

export async function lockoutRemainingMsAsync(now = Date.now()): Promise<number> {
  await syncLockStateFromVault();
  return lockoutRemainingMs(now);
}

/** محاولة فاشلة مع كتابة المرآة — الاتنين لازم يتزادوا مع بعض */
export async function recordFailedAttemptAsync(now = Date.now()): Promise<AttemptState> {
  await syncLockStateFromVault();
  const s = recordFailedAttempt(now);
  try { await lockDurableIo.write(s); } catch { /* المرآة مش حرجة للاستمرار */ }
  await writeSealedAttempts(s);
  return s;
}

/** تصفير بعد فتح ناجح — بيمسح المرآة كمان */
export async function resetFailedAttemptsAsync(): Promise<void> {
  monoDeadline = 0;
  writeState({ fails: 0, lockedUntil: 0 });
  try { await lockDurableIo.write({ fails: 0, lockedUntil: 0 }); } catch { /* ignore */ }
  await writeSealedAttempts({ fails: 0, lockedUntil: 0 });
}

/**
 * B3/M-072: دمج محاولات قفل جاية من نسخة شاملة بالأشد، وكتابتها في
 * **كل** المرايا (localStorage + IndexedDB vault + ملف Documents
 * المختوم) — قبل كده الاستيراد كان بيكتب localStorage بس، فمسحه بعد
 * الاستيراد بيرجّع محاولات أضعف من اللي في الملف. وبيترجع الأشد
 * الفعلي عشان التصدير الشامل يحمل حالة الـvault كمان، مش الكاش بس.
 */
export async function mergeLockAttempts(incoming?: Partial<AttemptState> | null): Promise<AttemptState> {
  const current = await syncLockStateFromVault();
  const merged: AttemptState = {
    fails: Math.max(current.fails, Math.floor(Number(incoming?.fails) || 0)),
    lockedUntil: Math.max(current.lockedUntil, Number(incoming?.lockedUntil) || 0)
  };
  writeState(merged);
  try { await lockDurableIo.write(merged); } catch { /* مرآة تانية شغالة */ }
  await writeSealedAttempts(merged);
  return merged;
}
