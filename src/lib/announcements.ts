/**
 * إشعارات صاحب المحل — إعلانات الشركة
 * =====================================
 * ملف إعلانات موقّع Ed25519 من مستودع عام مستقل على حساب صاحب الشركة.
 * الرابط والمفتاح العام يُحقنان وقت البناء:
 *   VITE_AGRI_ANNOUNCE_URL          رابط ثابت لملف الإعلانات (https)
 *   VITE_AGRI_ANNOUNCE_PUBKEY_HEX   المفتاح العام للشركة (64 حرف hex)
 * غياب أيٍّ منهما يعطّل الميزة بأمان: لا طلبات ولا أخطاء ولا تعقيد.
 * لا علاقة لهذا بمستودع التحديثات ولا بمفاتيح الترخيص/التحديث.
 * الفحص: فوراً عند فتح البرنامج، ثم كل 6 ساعات وهو مفتوح، بلا أي معرّف.
 */
import { verifyAsync } from '@noble/ed25519';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  date: string;
  /** صورة الإعلان (قائمة المالك): رابط https داخل الحمولة الموقّعة نفسها،
   *  مش رابط خارج التوقيع — تبديل الصورة بيكسر التوقيع. */
  imageUrl?: string;
}

export interface AnnouncementFeed {
  product: string;
  publishedAt: string;
  expiresAt: string;
  items: Announcement[];
  signature: string;
}

export const ANNOUNCE_PRODUCT = 'com.agriplus.app';
export const ANNOUNCE_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;
const CACHE_KEY = 'agri-announcements-cache';
const READ_KEY = 'agri-announcements-read';
const LAST_CHECK_KEY = 'agri-announcements-last-check';
const MAX_BYTES = 256 * 1024;
const MAX_ITEMS = 50;

function envVar(name: 'VITE_AGRI_ANNOUNCE_URL' | 'VITE_AGRI_ANNOUNCE_PUBKEY_HEX'): string {
  try {
    const env: any = (import.meta as any).env || {};
    return String(env[name] || '').trim();
  } catch { return ''; }
}

export function announcementsConfig(): { url: string; pubkeyHex: string } | null {
  const url = envVar('VITE_AGRI_ANNOUNCE_URL');
  const pubkeyHex = envVar('VITE_AGRI_ANNOUNCE_PUBKEY_HEX').toLowerCase();
  if (!/^https:\/\//i.test(url)) return null;
  if (!/^[0-9a-f]{64}$/.test(pubkeyHex)) return null;
  return { url, pubkeyHex };
}

export function announcementsEnabled(): boolean {
  return announcementsConfig() !== null;
}

/** الحمولة الموقّعة — نفس الصيغة في أداة توقيع الشركة tools/sign-announcements.mjs */
export function announcementPayload(feed: Omit<AnnouncementFeed, 'signature'>): string {
  // imageUrl بيتدخل الحمولة بس لو موجود، فملفات موقّعة قديمة بلا صورة
  // بتفضل تتحقق بنفس توقيعها، وأي صورة مضافة/مبدّلة بتكسر التوقيع.
  const items = feed.items.map(i => {
    const parts = [i.id, i.title, i.body, i.date];
    if (i.imageUrl) parts.push(i.imageUrl);
    return parts.join('|');
  }).join('\n');
  return [ANNOUNCE_PRODUCT, feed.publishedAt, feed.expiresAt, items].join('\n');
}

function sanitizeItems(raw: unknown): Announcement[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_ITEMS) return null;
  const out: Announcement[] = [];
  const seenIds = new Set<string>();
  for (const it of raw) {
    if (!it || typeof it !== 'object') return null;
    const { id, title, body, date, imageUrl } = it as any;
    if (typeof id !== 'string' || !id || id.length > 80) return null;
    if (typeof title !== 'string' || !title || title.length > 200) return null;
    if (typeof body !== 'string' || body.length > 2000) return null;
    if (typeof date !== 'string' || date.length > 40) return null;
    // E998: الحمولة الموقّعة بتفصل الحقول بـ| والعناصر بسطر جديد. حقل فيه
    // | بيخلي نفس الحمولة تتقرا بحدود حقول تانية (عنوان/نص/صورة يتبدلوا
    // من غير ما التوقيع يقع) — فالـ| وحروف التحكم ممنوعة في الحقول،
    // والسطر الجديد مسموح في النص بس. كده حدود الحقول وحيدة والتوقيع
    // بيربط كل حقل بمكانه، والملفات الموقّعة القديمة السليمة بتفضل تعدي.
    if ([id, title, body, date].some((v: string) => v.includes('|'))) return null;
    if (/[\u0000-\u001f\u007f]/.test(id + title + date)) return null;
    if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(body)) return null;
    if (seenIds.has(id)) return null;
    seenIds.add(id);
    if (imageUrl !== undefined && imageUrl !== null && imageUrl !== '') {
      if (typeof imageUrl !== 'string' || imageUrl.length > 500
        || !/^https:\/\/[^\s|]+$/i.test(imageUrl)) return null;
      out.push({ id, title, body, date, imageUrl });
    } else {
      out.push({ id, title, body, date });
    }
  }
  return out;
}

/** تحقق كامل: شكل + منتج + صلاحية + توقيع. أي خلل = رفض صامت. */
export async function verifyAnnouncementFeed(
  raw: unknown,
  pubkeyHex: string,
  nowMs: number = Date.now()
): Promise<Announcement[] | null> {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const feed = raw as AnnouncementFeed;
    if (feed.product !== ANNOUNCE_PRODUCT) return null;
    if (typeof feed.publishedAt !== 'string' || typeof feed.expiresAt !== 'string') return null;
    const published = Date.parse(feed.publishedAt);
    const expires = Date.parse(feed.expiresAt);
    if (!Number.isFinite(published) || !Number.isFinite(expires)) return null;
    if (expires < nowMs) return null;
    if (published > nowMs + 24 * 60 * 60 * 1000) return null;
    const items = sanitizeItems(feed.items);
    if (!items) return null;
    if (typeof feed.signature !== 'string' || !feed.signature) return null;
    const sig = Uint8Array.from(atob(feed.signature), c => c.charCodeAt(0));
    if (sig.length !== 64) return null;
    const payload = new TextEncoder().encode(
      announcementPayload({ product: feed.product, publishedAt: feed.publishedAt, expiresAt: feed.expiresAt, items })
    );
    const ok = await verifyAsync(sig, payload, pubkeyHex.trim().toLowerCase());
    return ok ? items : null;
  } catch { return null; }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch { return fallback; }
}

/**
 * B3/M-062: الكاش بيحفظ **الملف الموقّع كله**، وقبل أي عرض بيتعاد
 * التحقق من توقيعه وصلاحيته — قبل كده الكاش كان عناصر بفحص شكل بس،
 * فإعلان منتهي/محقون محلياً يظهر كرسالة شركة. كاش قديم بصيغة عناصر
 * بس (بلا توقيع) ما بيتحققش فبيترمي، والجلب الجاي بيملاه موقّعاً.
 */
export async function verifiedCachedAnnouncements(
  pubkeyHex?: string,
  nowMs: number = Date.now()
): Promise<Announcement[]> {
  const key = pubkeyHex || announcementsConfig()?.pubkeyHex;
  if (!key) return [];
  const feed = readJson<unknown>(CACHE_KEY, null);
  if (!feed || typeof feed !== 'object' || Array.isArray(feed)) return [];
  const items = await verifyAnnouncementFeed(feed, key, nowMs);
  return items || [];
}

export function readAnnouncementIds(): string[] {
  const ids = readJson<unknown>(READ_KEY, []);
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
}

export function markAnnouncementsRead(ids: string[]): void {
  try {
    const merged = Array.from(new Set([...readAnnouncementIds(), ...ids])).slice(-200);
    localStorage.setItem(READ_KEY, JSON.stringify(merged));
  } catch { /* ignore */ }
}

export async function unreadAnnouncementCount(): Promise<number> {
  const read = new Set(readAnnouncementIds());
  return (await verifiedCachedAnnouncements()).filter(i => !read.has(i.id)).length;
}

/**
 * فحص هادئ: لا شيء إن عُطّلت الميزة أو لم يمر الفاصل الأدنى.
 * يرجع الإعلانات الحالية (من الذاكرة أو بعد جلب ناجح موقّع).
 */
let refreshInFlight: Promise<Announcement[]> | null = null;
let refreshInFlightForced = false;

export async function refreshAnnouncements(force = false): Promise<Announcement[]> {
  if (refreshInFlight && (!force || refreshInFlightForced)) return refreshInFlight;
  if (refreshInFlight && force) { try { await refreshInFlight; } catch { /* أكمل فحصًا قسريًا */ } if (refreshInFlight) return refreshInFlight; }
  const run = (async (): Promise<Announcement[]> => {
  const cfg = announcementsConfig();
  if (!cfg) return [];
  const now = Date.now();
  const last = Number(readJson<number>(LAST_CHECK_KEY, 0)) || 0;
  if (!force && now - last < ANNOUNCE_MIN_INTERVAL_MS) {
    return verifiedCachedAnnouncements(cfg.pubkeyHex, now);
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(cfg.url, {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      signal: controller.signal
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return verifiedCachedAnnouncements(cfg.pubkeyHex, now);
    const text = await res.text();
    if (text.length > MAX_BYTES) return verifiedCachedAnnouncements(cfg.pubkeyHex, now);
    const parsed = JSON.parse(text);
    const items = await verifyAnnouncementFeed(parsed, cfg.pubkeyHex, now);
    if (!items) return verifiedCachedAnnouncements(cfg.pubkeyHex, now);
    // الكاش = الملف الموقّع كله عشان إعادة التحقق قبل العرض (M-062)
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(parsed)); } catch { /* ignore */ }
    // آخر فحص = آخر نجاح موقّع فقط؛ فتح بلا إنترنت لا يستهلك نافذة ٦ ساعات.
    try { localStorage.setItem(LAST_CHECK_KEY, JSON.stringify(now)); } catch { /* ignore */ }
    return items;
  } catch {
    return verifiedCachedAnnouncements(cfg.pubkeyHex, now);
  }
  })();
  refreshInFlight = run;
  refreshInFlightForced = force;
  try { return await run; } finally { if (refreshInFlight === run) { refreshInFlight = null; refreshInFlightForced = false; } }
}
