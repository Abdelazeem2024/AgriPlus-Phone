/**
 * AGP-189: مرساة التجربة — في `Documents` مش في بيانات التطبيق.
 *
 * العيب المقاس على r56/r57: التجربة بتتحسب من `data.trialStart` (بيانات
 * التطبيق) + علامة ساعة في نفس التخزين. مسح كل تخزين التطبيق ⇒ `trialStart`
 * جديد ⇒ التجربة ترجع ٣٠ يوم. (الترخيص الكامل ما بيتأثرش — ملف الهوية في
 * Documents بيفضل.)
 *
 * الحل: أنكور في **`Directory.Documents`** (نفس مكان ملف هوية الجهاز وعداد
 * النقلات — المكان اللي بيعيش بعد مسح البيانات وبعد إعادة التثبيت):
 *   `agri-plus-trial-anchor.json` = { firstSeenAt, lastSeenAt }
 * - `firstSeenAt` = **الأقدم** اللي شفناه (بس بينزل، عمره ما يطلع).
 * - `lastSeenAt`  = **الأحدث** (بس بيطلع) — بيكشف تقديم `firstSeenAt` بيد حد،
 *   لأن أي تاريخ «أول تشغيل» لازم يبقى ≤ آخر مرة شفنا فيها التطبيق.
 *
 * التسمية الصادقة: ده بيقفل **مسح بيانات التطبيق** (اللي في البند). اللي
 * بيمدّد التجربة هو تعديل ملف المستندات بيد حد — والحماية الكاملة للتجربة
 * محتاجة مفتاح في Android Keystore، وده قرار مالك.
 *
 * الوصلة المطلوبة (عند باني التخزين، سطرين في `src/db/storage.ts`):
 *   ١) في `getTrialDaysLeft()`:  `const anchor = trialAnchorStartMs();`
 *      `const start = Math.min(new Date(data.trialStart || new Date().toISOString()).getTime(), anchor ?? Number.POSITIVE_INFINITY);`
 *   ٢) عند التحميل (`loadDataAsync` أو أول قراءة): `await hydrateTrialAnchor(data.trialStart);`
 */
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { sealDeviceState, verifyDeviceSeal } from './deviceSeal';

export const TRIAL_ANCHOR_FILE = 'agri-plus-trial-anchor.json';
/** U-017: مرآة Documents تانية مختومة بمجال مختلف — حذف/تعديل ملف واحد ما يصفّرش */
export const TRIAL_ANCHOR_MIRROR_FILE = 'agri-plus-trial-anchor-mirror.json';
export const TRIAL_ANCHOR_CACHE_KEY = 'agri-trial-anchor';
/** أرضية وقت موثوقة من بيان تحديث موقّع/ترويسة خادم — كاش متزامن للساعة الرتيبة */
export const TRUSTED_TIME_FLOOR_KEY = 'agri-trusted-time-floor';

export interface TrialAnchor { firstSeenAt: number; lastSeenAt: number; sig?: string }

/** نقطة واحدة للقراءة/الكتابة — الحارس بيحلّ بديلاً في الذاكرة بدلها */
export const trialAnchorIo = {
  getItem: (key: string): string | null => {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem: (key: string, value: string): void => {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
  },
  readFile: async (): Promise<string | null> => {
    const res = await Filesystem.readFile({
      path: TRIAL_ANCHOR_FILE, directory: Directory.Documents, encoding: Encoding.UTF8
    });
    return typeof res.data === 'string' ? res.data : null;
  },
  writeFile: async (data: string): Promise<void> => {
    await Filesystem.writeFile({
      path: TRIAL_ANCHOR_FILE, data, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true
    });
  },
  // U-017: مرايا مستقلة — الحارس بيحلّ بدائل في الذاكرة بدلها
  readMirrorFile: async (): Promise<string | null> => {
    const res = await Filesystem.readFile({
      path: TRIAL_ANCHOR_MIRROR_FILE, directory: Directory.Documents, encoding: Encoding.UTF8
    });
    return typeof res.data === 'string' ? res.data : null;
  },
  writeMirrorFile: async (data: string): Promise<void> => {
    await Filesystem.writeFile({
      path: TRIAL_ANCHOR_MIRROR_FILE, data, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true
    });
  },
  readDbMirror: async (): Promise<string | null> => idbAnchorIo.read(),
  writeDbMirror: async (data: string): Promise<void> => idbAnchorIo.write(data)
};

/* مرآة قاعدة (IndexedDB منفصلة عن localStorage وبيانات التطبيق): حذف ملفات
 * Documents ومسح الكاش ما بيوصلوهاش، ومسح بيانات التطبيق ما بيوصلش
 * Documents — الأشد من الكل هو الحكم. */
const idbAnchorIo = {
  open: (): Promise<any> => new Promise((resolve) => {
    const idb = (globalThis as any).indexedDB;
    if (!idb) { resolve(null); return; }
    let req: any;
    try { req = idb.open('agri-trial-vault', 1); } catch { resolve(null); return; }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('anchor')) req.result.createObjectStore('anchor');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  }),
  read: async (): Promise<string | null> => {
    const db = await idbAnchorIo.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const req = db.transaction('anchor', 'readonly').objectStore('anchor').get('state');
        req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  },
  write: async (data: string): Promise<void> => {
    const db = await idbAnchorIo.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction('anchor', 'readwrite');
        tx.objectStore('anchor').put(data, 'state');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch { resolve(); }
    });
  }
};

function parseAnchor(raw: string | null | undefined): TrialAnchor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const first = Number(parsed?.firstSeenAt);
    const last = Number(parsed?.lastSeenAt);
    if (!Number.isFinite(first) || first <= 0) return null;
    const lastSeenAt = Number.isFinite(last) && last >= first ? last : first;
    return { firstSeenAt: first, lastSeenAt, sig: typeof parsed?.sig === 'string' ? parsed.sig : undefined };
  } catch { return null; }
}

/** نسخة متزامنة من الكاش (للاستخدام في `getTrialDaysLeft` اللي متزامن) */
export function trialAnchorStartMs(): number | null {
  const cached = parseAnchor(trialAnchorIo.getItem(TRIAL_ANCHOR_CACHE_KEY));
  return cached ? cached.firstSeenAt : null;
}

/** قراءة كاملة: كاش + Documents + مرآة Documents + مرآة قاعدة — الأشد حكمًا
 *  (أقدم بداية، أحدث رؤية). مرساة مختومة ختمها بايظ بتتسقط وحدها. */
export async function readTrialAnchor(): Promise<TrialAnchor | null> {
  const candidates: TrialAnchor[] = [];
  const cached = parseAnchor(trialAnchorIo.getItem(TRIAL_ANCHOR_CACHE_KEY));
  let cachedSealedOk = false;
  if (cached?.sig) {
    cachedSealedOk = await verifyDeviceSeal('trial-anchor-cache',
      { firstSeenAt: cached.firstSeenAt, lastSeenAt: cached.lastSeenAt }, cached.sig).catch(() => false);
    if (cachedSealedOk) candidates.push(cached);
  }
  const sealedSources: { raw: string | null; domain: string }[] = [];
  try { sealedSources.push({ raw: await trialAnchorIo.readFile(), domain: 'trial-anchor' }); } catch { /* مفيش ملف */ }
  try { sealedSources.push({ raw: await trialAnchorIo.readMirrorFile(), domain: 'trial-anchor-mirror' }); } catch { /* مفيش مرآة */ }
  try { sealedSources.push({ raw: await trialAnchorIo.readDbMirror(), domain: 'trial-anchor-db' }); } catch { /* مفيش قاعدة */ }
  for (const src of sealedSources) {
    const parsed = parseAnchor(src.raw);
    if (!parsed) continue;
    // U-017: مرساة مختومة بمفتاح Keystore وختمها بايظ (تعديل يدوي/نسخ من
    // جهاز تاني/مفتاح مات مع حذف التطبيق) ما بتتاخدش كحقيقة. مرساة قديمة
    // بلا ختم بتتقبل مرة وتتختم في الكتابة الجاية (ترحيل).
    if (parsed.sig) {
      const ok = await verifyDeviceSeal(src.domain,
        { firstSeenAt: parsed.firstSeenAt, lastSeenAt: parsed.lastSeenAt }, parsed.sig);
      if (!ok) continue;
    }
    candidates.push(parsed);
  }
  // كاش قديم بلا ختم: يُقبل بس لو مفيش أي مرآة مختومة (ترحيل)، وتعديله
  // يدويًا مع وجود مرايا ما يمدّدش التجربة (PH-19).
  if (!candidates.length && cached && !cached.sig) candidates.push(cached);
  if (!candidates.length) return null;
  return {
    firstSeenAt: Math.min(...candidates.map(c => c.firstSeenAt)),
    lastSeenAt: Math.max(...candidates.map(c => c.lastSeenAt))
  };
}

async function writeTrialAnchor(anchor: TrialAnchor): Promise<void> {
  const plain = { firstSeenAt: anchor.firstSeenAt, lastSeenAt: anchor.lastSeenAt };
  const cacheSig = await sealDeviceState('trial-anchor-cache', plain).catch(() => null);
  trialAnchorIo.setItem(TRIAL_ANCHOR_CACHE_KEY, JSON.stringify(cacheSig ? { ...plain, sig: cacheSig } : plain));
  // U-017: كل مرآة مختومة بمفتاح الجهاز وبمجالها — تعديل أي ملف بمدير
  // ملفات بيكسر ختمه وبيتسقط، وباقي المرايا بتحمل الأشد. حذف الكل حد
  // نموذج بلا خادم وبيتقال صراحة.
  const writeSealed = async (domain: string, write: (text: string) => Promise<void>) => {
    const sig = await sealDeviceState(domain, plain).catch(() => null);
    try { await write(JSON.stringify(sig ? { ...plain, sig } : plain)); } catch { /* مرآة واحدة واقعة مش نهاية */ }
  };
  await writeSealed('trial-anchor', t => trialAnchorIo.writeFile(t));
  await writeSealed('trial-anchor-mirror', t => trialAnchorIo.writeMirrorFile(t));
  await writeSealed('trial-anchor-db', t => trialAnchorIo.writeDbMirror(t));
}

/**
 * U-017: ساعة رتيبة — الوقت الفعّال عمره ما يرجع ورا أحدث وقت شفناه
 * (مرساة التجربة + علامة الساعة). ترجيع ساعة الجهاز ما بيحييش ترخيص
 * سنوي منتهي ولا بيمدّد تجربة، لأن الحكم بيبقى على الأحدث المسجّل.
 * تقديم الساعة للأمام لسه بيستهلك وقتاً (ما فيش مصدر وقت موثوق بلا خادم).
 */
export function monotonicNowMs(now: number = Date.now()): number {
  let floor = now;
  const cached = parseAnchor(trialAnchorIo.getItem(TRIAL_ANCHOR_CACHE_KEY));
  if (cached) floor = Math.max(floor, cached.lastSeenAt);
  try {
    const floorRaw = Number(trialAnchorIo.getItem(TRUSTED_TIME_FLOOR_KEY));
    if (Number.isFinite(floorRaw) && floorRaw > 0) floor = Math.max(floor, floorRaw);
  } catch { /* أرضية تالفة */ }
  try {
    const raw = trialAnchorIo.getItem('agri-plus-clock-mark');
    if (raw) {
      const mark = JSON.parse(raw);
      const last = Number(mark?.lastSeenAt);
      if (Number.isFinite(last) && last > 0) floor = Math.max(floor, last);
    }
  } catch { /* علامة تالفة */ }
  // لا سقف عند القراءة: سقف «دلوقتي+يوم» كان يهزم الأرضية الموثوقة
  // والمرساة لما الساعة تترجّع (E974/E980). سقف المستقبل عند الكتابة
  // بس (ensure/merge)، فأقصى ما يكتبه تاريخ غلط يوم واحد فوق وقته.
  return floor;
}

/**
 * يحدّث الأنكور ويضمن إنه محفوظ. بيرجّع الأنكور الفعلي.
 * `firstSeenAt` بينزل بس، و`lastSeenAt` بيطلع بس.
 */
const FUTURE_CAP_MS = 24 * 60 * 60 * 1000;
export async function ensureTrialAnchor(recordedStartMs: number, now: number = Date.now()): Promise<TrialAnchor> {
  const existing = await readTrialAnchor();
  const recorded = Number.isFinite(recordedStartMs) && recordedStartMs > 0 ? recordedStartMs : now;
  const next: TrialAnchor = {
    firstSeenAt: Math.min(existing ? Math.min(existing.firstSeenAt, recorded) : recorded, now + FUTURE_CAP_MS),
    // تاريخ مستقبلي غلط ما يقصّرش التجربة للأبد (PH-14): مرساة أبعد من
    // يوم فوق دلوقتي وبلا أرضية موثوقة تسندها تُسحب ليوم واحد — لكن
    // الأرضية الموثوقة والمرساة المشروعة عمرها ما تنزل (E974/E980).
    lastSeenAt: (() => {
      const prev = existing ? existing.lastSeenAt : 0;
      const trusted = Number(trialAnchorIo.getItem(TRUSTED_TIME_FLOOR_KEY)) || 0;
      const kept = prev > now + FUTURE_CAP_MS && trusted < prev ? now + FUTURE_CAP_MS : prev;
      return Math.max(kept, now);
    })()
  };
  await writeTrialAnchor(next);
  return next;
}

/**
 * دمج أنكور جاي من نسخة احتياطية: الأقدم بدايةً والأحدث آخرَ رؤية بس —
 * الاستيراد عمره ما يقدّم بداية التجربة ولا يمدّدها.
 */
export async function mergeTrialAnchor(incoming: unknown): Promise<TrialAnchor | null> {
  const inc = parseAnchor(typeof incoming === 'string' ? incoming : JSON.stringify(incoming ?? null));
  if (!inc) return readTrialAnchor();
  const existing = await readTrialAnchor();
  const cap = Date.now() + FUTURE_CAP_MS;
  const next: TrialAnchor = existing
    ? { firstSeenAt: Math.min(existing.firstSeenAt, inc.firstSeenAt, cap), lastSeenAt: Math.min(Math.max(existing.lastSeenAt, inc.lastSeenAt), cap) }
    : { firstSeenAt: Math.min(inc.firstSeenAt, cap), lastSeenAt: Math.min(inc.lastSeenAt, cap) };
  await writeTrialAnchor(next);
  return next;
}

/** نداء التحميل: بيهيّدري الكاش من الملف ويحدّث الأنكور */
export async function hydrateTrialAnchor(recordedStartMs: number, now: number = Date.now()): Promise<TrialAnchor> {
  return ensureTrialAnchor(recordedStartMs, now);
}

/** بداية التجربة الفعلية = الأقدم بين المسجّل والأنكور */
export async function effectiveTrialStartMs(recordedStartMs: number, now: number = Date.now()): Promise<number> {
  const anchor = await ensureTrialAnchor(recordedStartMs, now);
  return Math.min(anchor.firstSeenAt, Number.isFinite(recordedStartMs) && recordedStartMs > 0 ? recordedStartMs : anchor.firstSeenAt);
}

/**
 * U-017: أرضية وقت موثوقة عند الاتصال — بيان تحديث موقّع (publishedAt)
 * وترويسة Date من خادم TLS. الوقت الفعّال عمره ما ينزل تحتها، فترجيع
 * ساعة الجهاز بعد أي اتصال ما بيحييش تجربة/ترخيص. بلا تعقيد على صاحب
 * المحل: بتتسجل صامتة مع فحص التحديث المجدول أصلاً، وبتندمج بالأشد في
 * كل المرايا. أرضية مستقبلية بعيدة عن ساعة الجهاز بتتقبل بس لو جاية من
 * بيان موقّع اجتاز بوابته (المستدعي مسؤول عن التحقق قبل النداء).
 */
export async function noteTrustedTimeFloor(floorMs: number): Promise<number> {
  const floor = Number(floorMs);
  if (!Number.isFinite(floor) || floor <= 0) return monotonicNowMs();
  const current = Number(trialAnchorIo.getItem(TRUSTED_TIME_FLOOR_KEY)) || 0;
  const next = Math.max(current, floor);
  if (next !== current) trialAnchorIo.setItem(TRUSTED_TIME_FLOOR_KEY, String(next));
  const existing = await readTrialAnchor();
  if (existing && next > existing.lastSeenAt) {
    await writeTrialAnchor({ firstSeenAt: existing.firstSeenAt, lastSeenAt: next });
  }
  return monotonicNowMs();
}
